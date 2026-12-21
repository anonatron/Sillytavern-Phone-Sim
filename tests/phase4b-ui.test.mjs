import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, docObj, elements, prompts, toasts, setFetch } = mock;

globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const MEM = await import('../src/memory.js');
const BUD = await import('../src/budget.js');
const AP = await import('../src/app-patch.js');
const AB = await import('../src/app-bridge.js');
const EVENTS = await import('../src/events.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIBUD = await import('../src/ui-budget.js');
const UIAPPS = await import('../src/ui-apps.js');
const UIAPPST = await import('../src/ui-apps-studio.js');
const UIAPV = await import('../src/ui-app-preview.js');
const UIPLOT = await import('../src/ui-plot.js');
const UIRULES = await import('../src/ui-rules.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const origQuerySel = docObj.querySelector;
const origBodyAppend = docObj.body.appendChild;

test.afterEach(() => {
    docObj.createElement = origCreateElement;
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
        get firstChild() { return el.children[0] || null; },
        get lastElementChild() { return el.children[el.children.length - 1] || null; },
        style: {},
        dataset,
        srcdoc: '',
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
        set outerHTML(h) {
            if (!el.parentNode) return;
            const tmp = makeNode('div', {}, ownerDoc); tmp.innerHTML = h;
            const p = el.parentNode; const i = p.children.indexOf(el);
            const kids = [...tmp.children]; kids.forEach(k => { k.parentNode = p; });
            if (i >= 0) p.children.splice(i, 1, ...kids);
            el.parentNode = null;
        },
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
        addEventListener(type, fn) { if (!ls.has(type)) ls.set(type, []); ls.get(type).push(fn); },
        removeEventListener(type, fn) { ls.set(type, (ls.get(type) || []).filter(x => x !== fn)); },
        _listeners(type) { return [...(ls.get(type) || [])]; },
        async dispatch(type, extra = {}) {
            let stopped = false;
            const ev = Object.assign({
                type, target: el, defaultPrevented: false,
                preventDefault() { ev.defaultPrevented = true; },
                stopPropagation() { stopped = true; },
            }, extra);
            let cur = el;
            while (cur && !stopped) {
                const prop = cur['on' + type];
                if (typeof prop === 'function') await prop.call(cur, ev);
                if (typeof cur._listeners === 'function') {
                    for (const fn of cur._listeners(type)) await fn.call(cur, ev);
                }
                cur = cur.parentNode;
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
            if (['TEXTAREA', 'OPTION', 'H4', 'SUMMARY', 'SMALL', 'SPAN', 'BUTTON', 'B', 'CODE'].includes(top.tagName)) {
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

function assertCleanHtml(html, label, forbiddenIds = null) {
    const tags = String(html || '').match(/<[a-zA-Z][^>]*>/g) || [];
    for (const tg of tags) {
        assert.ok(!/\son[a-z]+\s*=/i.test(tg), `${label}: inline handler in ${tg}`);
    }
    const node = makeNode('div');
    node.innerHTML = html;
    assert.equal(node.querySelectorAll('label button').length, 0, `${label}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${label}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${label}: resetBtn() inside <label>`);
    const ids = new Map();
    for (const el of node.querySelectorAll('[id]')) {
        if (!el.id) continue;
        ids.set(el.id, (ids.get(el.id) || 0) + 1);
        assert.equal(ids.get(el.id), 1, `${label}: duplicate id ${el.id}`);
        if (forbiddenIds) assert.ok(!forbiddenIds.has(el.id), `${label}: id ${el.id} collides with drawer`);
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
    try { localStorage.removeItem('phx-ui-mode'); } catch (e) { /* */ }
    stCtx.extensionSettings = {
        connectionManager: {
            profiles: [
                { id: 'prof-coder', name: 'Coder Pro' },
                { id: 'prof-free', name: 'Free Flash' },
            ],
        },
    };
    delete stCtx.ConnectionManagerRequestService;
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p4b3';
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
    IDX.state.appBridge = AB.createBridgeRuntime();
    IDX.state.pop = { pov: 'alice', ckey: null, key: null, screen: null, activeScreen: null };
    IDX.state.popScreens = Object.create(null);
    IDX.state.popFrame = null;
    IDX.state.memory.file = 'phonesim-chat-p4b3.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    const s = IDX.S();
    s.ai.pauseBackground = false;
    s.fillerMode = 'canned';
    s.flavorChats = 0;
    s.photos.autoScan = false;
    s.weather.askStart = false;
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p4b3');
    m.clock = { day: 3, date: '2026-03-14', time: '21:30' };
    m.turn = 10;
    m.appCadence = m.appCadence || [];
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        secret: { names: ['Aurelia Vance', 'Aurelia'], knownBy: ['bob'], revealed: false },
    };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character' };
    m.cast.corp = { id: 'corp', name: 'Harbor Corp', hasPhone: true, kind: 'entity' };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unk9', hasPhone: true, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
            motive: 'revenge_for_sunken_ferry',
        },
    };
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

function addCustomApp(m, id = 'radio', extra = {}) {
    const key = 'x-' + id;
    const def = Object.assign({
        id, label: 'Pirate Radio', icon: '📻', color: '#0ea5e9',
        about: 'Underground station', vibe: 'underground pirate radio',
        source: 'custom', kit: '',
        html: '<div class="phx-app"><h1>Radio</h1></div>',
        css: '.phx-app { padding: 8px; }',
        js: 'const a = 1;\nPHX.notify({ text: "hi" });\nPHX.ai.ask({ prompt: "song" });\nconst b = 2;',
    }, extra);
    m.appProfiles[key] = Object.assign({}, def);
    m.phones.alice = m.phones.alice || { apps: [], appState: {} };
    m.phones.alice.apps.push(Object.assign({}, def));
    IDX.rebuildEngine();
    return key;
}

test('P4B.3: manifest >= 4.44.0, ui.js exports, and style.css invariants (incl. L5)', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const [maj, min, pat] = String(manifest.version || '').split('.').map(Number);
    assert.ok([maj, min, pat].every(Number.isInteger), `invalid semver: ${manifest.version}`);
    assert.ok(maj > 4 || (maj === 4 && (min > 44 || (min === 44 && pat >= 0))), `expected >= 4.44.0, got ${manifest.version}`);
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    assert.ok(!/\.phx-pov\b/.test(css), 'no .phx-pov in style.css');
    assert.match(css, /\.phx-st-pov\b/);
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/.test(css), 'no rgba(255,255,255) in style.css');
    assert.match(css, /\.phx-app-preview-frame\{[^}]*width:327px[^}]*height:560px/);
    assert.match(css, /\.phx-app-preview-col\{[^}]*max-height:calc\(70vh - 4px\)[^}]*overflow-y:auto/);
    assert.match(css, /@media \(max-width:1120px\)\{\.phx-app-studio\{grid-template-columns:1fr\}\.phx-app-preview-col\{position:static;max-height:none;overflow-y:visible\}\}/);
    assert.match(css, /\.phx-app-studio \.phx-est,\.phx-app-log \.phx-est\{[^}]*white-space:normal/);
    assert.match(css, /\.phx-cast-edit label:where\(:not\(\.menu_button\):not\(\.checkbox_label\)\)\{display:block/);
    assert.match(css, /\.phx-cast-edit label\.menu_button\{[^}]*display:inline-flex/);
    // L5: verify WCAG AA (>= 4.5:1) contrast on both dark and light themes
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const mix = (a, b, p) => a.map((v, i) => v * p + b[i] * (1 - p));
    const lin = v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const cr = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const cls of ['phx-badge-dry', 'phx-badge-err', 'phx-diff-add', 'phx-diff-del']) {
        const rule = css.match(new RegExp(`\\.${cls}\\{([^}]+)\\}`));
        assert.ok(rule, `missing .${cls}`);
        const cm = rule[1].match(/(?:^|;)color:color-mix\(in srgb,(#[0-9a-f]{6}) (\d+)%,var\(--SmartThemeBodyColor/i);
        const bm = rule[1].match(/background:color-mix\(in srgb,(#[0-9a-f]{6}) (\d+)%,transparent\)/i);
        assert.ok(cm && bm, `expected color-mix in .${cls}`);
        const fgTint = hex(cm[1]), fgP = Number(cm[2]) / 100;
        const bgTint = hex(bm[1]), bgP = Number(bm[2]) / 100;
        const darkCr = cr(mix(fgTint, hex('#e5e7eb'), fgP), mix(bgTint, hex('#1b1b22'), bgP));
        const lightCr = cr(mix(fgTint, hex('#111827'), fgP), mix(bgTint, hex('#f8fafc'), bgP));
        assert.ok(darkCr >= 4.5, `.${cls} dark contrast ${darkCr.toFixed(2)} < 4.5`);
        assert.ok(lightCr >= 4.5, `.${cls} light contrast ${lightCr.toFixed(2)} < 4.5`);
    }
});

test('P4B.3: ui-budget coding tier, per-tier 0 vs null pricing, levers, byTier, and appAutomations', async () => {
    const s = resetSt();
    const m = makeChat();
    s.usage.inPrice = 3;
    s.usage.outPrice = 15;
    s.usage.cachedPrice = 0.5;

    const host = makeNode('div');
    const jumps = [];
    UIBUD.renderCostCenterTab(host, IDX.api, {
        costSub: 'routing',
        jump: sp => jumps.push(sp),
        markOverrides: el => SETUI.markOverridesIn(el, IDX.api),
    });
    assertCleanHtml(host.innerHTML, 'costCenter:routing');

    // All 4 tiers including coding
    for (const t of ['fast', 'standard', 'strong', 'coding']) {
        assert.ok(host.querySelector(`[data-cc-tier-card="${t}"]`), `missing tier card ${t}`);
        const adv = host.querySelector(`details[data-dkey="cc-tier-adv:${t}"]`);
        assert.ok(adv, `missing advGroup for ${t}`);
        assert.equal(adv.open, false, `per-tier advGroup ${t} collapsed by default`);
        // fallbackTier excludes self
        const fbOpts = host.querySelector(`[data-cc-set="ai.tiers.${t}.fallbackTier"]`).querySelectorAll('option').map(o => o.value);
        assert.ok(!fbOpts.includes(t), `fallbackTier for ${t} must exclude self`);
        assert.equal(fbOpts.length, 4, `fallbackTier for ${t} has (none) + 3 other tiers`);
    }
    assert.ok(host.querySelector('[data-cc-tier-card="coding"]').textContent.includes('Custom apps'));
    assert.ok(host.querySelector('[data-cc-inherit="coding"]').textContent.includes('default Phone AI'));

    // Switching strong to profile updates coding inheritance note (and profileId updates it in place)
    const strongSrc = host.querySelector('[data-cc-set="ai.tiers.strong.source"]');
    strongSrc.value = 'profile';
    await strongSrc.dispatch('change');
    const inhNote = host.querySelector('[data-cc-inherit="coding"]');
    assert.ok(inhNote.innerHTML.includes('Inheriting from <b>strong</b> tier'));
    assert.ok(!inhNote.innerHTML.includes('default Phone AI'));
    const strongProf = host.querySelector('[data-cc-set="ai.tiers.strong.profileId"]');
    strongProf.value = 'prof-coder';
    await strongProf.dispatch('change');
    assert.ok(host.querySelector('[data-cc-inherit="coding"]').innerHTML.includes('Coder Pro'));

    // Explicit 0 vs blank null for inPrice / outPrice / cachedPrice
    assert.equal(s.ai.tiers.fast.inPrice, null);
    let inP = host.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    assert.equal(inP.value, '', 'null inPrice renders as blank');
    inP.value = '0';
    await inP.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.inPrice, 0, 'explicit 0 stored as number 0');
    inP = host.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    assert.equal(inP.value, '0', 'explicit 0 renders as "0", not blank');

    const outP = host.querySelector('[data-cc-optprice="ai.tiers.fast.outPrice"]');
    outP.value = '0';
    await outP.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.outPrice, 0);
    assert.ok(host.querySelector('[data-cc-tier-card="fast"]').textContent.includes('$0 free tier'));
    assert.equal(host.querySelector('details[data-dkey="cc-tier-adv:fast"] [data-adv-changed]').dataset.advChanged, '2');

    // Invalid negative price restores previous value (0) on change & focusout
    inP = host.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    inP.value = '-1';
    await inP.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.inPrice, 0);
    assert.equal(inP.value, '0');
    inP.value = 'abc';
    await inP.dispatch('focusout');
    assert.equal(inP.value, '0');

    // Clearing back to blank stores null (inherits global 3)
    inP.value = '';
    await inP.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.inPrice, null, 'blank inPrice stored as null');
    assert.equal(BUD.resolveTierPricing(s, 'fast').inPrice, 3);
    assert.equal(host.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]').value, '');

    // Re-set fast to 0/0 free tier and configure cachedPrice, maxContextChars, maxPromptChars, retry429, backoffMs, fallbackTier, fallbackProfileId
    inP = host.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    inP.value = '0'; await inP.dispatch('change');
    const cacP = host.querySelector('[data-cc-optprice="ai.tiers.fast.cachedPrice"]');
    cacP.value = '0'; await cacP.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.cachedPrice, 0);

    const maxCtx = host.querySelector('[data-cc-optint="ai.tiers.fast.maxContextChars"]');
    maxCtx.value = '8000'; await maxCtx.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.maxContextChars, 8000);
    const maxCtx2 = host.querySelector('[data-cc-optint="ai.tiers.fast.maxContextChars"]');
    maxCtx2.value = '0'; await maxCtx2.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.maxContextChars, 8000, 'non-positive optint rejected');
    maxCtx2.value = ''; await maxCtx2.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.maxContextChars, null, 'blank optint resets to null');

    const maxPrm = host.querySelector('[data-cc-optint="ai.tiers.coding.maxPromptChars"]');
    maxPrm.value = '64000'; await maxPrm.dispatch('change');
    assert.strictEqual(s.ai.tiers.coding.maxPromptChars, 64000);

    const r429 = host.querySelector('[data-cc-set="ai.tiers.fast.retry429"]');
    r429.value = '9'; await r429.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.retry429, 3, 'retry429 clamped to 3');
    const bo = host.querySelector('[data-cc-set="ai.tiers.fast.backoffMs"]');
    bo.value = '2500'; await bo.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.backoffMs, 2500);
    const fbT = host.querySelector('[data-cc-set="ai.tiers.fast.fallbackTier"]');
    fbT.value = 'standard'; await fbT.dispatch('change');
    assert.equal(s.ai.tiers.fast.fallbackTier, 'standard');
    const fbP = host.querySelector('[data-cc-set="ai.tiers.coding.fallbackProfileId"]');
    fbP.value = 'prof-free'; await fbP.dispatch('change');
    assert.equal(s.ai.tiers.coding.fallbackProfileId, 'prof-free');

    // Coding profile source & automatic markOverrides on early-return paths (no manual markOverridesIn)
    IDX.state.settingsScope = 'chat';
    const codSrc = host.querySelector('[data-cc-set="ai.tiers.coding.source"]');
    codSrc.value = 'profile'; await codSrc.dispatch('change');
    const codProf = host.querySelector('[data-cc-set="ai.tiers.coding.profileId"]');
    codProf.value = 'prof-coder'; await codProf.dispatch('change');
    assert.equal(IDX.S().ai.tiers.coding.profileId, 'prof-coder');
    assert.ok(host.querySelector('[data-ovclear="ai.tiers.coding.profileId"]'), 'profileId early-return must mark override dot');
    const codTemp = host.querySelector('[data-cc-temp="ai.tiers.coding.temperature"]');
    codTemp.value = '0.25'; await codTemp.dispatch('change');
    assert.ok(host.querySelector('[data-ovclear="ai.tiers.coding.temperature"]'), 'ccTemp early-return must mark override dot');
    const codFb = host.querySelector('[data-cc-set="ai.tiers.coding.fallbackProfileId"]');
    codFb.value = 'prof-coder'; await codFb.dispatch('change');
    assert.equal(IDX.S().ai.tiers.coding.fallbackProfileId, 'prof-coder');
    assert.ok(host.querySelector('[data-ovclear="ai.tiers.coding.fallbackProfileId"]'));
    IDX.state.settingsScope = 'global';

    // Free-tier estimate badge & byTier usage + caps for apps, app-edit, app-ai
    assert.ok(UIBUD.estBadge(IDX.api, 'app-ai').includes('(≈$0)'));
    BUD.recordUsage(m, { kind: 'app-ai', tier: 'fast', inTok: 1000, outTok: 200 });

    // App-created newsletter, event, and AI rule
    m.appCadence.push({
        id: 'sub1', isSubscription: true, name: 'Harbor Zine', label: 'Harbor Zine',
        channel: 'mail', space: 'mail', target: 'alice', owner: 'alice', who: 'alice',
        prompt: 'Weekly tide gossip', every: 3, unit: 'turns', tokens: 400, maxTokens: 400,
        enabled: true, paused: false, source: { appId: 'x-radio', owner: 'alice' },
    });
    m.appCadence.push({
        id: 'sub_spoil', isSubscription: true, name: 'obsidian_harbor_syndicate_boss digest',
        target: 'ghost', owner: 'ghost', every: 4, unit: 'turns', tokens: 300, maxTokens: 300,
        enabled: true, paused: false, source: { appId: 'x-radio', owner: 'ghost' },
    });
    m.events.push(EVENTS.newEvent({ id: 'ev_app', name: 'Live Broadcast', enabled: true, tokens: 500, maxTokens: 500, source: { appId: 'x-radio', owner: 'alice' } }));
    m.rules.push(Object.assign(IDX.api.newRule({ id: 'ru_app', name: 'Song Drop', enabled: true, then: { action: 'social', prompt: 'drop' } }), { maxTokens: 350, source: { appId: 'x-radio', owner: 'alice' } }));

    await host.querySelector('[data-cc-sub="caps"]').dispatch('click');
    assertCleanHtml(host.innerHTML, 'costCenter:caps');
    for (const k of ['apps', 'app-edit', 'app-ai']) {
        assert.ok(host.querySelector(`[data-cc-tier="${k}"]`), `missing tier control for ${k}`);
        assert.ok(host.querySelector(`[data-cc-cap="${k}"]`), `missing cap control for ${k}`);
    }
    assert.equal(host.querySelector('[data-cc-tier="apps"]').value, 'coding');
    assert.equal(host.querySelector('[data-cc-tier="app-edit"]').value, 'coding');
    assert.equal(host.querySelector('[data-cc-tier="app-ai"]').value, 'fast');
    assert.ok(host.innerHTML.includes('≈$0'));
    assert.ok(host.querySelector('[data-cc-appautos]'));
    assert.ok(host.innerHTML.includes('Harbor Zine'));
    assert.ok(host.innerHTML.includes('x-radio'));
    assert.ok(host.innerHTML.includes('≤400'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'), 'spoiler redacted in appAutomations');

    // Overview shows byTier + ≈$0 total + appAutomations
    await host.querySelector('[data-cc-sub="overview"]').dispatch('click');
    assertCleanHtml(host.innerHTML, 'costCenter:overview');
    assert.ok(host.querySelector('[data-cc-bytier]').textContent.includes('fast'));
    assert.ok(host.innerHTML.includes('Total: <b>≈$0</b>'));

    // Pause -> Resume -> Jump -> Unsubscribe
    await host.querySelector('[data-cc-aa-toggle="cadence|sub1"]').dispatch('click');
    assert.equal(m.appCadence.find(c => c.id === 'sub1').paused, true);
    assert.equal(m.appCadence.find(c => c.id === 'sub1').enabled, false);
    await host.querySelector('[data-cc-aa-toggle="cadence|sub1"]').dispatch('click');
    assert.equal(m.appCadence.find(c => c.id === 'sub1').paused, false);
    assert.equal(m.appCadence.find(c => c.id === 'sub1').enabled, true);

    await host.querySelector('[data-cc-aa-row="cadence|sub1"] [data-jump="apps:apps:x-radio"]').dispatch('click');
    assert.deepEqual(jumps, ['apps:apps:x-radio']);

    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-cc-aa-unsub="sub1"]').dispatch('click');
    assert.ok(m.appCadence.some(c => c.id === 'sub1'), 'denied confirm keeps subscription');
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-cc-aa-unsub="sub1"]').dispatch('click');
    assert.ok(!m.appCadence.some(c => c.id === 'sub1'), 'confirmed unsubscribe removes subscription');
});

test('P4B.3: ui-settings & ui-studio global apps.limits.*, allowedFlags, SETTINGS_CATALOG, and bindProfileDropdowns', async () => {
    const s = resetSt();
    makeChat();
    const drawerNode = assertCleanHtml(SETUI.drawerHtml(s, IDX.api), 'drawer');
    const drawerIds = new Set(drawerNode.querySelectorAll('[id]').map(e => e.id));

    const expectedKeys = [
        'apps.limits.maxTokensPerCall', 'apps.limits.maxPromptChars', 'apps.limits.maxCallsPerTurn',
        'apps.limits.cooldownSec', 'apps.limits.requireUserGesture', 'apps.limits.maxAutomations',
        'apps.limits.maxSubscriptions', 'apps.limits.maxBookings', 'apps.limits.maxNotifyPerMin', 'apps.limits.maxLoreEntries',
        'apps.allowedFlags',
    ];

    const chatAppsHtml = SETUI.appsSettingsHtml(s, IDX.api, { hasChat: true, simple: false, openMap: new Map() });
    const chatNode = assertCleanHtml(chatAppsHtml, 'appsSettings(chat)', drawerIds);
    for (const k of expectedKeys) {
        assert.ok(chatNode.querySelector(`[data-s="${k}"]`), `chat appsSettings missing ${k}`);
        assert.ok(chatNode.querySelector(`[data-sreset="${k}"]`), `chat appsSettings missing resetBtn ${k}`);
        assert.ok(STUDIO.searchStudio(k, IDX.api, { hasChat: true }).some(h => h.path === k && h.hub === 'apps' && h.sub === 'apps'));
    }
    assert.equal(chatNode.querySelectorAll('[data-reset]').length, 0);

    // No-chat mode reachability
    IDX.state.memory.mem = null;
    const ncApiHtml = SETUI.apiSettingsHtml(s, IDX.api, { hasChat: false, simple: false, openMap: new Map() });
    const ncNode = assertCleanHtml(ncApiHtml, 'apiSettings(no-chat)', drawerIds);
    for (const k of expectedKeys) {
        assert.ok(ncNode.querySelector(`[data-s="${k}"]`), `no-chat apiSettings missing ${k}`);
        assert.ok(STUDIO.searchStudio(k, IDX.api, { hasChat: false }).some(h => h.path === k && h.hub === 'settings' && h.sub === 'api'));
    }
    const codingHits = STUDIO.searchStudio('coding tier', IDX.api, { hasChat: false });
    assert.ok(codingHits.some(h => h.hub === 'settings' && h.sub === 'costs' && h.costSub === 'routing'));

    // Every SETTINGS_CATALOG entry references a valid hub/sub (and globalSub if chat-only with path)
    for (const it of STUDIO.SETTINGS_CATALOG) {
        const h = STUDIO.hubById(it.hub);
        assert.ok(h, `invalid hub ${it.hub}`);
        assert.ok(h.subs.some(sb => sb.id === it.sub), `invalid sub ${it.hub}:${it.sub}`);
        if (it.path && h.chatOnly) {
            const sh = STUDIO.hubById('settings');
            assert.ok(it.globalSub && sh.subs.some(sb => sb.id === it.globalSub), `missing valid globalSub for ${it.path}`);
        }
    }

    // Binding: allowedFlags comma list normalizes & strips reserved prefixes; numeric bounds clamp; reset restores
    const wrap = makeNode('div');
    wrap.innerHTML = chatAppsHtml;
    SETUI.bindSettingsEvents(wrap, IDX.api, { onSync: () => SETUI.syncSettingsContainer(wrap, IDX.api) });
    const fl = wrap.querySelector('[data-s="apps.allowedFlags"]');
    fl.value = 'festival_open, app:evil, fired:ev1, guild_member, __proto__';
    await fl.dispatch('change');
    assert.deepEqual(IDX.S().apps.allowedFlags, ['festival_open', 'guild_member']);
    assert.equal(fl.value, 'festival_open, guild_member');
    assert.equal(wrap.querySelector('details[data-dkey="apps-limits"]').classList.contains('has-changed'), true);

    const mt = wrap.querySelector('[data-s="apps.limits.maxTokensPerCall"]');
    mt.value = '99999'; await mt.dispatch('change');
    assert.equal(IDX.S().apps.limits.maxTokensPerCall, 4000);
    mt.value = ''; await mt.dispatch('change');
    assert.equal(mt.value, '4000');

    const mb = wrap.querySelector('[data-s="apps.limits.maxBookings"]');
    assert.equal(mb.value, '20');
    mb.value = '250'; await mb.dispatch('change');
    assert.equal(IDX.S().apps.limits.maxBookings, 100);
    await wrap.querySelector('[data-sreset="apps.limits.maxBookings"]').dispatch('click');
    assert.equal(IDX.S().apps.limits.maxBookings, 20);

    await wrap.querySelector('[data-sreset="apps.allowedFlags"]').dispatch('click');
    assert.deepEqual(IDX.S().apps.allowedFlags, []);
    await wrap.querySelector('[data-sreset="apps.limits.maxTokensPerCall"]').dispatch('click');
    assert.equal(IDX.S().apps.limits.maxTokensPerCall, 600);
    assert.equal(wrap.querySelector('details[data-dkey="apps-limits"]').classList.contains('has-changed'), false);

    // bindProfileDropdowns supports ai.tiers.coding.profileId and fallbackProfileId
    const cbs = new Map();
    stCtx.ConnectionManagerRequestService = { handleDropdown: (sel, _cur, cb) => cbs.set(sel, cb) };
    const pWrap = makeNode('div');
    pWrap.innerHTML = `
      <select id="p_cod" data-profile-sel="ai.tiers.coding.profileId" data-keep-select="1"></select>
      <select id="p_fb" data-profile-sel="ai.tiers.coding.fallbackProfileId" data-keep-select="1"></select>
    `;
    SETUI.bindProfileDropdowns(pWrap, IDX.api, { onSync: () => {} });
    cbs.get('#p_cod')({ id: 'prof-coder' });
    cbs.get('#p_fb')({ id: 'prof-free' });
    assert.equal(IDX.S().ai.tiers.coding.profileId, 'prof-coder');
    assert.equal(IDX.S().ai.tiers.coding.fallbackProfileId, 'prof-free');
    delete stCtx.ConnectionManagerRequestService;
});

test('P4B.3: ui-apps listing, canFill, coding bar, World Design Brief, and deleteApp', async () => {
    const s = resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');
    addCustomApp(m, 'club', { label: 'Club', kit: 'forum', html: '', css: '', js: '', data: { boards: [] } });

    const deleted = [];
    const wdGenCalls = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        deleteApp: (id, opts) => { deleted.push([id, opts]); return IDX.api.deleteApp(id, opts); },
        generateWorldDesign: async opts => {
            wdGenCalls.push(opts);
            return IDX.api.saveWorldDesign({ era: '1970s', motif: 'amber cassette deck', source: 'ai' });
        },
    });
    const host = makeNode('div');
    const ui = { appSel: null };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    try {
        assertCleanHtml(host.innerHTML, 'apps:empty');
        // Empty-state copy reflects chats/contacts/settings being listed
        assert.ok(host.innerHTML.includes('Messages, Contacts, and Settings are listed here'));
        assert.ok(host.querySelector('[data-asel="chats"]'), 'chats listed');
        assert.ok(host.querySelector('[data-asel="contacts"]'), 'contacts listed');
        assert.ok(host.querySelector('[data-asel="phxsettings"]'), 'phxsettings listed');
        assert.ok(host.querySelector('[data-asel="__design"]'), 'World Design Brief listed');

        // In-context coding API selector
        const cSrc = host.querySelector('[data-coding-src]');
        assert.equal(cSrc.value, 'inherit');
        cSrc.value = 'profile'; await cSrc.dispatch('change');
        assert.equal(s.ai.tiers.coding.source, 'profile');
        const cProf = host.querySelector('[data-coding-prof]');
        assert.ok(cProf);
        cProf.value = 'prof-coder'; await cProf.dispatch('change');
        assert.equal(s.ai.tiers.coding.profileId, 'prof-coder');

        // Fill content hidden when !canFill, shown when canFill
        for (const id of ['chats', 'contacts', 'phxsettings', 'camera', 'weather', 'phone', 'gallery', 'x-radio']) {
            const item = host.querySelector(`[data-asel="${id}"]`);
            assert.ok(item, `expected app ${id} in list`);
            await item.dispatch('click');
            assert.equal(host.querySelector('[data-aa="fill"]'), null, `Fill content must be hidden for ${id}`);
        }
        await host.querySelector('[data-asel="x-club"]').dispatch('click');
        assert.ok(host.querySelector('[data-aa="fill"]'), 'Fill content shown for kit app');
        // Imported/empty-string kit app renders actual forum kit template via kitCode fallback
        const kitInner = unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc);
        assert.ok(kitInner.includes('Start thread') && kitInner.includes('D.boards'), 'forum kit code present in preview');
        const newsItem = host.querySelector('[data-asel="news"]');
        assert.ok(newsItem, 'expected news app in list');
        await newsItem.dispatch('click');
        assert.ok(host.querySelector('[data-aa="fill"]'), 'Fill content shown for news');

        // World Design Brief: spoiler redaction, edit, generate with override, reset
        m.worldDesign = { era: '2099', motif: 'obsidian_harbor_syndicate_boss', idioms: { brandRegister: 'Aurelia Vance style' } };
        await host.querySelector('[data-asel="__design"]').dispatch('click');
        assertCleanHtml(host.innerHTML, 'apps:world-design');
        assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(!host.innerHTML.includes('Aurelia'));
        assert.ok(host.querySelector('[data-wd-preview]'));
        assert.ok(STUDIO.searchStudio('World Design Brief', IDX.api).some(h => h.app === '__design'));

        const motifInp = host.querySelector('[data-wd="motif"]');
        motifInp.value = 'sunlit brass transit';
        await motifInp.dispatch('change');
        assert.equal(m.worldDesign.motif, 'sunlit brass transit');
        const accHex = host.querySelector('[data-wd-hex="accent"]');
        accHex.value = '#facc15';
        await accHex.dispatch('change');
        assert.equal(m.worldDesign.palette.accent, '#facc15');
        assert.equal(m.worldDesign.palette.accentInk, '#111827', 'accentInk auto-updated for contrast');

        const radInp = host.querySelector('[data-wd="shape.radius"]');
        radInp.value = ''; await radInp.dispatch('change');
        assert.equal(radInp.value, '12');
        radInp.value = '6'; await radInp.dispatch('change');
        assert.equal(m.worldDesign.shape.radius, 6);

        host.querySelector('[data-wd-note]').value = 'retro radio';
        host.querySelector('[data-wd-runwith]').value = 'tier:fast';
        await host.querySelector('[data-aa="wd-gen"]').dispatch('click');
        assert.deepEqual(wdGenCalls[0], { note: 'retro radio', tierOverride: 'fast', profileIdOverride: '' });
        assert.equal(m.worldDesign.motif, 'amber cassette deck');

        stCtx.callGenericPopup = async () => false;
        await host.querySelector('[data-aa="wd-reset"]').dispatch('click');
        assert.ok(m.worldDesign, 'denied reset keeps worldDesign');
        stCtx.callGenericPopup = async () => true;
        await host.querySelector('[data-aa="wd-reset"]').dispatch('click');
        assert.equal(m.worldDesign, null);

        // Editable vibe + delete calls api.deleteApp with removeOwned
        await host.querySelector('[data-asel="x-radio"]').dispatch('click');
        const vibeInp = host.querySelector('[data-ap="vibe"]');
        vibeInp.value = 'sterile hospital portal';
        await vibeInp.dispatch('change');
        assert.equal(m.appProfiles['x-radio'].vibe, 'sterile hospital portal');

        m.appCadence.push({ id: 'sub_del', isSubscription: true, name: 'Z', every: 3, enabled: true, source: { appId: 'x-radio', owner: 'alice' } });
        let delPrompt = '';
        stCtx.callGenericPopup = async msg => { delPrompt = String(msg); return true; };
        await host.querySelector('[data-aa="delete"]').dispatch('click');
        assert.ok(delPrompt.includes('Owned subscriptions (1)'));
        assert.deepEqual(deleted, [['x-radio', { removeOwned: true }]]);
        assert.equal(m.appProfiles['x-radio'], undefined);
        assert.equal(m.appCadence.length, 0);
    } finally {
        ctrl.destroy();
    }
});

test('P4B.3: ui-apps Create (vibe + Blueprint -> Build) and Export / Import (permissions reset to Ask/Off)', async () => {
    const s = resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');

    const bpCalls = [];
    const createCalls = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        blueprintApp: async opts => {
            bpCalls.push(opts);
            return {
                ok: true,
                blueprint: {
                    label: 'TideLog', icon: '🌊', color: '#0284c7', vibe: opts.vibe,
                    summary: 'Harbor tide tracker', screens: ['Today', 'Alerts'],
                    features: ['High tide log'], stateShape: { unit: 'm' },
                    capabilities: ['notify', 'schedule'], designNotes: 'Crisp nautical',
                },
            };
        },
        createApp: async opts => {
            createCalls.push(opts);
            const id = addCustomApp(m, 'tidelog', { label: opts.label || 'TideLog', vibe: opts.vibe });
            return { ok: true, id };
        },
    });
    const host = makeNode('div');
    const ui = { appSel: '__new' };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    let exportedBlob = null;
    let downloadName = '';
    URL.createObjectURL = b => { exportedBlob = b; return 'blob:app-export'; };
    URL.revokeObjectURL = () => {};
    docObj.createElement = tag => {
        const n = makeNode(tag);
        n.click = () => { if (n.tagName === 'A') downloadName = n.download; };
        return n;
    };
    try {
        assertCleanHtml(host.innerHTML, 'apps:newform');
        // Hidden mystery excluded from install picker
        assert.equal(host.querySelector('[data-anon="ghost"]'), null);
        host.querySelector('[data-an="request"]').value = 'A harbor tide tracker';
        host.querySelector('[data-an="vibe"]').value = 'weathered harbor buoy';
        host.querySelector('[data-anon="alice"]').checked = true;
        host.querySelector('[data-an="bpRunWith"]').value = 'tier:fast';
        host.querySelector('[data-an="runWith"]').value = 'profile:prof-coder';

        await host.querySelector('[data-aa="blueprint"]').dispatch('click');
        assert.equal(bpCalls.length, 1);
        assert.equal(bpCalls[0].vibe, 'weathered harbor buoy');
        assert.equal(bpCalls[0].tierOverride, 'fast');
        assert.equal(s.ai.tiers.coding.source, 'inherit', 'one-off Run with must not mutate saved settings');
        assertCleanHtml(host.innerHTML, 'apps:blueprint');

        // Edit blueprint & build
        host.querySelector('[data-abp="label"]').value = 'TideLog 2';
        host.querySelector('[data-abp-cap="ai"]').checked = true;
        await host.querySelector('[data-aa="bp-build"]').dispatch('click');
        assert.equal(createCalls.length, 1);
        assert.equal(createCalls[0].withMeta, true);
        assert.equal(createCalls[0].profileIdOverride, 'prof-coder');
        assert.equal(createCalls[0].blueprint.label, 'TideLog 2');
        assert.ok(createCalls[0].blueprint.capabilities.includes('ai'));
        assert.equal(ui.appSel, 'x-tidelog');
        assert.equal(s.ai.tiers.coding.profileId, '', 'saved profileId untouched');

        // Export (.json)
        host.querySelector('[data-aexp-data]').checked = true;
        await host.querySelector('[data-aa="export"]').dispatch('click');
        assert.ok(exportedBlob);
        assert.equal(downloadName, 'phonesim-app-tidelog.json');
        const pkg = JSON.parse(await exportedBlob.text());
        assert.equal(pkg.schema, AP.APP_PACKAGE_SCHEMA);

        // Import (.json) with allow permissions, warning, and existing ID
        pkg.permissions = { ai: 'allow', notify: 'allow', images: 'allow' };
        pkg.js = 'eval("1"); PHX.ai.ask({ prompt: "x" });';
        await host.querySelector('[data-aa="newform"]').dispatch('click');
        let summaryHtml = '';
        stCtx.callGenericPopup = async arg => {
            summaryHtml = typeof arg === 'string' ? arg : arg.innerHTML;
            const aliceBox = arg.querySelector('[data-imp-on="alice"]');
            if (aliceBox) aliceBox.checked = true;
            return true;
        };
        const imp = host.querySelector('[data-aimport]');
        imp.files = [{ text: async () => JSON.stringify(pkg) }];
        await imp.dispatch('change');
        assert.ok(summaryHtml.includes('All permissions are reset to Ask / Off'));
        assert.ok(summaryHtml.includes('already exists'));
        assert.ok(summaryHtml.includes('new copy'));
        assert.ok(summaryHtml.includes('eval()'));
        assert.ok(summaryHtml.includes('Downgraded from allow'));
        assert.equal(ui.appSel, 'x-tidelog2', 'imported as new copy when overwrite unchecked');
        const perms = IDX.api.getAppPermissions('x-tidelog2');
        assert.equal(perms.ai, 'ask');
        assert.equal(perms.images, 'ask');
        assert.equal(perms.notify, 'ask');
    } finally {
        URL.createObjectURL = origCreateUrl;
        URL.revokeObjectURL = origRevokeUrl;
        ctrl.destroy();
    }
});

function unwrapSrcdoc(doc) {
    const s = String(doc || '');
    const m = s.match(/<iframe\b[^>]*\bid="phx-inner"[^>]*\bsrcdoc="([^"]*)"/);
    if (!m) return s;
    return m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
}

test('P4B.3: ui-apps surgical edit, diff preview, failed hunks, dirty guard, saveAppCode, history, perms, limits, subs, activity', async () => {
    const s = resetSt();
    const m = makeChat();
    const key = addCustomApp(m, 'radio');
    s.apps.allowedFlags = ['global_flag'];

    const editCalls = [];
    let nextEdit = null;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        editApp: async (id, req, opts) => { editCalls.push({ id, req, opts }); return nextEdit; },
    });
    const dirty = new Set();
    let allowLeave = false;
    let leaveAsks = 0;
    const host = makeNode('div');
    const ui = {
        appSel: key,
        setDirty: (k, on) => { if (on) dirty.add(k); else dirty.delete(k); },
        confirmLeave: async () => { leaveAsks++; return allowLeave; },
    };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    try {
        assertCleanHtml(host.innerHTML, 'apps:selected');
        for (const prefix of ['app-code', 'app-edit-opts', 'app-hist', 'app-perms', 'app-limits', 'app-subs', 'app-act']) {
            assert.ok(host.querySelector(`details[data-dkey="${prefix}:${key}"]`), `missing scoped dkey ${prefix}:${key}`);
        }

        // Defaults: patch, all sections checked, includeStory/includeOwner off
        assert.equal(host.querySelector('[data-ae="mode"]').value, 'patch');
        assert.equal(host.querySelector('[data-ae="includeStory"]').checked, false);
        assert.equal(host.querySelector('[data-ae="includeOwner"]').checked, false);
        for (const sec of ['html', 'css', 'js']) assert.equal(host.querySelector(`[data-aesec="${sec}"]`).checked, true);

        // Toggle CSS off + one-off Run with override; estimate updates without reloading iframe
        const frameBefore = host.querySelector('[data-apv-frame]');
        const cssChk = host.querySelector('[data-aesec="css"]');
        cssChk.checked = false; await cssChk.dispatch('change');
        const rw = host.querySelector('[data-ae="runWith"]');
        rw.value = 'tier:strong'; await rw.dispatch('change');
        assert.strictEqual(host.querySelector('[data-apv-frame]'), frameBefore, 'estimate update does not remount iframe');

        // Failed hunk flow -> shows exact reason + Retry & Full rewrite, never overwrites
        nextEdit = {
            ok: false, error: '1 patch hunk could not be applied atomically.',
            failed: [{ section: 'js', reason: 'ambiguous', message: 'SEARCH matched 2 places', lineHint: 2, search: '<img src=x onerror=alert(1)>' }],
            retried: true, retryReason: 'hunk', retrySkipped: 'budget', canRewrite: true,
        };
        host.querySelector('[data-aedit]').value = 'Add play button';
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        assert.equal(editCalls.length, 1);
        assert.deepEqual(editCalls[0].opts, {
            mode: 'patch', sections: ['html', 'js'], includeStory: false, includeOwner: false,
            preview: true, errorContext: null, tierOverride: 'strong', profileIdOverride: '',
        });
        assert.ok(host.querySelector('[data-app-edit-fail]'));
        assert.ok(host.innerHTML.includes('SEARCH matched 2 places'));
        assert.ok(host.innerHTML.includes('retry skipped: budget'));
        assert.ok(!host.innerHTML.includes('<img src=x'), 'failed hunk search XSS escaped');
        assert.equal(dirty.has('app-draft'), false);

        // Retry triggers patch; Full rewrite triggers rewrite and returns a draft
        await host.querySelector('[data-aa="edit-retry"]').dispatch('click');
        assert.equal(editCalls.length, 2);
        assert.equal(editCalls[1].opts.mode, 'patch');
        assert.ok(host.querySelector('[data-app-edit-fail]'));
        const base = { html: m.appProfiles[key].html, css: m.appProfiles[key].css, js: m.appProfiles[key].js };
        const nextHtml = '<div class="phx-app"><h1>Radio</h1><button>Play</button></div>';
        const diff = AP.computeAppDiff(base, { html: nextHtml, css: base.css, js: base.js });
        nextEdit = {
            ok: true, id: key,
            draft: { appId: key, mode: 'rewrite', label: 'Add play button', html: nextHtml, css: base.css, js: base.js, diff },
            diff, stats: { added: diff.added, removed: diff.removed },
            warnings: [{ code: 'fetch', section: 'js', severity: 'warn', line: 1, message: 'Calls fetch()', count: 1 }],
            validation: { ok: true, errors: [], breakouts: [] },
            retried: true, retryReason: 'hunk',
        };
        await host.querySelector('[data-aa="edit-rewrite"]').dispatch('click');
        assert.equal(editCalls[2].opts.mode, 'rewrite');
        assert.ok(host.querySelector('[data-app-diff]'));
        assert.ok(host.querySelector('[data-diff-summary]').textContent.includes('+1 / -1'));
        assert.ok(host.querySelector('.phx-diff-add'));
        assert.ok(host.querySelector('.phx-diff-del'));
        assert.ok(dirty.has('app-draft'), 'unapplied draft tracked in dirty guard');
        assert.ok(!m.appProfiles[key].html.includes('Play'), 'saved app not overwritten before Apply');
        assert.ok(host.querySelector('[data-apv-frame]').srcdoc.includes('id="phx-inner" sandbox="allow-scripts"'), 'preview uses sandboxed wrapper');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('<button>Play</button>'), 'preview auto-switched to draft');

        // Dirty guard blocks navigating away when denied
        await host.querySelector('[data-asel="__home"]').dispatch('click');
        assert.equal(leaveAsks, 1);
        assert.equal(ui.appSel, key);

        // Toggle Preview: Draft -> Saved -> Draft
        await host.querySelector('[data-aa="draft-toggle-preview"]').dispatch('click');
        assert.ok(!unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('<button>Play</button>'));
        await host.querySelector('[data-aa="draft-toggle-preview"]').dispatch('click');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('<button>Play</button>'));

        // Apply draft (L7: resets mode from rewrite back to patch)
        await host.querySelector('[data-aa="draft-apply"]').dispatch('click');
        assert.ok(m.appProfiles[key].html.includes('<button>Play</button>'));
        assert.equal(dirty.has('app-draft'), false);
        assert.equal(host.querySelector('[data-app-diff]'), null);
        assert.equal(host.querySelector('[data-ae="mode"]').value, 'patch', 'rewrite mode resets to patch after apply');

        // Discard flow
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        assert.equal(dirty.has('app-draft'), true);
        await host.querySelector('[data-aa="draft-discard"]').dispatch('click');
        assert.equal(dirty.has('app-draft'), false);

        // Save code: breakout blocked without confirm; non-breakout error asks confirm; warnings shown
        let confirms = 0;
        stCtx.callGenericPopup = async () => { confirms++; return true; };
        const jsTa = host.querySelector('[data-acode="js"]');
        jsTa.value = 'const s = "</script>";'; await jsTa.dispatch('input');
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.equal(confirms, 0, 'breakout must never offer allowInvalid confirm');
        assert.ok(!m.appProfiles[key].js.includes('</script>'));

        // Non-breakout syntax error: Keep editing skips save and emits no error toast; Save anyway saves with allowInvalid
        const jsBad = host.querySelector('[data-acode="js"]');
        jsBad.value = 'function ( {'; await jsBad.dispatch('input');
        const errToastsBefore = toasts.filter(t => t.level === 'error').length;
        stCtx.callGenericPopup = async () => { confirms++; return false; };
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.equal(confirms, 1, 'non-breakout error asks confirm');
        assert.notEqual(m.appProfiles[key].js, 'function ( {');
        assert.equal(toasts.filter(t => t.level === 'error').length, errToastsBefore, 'no error toast on Keep editing');
        assert.ok(host.querySelector('[data-app-validation]'));
        assert.equal(host.querySelector('[data-acode="js"]').value, 'function ( {');
        stCtx.callGenericPopup = async () => { confirms++; return true; };
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.equal(confirms, 2);
        assert.equal(m.appProfiles[key].js, 'function ( {');

        // Valid code with static warning (eval) + Preview unsaved code
        const jsTa2 = host.querySelector('[data-acode="js"]');
        jsTa2.value = 'const x = "UNSAVED_MARKER"; eval("1");'; await jsTa2.dispatch('input');
        await host.querySelector('[data-aa="previewcode"]').dispatch('click');
        assert.ok(host.querySelector('[data-apv-frame]').srcdoc.includes('UNSAVED_MARKER'));
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.ok(m.appProfiles[key].js.includes('UNSAVED_MARKER'));
        assert.ok(host.querySelector('[data-acode-warn-badge]'));

        // Revision history & Revert
        const revs = IDX.api.getAppHistory(key);
        assert.ok(revs.length >= 2);
        const oldest = revs[revs.length - 1];
        stCtx.callGenericPopup = async () => true;
        await host.querySelector(`[data-aa="revert"][data-rev="${oldest.id}"]`).dispatch('click');
        assert.ok(!m.appProfiles[key].html.includes('<button>Play</button>'));

        // Permissions (detected highlighted) & save
        assert.ok(host.querySelector('[data-perm-row="notify"]').classList.contains('is-detected'));
        assert.ok(host.querySelector('[data-perm-row="ai"]').classList.contains('is-detected'));
        assert.ok(host.innerHTML.includes('Hard sandbox boundary'));
        const permSel = host.querySelector('[data-aperm="notify"]');
        permSel.value = 'allow'; await permSel.dispatch('change');
        assert.equal(IDX.api.getAppPermissions(key).notify, 'allow');

        // Per-app limits + blank restore + allowedFlags
        const limTok = host.querySelector('[data-alim="maxTokensPerCall"]');
        limTok.value = ''; await limTok.dispatch('change');
        assert.equal(limTok.value, '600');
        limTok.value = '900'; await limTok.dispatch('change');
        assert.equal(IDX.api.getAppLimits(key).maxTokensPerCall, 900);
        const limFl = host.querySelector('[data-alim="allowedFlags"]');
        limFl.value = 'club_vip, app:bad'; await limFl.dispatch('change');
        assert.deepEqual(IDX.api.getAppLimits(key).allowedFlags, ['global_flag', 'club_vip']);
        const limBk = host.querySelector('[data-alim="maxBookings"]');
        assert.equal(limBk.value, '20');
        limBk.value = '7'; await limBk.dispatch('change');
        assert.equal(IDX.api.getAppLimits(key).maxBookings, 7);

        // Subscriptions & Activity Log (with spoiler redaction + Undo)
        m.appCadence.push({
            id: 'sub_r1', isSubscription: true, name: 'Nightly Mix', target: 'alice', owner: 'alice',
            prompt: 'Aurelia Vance secret playlist', every: 3, unit: 'turns', tokens: 300, maxTokens: 300,
            enabled: true, paused: false, source: { appId: key, owner: 'alice' },
        });
        AB.recordAppActivity(m, {
            id: 'act_spoil', appId: key, owner: 'ghost', method: 'notify',
            summary: 'Pinged Bob about obsidian_harbor_syndicate_boss', tokens: 42,
        });
        // Re-render by toggling sub after redraw
        allowLeave = true;
        await host.querySelector('[data-asel="__home"]').dispatch('click');
        await host.querySelector(`[data-asel="${key}"]`).dispatch('click');
        assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(!host.innerHTML.includes('Aurelia'));
        assert.ok(!host.innerHTML.includes('Nightcaller'));
        assert.equal(host.querySelector('[data-ainst="ghost"]'), null, 'hidden mystery omitted from Installed on');
        const actRow = host.querySelector('[data-act-row="act_spoil"]');
        assert.ok(actRow, 'activity row rendered');
        assert.ok(actRow.innerHTML.includes('[Hidden mystery]'), 'scoped [Hidden mystery] inside activity row');
        assert.ok(actRow.innerHTML.includes('42 tok'), 'scoped token badge inside activity row');
        assert.ok(!actRow.innerHTML.includes('Bob'), 'linked alter-ego redacted inside ghost activity row');

        const framePreSub = host.querySelector('[data-apv-frame]');
        await host.querySelector('[data-aa="sub-toggle"][data-subid="sub_r1"]').dispatch('click');
        assert.equal(m.appCadence[0].paused, true);
        assert.strictEqual(host.querySelector('[data-apv-frame]'), framePreSub, 'sub-toggle preserves preview iframe');
        await host.querySelector('[data-aa="sub-unsub"][data-subid="sub_r1"]').dispatch('click');
        assert.equal(m.appCadence.length, 0);
        assert.strictEqual(host.querySelector('[data-apv-frame]'), framePreSub, 'sub-unsub preserves preview iframe');
        // Undo the unsubscribe activity entry!
        const undoBtn = host.querySelector('[data-aa="act-undo"]');
        assert.ok(undoBtn);
        await undoBtn.dispatch('click');
        assert.equal(m.appCadence.length, 1, 'Undo restored unsubscribed newsletter');
        assert.strictEqual(host.querySelector('[data-apv-frame]'), framePreSub, 'act-undo preserves preview iframe');
    } finally {
        ctrl.destroy();
    }
});

test('P4B.3: 327x560 live preview controls, XSS-safe log, Fix with AI, and zero leaked listeners', async () => {
    resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');
    addCustomApp(m, 'notes', { label: 'Field Notes', html: '<p>Notes</p>', js: 'const n = 1;' });

    // Seed a pop-out runtime error for x-radio and another app
    IDX.state.appBridge.consoleLog.push(
        { at: 1000, appId: 'x-radio', owner: 'alice', level: 'error', message: 'Popout boom', line: 2, col: 5, stack: 'at L2' },
        { at: 1001, appId: 'x-other', owner: 'alice', level: 'error', message: 'Other app error', line: 1, col: 1 },
    );

    const sessions = [];
    const editCalls = [];
    const wrapApi = Object.assign(Object.create(IDX.api), IDX.api, {
        createAppPreviewSession: opts => {
            const real = IDX.api.createAppPreviewSession(opts);
            const rec = { opts, destroyed: 0, builds: 0, resets: 0, owners: [], dryRuns: [] };
            const origDestroy = real.destroy.bind(real);
            const origBuild = real.build.bind(real);
            const origReset = real.resetSandbox.bind(real);
            const origSetOwner = real.setOwner.bind(real);
            const origSetDry = real.setDryRun.bind(real);
            real.destroy = () => { rec.destroyed++; return origDestroy(); };
            real.build = o => { rec.builds++; return origBuild(o); };
            real.resetSandbox = () => { rec.resets++; return origReset(); };
            real.setOwner = id => { rec.owners.push(id); return origSetOwner(id); };
            real.setDryRun = f => { rec.dryRuns.push(f); return origSetDry(f); };
            rec.session = real;
            sessions.push(rec);
            return real;
        },
        editApp: async (id, req, opts) => {
            editCalls.push({ id, req, opts });
            return { ok: false, error: 'stub', failed: [] };
        },
    });

    // Track exact window & document listener counts
    const origWin = globalThis.window;
    const origDocAdd = docObj.addEventListener;
    const origDocRm = docObj.removeEventListener;
    const winMap = new Map();
    const docMap = new Map();
    const capKey = (t, opts) => `${t}|${(typeof opts === 'boolean' ? opts : !!(opts && opts.capture)) ? '1' : '0'}`;
    const addTo = (mp, t, fn, opts) => { const k = capKey(t, opts); if (!mp.has(k)) mp.set(k, new Set()); mp.get(k).add(fn); };
    const rmFrom = (mp, t, fn, opts) => { const k = capKey(t, opts); if (mp.has(k)) mp.get(k).delete(fn); };
    const cnt = (mp, t) => (mp.has(`${t}|0`) ? mp.get(`${t}|0`).size : 0) + (mp.has(`${t}|1`) ? mp.get(`${t}|1`).size : 0);
    globalThis.window = Object.assign(Object.create(origWin), origWin, {
        addEventListener: (t, fn, opts) => addTo(winMap, t, fn, opts),
        removeEventListener: (t, fn, opts) => rmFrom(winMap, t, fn, opts),
    });
    docObj.addEventListener = (t, fn, opts) => addTo(docMap, t, fn, opts);
    docObj.removeEventListener = (t, fn, opts) => rmFrom(docMap, t, fn, opts);
    await UI.initSettingsUi(wrapApi);

    let confirmAns = false;
    try {
        stCtx.callGenericPopup = async (arg, type) => {
            if (type === stCtx.POPUP_TYPE.CONFIRM) return confirmAns;
            const root = arg;
            const frame = root.querySelector('[data-apv-frame]');
            assert.ok(frame);
            assert.equal(frame.getAttribute('sandbox'), 'allow-scripts', 'strictly allow-scripts only');
            assert.equal(frame.getAttribute('width'), '327');
            assert.equal(frame.getAttribute('height'), '560');
            assert.ok(frame.srcdoc.includes('id="phx-inner" sandbox="allow-scripts"'));
            assert.ok(unwrapSrcdoc(frame.srcdoc).includes('<h1>Radio</h1>'));
            assert.equal(cnt(winMap, 'message'), 1);
            assert.equal(cnt(winMap, 'blur'), 1);
            assert.equal(cnt(docMap, 'pointerdown'), 1);

            // Preview as excludes hideFromMe mystery & entity
            const ownerSel = root.querySelector('[data-apv-owner]');
            const ownerVals = ownerSel.querySelectorAll('option').map(o => o.value);
            assert.deepEqual(ownerVals, ['alice', 'bob']);
            ownerSel.value = 'bob';
            await ownerSel.dispatch('change');
            const s0 = sessions[0];
            assert.deepEqual(s0.owners, ['bob']);

            // Dry-run default + Test live confirmation
            assert.ok(root.querySelector('[data-apv-mode-badge]').textContent.includes('Dry-run'));
            confirmAns = false;
            await root.querySelector('[data-apv="live"]').dispatch('click');
            assert.deepEqual(s0.dryRuns, [], 'denied confirm stays in dry-run');
            confirmAns = true;
            await root.querySelector('[data-apv="live"]').dispatch('click');
            assert.deepEqual(s0.dryRuns, [false]);
            const liveFrame = root.querySelector('[data-apv-frame]');
            assert.notStrictEqual(liveFrame, frame, 'dryRun true -> false replaces iframe node');
            assert.equal(frame.srcdoc, '', 'old dry-run iframe srcdoc blanked');
            assert.equal(liveFrame.getAttribute('sandbox'), 'allow-scripts');
            assert.equal(cnt(winMap, 'message'), 1);
            assert.equal(cnt(docMap, 'pointerdown'), 1);
            assert.ok(root.querySelector('[data-apv-mode-badge]').textContent.includes('LIVE'));
            assert.equal(root.querySelector('[data-apv="reset"]').disabled, true);
            await root.querySelector('[data-apv="live"]').dispatch('click');
            assert.deepEqual(s0.dryRuns, [false, true]);

            // Reload & Reset sandbox state
            const bBefore = s0.builds;
            await root.querySelector('[data-apv="reload"]').dispatch('click');
            assert.equal(s0.builds, bBefore + 1);
            await root.querySelector('[data-apv="reset"]').dispatch('click');
            assert.equal(s0.resets, 1);

            // onLog updates ONLY log pane (no iframe reload/destroy), escapes XSS, shows estimate & pop-out error
            const buildsPreLog = s0.builds;
            const framePreLog = root.querySelector('[data-apv-frame]');
            const logEl = root.querySelector('[data-apv-log]');
            assert.ok(logEl.innerHTML.includes('Popout boom'));
            assert.ok(!logEl.innerHTML.includes('Other app error'));
            s0.opts.onLog({
                at: 2000, kind: 'rpc', method: 'ai.ask', ok: true, perm: 'ask', wouldAsk: true,
                estTokens: 450, estCost: 0.002, estBadge: '~300 in / ≤150 out tok (≈$0.0020)',
                summary: 'Ask <img src=x onerror=alert(1)>',
            });
            s0.opts.onLog({
                at: 2001, kind: 'console', level: 'error', section: 'js', line: 3, col: 9,
                message: 'TypeError <script>alert(2)</script>', stack: 'stack:3:9',
            });
            assert.equal(s0.builds, buildsPreLog, 'onLog must not rebuild iframe');
            assert.equal(s0.destroyed, 0, 'onLog must not destroy session');
            assert.strictEqual(root.querySelector('[data-apv-frame]'), framePreLog);
            assert.ok(logEl.innerHTML.includes('~300 in / ≤150 out tok (≈$0.0020)'));
            assert.ok(logEl.innerHTML.includes('would ask'));
            assert.ok(logEl.innerHTML.includes('JS L3:9'));
            assert.ok(!logEl.innerHTML.includes('<img src=x'));
            assert.ok(!logEl.innerHTML.includes('<script>alert'));

            // Log visual cap at 50
            const many = Array.from({ length: 65 }, (_, i) => ({ at: i + 1, kind: 'console', level: 'log', message: `m${i}` }));
            const capNode = makeNode('div');
            capNode.innerHTML = UIAPV.renderPreviewLogHtml(many);
            assert.equal(capNode.querySelectorAll('[data-apv-row]').length, 50);

            // Fix with AI calls editApp with preview: true, mode: 'patch', and errorContext + snippet
            await root.querySelector('[data-apv="fix-latest"]').dispatch('click');
            assert.equal(editCalls.length, 1);
            assert.equal(editCalls[0].opts.preview, true);
            assert.equal(editCalls[0].opts.mode, 'patch');
            assert.equal(editCalls[0].opts.errorContext.line, 3);
            assert.ok(editCalls[0].opts.errorContext.snippet.includes('PHX.ai.ask'));

            // Clear log clears preview & pop-out errors
            await root.querySelector('[data-apv="clear"]').dispatch('click');
            assert.equal(root.querySelectorAll('[data-apv-row]').length, 0);

            // Switch app -> previous session destroyed, still 1 set of listeners
            const prevIdx = sessions.length - 1;
            await root.querySelector('[data-asel="x-notes"]').dispatch('click');
            assert.ok(sessions[prevIdx].destroyed >= 1, 'session destroyed on app switch');
            assert.equal(cnt(winMap, 'message'), 1);
            assert.equal(cnt(winMap, 'blur'), 1);
            assert.equal(cnt(docMap, 'pointerdown'), 1);

            // Switch tab -> session destroyed, 0 preview listeners
            const notesIdx = sessions.length - 1;
            await root.querySelector('[data-hub="settings"]').dispatch('click');
            assert.ok(sessions[notesIdx].destroyed >= 1, 'session destroyed on tab switch');
            assert.equal(cnt(winMap, 'message'), 0);
            assert.equal(cnt(winMap, 'blur'), 0);
            assert.equal(cnt(docMap, 'pointerdown'), 0);

            // Return to Apps -> background chat switch via syncSettingsUi destroys session
            await root.querySelector('[data-hub="apps"]').dispatch('click');
            assert.equal(cnt(winMap, 'message'), 1);
            const preSwitchIdx = sessions.length - 1;
            IDX.state.chatEpoch++;
            UI.syncSettingsUi();
            assert.ok(sessions[preSwitchIdx].destroyed >= 1, 'session destroyed on chat switch');
            assert.equal(cnt(winMap, 'message'), 0);

            // Re-mount on Apps and test Studio close cleanup in finally
            await root.querySelector('[data-hub="settings"]').dispatch('click');
            await root.querySelector('[data-hub="apps"]').dispatch('click');
            assert.equal(cnt(winMap, 'message'), 1);
            return true;
        };
        await UI.openManager(null, { tab: 'apps', app: 'x-radio' });
        assert.ok(sessions.every(r => r.destroyed >= 1), 'every preview session destroyed on Studio close');
        for (const t of ['message', 'blur', 'beforeunload']) assert.equal(cnt(winMap, t), 0, `leaked window ${t}`);
        for (const t of ['pointerdown', 'click', 'keydown']) assert.equal(cnt(docMap, t), 0, `leaked document ${t}`);
    } finally {
        globalThis.window = origWin;
        docObj.addEventListener = origDocAdd;
        docObj.removeEventListener = origDocRm;
        docObj.createElement = origCreateElement;
        await UI.initSettingsUi(IDX.api);
    }
});

test('P4B.3: ui-plot app-owned badges, newsletter edit/pause/unsubscribe, and ui-assist SKIP', async () => {
    resetSt();
    const m = makeChat();
    m.events.push(EVENTS.newEvent({ id: 'ev1', name: 'App Party', enabled: true, tokens: 500, maxTokens: 500, source: { appId: 'x-radio', owner: 'alice' } }));
    m.rules.push(Object.assign(IDX.api.newRule({ id: 'r1', name: 'App Ping', enabled: true }), { maxTokens: 300, source: { appId: 'x-radio', owner: 'alice' } }));
    m.appCadence.push({
        id: 'sub1', isSubscription: true, name: 'Signal Weekly', label: 'Signal Weekly',
        channel: 'mail', space: 'mail', target: 'alice', owner: 'alice', who: 'alice',
        prompt: 'New indie tracks', every: 4, unit: 'turns', tokens: 450, maxTokens: 450,
        enabled: true, paused: false, source: { appId: 'x-radio', owner: 'alice' },
    });
    m.appCadence.push({
        id: 'sub2', isSubscription: true, name: 'Secret Digest', target: 'ghost', owner: 'ghost',
        prompt: 'obsidian_harbor_syndicate_boss', every: 2, unit: 'days', tokens: 300, maxTokens: 300,
        enabled: true, paused: false, source: { appId: 'x-radio', owner: 'ghost' },
    });

    const host = makeNode('div');
    UIPLOT.renderEventsTab(host, IDX.api, { focusEvent: '__cadence' });
    assertCleanHtml(host.innerHTML, 'plot:cadence');
    assert.ok(host.querySelector('[data-sub-badge]'));
    assert.ok(host.querySelector('[data-app-badge="x-radio"]'));
    assert.ok(host.innerHTML.includes('≤450 tok'));
    assert.ok(host.innerHTML.includes('2 newsletters'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!host.innerHTML.includes('Nightcaller'));

    // Edit maxTokens (clamped to 1500) & every (min 2 for turns)
    const capInp = host.querySelector('[data-cad="sub1"] [data-cf="maxTokens"]');
    capInp.value = '5000'; await capInp.dispatch('change');
    assert.equal(m.appCadence[0].maxTokens, 1500);
    assert.equal(m.appCadence[0].tokens, 1500);
    const evInp = host.querySelector('[data-cad="sub1"] [data-cf="every"]');
    evInp.value = '1'; await evInp.dispatch('change');
    assert.equal(m.appCadence[0].every, 2);

    // Pause / Resume / Unsubscribe
    await host.querySelector('[data-ev="subtoggle"][data-id="sub1"]').dispatch('click');
    assert.equal(m.appCadence[0].paused, true);
    const ex = STUDIO.explainAutomation(IDX.api, 'cadence', 'sub1');
    assert.equal(ex.ok, false);
    await host.querySelector('[data-ev="subtoggle"][data-id="sub1"]').dispatch('click');
    assert.equal(m.appCadence[0].paused, false);
    assert.equal(m.appCadence[0].enabled, true);

    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-ev="subunsub"][data-id="sub1"]').dispatch('click');
    assert.ok(!m.appCadence.some(c => c.id === 'sub1'));

    // App-owned event & rule detail views show badge
    await host.querySelector('[data-evsel="ev1"]').dispatch('click');
    assert.ok(host.querySelector('.phx-cast-edit [data-app-badge="x-radio"]'));
    await host.querySelector('[data-evsel="rule:r1"]').dispatch('click');
    assert.ok(host.querySelector('.phx-cast-edit [data-app-badge="x-radio"]'));

    // ui-assist SKIP covers custom-app code/JSON/prompt/blueprint textareas
    const aWrap = makeNode('div');
    aWrap.innerHTML = `
      <textarea class="text_pole" data-acode="js"></textarea>
      <textarea class="text_pole" data-adata></textarea>
      <textarea class="text_pole" data-aedit></textarea>
      <textarea class="text_pole" data-abp-state></textarea>
      <textarea class="text_pole" data-abp="summary"></textarea>
      <textarea class="text_pole" data-an="request"></textarea>
      <textarea class="text_pole" data-ap="context"></textarea>
    `;
    UIASSIST.enhanceAssist(aWrap, IDX.api);
    for (const sel of ['[data-acode]', '[data-adata]', '[data-aedit]', '[data-abp-state]', '[data-abp]', '[data-an="request"]']) {
        assert.equal(aWrap.querySelector(sel).dataset.aienh, undefined, `ui-assist must skip ${sel}`);
    }
    assert.equal(aWrap.querySelector('[data-ap="context"]').dataset.aienh, '1');

    // ui-assist formText excludes [data-acode], [data-adata], and customUrl fields
    const fWrap = makeNode('div', { class: 'phx-cast-edit' });
    fWrap.innerHTML = `
      <input class="text_pole" data-ap="label" value="KeepMeLabel">
      <input class="text_pole" data-s="ai.customUrl" value="https://secret-ai.example/v1">
      <input class="text_pole" data-cc-set="ai.tiers.coding.customUrl" value="https://secret-tier.example/v1">
      <textarea class="text_pole" data-acode="js">SECRET_APP_CODE_999</textarea>
      <textarea class="text_pole" data-adata>{"secret":"APP_DATA_999"}</textarea>
      <textarea class="text_pole" data-ap="context">ctx</textarea>
    `;
    let seenForm = '';
    const assistApi = Object.assign(Object.create(IDX.api), IDX.api, {
        assistField: async ({ form }) => { seenForm = form; return ''; },
    });
    UIASSIST.enhanceAssist(fWrap, assistApi);
    await fWrap.querySelector('[data-ai="generate"]').dispatch('click');
    assert.ok(seenForm.includes('KeepMeLabel'));
    assert.ok(!seenForm.includes('secret-ai.example'));
    assert.ok(!seenForm.includes('secret-tier.example'));
    assert.ok(!seenForm.includes('SECRET_APP_CODE_999'));
    assert.ok(!seenForm.includes('APP_DATA_999'));
    docObj.createElement = origCreateElement;
});

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

test('P4B.3 regression: H1 section/line mapping, M5 errorContext/blueprint redaction, and L4 preview log invariants', async () => {
    resetSt();
    const m = makeChat();
    const key = addCustomApp(m, 'radio', {
        html: '<div>line1</div>\n<button id="h2">HTML_LINE_2</button>\n<p>line3</p>',
        js: 'const j1 = 1;\nconst j2 = "JS_LINE_2";\nconst j3 = 3;',
    });
    const code = { html: m.appProfiles[key].html, css: '', js: m.appProfiles[key].js };

    // H1: buildErrorContext respects section: js, html, shim, and absent fallback
    const jsCtx = UIAPV.buildErrorContext(IDX.api, { section: 'js', line: 2, col: 4, message: 'boom' }, code, m);
    assert.equal(jsCtx.section, 'js');
    assert.equal(jsCtx.line, 2);
    assert.ok(jsCtx.snippet.includes('JS_LINE_2'));
    assert.ok(!jsCtx.snippet.includes('HTML_LINE_2'));

    const htmlCtx = UIAPV.buildErrorContext(IDX.api, { section: 'html', line: 2, col: 1, message: 'bad tag' }, code, m);
    assert.equal(htmlCtx.section, 'html');
    assert.equal(htmlCtx.line, 2);
    assert.ok(htmlCtx.snippet.includes('HTML_LINE_2'));
    assert.ok(!htmlCtx.snippet.includes('JS_LINE_2'));

    const shimCtx = UIAPV.buildErrorContext(IDX.api, { section: 'shim', line: 2, col: 7, message: 'shim fault' }, code, m);
    assert.equal(shimCtx.section, 'shim');
    assert.equal(shimCtx.line, 0, 'shim raw doc line kept out of app-section line');
    assert.equal(shimCtx.shimLine, 2);
    assert.equal(shimCtx.snippet, '');
    const shimPrompt = AP.buildEditPrompt({ app: Object.assign({ id: key, label: 'Radio' }, code), request: 'Fix', errorContext: shimCtx });
    assert.ok(!shimPrompt.includes('(JS:2)'), 'shim error must not be labeled JS:2 in edit prompt');
    assert.ok(!shimPrompt.includes('Surrounding code:'), 'shim error must not inject a misleading JS snippet');

    const fbHtml = UIAPV.buildErrorContext(IDX.api, { line: 2, message: 'no sec' }, { html: code.html, js: '' }, m);
    assert.equal(fbHtml.section, 'html');
    assert.ok(fbHtml.snippet.includes('HTML_LINE_2'));

    // H1: log labels (JS L, HTML L, shim L, and bare L) + editBusy disables Fix buttons
    const logHtml = UIAPV.renderPreviewLogHtml([
        { at: 10, kind: 'console', level: 'error', section: 'js', line: 2, col: 3, message: 'e1' },
        { at: 20, kind: 'console', level: 'error', section: 'html', line: 2, message: 'e2' },
        { at: 30, kind: 'console', level: 'error', section: 'shim', line: 14, message: 'e3' },
        { at: 40, kind: 'console', level: 'error', line: 5, message: 'e4' },
    ], { m, editBusy: true });
    assert.ok(logHtml.includes('JS L2:3'));
    assert.ok(logHtml.includes('HTML L2'));
    assert.ok(logHtml.includes('shim L14'));
    assert.ok(logHtml.includes('>L5<'));
    const busyNode = makeNode('div');
    busyNode.innerHTML = logHtml;
    assert.ok(busyNode.querySelectorAll('[data-apv="fix"], [data-apv="fix-latest"]').every(b => b.disabled), 'editBusy disables all Fix buttons');

    // H1 + Pass 2: handleMessage requires origin === 'null' and carries section through
    const built = IDX.api.buildCustomAppPreview({ appId: key, ownerId: 'alice', captureConsole: true });
    assert.ok(built.wrapped && built.htmlStartLine > 0 && built.jsStartLine > built.htmlStartLine);
    const seen = [];
    const sess = IDX.api.createAppPreviewSession({ appId: key, ownerId: 'alice', dryRun: true, onLog: e => seen.push(e) });
    const fakeWin = { postMessage: () => {} };
    const fakeFrame = makeNode('iframe');
    fakeFrame.contentWindow = fakeWin;
    sess.attach(fakeFrame);
    sess.build();
    await sess.handleMessage({ source: fakeWin, origin: 'https://evil.example', data: { phxApp: 'console', level: 'error', section: 'html', line: 2, message: 'blocked' } });
    assert.equal(seen.length, 0, 'non-null origin rejected');
    await sess.handleMessage({ source: fakeWin, origin: 'null', data: { phxApp: 'console', level: 'error', section: 'html', line: 2, col: 3, message: 'ok-html' } });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].section, 'html');
    assert.equal(seen[0].line, 2);
    sess.destroy();

    // M5: buildErrorContext redacts message and stack (with aboutId and secret names)
    const spoilCtx = UIAPV.buildErrorContext(IDX.api, {
        owner: 'ghost', section: 'js', line: 1,
        message: 'Failed calling Bob handler',
        stack: 'at Aurelia (obsidian_harbor_syndicate_boss:1:1)',
    }, code, m);
    assert.ok(!spoilCtx.message.includes('Bob'));
    assert.ok(!spoilCtx.stack.includes('Aurelia'));
    assert.ok(!spoilCtx.stack.includes('obsidian_harbor_syndicate_boss'));

    // M5: blueprintCardHtml redacts stateShape
    const bpHtml = UIAPPST.blueprintCardHtml({
        label: 'Safe', stateShape: { boss: 'obsidian_harbor_syndicate_boss', alias: 'Aurelia' },
    }, IDX.api, { m });
    assert.ok(!bpHtml.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!bpHtml.includes('Aurelia'));
    assert.ok(bpHtml.includes('[Hidden — spoiler-safe mystery]'));

    // L4: NON_FIXABLE_CODES
    for (const c of ['budget_exceeded', 'cancelled', 'unavailable', 'no_chat', 'inline_readonly', 'secret_leak', 'limit_reached', 'busy', 'rate_limited', 'permission_denied', 'gesture_required']) {
        assert.equal(UIAPV.isFixableError({ kind: 'rpc', ok: false, code: c }), false, `${c} must not be fixable`);
    }
    assert.equal(UIAPV.isFixableError({ kind: 'rpc', ok: false, code: 'invalid_payload' }), true);

    // L4: (shown of total) denominator uses all.length + pops.length, and merges newest-first
    const many = Array.from({ length: 65 }, (_, i) => ({ at: (i + 1) * 10, kind: 'console', level: 'log', message: `m${i}` }));
    const pops = [
        { key: 'pk1', at: 5, kind: 'console', level: 'error', fromPopout: true, message: 'OLD_POP' },
        { key: 'pk2', at: 9999, kind: 'console', level: 'error', fromPopout: true, message: 'NEW_POP' },
    ];
    const denNode = makeNode('div');
    denNode.innerHTML = UIAPV.renderPreviewLogHtml(many, { popoutErrors: pops });
    assert.ok(denNode.innerHTML.includes('(52 of 67)'), 'denominator includes popoutErrors');
    const rows = denNode.querySelectorAll('[data-apv-row]');
    assert.ok(rows[0].innerHTML.includes('NEW_POP'), 'newest popout error sorted first');
    assert.ok(rows[rows.length - 1].innerHTML.includes('OLD_POP'), 'oldest popout error sorted last');

    // L4: at === 0 kept when since === 0; stable key survives shifted consoleLog; clearLog hides at === 0
    const raw0 = { at: 0, appId: key, owner: 'alice', level: 'error', section: 'html', line: 2, message: 'ZERO_AT' };
    const raw1 = { at: 100, appId: key, owner: 'alice', level: 'error', section: 'js', line: 1, message: 'FIRST_POP' };
    IDX.state.appBridge.consoleLog.push(raw0, raw1);
    const pList = UIAPV.popoutErrorsForApp(IDX.api, key, { since: 0 });
    assert.equal(pList.length, 2);
    assert.equal(pList[0].message, 'ZERO_AT');
    assert.equal(pList[0].section, 'html');
    const mount = UIAPV.createAppPreviewMount({ api: IDX.api, alive: () => true, getMem: () => m });
    const pHost = makeNode('div');
    const appObj = IDX.api.appProfiles().find(x => x.id === key);
    pHost.innerHTML = mount.renderHtml({ app: appObj });
    mount.mount(pHost, { app: appObj });
    const fixBtn0 = pHost.querySelector(`[data-fix-key="${pList[0].key}"]`);
    assert.ok(fixBtn0);
    // Push 12 newer errors so raw0 shifts out of the last-10 window and indices shift
    for (let i = 0; i < 12; i++) {
        IDX.state.appBridge.consoleLog.push({ at: 200 + i, appId: key, owner: 'alice', level: 'error', message: `SHIFT_${i}` });
    }
    const looked = mount.getErrorEntry('pop', fixBtn0.dataset.fixIdx, fixBtn0.dataset.fixKey);
    assert.equal(looked && looked.message, 'ZERO_AT', 'stable key resolves original popout error after shift');
    mount.clearLog();
    assert.equal(mount.getLatestError(), null, 'clearLog hides at === 0 and existing popout errors');
    mount.destroy();
});

test('P4B.3 regression: H2 async race guards, sibling disabling, and M4 editState/opts.base/fromPopout', async () => {
    resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');
    addCustomApp(m, 'notes', { label: 'Notes', html: '<p>Notes</p>', js: 'const n = 1;' });
    addCustomApp(m, 'club', { label: 'Club', kit: 'forum', html: '', css: '', js: '', data: { boards: [] } });

    const editCalls = [];
    let pendingEdit = null;
    let pendingCreate = null;
    let pendingBp = null;
    let pendingFill = null;
    let pendingWd = null;
    let pendingHome = null;
    let lastSessionOpts = null;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        createAppPreviewSession: opts => { lastSessionOpts = opts; return IDX.api.createAppPreviewSession(opts); },
        editApp: (id, req, opts) => { editCalls.push({ id, req, opts }); return pendingEdit ? pendingEdit.promise : Promise.resolve({ ok: false, error: 'none', failed: [] }); },
        createApp: () => pendingCreate.promise,
        blueprintApp: () => pendingBp.promise,
        fillApp: () => pendingFill.promise,
        generateWorldDesign: () => pendingWd.promise,
        themeAppsAI: () => pendingHome.promise,
    });
    const dirty = new Set();
    let allowLeave = true;
    const host = makeNode('div');
    const ui = {
        appSel: 'x-radio',
        setDirty: (k, on) => { if (on) dirty.add(k); else dirty.delete(k); },
        confirmLeave: async () => allowLeave,
    };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    try {
        // Seed a failed edit so retry & rewrite buttons exist, plus a console error
        host.querySelector('[data-aedit]').value = 'initial req';
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        lastSessionOpts.onLog({ at: 100, kind: 'console', level: 'error', section: 'js', line: 1, message: 'err1' });

        // Start edit with deferred confirmDialog -> siblings disabled BEFORE confirmDialog resolves, and onLog keeps Fix disabled
        host.querySelector('[data-acode="js"]').value = 'const dirty = 1;';
        await host.querySelector('[data-acode="js"]').dispatch('input');
        const cDef = deferred();
        stCtx.callGenericPopup = () => cDef.promise;
        pendingEdit = deferred();
        const runP = host.querySelector('[data-aa="edit-rewrite"]').dispatch('click');
        assert.equal(host.querySelector('[data-aa="aiedit"]').disabled, true);
        assert.equal(host.querySelector('[data-aa="edit-retry"]').disabled, true);
        assert.equal(host.querySelector('[data-aa="edit-rewrite"]').disabled, true);
        lastSessionOpts.onLog({ at: 101, kind: 'console', level: 'error', section: 'js', line: 2, message: 'err2' });
        assert.equal(host.querySelector('[data-apv="fix-latest"]').disabled, true, 'onLog keeps Fix disabled mid-flight');
        // Clicking sibling while busy is ignored
        const countBefore = editCalls.length;
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        assert.equal(editCalls.length, countBefore);

        // M4: cancel confirmDialog -> editState.mode stays 'patch', request stays 'initial req'
        cDef.resolve(false);
        await runP;
        assert.equal(editCalls.length, countBefore);
        assert.equal(host.querySelector('[data-aa="aiedit"]').disabled, false);
        // Trigger a redraw keeping code to inspect persisted editState
        host.querySelector('[data-ap="label"]').value = 'Pirate Radio 2';
        await host.querySelector('[data-ap="label"]').dispatch('change');
        assert.equal(host.querySelector('[data-ae="mode"]').value, 'patch', 'cancelled rewrite did not mutate editState.mode');
        assert.equal(host.querySelector('[data-aedit]').value, 'initial req');

        // H2: in-flight edit on x-radio switched to x-notes must NOT overwrite x-notes or leave it disabled
        stCtx.callGenericPopup = async () => true;
        pendingEdit = deferred();
        const flightP = host.querySelector('[data-aa="aiedit"]').dispatch('click');
        await Promise.resolve(); await Promise.resolve();
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        assert.equal(ui.appSel, 'x-notes');
        assert.equal(host.querySelector('[data-aa="aiedit"]').disabled, false, 'target app edit button not stuck disabled');
        host.querySelector('[data-acode="html"]').value = '<p>KeepNotes</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        pendingEdit.resolve({
            ok: true, id: 'x-radio',
            draft: { appId: 'x-radio', mode: 'patch', html: '<p>STALE</p>', css: '', js: '' },
            diff: { added: 1, removed: 0, summary: '+1 / -0', sections: {} },
        });
        await flightP;
        assert.equal(host.querySelector('[data-app-diff]'), null, 'stale draft ignored after app switch');
        assert.equal(host.querySelector('[data-acode="html"]').value, '<p>KeepNotes</p>');
        assert.equal(dirty.has('app-draft'), false);

        // H2: mismatched draft.appId is rejected even on same app
        pendingEdit = deferred();
        pendingEdit.resolve({
            ok: true, id: 'x-radio',
            draft: { appId: 'x-radio', mode: 'patch', html: '<p>WRONG</p>', css: '', js: '' },
            diff: { added: 1, removed: 0, summary: '+1 / -0', sections: {} },
        });
        host.querySelector('[data-aedit]').value = 'change notes';
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        assert.equal(host.querySelector('[data-app-diff]'), null, 'mismatched draft.appId rejected');

        // M4: Fix with AI on unsavedCodeDraft passes opts.base; fromPopout uses baseCodeOf(p) without opts.base
        IDX.state.appBridge.consoleLog.push({ at: 500, appId: 'x-notes', owner: 'alice', level: 'error', section: 'js', line: 1, message: 'pop err' });
        host.querySelector('[data-acode="js"]').value = 'const draftOnly = "DRAFT_JS";';
        await host.querySelector('[data-acode="js"]').dispatch('input');
        await host.querySelector('[data-aa="previewcode"]').dispatch('click');
        lastSessionOpts.onLog({ at: 600, kind: 'console', level: 'error', section: 'js', line: 1, message: 'draft err' });
        // Also verify M4 cancelled Fix does not overwrite sections
        const cssChk = host.querySelector('[data-aesec="css"]');
        cssChk.checked = false; await cssChk.dispatch('change');
        stCtx.callGenericPopup = async () => false;
        await host.querySelector('[data-apv="fix-latest"]').dispatch('click');
        assert.equal(host.querySelector('[data-aesec="css"]').checked, false);
        // Confirm Fix on draft error -> opts.base present
        stCtx.callGenericPopup = async () => true;
        pendingEdit = null;
        await host.querySelector('[data-apv="fix-latest"]').dispatch('click');
        const draftFix = editCalls[editCalls.length - 1];
        assert.ok(draftFix.opts.base, 'Fix on draft passes opts.base');
        assert.equal(draftFix.opts.base.js, 'const draftOnly = "DRAFT_JS";');
        assert.ok(draftFix.opts.errorContext.snippet.includes('DRAFT_JS'));
        // Confirm Fix on pop-out error while still previewing draft -> uses saved code, no opts.base
        const popFixBtn = host.querySelector('[data-apv="fix"][data-fix-src="pop"]');
        assert.ok(popFixBtn);
        await popFixBtn.dispatch('click');
        const popFix = editCalls[editCalls.length - 1];
        assert.equal(popFix.opts.base, undefined, 'fromPopout omits opts.base');
        assert.ok(popFix.opts.errorContext.snippet.includes('const n = 1;'));

        // H2: newBusy disables blueprint/create; create jump gated on canLeave() when user switched away
        await host.querySelector('[data-aa="newform"]').dispatch('click');
        pendingBp = deferred();
        const bpP = host.querySelector('[data-aa="blueprint"]').dispatch('click');
        assert.equal(host.querySelector('[data-aa="blueprint"]').disabled, true);
        assert.equal(host.querySelector('[data-aa="create"]').disabled, true);
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        pendingBp.resolve({ ok: true, blueprint: { label: 'Later', screens: [], features: [] } });
        await bpP;
        assert.equal(ui.appSel, 'x-notes');
        assert.equal(dirty.has('app-blueprint'), false);

        await host.querySelector('[data-aa="newform"]').dispatch('click');
        assert.equal(dirty.has('app-blueprint'), true, 'returning to __new re-marks ready blueprint dirty');
        pendingCreate = deferred();
        const crP = host.querySelector('[data-aa="bp-build"]').dispatch('click');
        assert.equal(host.querySelector('[data-aa="bp-build"]').disabled, true);
        assert.equal(host.querySelector('[data-aa="create"]').disabled, true);
        assert.equal(host.querySelector('[data-aa="blueprint"]').disabled, true);
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        host.querySelector('[data-acode="html"]').value = '<p>UnsavedDuringCreate</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        allowLeave = false;
        const createdId = addCustomApp(m, 'later', { label: 'Later' });
        pendingCreate.resolve({ ok: true, id: createdId });
        await crP;
        assert.equal(ui.appSel, 'x-notes', 'denied canLeave keeps user on current app');
        assert.equal(host.querySelector('[data-acode="html"]').value, '<p>UnsavedDuringCreate</p>');
        assert.ok(host.querySelector('[data-asel="x-later"]'), 'new app appears in sidebar');

        // H2: fill, wd-gen, hometheme do not clobber another app's unsaved edits
        allowLeave = true;
        await host.querySelector('[data-asel="x-club"]').dispatch('click');
        pendingFill = deferred();
        const fillP = host.querySelector('[data-aa="fill"]').dispatch('click');
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        host.querySelector('[data-acode="html"]').value = '<p>StayOnNotes</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        const notesFrame = host.querySelector('[data-apv-frame]');
        pendingFill.resolve(true);
        await fillP;
        assert.strictEqual(host.querySelector('[data-apv-frame]'), notesFrame, 'fill for other app does not redraw current app');

        await host.querySelector('[data-asel="__design"]').dispatch('click');
        pendingWd = deferred();
        const wdP = host.querySelector('[data-aa="wd-gen"]').dispatch('click');
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        const notesFrame2 = host.querySelector('[data-apv-frame]');
        IDX.api.saveWorldDesign({ motif: 'bg-done', source: 'ai' });
        pendingWd.resolve(true);
        await wdP;
        assert.strictEqual(host.querySelector('[data-apv-frame]'), notesFrame2, 'wd-gen keeps current app DOM');
        assert.equal(host.querySelector('[data-asel="__design"] small').textContent, 'ai');

        await host.querySelector('[data-asel="__home"]').dispatch('click');
        pendingHome = deferred();
        const hmP = host.querySelector('[data-aa="hometheme"]').dispatch('click');
        await host.querySelector('[data-asel="x-notes"]').dispatch('click');
        host.querySelector('[data-acode="html"]').value = '<p>KeepAfterHome</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        pendingHome.resolve(true);
        await hmP;
        assert.equal(host.querySelector('[data-acode="html"]').value, '<p>KeepAfterHome</p>');
    } finally {
        ctrl.destroy();
    }
});

test('P4B.3 regression: M1 preview live/owner/draft safety, M2 destroy/dirty cleanup, and M3 images perm reload', async () => {
    resetSt();
    const m = makeChat();
    const key = addCustomApp(m, 'radio');

    // M1 (1): empty previewOwners restricts setOwner to 'preview' and disables Test live
    const emptyM = MEM.emptyMemory('empty-owners');
    emptyM.cast.corp = { id: 'corp', name: 'Corp', hasPhone: true, kind: 'entity' };
    emptyM.appProfiles[key] = Object.assign({}, m.appProfiles[key]);
    IDX.state.memory.mem = emptyM;
    const eMount = UIAPV.createAppPreviewMount({ api: IDX.api, alive: () => true, getMem: () => emptyM });
    const eHost = makeNode('div');
    const eApp = { id: key, label: 'Radio', html: '<p>hi</p>', css: '', js: '' };
    eHost.innerHTML = eMount.renderHtml({ app: eApp });
    eMount.mount(eHost, { app: eApp });
    assert.equal(eMount.getOwnerId(), 'preview');
    assert.equal(eMount.setOwner('phantom'), false, 'rejects arbitrary owner when no valid owners');
    assert.equal(eMount.setOwner('preview'), true);
    assert.equal(eHost.querySelector('[data-apv="live"]').disabled, true);
    let asked = 0;
    stCtx.callGenericPopup = async () => { asked++; return true; };
    assert.equal(await eMount.toggleLive(), false);
    assert.equal(asked, 0);
    assert.equal(eMount.isDryRun(), true);
    eMount.destroy();

    // M1 (2) & (3) + mount() calls pickOwner + M2 destroy blanks srcdoc
    IDX.state.memory.mem = m;
    const mount = UIAPV.createAppPreviewMount({ api: IDX.api, alive: () => true, getMem: () => m });
    const pHost = makeNode('div');
    const appObj = IDX.api.appProfiles().find(x => x.id === key);
    // Call mount() directly without renderHtml() to confirm pickOwner runs
    pHost.innerHTML = UIAPV.previewPaneHtml({ m });
    const s1 = mount.mount(pHost, { app: appObj });
    assert.equal(mount.getOwnerId(), 'alice', 'mount() calls pickOwner');

    // toggleLive aborts if session changes across confirmDialog
    const cDef = deferred();
    stCtx.callGenericPopup = () => cDef.promise;
    const tP = mount.toggleLive();
    const s2 = mount.mount(pHost, { app: appObj });
    assert.notStrictEqual(s2, s1);
    cDef.resolve(true);
    assert.equal(await tP, false, 'stale toggleLive aborted after session change');
    assert.equal(mount.isDryRun(), true);

    // toggleLive replaces iframe so queued postMessage from old dry-run contentWindow is dropped
    const oldFrame = pHost.querySelector('[data-apv-frame]');
    const oldWin = { postMessage: () => {} };
    oldFrame.contentWindow = oldWin;
    stCtx.callGenericPopup = async () => true;
    assert.equal(await mount.toggleLive(), true);
    assert.equal(mount.isDryRun(), false);
    const newFrame = pHost.querySelector('[data-apv-frame]');
    assert.notStrictEqual(newFrame, oldFrame);
    assert.equal(oldFrame.srcdoc, '');
    const handled = await s2.handleMessage({ source: oldWin, origin: 'null', data: { phxApp: 'save', state: { pwn: 1 } } });
    assert.equal(handled, false, 'queued message from old dry-run iframe rejected');

    // M1 (3): switching to a draft (or new draft object) resets dryRun = true
    const d1 = { html: '<p>d1</p>', css: '', js: '' };
    const d2 = { html: '<p>d2</p>', css: '', js: '' };
    mount.setSource('draft', d1);
    assert.equal(mount.isDryRun(), true, 'switching saved -> draft resets dryRun');
    await mount.toggleLive();
    assert.equal(mount.isDryRun(), false);
    mount.setSource('draft', d2);
    assert.equal(mount.isDryRun(), true, 'switching to new draft resets dryRun');
    await mount.toggleLive();
    assert.equal(mount.isDryRun(), false);
    pHost.innerHTML = mount.renderHtml({ app: appObj, draft: { html: '<p>d3</p>', css: '', js: '' }, forceSource: 'draft' });
    assert.equal(mount.isDryRun(), true, 'renderHtml with new draft resets dryRun');
    mount.mount(pHost, { app: appObj, draft: d2 });
    const mountedFrame = pHost.querySelector('[data-apv-frame]');
    assert.ok(mountedFrame.srcdoc.length > 0);
    mount.destroy();
    assert.equal(mountedFrame.srcdoc, '', 'M2: destroy() blanks iframe.srcdoc');

    // M3: changing images permission reloads preview; notify does not; M2: cleanup clears all dirty flags
    let builds = 0;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        createAppPreviewSession: opts => {
            const real = IDX.api.createAppPreviewSession(opts);
            const origB = real.build.bind(real);
            real.build = o => { builds++; return origB(o); };
            return real;
        },
    });
    const dirty = new Set();
    const host = makeNode('div');
    const ctrl = UIAPPS.renderAppsTab(host, api, { appSel: key, setDirty: (k, on) => { if (on) dirty.add(k); else dirty.delete(k); } });
    const b0 = builds;
    const nSel = host.querySelector('[data-aperm="notify"]');
    nSel.value = 'allow'; await nSel.dispatch('change');
    assert.equal(builds, b0, 'notify perm change does not reload preview');
    const iSel = host.querySelector('[data-aperm="images"]');
    iSel.value = 'off'; await iSel.dispatch('change');
    assert.equal(builds, b0 + 1, 'images perm change reloads preview to refresh allowlist');
    host.querySelector('[data-acode="html"]').value = '<p>dirty</p>';
    await host.querySelector('[data-acode="html"]').dispatch('input');
    assert.equal(dirty.has('app-code'), true);
    ctrl.destroy();
    assert.equal(dirty.size, 0, 'M2: ui-apps cleanup clears all dirty flags');

    // M2: checkChat() and wipeChatMemory() clear chat dirty flags in openManager (no confirmLeave on close)
    await UI.initSettingsUi(IDX.api);
    let closeConfirms = 0;
    let onClosingFn = null;
    stCtx.callGenericPopup = async (arg, type, _v, opts) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) { closeConfirms++; return true; }
        onClosingFn = opts && opts.onClosing;
        arg.querySelector('[data-acode="html"]').value = '<p>unsaved</p>';
        await arg.querySelector('[data-acode="html"]').dispatch('input');
        IDX.state.chatEpoch++;
        UI.syncSettingsUi();
        assert.equal(await onClosingFn(), true);
        assert.equal(closeConfirms, 0, 'checkChat cleared app-code dirty without prompting');
        return true;
    };
    await UI.openManager(null, { tab: 'apps', app: key });

    // Also verify wipeChatMemory clears group dirty flag
    stCtx.callGenericPopup = async (arg, type, _v, opts) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) { closeConfirms++; return true; }
        await arg.querySelector('[data-gnew]').dispatch('click');
        const gn = arg.querySelector('[data-g="name"]');
        gn.value = 'Temp Group'; await gn.dispatch('input');
        UI.wipeChatMemory(IDX.api);
        assert.equal(await opts.onClosing(), true);
        assert.equal(closeConfirms, 0, 'wipeChatMemory cleared group dirty flag');
        return true;
    };
    await UI.openManager(null, { tab: 'groups' });
});

test('P4B.3 regression: M6 spoiler redaction across budget, settings, plot, rules, and apps + L2 plot/rules/delete', async () => {
    resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');
    // App installed only on hidden mystery ghost, and one on ghost + alice
    m.appProfiles['x-secret'] = { id: 'secret', label: 'GhostOnly', icon: '👻', color: '#333333', source: 'custom', html: '<p>s</p>', css: '', js: '' };
    m.phones.ghost = { apps: [{ id: 'secret', label: 'GhostOnly', icon: '👻', color: '#333333', html: '<p>s</p>', css: '', js: '' }, Object.assign({}, m.appProfiles['x-radio'])], appState: {} };

    // Ghost-linked automations mentioning Bob (linkedTo of ghost) and secret-name appId
    m.appCadence.push(
        {
            id: 'sub_far', isSubscription: true, name: 'Bob weekly', label: 'Bob weekly',
            target: 'ghost', owner: 'ghost', prompt: 'Ask Bob', every: 30, unit: 'turns',
            tokens: 0, maxTokens: 0, enabled: true, paused: false, source: { appId: 'x-aurelia', owner: 'ghost' },
        },
        {
            id: 'cad_app', space: 'forum', who: 'ai', prompt: 'obsidian_harbor_syndicate_boss',
            every: 5, tokens: 200, maxTokens: 250, enabled: true, paused: false, source: { appId: 'x-aurelia', owner: 'ghost' },
        },
    );
    m.events.push(EVENTS.newEvent({
        id: 'ev_g', name: 'Meet Bob', prompt: 'Tell Bob about pier', targets: ['ghost'],
        enabled: true, tokens: 400, maxTokens: 400, source: { appId: 'x-aurelia', owner: 'ghost' },
    }));
    m.rules.push(Object.assign(IDX.api.newRule({
        id: 'ru_g', name: 'Ping Bob', enabled: true,
        then: { action: 'social', prompt: 'Mention Bob tonight' },
    }), { maxTokens: 300, source: { appId: 'x-aurelia', owner: 'ghost' } }));
    BUD.enqueueDeferred(m, { type: 'cadence', kind: 'app-ai', dedupeKey: 'cadence:sub_far', label: 'Newsletter: Bob weekly', est: 500, payload: { id: 'sub_far' } });

    // M6: ui-budget beyondHorizon, adjust plan redLbl, and renderQueue
    const ovHtml = UIBUD.costCenterHtml(IDX.api, {
        sub: 'overview',
        plan: {
            ok: true, fits: true, beforeWorst: 1000, afterWorst: 500, reason: 'ok',
            spacingChanges: [{ key: 'cadence:sub_far', label: 'Newsletter: Bob weekly', from: 30, to: 40 }],
            changes: [{ key: 'cadence:sub_far', label: 'Newsletter: Bob weekly', from: 400, to: 200 }],
        },
    });
    assert.ok(!ovHtml.includes('Bob weekly'), 'beyondHorizon and adjust plan redact linkedTo via aboutId');
    assert.ok(!ovHtml.includes('x-aurelia'), 'appId spoiler redacted in overview');

    const qHtml = UIBUD.costCenterHtml(IDX.api, {
        sub: 'queue',
        dry: {
            turn: 10, firedToday: 0, perDay: 0, paused: false,
            events: [{ id: 'ev_g', name: 'Meet Bob', due: false, why: 'waiting on Bob', triggers: { mode: 'all', items: [{ ok: false, text: 'Bob present' }] } }],
            rules: [{ id: 'ru_g', name: 'Ping Bob', ok: false, usesAi: true, why: 'no' }],
            outreach: [], cadences: [{ id: 'sub_far', name: 'Bob weekly', due: false, why: 'in 30' }], quests: [],
        },
    });
    assert.ok(!qHtml.includes('Bob weekly'));
    assert.ok(!qHtml.includes('Meet Bob'));
    assert.ok(!qHtml.includes('Ping Bob'));
    assert.ok(!qHtml.includes('Bob present'));
    assert.ok(!qHtml.includes('waiting on Bob'));

    // M6: ui-settings autosHtml mirrors aboutId logic & redacts srcApp
    const ah = SETUI.autosHtml(IDX.api);
    assert.ok(!ah.includes('Meet Bob'));
    assert.ok(!ah.includes('Ping Bob'));
    assert.ok(!ah.includes('x-aurelia'));

    // M6 + L2: ui-plot redaction, unchanged placeholder no-op, allowlist, clamp, MIN_AUTOMATION_TOKENS, restore fallback, redrawBudget, userEdited
    let budRedraws = 0;
    const pApi = Object.assign(Object.create(IDX.api), IDX.api, { redrawBudget: () => { budRedraws++; } });
    const pHost = makeNode('div');
    UIPLOT.renderEventsTab(pHost, pApi, { focusEvent: '__cadence' });
    assert.ok(!pHost.innerHTML.includes('Bob weekly'));
    assert.ok(!pHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.ok(!pHost.innerHTML.includes('x-aurelia'));
    const nmInp = pHost.querySelector('[data-cad="sub_far"] [data-cf="name"]');
    assert.equal(nmInp.dataset.cfRedacted, '1');
    await nmInp.dispatch('change');
    assert.equal(m.appCadence[0].name, 'Bob weekly', 'unchanged redacted name does not overwrite');
    const prInp = pHost.querySelector('[data-cad="sub_far"] [data-cf="prompt"]');
    await prInp.dispatch('change');
    assert.equal(m.appCadence[0].prompt, 'Ask Bob', 'unchanged redacted prompt does not overwrite');

    // L2: restore fallback Number(c.maxTokens) || Number(c.tokens) || 600
    const mtInp = pHost.querySelector('[data-cad="sub_far"] [data-cf="maxTokens"]');
    mtInp.value = ''; await mtInp.dispatch('change');
    assert.equal(mtInp.value, '600');
    mtInp.value = '300'; await mtInp.dispatch('change');
    assert.ok(budRedraws >= 1, 'maxTokens edit calls redrawBudget');
    const b1 = budRedraws;
    const uSel = pHost.querySelector('[data-cad="sub_far"] [data-cf="unit"]');
    uSel.value = 'days'; await uSel.dispatch('change');
    assert.equal(budRedraws, b1 + 1, 'unit edit calls redrawBudget');

    // L2: non-sub cadence MIN_AUTOMATION_TOKENS (50), clamp to c.maxTokens, allowlist ignores unknown/proto
    const tokInp = pHost.querySelector('[data-cad="cad_app"] [data-cf="tokens"]');
    assert.equal(tokInp.getAttribute('min'), String(AB.MIN_AUTOMATION_TOKENS));
    assert.equal(tokInp.getAttribute('max'), '250');
    tokInp.value = '999'; await tokInp.dispatch('change');
    assert.equal(m.appCadence[1].tokens, 250);
    tokInp.value = '10'; await tokInp.dispatch('change');
    assert.equal(m.appCadence[1].tokens, 50);
    const fakeCf = makeNode('input', { 'data-cf': 'evilField' });
    fakeCf.value = 'pwn';
    pHost.querySelector('[data-cad="cad_app"]').appendChild(fakeCf);
    await fakeCf.dispatch('change');
    assert.equal(m.appCadence[1].evilField, undefined);
    const enChk = pHost.querySelector('[data-cad="cad_app"] [data-cf="enabled"]');
    const b2 = budRedraws;
    enChk.checked = false; await enChk.dispatch('change');
    assert.equal(budRedraws, b2 + 1, 'enabled edit calls redrawBudget');

    // M6 + L2: app-owned evForm redaction & userEdited
    await pHost.querySelector('[data-evsel="ev_g"]').dispatch('click');
    const evName = pHost.querySelector('[data-e="name"]');
    const evPrompt = pHost.querySelector('[data-e="prompt"]');
    assert.equal(evName.dataset.eRedacted, '1');
    assert.equal(evPrompt.dataset.eRedacted, '1');
    await evName.dispatch('change');
    assert.equal(m.events[0].name, 'Meet Bob');
    assert.equal(m.events[0].userEdited, undefined);
    evName.value = 'Harbor Meetup'; await evName.dispatch('change');
    assert.equal(m.events[0].userEdited, true);

    // M6 + L2: app-owned rule redaction & userEdited
    const rHost = makeNode('div');
    UIRULES.renderRulesTab(rHost, pApi, { onlyRule: 'ru_g' });
    assert.ok(!rHost.innerHTML.includes('Ping Bob'));
    assert.ok(!rHost.innerHTML.includes('Mention Bob tonight'));
    assert.ok(!rHost.innerHTML.includes('x-aurelia'));
    const rPrompt = rHost.querySelector('[data-r="then.prompt"]');
    assert.equal(rPrompt.dataset.rRedacted, '1');
    await rPrompt.dispatch('change');
    assert.equal(m.rules[0].then.prompt, 'Mention Bob tonight');
    assert.equal(m.rules[0].userEdited, undefined);
    rPrompt.value = 'Safe post'; await rPrompt.dispatch('change');
    assert.equal(m.rules[0].userEdited, true);

    // M6: openphone skips hidden mystery; L2: ownedCounts & removeOwned: false copy
    const opened = [];
    const aApi = Object.assign(Object.create(IDX.api), IDX.api, { openPopout: o => opened.push(o) });
    IDX.state.pop.pov = 'ghost';
    const aHost = makeNode('div');
    const aCtrl = UIAPPS.renderAppsTab(aHost, aApi, { appSel: 'x-secret' });
    try {
        assert.equal(aHost.querySelector('[data-aa="openphone"]').disabled, true, 'ghost-only app cannot openphone');
        await aHost.querySelector('[data-aa="openphone"]').dispatch('click');
        assert.equal(opened.length, 0);
        await aHost.querySelector('[data-asel="x-radio"]').dispatch('click');
        assert.equal(aHost.querySelector('[data-ainst="ghost"]'), null);
        assert.equal(aHost.querySelectorAll('label label').length, 0, 'no nested <label> in app editor');
        await aHost.querySelector('[data-aa="openphone"]').dispatch('click');
        assert.deepEqual(opened, [{ screen: 'x-radio', pov: 'alice' }]);

        m.events.push(EVENTS.newEvent({ id: 'ev_r_keep', name: 'Edited', userEdited: true, source: { appId: 'x-radio', owner: 'alice' } }));
        m.events.push(EVENTS.newEvent({ id: 'ev_r_rem', name: 'Fresh', source: { appId: 'x-radio', owner: 'alice' } }));
        let msg = '';
        stCtx.callGenericPopup = async h => { msg = String(h); return false; };
        await aHost.querySelector('[data-aa="delete"]').dispatch('click');
        assert.ok(msg.includes('automations (1)') && msg.includes('1 user-edited or already-run kept'));
        aHost.querySelector('[data-adel-owned]').checked = false;
        await aHost.querySelector('[data-aa="delete"]').dispatch('click');
        assert.ok(msg.includes('paused/disabled') && !msg.includes('detached'));
    } finally {
        aCtrl.destroy();
    }
});

test('P4B.3 regression: M7 drafts/blueprint/savecode/revert, L3 empty custom/kit, L6 in-place/focus/levers, L7 & Pass 1 contracts', async () => {
    const s = resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');
    addCustomApp(m, 'game1', { label: 'Game', kit: 'game', html: '', css: '', js: '', levers: { title: 'OldTitle' }, data: { scores: [] } });
    m.appProfiles['x-empty'] = { id: 'empty', label: 'Empty', icon: '📦', color: '#64748b', source: 'custom', html: '', css: '', js: '' };
    AP.pushAppRevision(m, 'x-empty', { label: 'Init', mode: 'manual', html: '<p>old</p>', css: '', js: '' });

    const estCalls = [];
    let nextEdit = null;
    let failApply = false;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        estimateCall: (kind, opts) => { estCalls.push({ kind, opts }); return IDX.api.estimateCall(kind, opts); },
        editApp: async () => nextEdit,
        applyAppDraft: (id, d, o) => failApply
            ? { ok: false, error: 'bad draft', validation: { ok: false, errors: [{ section: 'js', message: 'oops' }], breakouts: [] } }
            : IDX.api.applyAppDraft(id, d, o),
        blueprintApp: async () => ({ ok: true, blueprint: { label: 'BP', screens: [], features: [], stateShape: {} } }),
    });
    const dirty = new Set();
    let allowLeave = true;
    const host = makeNode('div');
    const ui = {
        appSel: '__new',
        setDirty: (k, on) => { if (on) dirty.add(k); else dirty.delete(k); },
        confirmLeave: async () => allowLeave,
    };
    const ctrl = UIAPPS.renderAppsTab(host, api, ui);
    try {
        // Nit: no nested <label> on __new + file.size pre-check
        assert.equal(host.querySelectorAll('label label').length, 0);
        let readCalled = false;
        const imp = host.querySelector('[data-aimport]');
        imp.files = [{ size: AP.MAX_APP_PACKAGE_BYTES + 1, text: async () => { readCalled = true; return '{}'; } }];
        await imp.dispatch('change');
        assert.equal(readCalled, false, 'oversized import rejected before file.text()');

        // M7: captureNewForm before leaving __new
        host.querySelector('[data-an="request"]').value = 'Keep my idea';
        host.querySelector('[data-an="vibe"]').value = 'cozy';
        await host.querySelector('[data-asel="__design"]').dispatch('click');
        // L6: data-wd / data-wd-hex update in place without replacing wd-gen; Nit: accentInk vs contrastInk
        const genBtn = host.querySelector('[data-aa="wd-gen"]');
        const accHex = host.querySelector('[data-wd-hex="accent"]');
        accHex.value = '#facc15'; await accHex.dispatch('change');
        assert.strictEqual(host.querySelector('[data-aa="wd-gen"]'), genBtn, 'data-wd-hex does not replace DOM');
        assert.equal(host.querySelector('[data-wd="palette.accentInk"]').value, '#111827');
        assert.equal(host.querySelector('details[data-dkey="wd-adv"] [data-adv-changed]'), null, 'auto accentInk not counted as changed');
        // L7: world-design uses fallbackCap + preferFallback
        assert.ok(estCalls.some(c => c.kind === 'world-design' && c.opts.fallbackCap === 900 && c.opts.preferFallback === true && c.opts.outCap === undefined));

        await host.querySelector('[data-aa="newform"]').dispatch('click');
        assert.equal(host.querySelector('[data-an="request"]').value, 'Keep my idea');
        assert.equal(host.querySelector('[data-an="vibe"]').value, 'cozy');

        // M7: app-blueprint dirty & L7: [data-abp-build-est] refreshed on runWith change
        await host.querySelector('[data-aa="blueprint"]').dispatch('click');
        assert.equal(dirty.has('app-blueprint'), true);
        s.ai.tiers.fast.inPrice = 0; s.ai.tiers.fast.outPrice = 0;
        const rw = host.querySelector('[data-an="runWith"]');
        rw.value = 'tier:fast'; await rw.dispatch('change');
        assert.ok(host.querySelector('[data-abp-build-est]').innerHTML.includes('≈$0'), 'blueprint build est updates on runWith');
        assert.ok(estCalls.some(c => c.kind === 'app-blueprint' && c.opts.fallbackCap === 900 && c.opts.preferFallback === true));
        await host.querySelector('[data-aa="bp-discard"]').dispatch('click');
        assert.equal(dirty.has('app-blueprint'), false);

        // L3: empty custom x-* app keeps hasCode and revision history
        await host.querySelector('[data-asel="x-empty"]').dispatch('click');
        assert.ok(host.querySelector('[data-acode="html"]'));
        assert.ok(host.querySelector('details[data-dkey="app-hist:x-empty"]'));
        assert.equal(host.querySelector('.phx-cast-edit').dataset.scrollKey, 'apps-edit:x-empty');

        // L3 + L6: un-overridden kit blank previewcode keeps kit template; data-alv refreshes preview kit code
        await host.querySelector('[data-asel="x-game1"]').dispatch('click');
        await host.querySelector('[data-aa="previewcode"]').dispatch('click');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('OldTitle'));
        const lvTitle = host.querySelector('[data-alv="title"]');
        lvTitle.value = 'NewRush'; await lvTitle.dispatch('change');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('NewRush'), 'data-alv updates kit preview');

        // L6: refreshSlot preserves focus on data-aperm and data-alim
        await host.querySelector('[data-asel="x-radio"]').dispatch('click');
        const pSel = host.querySelector('[data-aperm="notify"]');
        pSel.focus(); pSel.value = 'allow'; await pSel.dispatch('change');
        assert.equal(docObj.activeElement && docObj.activeElement.dataset.aperm, 'notify');
        const lInp = host.querySelector('[data-alim="maxBookings"]');
        lInp.focus(); lInp.value = '12'; await lInp.dispatch('change');
        assert.equal(docObj.activeElement && docObj.activeElement.dataset.alim, 'maxBookings');

        // L7: editEstHtml uses 'apps' for rewrite and 'app-edit' for patch with fallbackCap + preferFallback; live app-edit-opts badge
        estCalls.length = 0;
        const modeSel = host.querySelector('[data-ae="mode"]');
        modeSel.value = 'rewrite'; await modeSel.dispatch('change');
        assert.equal(estCalls[estCalls.length - 1].kind, 'apps');
        assert.equal(estCalls[estCalls.length - 1].opts.preferFallback, true);
        modeSel.value = 'patch'; await modeSel.dispatch('change');
        assert.equal(estCalls[estCalls.length - 1].kind, 'app-edit');
        const stChk = host.querySelector('[data-ae="includeStory"]');
        stChk.checked = true; await stChk.dispatch('change');
        assert.equal(host.querySelector('details[data-dkey="app-edit-opts:x-radio"] [data-adv-changed]').dataset.advChanged, '1');

        // M7: draft-toggle-preview clears unsavedCodeDraft and uncollapses preview; draft-apply confirms when codeDirty & keeps code on fail; savecode previews saved; unchanged toast
        const base = m.appProfiles['x-radio'];
        nextEdit = {
            ok: true, id: 'x-radio',
            draft: {
                appId: 'x-radio', mode: 'patch', label: 'Aurelia fix',
                html: '<p>AI_DRAFT_HTML</p>', css: base.css, js: base.js,
                editDiff: { added: 1, removed: 1, summary: '+1 / -1' },
            },
            diff: { added: 1, removed: 1, summary: '+1 / -1', truncated: true, sections: {} },
        };
        host.querySelector('[data-aedit]').value = 'tweak';
        await host.querySelector('[data-aa="aiedit"]').dispatch('click');
        assert.ok(host.querySelector('[data-diff-truncated]'));
        assert.ok(host.querySelector('[data-diff-based]'));

        host.querySelector('[data-acode="html"]').value = '<p>MANUAL_UNSAVED</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        await host.querySelector('[data-aa="previewcode"]').dispatch('click');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('MANUAL_UNSAVED'));
        await host.querySelector('[data-apv="toggle"]').dispatch('click');
        assert.equal(host.querySelector('[data-apv-frame]'), null);
        await host.querySelector('[data-aa="draft-toggle-preview"]').dispatch('click');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('AI_DRAFT_HTML'));

        let applyAsked = 0;
        stCtx.callGenericPopup = async () => { applyAsked++; return false; };
        await host.querySelector('[data-aa="draft-apply"]').dispatch('click');
        assert.equal(applyAsked, 1);
        failApply = true;
        stCtx.callGenericPopup = async () => true;
        await host.querySelector('[data-aa="draft-apply"]').dispatch('click');
        assert.equal(host.querySelector('[data-acode="html"]').value, '<p>MANUAL_UNSAVED</p>', 'failed draft-apply preserves unsaved code');
        failApply = false;

        // savecode previews 'saved' even while AI draft remains, and no-op save shows info toast
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.ok(unwrapSrcdoc(host.querySelector('[data-apv-frame]').srcdoc).includes('MANUAL_UNSAVED'));
        assert.ok(host.querySelector('[data-app-diff]'), 'AI draft still present');
        toasts.length = 0;
        await host.querySelector('[data-aa="savecode"]').dispatch('click');
        assert.ok(toasts.some(t => t.level === 'info' && t.msg.includes('No code changes')));

        // M7: revert mentions unsaved code/draft and keeps them when res.unchanged
        const latestRev = IDX.api.getAppHistory('x-radio')[0];
        host.querySelector('[data-acode="html"]').value = '<p>KEEP_ON_UNCHANGED</p>';
        await host.querySelector('[data-acode="html"]').dispatch('input');
        let revMsg = '';
        stCtx.callGenericPopup = async h => { revMsg = String(h); return true; };
        await host.querySelector(`[data-aa="revert"][data-rev="${latestRev.id}"]`).dispatch('click');
        assert.ok(revMsg.includes('unsaved code edits') && revMsg.includes('unapplied AI draft'));
        assert.equal(dirty.has('app-code'), true);
        assert.equal(dirty.has('app-draft'), true);
        assert.equal(host.querySelector('[data-acode="html"]').value, '<p>KEEP_ON_UNCHANGED</p>');

        // M5: draft-apply redacts spoiler in revision label
        await host.querySelector('[data-aa="draft-apply"]').dispatch('click');
        assert.ok(!IDX.api.getAppHistory('x-radio')[0].label.includes('Aurelia'));

        // Pass 1: diffPreviewHtml retrySkipped & retryError escaped notes + Nits (importSummaryHtml(null), limitsHtml nulls)
        for (const [reason, frag] of [['budget', 'token budget'], ['full-section', 'full-section rewrite'], ['too-many-failures', 'too many patch hunks']]) {
            const dh = UIAPPST.diffPreviewHtml({ ok: false, error: 'e', retrySkipped: reason, retryError: '<script>x</script>' });
            assert.ok(dh.includes(frag), `missing note for ${reason}`);
            assert.ok(dh.includes('data-retry-error') && !dh.includes('<script>x</script>'));
        }
        assert.ok(UIAPPST.importSummaryHtml(null).includes('Import'));
        const lh = UIAPPST.limitsHtml({ id: 'x-radio', limits: { maxBookings: null, cooldownSec: undefined, maxAutomations: '', allowedFlags: [] } }, IDX.api);
        assert.ok(!lh.includes('data-adv-changed'), 'limitsHtml ignores null/undefined/empty');
    } finally {
        ctrl.destroy();
    }
});

test('P4B.3 regression: M8 ovclear/advBadges, M9 badInput/-0/optint, M10 data-app-edit, L1 usageIsFree/override, L8 & stacked Studio', async () => {
    const s = resetSt();
    const m = makeChat();
    addCustomApp(m, 'radio');

    // M9 + L8: step="1", tooltip, badInput, -0 -> +0, optint n < 1, strong customModel updates coding note
    const ccHost = makeNode('div');
    UIBUD.renderCostCenterTab(ccHost, IDX.api, { costSub: 'routing', markOverrides: el => SETUI.markOverridesIn(el, IDX.api) });
    const ctxInp = ccHost.querySelector('[data-cc-optint="ai.tiers.fast.maxContextChars"]');
    const prmInp = ccHost.querySelector('[data-cc-optint="ai.tiers.fast.maxPromptChars"]');
    assert.equal(ctxInp.getAttribute('step'), '1');
    assert.equal(prmInp.getAttribute('step'), '1');
    assert.ok(!ccHost.innerHTML.includes('0 = unlimited'), 'maxPromptChars tooltip must not say 0 = unlimited');

    ctxInp.value = '4000'; await ctxInp.dispatch('change');
    const ctx2 = ccHost.querySelector('[data-cc-optint="ai.tiers.fast.maxContextChars"]');
    ctx2.value = '0.5'; await ctx2.dispatch('change');
    assert.equal(s.ai.tiers.fast.maxContextChars, 4000, 'optint rejects n < 1');
    ctx2.value = ''; ctx2.validity = { badInput: true };
    await ctx2.dispatch('change');
    assert.equal(s.ai.tiers.fast.maxContextChars, 4000, 'badInput on change does not clear to null');
    assert.equal(ctx2.value, '4000');
    ctx2.value = ''; await ctx2.dispatch('focusout');
    assert.equal(ctx2.value, '4000', 'badInput on focusout restores');

    const inP = ccHost.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    inP.value = '-0'; await inP.dispatch('change');
    assert.ok(Object.is(s.ai.tiers.fast.inPrice, 0), '-0 normalized to +0');
    const inP2 = ccHost.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]');
    inP2.value = ''; inP2.validity = { badInput: true };
    await inP2.dispatch('change');
    assert.strictEqual(s.ai.tiers.fast.inPrice, 0);

    // M8: strong customModel updates coding inheritance note in place
    const stSrc = ccHost.querySelector('[data-cc-set="ai.tiers.strong.source"]');
    stSrc.value = 'custom'; await stSrc.dispatch('change');
    const stMod = ccHost.querySelector('[data-cc-set="ai.tiers.strong.customModel"]');
    stMod.value = 'my-strong-v2'; await stMod.dispatch('change');
    assert.ok(ccHost.querySelector('[data-cc-inherit="coding"]').innerHTML.includes('my-strong-v2'));

    // M8 + Nit: syncSettingsContainer refreshes cc-tier-adv badge and excludes booleans on optprice/optint
    s.ai.tiers.fast.inPrice = null;
    s.ai.tiers.fast.maxContextChars = null;
    SETUI.syncSettingsContainer(ccHost, IDX.api);
    assert.equal(ccHost.querySelector('details[data-dkey="cc-tier-adv:fast"] [data-adv-changed]'), null);
    s.ai.tiers.fast.inPrice = true;
    s.ai.tiers.fast.maxContextChars = true;
    SETUI.syncSettingsContainer(ccHost, IDX.api);
    assert.equal(ccHost.querySelector('[data-cc-optprice="ai.tiers.fast.inPrice"]').value, '');
    assert.equal(ccHost.querySelector('[data-cc-optint="ai.tiers.fast.maxContextChars"]').value, '');
    s.ai.tiers.fast.inPrice = null;
    s.ai.tiers.fast.maxContextChars = null;

    // Nit: bindProfileDropdowns filters null/id-less profiles
    stCtx.extensionSettings.connectionManager.profiles = [null, { name: 'NoId' }, { id: 'p1', name: 'One' }];
    const bpWrap = makeNode('div');
    bpWrap.innerHTML = '<select id="p_clean" data-profile-sel="ai.tiers.coding.profileId"></select>';
    SETUI.bindProfileDropdowns(bpWrap, IDX.api);
    assert.deepEqual(bpWrap.querySelector('#p_clean').querySelectorAll('option').map(o => o.value), ['', 'p1']);

    // L1: clearing ccOptprice in chat scope calls ovClear when global is null, and setDashboard(null) when global is 0
    IDX.state.settingsScope = 'chat';
    let op = ccHost.querySelector('[data-cc-optprice="ai.tiers.standard.inPrice"]');
    op.value = '1.5'; await op.dispatch('change');
    assert.equal(IDX.api.isOverridden('ai.tiers.standard.inPrice'), true);
    op = ccHost.querySelector('[data-cc-optprice="ai.tiers.standard.inPrice"]');
    op.value = ''; await op.dispatch('change');
    assert.equal(IDX.api.isOverridden('ai.tiers.standard.inPrice'), false, 'ovClear called when global is null');
    IDX.state.settingsScope = 'global';
    IDX.rawSettings().ai.tiers.standard.inPrice = 0;
    IDX.state.settingsScope = 'chat';
    op = ccHost.querySelector('[data-cc-optprice="ai.tiers.standard.inPrice"]');
    op.value = ''; await op.dispatch('change');
    assert.equal(IDX.api.isOverridden('ai.tiers.standard.inPrice'), true, 'keeps null override when global is 0');
    IDX.api.ovClear([]);
    IDX.state.settingsScope = 'global';
    IDX.rawSettings().ai.tiers.standard.inPrice = null;

    // L1 + Pass 1: usageIsFree / allRows avoid false-positive ≈$0 on legacy, vision, mixed-tier, and byTier.override
    s.usage.inPrice = 0; s.usage.outPrice = 0; s.usage.cachedPrice = 0;
    s.ai.tiers.fast.inPrice = 0; s.ai.tiers.fast.outPrice = 0;
    m.usage = Object.assign(BUD.emptyUsage(), { calls: 2, inTok: 500, outTok: 100 });
    assert.ok(!UIBUD.costCenterHtml(IDX.api, { sub: 'overview' }).includes('Total: <b>≈$0</b>'), 'legacy unbucketed not ≈$0');

    m.usage = BUD.emptyUsage();
    BUD.recordUsage(m, { kind: 'app-ai', tier: 'fast', inTok: 100, outTok: 50 });
    assert.ok(UIBUD.costCenterHtml(IDX.api, { sub: 'overview' }).includes('Total: <b>≈$0</b>'));
    BUD.recordUsage(m, { kind: 'vision', inTok: 100, outTok: 50, vision: true });
    assert.ok(!UIBUD.costCenterHtml(IDX.api, { sub: 'overview' }).includes('Total: <b>≈$0</b>'), 'vision call breaks ≈$0');

    m.usage = BUD.emptyUsage();
    BUD.recordUsage(m, { kind: 'app-ai', tier: 'fast', inTok: 100, outTok: 50 });
    BUD.recordUsage(m, { kind: 'app-ai', tier: 'fast', profileOverridden: true, inTok: 200, outTok: 50 });
    const ovHtml = UIBUD.costCenterHtml(IDX.api, { sub: 'overview' });
    assert.ok(ovHtml.includes('<b>override</b>'), 'byTier renders override bucket');
    assert.ok(!ovHtml.includes('Total: <b>≈$0</b>'), 'override call not treated as free');
    const capsNode = makeNode('div');
    capsNode.innerHTML = UIBUD.costCenterHtml(IDX.api, { sub: 'caps' });
    assert.ok(!capsNode.querySelector('[data-cc-kind-row="app-ai"]').innerHTML.includes('≈$0'), 'mixed fast+override kind row not ≈$0');
    assert.ok(!capsNode.querySelector('[data-cc-kind-row="search"]').innerHTML.includes('≈$0'), '0-run kind row shows — not ≈$0');

    // L8: schedRows max/title on r.maxTokens + markOverridesIn on data-cc-tier + Pass 1 itemPaused/bgPaused + prototype-safe kindLabels
    m.appCadence.push({ id: 'sub_cap', isSubscription: true, name: 'Cap', every: 3, tokens: 200, maxTokens: 350, enabled: true, paused: false, source: { appId: 'x-radio', owner: 'alice' } });
    IDX.state.settingsScope = 'chat';
    IDX.api.setDashboard('ai.tierByKind.apps', 'fast');
    const capsNode2 = makeNode('div');
    capsNode2.innerHTML = UIBUD.costCenterHtml(IDX.api, { sub: 'caps' });
    const scInp = capsNode2.querySelector('[data-cc-cap="cadence:sub_cap"]');
    assert.equal(scInp.getAttribute('max'), '350');
    assert.ok(scInp.getAttribute('title').includes('350'));
    SETUI.markOverridesIn(capsNode2, IDX.api);
    assert.ok(capsNode2.querySelector('[data-ovclear="ai.tierByKind.apps"]'));
    IDX.api.ovClear([]);
    IDX.state.settingsScope = 'global';

    const synApi = Object.assign(Object.create(IDX.api), IDX.api, {
        budgetModel: () => Object.assign(IDX.api.budgetModel(), {
            paused: false,
            appAutomations: [
                { kind: 'newsletter', id: 'syn1', appId: 'x-radio', label: 'Syn1', enabled: true, paused: true, itemPaused: false, bgPaused: true, period: 3, maxTokens: 200, outCap: 200, tier: 'fast', cost: 0 },
                { kind: 'toString', id: 'syn2', appId: 'x-radio', label: 'Syn2', enabled: true, paused: true, itemPaused: true, bgPaused: false, period: 1, maxTokens: 200, outCap: 200, tier: 'fast', cost: 0 },
            ],
        }),
    });
    const synHtml = UIBUD.costCenterHtml(synApi, { sub: 'overview' });
    assert.ok(synHtml.includes('bg paused'), 'itemPaused:false + bgPaused:true renders bg paused');
    assert.ok(!synHtml.includes('function toString'), 'kindLabels is prototype-safe');

    // M8: ovclear refreshes open Apps coding bar + estimate without dropping unsaved code, and refreshes open Cost Center
    await UI.initSettingsUi(IDX.api);
    IDX.state.settingsScope = 'chat';
    IDX.api.setDashboard('ai.tiers.coding.source', 'profile');
    IDX.api.setDashboard('ai.tiers.coding.inPrice', 0);
    IDX.api.setDashboard('ai.tiers.coding.outPrice', 0);
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        assert.ok(arg.querySelector('[data-coding-prof]'));
        arg.querySelector('[data-acode="html"]').value = '<p>KEEP_ON_OVCLEAR</p>';
        await arg.querySelector('[data-acode="html"]').dispatch('input');
        await arg.querySelector('[data-ovclear="ai.tiers.coding.source"]').dispatch('click');
        assert.equal(arg.querySelector('[data-coding-prof]'), null, 'coding bar refreshed on ovclear');
        assert.equal(arg.querySelector('[data-acode="html"]').value, '<p>KEEP_ON_OVCLEAR</p>', 'unsaved code kept on ovclear');
        await arg.querySelector('[data-ui="ovclear"]').dispatch('click');
        assert.ok(!arg.querySelector('[data-aedit-est]').innerHTML.includes('≈$0'), 'edit estimate refreshed on bulk ovclear');
        assert.equal(arg.querySelector('[data-acode="html"]').value, '<p>KEEP_ON_OVCLEAR</p>');
        return true;
    };
    await UI.openManager(null, { tab: 'apps', app: 'x-radio' });

    IDX.api.setDashboard('ai.tiers.coding.source', 'profile');
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        assert.ok(arg.querySelector('[data-cc-set="ai.tiers.coding.profileId"]'));
        await arg.querySelector('[data-ovclear="ai.tiers.coding.source"]').dispatch('click');
        assert.equal(arg.querySelector('[data-cc-set="ai.tiers.coding.profileId"]'), null, 'Cost Center redrawn on ovclear');
        return true;
    };
    await UI.openManager(null, { tab: 'costs', costSub: 'routing' });
    IDX.state.settingsScope = 'global';

    // M10: Cast -> Phone & Look data-app-edit routes through saveAppCode + saveAppProfile (blocks breakout)
    const savedCodes = [];
    const savedProfs = [];
    const m10Api = Object.assign(Object.create(IDX.api), IDX.api, {
        saveAppCode: (id, c, o) => { savedCodes.push(id); return IDX.api.saveAppCode(id, c, o); },
        saveAppProfile: (id, p) => { savedProfs.push([id, p]); return IDX.api.saveAppProfile(id, p); },
    });
    await UI.initSettingsUi(m10Api);
    let editStep = 0;
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) {
            if (editStep === 0) {
                arg.querySelector('[data-k="js"]').value = 'const x = "</script>";';
                return true;
            }
            arg.querySelector('[data-k="label"]').value = 'Radio v2';
            arg.querySelector('[data-k="html"]').value = '<p>Safe v2</p>';
            return true;
        }
        await arg.querySelector('[data-app-edit="0"]').dispatch('click');
        assert.ok(!m.phones.alice.apps[0].js.includes('</script>'), 'breakout blocked in data-app-edit');
        assert.equal(savedProfs.length, 0);
        editStep = 1;
        await arg.querySelector('[data-app-edit="0"]').dispatch('click');
        assert.equal(m.appProfiles['x-radio'].html, '<p>Safe v2</p>');
        assert.equal(m.appProfiles['x-radio'].label, 'Radio v2');
        assert.deepEqual(savedCodes, ['x-radio', 'x-radio']);
        assert.equal(savedProfs.length, 1);
        return true;
    };
    await UI.openManager('alice', { tab: 'cast', charTab: 'phone' });

    // Pass 1: data-import toast notes custom-app permissions reset (safe default trustPermissions=false)
    await UI.initSettingsUi(IDX.api);
    toasts.length = 0;
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        const imp = arg.querySelector('[data-import]');
        imp.files = [{ text: async () => JSON.stringify({ version: 2, chatId: 'other', cast: {}, appProfiles: { 'x-imp': { source: 'custom', permissions: { ai: 'allow' } } } }) }];
        await imp.dispatch('change');
        return true;
    };
    await UI.openManager(null, { tab: 'library' });
    assert.equal(m.appProfiles['x-imp'].permissions.ai, 'ask');
    assert.ok(toasts.some(t => t.level === 'success' && t.msg.includes('Ask / Off')));

    // Nit: out-of-order stacked Studio close (A -> B -> C, close B, close C -> syncSettingsUi targets A)
    const dA = deferred(), dB = deferred(), dC = deferred();
    const roots = [];
    const defs = [dA, dB, dC];
    stCtx.callGenericPopup = async arg => { const i = roots.length; roots.push(arg); return defs[i].promise; };
    const pA = UI.openManager(null, { tab: 'api' });
    const pB = UI.openManager(null, { tab: 'api' });
    const pC = UI.openManager(null, { tab: 'api' });
    assert.equal(roots.length, 3);
    dB.resolve(true); await pB;
    dC.resolve(true); await pC;
    IDX.S().ai.maxTokens = 4321;
    UI.syncSettingsUi();
    assert.equal(roots[0].querySelector('[data-s="ai.maxTokens"]').value, '4321', 'activeStudio fell back to open Studio A');
    dA.resolve(true); await pA;
});

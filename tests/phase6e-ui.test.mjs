import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, docObj, toasts, setFetch } = mock;
const origToastr = {};
const origInnerWidth = globalThis.innerWidth;
const origInnerHeight = globalThis.innerHeight;
const hasOrigInnerWidth = Object.prototype.hasOwnProperty.call(globalThis, 'innerWidth');
const hasOrigInnerHeight = Object.prototype.hasOwnProperty.call(globalThis, 'innerHeight');
const unescapedToasts = [];
const installToastrSpy = () => {
    for (const lvl of ['info', 'success', 'warning', 'error']) {
        globalThis.toastr[lvl] = (msg, title, opts) => {
            const rec = { level: lvl, msg, title, opts };
            if (!(opts && opts.escapeHtml === true)) unescapedToasts.push(rec);
            toasts.push(rec);
            return {};
        };
    }
};
for (const lvl of ['info', 'success', 'warning', 'error']) origToastr[lvl] = globalThis.toastr[lvl];
installToastrSpy();
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const MEM = await import('../src/memory.js');
const OB = await import('../src/onboarding.js');
const PEA = await import('../src/phone-extra-apps.js');
const PT = await import('../src/phone-theme.js');
const KITS_MOD = await import('../src/appkits.js');
const UIH = await import('../src/ui-helpers.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const UI = await import('../src/ui.js');
const UIOB = await import('../src/ui-onboarding.js');
const UIASSIST = await import('../src/ui-assist.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const origPopup = stCtx.callGenericPopup;
const origPopupType = stCtx.POPUP_TYPE;
const hasOrigPopupResult = Object.prototype.hasOwnProperty.call(stCtx, 'POPUP_RESULT');
const origPopupResult = stCtx.POPUP_RESULT;
const hasOrigPopupCtor = Object.prototype.hasOwnProperty.call(stCtx, 'Popup');
const origPopupCtor = stCtx.Popup;
const origDocAdd = docObj.addEventListener.bind(docObj);
const origDocRem = docObj.removeEventListener.bind(docObj);
const origGenerateRaw = stCtx.generateRaw;
const origChatComp = stCtx.ChatCompletionService;
const origConnMgr = stCtx.ConnectionManagerRequestService;
const hasOrigRedrawAutos = Object.prototype.hasOwnProperty.call(IDX.api, 'redrawAutos');
const origRedrawAutos = IDX.api.redrawAutos;
const hasOrigRedrawBudget = Object.prototype.hasOwnProperty.call(IDX.api, 'redrawBudget');
const origRedrawBudget = IDX.api.redrawBudget;
const origMemSave = IDX.state.memory.save;
const origSettingsScope = IDX.state.settingsScope;
const origUndoLast = IDX.api.undoLast;

const trackedDocListeners = [];
const installDocTracker = () => {
    docObj.addEventListener = (t, fn, o) => {
        trackedDocListeners.push([t, fn, o]);
        origDocAdd(t, fn, o);
    };
    docObj.removeEventListener = (t, fn, o) => {
        const idx = trackedDocListeners.findIndex(x => x[0] === t && x[1] === fn);
        if (idx >= 0) trackedDocListeners.splice(idx, 1);
        origDocRem(t, fn, o);
    };
};
const detachTrackedDocListeners = () => {
    while (trackedDocListeners.length) {
        const [t, fn, o] = trackedDocListeners.pop();
        origDocRem(t, fn, o);
    }
};
const clearToasts = () => {
    const missing = toasts.filter(t => !(t.opts && t.opts.escapeHtml === true));
    toasts.length = 0;
    assert.equal(missing.length, 0, `toasts missing escapeHtml:true: ${JSON.stringify(missing)}`);
};

let aiCalls = 0;
const installAiGuard = () => {
    assert.equal(aiCalls, 0, `expected 0 AI calls before reset, got ${aiCalls}`);
    aiCalls = 0;
    stCtx.generateRaw = async () => { aiCalls++; throw new Error('Unexpected generateRaw AI call'); };
    stCtx.ChatCompletionService = { processRequest: async () => { aiCalls++; throw new Error('Unexpected ChatCompletionService AI call'); } };
    stCtx.ConnectionManagerRequestService = { sendRequest: async () => { aiCalls++; throw new Error('Unexpected ConnectionManager AI call'); } };
};

test.beforeEach(() => {
    installToastrSpy();
    installDocTracker();
    globalThis.innerWidth = 1280;
    globalThis.innerHeight = 900;
});

test.afterEach(() => {
    IDX.resetOnboardingRuntime({ clearOpeners: true });
    if (typeof IDX.registerStorySetupOpener === 'function') IDX.registerStorySetupOpener(null);
    detachTrackedDocListeners();
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    docObj.addEventListener = origDocAdd;
    docObj.removeEventListener = origDocRem;
    docObj.activeElement = null;
    stCtx.callGenericPopup = origPopup;
    stCtx.POPUP_TYPE = origPopupType;
    if (hasOrigPopupResult) stCtx.POPUP_RESULT = origPopupResult; else delete stCtx.POPUP_RESULT;
    if (hasOrigPopupCtor) stCtx.Popup = origPopupCtor; else delete stCtx.Popup;
    stCtx.generateRaw = origGenerateRaw;
    stCtx.ChatCompletionService = origChatComp;
    stCtx.ConnectionManagerRequestService = origConnMgr;
    if (hasOrigRedrawAutos) IDX.api.redrawAutos = origRedrawAutos; else delete IDX.api.redrawAutos;
    if (hasOrigRedrawBudget) IDX.api.redrawBudget = origRedrawBudget; else delete IDX.api.redrawBudget;
    IDX.api.undoLast = origUndoLast;
    IDX.state.memory.save = origMemSave;
    IDX.state.settingsScope = origSettingsScope;
    IDX.state.popFrame = null;
    for (const lvl of ['info', 'success', 'warning', 'error']) globalThis.toastr[lvl] = origToastr[lvl];
    if (hasOrigInnerWidth) globalThis.innerWidth = origInnerWidth; else delete globalThis.innerWidth;
    if (hasOrigInnerHeight) globalThis.innerHeight = origInnerHeight; else delete globalThis.innerHeight;
    const missingEsc = [...unescapedToasts, ...toasts.filter(t => !(t.opts && t.opts.escapeHtml === true))];
    unescapedToasts.length = 0;
    toasts.length = 0;
    const seenAi = aiCalls;
    aiCalls = 0;
    assert.equal(missingEsc.length, 0, `toasts missing escapeHtml:true: ${JSON.stringify(missingEsc)}`);
    assert.equal(seenAi, 0, `expected 0 AI calls, got ${seenAi}`);
});

/* ------------------------------------------------------------------ Minimal Fake DOM */
const VOID_TAGS = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'SOURCE', 'AREA', 'COL', 'WBR']);
const decodeEnt = s => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camelize = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const dasherize = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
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
        dataset,
        scrollTop: 0,
        scrollLeft: 0,
        isConnected: true,
        focused: false,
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
        replaceWith(next) {
            if (!el.parentNode) return;
            const p = el.parentNode;
            const i = p.children.indexOf(el);
            if (i < 0) return;
            if (next.parentNode) next.remove();
            next.parentNode = p;
            p.children[i] = next;
            el.parentNode = null;
        },
        remove() {
            if (!el.parentNode) return;
            const i = el.parentNode.children.indexOf(el);
            if (i >= 0) el.parentNode.children.splice(i, 1);
            el.parentNode = null;
        },
        set outerHTML(h) {
            if (!el.parentNode) return;
            const tmp = makeNode('div', {}, ownerDoc);
            tmp.innerHTML = h;
            const p = el.parentNode;
            for (const ch of [...tmp.children]) p.insertBefore(ch, el);
            el.remove();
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
        _totalListeners() { let n = 0; for (const arr of ls.values()) n += arr.length; return n; },
        click() { return el.dispatch('click'); },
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
            const run = (fn, cur) => { const r = fn.call(cur, ev); if (r && typeof r.then === 'function') pending.push(r); };
            for (let i = path.length - 1; i >= 0 && !stopped; i--) {
                const cur = path[i];
                for (const rec of cur._listenerEntries(type)) if (rec.cap) run(rec.fn, cur);
            }
            const limit = bubbles ? path.length : 1;
            for (let i = 0; i < limit && !stopped; i++) {
                const cur = path[i];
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
            const decoded = decodeEnt(m[5]);
            if (top.tagName === 'TEXTAREA' || top.tagName === 'PRE' || decoded.trim()) top._appendText(decoded);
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
    assert.ok(!/\bon[a-z]+\s*=\s*["']/i.test(node.innerHTML || ''), `${name}: raw inline on*= attribute in HTML`);
    for (const el of [node, ...node.querySelectorAll('*')]) {
        for (const a of el._attrNames()) {
            assert.ok(!/^on[a-z]+$/i.test(a), `${name}: inline handler attr "${a}" on <${el.tagName}>`);
            assert.notEqual(a, 'data-reset', `${name}: forbidden data-reset on <${el.tagName}>`);
        }
    }
    assert.equal(node.querySelectorAll('label button').length, 0, `${name}: <button> inside <label>`);
    assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${name}: tip() inside <label>`);
    assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${name}: resetBtn() inside <label>`);
    assert.equal(node.querySelectorAll('script').length, 0, `${name}: unexpected <script>`);
    assert.equal(node.querySelectorAll('img').length, 0, `${name}: unexpected <img>`);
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
    return ids;
}

/** Install a realistic ST-like popup harness supporting `onOpen(popup)` or `<dialog>` button fallback. */
function installPopupHarness({ mode = 'onOpen' } = {}) {
    stCtx.POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null };
    const opened = [];
    let activeCount = 0;
    let maxConcurrent = 0;
    stCtx.callGenericPopup = (box, type, inputVal, opts = {}) => {
        activeCount++;
        if (activeCount > maxConcurrent) maxConcurrent = activeCount;
        const d = deferred();
        const rec = {
            box, type, inputVal, opts,
            closed: false,
            result: undefined,
            close(code = 1) {
                if (rec.closed) return true;
                if (typeof opts.onClosing === 'function') {
                    const allow = opts.onClosing();
                    if (allow === false) return false;
                }
                rec.closed = true;
                rec.result = code;
                activeCount = Math.max(0, activeCount - 1);
                d.resolve(code);
                return true;
            },
        };
        if (mode === 'dialog') {
            const dlg = makeNode('dialog', { class: 'popup' });
            const content = makeNode('div', { class: 'popup-content' });
            const okBtn = makeNode('button', { type: 'button', class: 'popup-button-ok' });
            const xBtn = makeNode('button', { type: 'button', class: 'popup-button-close' });
            okBtn.addEventListener('click', () => rec.close(1));
            xBtn.addEventListener('click', () => rec.close(null));
            content.appendChild(box);
            dlg.appendChild(content);
            dlg.appendChild(okBtn);
            dlg.appendChild(xBtn);
            rec.dlg = dlg;
        } else if (mode === 'onOpen' && typeof opts.onOpen === 'function') {
            opts.onOpen({
                completeAffirmative: () => rec.close(1),
                completeCancelled: () => rec.close(null),
                complete: code => rec.close(code),
            });
        }
        opened.push(rec);
        return d.promise;
    };
    return {
        opened,
        get activeCount() { return activeCount; },
        get maxConcurrent() { return maxConcurrent; },
    };
}

function resetEnv({ withChat = true, chatId = 'chat-6e-1' } = {}) {
    installAiGuard();
    IDX.resetOnboardingRuntime({ clearOpeners: true });
    docObj.createElement = tag => makeNode(tag);
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [{ name: 'Nora Vale', avatar: 'nora.png' }];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx._chatId = withChat ? chatId : '';
    stCtx._saves = 0;
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    IDX.state.settingsScope = 'global';
    IDX.state.chatEpoch = 10;
    IDX.state.cardTheme = null;
    IDX.state.cardThemeMeta = null;
    IDX.state.undo = [];
    if (IDX.state.proposalUndo && typeof IDX.state.proposalUndo.clear === 'function') IDX.state.proposalUndo.clear();
    if (IDX.state.media && IDX.state.media.store) IDX.state.media.store.registry = {};
    let m = null;
    if (withChat) {
        m = MEM.emptyMemory(chatId);
        IDX.state.memory.mem = m;
        IDX.state.memory.chatId = chatId;
        IDX.state.memory.save = () => {};
    } else {
        IDX.state.memory.mem = null;
        IDX.state.memory.chatId = '';
        IDX.state.memory.save = () => {};
    }
    const s = IDX.S();
    clearToasts();
    return { s, m };
}

/* ------------------------------------------------------------------ 1. Static & CSS invariants */
test('P6E.2 [1]: manifest >= 4.51.0, hubs/tabs/exports, ui-onboarding hygiene, style.css, FOCUS_ATTRS, and ui-assist skip', async () => {
    resetEnv({ withChat: false });
    const manifest = JSON.parse(readRepo('manifest.json'));
    const [maj, min, pat] = String(manifest.version).split('.').map(Number);
    assert.ok(
        maj > 4 || (maj === 4 && (min > 51 || (min === 51 && pat >= 0))),
        `expected manifest.version >= 4.51.0, got ${manifest.version}`,
    );
    assert.equal(STUDIO.STUDIO_HUBS.length, 6);
    assert.equal(UI.CHAR_TABS.length, 5);
    assert.equal(typeof UI.formatLockedLine, 'function');
    assert.equal(typeof UI.mergeLockedLines, 'function');
    assert.equal(UIOB.WELCOME_STEPS.length, 6);
    assert.equal(KITS_MOD.KITS.length, 6);
    assert.equal(PEA.OPT_IN_APPS.length, 5);

    const obSrc = readRepo('src/ui-onboarding.js');
    assert.ok(!obSrc.includes('onClosingCheck'));
    assert.ok(obSrc.includes('onClosing:'));
    assert.ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(obSrc));
    assert.ok(!/\bon[a-z]+\s*=\s*["']/i.test(obSrc));
    assert.ok(!/\bdata-reset\b/.test(obSrc));
    assert.ok(!/\btoastr\./.test(obSrc), 'ui-onboarding must route all toasts through safeToast');
    assert.ok(!/\baboutIds?\s*:/.test(obSrc));
    assert.ok(!/from\s+['"]\.\/ui(?:-settings)?\.js['"]/.test(obSrc), 'must not import ui.js or ui-settings.js');
    assert.ok(!/\bimport\s*\(/.test(obSrc), 'must not use dynamic import()');

    const css = readRepo('style.css');
    assert.ok(!/\.phx-pov\b/.test(css), 'style.css must not contain .phx-pov');
    assert.ok(css.includes('.phx-st-pov'));
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/i.test(css));
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'balanced CSS braces');
    assert.equal((css.match(/\(/g) || []).length, (css.match(/\)/g) || []).length, 'balanced CSS parens');
    for (const token of [
        '[data-setup-btn][hidden]{display:none!important}',
        '[data-newchat-btn][hidden]',
        '.phx-ob-root[hidden]',
        '.phx-ob-root [hidden]',
        '.phx-ob-root .menu_button[hidden]',
        '.phx-ob-settings[hidden]',
        '.phx-manager .phx-ob-settings .menu_button[hidden]',
        '.phx-ob-root .phx-row > .menu_button',
    ]) {
        assert.ok(css.includes(token), `style.css missing ${token}`);
    }

    const helperSrc = readRepo('src/ui-helpers.js');
    const obAttrs = [
        'data-ob-step', 'data-ob-act', 'data-ob-s', 'data-ob-preset', 'data-ob-jump',
        'data-ob-tab', 'data-ob-chat', 'data-ob-sec', 'data-ob-opt', 'data-ob-noprompt',
        'data-ob-clk', 'data-ob-pov', 'data-ob-povlock', 'data-ob-fs', 'data-ob-oa',
    ];
    for (const a of obAttrs) assert.ok(helperSrc.includes(`'${a}'`), `FOCUS_ATTRS missing ${a}`);

    const fRoot = makeNode('div');
    fRoot.innerHTML = '<button type="button" data-ob-step="welcome">1</button><button type="button" data-ob-step="story">3</button>';
    fRoot.querySelector('[data-ob-step="story"]').focus();
    const snap = UIH.captureUiState(fRoot);
    assert.equal(snap.focus.loc.attr, 'data-ob-step');
    assert.equal(snap.focus.loc.value, 'story');
    fRoot.innerHTML = '<button type="button" data-ob-step="story">3</button>';
    docObj.activeElement = null;
    UIH.restoreUiState(fRoot, snap);
    assert.equal(docObj.activeElement.dataset.obStep, 'story');

    // ui-assist skips .phx-ob-root, [data-no-assist="1"], and [data-ob-clk]
    const assistApi = wrapApi({ assistField: async () => { aiCalls++; return 'nope'; } });
    const aWrap = makeNode('div');
    aWrap.innerHTML = `
      <div class="phx-ob-root"><textarea class="text_pole"></textarea><input type="text" class="text_pole" data-assist="1"></div>
      <div data-no-assist="1"><textarea class="text_pole"></textarea></div>
      <div><input type="text" class="text_pole" data-ob-clk="date" data-assist="1"></div>
    `;
    UIASSIST.enhanceAssist(aWrap, assistApi);
    assert.equal(aWrap.querySelectorAll('.phx-aibar').length, 0);

    // Positive control + FORM_SKIP check for [data-ob-clk]
    const seenForms = [];
    const posApi = wrapApi({ assistField: async args => { seenForms.push(args.form); return ''; } });
    const posWrap = makeNode('div');
    posWrap.innerHTML = `
      <div class="phx-sec">
        <label>Bio <textarea class="text_pole" data-pos-ta="1">hello</textarea></label>
        <label>Note <input type="text" class="text_pole" data-assist="1" value="KEEP_ME_NOTE"></label>
        <label>Date <input type="text" class="text_pole" data-ob-clk="date" value="SKIP_CLK_2026"></label>
      </div>
    `;
    UIASSIST.enhanceAssist(posWrap, posApi);
    assert.equal(posWrap.querySelectorAll('.phx-aibar').length, 2, 'positive control should enhance eligible textarea and input');
    await posWrap.querySelector('.phx-aibar [data-ai="generate"]').click();
    assert.equal(seenForms.length, 1);
    assert.ok(seenForms[0].includes('KEEP_ME_NOTE'));
    assert.ok(!seenForms[0].includes('SKIP_CLK_2026'), 'FORM_SKIP must exclude [data-ob-clk]');
});

/* ------------------------------------------------------------------ 2. initSettingsUi, drawer & sync */
test('P6E.2 [2]: initSettingsUi registers openers silently; drawer & displaySettingsHtml show/hide [data-newchat-btn] cleanly', async () => {
    const { s, m } = resetEnv({ withChat: true });
    let popupCount = 0;
    stCtx.callGenericPopup = async () => { popupCount++; return true; };

    const host = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? host : (id === 'phx-settings-root' ? host.children[0] || null : null));

    assert.equal(IDX.api.getOnboardingOpeners().welcome, null);
    assert.equal(IDX.api.getOnboardingOpeners().newChat, null);
    await UI.initSettingsUi(IDX.api);
    await flush();
    const openers = IDX.api.getOnboardingOpeners();
    assert.equal(typeof openers.welcome, 'function');
    assert.equal(typeof openers.newChat, 'function');
    assert.equal(popupCount, 0, 'initSettingsUi must never trigger a popup');

    // Drawer with chat open
    const dChat = makeNode('div');
    dChat.innerHTML = SETUI.drawerHtml(s, IDX.api);
    const drawerIds = assertCleanTree(dChat, 'drawer-chat');
    assert.ok(dChat.querySelector('[data-ui="walkthrough"]'));
    const ncBtnChat = dChat.querySelector('[data-ui="newchatsetup"][data-newchat-btn]');
    assert.ok(ncBtnChat);
    assert.equal(ncBtnChat.hidden, false);
    assert.equal(ncBtnChat.disabled, false);
    assert.equal(dChat.querySelector('[data-s="onboarding.newChatPrompt"]'), null, 'keep drawer compact');

    // Studio Display pane with chat & no-chat (no ID collisions with drawer)
    const dispChat = makeNode('div');
    dispChat.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: true });
    assertCleanTree(dispChat, 'display-chat', drawerIds);
    assert.ok(dispChat.querySelector('[data-ob-settings]'));
    assert.ok(dispChat.querySelector('[data-ui="walkthrough"]'));
    assert.equal(dispChat.querySelector('[data-newchat-btn]').hidden, false);
    assert.equal(dispChat.querySelector('[data-newchat-hint]').hidden, true);
    assert.ok(dispChat.querySelector('[data-s="onboarding.newChatPrompt"]'));

    // Toggle to no-chat via syncSettingsContainer
    IDX.state.memory.mem = null;
    const dNoChat = makeNode('div');
    dNoChat.innerHTML = SETUI.drawerHtml(s, IDX.api);
    assertCleanTree(dNoChat, 'drawer-nochat');
    assert.equal(dNoChat.querySelector('[data-newchat-btn]').hidden, true);
    assert.equal(dNoChat.querySelector('[data-newchat-btn]').disabled, true);

    SETUI.syncSettingsContainer(dChat, IDX.api);
    assert.equal(ncBtnChat.hidden, true);
    assert.equal(ncBtnChat.disabled, true);

    SETUI.syncSettingsContainer(dispChat, IDX.api);
    assert.equal(dispChat.querySelector('[data-newchat-btn]').hidden, true);
    assert.equal(dispChat.querySelector('[data-newchat-btn]').disabled, true);
    assert.equal(dispChat.querySelector('[data-newchat-hint]').hidden, false);

    const dispNoChat = makeNode('div');
    dispNoChat.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: false });
    assertCleanTree(dispNoChat, 'display-nochat', drawerIds);
    assert.equal(dispNoChat.querySelector('[data-newchat-btn]').hidden, true);
    assert.equal(dispNoChat.querySelector('[data-newchat-hint]').hidden, false);

    // Restore chat while busy flag is set: stays disabled until busy clears
    IDX.state.memory.mem = m;
    ncBtnChat.dataset.obBusy = '1';
    SETUI.syncSettingsContainer(dChat, IDX.api);
    assert.equal(ncBtnChat.hidden, false);
    assert.equal(ncBtnChat.disabled, true);
    delete ncBtnChat.dataset.obBusy;
    SETUI.syncSettingsContainer(dChat, IDX.api);
    assert.equal(ncBtnChat.disabled, false);
});

/* ------------------------------------------------------------------ 3. Catalog, global-only setting & button wiring */
test('P6E.2 [3]: SETTINGS_CATALOG reachability, global-only onboarding.newChatPrompt & data-sreset, and button busy/error guards', async () => {
    const { s, m } = resetEnv({ withChat: true });

    const catPrompt = STUDIO.SETTINGS_CATALOG.find(x => x.path === 'onboarding.newChatPrompt');
    const catWalk = STUDIO.SETTINGS_CATALOG.find(x => x.selector === '[data-ui="walkthrough"]');
    const catNew = STUDIO.SETTINGS_CATALOG.find(x => x.selector === '[data-ui="newchatsetup"]');
    for (const entry of [catPrompt, catWalk, catNew]) {
        assert.ok(entry);
        assert.equal(entry.hub, 'settings');
        assert.equal(entry.sub, 'display');
        assert.equal(entry.globalSub, 'display');
    }

    for (const hasChat of [true, false]) {
        const pane = makeNode('div');
        pane.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat });
        for (const [q, pred] of [
            ['onboarding.newChatPrompt', h => h.path === 'onboarding.newChatPrompt'],
            ['walkthrough', h => h.selector === '[data-ui="walkthrough"]'],
            ['New-chat setup', h => h.selector === '[data-ui="newchatsetup"]'],
        ]) {
            const hits = STUDIO.searchStudio(q, IDX.api, { hasChat });
            const hit = hits.find(pred);
            assert.ok(hit, `searchStudio("${q}", hasChat=${hasChat}) missing hit`);
            assert.equal(hit.hub, 'settings');
            assert.equal(hit.sub, 'display');
            const found = STUDIO.revealSearchTarget(pane, hit, new Map());
            assert.ok(found, `revealSearchTarget failed for "${q}" (hasChat=${hasChat})`);
            assert.equal(found.hidden, false, `revealSearchTarget hit hidden node for "${q}" (hasChat=${hasChat})`);
            if (q === 'New-chat setup') {
                assert.equal(found.matches(hasChat ? '[data-ui="newchatsetup"]' : '[data-newchat-hint]'), true);
            }
        }
        if (!hasChat) {
            // Fallback to [data-ob-settings] when [data-newchat-hint] is also hidden
            const hint = pane.querySelector('[data-newchat-hint]');
            hint.hidden = true;
            const ncHit = STUDIO.searchStudio('New-chat setup', IDX.api, { hasChat: false }).find(h => h.selector === '[data-ui="newchatsetup"]');
            const fb = STUDIO.revealSearchTarget(pane, ncHit, new Map());
            assert.ok(fb && !fb.hidden && fb.matches('[data-ob-settings]'));
        }
    }

    // Corrupt values normalize to unchecked (fail closed)
    const raw = IDX.api.rawSettings();
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: true });
    const cb = wrap.querySelector('[data-s="onboarding.newChatPrompt"]');
    for (const bad of ['false', 'true', null, 0]) {
        raw.onboarding = { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: bad };
        SETUI.syncSettingsContainer(wrap, IDX.api);
        assert.equal(cb.checked, false, `expected ${JSON.stringify(bad)} -> unchecked`);
        const freshPane = makeNode('div');
        freshPane.innerHTML = SETUI.displaySettingsHtml(IDX.S(), IDX.api, { hasChat: true });
        assert.equal(freshPane.querySelector('[data-s="onboarding.newChatPrompt"]').checked, false);
    }
    raw.onboarding = { welcomeSeen: false, welcomeVersion: 0 };
    SETUI.syncSettingsContainer(wrap, IDX.api);
    assert.equal(cb.checked, true);

    // Chat scope: change & data-sreset route through setOnboardingSettings, zero settingsOverride, zero ovdot
    IDX.state.settingsScope = 'chat';
    m.settingsOverride = {};
    const setCalls = [];
    const ovClearCalls = [];
    const wDef = deferred();
    let wCalls = 0;
    let wNext = () => wDef.promise;
    let nNext = async () => ({ ok: false, reason: 'no-chat' });
    const seenWOpts = [];
    const seenNOpts = [];
    const api = wrapApi({
        isOverridden: () => true, // even a noisy stub must not put an ovdot on onboarding.*
        setOnboardingSettings: patch => {
            setCalls.push(patch);
            return IDX.api.setOnboardingSettings(patch);
        },
        ovClear: path => {
            ovClearCalls.push(path);
            return IDX.api.ovClear(path);
        },
        openWelcomeWalkthrough: opts => { wCalls++; seenWOpts.push(opts); return wNext(); },
        openNewChatSetup: opts => { seenNOpts.push(opts); return nNext(); },
    });
    SETUI.bindSettingsEvents(wrap, api, { onSync: () => SETUI.syncSettingsContainer(wrap, api) });
    SETUI.syncSettingsContainer(wrap, api);
    assert.equal(wrap.querySelector('[data-ovclear="onboarding.newChatPrompt"]'), null);
    assert.ok(wrap.querySelectorAll('.phx-ovdot[data-ovclear]').length > 0, 'positive control: non-onboarding [data-s] receives .phx-ovdot');

    cb.checked = false;
    await cb.dispatch('change');
    assert.equal(raw.onboarding.newChatPrompt, false);
    assert.equal(m.settingsOverride.onboarding, undefined);
    assert.deepEqual(setCalls.at(-1), { newChatPrompt: false });
    assert.equal(wrap.querySelector('[data-ovclear="onboarding.newChatPrompt"]'), null);

    // data-sreset in chat scope resets global to true (and never calls ovClear)
    const rstBtn = wrap.querySelector('[data-sreset="onboarding.newChatPrompt"]');
    await rstBtn.click();
    assert.equal(raw.onboarding.newChatPrompt, true);
    assert.equal(cb.checked, true);
    assert.equal(ovClearCalls.length, 0);
    assert.equal(m.settingsOverride.onboarding, undefined);
    assert.deepEqual(setCalls.at(-1), { newChatPrompt: true });

    // Busy guard on data-ui="walkthrough"
    const wBtn = wrap.querySelector('[data-ui="walkthrough"]');
    const p1 = wBtn.click();
    assert.equal(wBtn.disabled, true);
    await wBtn.click();
    assert.equal(wCalls, 1);
    wDef.resolve({ ok: true, result: { ok: true } });
    await p1;
    assert.equal(wBtn.disabled, false);

    // already-open / error / no-chat / no-opener toasts
    clearToasts();
    wNext = async () => ({ ok: false, reason: 'already-open', active: 'welcome' });
    await wBtn.click();
    assert.ok(toasts.some(t => /walkthrough is already open/i.test(t.msg)));

    clearToasts();
    wNext = async () => ({ ok: false, reason: 'already-open', active: 'newChat' });
    await wBtn.click();
    assert.ok(toasts.some(t => /new-chat setup is already open/i.test(t.msg)));

    clearToasts();
    wNext = async () => ({ ok: false, reason: 'error', error: 'Boom <script>' });
    await wBtn.click();
    assert.ok(toasts.some(t => t.level === 'error' && t.msg.includes('Boom')));

    clearToasts();
    const nBtn = wrap.querySelector('[data-ui="newchatsetup"]');
    await nBtn.click();
    assert.ok(toasts.some(t => /open a chat first/i.test(t.msg)));

    clearToasts();
    nNext = async () => ({ ok: false, reason: 'no-opener' });
    await nBtn.click();
    assert.ok(toasts.some(t => t.level === 'warning' && /not ready/i.test(t.msg) && /reload/i.test(t.msg)));

    // Busy guard on data-ui="newchatsetup"
    const nDef = deferred();
    let nCalls = 0;
    nNext = () => { nCalls++; return nDef.promise; };
    const np1 = nBtn.click();
    assert.equal(nBtn.disabled, true);
    await nBtn.click();
    assert.equal(nCalls, 1);
    nDef.resolve({ ok: true, chatEpoch: IDX.state.chatEpoch });
    await np1;
    assert.equal(nBtn.disabled, false);
    assert.ok(seenWOpts.length >= 4 && seenWOpts.every(o => o && o.auto === false && Object.keys(o).length === 1));
    assert.ok(seenNOpts.length >= 3 && seenNOpts.every(o => o && o.auto === false && Object.keys(o).length === 1));
});

/* ------------------------------------------------------------------ 4. Welcome: 6 steps, close modes, destroy, stub DOM */
test('P6E.2 [4]: openWelcomeWalkthrough 6 steps, navigation, close modes, markWelcomeSeen, destroy, and minimal stub DOM', async () => {
    resetEnv({ withChat: true });
    let docListenerDelta = 0;
    docObj.addEventListener = (t, fn, o) => { docListenerDelta++; origDocAdd(t, fn, o); };
    docObj.removeEventListener = (t, fn, o) => { docListenerDelta--; origDocRem(t, fn, o); };

    const harness = installPopupHarness({ mode: 'onOpen' });
    const p = UIOB.openWelcomeWalkthrough(IDX.api);
    await flush();
    assert.equal(harness.opened.length, 1);
    const rec = harness.opened[0];
    const box = rec.box;
    assert.equal(box.getAttribute('data-no-assist'), '1');
    assert.ok(box.classList.contains('phx-ob-root'));

    const assistApi = wrapApi({ assistField: async () => { aiCalls++; return 'x'; } });
    const firstInstanceIds = new Set();
    for (let i = 0; i < 6; i++) {
        const expected = UIOB.WELCOME_STEPS[i].id;
        assert.ok(box.querySelector(`[data-ob-step-pane="${expected}"]`), `missing pane ${expected}`);
        const activePill = box.querySelector(`[data-ob-step="${expected}"]`);
        assert.equal(activePill.getAttribute('aria-selected'), 'true');
        assert.equal(activePill.getAttribute('aria-current'), 'step');
        assert.equal(box.querySelectorAll('[data-ob-step][aria-current="step"]').length, 1);
        assert.equal(box.querySelector('[data-ob-act="prev"]').disabled, i === 0);
        const ids = assertCleanTree(box, `welcome-step-${expected}`);
        for (const id of ids) firstInstanceIds.add(id);
        UIASSIST.enhanceAssist(box, assistApi);
        assert.equal(box.querySelectorAll('.phx-aibar').length, 0);
        if (i < 5) await box.querySelector('[data-ob-act="next"]').click();
    }

    // Step 6 untouched summary
    assert.match(box.querySelector('[data-ob-summary]').textContent, /No changes made yet/i);

    // Back & step pill navigation
    await box.querySelector('[data-ob-act="prev"]').click();
    assert.ok(box.querySelector('[data-ob-step-pane="explore"]'));
    await box.querySelector('[data-ob-step="ready"]').click();
    assert.ok(box.querySelector('[data-ob-step-pane="ready"]'));

    // Done closes via onOpen(popup)
    await box.querySelector('[data-ob-act="done"]').click();
    const out = await p;
    assert.equal(out.ok, true);
    assert.equal(out.completed, true);
    assert.equal(out.openNewChat, false);
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, true);
    assert.equal(IDX.api.rawSettings().onboarding.welcomeVersion, OB.ONBOARDING_VERSION);
    assert.equal(box._totalListeners(), 0, 'destroy() must remove all box listeners');
    assert.equal(docListenerDelta, 0, 'destroy() must remove all document tooltip listeners');

    // Second instance: unique IDs + dialog-button fallback on Skip
    IDX.api.rawSettings().onboarding.welcomeSeen = false;
    const dlgHarness = installPopupHarness({ mode: 'dialog' });
    const p2 = UIOB.openWelcomeWalkthrough(IDX.api);
    await flush();
    const box2 = dlgHarness.opened[0].box;
    assertCleanTree(box2, 'welcome-instance-2', firstInstanceIds);
    await box2.querySelector('[data-ob-act="skip"]').click();
    const out2 = await p2;
    assert.equal(out2.skipped, true);
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, true);
    assert.equal(box2._totalListeners(), 0);
    assert.equal(docListenerDelta, 0);

    // × close marks seen
    IDX.api.rawSettings().onboarding.welcomeSeen = false;
    const p3 = UIOB.openWelcomeWalkthrough(IDX.api);
    await flush();
    const box3 = dlgHarness.opened[1].box;
    dlgHarness.opened[1].close(null);
    await p3;
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, true);
    assert.equal(box3._totalListeners(), 0);
    assert.equal(docListenerDelta, 0);

    // Throwing callGenericPopup does NOT mark seen
    IDX.api.rawSettings().onboarding.welcomeSeen = false;
    let thrownBox = null;
    stCtx.callGenericPopup = async b => { thrownBox = b; throw new Error('popup crash'); };
    await assert.rejects(() => UIOB.openWelcomeWalkthrough(IDX.api), /popup crash/);
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, false);
    assert.equal(thrownBox._totalListeners(), 0);
    assert.equal(docListenerDelta, 0);

    // Minimal stub DOMs (st-mock makeEl, bare object, missing callGenericPopup)
    docObj.createElement = origCreateElement;
    stCtx.callGenericPopup = async () => true;
    const stubOut = await UIOB.openWelcomeWalkthrough(IDX.api);
    assert.equal(stubOut.ok, true);

    docObj.createElement = () => ({});
    const bareOut = await UIOB.openWelcomeWalkthrough(IDX.api);
    assert.equal(bareOut.ok, true);

    stCtx.callGenericPopup = null;
    const noDomOut = await UIOB.openWelcomeWalkthrough(IDX.api);
    assert.equal(noDomOut.ok, false);
    assert.equal(noDomOut.reason, 'no-dom');
});

/* ------------------------------------------------------------------ 5. Welcome: global writes, presets & summary */
test('P6E.2 [5]: openWelcomeWalkthrough global-only writes in chat scope, hooks, data-sreset, API_MIX_PRESETS, and Step 6 summary', async () => {
    const { m } = resetEnv({ withChat: true });
    IDX.state.settingsScope = 'chat';
    m.settingsOverride = { style: { strictPov: true } };
    const ovBefore = JSON.stringify(m.settingsOverride);

    const hooks = { rebuild: 0, decorate: 0, popout: [], inject: 0, queue: 0, budget: 0, badge: [], sync: 0, setOb: [] };
    const api = wrapApi({
        rebuildEngine: () => { hooks.rebuild++; },
        decorateAll: () => { hooks.decorate++; },
        refreshPopout: opts => { hooks.popout.push(opts); },
        updateInjection: opts => { hooks.inject++; return opts; },
        refreshQueueUi: () => { hooks.queue++; },
        redrawBudget: () => { hooks.budget++; },
        updateBadge: opts => { hooks.badge.push(opts); },
        setOnboardingSettings: patch => { hooks.setOb.push(patch); return IDX.api.setOnboardingSettings(patch); },
    });

    const harness = installPopupHarness({ mode: 'onOpen' });
    const p = UIOB.openWelcomeWalkthrough(api, { onSync: () => { hooks.sync++; } });
    await flush();
    const box = harness.opened[0].box;

    // Step 1: scope notice visible; toggle ai.pauseBackground
    assert.ok(box.querySelector('[data-ob-scope-notice]'));
    const pb = box.querySelector('[data-ob-s="ai.pauseBackground"]');
    pb.checked = true;
    await pb.dispatch('change');
    assert.equal(IDX.api.rawSettings().ai.pauseBackground, true);
    assert.equal(hooks.budget >= 1, true);
    assert.deepEqual(hooks.badge.at(-1), { persist: false });

    // Step 2: API_MIX_PRESETS preview, apply, undo, and scope stays 'chat'
    await box.querySelector('[data-ob-step="api"]').click();
    const freeRadio = box.querySelector('[data-ob-preset="free"]');
    freeRadio.checked = true;
    await freeRadio.dispatch('change');
    await box.querySelector('[data-ob-act="preset-preview"]').click();
    assert.ok(box.querySelector('[data-ob-preset-preview]'));
    assert.equal(IDX.state.settingsScope, 'chat');

    await box.querySelector('[data-ob-act="preset-apply"]').click();
    assert.equal(IDX.state.settingsScope, 'chat');
    assert.equal(IDX.api.rawSettings().ai.maxTokens, 1000);
    assert.equal(JSON.stringify(m.settingsOverride), ovBefore, 'preset must not mutate settingsOverride when un-overridden');
    assert.ok(box.querySelector('[data-ob-act="preset-undo"]'));

    // Step 3: override badge on style.strictPov, edit global without touching chat override
    await box.querySelector('[data-ob-step="story"]').click();
    assert.ok(box.querySelector('[data-ob-ov="style.strictPov"]'));
    const sp = box.querySelector('[data-ob-s="style.strictPov"]');
    assert.equal(sp.checked, false, 'reads global rawSettings, not chat override');
    const persp = box.querySelector('[data-ob-s="style.perspective"]');
    persp.value = 'deep3rd';
    await persp.dispatch('change');
    assert.equal(IDX.api.rawSettings().style.perspective, 'deep3rd');
    assert.ok(hooks.inject >= 1 && hooks.queue >= 1);

    const narr = box.querySelector('[data-ob-s="style.narrator"]');
    narr.value = 'unreliable';
    await narr.dispatch('change');
    assert.equal(IDX.api.rawSettings().style.narrator, 'unreliable');

    // Reset style.perspective back to default -> removed from Step 6 diff
    await box.querySelector('[data-sreset="style.perspective"]').click();
    assert.equal(IDX.api.rawSettings().style.perspective, 'second');

    // Step 4: externalFonts refreshPopout passes { persist: false, skipBacklog: true }; newChatPrompt uses setOnboardingSettings
    await box.querySelector('[data-ob-step="display"]').click();
    const ef = box.querySelector('[data-ob-s="phoneLook.externalFonts"]');
    assert.equal(ef.checked, true);
    ef.checked = false;
    await ef.dispatch('change');
    assert.equal(IDX.api.rawSettings().phoneLook.externalFonts, false);
    assert.equal(hooks.rebuild, 1);
    assert.equal(hooks.decorate, 1);
    assert.deepEqual(hooks.popout.at(-1), { persist: false, skipBacklog: true });

    const ncp = box.querySelector('[data-ob-s="onboarding.newChatPrompt"]');
    ncp.checked = false;
    await ncp.dispatch('change');
    assert.deepEqual(hooks.setOb.at(-1), { newChatPrompt: false });
    assert.equal(IDX.api.rawSettings().onboarding.newChatPrompt, false);
    assert.equal(JSON.stringify(m.settingsOverride), ovBefore, 'zero settingsOverride mutation across all steps');

    // Step 6: summary lists adjusted settings & preset, omits reset perspective
    await box.querySelector('[data-ob-step="ready"]').click();
    const sumText = box.querySelector('[data-ob-summary]').textContent;
    assert.match(sumText, /Pause background AI/);
    assert.match(sumText, /Narrator/);
    assert.match(sumText, /Unreliable/);
    assert.match(sumText, /Load external Google Fonts/);
    assert.match(sumText, /Auto-show new-chat setup/);
    assert.match(sumText, /Free \/ Low-Context/);
    assert.ok(!/Perspective/.test(sumText), 'reset setting should not appear in summary');

    // Undo preset on Step 2 clears preset from summary
    await box.querySelector('[data-ob-step="api"]').click();
    await box.querySelector('[data-ob-act="preset-undo"]').click();
    assert.equal(IDX.api.rawSettings().ai.maxTokens, 1600);
    await box.querySelector('[data-ob-step="ready"]').click();
    assert.ok(!/Free \/ Low-Context/.test(box.querySelector('[data-ob-summary]').textContent));

    await box.querySelector('[data-ob-act="done"]').click();
    await p;

    // Throwing applyApiMixPreset still restores state.settingsScope = 'chat' + warns on preset override
    m.settingsOverride.ai = { maxTokens: 999 };
    let seenScope = '';
    const throwApi = wrapApi({
        applyApiMixPreset: () => {
            seenScope = IDX.state.settingsScope;
            throw new Error('preset boom');
        },
    });
    const pThrow = UIOB.openWelcomeWalkthrough(throwApi, { step: 'api' });
    await flush();
    const tBox = harness.opened[1].box;
    assert.match(tBox.querySelector('[data-ob-scope-notice]').textContent, /preset already has a chat-only override/i);
    assert.match(tBox.querySelector('[data-ob-scope-notice]').textContent, /updates or clears/i);
    await tBox.querySelector('[data-ob-act="preset-apply"]').click();
    assert.equal(seenScope, 'global');
    assert.equal(IDX.state.settingsScope, 'chat');
    assert.match(tBox.querySelector('[data-ob-preset-msg]').textContent, /preset boom/);
    await tBox.querySelector('[data-ob-act="skip"]').click();
    await pThrow;
});

/* ------------------------------------------------------------------ 6. Welcome: Step 5 jumps & single handoff */
test('P6E.2 [6]: openWelcomeWalkthrough Step 5 jumps (no-chat disable, close-before-open) and Step 6 single handoff', async () => {
    // No chat: chatOnly jumps disabled, series enabled, Step 6 omits Set up this chat
    resetEnv({ withChat: false });
    const harness = installPopupHarness({ mode: 'onOpen' });
    const pNc = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'explore' });
    await flush();
    const ncBox = harness.opened[0].box;
    assert.match(ncBox.textContent, /6 App Kits/);
    assert.match(ncBox.textContent, /5 Opt-In Apps/);
    for (const j of ['cast:cast', 'plot:quests', 'plot:immersion', 'apps:themes', 'apps:apps:__optin', 'apps:apps', 'apps:images', 'apps:images:storage']) {
        const btn = ncBox.querySelector(`[data-ob-jump="${j}"]`);
        assert.ok(btn, `missing jump ${j}`);
        assert.equal(btn.disabled, true, `${j} should be disabled without chat`);
        assert.equal(btn.title, 'Open a chat first');
    }
    assert.equal(ncBox.querySelector('[data-ob-jump="series"]').disabled, false);
    assert.ok(ncBox.querySelectorAll('[data-ob-need-chat]').length >= 6);
    await ncBox.querySelector('[data-ob-step="ready"]').click();
    assert.equal(ncBox.querySelector('[data-ob-act="open-newchat"]'), null);
    await ncBox.querySelector('[data-ob-act="done"]').click();
    await pNc;

    // With chat: Step 5 jump closes welcome BEFORE calling onOpenManager
    resetEnv({ withChat: true });
    const h2 = installPopupHarness({ mode: 'onOpen' });
    const events = [];
    const pJump = UIOB.openWelcomeWalkthrough(IDX.api, {
        step: 'explore',
        onOpenManager: (focusId, route) => {
            events.push({ focusId, route, welcomeClosed: h2.opened[0].closed, active: h2.activeCount });
        },
    });
    await flush();
    await h2.opened[0].box.querySelector('[data-ob-jump="cast:cast"]').click();
    const jOut = await pJump;
    assert.equal(jOut.jumped, true);
    assert.equal(jOut.jumpTarget, 'cast:cast');
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, true);
    assert.deepEqual(events, [{ focusId: null, route: { hub: 'cast', sub: 'cast', charTab: 'identity' }, welcomeClosed: true, active: 0 }]);

    // Step 5 series jump closes welcome BEFORE opening real openSeriesCarry (no stacking)
    const h3 = installPopupHarness({ mode: 'onOpen' });
    const pSer = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'explore' });
    await flush();
    await h3.opened[0].box.querySelector('[data-ob-jump="series"]').click();
    await pSer;
    await flush();
    assert.equal(h3.opened.length, 2);
    assert.equal(h3.opened[0].closed, true);
    assert.ok(h3.opened[1].box.classList.contains('phx-series-modal'));
    assert.equal(h3.maxConcurrent, 1);
    h3.opened[1].close(1);
    await flush();

    // Full api.openWelcomeWalkthrough -> Set up this chat → single handoff with click-time chatEpoch
    resetEnv({ withChat: true, chatId: 'chat-handoff-1' });
    const host = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? host : null);
    await UI.initSettingsUi(IDX.api);

    const h4 = installPopupHarness({ mode: 'onOpen' });
    const pFull = IDX.api.openWelcomeWalkthrough({ auto: true });
    await flush();
    assert.equal(h4.opened.length, 1);
    const wBox = h4.opened[0].box;

    // Simulate chat switching while welcome is open
    const m2 = MEM.emptyMemory('chat-handoff-2');
    IDX.state.memory.mem = m2;
    IDX.state.memory.chatId = 'chat-handoff-2';
    IDX.state.chatEpoch = 42;

    await wBox.querySelector('[data-ob-step="ready"]').click();
    await wBox.querySelector('[data-ob-act="open-newchat"]').click();
    const fullRes = await pFull;
    await flush();
    assert.equal(fullRes.ok, true);
    assert.equal(fullRes.result.openNewChat, true);
    assert.equal(fullRes.result.chatEpoch, 42);
    assert.equal(h4.opened.length, 2, 'new-chat setup must open exactly once');
    assert.equal(h4.opened[0].closed, true);
    assert.ok(h4.opened[1].box.classList.contains('phx-ob-newchat'));
    assert.equal(h4.maxConcurrent, 1, 'popups must never stack');
    h4.opened[1].close(null);
    await flush();
    assert.equal(m2.newChatPrompted, true);
});

/* ------------------------------------------------------------------ 7. New-chat: Carry-over tab */
test('P6E.2 [7]: openNewChatSetup Carry-over tab states, XSS/file safety, gating, replace confirm, epoch, abort & series handoff', async () => {
    const { m } = resetEnv({ withChat: true, chatId: 'SECRET_CHAT_ID_999' });
    const packId = PT.THEME_PACK_IDS[0];
    const listDef = deferred();
    const seenSignals = [];
    const applyCalls = [];
    const markCalls = [];
    let applyImpl = async () => ({ ok: true, applied: [], skipped: [], skippedReasons: {}, warnings: [], mode: 'merge', chatEpoch: IDX.state.chatEpoch });

    const siblingChats = [
        {
            ok: true,
            file: 'RAW_FILE_SECRET_1.jsonl',
            sourceFile: 'phonesim-RAW_SOURCE_1.json',
            label: '<img src=x onerror=alert(1)> Harbor Run',
            at: Date.UTC(2026, 8, 1, 14, 30),
            appsUnavailable: true,
            counts: { settingsOverrides: 2, themeTotal: 3, optInTotal: 1, worldTotal: 4, hiddenHotlines: 1, cast: 0, narrativeVoices: 0, apps: 5, appsTotal: 7, rulesTotal: 2, hiddenEvents: 1 },
            available: { settings: true, themes: true, optInApps: true, world: true, cast: true, apps: true, rules: true },
            warnings: ['Source note <script>bad()</script>'],
        },
        {
            ok: true,
            file: 'RAW_FILE_SECRET_2',
            sourceFile: 'phonesim-RAW_SOURCE_2.json',
            label: '',
            at: 0,
            appsUnavailable: false,
            counts: { settingsOverrides: 0, themeTotal: 1, optInTotal: 0, worldTotal: 0, cast: 3, narrativeVoices: 2, hiddenCast: 1, apps: 2, appsTotal: 2, rulesTotal: 0 },
            available: { settings: false, themes: true, optInApps: false, world: false, cast: true, apps: true, rules: false },
            warnings: [],
        },
    ];

    let statusInherited = { hasCardTheme: true, cardThemePack: '', cardAppSkinsCount: 0, cardOptInApps: {} };
    let statusTarget = { kind: 'character', id: 'RAW_TARGET_ID.png', name: 'Nora Vale' };
    const api = wrapApi({
        onboardingStatus: () => ({ target: statusTarget, inherited: statusInherited }),
        listSiblingChats: ({ signal } = {}) => { seenSignals.push(signal); return listDef.promise; },
        applySiblingCarryOver: (ref, opts) => { applyCalls.push([ref, opts]); return applyImpl(ref, opts); },
        markNewChatPrompted: opts => { markCalls.push(opts); return IDX.api.markNewChatPrompted(opts); },
    });

    const harness = installPopupHarness({ mode: 'onOpen' });
    const p = UIOB.openNewChatSetup(api, { chatId: 'SECRET_CHAT_ID_999', chatEpoch: 10 });
    await flush();
    const rec = harness.opened[0];
    const box = rec.box;

    // Loading state + real AbortSignal + Custom card theme (empty pack & 0 skins)
    assert.ok(box.querySelector('[data-ob-loading]'));
    assert.ok(seenSignals[0] instanceof AbortSignal);
    assert.match(box.querySelector('[data-ob-inherited]').textContent, /Custom card theme/);

    // Resolve sibling list (including core's own corrupt/tooLarge warning lines to verify dedup)
    statusTarget = { kind: 'character', id: 'RAW_TARGET_ID.png', name: 'Nora <b>Vale</b>' };
    statusInherited = { hasCardTheme: true, cardThemePack: packId, cardAppSkinsCount: 2, cardOptInApps: { wallet: true, maps: false } };
    listDef.resolve({
        ok: true,
        kind: 'character',
        target: statusTarget,
        inherited: statusInherited,
        chats: siblingChats,
        corruptCount: 1,
        tooLargeCount: 2,
        warnings: [
            'Skipped 1 unreadable sibling chat file.',
            'Skipped 2 sibling chat files exceeding the 8 MB limit.',
            'One extra warning',
        ],
    });
    await flush();
    assertCleanTree(box, 'newchat-carry');
    const tNameEl = box.querySelector('[data-ob-target-name]');
    assert.equal(tNameEl.querySelectorAll('b').length, 0, 'target.name must be escaped, not parsed as <b>');
    assert.equal(tNameEl.textContent, 'Nora <b>Vale</b>');

    // Never expose raw file, sourceFile, target.id, or chatId
    for (const secret of ['RAW_FILE_SECRET_1', 'RAW_FILE_SECRET_2', 'RAW_SOURCE_1', 'RAW_SOURCE_2', 'RAW_TARGET_ID', 'SECRET_CHAT_ID_999']) {
        assert.ok(!box.innerHTML.includes(secret), `raw identifier leaked: ${secret}`);
    }
    assert.ok(box.textContent.includes('(Unnamed chat)'), 'empty label falls back to (Unnamed chat)');
    assert.ok(box.textContent.includes('<img src=x onerror=alert(1)> Harbor Run'), 'label rendered escaped as text');
    assert.match(box.querySelector('[data-ob-list-warnings]').textContent, /1 unreadable or corrupt/);
    assert.match(box.querySelector('[data-ob-list-warnings]').textContent, /2 save files over the 8 MB limit/);
    assert.equal(box.querySelectorAll('[data-ob-list-warnings] li').length, 3, 'core corrupt/tooLarge lines must be deduplicated');
    assert.match(box.querySelector('[data-ob-inherited]').textContent, /2 app skins/);
    assert.match(box.querySelector('[data-ob-inherited]').textContent, /Wallet: On/);
    assert.match(box.querySelector('[data-ob-inherited]').textContent, /Maps: Off/);

    // 7 checkbox defaults + gating on available[key]
    assert.equal(box.querySelector('[data-ob-sec="settings"]').checked, true);
    assert.equal(box.querySelector('[data-ob-sec="themes"]').checked, true);
    assert.equal(box.querySelector('[data-ob-sec="optInApps"]').checked, true);
    assert.equal(box.querySelector('[data-ob-sec="world"]').checked, false);
    assert.equal(box.querySelector('[data-ob-sec="cast"]').checked, false);
    assert.equal(box.querySelector('[data-ob-sec="cast"]').disabled, false, 'available.cast=true with count 0 stays enabled');
    assert.equal(box.querySelector('[data-ob-sec-badge="cast"]').textContent, 'groups/networks');
    assert.equal(box.querySelector('[data-ob-sec="apps"]').disabled, true, 'appsUnavailable disables apps despite counts > 0');
    assert.equal(box.querySelector('[data-ob-sec-badge="apps"]').textContent, 'unavailable');
    assert.ok(box.querySelector('[data-ob-apps-unavail]'));
    assert.equal(box.querySelector('[data-ob-sec="rules"]').checked, false);
    assert.equal(box.querySelector('[data-ob-opt="trustPermissions"]').checked, false);
    assert.match(box.innerHTML, /one-time events stay disabled/i);

    // Switching sibling chats preserves intended toggles
    const chat2 = box.querySelector('[data-ob-chat="1"]');
    chat2.checked = true;
    await chat2.dispatch('change');
    assert.equal(box.querySelector('[data-ob-sec="settings"]').disabled, true);
    assert.equal(box.querySelector('[data-ob-sec="apps"]').disabled, false);
    assert.match(box.querySelector('[data-ob-sec-badge="cast"]').textContent, /3 · 2 voices · 1 hidden/);
    const chat1 = box.querySelector('[data-ob-chat="0"]');
    chat1.checked = true;
    await chat1.dispatch('change');
    assert.equal(box.querySelector('[data-ob-sec="settings"]').checked, true, 'intended toggle preserved');

    // merge + overwriteMatches + busy/crossCard/aborted/error handling
    const ow = box.querySelector('[data-ob-opt="overwriteMatches"]');
    ow.checked = true;
    await ow.dispatch('change');
    applyImpl = async () => ({ ok: false, busy: true, error: 'Busy right now.' });
    await box.querySelector('[data-ob-act="apply-carry"]').click();
    assert.equal(applyCalls.at(-1)[0], 'RAW_FILE_SECRET_1.jsonl');
    assert.equal(applyCalls.at(-1)[1].mode, 'merge');
    assert.equal(applyCalls.at(-1)[1].overwriteMatches, true);
    assert.equal(applyCalls.at(-1)[1].trustPermissions, false);
    assert.ok(applyCalls.at(-1)[1].signal instanceof AbortSignal);
    assert.match(box.querySelector('[data-ob-carry-msg]').textContent, /Busy right now/);

    applyImpl = async () => ({ ok: false, crossCard: true, error: 'Different card.' });
    await box.querySelector('[data-ob-act="apply-carry"]').click();
    assert.match(box.querySelector('[data-ob-carry-msg]').textContent, /Different card/);

    applyImpl = async () => ({ ok: false, aborted: true, error: 'Cancelled mid-run.' });
    await box.querySelector('[data-ob-act="apply-carry"]').click();
    assert.match(box.querySelector('[data-ob-carry-msg]').textContent, /Cancelled mid-run/);

    applyImpl = async () => ({ ok: false, error: 'Unexpected failure.' });
    await box.querySelector('[data-ob-act="apply-carry"]').click();
    assert.match(box.querySelector('[data-ob-carry-msg]').textContent, /Unexpected failure/);

    // replace -> needsConfirm -> cancel -> retry -> confirmReplace: true (with busy onClosing guard)
    const modeSel = box.querySelector('[data-ob-opt="mode"]');
    modeSel.value = 'replace';
    await modeSel.dispatch('change');
    assert.ok(box.querySelector('[data-ob-replace-warn]'));
    assert.equal(box.querySelector('[data-ob-opt="overwriteMatches"]').disabled, true);

    applyImpl = async () => ({ ok: false, needsConfirm: true, error: 'Target has existing data.' });
    await box.querySelector('[data-ob-act="apply-carry"]').click();
    assert.ok(box.querySelector('[data-ob-confirm-replace]'));
    await box.querySelector('[data-ob-act="cancel-replace"]').click();
    assert.equal(box.querySelector('[data-ob-confirm-replace]'), null);

    await box.querySelector('[data-ob-act="apply-carry"]').click();
    const applyDef = deferred();
    applyImpl = () => applyDef.promise;
    const confirmP = box.querySelector('[data-ob-act="confirm-replace"]').click();
    assert.equal(rec.close(null), false, 'onClosing must block while carry-over is in flight');

    // Simulate carry-over committing, updating m.settingsOverride and bumping chatEpoch 10 -> 11
    m.settingsOverride = { weather: { climate: 'coastal' } };
    IDX.state.chatEpoch = 11;
    applyDef.resolve({
        ok: true,
        applied: ['settings', 'themes'],
        counts: { settings: 2, themes: 3 },
        skipped: ['optInApps'],
        skippedReasons: { optInApps: 'empty' },
        warnings: ['Dropped 1 disallowed key.', '   '],
        mode: 'replace',
        sourceFile: 'phonesim-RAW_SOURCE_1.json',
        chatEpoch: 11,
    });
    await confirmP;
    assert.equal(applyCalls.at(-1)[1].confirmReplace, true);
    assert.equal(applyCalls.at(-1)[1].overwriteMatches, false, 'replace mode forces overwriteMatches false');
    assert.equal(rec.closed, false, 'must stay open to show result banner & warnings');
    assertCleanTree(box, 'newchat-carry-after-apply');
    for (const secret of ['RAW_FILE_SECRET_1', 'RAW_FILE_SECRET_2', 'RAW_SOURCE_1', 'RAW_SOURCE_2', 'RAW_TARGET_ID', 'SECRET_CHAT_ID_999']) {
        assert.ok(!box.innerHTML.includes(secret), `raw identifier leaked after apply: ${secret}`);
    }
    const resBanner = box.querySelector('[data-ob-carry-result]');
    assert.ok(resBanner);
    assert.ok(resBanner.classList.contains('is-ok'));
    assert.match(resBanner.textContent, /Chat settings overrides \(2\)/);
    assert.match(resBanner.textContent, /nothing to copy/);
    assert.match(resBanner.textContent, /Dropped 1 disallowed key/);
    assert.equal(resBanner.querySelectorAll('li').length, 1, 'blank warnings must not produce empty <li>');
    assert.match(box.querySelector('[data-ob-undo-note]').textContent, /Undo stack/);
    assert.match(box.querySelector('[data-ob-inherited]').textContent, /Wallet: On/);

    // Review chat settings -> Fresh tab reflects carried-over override
    await resBanner.querySelector('[data-ob-act="go-fresh"]').click();
    assert.equal(box.querySelector('[data-ob-fs="weather.climate"]').value, 'coastal');
    assert.equal(box.querySelector('[data-ob-badge="weather.climate"]').textContent, 'This chat');

    // Close via × -> markNewChatPrompted called with updated chatEpoch 11 and no `value` key
    assert.equal(rec.close(null), true);
    const out = await p;
    assert.equal(out.applied, true);
    assert.equal(out.chatEpoch, 11);
    assert.equal(markCalls.length, 1);
    assert.deepEqual(markCalls[0], { chatId: 'SECRET_CHAT_ID_999', chatEpoch: 11 });
    assert.equal('value' in markCalls[0], false);

    // Empty state + go-fresh + applied:[] no-op + error state
    resetEnv({ withChat: true, chatId: 'chat-empty' });
    const hEmpty = installPopupHarness({ mode: 'onOpen' });
    const emptyMarks = [];
    const emptyApi = wrapApi({
        listSiblingChats: async () => ({ ok: true, kind: 'character', target: { kind: 'character', id: 'x', name: 'Nora' }, inherited: {}, chats: [], corruptCount: 0, tooLargeCount: 0, warnings: [] }),
        markNewChatPrompted: o => { emptyMarks.push(o); return IDX.api.markNewChatPrompted(o); },
    });
    const pEmpty = UIOB.openNewChatSetup(emptyApi);
    await flush();
    const eBox = hEmpty.opened[0].box;
    assert.ok(eBox.querySelector('[data-ob-empty]'));
    await eBox.querySelector('[data-ob-act="series-carry"]').click();
    await pEmpty;
    await flush();
    assert.equal(emptyMarks.length, 1);
    assert.equal(hEmpty.opened.length, 2);
    assert.ok(hEmpty.opened[1].box.classList.contains('phx-series-modal'));
    assert.equal(hEmpty.maxConcurrent, 1);
    hEmpty.opened[1].close(1);
    await flush();

    // Error state
    const hErr = installPopupHarness({ mode: 'onOpen' });
    const pErr = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: false, error: 'Disk error' }),
    }));
    await flush();
    assert.match(hErr.opened[0].box.querySelector('[data-ob-list-error]').textContent, /Disk error/);
    hErr.opened[0].close(null);
    await pErr;

    // applied: [] no-op does not claim undo snapshot and still calls markNewChatPrompted on close
    const { m: mNoop } = resetEnv({ withChat: true, chatId: 'chat-noop' });
    const hNoop = installPopupHarness({ mode: 'onOpen' });
    const noopMarks = [];
    const pNoop = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [siblingChats[0]], inherited: {}, warnings: [] }),
        applySiblingCarryOver: async () => ({ ok: true, applied: [], skipped: ['settings'], skippedReasons: { settings: 'unchanged' }, warnings: [], mode: 'merge', chatEpoch: 10 }),
        markNewChatPrompted: o => { noopMarks.push(o); return IDX.api.markNewChatPrompted(o); },
    }));
    await flush();
    await hNoop.opened[0].box.querySelector('[data-ob-act="apply-carry"]').click();
    const noopBanner = hNoop.opened[0].box.querySelector('[data-ob-carry-result]');
    assert.ok(noopBanner.classList.contains('is-info') && !noopBanner.classList.contains('is-ok'));
    assert.match(noopBanner.textContent, /already matches this chat/);
    assert.match(hNoop.opened[0].box.querySelector('[data-ob-undo-note]').textContent, /no Undo snapshot/i);
    assert.notEqual(mNoop.newChatPrompted, true);
    await hNoop.opened[0].box.querySelector('[data-ob-act="done"]').click();
    await pNoop;
    assert.deepEqual(noopMarks, [{ chatId: 'chat-noop', chatEpoch: 10 }]);
    assert.equal(mNoop.newChatPrompted, true);

    // Abort on destroy + stale chatEpoch guard (does not call markNewChatPrompted on wrong chat)
    resetEnv({ withChat: true, chatId: 'chat-abort' });
    const hAb = installPopupHarness({ mode: 'onOpen' });
    const abDef = deferred();
    let abSig = null;
    const pAb = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: ({ signal }) => { abSig = signal; return abDef.promise; },
    }));
    await flush();
    assert.equal(abSig.aborted, false);
    hAb.opened[0].close(null);
    await pAb;
    assert.equal(abSig.aborted, true);
    const abHtmlAfterClose = hAb.opened[0].box.innerHTML;
    abDef.resolve({ ok: true, chats: siblingChats, inherited: {}, warnings: [] });
    await flush();
    assert.equal(hAb.opened[0].box.innerHTML, abHtmlAfterClose, 'late resolve after close must not re-render');

    resetEnv({ withChat: true, chatId: 'chat-stale' });
    const hSt = installPopupHarness({ mode: 'onOpen' });
    const stDef = deferred();
    const stMarks = [];
    const pSt = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: () => stDef.promise,
        markNewChatPrompted: o => { stMarks.push(o); return { ok: true }; },
    }));
    await flush();
    IDX.state.chatEpoch = 99;
    stDef.resolve({ ok: true, chats: siblingChats, inherited: {}, warnings: [] });
    await flush();
    assert.ok(hSt.opened[0].box.querySelector('[data-ob-stale]'));
    assert.equal(hSt.opened[0].box.querySelector('[data-ob-chatlist]'), null);
    hSt.opened[0].close(null);
    await pSt;
    assert.equal(stMarks.length, 0);
});

/* ------------------------------------------------------------------ 8. New-chat: Fresh tab & no-prompt */
test('P6E.2 [8]: openNewChatSetup Fresh tab dirty-only overrides, clock validation, POV eligibility, opt-in apps, wizard handoff & no-prompt', async () => {
    const { m } = resetEnv({ withChat: true, chatId: 'chat-fresh-1' });
    m.clock = { date: '2026-05-10', day: 2, time: '08:00' };
    m.startSet = true;
    m.settingsOverride = { weather: { units: 'F' } };
    m.optInApps = { music: true };
    m.cast = {
        alice: { id: 'alice', name: 'Alice', kind: 'character', narrative: { enabled: false } },
        bob: { id: 'bob', name: 'Bob', kind: 'npc' },
        corp: { id: 'corp', name: 'Corp', kind: 'entity' },
        corpUp: { id: 'corpUp', name: 'CorpUp', kind: 'ENTITY' },
        mys1: { id: 'mys1', name: 'Shade', kind: 'mystery', mystery: { revealed: false } },
        mys2: { id: 'mys2', name: 'Unmasked', kind: 'mystery', mystery: { revealed: true } },
        mysUp: { id: 'mysUp', name: 'ShadeUp', kind: 'MYSTERY', mystery: { revealed: true } },
        pend: { id: 'pend', name: 'Pending', kind: 'character', pending: true },
        hid1: { id: 'hid1', name: 'Hidden1', kind: 'character', hideFromMe: true },
        hid2: { id: 'hid2', name: 'Hidden2', kind: 'character', mystery: { hideFromMe: true } },
    };
    Object.defineProperty(m.cast, 'toString', { value: { id: 'toString', name: 'BadProto', kind: 'character' }, enumerable: true });

    const raw = IDX.api.rawSettings();
    raw.cardOptInApps = { 'nora.png': { wallet: true } };
    // Separate corrupt 'false' normalization check from the valid-boolean rawBefore immutability snapshot
    raw.onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: 'false' };
    const hCorrupt = installPopupHarness({ mode: 'onOpen' });
    const pCorrupt = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [], inherited: {} }),
        markNewChatPrompted: () => ({ ok: true }),
    }), { tab: 'fresh' });
    await flush();
    assert.equal(hCorrupt.opened[0].box.querySelector('[data-ob-noprompt]').checked, true);
    hCorrupt.opened[0].close(null);
    await pCorrupt;

    raw.onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: false };
    const rawBefore = JSON.stringify(raw);

    const patches = [];
    let earlyWizCalls = 0;
    const api = wrapApi({
        listSiblingChats: async () => ({
            ok: true,
            kind: 'character',
            target: { kind: 'character', id: 'nora.png', name: 'Nora Vale' },
            inherited: { hasCardTheme: false, cardThemePack: '', cardAppSkinsCount: 0, cardOptInApps: { wallet: true } },
            chats: [],
        }),
        applyFreshChatSetup: (patch, opts) => {
            patches.push([patch, opts]);
            return IDX.api.applyFreshChatSetup(patch, opts);
        },
        openStorySetup: () => { earlyWizCalls++; },
    });

    const harness = installPopupHarness({ mode: 'onOpen' });
    const p = UIOB.openNewChatSetup(api, { tab: 'fresh' });
    await flush();
    const rec = harness.opened[0];
    const box = rec.box;
    assertCleanTree(box, 'newchat-fresh');

    // ui-assist adds nothing on fresh tab
    UIASSIST.enhanceAssist(box, wrapApi({ assistField: async () => { aiCalls++; return 'x'; } }));
    assert.equal(box.querySelectorAll('.phx-aibar').length, 0);

    // Don't show automatically inverted from normalized 'false' -> checked
    assert.equal(box.querySelector('[data-ob-noprompt]').checked, true);

    // POV eligibility + lock disabled on (auto) + autoDetectHeader note
    const povSel = box.querySelector('[data-ob-pov]');
    const povVals = povSel.querySelectorAll('option').map(o => o.value);
    assert.deepEqual(povVals, ['', 'alice', 'bob']);
    assert.equal(box.querySelector('[data-ob-povlock]').disabled, true);
    assert.ok(box.querySelector('[data-ob-autodetect-note]'));

    // Badges: weather.units is This chat, weather.climate is Inherited
    assert.equal(box.querySelector('[data-ob-badge="weather.units"]').textContent, 'This chat');
    assert.equal(box.querySelector('[data-ob-badge="weather.climate"]').textContent, 'Inherited');

    // Opt-in apps show card-inherited state & chat override
    const walletSel = box.querySelector('[data-ob-oa="wallet"]');
    assert.match(walletSel.querySelector('option[value="inherit"]').textContent, /card: On/);
    assert.equal(box.querySelector('[data-ob-oa="music"]').value, 'on');
    assert.equal(box.querySelectorAll('[data-ob-oa]').length, 5);

    // Client-side year < 1 rejected without calling applyFreshChatSetup
    const dateEl = box.querySelector('[data-ob-clk="date"]');
    dateEl.value = '0000-01-01';
    await dateEl.dispatch('input');
    await box.querySelector('[data-ob-act="save-fresh"]').click();
    assert.equal(rec.closed, false);
    assert.equal(patches.length, 0);
    assert.match(box.querySelector('[data-ob-fresh-msg]').textContent, /0001 or later/);

    // Server-side invalid date stays open on save-wizard and does NOT launch wizard
    const dateEl2 = box.querySelector('[data-ob-clk="date"]');
    dateEl2.value = '2026-99-99';
    await dateEl2.dispatch('input');
    await box.querySelector('[data-ob-act="save-wizard"]').click();
    assert.equal(rec.closed, false);
    assert.equal(patches.length, 1);
    assert.equal(earlyWizCalls, 0);
    assert.equal(harness.opened.length, 1);
    assert.match(box.querySelector('[data-ob-fresh-msg]').textContent, /Invalid clock date/);

    // Restore unchanged date, set whitespace-only time (omitted), edit day to 5
    box.querySelector('[data-ob-clk="date"]').value = '2026-05-10';
    await box.querySelector('[data-ob-clk="date"]').dispatch('input');
    box.querySelector('[data-ob-clk="time"]').value = '   ';
    await box.querySelector('[data-ob-clk="time"]').dispatch('input');
    box.querySelector('[data-ob-clk="day"]').value = '5';
    await box.querySelector('[data-ob-clk="day"]').dispatch('input');

    // Pick POV alice + lock
    const pov2 = box.querySelector('[data-ob-pov]');
    pov2.value = 'alice';
    await pov2.dispatch('change');
    const lockEl = box.querySelector('[data-ob-povlock]');
    assert.equal(lockEl.disabled, false);
    lockEl.checked = true;
    await lockEl.dispatch('change');

    // Toggle style.strictPov on then back off -> not dirty!
    const sp1 = box.querySelector('[data-ob-fs="style.strictPov"]');
    sp1.checked = true;
    await sp1.dispatch('change');
    assert.equal(box.querySelector('[data-ob-badge="style.strictPov"]').textContent, 'This chat');
    const sp2 = box.querySelector('[data-ob-fs="style.strictPov"]');
    sp2.checked = false;
    await sp2.dispatch('change');
    assert.equal(box.querySelector('[data-ob-badge="style.strictPov"]').textContent, 'Inherited');

    // Set weather.climate = 'desert' (dirty) and reset weather.units -> null
    const cl = box.querySelector('[data-ob-fs="weather.climate"]');
    cl.value = 'desert';
    await cl.dispatch('change');
    await box.querySelector('[data-sreset="weather.units"]').click();
    assert.equal(box.querySelector('[data-ob-badge="weather.units"]').textContent, 'Inherited');

    // Opt-in apps: wallet -> off, music -> inherit, clock -> on
    const w2 = box.querySelector('[data-ob-oa="wallet"]');
    w2.value = 'off';
    await w2.dispatch('change');
    const mu2 = box.querySelector('[data-ob-oa="music"]');
    mu2.value = 'inherit';
    await mu2.dispatch('change');
    const ck2 = box.querySelector('[data-ob-oa="clock"]');
    ck2.value = 'on';
    await ck2.dispatch('change');

    // Save & finish
    await box.querySelector('[data-ob-act="save-fresh"]').click();
    const out = await p;
    assert.equal(out.saved, true);
    assert.equal(out.openWizard, false);
    assert.equal(rec.closed, true);

    const [savedPatch, savedOpts] = patches.at(-1);
    assert.deepEqual(savedPatch.clock, { day: 5 });
    assert.equal(savedPatch.activePov, 'alice');
    assert.equal(savedPatch.povLocked, true);
    assert.deepEqual(savedPatch.overrides, { 'weather.climate': 'desert', 'weather.units': null });
    assert.deepEqual(savedPatch.optInApps, { wallet: false, music: 'inherit', clock: true });
    assert.equal(savedOpts.markPrompted, true);
    assert.deepEqual(m.settingsOverride, { weather: { climate: 'desert' } });
    assert.equal(m.clock.day, 5);
    assert.equal(m.currentPov, 'alice');
    assert.equal(m.povLocked, true);
    assert.equal(m.optInApps.wallet, false);
    assert.equal(m.optInApps.clock, true);
    assert.equal(m.optInApps.music, undefined);
    assert.equal(JSON.stringify(IDX.api.rawSettings()), rawBefore, 'rawSettings must stay untouched by fresh setup');

    // Save & run AI Story Setup Wizard → closes BEFORE calling openStorySetup; warnings toast hides raw rejected keys; noprompt toggles globally
    const hWiz = installPopupHarness({ mode: 'onOpen' });
    const wizEvents = [];
    const obCalls = [];
    IDX.state.settingsScope = 'chat';
    clearToasts();
    const wizApi = wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [], inherited: {} }),
        setOnboardingSettings: patch => { obCalls.push(patch); return IDX.api.setOnboardingSettings(patch); },
        applyFreshChatSetup: () => ({
            ok: true, changed: true, applied: [], appliedOverrides: [], appliedOptInApps: [],
            rejected: ['RAW_REJECTED_KEY_SECRET'],
            warnings: ['Ignored unsupported override key.'],
            chatEpoch: IDX.state.chatEpoch,
        }),
        openStorySetup: () => {
            wizEvents.push({ closed: hWiz.opened[0].closed, active: hWiz.activeCount });
        },
    });
    const pWiz = UIOB.openNewChatSetup(wizApi, { tab: 'fresh' });
    await flush();
    const np = hWiz.opened[0].box.querySelector('[data-ob-noprompt]');
    np.checked = false;
    await np.dispatch('change');
    assert.deepEqual(obCalls, [{ newChatPrompt: true }]);
    assert.equal(IDX.api.rawSettings().onboarding.newChatPrompt, true);
    assert.equal(m.settingsOverride.onboarding, undefined);

    await hWiz.opened[0].box.querySelector('[data-ob-act="save-wizard"]').click();
    const wizOut = await pWiz;
    assert.equal(wizOut.saved, true);
    assert.equal(wizOut.openWizard, true);
    assert.deepEqual(wizEvents, [{ closed: true, active: 0 }]);
    assert.ok(toasts.some(t => t.level === 'warning' && t.msg.includes('Ignored unsupported override key.')));
    assert.ok(!toasts.some(t => t.msg.includes('RAW_REJECTED_KEY_SECRET')));
});

/* ------------------------------------------------------------------ 9. 6E-2A T1/T2/N2: no-dom, gen guard, unwrap, skipBacklog */
test('P6E.2 [9]: no-dom abort & gen guard, ui-settings unwrap, and refreshPopout skipBacklog 0-AI-call guarantee', async () => {
    const { s } = resetEnv({ withChat: true, chatId: 'chat-t1' });
    const host = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? host : null);
    await UI.initSettingsUi(IDX.api);

    // Queue a new-chat prompt while welcome is active, then verify no-dom does not mark seen or drain queue
    let newChatOpens = 0;
    const origOpeners = IDX.api.getOnboardingOpeners();
    const wGate = deferred();
    IDX.api.registerOnboardingOpeners({
        welcome: async (apiRef, o) => {
            await wGate.promise;
            return origOpeners.welcome(apiRef, o);
        },
        newChat: async () => { newChatOpens++; return { ok: true }; },
    });
    stCtx.callGenericPopup = null;
    const pNoDom = IDX.api.openWelcomeWalkthrough({ auto: true });
    IDX.api.onChatCreated({ group: false });
    await new Promise(r => setTimeout(r, 30));
    wGate.resolve();
    const noDomRes = await pNoDom;
    await flush();
    assert.equal(noDomRes.ok, false);
    assert.equal(noDomRes.aborted, true);
    assert.equal(noDomRes.reason, 'no-dom');
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, false);
    assert.equal(newChatOpens, 0, 'queuedNewChat must not drain on no-dom');

    // Registered welcome opener passes markSeen: false so resetOnboardingRuntime() prevents markWelcomeSeen
    IDX.api.registerOnboardingOpeners(origOpeners);
    const hGen = installPopupHarness({ mode: 'onOpen' });
    const pGen = IDX.api.openWelcomeWalkthrough({ auto: false });
    await flush();
    assert.equal(hGen.opened.length, 1);
    IDX.resetOnboardingRuntime({ clearOpeners: false });
    hGen.opened[0].close(1);
    const genRes = await pGen;
    assert.equal(genRes.ok, false);
    assert.equal(genRes.reason, 'reset');
    assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, false, 'markSeen: false respects runtime.gen guard');

    // ui-settings.js defensively unwraps { ok: true, result: { ok: false, aborted: true, reason } } and direct aborts
    const wrap = makeNode('div');
    wrap.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: true });
    let syncs = 0;
    let redraws = 0;
    let wResp = null;
    let nResp = null;
    const uApi = wrapApi({
        openWelcomeWalkthrough: async () => wResp,
        openNewChatSetup: async () => nResp,
    });
    SETUI.bindSettingsEvents(wrap, uApi, { onSync: () => { syncs++; }, onRedraw: () => { redraws++; } });
    const wBtn = wrap.querySelector('[data-ui="walkthrough"]');
    const nBtn = wrap.querySelector('[data-ui="newchatsetup"]');

    clearToasts();
    wResp = { ok: true, result: { ok: false, aborted: true, reason: 'no-dom' } };
    await wBtn.click();
    assert.ok(toasts.some(t => t.level === 'warning' && /popup UI is not ready/i.test(t.msg)));
    assert.equal(syncs, 0);
    assert.equal(redraws, 0);

    clearToasts();
    wResp = { ok: false, aborted: true, reason: 'no-dom' };
    await wBtn.click();
    assert.ok(toasts.some(t => t.level === 'warning' && /popup UI is not ready/i.test(t.msg)));
    assert.equal(syncs, 0);
    assert.equal(redraws, 0);

    clearToasts();
    nResp = { ok: true, result: { ok: false, aborted: true, reason: 'chat-changed' } };
    await nBtn.click();
    assert.ok(toasts.some(t => t.level === 'warning' && /chat changed/i.test(t.msg)));
    assert.equal(syncs, 0);
    assert.equal(redraws, 0);

    clearToasts();
    nResp = { ok: false, aborted: true, reason: 'chat-changed' };
    await nBtn.click();
    assert.ok(toasts.some(t => t.level === 'warning' && /chat changed/i.test(t.msg)));
    assert.equal(syncs, 0);
    assert.equal(redraws, 0);

    // 6E-2A T2: open #phx-popout with fillerMode='ai', flavorChats>0, !ph.backlogAt, bgAllowed()=true -> 0 AI calls
    const { m: mPop } = resetEnv({ withChat: true, chatId: 'chat-pop-t2' });
    mPop.cast = { alice: { id: 'alice', name: 'Alice', kind: 'character', hasPhone: true } };
    mPop.phones = { alice: { feeds: {}, apps: [], appState: {} } };
    const raw = IDX.api.rawSettings();
    raw.enabled = true;
    raw.ai.enabled = true;
    raw.ai.pauseBackground = false;
    raw.fillerMode = 'ai';
    raw.flavorChats = 3;
    raw.defaultPov = 'alice';
    const popHost = makeNode('div', { id: 'phx-popout', class: 'is-open' });
    popHost.style.left = '10px';
    popHost.style.top = '10px';
    popHost.getBoundingClientRect = () => ({ left: 10, top: 10, width: 320, height: 600, right: 330, bottom: 610 });
    const popBody = makeNode('div', { class: 'phx-pop-body' });
    popHost.appendChild(popBody);
    docObj.getElementById = id => (id === 'phx-popout' ? popHost : null);
    IDX.state.backlogBusy = {};
    const seqBefore = IDX.state.popRenderSeq || 0;
    let memSaves = 0;
    IDX.state.memory.save = () => { memSaves++; };

    const hPop = installPopupHarness({ mode: 'onOpen' });
    const pPop = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'display' });
    await flush();
    const ef = hPop.opened[0].box.querySelector('[data-ob-s="phoneLook.externalFonts"]');
    ef.checked = false;
    await ef.dispatch('change');
    await flush();
    assert.ok((IDX.state.popRenderSeq || 0) > seqBefore, 'renderPopout should have executed on open pop-out');
    assert.equal(memSaves, 0, 'persist: false must skip state.memory.save()');
    assert.equal(!!(IDX.state.backlogBusy && IDX.state.backlogBusy.alice), false);
    assert.equal(aiCalls, 0);
    hPop.opened[0].close(1);
    await pPop;

    // Also verify applyFreshChatSetup with open pop-out triggers 0 backlog AI calls
    const seqBeforeFresh = IDX.state.popRenderSeq || 0;
    const fRes = IDX.api.applyFreshChatSetup({ overrides: { 'weather.units': 'F' } }, { chatId: 'chat-pop-t2', chatEpoch: IDX.state.chatEpoch });
    await flush();
    assert.equal(fRes.ok, true);
    assert.ok((IDX.state.popRenderSeq || 0) > seqBeforeFresh);
    assert.equal(aiCalls, 0);
});

/* ------------------------------------------------------------------ 10. 6E-2A T3 & 6E-2B H2: popup close resilience */
test('P6E.2 [10]: requestPopupClose false/reject recovery, no raw dlg.close(), null cancel code, Popup.util.popups & dialog mode', async () => {
    resetEnv({ withChat: true, chatId: 'chat-close-1' });

    // 1. Welcome: dialog with ONLY disabled button + dlg.close() spy -> returns false, no dlg.close(), no freeze, reverts outcomes
    let dlgCloseCalls = 0;
    let manualClose = null;
    stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
        const d = deferred();
        const dlg = makeNode('dialog', { class: 'popup' });
        const disBtn = makeNode('button', { type: 'button', class: 'popup-button-ok', disabled: '' });
        let disClicks = 0;
        disBtn.addEventListener('click', () => { disClicks++; });
        dlg.close = () => { dlgCloseCalls++; };
        dlg.appendChild(box);
        dlg.appendChild(disBtn);
        manualClose = () => {
            assert.equal(disClicks, 0, 'disabled popup button must be skipped');
            if (typeof opts.onClosing === 'function') opts.onClosing();
            d.resolve(null);
        };
        return d.promise;
    };
    let jumpCalls = 0;
    const pW = UIOB.openWelcomeWalkthrough(IDX.api, {
        step: 'explore',
        onOpenManager: () => { jumpCalls++; },
    });
    await flush();
    // Grab box via dialog wrapper by re-running with captured ref
    manualClose();
    await pW;

    let wBox = null;
    const origStub = stCtx.callGenericPopup;
    stCtx.callGenericPopup = (box, t, v, opts) => { wBox = box; return origStub(box, t, v, opts); };
    const pW2 = UIOB.openWelcomeWalkthrough(IDX.api, {
        step: 'explore',
        onOpenManager: () => { jumpCalls++; },
    });
    await flush();
    clearToasts();
    await wBox.querySelector('[data-ob-jump="cast:cast"]').click();
    assert.equal(dlgCloseCalls, 0, 'raw dlg.close() must never be called');
    assert.ok(toasts.some(t => t.msg === 'Click Close to dismiss.'));
    // Not frozen: can click skip (also fails & reverts), switch to ready, click open-newchat & done, and toggle a setting
    await wBox.querySelector('[data-ob-act="skip"]').click();
    await wBox.querySelector('[data-ob-step="welcome"]').click();
    assert.ok(wBox.querySelector('[data-ob-step-pane="welcome"]'));
    const pb = wBox.querySelector('[data-ob-s="ai.pauseBackground"]');
    pb.checked = true;
    await pb.dispatch('change');
    assert.equal(IDX.api.rawSettings().ai.pauseBackground, true);
    await wBox.querySelector('[data-ob-step="ready"]').click();
    await wBox.querySelector('[data-ob-act="open-newchat"]').click();
    await wBox.querySelector('[data-ob-act="done"]').click();
    assert.equal(dlgCloseCalls, 0);
    manualClose();
    const outW2 = await pW2;
    assert.equal(jumpCalls, 0, 'stale pendingJump must not fire on manual Close');
    assert.equal(outW2.jumped, false);
    assert.equal(outW2.jumpTarget, '');
    assert.equal(outW2.skipped, false);
    assert.equal(outW2.completed, false);
    assert.equal(outW2.openNewChat, false);

    // 2. complete(code) without POPUP_RESULT uses null for cancel (not 0) and 1 for affirmative
    delete stCtx.POPUP_RESULT;
    const seenCodes = [];
    stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
        wBox = box;
        const d = deferred();
        opts.onOpen({ complete: code => { seenCodes.push(code); opts.onClosing?.(); d.resolve(code); } });
        return d.promise;
    };
    const pCancel = UIOB.openWelcomeWalkthrough(IDX.api);
    await flush();
    await wBox.querySelector('[data-ob-act="skip"]').click();
    await pCancel;
    const pOk = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'ready' });
    await flush();
    await wBox.querySelector('[data-ob-act="done"]').click();
    await pOk;
    assert.deepEqual(seenCodes, [null, 1]);

    // 3. Rejecting completeAffirmative(): (a) falls back to enabled .popup-button-ok (skipping disabled); (b) no button -> reverts
    const unhandled = [];
    const onUr = err => unhandled.push(err);
    process.on('unhandledRejection', onUr);
    try {
        stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
            wBox = box;
            const d = deferred();
            const dlg = makeNode('dialog', { class: 'popup' });
            const badBtn = makeNode('button', { type: 'button', class: 'popup-button-ok', disabled: '' });
            const goodBtn = makeNode('button', { type: 'button', class: 'popup-button-ok' });
            goodBtn.addEventListener('click', () => { opts.onClosing?.(); d.resolve(1); });
            dlg.appendChild(box);
            dlg.appendChild(badBtn);
            dlg.appendChild(goodBtn);
            opts.onOpen({ completeAffirmative: () => Promise.reject(new Error('async close fail')) });
            return d.promise;
        };
        const pRejFb = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'ready' });
        await flush();
        await wBox.querySelector('[data-ob-act="done"]').click();
        const outRejFb = await pRejFb;
        assert.equal(outRejFb.completed, true);

        let rejManual = null;
        stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
            wBox = box;
            const d = deferred();
            opts.onOpen({ completeAffirmative: () => Promise.reject(new Error('async close fail 2')) });
            rejManual = () => { opts.onClosing?.(); d.resolve(null); };
            return d.promise;
        };
        clearToasts();
        const pRejFail = UIOB.openWelcomeWalkthrough(IDX.api, { step: 'ready' });
        await flush();
        await wBox.querySelector('[data-ob-act="done"]').click();
        await flush();
        assert.ok(toasts.some(t => t.msg === 'Click Close to dismiss.'));
        await wBox.querySelector('[data-ob-step="welcome"]').click();
        assert.ok(wBox.querySelector('[data-ob-step-pane="welcome"]'));
        rejManual();
        const outRejFail = await pRejFail;
        assert.equal(outRejFail.completed, false);
        await flush();
        assert.equal(unhandled.length, 0, 'no unhandled promise rejections');
    } finally {
        process.removeListener('unhandledRejection', onUr);
    }

    // 4. openNewChatSetup via Popup.util.popups and dialog mode
    let nBox = null;
    stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
        nBox = box;
        const d = deferred();
        const content = makeNode('div');
        content.appendChild(box);
        const inst = { content, completeCancelled: () => { opts.onClosing?.(); d.resolve(null); } };
        stCtx.Popup = { util: { popups: [{ content: makeNode('div') }, inst] } };
        return d.promise;
    };
    const pUtil = UIOB.openNewChatSetup(wrapApi({ listSiblingChats: async () => ({ ok: true, chats: [] }) }));
    await flush();
    await nBox.querySelector('[data-ob-act="skip"]').click();
    assert.equal((await pUtil).skipped, true);
    delete stCtx.Popup;

    const hDlg = installPopupHarness({ mode: 'dialog' });
    const pDlg = UIOB.openNewChatSetup(wrapApi({ listSiblingChats: async () => ({ ok: true, chats: [] }) }));
    await flush();
    await hDlg.opened[0].box.querySelector('[data-ob-act="skip"]').click();
    assert.equal((await pDlg).skipped, true);

    // 5. openNewChatSetup: requestPopupClose === false on series-carry and runFreshSave(openWizard: true)
    const { m } = resetEnv({ withChat: true, chatId: 'chat-close-2' });
    let nManual = null;
    stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
        nBox = box;
        const d = deferred();
        nManual = () => { opts.onClosing?.(); d.resolve(null); };
        return d.promise;
    };
    let seriesCalls = 0;
    let wizCalls = 0;
    const savedPatches = [];
    const pNcFail = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [] }),
        applyFreshChatSetup: (patch, opts) => { savedPatches.push(patch); return IDX.api.applyFreshChatSetup(patch, opts); },
        openStorySetup: () => { wizCalls++; },
    }), { onOpenSeriesCarry: () => { seriesCalls++; } });
    await flush();
    clearToasts();
    await nBox.querySelector('[data-ob-act="series-carry"]').click();
    assert.ok(toasts.some(t => t.msg === 'Click Close to dismiss.'));
    // Still interactive: switch to fresh, edit day, click save-wizard
    await nBox.querySelector('[data-ob-tab="fresh"]').click();
    const dayEl = nBox.querySelector('[data-ob-clk="day"]');
    dayEl.value = '7';
    await dayEl.dispatch('input');
    clearToasts();
    await nBox.querySelector('[data-ob-act="save-wizard"]').click();
    assert.equal(m.clock.day, 7);
    assert.equal(nBox.querySelector('[data-ob-act="save-wizard"]').disabled, false);
    assert.equal(nBox.querySelector('[data-ob-act="save-fresh"]').disabled, false);
    assert.ok(!/Saving/.test(nBox.querySelector('[data-ob-act="save-fresh"]').textContent));
    assert.match(nBox.querySelector('[data-ob-fresh-msg]').textContent, /Saved setup for this chat.*Click Close to dismiss/i);
    // Draft was re-synced: saving again sends empty patch (no duplicate day: 7)
    await nBox.querySelector('[data-ob-act="save-fresh"]').click();
    assert.deepEqual(savedPatches.at(-1), {});
    nManual();
    const outNcFail = await pNcFail;
    assert.equal(outNcFail.saved, true);
    assert.equal(outNcFail.openSeries, false);
    assert.equal(outNcFail.openWizard, false);
    assert.equal(seriesCalls, 0);
    assert.equal(wizCalls, 0);
});

/* ------------------------------------------------------------------ 11. 6E-2A T4/T5 & Welcome L/N regressions */
test('P6E.2 [11]: readRawSettings fail-closed, withGlobalScope race, preset overrides/history/busy/preview, ARIA & copy', async () => {
    // T4a: readRawSettings fails closed on null, array, throw, and absent with ovHas in global scope
    const { m } = resetEnv({ withChat: true, chatId: 'chat-t4' });
    IDX.state.settingsScope = 'global';
    m.settingsOverride = { style: { strictPov: true } };
    const harness = installPopupHarness({ mode: 'onOpen' });
    for (const rawImpl of [() => null, () => [], () => { throw new Error('raw boom'); }, undefined]) {
        const api = wrapApi({ rawSettings: rawImpl });
        const p = UIOB.openWelcomeWalkthrough(api, { step: 'story' });
        await flush();
        const box = harness.opened.at(-1).box;
        const sp = box.querySelector('[data-ob-s="style.strictPov"]');
        assert.equal(sp.checked, false, 'must not leak chat override as global value');
        clearToasts();
        sp.checked = false;
        await sp.dispatch('change');
        assert.equal(m.settingsOverride.style.strictPov, true, 'must not mutate settingsOverride on change');
        assert.ok(toasts.some(t => t.msg === 'Global settings are unavailable.'));
        clearToasts();
        await box.querySelector('[data-sreset="style.strictPov"]').click();
        assert.equal(m.settingsOverride.style.strictPov, true, 'must not mutate settingsOverride on reset');
        assert.ok(!toasts.some(t => /Restored the default/i.test(t.msg)));
        harness.opened.at(-1).close(null);
        await p;
    }

    // T4b: withGlobalScope restores synchronously for sync calls, and skips restore on mid-await chat switch/close
    IDX.state.settingsScope = 'chat';
    let syncInside = '';
    const pSync = UIOB.openWelcomeWalkthrough(wrapApi({
        previewApiMixPreset: () => { syncInside = IDX.state.settingsScope; return []; },
    }), { step: 'api' });
    await flush();
    const sBox = harness.opened.at(-1).box;
    const prevP = sBox.querySelector('[data-ob-act="preset-preview"]').click();
    assert.equal(syncInside, 'global');
    assert.equal(IDX.state.settingsScope, 'chat', 'sync return must restore settingsScope before microtask');
    await prevP;
    harness.opened.at(-1).close(null);
    await pSync;

    // Mid-await chat close + chat switch
    for (const mode of ['close', 'switch']) {
        resetEnv({ withChat: true, chatId: `chat-race-${mode}` });
        IDX.state.settingsScope = 'chat';
        const hR = installPopupHarness({ mode: 'onOpen' });
        const def = deferred();
        const pR = UIOB.openWelcomeWalkthrough(wrapApi({ previewApiMixPreset: () => def.promise }), { step: 'api' });
        await flush();
        const rBox = hR.opened[0].box;
        const clickP = rBox.querySelector('[data-ob-act="preset-preview"]').click();
        // L3: presetBusy='preview' labels & disabled guards
        assert.equal(rBox.querySelector('[data-ob-act="preset-preview"]').textContent, 'Previewing…');
        assert.ok(!/Applying/.test(rBox.querySelector('[data-ob-act="preset-apply"]').textContent));
        assert.equal(rBox.querySelector('[data-ob-step="welcome"]').disabled, true);
        assert.equal(rBox.querySelector('[data-ob-jump="settings:api"]').disabled, true);
        assert.equal(rBox.querySelector('[data-ob-s="ai.auto"]').disabled, true);
        assert.equal(rBox.querySelector('[data-sreset="ai.auto"]').disabled, true);
        const autoBefore = IDX.api.rawSettings().ai.auto;
        const autoEl = rBox.querySelector('[data-ob-s="ai.auto"]');
        autoEl.checked = !autoBefore;
        await autoEl.dispatch('change');
        assert.equal(IDX.api.rawSettings().ai.auto, autoBefore, 'onChange blocked while presetBusy');

        // Simulate chat close/switch mid-await
        IDX.state.chatEpoch++;
        IDX.state.memory.mem = mode === 'close' ? null : MEM.emptyMemory('chat-race-other');
        IDX.state.settingsScope = 'global';
        docObj.activeElement = null;
        def.resolve([]);
        await clickP;
        assert.equal(IDX.state.settingsScope, 'global', `must not restore stale chat scope after ${mode}`);
        assert.equal(docObj.activeElement, rBox.querySelector('[data-ob-act="preset-preview"]'), 'focus restored after busy');
        hR.opened[0].close(null);
        await pR;
    }

    // T5a: countPresetOverrides counts ai.tokensByKind.expand + N4 message + curKey fallback + coding badge
    const { m: mOv } = resetEnv({ withChat: true, chatId: 'chat-t5' });
    mOv.settingsOverride = { ai: { tokensByKind: { expand: 777 } } };
    const hOv = installPopupHarness({ mode: 'onOpen' });
    const customPresets = {
        alpha: { label: 'Alpha', about: 'A', set: { 'ai.maxTokens': 1200, 'ai.constructor.x': 1 } },
        hybrid: { label: 'Hidden', about: 'Not in keys', set: {} },
    };
    const pOv = UIOB.openWelcomeWalkthrough(wrapApi({
        API_MIX_PRESETS: customPresets,
        API_MIX_PRESET_KEYS: ['alpha'],
        applyApiMixPreset: () => ({ ok: true, appliedCount: 1, undoId: 'u-alpha' }),
        proposalUndoList: () => [{ id: 'u-alpha' }],
    }), { step: 'api' });
    await flush();
    const ovBox = hOv.opened[0].box;
    assert.match(ovBox.querySelector('[data-ob-scope-notice]').textContent, /1 setting in the selected API-mix preset.*updates or clears/i);
    assert.match(ovBox.textContent, /Inherit Strong/);
    assert.ok(ovBox.querySelector('.phx-ob-presets[role="radiogroup"]'));
    await ovBox.querySelector('[data-ob-act="preset-apply"]').click();
    assert.match(ovBox.querySelector('[data-ob-preset-msg]').textContent, /1 active chat override/i);
    hOv.opened[0].close(null);
    await pOv;

    // T5b: presetHistory A -> B -> undo B preserves A (and can undo A), appliedCount:0 skipped, stale undoId pruned
    resetEnv({ withChat: true, chatId: 'chat-hist' });
    const hHist = installPopupHarness({ mode: 'onOpen' });
    let undoList = [];
    let applySeq = 0;
    let nextApplyCount = 5;
    let nextUndoRes = id => { undoList = undoList.filter(x => x.id !== id); return { ok: true }; };
    const undoneIds = [];
    const pHist = UIOB.openWelcomeWalkthrough(wrapApi({
        applyApiMixPreset: key => {
            if (nextApplyCount === 0) return { ok: true, appliedCount: 0, undoId: '' };
            const id = `u-${key}-${++applySeq}`;
            undoList.push({ id });
            return { ok: true, appliedCount: nextApplyCount, undoId: id };
        },
        proposalUndoList: () => undoList.slice(),
        undoProposal: id => { undoneIds.push(id); return nextUndoRes(id); },
    }), { step: 'api' });
    await flush();
    const hb = hHist.opened[0].box;
    // appliedCount: 0 does not record history
    nextApplyCount = 0;
    await hb.querySelector('[data-ob-act="preset-apply"]').click();
    await hb.querySelector('[data-ob-step="ready"]').click();
    assert.match(hb.querySelector('[data-ob-summary]').textContent, /No changes made yet/i);
    // Apply A (free) then B (hybrid)
    nextApplyCount = 5;
    await hb.querySelector('[data-ob-step="api"]').click();
    hb.querySelector('[data-ob-preset="free"]').checked = true;
    await hb.querySelector('[data-ob-preset="free"]').dispatch('change');
    await hb.querySelector('[data-ob-act="preset-apply"]').click();
    hb.querySelector('[data-ob-preset="hybrid"]').checked = true;
    await hb.querySelector('[data-ob-preset="hybrid"]').dispatch('change');
    await hb.querySelector('[data-ob-act="preset-apply"]').click();
    // Undo B -> A remains in Step 6 summary & undo button stays visible
    await hb.querySelector('[data-ob-act="preset-undo"]').click();
    assert.deepEqual(undoneIds, ['u-hybrid-2']);
    assert.ok(hb.querySelector('[data-ob-act="preset-undo"]'));
    await hb.querySelector('[data-ob-step="ready"]').click();
    assert.match(hb.querySelector('[data-ob-summary]').textContent, /Free \/ Low-Context/);
    // not-found clears stale undoId while keeping A in summary
    await hb.querySelector('[data-ob-step="api"]').click();
    nextUndoRes = () => ({ ok: false, reason: 'not-found', error: 'Expired.' });
    await hb.querySelector('[data-ob-act="preset-undo"]').click();
    assert.equal(hb.querySelector('[data-ob-act="preset-undo"]'), null);
    // Apply again, then clear undoList (simulating resetChatTransientState) -> pruned on render
    await hb.querySelector('[data-ob-act="preset-apply"]').click();
    assert.ok(hb.querySelector('[data-ob-act="preset-undo"]'));
    undoList = [];
    await hb.querySelector('[data-ob-step="ready"]').click();
    await hb.querySelector('[data-ob-step="api"]').click();
    assert.equal(hb.querySelector('[data-ob-act="preset-undo"]'), null);
    hHist.opened[0].close(null);
    await pHist;

    // L2: formatPreviewRow (forbidden path, null-proto object, long string spoiler, empty label/key) + L4 emitToast arc.premise
    const { m: mL2 } = resetEnv({ withChat: true, chatId: 'chat-l2' });
    mL2.quests = [{ id: 'q1', name: 'Arc', premise: 'Obsidian Vault Betrayal' }];
    const nullProto = Object.create(null);
    nullProto.self = nullProto;
    const hL2 = installPopupHarness({ mode: 'dialog' });
    let syncSeq = 0;
    let extraSyncs = 0;
    let failOb = false;
    const pL2 = UIOB.openWelcomeWalkthrough(wrapApi({
        previewApiMixPreset: () => [
            { key: 'ai.customKey', label: 'API Key', now: 'old-secret', proposed: 'new-secret' },
            { key: 'style.note', label: 'Note', now: 'ok', proposed: 'x'.repeat(200) + ' Obsidian Vault Betrayal' },
            { key: 'style.obj', label: '', now: nullProto, proposed: 'plain' },
            { key: '', label: '', now: 'a', proposed: 'b' },
        ],
        setOnboardingSettings: patch => {
            if (failOb) return { ok: false, error: 'Failed: Obsidian Vault Betrayal' };
            syncSeq++; // simulates core calling syncSettingsUi()
            return { ok: true, changed: true, onboarding: { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: patch.newChatPrompt } };
        },
    }), {
        onSync: () => { extraSyncs++; },
        syncToken: () => syncSeq,
        onOpenManager: () => { throw new Error('Jump leaked Obsidian Vault Betrayal'); },
    });
    await flush();
    const lBox = hL2.opened[0].box;
    const scroller = hL2.opened[0].dlg.querySelector('.popup-content');
    // L9 copy + L7 ARIA + N8 visitedSteps
    assert.match(lBox.textContent, /0 extra AI calls/);
    assert.equal(lBox.querySelector('nav[role="tablist"]'), null);
    assert.ok(lBox.querySelector('div[role="tablist"]'));
    const pane = lBox.querySelector('[role="tabpanel"]');
    const tab0 = lBox.querySelector('[data-ob-step="welcome"]');
    assert.equal(tab0.getAttribute('aria-controls'), pane.id);
    assert.equal(pane.getAttribute('aria-labelledby'), tab0.id);
    // Jump directly to step 4 -> steps 2 & 3 are NOT is-done
    await lBox.querySelector('[data-ob-step="display"]').click();
    assert.equal(lBox.querySelector('[data-ob-step="welcome"]').classList.contains('is-done'), true);
    assert.equal(lBox.querySelector('[data-ob-step="api"]').classList.contains('is-done'), false);
    assert.equal(lBox.querySelector('[data-ob-step="story"]').classList.contains('is-done'), false);
    // N5: syncToken avoids double onSync
    const ncp = lBox.querySelector('[data-ob-s="onboarding.newChatPrompt"]');
    ncp.checked = false;
    await ncp.dispatch('change');
    assert.equal(extraSyncs, 0, 'syncToken should prevent duplicate syncSettingsUi');
    // L4: arc.premise redacted in setOnboardingSettings error toast
    failOb = true;
    clearToasts();
    const ncp2 = lBox.querySelector('[data-ob-s="onboarding.newChatPrompt"]');
    ncp2.checked = true;
    await ncp2.dispatch('change');
    assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('Obsidian Vault Betrayal') && /spoiler-safe/i.test(t.msg)));
    // Arrow key navigation + scroll reset
    scroller.scrollTop = 150;
    await lBox.querySelector('[data-ob-step="display"]').dispatch('keydown', { key: 'Home' });
    assert.ok(lBox.querySelector('[data-ob-step-pane="welcome"]'));
    assert.equal(scroller.scrollTop, 0);
    assert.equal(docObj.activeElement.dataset.obStep, 'welcome');
    scroller.scrollTop = 120;
    await lBox.querySelector('[data-ob-act="next"]').click();
    assert.ok(lBox.querySelector('[data-ob-step-pane="api"]'));
    assert.equal(scroller.scrollTop, 0);
    assert.equal(docObj.activeElement.classList.contains('phx-ob-title'), true);
    // Preview sanitization
    await lBox.querySelector('[data-ob-act="preset-preview"]').click();
    const prevTxt = lBox.querySelector('[data-ob-preset-preview]').textContent;
    assert.ok(!prevTxt.includes('new-secret') && !prevTxt.includes('API Key'));
    assert.ok(!prevTxt.includes('Obsidian Vault Betrayal'));
    assert.match(prevTxt, /spoiler-safe/i);
    assert.match(prevTxt, /Setting:/);
    // L4: launchAfterClose error toast also redacts arc.premise
    clearToasts();
    await lBox.querySelector('[data-ob-jump="settings:api"]').click();
    await pL2;
    assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('Obsidian Vault Betrayal') && /spoiler-safe/i.test(t.msg)));
});

/* ------------------------------------------------------------------ 12. 6E-2A T6: Studio jump, lazy reg, ui-settings & refreshBadges */
test('P6E.2 [12]: Studio-launched jump without stacking, lazy opener reg, onRedraw gating, fallback handoff, L1/L6/L10 & refreshBadges', async () => {
    const { s, m } = resetEnv({ withChat: true, chatId: 'chat-t6' });
    const dwHost = makeNode('div', { id: 'extensions_settings2' });
    docObj.getElementById = id => (id === 'extensions_settings2' ? dwHost : (id === 'phx-settings-root' ? dwHost.children[0] || null : null));
    await UI.initSettingsUi(IDX.api);

    // Clear openers to verify openManager lazily registers them without firing a popup
    IDX.resetOnboardingRuntime({ clearOpeners: true });
    assert.equal(IDX.api.getOnboardingOpeners().welcome, null);
    assert.equal(IDX.api.getOnboardingOpeners().newChat, null);

    const hSt = installPopupHarness({ mode: 'onOpen' });
    const pStudio = UI.openManager(null, { hub: 'settings', sub: 'display' });
    await flush();
    assert.equal(hSt.opened.length, 1, 'only Studio opened (no auto onboarding popup)');
    assert.equal(typeof IDX.api.getOnboardingOpeners().welcome, 'function');
    assert.equal(typeof IDX.api.getOnboardingOpeners().newChat, 'function');
    const stRoot = hSt.opened[0].box;
    assert.ok(stRoot.classList.contains('phx-manager'));

    // Launch walkthrough from inside Studio -> jump to settings:api navigates activeStudio without stacking
    const pWalkClick = stRoot.querySelector('[data-ui="walkthrough"]').click();
    await flush();
    assert.equal(hSt.opened.length, 2);
    const wBox = hSt.opened[1].box;
    await wBox.querySelector('[data-ob-step="api"]').click();
    await wBox.querySelector('[data-ob-jump="settings:api"]').click();
    await pWalkClick;
    await flush();
    assert.equal(hSt.opened.length, 2, 'must NOT spawn a second .phx-manager modal');
    assert.equal(hSt.opened[1].closed, true);
    assert.ok(stRoot.querySelector('[data-sub-pane="api"]'), 'activeStudio navigated to settings:api');

    // refreshBadges() via [data-st-undo] syncs drawer [data-newchat-btn] title/hidden/disabled and Studio root
    const dwBtn = dwHost.children[0].querySelector('[data-newchat-btn]');
    dwBtn.hidden = true;
    dwBtn.disabled = true;
    dwBtn.title = 'Open a chat first';
    IDX.api.undoLast = () => true;
    const undoBtn = stRoot.querySelector('[data-st-undo]');
    undoBtn.disabled = false;
    await undoBtn.click();
    assert.equal(dwBtn.hidden, false);
    assert.equal(dwBtn.disabled, false);
    assert.match(dwBtn.title, /Carry over setup/);
    IDX.api.undoLast = () => { IDX.state.memory.mem = null; return true; };
    const undoBtn2 = stRoot.querySelector('[data-st-undo]');
    undoBtn2.disabled = false;
    await undoBtn2.click();
    assert.equal(dwBtn.hidden, true);
    assert.equal(dwBtn.disabled, true);
    assert.equal(dwBtn.title, 'Open a chat first');
    IDX.api.undoLast = origUndoLast;
    IDX.state.memory.mem = m;
    hSt.opened[0].close(1);
    await pStudio;

    // L6: pendingJump dropped when openManager missing or chat closes before settle; series onImported calls onRedraw; idle sync
    const hDrop = installPopupHarness({ mode: 'onOpen' });
    clearToasts();
    const pDrop = UIOB.openWelcomeWalkthrough(wrapApi({ openManager: null }), { step: 'api' });
    await flush();
    await hDrop.opened[0].box.querySelector('[data-ob-jump="settings:api"]').click();
    const dropOut = await pDrop;
    assert.equal(dropOut.jumped, false);
    assert.equal(dropOut.jumpTarget, '');
    assert.ok(toasts.some(t => /Studio is unavailable/i.test(t.msg)));

    let serRedraws = 0;
    const pSer = UIOB.openWelcomeWalkthrough(IDX.api, {
        step: 'explore',
        onRedraw: () => { serRedraws++; },
        onOpenSeriesCarry: (_a, opts) => { opts.onImported(); },
    });
    await flush();
    // Idle hasChat refresh on Step 5 via syncSettingsUi()
    const idleBox = hDrop.opened.at(-1).box;
    assert.equal(idleBox.querySelector('[data-ob-jump="cast:cast"]').disabled, false);
    IDX.state.memory.mem = null;
    UI.syncSettingsUi();
    assert.equal(idleBox.querySelector('[data-ob-jump="cast:cast"]').disabled, true);
    IDX.state.memory.mem = m;
    UI.syncSettingsUi();
    assert.equal(idleBox.querySelector('[data-ob-jump="cast:cast"]').disabled, false);
    await idleBox.querySelector('[data-ob-jump="series"]').click();
    await pSer;
    assert.equal(serRedraws, 1);

    // M8: onRedraw gating + fallback openNewChat handoff
    const pane = makeNode('div');
    pane.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: false });
    // L10: title updates on syncSettingsContainer false -> true -> false
    const ncBtn = pane.querySelector('[data-newchat-btn]');
    assert.equal(ncBtn.title, 'Open a chat first');
    SETUI.syncSettingsContainer(pane, IDX.api);
    assert.match(ncBtn.title, /Carry over setup/);
    // N9: data-sreset title mentions (all chats)
    assert.match(pane.querySelector('[data-sreset="onboarding.newChatPrompt"]').title, /\(all chats\)/);

    let redraws = 0;
    let wResp = null;
    let nResp = null;
    SETUI.bindSettingsEvents(pane, wrapApi({
        openWelcomeWalkthrough: async () => wResp,
        openNewChatSetup: async () => nResp,
    }), { onRedraw: () => { redraws++; } });
    const wBtn = pane.querySelector('[data-ui="walkthrough"]');
    for (const r of [
        { ok: true, result: { ok: true, changedCount: 0 } },
        { ok: true, result: { ok: true, changedCount: 2, jumped: true } },
    ]) { wResp = r; await wBtn.click(); }
    nResp = { ok: true, result: { ok: true, saved: true, changed: false } };
    await ncBtn.click();
    assert.equal(redraws, 0, '0-change and jumped closes must skip onRedraw');

    wResp = { ok: true, result: { ok: true, changedCount: 1, chatEpoch: IDX.state.chatEpoch } };
    await wBtn.click();
    assert.equal(redraws, 1);
    nResp = { ok: true, result: { ok: true, applied: true } };
    await ncBtn.click();
    assert.equal(redraws, 2);
    nResp = { ok: true, result: { ok: true, saved: true, changed: true } };
    await ncBtn.click();
    assert.equal(redraws, 3);

    // Fallback (no api.openWelcomeWalkthrough) forwards openNewChat when epoch matches
    const hFb = installPopupHarness({ mode: 'onOpen' });
    const fbPane = makeNode('div');
    fbPane.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: true });
    const fbNewCalls = [];
    SETUI.bindSettingsEvents(fbPane, wrapApi({
        openWelcomeWalkthrough: undefined,
        openNewChatSetup: async opts => { fbNewCalls.push(opts); return { ok: true, result: { ok: true } }; },
    }));
    const pFb = fbPane.querySelector('[data-ui="walkthrough"]').click();
    await flush();
    await hFb.opened[0].box.querySelector('[data-ob-step="ready"]').click();
    await hFb.opened[0].box.querySelector('[data-ob-act="open-newchat"]').click();
    await pFb;
    assert.deepEqual(fbNewCalls, [{ auto: false, fromWelcome: true, chatEpoch: IDX.state.chatEpoch }]);

    // L1 + [data-ovclear] guard: null/array/throwing rawSettings, revert t.checked, no false reset toast, block other onboarding.* keys
    for (const rawImpl of [() => null, () => [], () => { throw new Error('boom'); }]) {
        const lPane = makeNode('div');
        lPane.innerHTML = SETUI.displaySettingsHtml(s, IDX.api, { hasChat: true });
        const ovClears = [];
        SETUI.bindSettingsEvents(lPane, wrapApi({
            setOnboardingSettings: undefined,
            rawSettings: rawImpl,
            ovClear: p => ovClears.push(p),
        }), { onSync: () => {} });
        const cb = lPane.querySelector('[data-s="onboarding.newChatPrompt"]');
        cb.checked = false;
        clearToasts();
        await cb.dispatch('change');
        assert.equal(cb.checked, true, 'checkbox reverted when rawSettings unavailable');
        clearToasts();
        await lPane.querySelector('[data-sreset="onboarding.newChatPrompt"]').click();
        assert.ok(!toasts.some(t => /Restored the default/i.test(t.msg)));
        // Other onboarding.* keys and [data-ovclear] blocked
        const fakeOv = makeNode('button', { type: 'button', 'data-ovclear': 'onboarding.newChatPrompt' });
        const fakeRst = makeNode('button', { type: 'button', 'data-sreset': 'onboarding.welcomeSeen' });
        const fakeCb = makeNode('input', { type: 'checkbox', 'data-s': 'onboarding.welcomeSeen' });
        lPane.appendChild(fakeOv);
        lPane.appendChild(fakeRst);
        lPane.appendChild(fakeCb);
        IDX.api.rawSettings().onboarding.welcomeSeen = false;
        fakeCb.checked = true;
        await fakeCb.dispatch('change');
        await fakeRst.click();
        await fakeOv.click();
        assert.equal(IDX.api.rawSettings().onboarding.welcomeSeen, false);
        assert.equal(ovClears.length, 0);
    }
});

/* ------------------------------------------------------------------ 13. 6E-2B T8 Part 1: New-chat lifecycle, refresh, carry & H3 */
test('P6E.2 [13]: openNewChatSetup exits, blank chatId, destroy, refresh, pendingConfirm, trust, draft merge & stale H3', async () => {
    // Exits: no-chat, no-dom, chat-changed, blank m.chatId with state.memory.chatId
    resetEnv({ withChat: false });
    assert.deepEqual(await UIOB.openNewChatSetup(IDX.api), { ok: false, aborted: true, reason: 'no-chat' });

    const { m } = resetEnv({ withChat: true, chatId: 'real-1' });
    stCtx.callGenericPopup = null;
    assert.deepEqual(await UIOB.openNewChatSetup(IDX.api), { ok: false, aborted: true, reason: 'no-dom' });
    stCtx.callGenericPopup = origPopup;
    assert.deepEqual(await UIOB.openNewChatSetup(IDX.api, { chatId: '' }), { ok: false, aborted: true, reason: 'chat-changed' });
    assert.deepEqual(await UIOB.openNewChatSetup(IDX.api, { chatEpoch: 999 }), { ok: false, aborted: true, reason: 'chat-changed' });

    // Blank m.chatId with non-empty state.memory.chatId succeeds for o.chatId: '' and rejects 'wrong'
    m.chatId = '';
    IDX.state.memory.chatId = 'mem-only-id';
    assert.deepEqual(await UIOB.openNewChatSetup(IDX.api, { chatId: 'wrong' }), { ok: false, aborted: true, reason: 'chat-changed' });
    let docDelta = 0;
    docObj.addEventListener = (t, fn, o) => { docDelta++; origDocAdd(t, fn, o); };
    docObj.removeEventListener = (t, fn, o) => { docDelta--; origDocRem(t, fn, o); };
    const hBlank = installPopupHarness({ mode: 'onOpen' });
    const pBlank = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({
            ok: true,
            target: { kind: 'group', id: 'SECRET_GROUP_ID', name: '' },
            chats: [
                {
                    file: 'f1', label: '(Hidden-title chat)', at: 0,
                    counts: { apps: 1, appsTotal: 3, rules: 1, events: 2, rulesTotal: 3 },
                    available: { settings: true, themes: true, apps: true, rules: true },
                },
                { file: 'f2', label: '   ', at: 0, counts: { apps: 2, appsTotal: 2, rules: 1, events: 0, rulesTotal: 1 }, available: { themes: true } },
            ],
        }),
    }), { chatId: '' });
    await flush();
    const bBox = hBlank.opened[0].box;
    assert.equal(bBox.querySelector('[data-ob-target-name]').textContent, 'Current group');
    assert.ok(!bBox.innerHTML.includes('SECRET_GROUP_ID'));
    assert.ok(bBox.textContent.includes('(Hidden-title chat)'));
    assert.ok(bBox.textContent.includes('(Unnamed chat)'));
    const badgeTexts = bBox.querySelectorAll('.phx-ob-chatlist .phx-badge').map(n => n.textContent);
    assert.deepEqual(badgeTexts, ['3 app items', '3 rules/events', '2 apps', '1 rule']);
    assert.ok(bBox.querySelector('.phx-ob-chatlist[role="radiogroup"]'));
    assert.equal(bBox.querySelector('[data-ob-tab="carry"]').getAttribute('aria-current'), null);
    assert.ok(bBox.querySelector('[role="tabpanel"]'));
    assert.match(bBox.innerHTML, /Lock-screen passcodes are not copied/);
    const rulesRow = bBox.querySelector('[data-ob-sec="rules"]').closest('.phx-chk');
    assert.ok(!/subscriptions/i.test(rulesRow.innerHTML), 'rules tooltip must not claim subscriptions');
    hBlank.opened[0].close(null);
    const outBlank = await pBlank;
    assert.equal(outBlank.ok, true);
    assert.equal(outBlank.chatId, 'mem-only-id');
    assert.equal(bBox._totalListeners(), 0);
    assert.equal(docDelta, 0);

    // Throwing callGenericPopup cleans up listeners
    let thrownNcBox = null;
    stCtx.callGenericPopup = async b => { thrownNcBox = b; throw new Error('nc crash'); };
    await assert.rejects(() => UIOB.openNewChatSetup(wrapApi({ listSiblingChats: async () => ({ ok: true, chats: [] }) })), /nc crash/);
    assert.equal(thrownNcBox._totalListeners(), 0);
    assert.equal(docDelta, 0);
    installDocTracker();

    // Refresh (reorder, file switch resets trust, in-flight/failed/aborted hides opts, external AbortError), pendingConfirm, trust & draft merge
    const { m: mC } = resetEnv({ withChat: true, chatId: 'chat-carry-2' });
    mC.cast = { alice: { id: 'alice', name: 'Alice', kind: 'character' } };
    const chatA = { file: 'file-a', label: 'Chat A', available: { settings: true, themes: true, optInApps: true, cast: true, apps: false, rules: false, world: false } };
    const chatB = { file: 'file-b', label: 'Chat B', available: { settings: true, themes: true, optInApps: false, cast: false, apps: true, rules: false, world: false } };
    let listImpl = async () => ({ ok: true, target: { kind: 'character', id: 'RAW_ID', name: '' }, chats: [chatA, chatB], corruptCount: 1, warnings: ['Old warn'] });
    const applyCalls = [];
    let applyImpl = async () => ({ ok: false, needsConfirm: true, error: 'Confirm?' });
    const hC = installPopupHarness({ mode: 'onOpen' });
    const pC = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: () => listImpl(),
        applySiblingCarryOver: (ref, o) => { applyCalls.push([ref, o]); return applyImpl(ref, o); },
    }));
    await flush();
    const cBox = hC.opened[0].box;
    assert.equal(cBox.querySelector('[data-ob-target-name]').textContent, 'Current card');

    // trustPermissions: visually unchecked & forced false when !trustRelevant; resets on chat switch
    const tr0 = cBox.querySelector('[data-ob-opt="trustPermissions"]');
    tr0.checked = true;
    await tr0.dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, true);
    const secSet = cBox.querySelector('[data-ob-sec="settings"]');
    secSet.checked = false;
    await secSet.dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').disabled, true);
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, false);
    applyImpl = async () => ({ ok: true, applied: ['themes'], mode: 'bogus-mode', chatEpoch: 10 });
    await cBox.querySelector('[data-ob-act="apply-carry"]').click();
    assert.equal(applyCalls.at(-1)[1].trustPermissions, false);
    assert.match(cBox.querySelector('[data-ob-carry-result]').textContent, /\(merge\)/, 'r.mode allowlisted');
    // Re-enable settings -> trust still true on same chat; switch to chatB -> resets to false
    cBox.querySelector('[data-ob-sec="settings"]').checked = true;
    await cBox.querySelector('[data-ob-sec="settings"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, true);
    // obChat="" ignored; obSec on unavailable ignored; confirm-replace without pendingConfirm ignored
    const bogusRadio = makeNode('input', { type: 'radio', 'data-ob-chat': '' });
    cBox.appendChild(bogusRadio);
    await bogusRadio.dispatch('change');
    const unavailSec = cBox.querySelector('[data-ob-sec="apps"]');
    unavailSec.checked = true;
    await unavailSec.dispatch('change');
    const callsBefore = applyCalls.length;
    const bogusConfirm = makeNode('button', { type: 'button', 'data-ob-act': 'confirm-replace' });
    cBox.appendChild(bogusConfirm);
    await bogusConfirm.click();
    assert.equal(applyCalls.length, callsBefore);

    await cBox.querySelector('[data-ob-chat="1"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, false, 'switching chat resets trustPermissions');
    assert.equal(cBox.querySelector('[data-ob-sec="apps"]').checked, false, 'unavailable obSec change must be ignored');
    // Confirm obChat="" does not coerce to 0 while selectedIdx === 1
    const bogusRadio2 = makeNode('input', { type: 'radio', 'data-ob-chat': '' });
    cBox.appendChild(bogusRadio2);
    await bogusRadio2.dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-chat="1"]').checked, true);

    // pendingConfirm cleared on all 6 mutations
    const armConfirm = async () => {
        applyImpl = async () => ({ ok: false, needsConfirm: true, error: 'Confirm?' });
        await cBox.querySelector('[data-ob-act="apply-carry"]').click();
        assert.ok(cBox.querySelector('[data-ob-confirm-replace]'));
        assert.equal(cBox.querySelector('[data-ob-carry-result]'), null, 'old carry.result cleared on new apply');
    };
    await armConfirm();
    await cBox.querySelector('[data-ob-chat="0"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    await armConfirm();
    cBox.querySelector('[data-ob-sec="optInApps"]').checked = false;
    await cBox.querySelector('[data-ob-sec="optInApps"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    await armConfirm();
    cBox.querySelector('[data-ob-opt="overwriteMatches"]').checked = true;
    await cBox.querySelector('[data-ob-opt="overwriteMatches"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    await armConfirm();
    cBox.querySelector('[data-ob-opt="trustPermissions"]').checked = true;
    await cBox.querySelector('[data-ob-opt="trustPermissions"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    await armConfirm();
    cBox.querySelector('[data-ob-opt="mode"]').value = 'replace';
    await cBox.querySelector('[data-ob-opt="mode"]').dispatch('change');
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    assert.equal(cBox.querySelector('[data-ob-opt="overwriteMatches"]').checked, false, 'visually unchecked in replace mode');
    await armConfirm();
    // Refresh reorders [chatB, chatA] -> keeps file-a (idx 1) & trustPermissions; clears pendingConfirm; hides opts while in flight
    const refDef = deferred();
    listImpl = () => refDef.promise;
    const refP = cBox.querySelector('[data-ob-act="refresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-confirm-replace]'), null);
    assert.equal(cBox.querySelector('[data-ob-carry-opts]'), null);
    assert.equal(cBox.querySelector('[data-ob-list-warnings]'), null);
    refDef.resolve({ ok: true, chats: [chatB, chatA], warnings: [] });
    await refP;
    assert.equal(cBox.querySelector('[data-ob-chat="1"]').checked, true);
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, true);

    // Refresh switching to a different file resets trustPermissions
    listImpl = async () => ({ ok: true, chats: [chatB], warnings: [] });
    await cBox.querySelector('[data-ob-act="refresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-opt="trustPermissions"]').checked, false);

    // Failed refresh, { aborted: true } refresh & external AbortError hide opts and do NOT wedge loading
    listImpl = async () => ({ ok: false, error: 'Network down' });
    await cBox.querySelector('[data-ob-act="refresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-carry-opts]'), null);
    assert.match(cBox.querySelector('[data-ob-list-error]').textContent, /Network down/);
    listImpl = async () => ({ ok: false, aborted: true });
    await cBox.querySelector('[data-ob-act="refresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-carry-opts]'), null);
    assert.match(cBox.querySelector('[data-ob-list-error]').textContent, /cancelled/i);
    listImpl = async () => { const e = new Error('ext abort'); e.name = 'AbortError'; throw e; };
    await cBox.querySelector('[data-ob-act="refresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-loading]'), null);
    assert.equal(cBox.querySelector('[data-ob-act="refresh"]').disabled, false);
    assert.match(cBox.querySelector('[data-ob-list-error]').textContent, /cancelled/i);

    // Restore chatA and test apply throw + invalid epoch + M3 Tab B draft preservation
    listImpl = async () => ({ ok: true, chats: [chatA], warnings: [] });
    await cBox.querySelector('[data-ob-act="refresh"]').click();
    applyImpl = async () => { throw new Error('apply crash'); };
    await cBox.querySelector('[data-ob-act="apply-carry"]').click();
    assert.match(cBox.querySelector('[data-ob-carry-msg]').textContent, /apply crash/);

    // Edit Tab B (clock, override, optIn, pov), then apply [] (keeps all), then apply ['settings'] (keeps clock/optIn/pov, resets override + warns)
    await cBox.querySelector('[data-ob-tab="fresh"]').click();
    cBox.querySelector('[data-ob-clk="day"]').value = '9';
    await cBox.querySelector('[data-ob-clk="day"]').dispatch('input');
    cBox.querySelector('[data-ob-fs="weather.climate"]').value = 'desert';
    await cBox.querySelector('[data-ob-fs="weather.climate"]').dispatch('change');
    cBox.querySelector('[data-ob-oa="wallet"]').value = 'on';
    await cBox.querySelector('[data-ob-oa="wallet"]').dispatch('change');
    cBox.querySelector('[data-ob-pov]').value = 'alice';
    await cBox.querySelector('[data-ob-pov]').dispatch('change');
    await cBox.querySelector('[data-ob-tab="carry"]').click();
    applyImpl = async () => ({ ok: true, applied: [], mode: 'merge', chatEpoch: 10 });
    await cBox.querySelector('[data-ob-act="apply-carry"]').click();
    applyImpl = async () => ({ ok: true, applied: ['settings'], mode: 'merge', chatEpoch: 10 });
    await cBox.querySelector('[data-ob-act="apply-carry"]').click();
    assert.match(cBox.querySelector('[data-ob-carry-msg]').textContent, /chat settings/);
    await cBox.querySelector('[data-ob-tab="fresh"]').click();
    assert.equal(cBox.querySelector('[data-ob-clk="day"]').value, '9');
    assert.equal(cBox.querySelector('[data-ob-fs="weather.climate"]').value, 'auto');
    assert.equal(cBox.querySelector('[data-ob-oa="wallet"]').value, 'on');
    assert.equal(cBox.querySelector('[data-ob-pov]').value, 'alice');
    assert.match(cBox.querySelector('[data-ob-fresh-msg]').textContent, /chat settings/);
    // Arrow-key tab switch + invalid res.chatEpoch (epoch0 + 5) rejected as stale
    await cBox.querySelector('[data-ob-tab="fresh"]').dispatch('keydown', { key: 'ArrowLeft' });
    assert.ok(cBox.querySelector('[data-ob-pane="carry"]'));
    assert.equal(docObj.activeElement.dataset.obTab, 'carry');
    applyImpl = async () => { IDX.state.chatEpoch = 15; return { ok: true, applied: ['themes'], mode: 'merge', chatEpoch: 15 }; };
    await cBox.querySelector('[data-ob-act="apply-carry"]').click();
    assert.ok(cBox.querySelector('[data-ob-stale]'), 'epoch jump beyond epoch0+1 must not be accepted');
    hC.opened[0].close(null);
    const outC = await pC;
    assert.equal(outC.chatEpoch, 10);

    // Empty-state go-fresh + openSeriesCarry tab/onImported + handoff suppression on chat switch
    resetEnv({ withChat: true, chatId: 'chat-ser' });
    const hE = installPopupHarness({ mode: 'onOpen' });
    let serArgs = null;
    const cbHits = { sync: 0, redraw: 0, wx: 0 };
    const pE = UIOB.openNewChatSetup(wrapApi({ listSiblingChats: async () => ({ ok: true, chats: [] }) }), {
        onSync: () => { cbHits.sync++; },
        onRedraw: () => { cbHits.redraw++; },
        onWeatherChange: () => { cbHits.wx++; },
        onOpenSeriesCarry: (_a, o) => { serArgs = o; o.onImported(); },
    });
    await flush();
    await hE.opened[0].box.querySelector('[data-ob-empty] [data-ob-act="go-fresh"]').click();
    assert.ok(hE.opened[0].box.querySelector('[data-ob-pane="fresh"]'));
    await hE.opened[0].box.querySelector('[data-ob-tab="carry"]').click();
    await hE.opened[0].box.querySelector('[data-ob-act="series-carry"]').click();
    const outE = await pE;
    assert.equal(outE.openSeries, true);
    assert.equal(serArgs.tab, 'import');
    assert.deepEqual(cbHits, { sync: 1, redraw: 1, wx: 1 });

    // Handoff suppressed if chat switches before popup close resolves
    let closeDef = null;
    let supBox = null;
    let supSeries = 0;
    stCtx.callGenericPopup = (box, _t, _v, opts = {}) => {
        supBox = box;
        closeDef = deferred();
        opts.onOpen({ completeAffirmative: () => { IDX.state.chatEpoch = 77; opts.onClosing?.(); closeDef.resolve(1); } });
        return closeDef.promise;
    };
    const pSup = UIOB.openNewChatSetup(wrapApi({ listSiblingChats: async () => ({ ok: true, chats: [] }) }), {
        onOpenSeriesCarry: () => { supSeries++; },
    });
    await flush();
    await supBox.querySelector('[data-ob-act="series-carry"]').click();
    const outSup = await pSup;
    assert.equal(outSup.openSeries, false);
    assert.equal(supSeries, 0);

    // H3: spoiler redaction + stale-chat render omits body/tabs/save, aborts in-flight listCtrl, keeps noprompt + Skip
    const { m: mSp } = resetEnv({ withChat: true, chatId: 'chat-sp-a' });
    mSp.quests = [{ id: 'q1', name: 'Arc', premise: 'Crimson Mirror Conspiracy' }];
    const hSp = installPopupHarness({ mode: 'onOpen' });
    const pSp = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({
            ok: true,
            target: { kind: 'character', id: 'x', name: 'Crimson Mirror Conspiracy' },
            chats: [{ file: 's1', label: 'Crimson Mirror Conspiracy', available: { themes: true } }],
            warnings: ['Warn Crimson Mirror Conspiracy'],
        }),
    }));
    await flush();
    const spBox = hSp.opened[0].box;
    assert.ok(!spBox.innerHTML.includes('Crimson Mirror Conspiracy'));
    // Switch to Chat B with a distinct override and click refresh -> stale-only render
    const mB = MEM.emptyMemory('chat-sp-b');
    mB.settingsOverride = { weather: { climate: 'arctic' } };
    IDX.state.memory.mem = mB;
    IDX.state.memory.chatId = 'chat-sp-b';
    IDX.state.chatEpoch = 55;
    await spBox.querySelector('[data-ob-act="refresh"]').click();
    assert.ok(spBox.querySelector('[data-ob-stale]'));
    assert.equal(spBox.querySelector('.phx-ob-body'), null);
    assert.equal(spBox.querySelector('.phx-ob-tabs'), null);
    assert.equal(spBox.querySelector('[data-ob-act="save-fresh"]'), null);
    assert.equal(spBox.querySelector('[data-ob-act="save-wizard"]'), null);
    assert.ok(!spBox.innerHTML.includes('Crimson Mirror Conspiracy'));
    assert.ok(!spBox.innerHTML.includes('arctic'));
    // noprompt still works while stale
    const stNp = spBox.querySelector('[data-ob-noprompt]');
    stNp.checked = true;
    await stNp.dispatch('change');
    assert.equal(IDX.api.rawSettings().onboarding.newChatPrompt, false);
    assert.ok(spBox.querySelector('[data-ob-act="skip"]'));
    hSp.opened[0].close(null);
    await pSp;

    // L7(a): in-flight listCtrl is aborted immediately when !sameChat is detected via syncOnboardingPopups()
    resetEnv({ withChat: true, chatId: 'chat-sp-abort' });
    const hSa = installPopupHarness({ mode: 'onOpen' });
    const saDef = deferred();
    let saSig = null;
    const pSa = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: ({ signal }) => { saSig = signal; return saDef.promise; },
    }));
    await flush();
    assert.equal(saSig.aborted, false);
    IDX.state.chatEpoch = 66;
    UIOB.syncOnboardingPopups();
    assert.equal(saSig.aborted, true);
    assert.ok(hSa.opened[0].box.querySelector('[data-ob-stale]'));
    saDef.resolve({ ok: true, chats: [] });
    await flush();
    hSa.opened[0].close(null);
    await pSa;
});

/* ------------------------------------------------------------------ 14. 6E-2B T8 Part 2: Fresh tab edge cases */
test('P6E.2 [14]: openNewChatSetup Fresh tab cardOptIn fallback, POV, revert, badInput, saveBusy, warnings, wizard & bg load', async () => {
    const { m } = resetEnv({ withChat: true, chatId: 'chat-f2' });
    m.cast = {
        alice: { id: 'alice', name: 'Alice', kind: 'character' },
        ' padded ': { id: ' padded ', name: 'Padded', kind: 'character' },
        corp: { id: 'corp', name: 'Corp', kind: 'entity' },
    };
    m.currentPov = 'corp'; // ineligible
    m.settingsOverride = { weather: { units: 'F' } };
    m.optInApps = { wallet: false };
    m.quests = [{ id: 'q1', name: 'Arc', premise: 'Silver Lantern Secret' }];
    IDX.api.rawSettings().cardOptInApps = { 'nora.png': { wallet: true } };

    // L5/L6: readCardOptInMap fallback passes { withSources: true, m: null } so chat override doesn't mask card default
    const resolveCalls = [];
    const bgDef = deferred();
    const saved = [];
    let saveImpl = async () => ({ ok: true, changed: true, warnings: [], rejected: [], chatEpoch: IDX.state.chatEpoch });
    let obImpl = patch => IDX.api.setOnboardingSettings(patch);
    const h = installPopupHarness({ mode: 'onOpen' });
    const p = UIOB.openNewChatSetup(wrapApi({
        onboardingStatus: () => ({ target: null, inherited: { cardOptInApps: {} } }),
        resolveOptInApps: (owner, opts) => { resolveCalls.push(opts); return IDX.api.resolveOptInApps(owner, opts); },
        listSiblingChats: () => bgDef.promise,
        applyFreshChatSetup: (patch, opts) => { saved.push(patch); return saveImpl(patch, opts); },
        setOnboardingSettings: patch => obImpl(patch),
    }), { tab: 'fresh' });
    await flush();
    const rec = h.opened[0];
    const box = rec.box;
    assert.ok(resolveCalls.some(o => o && o.withSources === true && o.m === null));
    assert.match(box.querySelector('[data-ob-oa="wallet"] option[value="inherit"]').textContent, /card: On/);
    assert.ok(box.querySelector('[data-ob-clk-hint]'));
    assert.ok(Number(box.querySelector('[data-ob-clk="date"]').getAttribute('maxlength')) > 10);
    assert.ok(Number(box.querySelector('[data-ob-clk="time"]').getAttribute('maxlength')) > 5);
    assert.deepEqual(box.querySelector('[data-ob-pov]').querySelectorAll('option').map(o => o.value), ['', 'alice']);

    // M6: background loadSiblings with unchanged cardOptInApps does NOT replace DOM node
    const dateNode = box.querySelector('[data-ob-clk="date"]');
    dateNode.value = '  2026-06-01  ';
    await dateNode.dispatch('input');
    assert.equal(box.querySelector('[data-ob-clk="date"]'), dateNode, 'input must not re-render');
    bgDef.resolve({ ok: true, chats: [], inherited: { cardOptInApps: {} } });
    await flush();
    assert.equal(box.querySelector('[data-ob-clk="date"]'), dateNode, 'unchanged bg loadSiblings must not re-render Tab B');

    // M7: validity.badInput and '1.0' rejected without calling applyFreshChatSetup
    const dayNode = box.querySelector('[data-ob-clk="day"]');
    dayNode.value = '';
    dayNode.validity = { badInput: true };
    await box.querySelector('[data-ob-act="save-fresh"]').click();
    assert.equal(saved.length, 0);
    assert.match(box.querySelector('[data-ob-fresh-msg]').textContent, /Invalid clock day \(expected a positive integer\)/);
    box.querySelector('[data-ob-clk="day"]').value = '1.0';
    await box.querySelector('[data-ob-act="save-fresh"]').click();
    assert.equal(saved.length, 0);
    assert.match(box.querySelector('[data-ob-fresh-msg]').textContent, /Invalid clock day \(expected a positive integer\)/);
    box.querySelector('[data-ob-clk="day"]').value = '';

    // L5: reverting existing override F -> C -> F and ↺ -> ↺ (no double toast) -> F removes from dirtyOverrides
    box.querySelector('[data-ob-fs="weather.units"]').value = 'C';
    await box.querySelector('[data-ob-fs="weather.units"]').dispatch('change');
    box.querySelector('[data-ob-fs="weather.units"]').value = 'F';
    await box.querySelector('[data-ob-fs="weather.units"]').dispatch('change');
    clearToasts();
    await box.querySelector('[data-sreset="weather.units"]').click();
    assert.equal(toasts.filter(t => /Will clear chat override/i.test(t.msg)).length, 1);
    await box.querySelector('[data-sreset="weather.units"]').click();
    assert.equal(toasts.filter(t => /Will clear chat override/i.test(t.msg)).length, 1, 'second ↺ must not re-toast');
    box.querySelector('[data-ob-fs="weather.units"]').value = 'F';
    await box.querySelector('[data-ob-fs="weather.units"]').dispatch('change');

    // noprompt error & throw rollback with arc.premise redaction
    obImpl = () => { throw new Error('Ob fail Silver Lantern Secret'); };
    clearToasts();
    const np = box.querySelector('[data-ob-noprompt]');
    np.checked = true;
    await np.dispatch('change');
    assert.equal(box.querySelector('[data-ob-noprompt]').checked, false);
    assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('Silver Lantern Secret')));
    obImpl = () => ({ ok: false, error: 'Denied' });
    box.querySelector('[data-ob-noprompt]').checked = true;
    await box.querySelector('[data-ob-noprompt]').dispatch('change');
    assert.equal(box.querySelector('[data-ob-noprompt]').checked, false);

    // saveBusy blocks onClosing & disables data-sreset; throw shows error
    const saveDef = deferred();
    saveImpl = () => saveDef.promise;
    // Set time directly without dispatching input/blur (save-without-blur)
    box.querySelector('[data-ob-clk="time"]').value = ' 09:15 ';
    const sp1 = box.querySelector('[data-ob-act="save-fresh"]').click();
    assert.equal(rec.close(null), false, 'saveBusy must block onClosing');
    assert.equal(box.querySelector('[data-sreset="weather.units"]').disabled, true);
    saveDef.reject(new Error('save exploded'));
    await sp1;
    assert.match(box.querySelector('[data-ob-fresh-msg]').textContent, /save exploded/);
    // Untouched ineligible currentPov omitted; reverted weather.units omitted; whitespace-padded date/time trimmed
    assert.deepEqual(saved.at(-1), { clock: { date: '2026-06-01', time: '09:15' } });

    // Ineligible currentPov: choosing alice then (auto) sends activePov: ''
    box.querySelector('[data-ob-pov]').value = 'alice';
    await box.querySelector('[data-ob-pov]').dispatch('change');
    box.querySelector('[data-ob-pov]').value = '';
    await box.querySelector('[data-ob-pov]').dispatch('change');
    // Whitespace-only warnings + rejected count falls back to count (never trailing blank)
    saveImpl = async () => ({ ok: true, changed: true, warnings: ['   '], rejected: ['k1', 'k2'], chatEpoch: 10 });
    clearToasts();
    await box.querySelector('[data-ob-act="save-fresh"]').click();
    await p;
    assert.equal(saved.at(-1).activePov, '');
    assert.ok(toasts.some(t => t.msg === 'Saved with warnings: 2 settings could not be applied.'));

    // povLocked-only toggle + arc.premise redacted in warning toast + openStorySetup { onChange } & resolved { ok: false, error }
    m.currentPov = 'alice';
    m.povLocked = false;
    const h2 = installPopupHarness({ mode: 'onOpen' });
    let seenSetupOpts = null;
    let seenPatch2 = null;
    const p2 = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [] }),
        applyFreshChatSetup: patch => {
            seenPatch2 = patch;
            return { ok: true, changed: true, warnings: ['Leak Silver Lantern Secret'], rejected: [], chatEpoch: 10 };
        },
        openStorySetup: async opts => { seenSetupOpts = opts; return { ok: false, error: 'Wizard failed cleanly' }; },
    }), { tab: 'fresh' });
    await flush();
    const lk = h2.opened[0].box.querySelector('[data-ob-povlock]');
    lk.checked = true;
    await lk.dispatch('change');
    clearToasts();
    await h2.opened[0].box.querySelector('[data-ob-act="save-wizard"]').click();
    const out2 = await p2;
    await flush();
    assert.deepEqual(seenPatch2, { activePov: 'alice', povLocked: true });
    assert.equal(out2.openWizard, true);
    assert.equal(typeof seenSetupOpts.onChange, 'function');
    assert.ok(toasts.some(t => t.level === 'warning' && !t.msg.includes('Silver Lantern Secret') && /spoiler-safe/i.test(t.msg)));
    assert.ok(toasts.some(t => t.level === 'error' && t.msg.includes('Wizard failed cleanly')));

    // openStorySetup fallback to ui-setup.js when api.openStorySetup is absent, and openWizard: false when both null
    const h3 = installPopupHarness({ mode: 'onOpen' });
    const p3 = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [] }),
        applyFreshChatSetup: () => ({ ok: true, changed: false, chatEpoch: 10 }),
        openStorySetup: undefined,
    }), { tab: 'fresh' });
    await flush();
    await h3.opened[0].box.querySelector('[data-ob-act="save-wizard"]').click();
    assert.equal((await p3).openWizard, true);
    await flush();
    assert.equal(h3.opened.length, 2, 'ui-setup.js fallback should open Story Setup popup');
    h3.opened[1].close(null);
    await flush();

    const h4 = installPopupHarness({ mode: 'onOpen' });
    const p4 = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [] }),
        applyFreshChatSetup: () => ({ ok: true, changed: false, chatEpoch: 10 }),
        openStorySetup: undefined,
    }), { tab: 'fresh', onOpenStorySetup: null });
    await flush();
    await h4.opened[0].box.querySelector('[data-ob-act="save-wizard"]').click();
    assert.equal((await p4).openWizard, false);

    // M4(a): post-await chat switch in runFreshSave skips onSync/toast/close/openWizard and shows [data-ob-stale]
    const h5 = installPopupHarness({ mode: 'onOpen' });
    const swDef = deferred();
    let swSyncs = 0;
    let swWiz = 0;
    const p5 = UIOB.openNewChatSetup(wrapApi({
        listSiblingChats: async () => ({ ok: true, chats: [] }),
        applyFreshChatSetup: () => swDef.promise,
        openStorySetup: () => { swWiz++; },
    }), { tab: 'fresh', onSync: () => { swSyncs++; } });
    await flush();
    clearToasts();
    const swClick = h5.opened[0].box.querySelector('[data-ob-act="save-wizard"]').click();
    IDX.state.chatEpoch = 88;
    swDef.resolve({ ok: true, changed: true, chatEpoch: 10 });
    await swClick;
    assert.equal(h5.opened[0].closed, false);
    assert.ok(h5.opened[0].box.querySelector('[data-ob-stale]'));
    assert.equal(swSyncs, 0);
    assert.equal(toasts.length, 0);
    h5.opened[0].close(null);
    const out5 = await p5;
    assert.equal(out5.openWizard, false);
    assert.equal(swWiz, 0);

    // M6 (changed cardOptInApps) syncs unsaved DOM clock before re-render + data-sreset on stale renders [data-ob-stale]
    resetEnv({ withChat: true, chatId: 'chat-f3' });
    const h6 = installPopupHarness({ mode: 'onOpen' });
    const bg2 = deferred();
    const p6 = UIOB.openNewChatSetup(wrapApi({
        onboardingStatus: () => ({ target: null, inherited: { cardOptInApps: {} } }),
        listSiblingChats: () => bg2.promise,
    }), { tab: 'fresh' });
    await flush();
    const b6 = h6.opened[0].box;
    b6.querySelector('[data-ob-clk="date"]').value = '2026-11-11';
    bg2.resolve({ ok: true, chats: [], inherited: { cardOptInApps: { maps: true } } });
    await flush();
    assert.equal(b6.querySelector('[data-ob-clk="date"]').value, '2026-11-11');
    assert.match(b6.querySelector('[data-ob-oa="maps"] option[value="inherit"]').textContent, /card: On/);
    IDX.state.chatEpoch = 123;
    await b6.querySelector('[data-sreset="weather.climate"]').click();
    assert.ok(b6.querySelector('[data-ob-stale]'));
    h6.opened[0].close(null);
    await p6;
});

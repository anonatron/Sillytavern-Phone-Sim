import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createEngine } from '../src/engine.js';
import { iframeMain } from '../src/phone-runtime.js';
import { PHONE_CSS_FN } from '../src/phone-css.js';
import { APPS_CSS } from '../src/phone-apps-css.js';
import { APP_VARIANTS, EMOJI_BANKS, THEME_PACK_LIST, resolveTheme } from '../src/phone-theme.js';
import {
    NOTE_TINTS, CAMERA_MODES, JOB_STATUSES, RASTER_MIMES,
    stableItemId, legacyNoteKey, messageReactionKey,
} from '../src/phone-interactions.js';
import {
    safeImgSrc, safeDisplayUrl, formatCurrency, parseInlineMessage,
    renderInlineMessageBody, shareAttrs, visiblePhotosFor,
    renderShareSheet, renderChatScreen, renderChatsListAndConvos,
    renderContactsScreens, renderCallScreen,
} from '../src/phone-apps-comms.js';
import { handleAppMessage, mergeStoryGroups } from '../src/phone-app-actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');

/* ------------------------------------------------------------------ Mini DOM & VM */

function createMiniDom() {
    const doc = {
        nodeType: 9,
        activeElement: null,
        _ls: new Map(),
        _capLs: new Map(),
        addEventListener(t, fn, opts) {
            const cap = opts === true || !!(opts && opts.capture);
            const map = cap ? this._capLs : this._ls;
            if (!map.has(t)) map.set(t, []);
            map.get(t).push(fn);
        },
        removeEventListener(t, fn) {
            this._ls.set(t, (this._ls.get(t) || []).filter(x => x !== fn));
            this._capLs.set(t, (this._capLs.get(t) || []).filter(x => x !== fn));
        },
        execCommand: null,
    };

    const splitTopComma = selector => {
        const s = String(selector == null ? '' : selector);
        const parts = [];
        let buf = '', q = '', paren = 0, brack = 0;
        for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (q) {
                buf += ch;
                if (ch === '\\' && i + 1 < s.length) { buf += s[++i]; continue; }
                if (ch === q) q = '';
                continue;
            }
            if (ch === '"' || ch === "'") { q = ch; buf += ch; continue; }
            if (ch === '(') { paren++; buf += ch; continue; }
            if (ch === ')') { paren--; if (paren < 0) throw new SyntaxError(`Invalid selector: ${selector}`); buf += ch; continue; }
            if (ch === '[') { brack++; buf += ch; continue; }
            if (ch === ']') { brack--; if (brack < 0) throw new SyntaxError(`Invalid selector: ${selector}`); buf += ch; continue; }
            if (ch === ',' && paren === 0 && brack === 0) { parts.push(buf); buf = ''; continue; }
            buf += ch;
        }
        if (q || paren !== 0 || brack !== 0) throw new SyntaxError(`Invalid selector: ${selector}`);
        parts.push(buf);
        return parts;
    };

    const parseSimple = sel => {
        let rest = sel.trim();
        if (!rest) throw new SyntaxError(`Invalid selector: ${sel}`);
        const checks = [];
        if (rest[0] === '*') {
            rest = rest.slice(1);
        } else {
            const tagM = /^([a-zA-Z][a-zA-Z0-9_-]*)/.exec(rest);
            if (tagM) {
                const tag = tagM[1].toUpperCase();
                checks.push(el => el.tagName === tag);
                rest = rest.slice(tagM[0].length);
            }
        }
        while (rest.length) {
            let m;
            if ((m = /^#([a-zA-Z0-9_-]+)/.exec(rest))) {
                const id = m[1];
                checks.push(el => el.id === id);
                rest = rest.slice(m[0].length);
            } else if ((m = /^\.([a-zA-Z0-9_-]+)/.exec(rest))) {
                const cls = m[1];
                checks.push(el => el.classList.contains(cls));
                rest = rest.slice(m[0].length);
            } else if ((m = /^\[([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=\]]+)))?\]/.exec(rest))) {
                const attr = m[1];
                const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
                checks.push(el => el.hasAttribute(attr) && (val === undefined || el.getAttribute(attr) === val));
                rest = rest.slice(m[0].length);
            } else if (rest.startsWith(':checked')) {
                checks.push(el => !!el.checked);
                rest = rest.slice(8);
            } else if (rest.startsWith(':disabled')) {
                checks.push(el => !!el.disabled);
                rest = rest.slice(9);
            } else if (rest.startsWith(':not(')) {
                let i = 5, depth = 1, q = '';
                while (i < rest.length && depth > 0) {
                    const ch = rest[i];
                    if (q) { if (ch === '\\') i++; else if (ch === q) q = ''; }
                    else if (ch === '"' || ch === "'") q = ch;
                    else if (ch === '(') depth++;
                    else if (ch === ')') depth--;
                    i++;
                }
                if (depth !== 0) throw new SyntaxError(`Invalid selector: ${sel}`);
                const inner = rest.slice(5, i - 1).trim();
                if (!inner) throw new SyntaxError(`Invalid selector: ${sel}`);
                const compiledInner = compileSel(inner);
                checks.push(el => !evalCompiled(el, compiledInner, null));
                rest = rest.slice(i);
            } else {
                throw new SyntaxError(`Invalid selector: ${sel}`);
            }
        }
        return checks;
    };

    const tokenizeSel = part => {
        const out = [];
        let i = 0;
        const s = part.trim();
        while (i < s.length) {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (i >= s.length) break;
            if (s[i] === '>') {
                if (!out.length || out[out.length - 1].comb) throw new SyntaxError(`Invalid selector: ${part}`);
                out.push({ comb: '>' }); i++; continue;
            }
            if (out.length && !out[out.length - 1].comb) out.push({ comb: ' ' });
            let buf = '', q = '', paren = 0, brack = 0;
            while (i < s.length) {
                const ch = s[i];
                if (q) { buf += ch; if (ch === q) q = ''; i++; continue; }
                if (ch === '"' || ch === "'") { q = ch; buf += ch; i++; continue; }
                if (ch === '(') { paren++; buf += ch; i++; continue; }
                if (ch === ')') { paren--; buf += ch; i++; continue; }
                if (ch === '[') { brack++; buf += ch; i++; continue; }
                if (ch === ']') { brack--; buf += ch; i++; continue; }
                if (paren === 0 && brack === 0 && (/\s/.test(ch) || ch === '>')) break;
                buf += ch; i++;
            }
            if (buf) out.push({ checks: parseSimple(buf) });
        }
        if (!out.length || !out[out.length - 1].checks) throw new SyntaxError(`Invalid selector: ${part}`);
        return out;
    };

    const compileSel = selector => splitTopComma(selector).map(tokenizeSel);
    const matchChecks = (el, checks) => !!el && el.nodeType === 1 && checks.every(fn => fn(el));
    const evalCompiled = (el, compiled, boundary = null) => {
        if (!el || el.nodeType !== 1) return false;
        for (const toks of compiled) {
            if (!matchChecks(el, toks[toks.length - 1].checks)) continue;
            let cur = el.parentNode;
            let ok = true;
            for (let i = toks.length - 2; i >= 0; i -= 2) {
                const comb = toks[i] && toks[i].comb;
                const want = toks[i - 1] && toks[i - 1].checks;
                if (!comb || !want) { ok = false; break; }
                if (comb === '>') {
                    if (!cur || cur === boundary || !matchChecks(cur, want)) { ok = false; break; }
                    cur = cur.parentNode;
                } else {
                    while (cur && cur !== boundary && !matchChecks(cur, want)) cur = cur.parentNode;
                    if (!cur || cur === boundary) { ok = false; break; }
                    cur = cur.parentNode;
                }
            }
            if (ok) return true;
        }
        return false;
    };

    const VOID = new Set(['IMG', 'INPUT', 'BR', 'HR', 'META', 'LINK']);
    const decodeEnt = s => String(s)
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const toKebab = k => String(k).replace(/([A-Z])/g, '-$1').toLowerCase();
    const toCamel = k => String(k).replace(/-([a-z])/g, (_, c) => c.toUpperCase());

    const makeEvent = (type, target, extra = {}) => {
        const ev = Object.assign({
            type, target, isTrusted: true,
            _stopped: false, defaultPrevented: false,
            stopPropagation() { this._stopped = true; },
            preventDefault() { this.defaultPrevented = true; },
        }, extra);
        return ev;
    };

    const dispatchOn = (node, type, extra = {}) => {
        const ev = makeEvent(type, node, extra);
        const path = [];
        for (let c = node; c && c.nodeType === 1; c = c.parentNode) path.push(c);
        // Document capture
        for (const fn of [...(doc._capLs.get(type) || [])]) {
            fn(ev);
            if (ev._stopped) return ev;
        }
        // Element capture
        for (let i = path.length - 1; i >= 0; i--) {
            for (const fn of [...(path[i]._capLs.get(type) || [])]) {
                fn(ev);
                if (ev._stopped) return ev;
            }
        }
        // Target + bubble (skip bubble for error/blur unless bubbles)
        const bubbles = extra.bubbles !== undefined ? extra.bubbles : type !== 'error';
        const limit = bubbles ? path.length : 1;
        for (let i = 0; i < limit; i++) {
            for (const fn of [...(path[i]._ls.get(type) || [])]) fn(ev);
            if (ev._stopped) return ev;
        }
        if (bubbles) {
            for (const fn of [...(doc._ls.get(type) || [])]) {
                fn(ev);
                if (ev._stopped) return ev;
            }
        }
        return ev;
    };

    function makeText(txt) {
        return {
            nodeType: 3,
            parentNode: null,
            _text: String(txt == null ? '' : txt),
            get textContent() { return this._text; },
            set textContent(v) { this._text = String(v == null ? '' : v); },
            remove() {
                if (!this.parentNode) return;
                const i = this.parentNode._nodes.indexOf(this);
                if (i >= 0) this.parentNode._nodes.splice(i, 1);
                this.parentNode = null;
            },
            cloneNode() { return makeText(this._text); },
        };
    }

    const isNodeHidden = node => {
        for (let c = node; c && c.nodeType === 1; c = c.parentNode) {
            if (c.hidden || (c.style && c.style.display === 'none')) return true;
        }
        return false;
    };

    const optValOf = o => (o.hasAttribute('value') ? o.getAttribute('value') : o.textContent);

    function makeNode(tag) {
        const attrs = new Map();
        let classes = new Set();
        const styleObj = { setProperty(k, v) { this[k] = v; } };
        const node = {
            nodeType: 1,
            tagName: String(tag).toUpperCase(),
            parentNode: null,
            _nodes: [],
            get children() { return this._nodes.filter(c => c.nodeType === 1); },
            get childNodes() { return this._nodes.slice(); },
            _value: undefined,
            _ls: new Map(),
            _capLs: new Map(),
            checked: false,
            get disabled() { return attrs.has('disabled'); },
            set disabled(v) { if (v) attrs.set('disabled', ''); else attrs.delete('disabled'); },
            get hidden() { return attrs.has('hidden'); },
            set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
            readOnly: false,
            files: [],
            style: styleObj,
            scrollTop: 0,
            scrollHeight: 100,
            offsetWidth: 100,
            get id() { return attrs.get('id') || ''; },
            set id(v) { attrs.set('id', String(v)); },
            get className() { return [...classes].join(' '); },
            set className(v) {
                classes = new Set(String(v || '').split(/\s+/).filter(Boolean));
                attrs.set('class', [...classes].join(' '));
            },
            classList: {
                add(...cs) { cs.forEach(c => { if (c) classes.add(c); }); attrs.set('class', [...classes].join(' ')); },
                remove(...cs) { cs.forEach(c => classes.delete(c)); attrs.set('class', [...classes].join(' ')); },
                contains(c) { return classes.has(c); },
                toggle(c, force) {
                    const on = force !== undefined ? !!force : !classes.has(c);
                    if (on) classes.add(c); else classes.delete(c);
                    attrs.set('class', [...classes].join(' '));
                    return on;
                },
            },
            get src() { return attrs.get('src') || ''; },
            set src(v) { attrs.set('src', String(v == null ? '' : v)); },
            get type() { return attrs.get('type') || ''; },
            set type(v) { attrs.set('type', String(v)); },
            get value() {
                if (this.tagName === 'SELECT') {
                    const opts = this.children.filter(c => c.tagName === 'OPTION');
                    if (this._value !== undefined) {
                        const hit = opts.find(o => optValOf(o) === this._value);
                        return hit ? optValOf(hit) : '';
                    }
                    const sel = opts.find(c => c.hasAttribute('selected')) || opts[0];
                    return sel ? optValOf(sel) : '';
                }
                if (this.tagName === 'OPTION') return optValOf(this);
                if (this._value !== undefined) return this._value;
                if (this.tagName === 'TEXTAREA') return this.textContent;
                if (this.tagName === 'INPUT') return attrs.get('value') || '';
                return undefined;
            },
            set value(v) {
                const sv = String(v == null ? '' : v);
                if (this.tagName === 'SELECT') {
                    const opts = this.children.filter(c => c.tagName === 'OPTION');
                    const hit = opts.find(o => optValOf(o) === sv);
                    this._value = hit ? optValOf(hit) : '';
                    return;
                }
                if (this.tagName === 'OPTION') { attrs.set('value', sv); return; }
                this._value = sv;
                if (this.tagName === 'TEXTAREA') this.textContent = sv;
            },
            get textContent() {
                return this._nodes.map(c => c.textContent).join('');
            },
            set textContent(v) {
                for (const ch of this._nodes) ch.parentNode = null;
                this._nodes = [];
                const sv = String(v == null ? '' : v);
                if (sv) { const tn = makeText(sv); tn.parentNode = this; this._nodes.push(tn); }
            },
            get innerText() { return this.textContent; },
            set innerHTML(html) { parseInto(this, html); },
            get innerHTML() { return this.textContent; },
            get firstChild() { return this._nodes[0] || null; },
            get nextSibling() {
                if (!this.parentNode) return null;
                const i = this.parentNode._nodes.indexOf(this);
                return i >= 0 ? (this.parentNode._nodes[i + 1] || null) : null;
            },
            get nextElementSibling() {
                if (!this.parentNode) return null;
                const els = this.parentNode.children;
                const i = els.indexOf(this);
                return i >= 0 ? (els[i + 1] || null) : null;
            },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            hasAttribute(k) { return attrs.has(k); },
            setAttribute(k, v) {
                const sv = String(v == null ? '' : v);
                attrs.set(k, sv);
                if (k === 'class') classes = new Set(sv.split(/\s+/).filter(Boolean));
                if (k === 'checked') this.checked = true;
                if (k === 'readonly') this.readOnly = true;
            },
            removeAttribute(k) {
                attrs.delete(k);
                if (k === 'class') classes.clear();
                if (k === 'checked') this.checked = false;
                if (k === 'readonly') this.readOnly = false;
            },
            appendChild(ch) {
                if (!ch) return ch;
                if (ch.parentNode) ch.remove();
                ch.parentNode = this;
                this._nodes.push(ch);
                return ch;
            },
            append(...chs) {
                chs.forEach(c => {
                    if (c && (c.nodeType === 1 || c.nodeType === 3)) this.appendChild(c);
                    else if (c !== undefined && c !== null) this.appendChild(makeText(String(c)));
                });
            },
            insertBefore(ch, ref) {
                if (!ch) return ch;
                if (ch.parentNode) ch.remove();
                ch.parentNode = this;
                const i = ref ? this._nodes.indexOf(ref) : -1;
                if (i >= 0) this._nodes.splice(i, 0, ch); else this._nodes.push(ch);
                return ch;
            },
            replaceChildren(...chs) {
                for (const c of this._nodes) c.parentNode = null;
                this._nodes = [];
                this.append(...chs);
            },
            remove() {
                if (!this.parentNode) return;
                const i = this.parentNode._nodes.indexOf(this);
                if (i >= 0) this.parentNode._nodes.splice(i, 1);
                this.parentNode = null;
            },
            contains(other) {
                for (let c = other; c; c = c.parentNode) if (c === this) return true;
                return false;
            },
            closest(sel) {
                const compiled = compileSel(sel);
                for (let c = this; c && c.nodeType === 1; c = c.parentNode) {
                    if (evalCompiled(c, compiled)) return c;
                }
                return null;
            },
            querySelectorAll(sel) {
                const compiled = compileSel(sel);
                const out = [];
                const walk = n => {
                    for (const ch of n._nodes) {
                        if (ch.nodeType !== 1) continue;
                        if (evalCompiled(ch, compiled, this)) out.push(ch);
                        walk(ch);
                    }
                };
                walk(this);
                return out;
            },
            querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
            cloneNode(deep) {
                const cp = makeNode(this.tagName);
                for (const [k, v] of attrs.entries()) cp.setAttribute(k, v);
                if (deep) for (const ch of this._nodes) cp.appendChild(ch.cloneNode(true));
                return cp;
            },
            addEventListener(t, fn, opts) {
                const cap = opts === true || !!(opts && opts.capture);
                const map = cap ? this._capLs : this._ls;
                if (!map.has(t)) map.set(t, []);
                map.get(t).push(fn);
            },
            dispatchEvent(ev) { return dispatchOn(this, ev.type, ev); },
            fire(type, extra) { return dispatchOn(this, type, extra); },
            click() {
                if (this.disabled || isNodeHidden(this) || this.classList.contains('is-busy')) return null;
                return dispatchOn(this, 'click');
            },
            focus() {
                if (this.disabled || isNodeHidden(this)) return;
                doc.activeElement = this;
            },
            blur() { if (doc.activeElement === this) doc.activeElement = null; },
            select() {},
            getBoundingClientRect() { return { top: 0, bottom: 200, left: 0, right: 300, width: 300, height: 200 }; },
            _attrs: attrs,
        };
        node.dataset = new Proxy({}, {
            get(_, prop) {
                if (typeof prop !== 'string') return undefined;
                const k = 'data-' + toKebab(prop);
                return attrs.has(k) ? attrs.get(k) : undefined;
            },
            set(_, prop, val) {
                attrs.set('data-' + toKebab(prop), String(val == null ? '' : val));
                return true;
            },
            deleteProperty(_, prop) {
                attrs.delete('data-' + toKebab(prop));
                return true;
            },
            has(_, prop) { return attrs.has('data-' + toKebab(prop)); },
            ownKeys() { return [...attrs.keys()].filter(k => k.startsWith('data-')).map(k => toCamel(k.slice(5))); },
        });
        return node;
    }

    function parseInto(parent, html) {
        for (const ch of parent._nodes) ch.parentNode = null;
        parent._nodes = [];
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
                top.appendChild(makeText(decodeEnt(m[5])));
            }
        }
    }

    doc.documentElement = makeNode('html');
    doc.body = makeNode('body');
    doc.documentElement.appendChild(doc.body);
    doc.createElement = tag => makeNode(tag);
    doc.querySelectorAll = sel => doc.body.querySelectorAll(sel);
    doc.querySelector = sel => doc.body.querySelector(sel);
    doc.elementFromPoint = () => null;
    return doc;
}

function runVm(html, {
    phx = { ready: 'phx_iframe_ready', id: 'popout', tld: '.net' },
    hasClipboard = true,
    clipboardReject = false,
    execCommandThrows = false,
    execCommandResult = true,
    origin = 'http://localhost:8000',
    winOrigin = origin,
    locOrigin = origin,
    parentOrigin = origin,
} = {}) {
    const doc = createMiniDom();
    doc.body.innerHTML = html;
    const posted = [];
    const postedOrigins = [];
    const copied = [];
    const execCopied = [];
    const fileReaders = [];
    let curSelection = '';
    doc.execCommand = cmd => {
        if (cmd === 'copy') {
            if (execCommandThrows) throw new Error('execCommand blocked');
            if (!execCommandResult) return false;
            const ta = doc.body.children.find(c => c.tagName === 'TEXTAREA');
            if (ta) execCopied.push(ta.value);
            return true;
        }
        return false;
    };
    let now = 1000000;
    let nextId = 1;
    const timers = new Map();
    const intervals = new Map();
    const timeoutDelays = [];
    const setTimeoutFn = (fn, ms = 0) => {
        const id = nextId++;
        const delay = Math.max(0, Number(ms) || 0);
        timeoutDelays.push(delay);
        timers.set(id, { fn, at: now + delay, delay });
        return id;
    };
    const clearTimeoutFn = id => { timers.delete(id); };
    const setIntervalFn = (fn, ms = 0) => {
        const id = nextId++;
        const step = Math.max(1, Number(ms) || 1);
        intervals.set(id, { fn, step, next: now + step });
        return id;
    };
    const clearIntervalFn = id => { intervals.delete(id); };
    const advance = ms => {
        const end = now + ms;
        let guard = 0;
        while (guard++ < 5000) {
            let best = null, bestKind = '', bestAt = Infinity;
            for (const [id, t] of timers) if (t.at <= end && t.at < bestAt) { best = id; bestKind = 't'; bestAt = t.at; }
            for (const [id, iv] of intervals) if (iv.next <= end && iv.next < bestAt) { best = id; bestKind = 'i'; bestAt = iv.next; }
            if (best === null) break;
            now = bestAt;
            if (bestKind === 't') {
                const t = timers.get(best); timers.delete(best);
                if (t) t.fn();
            } else {
                const iv = intervals.get(best);
                if (iv) { iv.next += iv.step; iv.fn(); }
            }
        }
        now = end;
    };
    const winLs = new Map();
    const parent = {
        location: parentOrigin === null ? undefined : { origin: parentOrigin },
        postMessage(msg, targetOrigin) {
            posted.push(JSON.parse(JSON.stringify(msg)));
            postedOrigins.push(targetOrigin);
        },
    };
    const windowObj = {
        __PHX__: phx,
        origin: winOrigin,
        getSelection: () => ({ toString: () => curSelection }),
        addEventListener(t, fn) { if (!winLs.has(t)) winLs.set(t, []); winLs.get(t).push(fn); },
        removeEventListener(t, fn) { winLs.set(t, (winLs.get(t) || []).filter(x => x !== fn)); },
    };
    const fireWin = (t, ev = {}) => { for (const fn of [...(winLs.get(t) || [])]) fn(ev); };
    class FakeFileReader {
        constructor() { this.aborted = false; this._t = null; this._file = null; fileReaders.push(this); }
        readAsDataURL(file) {
            this._file = file;
            if (file._manual) return;
            this._t = setTimeoutFn(() => { this._t = null; this.finish(); }, 1);
        }
        finish(force = false) {
            if (this.aborted && !force) return;
            const file = this._file || {};
            if (file._fail) { if (this.onerror) this.onerror(new Error('read fail')); return; }
            this.result = file._dataUrl || 'data:image/png;base64,iVBORw0KGgo=';
            if (this.onload) this.onload();
        }
        abort() {
            if (this.aborted) return;
            this.aborted = true;
            if (this._t !== null) { clearTimeoutFn(this._t); this._t = null; }
            if (this.onabort) this.onabort();
        }
    }
    class FakeDate extends Date {
        static now() { return now; }
    }
    const navigatorObj = hasClipboard
        ? { clipboard: { writeText: async s => { if (clipboardReject) throw new Error('denied'); copied.push(s); } } }
        : {};
    const ctx = {
        window: windowObj,
        document: doc,
        parent,
        navigator: navigatorObj,
        location: { origin: locOrigin, href: locOrigin === 'null' ? 'about:srcdoc' : (locOrigin + '/') },
        setTimeout: setTimeoutFn,
        clearTimeout: clearTimeoutFn,
        setInterval: setIntervalFn,
        clearInterval: clearIntervalFn,
        requestAnimationFrame: fn => setTimeoutFn(fn, 16),
        FileReader: FakeFileReader,
        Date: FakeDate,
        Event: class { constructor(type) { this.type = type; } },
        URL,
        Map, Set, WeakMap, WeakSet, Promise, Math, JSON, Object, Array, String, Number, RegExp, Boolean,
        parseInt, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
        console,
    };
    vm.runInNewContext(`(${iframeMain.toString()})()`, ctx);
    const sendFromParent = data => fireWin('message', { source: parent, origin: 'http://localhost:8000', data });
    const sendFromParentOrigin = (data, orig) => fireWin('message', { source: parent, origin: orig, data });
    const sendFromStranger = data => fireWin('message', { source: {}, origin: 'http://evil.example', data });
    const phxMsgs = () => posted.filter(m => m && m.phx);
    return {
        doc, root: doc.body, posted, postedOrigins, phxMsgs, copied, execCopied, fileReaders,
        timers, intervals, timeoutDelays, advance, setNow: v => { now = v; },
        setSelection: s => { curSelection = String(s || ''); },
        sendFromParent, sendFromParentOrigin, sendFromStranger, fireWin,
        pagehide: () => fireWin('pagehide', {}),
    };
}

function assertAllPhxTagged(msgs, expectedOwner = 'ALICE') {
    for (const m of msgs) {
        assert.equal(m.frameId, 'popout', `missing frameId on phx=${m.phx}`);
        assert.equal(m.owner, expectedOwner, `missing/wrong owner on phx=${m.phx}`);
    }
}

/* ------------------------------------------------------------------ Shared Fixture */

const ALL_APPS = [
    { id: 'chats', type: 'chats', label: 'Messages', icon: '💬', color: '#34c759' },
    { id: 'contacts', type: 'contacts', label: 'Contacts', icon: '👤', color: '#64748b' },
    { id: 'phone', type: 'phone', label: 'Phone', icon: '📞', color: '#30d158' },
    { id: 'mail', type: 'mail', label: 'Mail', icon: '✉️', color: '#0a84ff' },
    { id: 'news', type: 'news', label: 'News', icon: '📰', color: '#ef4444' },
    { id: 'social', type: 'social', label: 'Social', icon: '📸', color: '#ec4899' },
    { id: 'forum', type: 'forum', label: 'Forum', icon: '🗨️', color: '#f97316' },
    { id: 'jobs', type: 'board', label: 'Jobs', icon: '💼', color: '#eab308' },
    { id: 'browser', type: 'browser', label: 'Browser', icon: '🌐', color: '#06b6d4' },
    { id: 'work', type: 'login', label: 'Work', icon: '🏢', color: '#6366f1' },
    { id: 'notes', type: 'notes', label: 'Notes', icon: '📝', color: '#f59e0b' },
    { id: 'calendar', type: 'calendar', label: 'Calendar', icon: '📅', color: '#ef4444' },
    { id: 'weather', type: 'weather', label: 'Weather', icon: '🌤️', color: '#38bdf8' },
    { id: 'gallery', type: 'gallery', label: 'Photos', icon: '🖼️', color: '#a855f7' },
    { id: 'camera', type: 'camera', label: 'Camera', icon: '📷', color: '#475569' },
];

function makeStory(overrides = {}) {
    return Object.assign({
        world: { networkName: 'AetherNet', defaultWork: 'Northstar Corp', startWeekday: 0 },
        clock: { day: 3, date: '2026-05-12', time: '14:35' },
        apps: ALL_APPS,
        networks: [
            { id: 'guild', name: 'Watchers' },
            { id: 'cabal', name: 'ShadowCabal', secret: true },
        ],
        characters: [
            { id: 'alice', name: 'Alice', handle: 'ali', bio: 'PRIVATE_ALICE_BIO', publicBio: 'Public Alice', rel: { bob: 'friend', cara: 'coworker', pend: 'friend' }, networks: { guild: true, cabal: true }, work: 'Northstar Corp' },
            { id: 'bob', name: 'Bob', handle: 'bobby', bio: 'PRIVATE_BOB_BIO', publicBio: 'Baker', number: '555-0101', networks: { guild: true } },
            { id: 'cara', name: 'Cara', handle: 'cara_c', bio: 'PRIVATE_CARA_BIO', publicBio: 'Courier', number: '555-0102', networks: { cabal: true } },
            { id: 'ghost', name: 'GhostPerson', handle: 'ghost', hideFromMe: true, publicBio: 'HIDDEN_BIO' },
            { id: 'myst', name: 'The Phantom', handle: 'phantom', kind: 'mystery', mystery: { revealed: false }, publicBio: 'MYSTERY_BIO' },
            { id: 'pend', name: 'PendingPat', handle: 'pat', pending: true },
        ],
        groups: [
            { name: 'Night Crew', members: ['alice', 'bob', 'cara'], vibe: 'banter' },
            { name: 'Ops Team', members: ['alice', 'bob'], vibe: 'work' },
        ],
        flavor: {
            friend: [[['m', 'CANNED_DM_FLAVOR_LINE'], ['t', 'CANNED_REPLY']]],
            group: [[['m', 'CANNED_GROUP_FLAVOR_LINE']]],
        },
        forumBoards: [{ name: 'general', icon: '◉', about: 'Main board' }, { name: 'rumors', icon: '👁', about: 'Whispers' }],
        weather: {
            today: '2026-05-12', units: 'C', location: 'Old Harbor', climate: 'temperate', time: '14:35',
            week: [{ date: '2026-05-12', day: 'Tuesday', today: true, cond: 'sunny', icon: '☀️', label: 'Sunny', hi: 68, lo: 50, now: 68 }],
        },
        hotlines: [
            { id: 'hl_info', number: '411', normNumber: '411', label: 'City Info', category: 'Public', response: 'SECRET_HL_RESPONSE', setFlag: 'SECRET_FLAG' },
            { id: 'hl_sec', number: '999-000', normNumber: '999000', label: 'Hidden Line', secret: true, discovered: false, response: 'NOPE' },
        ],
    }, overrides);
}

function makeEngine(storyOverrides = {}, opts = {}) {
    return createEngine(makeStory(storyOverrides), opts);
}

function screenHtml(html, name) {
    const marker = `data-screen="${name}"`;
    const i = html.indexOf(marker);
    if (i < 0) return '';
    const start = html.lastIndexOf('<div', i);
    const next = html.indexOf('data-screen="', i + marker.length);
    return html.slice(start, next > start ? html.lastIndexOf('<div', next) : undefined);
}

/* ------------------------------------------------------------------ Tests */

test('P6B.2A: engine contracts — GROUPS vibe, txtt fallbacks, clock, weatherModel, fillerMode, emojiBank, currency', () => {
    const e = makeEngine({}, { settings: { fillerMode: 'off' } });
    assert.equal(e.GROUPS.find(g => g.name === 'Night Crew').vibe, 'banter');
    assert.equal(e.GROUPS.find(g => g.name === 'Ops Team').vibe, 'work');

    // txtt fallback defaults when story.txtt is omitted.
    const txTh = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[TXTT]\n[bob] 09:00** First\n[bob] 09:01** Second', '');
    assert.equal(txTh.txBlocks[0].typingMs, 1800);
    assert.equal(txTh.txBlocks[0].messageMs, 60000);
    assert.equal(txTh.txBlocks[0].interMs, 2200);

    // phone-runtime.js txtt fallback when data-*-ms attributes are omitted.
    const bareTxHtml = `<div class="qt-phone-frame" data-owner="ALICE"><div class="qt-phone-shell"><div class="qt-screen is-active" data-screen="chat"><div class="qt-txtt-block" data-txtt-id="t1"><div data-role="txtt-typing-row"></div><div data-role="txtt-message" data-speaker-key="BOB">A</div><div data-role="txtt-message" data-speaker-key="BOB">B</div></div></div></div></div>`;
    const txVm = runVm(bareTxHtml);
    assert.ok(txVm.timeoutDelays.includes(1800), 'runtime typingMs fallback = 1800');
    txVm.advance(1800);
    assert.ok(txVm.timeoutDelays.includes(2200), 'runtime interMs fallback = 2200');
    txVm.advance(2200);
    assert.ok(txVm.timeoutDelays.includes(60000), 'runtime messageMs fallback = 60000');

    // fillerMode === 'off' suppresses canned DM & group FLAVOR even when !ctx.backlog.
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:15** Hey', '');
    const offHtml = e.renderPhone(th, { interactive: true });
    assert.ok(!offHtml.includes('CANNED_DM_FLAVOR_LINE'), 'no canned DM flavor when fillerMode=off');
    assert.ok(!offHtml.includes('CANNED_GROUP_FLAVOR_LINE'), 'no canned group flavor when fillerMode=off');

    const eCan = makeEngine({}, { settings: { fillerMode: 'canned' } });
    const canHtml = eCan.renderPhone(eCan.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:15** Hey', ''), { interactive: true });
    assert.ok(canHtml.includes('CANNED_DM_FLAVOR_LINE'), 'canned DM flavor still renders when fillerMode=canned');

    // story.clock.time drives interactive header clock; inline card keeps th.headerTime.
    const popVm = runVm(offHtml);
    assert.ok(popVm.root.querySelector('.qt-timestamp').textContent.includes('14:35') || popVm.root.querySelector('.qt-timestamp').textContent.includes('2:35'));
    const inlineHtml = e.renderPhone(th, { interactive: false });
    const inVm = runVm(inlineHtml);
    assert.ok(inVm.root.querySelector('.qt-timestamp').textContent.includes('9:15'));

    // ctx.weatherModel overrides story.weather on home-screen clock-weather widget.
    const wxOverride = {
        today: '2026-05-12', units: 'F', location: 'Spire Peak', area: 'Spire Peak', time: '14:35',
        current: { cond: 'snow', icon: '❄️', label: 'Snow', f: 32, hi: 36, lo: 20 },
        week: [{ date: '2026-05-12', day: 'Tuesday', today: true, cond: 'snow', icon: '❄️', label: 'Snow', hi: 36, lo: 20, now: 32 }],
    };
    const wxHtml = e.renderPhone(th, { interactive: true, weatherModel: wxOverride, homeLayout: { widgets: ['clock-weather'] } });
    const homeSec = screenHtml(wxHtml, 'apps');
    assert.ok(homeSec.includes('32°'), 'home widget reflects weatherModel F override');
    assert.ok(!homeSec.includes('20°'), 'home widget does not show stale 20°C story.weather');

    // EMOJI_BANKS & currency formatting.
    assert.equal(formatCurrency(250, '¥'), '¥250');
    assert.equal(formatCurrency('1,500', 'gp'), '1,500 gp');
    assert.equal(formatCurrency('500 credits', '$'), '500 credits');
    const eTheme = makeEngine({ phoneTheme: { emojiBank: 'arcane', currency: 'gp' } });
    const tHtml = eTheme.renderPhone(eTheme.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:15** Hi', ''), {
        interactive: true,
        extraFeeds: { jobs: [{ id: 'j1', title: 'Fetch relic', payout: 400 }] },
    });
    assert.ok(tHtml.includes('data-emoji-bank="arcane"'));
    assert.ok(tHtml.includes(EMOJI_BANKS.arcane.reactions[0]));
    assert.ok(tHtml.includes('400 gp'));
});

test('P6B.2A: inline message tokens & voice timer pagehide cleanup', () => {
    const sh = parseInlineMessage('[QUOTE:Bob|Earlier msg] [SHARE:news|Big Story|Short snip|https://news.net/1|pic1|Daily]');
    assert.deepEqual(sh.quote, { who: 'Bob', text: 'Earlier msg' });
    assert.equal(sh.kind, 'share');
    assert.equal(sh.share.title, 'Big Story');
    assert.equal(sh.share.source, 'Daily');

    const badShare = renderInlineMessageBody('[SHARE:link|<img src=x onerror=1>|snip|javascript:alert(1)|data:image/svg+xml;base64,AA==|Src]', {
        photoUrl: u => u, interactive: true,
    });
    assert.ok(!badShare.html.includes('javascript:'));
    assert.ok(!badShare.html.includes('data:image/svg'));
    assert.ok(!badShare.html.includes('<img src=x'));

    const e = makeEngine();
    const script = [
        '[[PHONE:ALICE:WITH=bob]]',
        '[bob] 10:00** [SHARE:news|Harbor Fire|Smoke seen|https://daily.net/fire||Daily]',
        '[bob] 10:01** [QUOTE:Alice|Are you there?] Yes right here',
        '[bob] 10:02** [VOICE:4s|"One two three four words"]',
        '[bob] 10:03** [LOC:Pier 9]',
        '[bob] 10:04** [SOCIAL:sunset-1]',
        '[alice] 10:05** [UNSENT]',
        '[DRAFT:Maybe I should wait]',
    ].join('\n');
    const th = e.parseThread(script, '');
    const html = e.renderPhone(th, { interactive: true });
    assert.ok(html.includes('qt-share-card'));
    assert.ok(html.includes('qt-quote'));
    assert.ok(html.includes('qt-voice-wave'));
    assert.ok(!html.includes('<audio'), 'zero audio elements');
    assert.ok(html.includes('Pier 9'));
    assert.ok(html.includes('unsent a message'));
    assert.ok(html.includes('data-draft-bar') && html.includes('Maybe I should wait'));

    const r = runVm(html);
    const vBox = r.root.querySelector('[data-voice]');
    const vBtn = vBox.querySelector('[data-act="voice-play"]');
    vBtn.click();
    assert.ok(vBox.classList.contains('is-playing'));
    assert.equal(vBtn.textContent, '⏸');
    assert.ok(r.intervals.size >= 1, 'voice interval running');
    r.advance(1000);
    assert.ok(vBox.querySelector('[data-voice-time]').textContent.startsWith('0:01'));
    // Pause stops interval.
    vBtn.click();
    assert.ok(!vBox.classList.contains('is-playing'));
    // Resume then pagehide must clean up all intervals.
    vBtn.click();
    assert.ok(r.intervals.size >= 1);
    r.pagehide();
    assert.equal(r.intervals.size, 0, 'voice interval cleaned up on pagehide');
    assert.equal(r.timers.size, 0, 'all timeouts cleaned up on pagehide');
});

test('P6B.2A: Unified Share Sheet (no premise, group ckey isolation, copy fallback, error)', () => {
    const e = makeEngine();
    const th = e.parseThread('[[PHONE:ALICE:GROUP=Night Crew]]\n[bob] 10:00** Yo', '');
    const html = e.renderPhone(th, {
        interactive: true,
        deviceState: { blocked: ['cara'] },
        shareArcs: [{ id: 'arc1', label: 'Missing Ledger', locked: true, premise: 'TOP_SECRET_PREMISE' }],
        extraFeeds: { news: [{ id: 'n1', title: 'Dock Strike', body: 'Details here' }] },
    });
    assert.ok(!html.includes('TOP_SECRET_PREMISE'), 'shareArcs premise never rendered');
    const r = runVm(html, { hasClipboard: false });
    const sh = r.root.querySelector('[data-share-sheet]');
    assert.ok(sh && sh.hidden);
    const recipOpts = sh.querySelectorAll('[data-share-recip] option').map(o => o.value);
    assert.ok(recipOpts.includes('dm:bob'));
    assert.ok(!recipOpts.includes('dm:cara'), 'blocked contact omitted');
    assert.ok(!recipOpts.includes('dm:ghost'), 'hidden contact omitted');
    assert.ok(!recipOpts.includes('dm:pend'), 'pending contact omitted');
    assert.ok(recipOpts.includes('group:Ops Team'));

    // Open from News detail and share to Ops Team while viewing Night Crew.
    const shareBtn = r.root.querySelector('[data-screen="news-0"] [data-act="share"]');
    shareBtn.click();
    assert.equal(sh.hidden, false);
    sh.querySelector('[data-share-note]').value = 'Check this';
    sh.querySelector('[data-act="share-pick"][data-target="chats"]').click();
    sh.querySelector('[data-share-recip]').value = 'group:Ops Team';
    sh.querySelector('[data-act="share-send-chat"]').click();
    const gMsg = r.phxMsgs().find(m => m.phx === 'share' && m.target === 'group');
    assert.ok(gMsg);
    assert.equal(gMsg.group, 'Ops Team');
    assert.equal(gMsg.ckey, '', 'share clears active chat ckey so target group is not shadowed');
    assert.equal(gMsg.note, 'Check this');

    // Mail draft & send + Pin as Clue.
    sh.querySelector('[data-act="share-pick"][data-target="mail"]').click();
    sh.querySelector('[data-share-mail-to]').value = 'bob';
    sh.querySelector('[data-act="share-send-mail"][data-send="1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'share' && m.target === 'mail' && m.send === true && m.to === 'bob'));

    sh.querySelector('[data-act="share-pick"][data-target="clue"]').click();
    sh.querySelector('[data-act="share-send-clue"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'share' && m.target === 'clue' && m.arcId === 'arc1'));

    // Error keeps sheet open and shows message.
    r.sendFromParent({ phxShare: { ok: false, error: 'Restricted item' } });
    assert.equal(sh.hidden, false);
    assert.equal(sh.querySelector('[data-share-status]').textContent, 'Restricted item');

    // Copy response triggers execCommand fallback when clipboard API is missing.
    r.sendFromParent({ phxShare: { ok: true, target: 'copy', copyText: 'Dock Strike — https://x' } });
    assert.equal(sh.hidden, true);
    assert.deepEqual(r.execCopied, ['Dock Strike — https://x']);
    assertAllPhxTagged(r.phxMsgs());
});

test('P6B.2A: Messages, Contacts, Phone & Mail renderers and runtime', () => {
    const e = makeEngine({ phoneTheme: { emojiBank: 'cyber' } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hello there\n[alice] 10:01** My own line\n[bob] 10:02** [SOCIAL:dm-pic]', '');
    const html = e.renderPhone(th, {
        interactive: true,
        history: [
            { ckey: 'D:alice+cara', kind: 'dm', members: ['alice', 'cara'], title: 'Cara', time: '09:00', lines: [{ sid: 'cara', text: 'Old hi', time: '09:00' }] },
            { ckey: 'G:nightcrew', kind: 'group', members: ['alice', 'bob', 'cara'], title: 'Night Crew', time: '08:00', lines: [{ sid: 'bob', text: 'Squad', time: '08:00' }] },
        ],
        photoRoll: [{ id: 'p1', img: 'p1', caption: 'Pier', by: 'alice' }],
        interactions: {
            chats: {
                'D:alice+bob': { draft: 'Saved draft text' },
                'D:alice+cara': { archived: true, muted: true },
                'G:nightcrew': { pinned: true },
            },
            contacts: { bob: { fav: true, savedAs: 'Bobby B', note: 'Owes me coffee', role: 'Baker', number: '555-0101' } },
            customContacts: [{ id: 'cc1', name: 'Dr. Lin', number: '555-0199', email: 'lin@clinic.net', fav: false }],
            voicemails: [{ id: 'vm1', from: 'bob', fromName: 'Bob', transcript: 'Call me back please', durationSec: 5, direction: 'in', read: false, time: '09:30' }],
            callLogs: [
                { id: 'cl1', with: 'bob', withName: 'Bob', number: '555-0101', direction: 'in', status: 'missed', transcript: 'Missed ring', turns: [{ by: 'bob', text: 'Hey?' }], time: '09:20' },
                { id: 'cl2', with: 'cara', withName: 'Cara', number: '555-0102', direction: 'out', status: 'answered', transcript: 'All good', time: '09:25' },
            ],
            mail: {
                meta: {},
                drafts: [{ id: 'dr1', to: 'bob', subject: 'Draft subj', body: 'WIP' }],
                sent: [{ id: 'sn1', to: 'bob', toName: 'Bob', subject: 'Sent subj', body: 'Hello Bob' }],
                unsubscribed: [],
            },
        },
        extraFeeds: {
            mail: [{ id: 'm1', from: 'bob', subject: 'Weekly Digest', body: 'Body text', img: 'p1', attachments: [{ name: 'report.pdf', snippet: 'Q2' }] }],
        },
        mailModel: {
            items: [{ id: 'm1', from: 'bob', fromId: 'bob', subject: 'Weekly Digest', body: 'Body text', img: 'p1', attachments: [{ name: 'report.pdf', snippet: 'Q2' }], read: false, starred: false, folder: 'inbox', subscription: { subId: 'sub_1', label: 'Digest', canUnsubscribe: true, unsubscribed: false } }],
            drafts: [{ id: 'dr1', to: 'bob', subject: 'Draft subj', body: 'WIP' }],
            sent: [{ id: 'sn1', to: 'bob', toName: 'Bob', subject: 'Sent subj', body: 'Hello Bob' }],
        },
    });

    // Privacy & epistemic checks.
    assert.ok(!html.includes('PRIVATE_BOB_BIO'));
    assert.ok(!html.includes('PRIVATE_CARA_BIO'));
    assert.ok(!html.includes('MYSTERY_BIO'));
    assert.ok(!html.includes('HIDDEN_BIO'));
    assert.ok(!html.includes('PendingPat'));
    assert.ok(!html.includes('ShadowCabal'), 'secret network omitted from Contacts filter');
    assert.ok(!html.includes('Hidden Line') && !html.includes('999-000'), 'undiscovered secret hotline omitted');
    assert.ok(!html.includes('SECRET_HL_RESPONSE') && !html.includes('SECRET_FLAG'), 'hotline secrets omitted');
    assert.ok(html.includes('City Info') && html.includes('411'));

    const r = runVm(html);

    // Messages: draft restored, attach menu, emoji bank, quote-reply, own-only unsend, msgop ckey, blocked notice.
    const inp = r.root.querySelector('.qt-input-real');
    assert.equal(inp.value, 'Saved draft text');
    r.root.querySelector('[data-act="chat-attach-toggle"]').click();
    assert.equal(r.root.querySelector('[data-attach-menu]').hidden, false);
    r.root.querySelector('[data-att-place]').value = 'Clocktower';
    r.root.querySelector('[data-act="attach-send"][data-kind="location"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'attach' && m.attach.kind === 'location' && m.attach.place === 'Clocktower'));

    // Tap other's bubble: no unsend; react & quote & msgop ckey.
    const bubbles = r.root.querySelectorAll('[data-screen="chat"] .qt-bubble[data-raw]');
    const bobBub = bubbles.find(b => b.dataset.own !== '1');
    const ownBub = bubbles.find(b => b.dataset.own === '1');
    bobBub.click();
    let menu = r.root.querySelector('.qt-msgmenu');
    assert.ok(menu && !menu.querySelector('[data-mop="unsend"]'), 'cannot unsend another user message');
    menu.querySelector('[data-react]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'react' && m.emoji === EMOJI_BANKS.cyber.reactions[0]));

    bobBub.click();
    r.root.querySelector('.qt-msgmenu [data-mop="quote"]').click();
    inp.value = 'Replying now';
    r.root.querySelector('[data-act="send"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'quote' && m.text === 'Replying now'));

    // phxStatus: Blocked.
    r.sendFromParent({ phxTyping: true });
    assert.ok(r.root.querySelector('.qt-remote-typing'));
    r.sendFromParent({ phxStatus: 'Blocked', blocked: true, error: 'You blocked Bob.' });
    assert.equal(r.root.querySelector('[data-chat-notice]').hidden, false);
    assert.ok(r.root.querySelector('[data-chat-notice]').textContent.includes('You blocked Bob.'));
    assert.equal(r.root.querySelector('.qt-remote-typing'), null);
    assert.ok(r.root.querySelectorAll('.qt-row-meta--right').pop().classList.contains('is-fail'));

    // Own bubble: unsend & msgop with ckey.
    ownBub.click();
    menu = r.root.querySelector('.qt-msgmenu');
    assert.ok(menu.querySelector('[data-mop="unsend"]'));
    menu.querySelector('[data-mop="delete"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'msgop' && m.op === 'delete' && m.ckey === th.ckey));

    // DM photo lightbox fires photoview with owner.
    const dmImg = r.root.querySelector('[data-screen="chat"] [data-act="view"]');
    assert.ok(dmImg, 'DM photo has lightbox trigger');
    dmImg.click();
    const pv = r.phxMsgs().find(m => m.phx === 'photoview');
    assert.ok(pv && pv.owner === 'ALICE' && pv.frameId === 'popout');
    r.root.querySelector('.qg-viewer [data-vop="close"]').click();

    // Chats list: archived hidden in All, shown in Archived; pinned group first; convo-i has Message jump.
    const chatsScr = r.root.querySelector('[data-screen="chats"]');
    assert.equal(chatsScr.querySelectorAll('[data-chat-row]')[0].dataset.ckey, 'G:nightcrew', 'pinned group sorted first');
    const archTab = chatsScr.querySelector('[data-chat-filter="archived"]');
    assert.equal(archTab.hidden, false);
    const caraRow = chatsScr.querySelectorAll('[data-chat-row]').find(x => x.dataset.ckey === 'D:alice+cara');
    assert.equal(caraRow.hidden, true);
    archTab.click();
    assert.equal(caraRow.hidden, false);
    assert.ok(r.root.querySelector('[data-screen="convo-1"] .qch-jump button'));

    // New-chat compose (group).
    const comp = r.root.querySelector('[data-chat-compose]');
    comp.querySelectorAll('[data-compose-member]').forEach(cb => { cb.checked = true; });
    comp.querySelector('[data-compose-group]').value = 'Trio';
    comp.querySelector('[data-act="chat-compose-go"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'compose' && m.group === 'Trio' && m.members.length === 2));

    // Contacts: block uses contact:block (not devicestate), custom fav uses add.
    const blkBtn = r.root.querySelector('[data-screen="contact-0"] [data-act="block"]');
    blkBtn.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'contact' && m.op === 'block' && m.on === true));
    assert.ok(!r.phxMsgs().some(m => m.phx === 'devicestate' && m.block));
    const cFav = r.root.querySelector('[data-screen="contact-c-0"] [data-act="contact-fav"]');
    cFav.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'contact' && m.op === 'add' && m.patch.id === 'cc1' && m.patch.fav === true));
    assert.ok(screenHtml(html, 'contact-0').includes('—'), 'empty structured field shows —');

    // Phone: keypad live match, backspace, dial (8s timeout, NO 45s hang), hotline, no_answer + canCallAi, live AI call, voicemail.
    const pad = r.root.querySelector('[data-qp-dir]');
    for (const k of ['4', '1', '1']) pad.querySelector(`[data-act="key"][data-k="${k}"]`).click();
    assert.ok(pad.querySelector('[data-qp-match]').textContent.includes('City Info'));
    const dialBtn = pad.querySelector('[data-act="keypad-dial"]');
    const cs = r.root.querySelector('.qt-callscreen');
    dialBtn.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'dial' && m.number === '411' && m.refresh === false));
    assert.ok(r.timeoutDelays.includes(8000), 'keypad dial uses bounded 8s timeout');
    assert.equal(dialBtn.classList.contains('is-busy'), true);
    r.advance(8000);
    assert.equal(cs.dataset.state, 'result', 'keypad dial times out at 8s');
    assert.equal(dialBtn.classList.contains('is-busy'), false, 'keypad-dial .is-busy clears on 8s timeout');
    assert.equal(dialBtn.dataset.busyId, undefined, 'busyId deleted on clear');
    dialBtn.click();
    r.sendFromParent({ phxCall: true, kind: 'hotline', answered: true, label: 'City Info', number: '411', transcript: 'Welcome to 411.' });
    assert.equal(cs.dataset.state, 'result');
    assert.ok(cs.querySelector('.qt-cs-caption').textContent.includes('Welcome to 411.'));

    // No-answer with canCallAi.
    r.sendFromParent({ phxCall: true, kind: 'contact', cid: 'bob', name: 'Bob', number: '5550101', answered: false, status: 'no_answer', canCallAi: true });
    const aiBtn = cs.querySelector('[data-act="call-with-ai"]');
    assert.equal(aiBtn.hidden, false);
    aiBtn.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'dial' && m.useAi === true));

    // Live multi-turn AI call.
    r.sendFromParent({ phxCall: true, live: true, callId: 'lc1', cid: 'bob', name: 'Bob', answered: true, ended: false, turns: [{ by: 'bob', text: 'Hello?' }], turnsLeft: 11 });
    assert.equal(cs.dataset.state, 'live');
    assert.ok(cs.querySelector('[data-cs-turns]').textContent.includes('11'));
    cs.querySelector('[data-cs-input]').value = 'Meet at noon';
    cs.querySelector('[data-act="call-live-send"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callTurn' && m.callId === 'lc1' && m.text === 'Meet at noon'));
    cs.querySelector('[data-act="hangup"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callEnd' && m.callId === 'lc1'));

    // Voicemail read/delete & Recents missed filter.
    const vmRow = r.root.querySelector('[data-vm-id="vm1"]');
    assert.ok(vmRow.querySelector('.qp-rmain small').textContent.includes('· Unread'));
    r.root.querySelector('[data-act="vm-read"][data-id="vm1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'vmRead' && m.id === 'vm1'));
    assert.ok(!vmRow.querySelector('.qp-rmain small').textContent.includes('Unread'), 'vm-read removes Unread label');
    r.root.querySelector('[data-act="vm-delete"][data-id="vm1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'vmDelete' && m.id === 'vm1'));
    const phScr = r.root.querySelector('[data-screen="phone"]');
    const qpRows = phScr.querySelectorAll('[data-qp-row]');
    assert.ok(qpRows.some(x => x.dataset.missed === '1') && qpRows.some(x => x.dataset.missed !== '1'));
    phScr.querySelector('[data-qp-filter="missed"]').click();
    assert.ok(qpRows.filter(x => !x.hidden).every(x => x.dataset.missed === '1'), 'missed filter hides non-missed rows');
    assert.ok(qpRows.some(x => x.hidden), 'non-missed row hidden');
    phScr.querySelector('[data-qp-filter="all"]').click();
    assert.ok(qpRows.every(x => !x.hidden), 'all filter restores rows');

    // Mail: all 7 folders, auto-mark-read on open, star, unsub, sent AI reply, compose.
    const mailScr = r.root.querySelector('[data-screen="mail"]');
    for (const fk of ['in', 'star', 'drafts', 'sent', 'arch', 'spam', 'trash']) {
        assert.ok(mailScr.querySelector(`[data-pane="mail-${fk}"]`), `missing mail folder ${fk}`);
    }
    mailScr.querySelector('[data-mail-id="m1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'mail' && m.op === 'markRead' && m.id === 'm1'));
    const starBtn = r.root.querySelector('[data-screen="mail-0"] [data-act="mail-star"]');
    starBtn.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'mail' && m.op === 'star' && m.id === 'm1' && m.on === true));
    assert.equal(starBtn.getAttribute('aria-pressed'), 'true');
    assert.ok(mailScr.querySelector('[data-pane="mail-star"] [data-mail-id="m1"]'), 'starred pane synced');
    assert.equal(mailScr.querySelector('[data-tab="mail-star"]').textContent, 'Starred · 1');
    r.root.querySelector('[data-screen="mail-0"] [data-act="mail-unsub"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'mail' && m.op === 'unsubscribe' && m.subId === 'sub_1'));
    r.root.querySelector('[data-screen="mail-s-0"] [data-act="mail-ai-reply"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'mail' && m.op === 'aiReply' && m.id === 'sn1'));
    assert.ok(screenHtml(html, 'mail-0').includes('report.pdf'));

    assertAllPhxTagged(r.phxMsgs());
});

test('P6B.2A: News, Social, Forum, Jobs & Browser (pagination, dbl-tap, snooping, .jp, detail search)', () => {
    const newsItems = Array.from({ length: 65 }, (_, i) => ({
        id: `n${i}`, title: `Article ${i}`, body: `Body ${i}`,
        tag: i === 64 ? 'Politics' : (i === 5 ? 'RareTag' : 'Local'),
        area: i === 64 ? 'Uptown' : 'Docks',
        source: i % 2 === 0 ? 'Chronicle' : 'Gazette',
        day: 1, time: '08:00',
    }));
    const forumItems = Array.from({ length: 125 }, (_, i) => ({
        id: `f${i}`, title: `Thread ${i}`, body: `Text ${i}`,
        community: i % 2 === 0 ? 'general' : 'rumors',
        flair: i === 124 ? 'Hot' : 'Info',
        votes: 10,
        img: i === 124 ? 'fpic' : '',
        comments: i === 124 ? [
            { id: 'c1', by: 'bob', text: 'd0' },
            { id: 'c2', by: 'cara', text: 'd1', parentId: 'c1' },
            { id: 'c3', by: 'bob', text: 'd2', parentId: 'c2' },
            { id: 'c4', by: 'cara', text: 'd3', parentId: 'c3' },
            { id: 'c5', by: 'bob', text: 'd4', parentId: 'c4' },
            { id: 'c6', by: 'cara', text: 'd5-capped', parentId: 'c5' },
        ] : [],
    }));
    const e = makeEngine({ phoneTheme: { tld: '.aeth', currency: 'CR' } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const html = e.renderPhone(th, {
        interactive: true,
        snooping: true,
        feedPageSize: 20,
        extraFeeds: {
            news: newsItems,
            social: [
                { id: 's_old', by: 'bob', text: 'Older post', at: 1000, likes: 5 },
                { id: 's_new', by: 'bob', text: 'Newer post', at: 2000, likes: 9 },
            ],
            forum: forumItems,
            jobs: [
                { id: 'j_unranked', title: 'Deliver parcel', payout: 120, deadline: '2026-05-20' },
                { id: 'j_ranked', title: 'Escort convoy', rank: 'A', payout: 900 },
            ],
            browser: [{ q: 'harbor', answer: 'Cached answer', results: [{ title: 'Harbor Map', snippet: 'Map details' }] }],
        },
        socialStories: [{ id: 'st1', by: 'bob', text: 'Morning!', bg: '#1e3a8a', viewed: false }],
    });

    // Snooping hides owner's private c.bio (uses publicBio only).
    assert.ok(!html.includes('PRIVATE_ALICE_BIO'), 'snooping hides owner private bio');
    assert.ok(html.includes('Public Alice'));
    // Also verify when NOT snooping and no publicBio, owner sees own bio; follower count is consistent self vs other.
    const eNoPub = makeEngine({
        characters: [
            { id: 'alice', name: 'Alice', handle: 'ali', bio: 'ONLY_OWNER_BIO', rel: { bob: 'friend' } },
            { id: 'bob', name: 'Bob', handle: 'bobby', publicBio: 'Baker', rel: { alice: 'friend' } },
        ],
    });
    const snoopNoPub = eNoPub.renderPhone(eNoPub.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), { interactive: true, snooping: true });
    assert.ok(!snoopNoPub.includes('ONLY_OWNER_BIO'));
    const selfAlice = runVm(eNoPub.renderPhone(eNoPub.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), { interactive: true }));
    assert.ok(selfAlice.root.querySelector('[data-screen="social-me"] .qs-prof-bio').textContent.includes('ONLY_OWNER_BIO'), 'owner sees own bio when not snooping and no publicBio');
    const otherAlice = runVm(eNoPub.renderPhone(eNoPub.parseThread('[[PHONE:BOB:WITH=alice]]\n[alice] 10:00** Hi', ''), { interactive: true }));
    assert.equal(
        selfAlice.root.querySelector('[data-screen="social-me"] [data-fol-count]').dataset.base,
        otherAlice.root.querySelector('[data-screen="social-u-0"] [data-fol-count]').dataset.base,
        'consistent self-vs-other follower count',
    );

    // No hardcoded .jp anywhere in browser output.
    assert.ok(!screenHtml(html, 'browser').includes('.jp') && !screenHtml(html, 'browser-0').includes('.jp'));
    assert.ok(screenHtml(html, 'browser').includes('.aeth'));

    const r = runVm(html);

    // News: capped at 60, first 20 visible, qn-hero has data-fitem & filters, filter searches paged items, Load more reveals +20.
    const nPane = r.root.querySelector('[data-pane="news-all"]');
    const nAll = nPane.querySelectorAll('[data-fitem]');
    assert.equal(nAll.length, 60, 'news capped at 60');
    assert.equal(nAll.filter(x => !x.hidden).length, 20, 'first 20 visible');
    const hero = nPane.querySelector('.qn-hero');
    assert.ok(hero && hero.hasAttribute('data-fitem'));
    nPane.querySelector('[data-ftag="RareTag"]').click();
    assert.equal(hero.hidden, true, 'qn-hero filtered out by tag');
    assert.equal(nAll.filter(x => !x.hidden).length, 1, 'filter finds paged item beyond 20');
    assert.equal(nPane.querySelector('[data-more-wrap]').hidden, true);
    nPane.querySelector('[data-ftag=""]').click();
    assert.equal(nAll.filter(x => !x.hidden).length, 20, 'clearing filter restores pagination');
    nPane.querySelector('[data-act="load-more"]').click();
    assert.equal(nAll.filter(x => !x.hidden).length, 40, 'Load more reveals next 20');

    // Social: chronological (newest first), Follow != like, true double-tap, .qs-who > b, postattach clear only on ok && clear, stories.
    const sPosts = r.root.querySelectorAll('[data-pane="social-feed"] .qs-post');
    assert.equal(sPosts[0].dataset.postId, 's_new');
    assert.equal(sPosts[1].dataset.postId, 's_old');
    const folBtn = r.root.querySelector('[data-screen="social-u-0"] [data-act="follow"]');
    assert.ok(folBtn, 'Follow button uses data-act="follow"');
    const folCnt = r.root.querySelector('[data-screen="social-u-0"] [data-fol-count]');
    const baseFol = Number(folCnt.dataset.base);
    folBtn.click();
    assert.equal(folCnt.textContent, (baseFol + 1).toLocaleString());
    assert.ok(r.phxMsgs().some(m => m.phx === 'social' && m.op === 'follow' && m.on === true));

    const dblEl = sPosts[0].querySelector('[data-act="dbl"]');
    const lkBtn = sPosts[0].querySelector('[data-act="like"]');
    dblEl.click(); // single click must NOT like
    assert.equal(lkBtn.classList.contains('is-on'), false, 'single click does not like');
    r.advance(500);
    dblEl.click(); // slow second click still must NOT like
    assert.equal(lkBtn.classList.contains('is-on'), false, 'slow second click does not like');
    r.advance(150);
    dblEl.click(); // true double-tap within 350ms DOES like
    assert.equal(lkBtn.classList.contains('is-on'), true, 'double-tap likes post');
    const likeAct = r.phxMsgs().find(m => m.phx === 'action' && m.text.includes('liked'));
    assert.ok(likeAct && likeAct.text.includes("bobby's post"), 'like selector reads .qs-who > b');

    // postattach clears ONLY when ok && clear.
    const compInp = r.root.querySelector('[data-compose="social"]');
    const attBtn = r.root.querySelector('[data-act="postattach"]');
    compInp.value = 'Keep my caption';
    attBtn.click();
    assert.equal(compInp.value, 'Keep my caption', 'not cleared eagerly on click');
    assert.ok(attBtn.classList.contains('is-busy'));
    r.sendFromParent({ phxPostAttach: { ok: false, clear: true, cancelled: true, app: 'social' } });
    assert.equal(compInp.value, 'Keep my caption', 'not cleared on ok:false');
    assert.equal(attBtn.classList.contains('is-busy'), false);
    r.sendFromParent({ phxPostAttach: { ok: true, clear: false, app: 'social' } });
    assert.equal(compInp.value, 'Keep my caption', 'not cleared on clear:false');
    r.sendFromParent({ phxPostAttach: { ok: true, clear: true, app: 'social' } });
    assert.equal(compInp.value, '', 'cleared when ok && clear');

    // Story viewer passes snooping: true and cleans up timer.
    r.root.querySelector('[data-act="story-open"]').click();
    assert.ok(r.root.querySelector('.qs-story-viewer'));
    assert.ok(r.phxMsgs().some(m => m.phx === 'social' && m.op === 'viewStory' && m.id === 'st1' && m.snooping === true));
    r.pagehide();
    assert.equal(r.intervals.size, 0);
    assert.equal(r.timers.size, 0);

    // Forum: capped at 120, nested depth capped at 4, up/down/toggle vote synced, anonHandle reply.
    const fPop = r.root.querySelectorAll('[data-pane="forum-pop"] .qf-post');
    assert.equal(fPop.length, 120, 'forum capped at 120');
    const depths = r.root.querySelectorAll('[data-screen="forum-t-0"] .qf-com').map(c => Number(c.dataset.depth));
    assert.deepEqual(depths, [0, 1, 2, 3, 4, 4]);
    assert.ok(r.root.querySelector('[data-screen="forum-t-0"] .qf-img'));
    const upBtn = r.root.querySelector('[data-screen="forum-t-0"] [data-act="vote"][data-dir="1"]');
    const dnBtn = r.root.querySelector('[data-screen="forum-t-0"] [data-act="vote"][data-dir="-1"]');
    upBtn.click();
    assert.equal(r.root.querySelector('[data-screen="forum-t-0"] [data-vote-box] b').textContent, '11');
    upBtn.click();
    assert.equal(r.root.querySelector('[data-screen="forum-t-0"] [data-vote-box] b').textContent, '10');
    dnBtn.click();
    assert.equal(r.root.querySelector('[data-screen="forum-t-0"] [data-vote-box] b').textContent, '9');
    assert.equal(r.root.querySelector('[data-pane="forum-home"] [data-vote-box="f124"] b').textContent, '9', 'vote synced to feed row');
    assert.equal(dnBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(upBtn.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(r.phxMsgs().filter(m => m.phx === 'forum' && m.op === 'vote').map(m => m.vote), [1, 0, -1]);

    // Jobs: unranked omits qa-rank (no forced C-rank!), neutral icon, 6-stage flow, currency & deadline.
    const jCards = r.root.querySelectorAll('[data-pane="jobs-open"] .qj-card');
    const unrankedCard = jCards.find(c => c.textContent.includes('Deliver parcel'));
    const rankedCard = jCards.find(c => c.textContent.includes('Escort convoy'));
    assert.equal(unrankedCard.querySelector('.qa-rank'), null, 'no forced C-rank on unranked job');
    assert.ok(unrankedCard.querySelector('.qj-ic').textContent.includes('💼'));
    assert.ok(unrankedCard.textContent.includes('120 CR') && unrankedCard.textContent.includes('2026-05-20'));
    assert.ok(rankedCard.querySelector('.qa-rank-A'));
    const jSteps = r.root.querySelectorAll('[data-screen="jobs-0"] [data-act="job-status"]').map(b => b.dataset.status);
    assert.deepEqual(jSteps, [...JOB_STATUSES]);

    // Browser: detail-screen search targets active screen's [data-results], NOT hidden main!
    const mainOut = r.root.querySelector('[data-screen="browser"] [data-results]');
    const detScr = r.root.querySelector('[data-screen="browser-0"]');
    r.root.querySelector('[data-screen="browser"] [data-go="browser-0"]').click();
    const detInp = detScr.querySelector('[data-search]');
    const detOut = detScr.querySelector('[data-results]');
    detInp.value = 'lighthouse';
    detScr.querySelector('[data-act="br-search"]').click();
    assert.equal(mainOut.textContent, '', 'hidden main [data-results] untouched');
    assert.ok(detOut.textContent.includes('Searching'));
    assert.ok(r.phxMsgs().some(m => m.phx === 'browser' && m.op === 'search' && m.q === 'lighthouse' && m.useAi === false));
    r.sendFromParent({ phxSearch: true, app: 'browser', q: 'lighthouse', answer: '1 hit', results: [{ id: 'pg1', title: '<script>x</script>Beacon', url: 'javascript:alert(1)', snippet: 'Tall tower' }] });
    assert.equal(mainOut.textContent, '');
    assert.ok(detOut.textContent.includes('<script>x</script>Beacon'));
    assert.equal(detOut.querySelector('script'), null, 'phxSearch rendered via textContent, no XSS');
    assert.equal(detOut.querySelector('[data-act="br-open"]').dataset.url, '', 'javascript: URL stripped');

    // Reader & AI search & incognito.
    detOut.querySelector('[data-act="br-open"]').click();
    r.sendFromParent({ phxReader: { ok: true, page: { title: 'Beacon', source: 'Wiki', url: 'https://wiki.aeth/beacon', body: '<b>Raw</b> text' }, incognito: true } });
    const rd = r.root.querySelector('[data-br-reader]');
    assert.equal(rd.querySelector('[data-br-rbody]').textContent, '<b>Raw</b> text');
    assert.equal(rd.querySelector('[data-br-rbody] b'), null);
    r.root.querySelector('[data-act="br-incognito"]').click();
    assert.ok(r.root.querySelector('[data-br-root]').classList.contains('is-incognito'));

    assertAllPhxTagged(r.phxMsgs());
});

test('P6B.2A: Work, Notes, Calendar, Weather, Photos & Camera', () => {
    const notes = Array.from({ length: 24 }, (_, i) => ({
        id: `nt_${i}`, title: `Note ${i}`, body: `Body ${i}`,
        pinned: i === 2,
        folder: i === 23 ? 'Clues' : '',
        tags: i === 23 ? ['urgent'] : [],
        tint: i === 23 ? 'amber' : '',
        checklist: i === 23 ? [{ id: 'ck1', text: 'Check pier', done: false }] : [],
    }));
    notes.push({ id: 'nt_lock', title: 'Vault Code', body: 'SECRET_NOTE_BODY', locked: true, unlocked: false, pin: '9999', hasPin: true, checklist: [{ id: 'x', text: 'SECRET_CHK', done: false }] });

    const e = makeEngine({
        phoneTheme: {
            era: '3E',
            weekdays: ['Moonday', 'Tueday', 'Wedday', 'Thuday', 'Friday', 'Satday', 'Sunday'],
            months: ['Frost', 'Thaw', 'Bloom', 'Rain', 'Sunhigh', 'Gold', 'Heat', 'Reap', 'Mist', 'Dusk', 'Dark', 'Deep'],
        },
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const wxModel = {
        today: '2026-05-12', units: 'C', location: 'Old Harbor', area: 'Old Harbor', areas: ['Old Harbor', 'Spire Peak'],
        isNight: true, time: '22:00', climate: 'coastal',
        current: { cond: 'constructor', f: 50, hi: 59, lo: 41, src: 'user', note: 'Pinned fog' },
        feelsLike: 46, humidity: 82,
        wind: { mph: 12, kph: 19, gustMph: 20, gustKph: 32, dir: 'NW' },
        sun: { sunrise: '05:40', sunset: '20:15' },
        moon: { icon: '🌕', label: 'Full Moon', illumination: 99 },
        advisories: [{ severity: 'warning', title: 'Gale Warning', text: 'Stay indoors' }],
        hourly: [{ hour: 22, time: '22:00', icon: '🌙', f: 50, precipPct: 30 }, { hour: 23, time: '23:00', icon: '🌙', f: 48, precipPct: 0 }],
        week: [{ date: '2026-05-12', day: 'Tuesday', today: true, cond: 'mana_storm', hi: 59, lo: 41, src: 'user' }],
    };
    const html = e.renderPhone(th, {
        interactive: true,
        deviceState: { passcode: '2468', locked: false },
        homeLayout: { widgets: ['clock-weather', 'pinned-note'] },
        badges: { calendar: { total: 2, unread: 1 } },
        workModel: {
            signedIn: false, portalName: 'Northstar',
            badge: { id: 'alice', name: 'Alice', role: 'Analyst', org: 'Northstar', clearance: '—' },
            memos: [{ id: 'wm1', title: 'Safety Memo', body: '', read: false, stamp: 'Day 3' }],
            tasks: [{ id: 'tk1', title: 'File report', done: false }],
            shifts: [{ id: 'sh1', title: 'Night Watch', date: '2026-05-13', start: '20:00', end: '04:00' }],
            directory: [{ id: 'bob', name: 'Bob', role: 'Baker', publicBio: 'Baker' }],
            kpis: { openTasks: null, unreadMemos: null, clearance: null, display: { openTasks: '—', unreadMemos: '—', clearance: '—' } },
        },
        extraFeeds: {
            notes,
            gallery: [{ img: 'vis1', caption: 'Duplicate of roll' }, { img: 'hid1', caption: 'Should stay hidden' }],
            camera: [{ img: 'cam1', caption: 'Latest shot', stamp: 'Day 3' }],
        },
        notesModel: {
            items: notes,
            deleted: [{ id: 'nt_del', title: 'Old Note', body: 'Gone soon' }],
        },
        calendarItems: [
            { id: 'ev_old_date', title: 'Early Date Old', date: '2026-05-13', layer: 'world', _seq: 1, weatherIcon: '☀️' },
            { id: 'ev_new_late', title: 'Late Date New', date: '2026-05-25', layer: 'personal', editable: true, _seq: 2 },
            { id: 'ev_tbd', title: 'Undated Event', date: '', layer: 'jobs', _seq: 1 },
            { id: 'ev_bday', title: 'Bob Birthday', date: '2026-05-18', layer: 'birthdays', kind: 'birthday', _seq: 1 },
        ],
        weatherModel: wxModel,
        photoRoll: [
            { id: 'vis1', img: 'vis1', key: 'k_vis1', caption: 'Harbor', tag: 'Taken', favorite: true, exif: { stamp: 'Day 3', location: 'Pier', narrativeNote: 'SECRET_NARRATIVE', prompt: 'SECRET_PROMPT' } },
        ],
        photoAlbums: {
            all: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }, { id: 'hid1', img: 'hid1', hidden: true, caption: 'HiddenAllLeak' }],
            sharedWithThem: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }, { id: 'hid1', img: 'hid1', hidden: true, caption: 'HiddenLeak' }],
            favorites: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }],
            hidden: [{ id: 'hid1', img: 'hid1', hidden: true, caption: 'SecretPic' }],
            deleted: [{ id: 'del1', img: 'del1', deleted: true, caption: 'TrashPic' }],
            people: [{ id: 'bob', label: 'Bob', items: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }] }],
            events: [{ id: 'e1', label: 'Festival', items: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }] }],
        },
    });

    // Work: qwk-*, zero qw-, no "Classified attachment", KPIs show —.
    const wSec = screenHtml(html, 'work');
    assert.ok(wSec.includes('qwk-dash') && wSec.includes('qwk-kpi') && wSec.includes('qwk-badge'));
    assert.ok(!/\bqw-[a-z]/.test(wSec), 'zero qw-* classes in Work');
    assert.ok(!wSec.includes('Classified attachment'));

    // Notes: no plaintext PIN, no locked body/checklist across full HTML, phone-shell.js data-go alignment with >20 notes & pinned sort.
    const nSec = screenHtml(html, 'notes') + screenHtml(html, 'notes-0');
    assert.ok(!html.includes('SECRET_NOTE_BODY') && !html.includes('SECRET_CHK'), 'locked note body/checklist absent from full HTML');
    assert.ok(!html.includes('9999'), 'plaintext PIN never embedded anywhere in HTML');
    assert.ok(nSec.includes('type="password"'));
    for (const t of NOTE_TINTS.filter(Boolean)) assert.ok(APPS_CSS.includes(`data-tint="${t}"`));

    // Calendar: qcal-*, no .qc class, no " ?", custom month/era, _seq-based new badge after sort.
    const calSec = screenHtml(html, 'calendar');
    assert.ok(calSec.includes('qcal-hero') && calSec.includes('qcal-grid'));
    assert.ok(!/class="[^"]*\bqc\b/.test(calSec), 'no .qc class on Calendar');
    assert.ok(!calSec.includes(' ?') && calSec.includes('TBD'));
    assert.ok(calSec.includes('Sunhigh') && calSec.includes('3E'));

    // Photos: no narrativeNote/prompt, no hidden photo in Library/All/Shared, deduped feeds.gallery.
    assert.ok(!html.includes('SECRET_NARRATIVE') && !html.includes('SECRET_PROMPT'));
    // Camera: no dead decorative spans, 6 modes.
    const camSec = screenHtml(html, 'camera');
    for (const dead of ['⚡ Auto', 'HDR', '◔ 3s', 'TIME-LAPSE', 'VIDEO', 'PANO']) {
        assert.ok(!camSec.includes(dead), `dead camera span still present: ${dead}`);
    }
    for (const m of CAMERA_MODES) assert.ok(camSec.includes(`data-mode="${m}"`));

    const r = runVm(html);
    assert.deepEqual(r.root.querySelectorAll('[data-screen="work"] .qwk-kpi b').map(b => b.textContent), ['—', '—', '—'], 'null Work KPIs display —');

    // Verify phone-shell.js search index & pinned-note data-go alignment.
    const searchScr = r.root.querySelector('[data-search-index]');
    assert.ok(searchScr, 'search index screen is rendered');
    const idx = JSON.parse(searchScr.dataset.searchIndex);
    const note23Hit = idx.find(x => x.title === 'Note 23');
    assert.ok(note23Hit, 'Note 23 in search index');
    const targetScr = r.root.querySelector(`[data-screen="${note23Hit.go}"]`);
    assert.equal(targetScr.querySelector('[data-note-title]').value, 'Note 23', 'search data-go matches exact note screen');
    const pnWidget = r.root.querySelector('[data-widget="pinned-note"]');
    assert.ok(pnWidget && pnWidget.dataset.go, 'pinned-note widget has data-go');
    const pnScr = r.root.querySelector(`[data-screen="${pnWidget.dataset.go}"]`);
    assert.ok(pnScr, 'pinned-note data-go resolves to a real note screen');
    assert.equal(pnScr.querySelector('[data-note-title]').value, pnWidget.querySelector('b').textContent, 'pinned-note data-go matches rendered title');
    // Pinned Note 2 sorted first visually while keeping its original data-go (notes-22).
    const firstCard = r.root.querySelector('[data-pane="notes-all"] .qn-card');
    assert.equal(firstCard.dataset.noteCard, 'nt_2');
    assert.equal(firstCard.dataset.go, 'notes-22');

    // Work sign-in, expand memo -> markRead, sign-out, add task.
    r.root.querySelector('[data-act="signin"]').click();
    assert.ok(r.root.querySelector('.qt-work').classList.contains('is-in'));
    r.root.querySelector('[data-work-id="wm1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'work' && m.op === 'markRead' && m.id === 'wm1'));
    r.root.querySelector('[data-act="signout"]').click();
    assert.ok(!r.root.querySelector('.qt-work').classList.contains('is-in'));

    // Notes unlock error & success via phxNote, checklist add, restore/purge.
    const lockWrap = r.root.querySelector('[data-note-wrap][data-note-id="nt_lock"]');
    lockWrap.querySelector('[data-note-pin-input]').value = '0000';
    lockWrap.querySelector('[data-act="note-unlock"]').click();
    assert.equal(lockWrap.querySelector('[data-note-pin-input]').value, '', 'PIN cleared after submit');
    r.sendFromParent({ phxNote: { op: 'unlock', ok: false, id: 'nt_lock', error: 'Incorrect PIN.' } });
    assert.equal(lockWrap.querySelector('[data-note-err]').textContent, 'Incorrect PIN.');
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nt_lock', unlocked: true, note: { title: 'Vault Code', body: 'Unlocked 42', checklist: [] } } });
    assert.equal(lockWrap.querySelector('[data-note-lockbox]').hidden, true);
    assert.ok(lockWrap.querySelector('[data-note-unlocked]').textContent.includes('Unlocked 42'));

    // Calendar: only _seq=2 (Late Date New) has is-new badge, NOT Early Date Old (index 0 after sort).
    const calRows = r.root.querySelectorAll('[data-pane="calendar-agenda"] .qcal-row');
    const earlyRow = calRows.find(x => x.textContent.includes('Early Date Old'));
    const lateRow = calRows.find(x => x.textContent.includes('Late Date New'));
    assert.equal(earlyRow.querySelector('.is-new'), null);
    assert.ok(lateRow.querySelector('.is-new'));
    // Layer toggle & month step & create event with remind.
    r.root.querySelector('[data-act="cal-layer"][data-layer="birthdays"]').click();
    assert.equal(calRows.find(x => x.textContent.includes('Bob Birthday')).hidden, true);
    r.root.querySelector('[data-act="cal-step"][data-dir="1"]').click();
    assert.ok(r.root.querySelector('[data-cal-mlabel]').textContent.includes('Gold 2026'));
    r.root.querySelector('[data-act="cal-new"]').click();
    const cf = r.root.querySelector('[data-cal-form]');
    cf.querySelector('[data-calf="title"]').value = 'Dinner';
    cf.querySelector('[data-calf="remind"]').checked = true;
    cf.querySelector('[data-act="cal-save"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'calendar' && m.op === 'create' && m.title === 'Dinner' && m.remind === true));

    // Weather: night class, hasOwn-safe cond (no "function Object"), pinned, advisory, unit/area, phxWeather.
    const wxRoot = r.root.querySelector('[data-wx-root]');
    assert.ok(wxRoot.classList.contains('is-night'));
    assert.ok(!wxRoot.textContent.includes('function Object'));
    assert.ok(wxRoot.textContent.includes('Pinned') && wxRoot.textContent.includes('Gale Warning'));
    wxRoot.querySelector('[data-act="wx-unit"][data-unit="F"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'weather' && m.op === 'setUnit' && m.unit === 'F' && m.refresh === false));
    r.sendFromParent({
        phxWeather: {
            ok: true, unit: 'F', area: 'Spire Peak',
            model: {
                today: '2026-05-12', units: 'F', location: 'Spire Peak', area: 'Spire Peak', isNight: false,
                current: { cond: 'aurora', icon: '🌌', label: 'Aurora', f: 32, hi: 40, lo: 20 },
                week: [{ date: '2026-05-12', day: 'Tuesday', today: true, cond: 'aurora', icon: '🌌', label: 'Aurora', hi: 40, lo: 20 }],
            },
        },
    });
    assert.equal(wxRoot.querySelector('[data-wx-temp]').textContent, '32°');
    assert.equal(wxRoot.querySelector('[data-wx-place]').textContent, 'Spire Peak');
    assert.equal(wxRoot.classList.contains('is-night'), false);
    assert.equal(r.root.querySelector('.qt-w-wx b').textContent, '32°');

    // Photos: deduped (1 cell in Library), no hidden in All/Shared, host-verified Hidden gate (no payload/hash in srcdoc).
    assert.equal(r.root.querySelectorAll('[data-pane="gallery-lib"] .qg-cell').length, 1);
    assert.equal(r.root.querySelectorAll('[data-albsec="all"] .qg-cell').length, 1);
    assert.ok(r.root.querySelectorAll('[data-albsec="all"] .qg-cell').every(c => c.dataset.photoId !== 'hid1'), 'all album excludes hidden photo');
    assert.ok(!html.includes('HiddenAllLeak'));
    assert.equal(r.root.querySelectorAll('[data-albsec="shared"] .qg-cell').length, 1);
    const hidSec = r.root.querySelector('[data-albsec="hidden"]');
    assert.ok(hidSec, 'hidden album gate rendered for unlocked interactive owner');
    assert.equal(hidSec.hasAttribute('data-hidden-photos'), false, 'no data-hidden-photos in srcdoc');
    assert.equal(hidSec.hasAttribute('data-pass-hash'), false, 'no data-pass-hash on hidden album');
    assert.equal(hidSec.dataset.hiddenHasPass, '1');
    assert.equal(hidSec.dataset.hiddenUnlocked, '0');
    assert.equal(hidSec.querySelector('[data-hidden-gate]').hidden, false);
    const hidPin = hidSec.querySelector('[data-hidden-pin]');
    assert.ok(hidPin && hidPin.type === 'password' && hidPin.getAttribute('autocomplete') === 'off' && hidPin.getAttribute('aria-label') === 'Passcode');
    assert.ok(hidSec.querySelector('[data-hidden-err]'));
    assert.ok(hidSec.querySelector('[data-act="photo-reveal-hidden"]'));
    assert.equal(hidSec.querySelector('[data-act="photo-lock-hidden"]').hidden, true);
    assert.equal(hidSec.querySelector('[data-hidden-grid]').hidden, true);
    assert.equal(hidSec.querySelectorAll('[data-hidden-grid] .qg-cell').length, 0);
    assert.ok(!screenHtml(html, 'gallery').includes('SecretPic') && !screenHtml(html, 'gallery').includes('hid1'));

    // Open photo viewer, inject narrativeNote into dataset.exif to confirm runtime allowlist strips it too.
    const visCell = r.root.querySelector('[data-pane="gallery-lib"] .qg-cell');
    visCell.dataset.exif = JSON.stringify({ location: 'Pier', narrativeNote: 'RUNTIME_LEAK' });
    visCell.click();
    const viewer = r.root.querySelector('.qg-viewer');
    viewer.querySelector('[data-vop="info"]').click();
    assert.ok(viewer.querySelector('.qg-vpanel').textContent.includes('Pier'));
    assert.ok(!viewer.querySelector('.qg-vpanel').textContent.includes('RUNTIME_LEAK'));
    // Broken image triggers viewer fallback.
    const vim = viewer.querySelector('img');
    vim.dataset.fb = '';
    vim.fire('error');
    assert.equal(viewer.querySelector('.qg-vfb').hidden, false);
    viewer.querySelector('[data-vop="close"]').click();

    // Camera: scoped thumbnail viewer (1 item, NOT leaking to gallery!), flip, selfie auto-front, upload validation, phxShot & phxBusy.
    const cam = r.root.querySelector('[data-cam-root]');
    cam.querySelector('.qc-thumb').click();
    assert.equal(viewer.list.length, 1, 'Camera viewer is scoped and does not leak to document');
    viewer.querySelector('[data-vop="close"]').click();

    cam.querySelector('[data-act="cam-mode"][data-mode="selfie"]').click();
    assert.equal(cam.dataset.facing, 'front');
    cam.querySelector('[data-act="cam-flip"]').click();
    assert.equal(cam.dataset.facing, 'rear');

    const shutter = cam.querySelector('[data-act="snap"]');
    shutter.click();
    assert.ok(shutter.classList.contains('is-busy'));
    r.sendFromParent({ phxShot: { ok: false, error: 'Image gen failed' } });
    assert.equal(shutter.classList.contains('is-busy'), false, 'phxShot.ok=false clears .is-busy');

    shutter.click();
    r.sendFromParent({ phxBusy: false, kind: 'snap', id: 'snap', ok: false, error: 'Timeout' });
    assert.equal(shutter.classList.contains('is-busy'), false, 'phxBusy:false clears .is-busy');

    r.sendFromParent({ phxShot: { ok: true, id: 'shot9', key: 'shot9', url: '/user/images/shot9.png', caption: 'Nice shot' } });
    assert.equal(cam.querySelector('[data-cam-preview]').hidden, false);
    cam.querySelector('[data-act="cam-send"]').click();
    assert.equal(r.root.querySelector('[data-share-sheet]').hidden, false);

    // Upload validation: reject SVG & >5MB, accept PNG <=5MB.
    const up = cam.querySelector('[data-cam-upload]');
    up.files = [{ name: 'bad.svg', type: 'image/svg+xml', size: 100 }];
    up.fire('change');
    up.files = [{ name: 'huge.png', type: 'image/png', size: 5242881 }];
    up.fire('change');
    assert.equal(r.phxMsgs().filter(m => m.phx === 'camera').length, 0);
    up.files = [{ name: 'ok.png', type: 'image/png', size: 1024, _dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }];
    up.fire('change');
    r.advance(1);
    assert.equal(r.phxMsgs().filter(m => m.phx === 'camera' && m.op === 'upload').length, 1);

    assertAllPhxTagged(r.phxMsgs());
});

test('P6B.2A: ev.source !== parent rejection, passcode-locked omission, XSS/SVG, CSS & 8 Theme Packs', () => {
    const e = makeEngine();
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** SECRET_CHAT_BODY\n[ALERT:SECRET_BANNER]', '');

    // Passcode-locked phone omits ALL bodies, search index, NC rows, banners, Share Sheet, and activeCall.
    const lockedHtml = e.renderPhone(th, {
        interactive: true,
        deviceState: { locked: true, passcode: '1234' },
        extraFeeds: { news: [{ id: 'n1', title: 'SECRET_NEWS' }], notes: [{ id: 'nt1', title: 'SECRET_NOTE', body: 'NOPE' }] },
        shareArcs: [{ id: 'a1', label: 'SECRET_ARC' }],
        photoAlbums: { hidden: [{ id: 'sec_h1', img: 'sec_h1', hidden: true, caption: 'SECRET_HIDDEN_PHOTO' }], hiddenUnlocked: true, counts: { hidden: 1 } },
        appData: { activeCall: { callId: 'lc_secret', cid: 'bob', name: 'Bob', turns: [{ by: 'bob', text: 'SECRET_TURN' }] } },
    });
    for (const leak of ['SECRET_CHAT_BODY', 'SECRET_BANNER', 'SECRET_NEWS', 'SECRET_NOTE', 'SECRET_ARC', 'SECRET_TURN', 'SECRET_HIDDEN_PHOTO', 'sec_h1', 'data-hidden-photos', 'data-albsec="hidden"', 'data-search-index', 'data-share-sheet', 'data-active-call', 'qt-nc-row']) {
        assert.ok(!lockedHtml.includes(leak), `locked phone leaked: ${leak}`);
    }
    assert.ok(!/class="[^"]*\bqt-banner\b/.test(lockedHtml), 'locked phone leaked .qt-banner');

    // ev.source !== parent rejection for all outbound phx* messages.
    const openHtml = e.renderPhone(th, { interactive: true, extraFeeds: { browser: [{ q: 'a' }] } });
    const r = runVm(openHtml);
    const shutter = r.root.querySelector('[data-act="snap"]');
    shutter.click();
    const comp = r.root.querySelector('[data-compose="social"]');
    comp.value = 'Stay';
    r.sendFromStranger({ phxBusy: false, kind: 'snap' });
    r.sendFromStranger({ phxPostAttach: { ok: true, clear: true, app: 'social' } });
    r.sendFromStranger({ phxShot: { ok: true, id: 'x', url: '/x.png', caption: 'Spoof' } });
    r.sendFromStranger({ phxCall: true, kind: 'hotline', label: 'Spoof', transcript: 'Spoof' });
    r.sendFromStranger({ phxSearch: true, app: 'browser', answer: 'SPOOF_SEARCH', results: [] });
    r.sendFromStranger({ phxReader: { ok: true, page: { title: 'SPOOF_READER', body: 'x' } } });
    r.sendFromStranger({ phxNote: { ok: false, error: 'SPOOF_NOTE' } });
    r.sendFromStranger({ phxWeather: { ok: true, unit: 'F', model: { today: '2026-05-12', units: 'F', location: 'SPOOF_WX', current: { cond: 'sunny', f: 99 }, week: [] } } });
    r.sendFromStranger({ phxStatus: 'Blocked', error: 'SPOOF_BLOCK' });
    assert.equal(shutter.classList.contains('is-busy'), true);
    assert.equal(comp.value, 'Stay');
    assert.equal(r.root.querySelector('[data-cam-preview]').hidden, true);
    assert.equal(r.root.querySelector('.qt-callscreen').dataset.state, 'off');
    assert.ok(!r.root.textContent.includes('SPOOF_'));

    // safeImgSrc, safeDisplayUrl, shareAttrs SVG/JS blocking & zero inline on*=.
    for (const bad of ['javascript:alert(1)', 'vbscript:x', 'file:///etc/passwd', 'data:image/svg+xml;base64,PHN2Zz4=', '//evil.com/a.png', 'https://x.com/a.svg', 'https://x.com/a.svgz?v=1', 'https://x.com/\\a.png']) {
        assert.equal(safeImgSrc(bad), '', `safeImgSrc must reject ${bad}`);
    }
    assert.equal(safeDisplayUrl('javascript:alert(1)'), '');
    assert.ok(!shareAttrs({ img: 'data:image/svg+xml;base64,AA==', url: 'javascript:1', title: 'T' }).includes('data:image/svg'));
    assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(openHtml), 'zero inline on*= in rendered HTML');

    // No hardcoded .jp in our 5 JS files.
    for (const f of ['src/engine.js', 'src/phone-runtime.js', 'src/phone-apps-comms.js', 'src/phone-apps-feeds.js', 'src/phone-apps-life.js']) {
        const src = fs.readFileSync(path.join(REPO, f), 'utf8');
        assert.ok(!/\.jp\b/.test(src), `unexpected .jp in ${f}`);
    }

    // CSS & runtime invariants: balanced braces/parens/quotes, no </style> or </script>, no --qx-accent, no .qw- work / .qc- calendar rules, scoped APP_VARIANTS.
    const css = PHONE_CSS_FN();
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0, pDepth = 0, quote = '';
    for (let i = 0; i < stripped.length; i++) {
        const ch = stripped[i];
        if (quote) {
            if (ch === '\\') { i++; continue; }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; assert.ok(depth >= 0, 'unmatched closing CSS brace'); }
        else if (ch === '(') pDepth++;
        else if (ch === ')') { pDepth--; assert.ok(pDepth >= 0, 'unmatched closing CSS paren'); }
    }
    assert.equal(quote, '', 'balanced CSS quotes');
    assert.equal(depth, 0, 'balanced CSS braces');
    assert.equal(pDepth, 0, 'balanced CSS parens');
    assert.ok(!/<\/style/i.test(css), 'no </style> in PHONE_CSS_FN()');
    assert.ok(!css.includes('--qx-accent'), 'no --qx-accent typo in PHONE_CSS_FN()');
    const rtSrc = iframeMain.toString();
    assert.ok(!/<\/script/i.test(rtSrc), 'no </script> in iframeMain');
    assert.equal(rtSrc.match(/\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write|new\s+Function/g), null, 'no dynamic HTML/eval sinks in iframeMain');
    const rtFile = fs.readFileSync(path.join(REPO, 'src/phone-runtime.js'), 'utf8');
    assert.ok(!/^\s*import\b/m.test(rtFile), 'phone-runtime.js has zero module-scope imports');
    for (const old of ['.qw-dash', '.qw-kpis', '.qw-kpi', '.qw-row', '.qw-open', '.qc-hero', '.qc-row', '.qc-date', '.qc-main', '.qc-sep']) {
        assert.ok(!css.includes(old), `legacy colliding CSS selector remains: ${old}`);
    }
    const variantTypes = { social: ['qx-social'], jobs: ['qx-board'], work: ['qx-login'], news: ['qx-news', 'qx-feed'] };
    for (const [k, list] of Object.entries(APP_VARIANTS)) {
        const types = variantTypes[k] || [`qx-${k}`];
        for (const v of list) {
            for (const tp of types) {
                assert.ok(APPS_CSS.includes(`.${tp}[data-variant="${v}"]`), `missing scoped CSS .${tp}[data-variant="${v}"]`);
            }
        }
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'manifest.json'), 'utf8'));
    const [maj, min, pat] = String(manifest.version || '0.0.0').split('.').map(n => parseInt(n, 10) || 0);
    assert.ok(maj > 4 || (maj === 4 && (min > 48 || (min === 48 && pat >= 0))), `manifest version ${manifest.version} >= 4.48.0`);

    // Unthemed default keeps data-themed="0"; all 8 Theme Packs render cleanly.
    assert.ok(openHtml.includes('data-themed="0"'));
    assert.ok(THEME_PACK_LIST.length >= 8);
    for (const pk of THEME_PACK_LIST) {
        const ep = makeEngine({ phoneTheme: { pack: pk.id } });
        const ph = ep.renderPhone(ep.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), { interactive: true });
        assert.ok(ph.includes(`data-pack="${pk.id}"`), `pack ${pk.id} rendered`);
        assert.ok(!/<[^>]*\son[a-z]+\s*=/i.test(ph), `pack ${pk.id} has no inline on*=`);
    }
});

test('P6B.2A: secondary interactive flows — menus, drafts, tabs, checklists, viewer ops, activeCall, variants', () => {
    const e = makeEngine({
        clock: {},
        phoneTheme: {
            variants: { news: 'terminal', social: 'microblog', jobs: 'guild-bounty', work: 'ship-console' },
        },
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Ping', '');
    const html = e.renderPhone(th, {
        interactive: true,
        appData: { activeCall: { callId: 'lc_rest', cid: 'bob', name: 'Bob', turns: [{ by: 'bob', text: 'Still here' }, { by: 'alice', text: 'Yep' }], maxTurns: 12 } },
        extraFeeds: {
            news: [{ id: 'n1', title: 'Wire 1', body: 'Body' }],
            social: [
                { id: 's_mine', by: 'alice', text: 'My post', at: 2000 },
                { id: 's_bob', by: 'bob', text: 'Bob post', at: 1000 },
            ],
            forum: [{ id: 'f1', title: 'Topic', body: 'Discuss', community: 'general', comments: [{ id: 'fc1', by: 'bob', text: 'Hi' }] }],
            jobs: [{ id: 'j1', title: 'Hunt slime', payout: 50, deadline: '2026-06-01' }],
            browser: [{ q: 'old' }],
            notes: [{ id: 'nt1', title: 'Todo', body: 'Start', checklist: [] }],
        },
        notesModel: {
            items: [{ id: 'nt1', title: 'Todo', body: 'Start', checklist: [] }],
            deleted: [{ id: 'nt_d', title: 'Trash', body: 'Bye' }],
        },
        interactions: {
            browser: {
                bookmarks: [{ id: 'bm1', title: 'Docs', url: 'https://docs.net' }],
                tabs: [{ id: 'tb1', title: 'Docs', url: 'https://docs.net', active: true }],
                history: [{ id: 'h1', q: 'old' }],
                incognito: false,
            },
            jobs: { j1: { id: 'j1', status: 'applied', title: 'Hunt slime', payout: 50 } },
        },
        workModel: {
            signedIn: true, portalName: 'ISS Dawn',
            badge: { id: 'alice', name: 'Alice', role: 'Pilot', org: 'ISS Dawn', clearance: 'L3' },
            memos: [], tasks: [], shifts: [], directory: [],
            kpis: { display: { openTasks: '—', unreadMemos: '—', clearance: 'L3' } },
        },
        weatherModel: {
            today: '2026-05-12', units: 'C', location: 'Deck A', area: 'Deck A', areas: ['Deck A', 'Deck B'],
            current: { cond: 'sunny', icon: '☀️', label: 'Clear', f: 68, hi: 70, lo: 60 },
            week: [{ date: '2026-05-12', day: 'Tuesday', today: true, cond: 'sunny', icon: '☀️', label: 'Clear', hi: 70, lo: 60 }],
        },
        photoRoll: [{ id: 'ph1', img: 'ph1', caption: 'Star', by: 'alice' }],
    });

    // Variants rendered on screens & unset-date calendar has no " ?".
    assert.ok(screenHtml(html, 'news').includes('data-variant="terminal"'));
    assert.ok(screenHtml(html, 'social').includes('data-variant="microblog"'));
    assert.ok(screenHtml(html, 'jobs').includes('data-variant="guild-bounty"'));
    assert.ok(screenHtml(html, 'work').includes('data-variant="ship-console"'));
    assert.ok(!screenHtml(html, 'calendar').includes(' ?'));

    const r = runVm(html);

    // activeCall restored on init (1 AI turn used -> 11 turns left).
    const cs = r.root.querySelector('.qt-callscreen');
    assert.equal(cs.dataset.state, 'live');
    assert.ok(cs.querySelector('[data-cs-turns]').textContent.includes('11'));
    const csClose = cs.querySelector('[data-act="cs-close"]');
    assert.equal(csClose.click(), null, 'cs-close is inside hidden [data-cs-extra] while live');
    csClose.fire('click');
    assert.equal(cs.dataset.state, 'off');
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callEnd' && m.callId === 'lc_rest'), 'cs-close sends callEnd for live call');

    // Draft debounce & focusout.
    const inp = r.root.querySelector('.qt-input-real');
    inp.value = 'Drafting';
    inp.fire('input');
    r.advance(460);
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'draft' && m.draft === 'Drafting'));
    inp.value = 'Drafting 2';
    inp.fire('focusout');
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'draft' && m.draft === 'Drafting 2'));

    // saveUnknown contact flow.
    const pad = r.root.querySelector('[data-qp-dir]');
    for (const k of ['5', '5', '5', '9']) pad.querySelector(`[data-act="key"][data-k="${k}"]`).click();
    pad.querySelector('[data-act="key-back"]').click();
    assert.equal(pad.querySelector('[data-num]').textContent, '555');
    pad.querySelector('[data-act="keypad-save"]').click();
    const nForm = r.root.querySelector('[data-screen="contact-new"] [data-contact-form]');
    assert.equal(nForm.querySelector('[data-new-number]').value, '555');
    nForm.querySelector('[data-act="contact-save"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'contact' && m.op === 'saveUnknown' && m.patch.number === '555'));

    // Mail compose with Send & Ask AI reply.
    r.root.querySelector('[data-act="mail-compose"]').click();
    const mf = r.root.querySelector('[data-mail-form]');
    mf.querySelector('[data-mf="to"]').value = 'bob';
    mf.querySelector('[data-mf="subject"]').value = 'Hi';
    mf.querySelector('[data-mf="body"]').value = 'Checking in';
    mf.querySelector('[data-act="mail-send"][data-ai="1"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'mail' && m.op === 'send' && m.requestReply === true));

    // News comment & AI follow-up.
    const n0 = r.root.querySelector('[data-screen="news-0"]');
    n0.querySelector('[data-news-cinput]').value = 'Great piece';
    n0.querySelector('[data-act="news-comment"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'news' && m.op === 'comment' && m.text === 'Great piece'));
    n0.querySelector('[data-act="news-ai"][data-op="aiFollowup"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'news' && m.op === 'aiFollowup'));

    // Social dblclick event & ··· menu (own vs non-own).
    const minePost = r.root.querySelector('.qs-post[data-post-id="s_mine"]');
    const bobPost = r.root.querySelector('.qs-post[data-post-id="s_bob"]');
    bobPost.querySelector('[data-act="dbl"]').fire('dblclick');
    assert.ok(bobPost.querySelector('[data-act="like"]').classList.contains('is-on'));
    minePost.querySelector('[data-act="social-menu"]').click();
    let sm = r.root.querySelector('.qt-msgmenu');
    assert.ok(sm.querySelector('[data-sop="delete"]') && !sm.querySelector('[data-sop="report"]'));
    sm.querySelector('[data-sop="delete"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'social' && m.op === 'deleteOwnPost' && m.id === 's_mine'));
    bobPost.querySelector('[data-act="social-menu"]').click();
    sm = r.root.querySelector('.qt-msgmenu');
    assert.ok(sm.querySelector('[data-sop="mute"]') && sm.querySelector('[data-sop="report"]') && !sm.querySelector('[data-sop="delete"]'));
    sm.querySelector('[data-sop="mute"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'social' && m.op === 'muteAuthor' && m.cid === 'bob'));

    // Forum nested reply with anonHandle.
    const ft = r.root.querySelector('[data-screen="forum-t-0"]');
    ft.querySelector('[data-act="forum-reply-to"]').click();
    ft.querySelector('[data-fr="text"]').value = 'Secret tip';
    ft.querySelector('[data-fr="anonHandle"]').value = 'throwaway9';
    ft.querySelector('[data-act="forum-reply"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'forum' && m.op === 'reply' && m.parentId === 'fc1' && m.anonHandle === 'throwaway9'));

    // Jobs status progression & remove.
    const j0 = r.root.querySelector('[data-screen="jobs-0"]');
    j0.querySelector('[data-act="job-status"][data-status="paid"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'job' && m.op === 'status' && m.status === 'paid' && m.id === 'j1'));
    j0.querySelector('[data-act="job-status"][data-op="remove"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'job' && m.op === 'remove' && m.id === 'j1'));

    // Browser AI search, tabs, bookmark, aiRead, clear history.
    const br = r.root.querySelector('[data-screen="browser"]');
    br.querySelector('[data-search]').value = 'nebula';
    br.querySelector('[data-act="br-search-ai"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'browser' && m.op === 'search' && m.useAi === true));
    br.querySelector('[data-act="br-tab-open"]').click();
    br.querySelector('[data-act="br-tab-select"]').click();
    r.root.querySelector('[data-act="br-bookmark"]').click();
    r.root.querySelector('[data-act="br-ai-read"]').click();
    br.querySelector('[data-act="br-tab-close"]').click();
    br.querySelector('[data-act="br-clear-history"]').click();
    for (const op of ['tabOpen', 'tabSelect', 'bookmark', 'aiRead', 'tabClose', 'clearHistory']) {
        assert.ok(r.phxMsgs().some(m => m.phx === 'browser' && m.op === op), `missing browser op ${op}`);
    }

    // Work add task & shift.
    const wtf = r.root.querySelector('[data-work-task-form]');
    wtf.querySelector('[data-wt="title"]').value = 'Check hull';
    wtf.querySelector('[data-act="work-task-add"]').click();
    const wsf = r.root.querySelector('[data-work-shift-form]');
    wsf.querySelector('[data-ws="title"]').value = 'Bridge';
    wsf.querySelector('[data-act="work-shift-add"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'work' && m.op === 'addTask' && m.title === 'Check hull'));
    assert.ok(r.phxMsgs().some(m => m.phx === 'work' && m.op === 'addShift' && m.title === 'Bridge'));

    // Notes checklist add/toggle/del, focusout save, lock (clears PIN), restore/purge.
    const nw = r.root.querySelector('[data-note-wrap][data-note-id="nt1"]');
    nw.querySelector('[data-chk-new]').value = 'Pack gear';
    nw.querySelector('[data-act="note-chk-add"]').click();
    assert.equal(nw.querySelectorAll('.qn-chk').length, 1);
    nw.querySelector('[data-act="note-chk-toggle"]').click();
    nw.querySelector('[data-act="note-chk-del"]').click();
    assert.equal(nw.querySelectorAll('.qn-chk').length, 0);
    nw.querySelector('[data-note-title]').value = 'Todo 2';
    nw.querySelector('[data-note-title]').fire('focusout');
    nw.querySelector('[data-note-setpin]').value = '7777';
    nw.querySelector('[data-act="note-lock"]').click();
    assert.equal(nw.querySelector('[data-note-setpin]').value, '');
    r.root.querySelector('[data-act="note-restore"]').click();
    r.root.querySelector('[data-act="note-purge"]').click();
    for (const op of ['toggleCheck', 'save', 'lock', 'restore', 'purge']) {
        assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === op), `missing note op ${op}`);
    }

    // Weather area switcher.
    const wxSel = r.root.querySelector('[data-wx-area]');
    wxSel.value = 'Deck B';
    wxSel.fire('change');
    assert.ok(r.phxMsgs().some(m => m.phx === 'weather' && m.op === 'setArea' && m.area === 'Deck B'));

    // Photo viewer actions: fav, wallpaper (night), avatar, caption, hide, delete.
    r.root.querySelector('[data-pane="gallery-lib"] .qg-cell').click();
    const v = r.root.querySelector('.qg-viewer');
    v.querySelector('[data-vop="fav"]').click();
    v.querySelector('[data-vop="wall"]').click();
    v.querySelectorAll('.qg-vpanel button').find(b => b.textContent === 'Night').click();
    v.querySelector('[data-vop="ava"]').click();
    v.querySelector('[data-vop="cap"]').click();
    v.querySelector('.qg-vpanel input').value = 'New cap';
    v.querySelector('.qg-vpanel button').click();
    v.querySelector('[data-vop="hide"]').click();
    assert.equal(v.list.length, 0, 'viewer close clears v.list');
    assert.equal(v.querySelector('img').hasAttribute('src'), false, 'viewer close removes img src');
    r.root.querySelector('[data-pane="gallery-lib"] .qg-cell').click();
    v.querySelector('[data-vop="del"]').click();
    for (const op of ['favorite', 'setWallpaper', 'setAvatar', 'editCaption', 'hide', 'delete']) {
        assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === op), `missing photo op ${op}`);
    }

    // phxShare from stranger is ignored.
    n0.querySelector('[data-act="share"]').click();
    const sh = r.root.querySelector('[data-share-sheet]');
    r.sendFromStranger({ phxShare: { ok: true, target: 'copy', copyText: 'SPOOF' } });
    assert.equal(sh.hidden, false);
    assert.equal(r.copied.length, 0);

    assertAllPhxTagged(r.phxMsgs());
});

/* ------------------------------------------------------------------ P6B-2A-1 Fixes (T1–T10) */

test('P6B.2A-1 T1: shared-group chip & convoScreens match existing chats and keep full lib.groups membership (H1)', async () => {
    const libGroups = [
        { name: 'Night Crew', members: ['alice', 'bob', 'cara'], vibe: 'banter', desc: 'Keep desc', rules: 'Keep rules' },
        { name: 'Ops Team', members: ['alice', 'bob'], vibe: 'work', desc: 'Ops desc', rules: 'Ops rules' },
        { name: 'Archive Squad', members: ['alice', 'bob', 'cara'], vibe: 'team', desc: 'Arch desc', rules: 'Arch rules' },
    ];
    const e = makeEngine({ groups: libGroups }, { settings: { fillerMode: 'off' } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hey', '');
    const html = e.renderPhone(th, {
        interactive: true,
        history: [
            { ckey: 'G:ARCHIVESQUAD', kind: 'group', members: ['alice', 'bob', 'cara'], title: 'Archive Squad', time: '09:00', lines: [{ sid: 'cara', text: 'Hi', time: '09:00' }] },
        ],
    });
    const r = runVm(html);
    const bobScr = r.root.querySelector('[data-screen="contact-0"]');
    const chips = bobScr.querySelectorAll('.qb-chiprow span');
    const opsChip = chips.find(s => s.textContent.includes('Ops Team'));
    const archChip = chips.find(s => s.textContent.includes('Archive Squad'));
    const nightChip = chips.find(s => s.textContent.includes('Night Crew'));
    assert.equal(opsChip.dataset.go, 'chat', 'current chat uses data-go="chat"');
    assert.equal(archChip.dataset.act, 'openchat', 'existing story group uses openchat');
    assert.equal(archChip.dataset.ckey, 'G:ARCHIVESQUAD');
    assert.equal(nightChip.dataset.act, 'chat-jump-group', 'unstarted lib group uses chat-jump-group');
    assert.deepEqual(nightChip.dataset.members.split(',').sort(), ['alice', 'bob', 'cara']);
    assert.equal(nightChip.dataset.ckey, 'G:NIGHTCREW');
    assert.equal(nightChip.dataset.vibe, 'banter');

    // Clicking the chip posts full members; host compose preserves lib.groups members, desc, and rules.
    nightChip.click();
    const msg = r.phxMsgs().find(m => m.phx === 'chat' && m.op === 'compose' && m.group === 'Night Crew');
    assert.ok(msg);
    assert.deepEqual(msg.members.slice().sort(), ['alice', 'bob', 'cara']);
    const mem = {
        cast: {
            alice: { id: 'alice', name: 'Alice' },
            bob: { id: 'bob', name: 'Bob' },
            cara: { id: 'cara', name: 'Cara' },
        },
        groups: [],
        appState: {},
        deviceState: {},
    };
    let addGroupCalled = false;
    const host = {
        mem: () => mem,
        state: {
            pop: { pov: 'alice', ckey: '', key: null, fresh: '', screen: 'contacts' },
            epoch: 1,
            popRenderSeq: 1,
            memory: { addGroup: () => { addGroupCalled = true; } },
        },
        library: () => ({ groups: libGroups, characters: Object.values(mem.cast) }),
        nameOf: id => mem.cast[id]?.name || id,
        ckeyFor: (pov, ids, grp) => grp ? 'G:' + grp.toUpperCase().replace(/[^A-Z0-9]+/g, '') : 'D:' + [pov, ...ids].sort().join('+'),
        renderPopout: () => {},
        refreshPopout: () => {},
        saveMemory: () => {},
        rebuildEngine: () => {},
        postToPop: () => true,
        isPopoutOpen: () => true,
        shellHost: () => ({ mem: () => mem, state: host.state }),
        settings: () => ({ ai: { enabled: false } }),
    };
    const res = await handleAppMessage(host, msg, { ownerOk: true });
    assert.equal(res && res.handled, true);
    assert.equal(res.result && res.result.ok, true, res.result && res.result.error);
    assert.equal(res.result.existing, true);
    assert.equal(res.result.ckey, 'G:NIGHTCREW');
    assert.equal(addGroupCalled, false, 'existing lib.groups entry is not overwritten via addGroup');
    const merged = mergeStoryGroups(libGroups, mem.groups).find(g => g.name === 'Night Crew');
    assert.deepEqual(merged.members, ['alice', 'bob', 'cara']);
    assert.equal(merged.desc, 'Keep desc');
    assert.equal(merged.rules, 'Keep rules');

    // convoScreens without c.members still emits full g.real from GROUPS.
    const cv = renderChatsListAndConvos({
        ctx: { interactive: true },
        owner: { id: 'alice', handle: 'ali' },
        chats: [{ ckey: 'G:NIGHTCREW', kind: 'group', name: 'Night Crew', lines: [{ sid: 'bob', text: 'Yo' }] }],
        contacts: [],
        groups: e.GROUPS,
        isLocked: false, chatsAccent: '', blockedSet: new Set(),
        appLabel: (_, fb) => fb, ava: () => '<div></div>', charById: id => ({ id, handle: id }),
        vibeLabel: v => v, groupVibes: [], inlineHelpers: {}, appTermFn: (_, __, fb) => fb,
    });
    const cvDoc = createMiniDom();
    cvDoc.body.innerHTML = cv.convoScreens;
    const jBtn = cvDoc.querySelector('[data-act="chat-jump-group"]');
    assert.ok(jBtn);
    assert.deepEqual(jBtn.dataset.members.split(',').sort(), ['alice', 'bob', 'cara']);
    assert.equal(jBtn.dataset.ckey, 'G:NIGHTCREW');
});

test('P6B.2A-1 T2: Camera filters hidden/locked/deleted/purged/hideFromMe/neverFor shots, accept & data-photo-mut (H2, L12, 2A-2 L6)', () => {
    const e = makeEngine({ photoNever: { 'nv-id': ['alice'], 'nv-key': ['alice'], 'nv-asset': ['alice'] } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** [SOCIAL:chatpic]', '');
    const html = e.renderPhone(th, {
        interactive: true,
        interactions: {
            photos: {
                hidden: ['HID_BY_IMG', 'HID_BY_ID'],
                deleted: [{ id: 'DEL_BY_KEY' }],
                purged: ['PURGE_BY_ASSET'],
            },
        },
        photoRoll: [{ id: 'gal1', img: 'gal1', caption: 'Gallery ok', by: 'alice' }],
        photoAlbums: {
            hidden: [{ id: 'alb_hid', img: 'alb_hid_img', key: 'alb_hid_k' }],
            deleted: [{ id: 'alb_del', img: 'alb_del_img' }],
        },
        extraFeeds: {
            camera: [
                { id: 'ok_shot_id', img: 'ok_shot', key: 'ok_k', caption: 'Safe Shot', stamp: 'Day 3' },
                { img: 'f_hid', hidden: true, caption: 'LEAK_1' },
                { img: 'f_uhid', userHidden: true, caption: 'LEAK_2' },
                { img: 'f_lock', locked: true, caption: 'LEAK_3' },
                { img: 'f_del', deleted: true, caption: 'LEAK_4' },
                { img: 'f_purge', purged: true, caption: 'LEAK_5' },
                { img: 'f_hfm', hideFromMe: true, caption: 'LEAK_6' },
                { img: 'hid_by_img', caption: 'LEAK_7' },
                { img: 'x1', id: 'hid_by_id', caption: 'LEAK_8' },
                { img: 'x2', key: 'del_by_key', caption: 'LEAK_9' },
                { img: 'x3', assetId: 'purge_by_asset', caption: 'LEAK_10' },
                { img: 'x4', key: 'ALB_HID_K', caption: 'LEAK_11' },
                { img: 'alb_del_img', caption: 'LEAK_12' },
                { img: 'x5', id: 'nv-id', caption: 'LEAK_13' },
                { img: 'x6', key: 'nv-key', caption: 'LEAK_14' },
                { img: 'x7', assetId: 'nv-asset', caption: 'LEAK_15' },
            ],
            social: [{ id: 'sp1', by: 'bob', text: 'Soc', img: 'socpic' }],
            forum: [{ id: 'fp1', title: 'For', img: 'forpic' }],
            mail: [{ id: 'mp1', from: 'bob', subject: 'Mail', body: 'Hi', img: 'mailpic' }],
            work: [{ id: 'wp1', title: 'Memo', body: 'Hi', img: 'workpic' }],
            notes: [{ id: 'np1', title: 'Note', body: 'Hi', img: 'notepic' }],
        },
        contactsModel: {
            items: [{ id: 'bob', name: 'Bob', publicBio: 'Baker', sharedPhotos: [{ img: 'conpic', by: 'cara', caption: 'Shared' }] }],
        },
    });
    const camSec = screenHtml(html, 'camera');
    assert.ok(camSec.includes('Safe Shot') && camSec.includes('ok_shot'));
    assert.ok(!/LEAK_\d+/.test(camSec), 'no blocked camera shot leaked');
    const doc = createMiniDom();
    doc.body.innerHTML = html;
    const up = doc.querySelector('[data-cam-upload]');
    assert.equal(up.getAttribute('accept'), RASTER_MIMES.join(','));
    assert.ok(up.getAttribute('accept').includes('image/avif') && up.getAttribute('accept').includes('image/bmp'));
    // data-photo-mut="1" ONLY on gallery and camera cells.
    assert.equal(doc.querySelector('[data-screen="gallery"] .qg-cell').dataset.photoMut, '1');
    assert.equal(doc.querySelector('[data-screen="camera"] .qc-view').dataset.photoMut, '1');
    assert.equal(doc.querySelector('[data-screen="camera"] .qc-thumb').dataset.photoMut, '1');
    assert.equal(doc.querySelector('[data-screen="camera"] .qc-view').dataset.photoId, 'ok_shot_id');
    assert.equal(doc.querySelector('[data-screen="camera"] .qc-view').dataset.photoImg, 'ok_shot');
    for (const scr of ['chat', 'social-u-0', 'forum', 'forum-t-0', 'mail-0', 'work', 'notes-0', 'contact-0']) {
        const el = doc.querySelector(`[data-screen="${scr}"] [data-photo-mut]`);
        assert.equal(el, null, `unexpected data-photo-mut on ${scr}`);
    }
    // N3: shared photo uses p.by ('cara') rather than c.id ('bob').
    const cThumb = doc.querySelector('[data-screen="contact-0"] .qco-pthumb');
    assert.ok(cThumb && cThumb.getAttribute('src').includes('cara__photo__conpic'));
});

test('P6B.2A-1 T3: hidden photos omitted pre-unlock/inline/snooping/locked; album & visiblePhotosFor filters (H3, M4, L5)', () => {
    const e = makeEngine({ photoNever: { 'nv-key': ['alice'], 'nv-mail': ['alice'] } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const baseAlbums = {
        hidden: [{ id: 'h1', img: 'h1', hidden: true, caption: 'TOP_HIDDEN_CAP' }, { id: 'hd', img: 'hd', hidden: true, deleted: true, caption: 'HID_AND_DEL' }],
        deleted: [{ id: 'd1', img: 'd1', deleted: true, caption: 'DEL_CAP' }, { id: 'dh', img: 'dh', deleted: true, hidden: true, caption: 'DEL_AND_HID' }],
        counts: { hidden: 2 },
        hiddenHasPasscode: true,
        people: [{ id: 'bob', label: 'Bob', items: [
            { id: 'ok1', img: 'ok1', caption: 'OK_P' },
            { id: 'lk1', img: 'lk1', locked: true, caption: 'BAD_LOCK' },
            { id: 'pg1', img: 'pg1', purged: true, caption: 'BAD_PURGE' },
            { id: 'hfm1', img: 'hfm1', hideFromMe: true, caption: 'BAD_HFM' },
            { id: 'ps1', img: 'ps1', caption: 'BAD_PSET' },
            { id: 'ds1', img: 'ds1', caption: 'BAD_DSET' },
            { id: 'hs1', img: 'hs1', caption: 'BAD_HSET' },
            { id: 'nk1', img: 'nk1', key: 'nv-key', caption: 'BAD_NVKEY' },
        ] }],
        events: [{ id: 'ev1', label: 'Gala', items: [
            { id: 'ok1', img: 'ok1', caption: 'OK_E' },
            { id: 'lk1', img: 'lk1', locked: true, caption: 'BAD_ELOCK' },
            { id: 'hfm2', img: 'hfm2', hideFromMe: true, caption: 'BAD_EHFM' },
        ] }],
    };
    const pInter = { photos: { hidden: ['hs1'], deleted: [{ id: 'ds1' }], purged: ['ps1'] } };

    // Inline, snooping, and non-passcode locked omit the Hidden album gate, count, and metadata completely.
    for (const [label, extra] of [
        ['inline', { interactive: false, deviceState: { passcode: '1234' } }],
        ['snooping', { interactive: true, snooping: true, deviceState: { passcode: '1234' } }],
        ['locked-no-pass', { interactive: true, deviceState: { locked: true } }],
    ]) {
        const h = e.renderPhone(th, { ...extra, photoRoll: [{ id: 'ok1', img: 'ok1' }], photoAlbums: { ...baseAlbums, hiddenUnlocked: true }, interactions: pInter });
        const g = screenHtml(h, 'gallery');
        assert.ok(!g.includes('data-hidden-photos') && !g.includes('data-pass-hash'), `${label}: no hidden attrs`);
        assert.ok(!g.includes('data-albsec="hidden"') && !g.includes('data-album="hidden"'), `${label}: no hidden gate/card`);
        assert.ok(!g.includes('TOP_HIDDEN_CAP') && !g.includes('DEL_AND_HID'), `${label}: no hidden metadata`);
        if (label === 'snooping') assert.ok(!g.includes('data-albsec="deleted"') && !g.includes('DEL_CAP'), 'snooping omits deleted album');
    }

    // Pre-unlock with host-style empty hidden: [] + counts.hidden: 3.
    const pre = e.renderPhone(th, {
        interactive: true,
        photoRoll: [{ id: 'ok1', img: 'ok1', caption: 'OK' }],
        photoAlbums: { ...baseAlbums, hidden: [], hiddenUnlocked: false, counts: { hidden: 3 } },
        interactions: pInter,
    });
    const preG = screenHtml(pre, 'gallery');
    assert.ok(preG.includes('data-albsec="hidden"') && preG.includes('data-hidden-has-pass="1"') && preG.includes('<small>3</small>'));
    assert.ok(!preG.includes('data-hidden-photos') && !preG.includes('data-pass-hash'));
    assert.ok(!preG.includes('DEL_AND_HID'), 'deleted album excludes hidden item while locked');
    for (const bad of ['BAD_LOCK', 'BAD_PURGE', 'BAD_HFM', 'BAD_PSET', 'BAD_DSET', 'BAD_HSET', 'BAD_NVKEY', 'BAD_ELOCK', 'BAD_EHFM']) {
        assert.ok(!preG.includes(bad), `people/events leaked ${bad}`);
    }

    // Unlocked (hiddenUnlocked: true) renders safe hidden cells (excluding deleted), Lock button, and hidden gate.
    const unl = e.renderPhone(th, {
        interactive: true,
        openPhoto: 'ok_id_only',
        photoRoll: [{ id: 'ok_id_only', img: 'ok_img', caption: 'OK' }],
        photoAlbums: { ...baseAlbums, hiddenUnlocked: true },
        interactions: pInter,
    });
    const uDoc = createMiniDom();
    uDoc.body.innerHTML = unl;
    const hSec = uDoc.querySelector('[data-albsec="hidden"]');
    assert.equal(hSec.dataset.hiddenUnlocked, '1');
    assert.equal(hSec.hasAttribute('data-hidden-photos'), false);
    assert.equal(hSec.hasAttribute('data-pass-hash'), false);
    assert.equal(hSec.querySelector('[data-hidden-gate]').hidden, true);
    assert.equal(hSec.querySelector('[data-act="photo-lock-hidden"]').hidden, false);
    assert.equal(hSec.querySelector('[data-hidden-grid]').hidden, false);
    assert.equal(hSec.querySelectorAll('[data-hidden-grid] .qg-cell').length, 1);
    assert.ok(!screenHtml(unl, 'gallery').includes('HID_AND_DEL'));
    assert.ok(uDoc.querySelector('[data-pane="gallery-lib"] [data-autoview="1"]'), 'data-autoview matches d.id');

    // Legacy gallery branch (no photoRoll / photoAlbums) honors flags, sets, and isNeverFor.
    const leg = e.renderPhone(th, {
        interactive: false,
        interactions: pInter,
        extraFeeds: {
            gallery: [
                { img: 'leg_ok', caption: 'LEG_OK' },
                { img: 'leg_hfm', hideFromMe: true, caption: 'LEG_BAD1' },
                { img: 'hs1', caption: 'LEG_BAD2' },
                { img: 'nv-key', caption: 'LEG_BAD3' },
            ],
        },
    });
    const legG = screenHtml(leg, 'gallery');
    assert.ok(legG.includes('LEG_OK') && !legG.includes('LEG_BAD'));

    // visiblePhotosFor honors flags, sets, and { publicOnly: true }.
    const vCtx = {
        interactions: pInter,
        photoRoll: [
            { id: 'pub', img: 'pub', exif: { share: 'public' } },
            { id: 'fri', img: 'fri', exif: { share: 'friends' } },
            { id: 'prv', img: 'prv', exif: { share: 'private' } },
            { id: 'uns', img: 'uns' },
            { id: 'hfm', img: 'hfm', hideFromMe: true, exif: { share: 'public' } },
            { id: 'hs1', img: 'hs1', exif: { share: 'public' } },
            { id: 'nk', img: 'nk', key: 'nv-key', exif: { share: 'public' } },
        ],
    };
    const isNv = id => id === 'nv-key';
    assert.deepEqual(visiblePhotosFor(vCtx, 'alice', isNv).map(x => x.id), ['pub', 'fri', 'prv', 'uns']);
    assert.deepEqual(visiblePhotosFor(vCtx, 'alice', isNv, { publicOnly: true }).map(x => x.id), ['pub']);

    // Mail draft data-img strips isNeverFor.
    const mHtml = e.renderPhone(th, {
        interactive: true,
        interactions: { mail: { drafts: [{ id: 'dr1', to: 'bob', subject: 'S', body: 'B', img: 'nv-mail', attachments: [{ kind: 'image', img: 'nv-mail', name: 'nv-mail' }, { kind: 'link', name: 'Doc', url: 'https://ok.com', snippet: 'Hi' }, { kind: 'link', name: 'Bad', url: 'java script:1' }] }] } },
    });
    const mDoc = createMiniDom();
    mDoc.body.innerHTML = mHtml;
    const dr = mDoc.querySelector('[data-pane="mail-drafts"] [data-draft-id="dr1"]');
    assert.equal(dr.dataset.img, '');
    assert.ok(!mHtml.includes('nv-mail'));
    const atts = JSON.parse(dr.dataset.attachments);
    assert.equal(atts.length, 2);
    assert.equal(atts[0].url, 'https://ok.com');
    assert.equal(atts[1].url, '');
});

test('P6B.2A-1 T4: XSS & URL validation hardening + INTERNAL error-handler sweep (H4, M6, M18)', () => {
    const e = makeEngine({
        txtt: { typingMs: '1" onmouseover="alert(1)', interMs: 'NaN', messageMs: 9999999 },
        overlayFiles: { RAIN: 'rain' },
        phoneTheme: { tld: '.com/evil\\x' },
    }, {
        find: (owner, parts) => {
            if (parts[0] === 'profile' && parts[1] === 'avatar') return 'javascript:alert(1)';
            if (parts[0] === 'profile' && parts[1] === 'wallpaper-day') return 'https://x.com/bg.svg';
            if (parts[0] === 'overlay') return 'https://x.com/ov%2esvg';
            return '';
        },
        stAvatar: () => 'javascript:alert(2)',
        stBackground: 'https://x.com/stbg.svg',
    });
    const th = e.parseThread('[[PHONE:ALICE:RAIN:WITH=bob]]\n[TXTT]\n[bob] 10:00** Hi', '');
    th.txBlocks[0].typingMs = '5" onclick="evil()';
    const html = e.renderPhone(th, {
        interactive: true,
        extraFeeds: {
            forum: [
                { id: 'fx1', title: 'ObjLen', comments: { length: '<img src=x onerror=alert(1)>' } },
                { id: 'fx2', title: 'StrLen', comments: 'abcdef' },
            ],
            browser: [{ q: 'test', answer: 'ok' }],
        },
        weatherModel: {
            today: '2026-05-12', units: 'C', location: 'Port',
            current: { cond: 'sunny', f: 68, hi: 70, lo: 60 },
            wind: { kph: '<img src=x onerror=1>', mph: '<b>2</b>', gustKph: '<script>3</script>', gustMph: 'bad', dir: 'N' },
            week: [{ date: '2026-05-12', today: true, cond: 'sunny', hi: 70, lo: 60 }],
        },
    });
    assert.ok(!html.includes('<img src=x') && !html.includes('onerror=alert') && !html.includes('onmouseover=') && !html.includes('onclick='));
    assert.ok(!html.includes('javascript:alert') && !html.includes('bg.svg') && !html.includes('stbg.svg') && !html.includes('ov%2esvg'));
    assert.ok(html.includes('data-typing-ms="1800"') && html.includes('data-inter-message-ms="2200"') && html.includes('data-message-ms="600000"'));
    const fSec = screenHtml(html, 'forum');
    assert.ok(fSec.includes('💬 0') && !fSec.includes('💬 6'));
    const wxSec = screenHtml(html, 'weather');
    assert.ok(wxSec.includes('<b>— N</b>') && wxSec.includes('Gusts —'));
    assert.ok(screenHtml(html, 'browser').includes('<small>.com</small>'));

    // shareAttrs, safeDisplayUrl, safeImgSrc.
    const longData = 'data:image/png;base64,' + 'A'.repeat(200);
    for (const bad of ['java\tscript:alert(1)', '//evil.com/a.png', 'https://x.com/\\a.png', 'blob:http://localhost/1', 'ftp://x.com/a.png', 'data:image/png;utf8,abc', longData, '/thumbnail?file=x.svg&type=avatar', 'https://x.com/a%2esvg']) {
        const attr = shareAttrs({ title: 'T', img: bad });
        assert.ok(attr.includes('&quot;img&quot;:&quot;&quot;'), `shareAttrs must clear ${bad.slice(0, 30)}`);
    }
    assert.ok(shareAttrs({ title: 'T', img: 'data:image/png;base64,AA==' }).includes('data:image/png;base64,AA=='));
    for (const bad of ['java script:alert(1)', 'java\tscript:1', '//evil.com', 'https://x.com\\a', 'blob:http://x/1', 'ftp://x.com', 'view-source:https://x.com', 'about:blank', 'ht tps://x.com']) {
        assert.equal(safeDisplayUrl(bad), '', `safeDisplayUrl must reject ${bad}`);
    }
    assert.equal(safeDisplayUrl('https://example.com/a:b'), 'https://example.com/a:b');
    for (const bad of ['data:image/png;utf8,AA', '/thumbnail?file=x.svg&type=avatar', 'https://x.com/a%2esvg', 'https://x.com/a%252esvg', 'https://x.com/a.%73vg', 'java script:1']) {
        assert.equal(safeImgSrc(bad), '', `safeImgSrc must reject ${bad}`);
    }

    // M18: INTERNAL srcdoc sweeps already-failed IMG, checks tagName, and clears dataset.fb before assigning src.
    const intDoc = e.buildSrcdoc('INTERNAL', '<img src="bad.png" data-fb="ok.png">', 'f1');
    const scMatch = /<script>([\s\S]*?)<\/script>/.exec(intDoc);
    assert.ok(scMatch);
    let fbWhenSrcSet = 'unset';
    const brokenImg = {
        tagName: 'IMG', complete: true, naturalWidth: 0, dataset: { fb: 'ok.png' }, style: {},
        set src(v) { fbWhenSrcSet = this.dataset.fb; this._src = v; },
        get src() { return this._src; },
    };
    const nonImg = { tagName: 'DIV', dataset: { fallbackHide: '1' }, style: {} };
    let errCb = null;
    vm.runInNewContext(scMatch[1], {
        document: {
            addEventListener(t, fn) { if (t === 'error') errCb = fn; },
            getElementsByTagName() { return [brokenImg]; },
            body: { scrollHeight: 100 },
        },
        parent: { postMessage() {} },
    });
    assert.equal(brokenImg.src, 'ok.png');
    assert.equal(fbWhenSrcSet, '', 'dataset.fb cleared before assigning src');
    errCb({ target: nonImg });
    assert.equal(nonImg.style.display, undefined, 'non-IMG ignored');
});

test('P6B.2A-1 T5: photoNever scrubs [SHARE:] data-raw and [QUOTE:]-prefixed [SHARE:]/[SOCIAL:] for all chat members (H5)', () => {
    const e = makeEngine({ photoNever: { 'FORBIDDEN-PIC': ['bob'] } });
    const makeScript = pov => [
        `[[PHONE:${pov}:WITH=${pov === 'ALICE' ? 'bob' : 'alice'}]]`,
        '[alice] 10:00** [SHARE:news|Title|Snip|https://x.com|forbidden-pic|Daily]',
        '[alice] 10:01** [QUOTE:Bob|Look] [SHARE:news|Title2|Snip|https://x.com|forbidden-pic|Daily]',
        '[alice] 10:02** [QUOTE:Bob|Show] [SOCIAL:forbidden-pic]',
        '[alice] 10:03** [SOCIAL:forbidden-pic]',
    ].join('\n');
    for (const pov of ['ALICE', 'BOB']) {
        const th = e.parseThread(makeScript(pov), '');
        const html = e.renderPhone(th, {
            interactive: true,
            prior: [{ sid: 'alice', time: '09:00', text: '[QUOTE:Bob|Old] [SOCIAL:forbidden-pic]' }],
        });
        assert.ok(!html.toLowerCase().includes('forbidden-pic'), `${pov} leaked forbidden-pic`);
        const doc = createMiniDom();
        doc.body.innerHTML = html;
        const bub = doc.querySelector('[data-screen="chat"] .qt-bubble[data-raw]');
        assert.equal(bub.dataset.msgKey, messageReactionKey(th.ckey, { who: bub.dataset.who, time: bub.dataset.time, raw: bub.dataset.raw }));
    }
    // Convo screen isolation: Alice viewing Bob's DM still allows forbidden-pic in Alice+Cara convo (neither is bob),
    // and blocks it in Alice+Bob+Cara group convo.
    const thA = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const hA = e.renderPhone(thA, {
        interactive: false,
        history: [
            { ckey: 'D:alice+cara', kind: 'dm', members: ['alice', 'cara'], title: 'Cara', lines: [{ sid: 'alice', text: '[QUOTE:Cara|x] [SOCIAL:forbidden-pic]' }] },
            { ckey: 'G:NIGHTCREW', kind: 'group', members: ['alice', 'bob', 'cara'], title: 'Night Crew', lines: [{ sid: 'alice', text: '[QUOTE:Cara|x] [SOCIAL:forbidden-pic]' }] },
        ],
    });
    assert.ok(screenHtml(hA, 'convo-1').includes('forbidden-pic'), 'allowed in Alice+Cara convo');
    assert.ok(!screenHtml(hA, 'convo-2').includes('forbidden-pic'), 'blocked in group containing bob');
});

test('P6B.2A-1 T6: publicBio spoiler scrubbing, unknown cast, mystery fields & secret/falsy networks (M1, M2, M12)', () => {
    const e = makeEngine({
        characters: [
            { id: 'alice', name: 'Alice', handle: 'ali', rel: { bob: 'friend', dropme: 'friend', mystnum: 'friend', mysthide: 'friend' }, nick: { stranger: 'StrNick' }, num: { stranger: false, mystnum: true, mysthide: true }, networks: { guild: true, cabal: true, offnet: false } },
            { id: 'bob', name: 'Bob', handle: 'bobby', publicBio: 'RAW_SPOILER_BIO', number: '555-0101', networks: { guild: true } },
            { id: 'dropme', name: 'DroppedByCm', handle: 'drop', publicBio: 'Nope' },
            { id: 'stranger', name: 'StrangerSam', handle: 'ssam', number: '555-9999', email: 'sam@x.com' },
            { id: 'mystnum', name: 'Masked', handle: 'masked', kind: 'mystery', mystery: { revealed: false }, publicBio: 'M_BIO', number: '555-7777', birthday: '1999-01-01', role: 'M_ROLE', address: 'M_ADDR', email: 'm@secret.com', networks: { guild: true } },
            { id: 'mysthide', name: 'HiddenMyst', handle: 'hm', kind: 'mystery', mystery: { revealed: false, hideFromMe: true } },
            { id: 'cabalonly', name: 'CabalOnly', handle: 'cab', networks: { cabal: true } },
            { id: 'offonly', name: 'OffOnly', handle: 'off', networks: { offnet: true } },
            { id: 'falsemem', name: 'FalseMem', handle: 'fm', networks: { guild: false } },
        ],
        networks: [
            { id: 'guild', name: 'Watchers' },
            { id: 'cabal', name: 'ShadowCabal', vibe: 'secret' },
            { id: 'offnet', name: 'OffNet' },
        ],
    }, { settings: { fillerMode: 'canned' }, hasSpoiler: t => String(t).includes('SPOIL_TOK') });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const html = e.renderPhone(th, {
        interactive: true,
        contactsModel: {
            items: [
                { id: 'bob', name: 'Bob', publicBio: '', number: '', email: 'bob@x.com' },
                { id: 'stranger', name: 'StrangerSam', savedAs: 'StrNick', number: '555-9999', email: 'sam@x.com' },
            ],
        },
        interactions: { contacts: {} },
    });
    const coList = screenHtml(html, 'contacts');
    const co0 = screenHtml(html, 'contact-0');
    const co1 = screenHtml(html, 'contact-1');
    const allCo = coList + co0 + co1;
    assert.ok(!allCo.includes('RAW_SPOILER_BIO'), 'blanked mod.publicBio is not resurrected');
    assert.ok(!allCo.includes('555-0101'), 'blanked mod.number is not resurrected');
    assert.ok(!allCo.includes('DroppedByCm'), 'contact omitted by contactsModel is dropped');
    assert.ok(!allCo.includes('StrangerSam') && !allCo.includes('StrNick') && !allCo.includes('555-9999'), 'stranger with num=false excluded');
    assert.ok(!allCo.includes('HiddenMyst'), 'mystery.hideFromMe excluded');
    assert.ok(allCo.includes('masked'), 'unrevealed mystery with hasNum remains listed');
    for (const leak of ['M_BIO', '555-7777', '1999-01-01', 'M_ROLE', 'M_ADDR', 'm@secret.com']) {
        assert.ok(!allCo.includes(leak), `mystery raw field leaked: ${leak}`);
    }
    assert.ok(!screenHtml(html, 'chats').includes('masked'), 'no canned filler DM for unrevealed mystery');
    const socPpl = screenHtml(html, 'social');
    assert.ok(!socPpl.includes('CabalOnly') && !socPpl.includes('OffOnly') && !socPpl.includes('FalseMem') && !socPpl.includes('ShadowCabal'));
    // Direct renderContactsScreens also preserves explicit empty x.publicBio.
    const dir = renderContactsScreens({
        ctx: { interactive: false }, story: {}, owner: { id: 'alice', name: 'Alice', handle: 'ali' },
        chats: [], contacts: [{ c: { id: 'bob', name: 'Bob', handle: 'b', publicBio: 'RAW_BIO' }, name: 'Bob', publicBio: '', chatIdx: -1 }],
        contactsAccent: '', blockedSet: new Set(), allApps: [], appLabel: (_, fb) => fb, ava: () => '', avatarUrl: () => '', photoUrl: () => '', isNeverFor: () => false,
    });
    assert.ok(!dir.detailScreens.includes('RAW_BIO'));
});

test('P6B.2A-1 T7: hideFromMe/hidden filtering with data-go alignment, hotlines, stableItemId parity & notesModel forwarding (M3, M5, L6, 1A §4)', () => {
    const rawMail = { from: 'bob', subject: 'KeepMail', body: 'Hello', img: 'nv-img' };
    const rawNews = { title: 'KeepNews', body: 'Read [SOCIAL:nv-img]' };
    const rawForum = { title: 'KeepForum', body: 'Talk', img: 'nv-img', comments: [{ by: 'bob', text: 'OK_COM' }, { by: 'bob', text: 'HID_COM', hideFromMe: true }] };
    const rawSocial = { by: 'bob', text: 'KeepSocial', img: 'nv-img' };
    const rawJob = { title: 'KeepJob', body: 'Work', img: 'nv-img' };
    const rawWork = { title: 'KeepWork', body: 'Memo', img: 'nv-img' };
    const expectedMailId = stableItemId('mail', rawMail);
    const expectedNewsId = stableItemId('news', rawNews);
    const expectedForumId = stableItemId('forum', rawForum);
    const expectedSocialId = stableItemId('social', rawSocial);
    const expectedJobId = stableItemId('job', rawJob);
    const expectedWorkId = stableItemId('work', rawWork);
    const legNote = { title: 'LegacyNote', body: 'LegacyBody' };
    const legId = `nt_${legacyNoteKey(legNote)}`;

    const e = makeEngine({
        photoNever: { 'nv-img': ['alice'] },
        apps: [...ALL_APPS, { id: 'misc', type: 'other', label: 'Misc', icon: '📦', color: '#666' }],
        hotlines: [
            { id: 'h_ok', number: '411', label: 'OK_HL' },
            { id: 'h_unl', number: '511', label: 'UNLISTED_HL', unlisted: true, discovered: false },
            { id: 'h_dis', number: '611', label: 'DISABLED_HL', enabled: false },
            { id: 'h_hfm', number: '711', label: 'HFM_HL', hideFromMe: true, discovered: true },
        ],
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi\n[NOTE:INLINE_BLOCKED_NOTE]', '');
    const blockedInlineId = `nt_${legacyNoteKey('INLINE_BLOCKED_NOTE')}`;
    const html = e.renderPhone(th, {
        interactive: true,
        homeLayout: { widgets: ['pinned-note'] },
        blockedNoteIds: [blockedInlineId],
        extraFeeds: {
            mail: [rawMail, { id: 'm_drop', from: 'bob', subject: 'DROP_MAIL', body: 'x' }, { id: 'm_hid', from: 'bob', subject: 'HID_MAIL', hideFromMe: true }],
            news: [rawNews, { id: 'n_hid', title: 'HID_NEWS', hidden: true }],
            forum: [rawForum, { id: 'f_hid', title: 'HID_FORUM', hideFromMe: true }],
            social: [rawSocial, { id: 's_hid', by: 'bob', text: 'HID_SOC', hideFromMe: true }, { id: 's_gh', by: 'ghost', text: 'GHOST_SOC' }],
            jobs: [rawJob, { id: 'j_hid', title: 'HID_JOB', hidden: true }],
            browser: [{ q: 'KeepQ', answer: 'A' }, { q: 'HID_Q', hideFromMe: true }],
            work: [rawWork, { id: 'w_hid', title: 'HID_WORK', hideFromMe: true }],
            notes: [legNote, { id: 'nt_hid', title: 'HID_NOTE', hideFromMe: true }, { id: 'nt_del', title: 'DEL_NOTE', deletedAt: 123 }],
            calendar: [
                { id: 'c_ok', title: 'KeepCal', date: '2026-05-20' },
                { id: 'c_lk', title: 'LOCK_CAL', date: '2026-05-20', locked: true },
                { id: 'c_own', title: 'OTHER_CAL', date: '2026-05-20', owner: 'bob' },
                { id: 'c_hid', title: 'HID_CAL', date: '2026-05-20', hideFromMe: true },
            ],
            misc: [{ title: 'KeepMisc' }, { title: 'HID_MISC', hideFromMe: true }],
        },
        mailModel: {
            items: [{ id: expectedMailId, from: 'bob', subject: 'KeepMail', body: 'Hello', img: '', attachments: [], read: false, starred: true, folder: 'inbox' }],
        },
        notesModel: {
            items: [{ id: legId, title: 'LegacyNote', body: 'LegacyBody' }],
            deleted: [{ id: blockedInlineId, title: 'INLINE_BLOCKED_NOTE', body: 'INLINE_BLOCKED_NOTE' }],
        },
        socialStories: [
            { id: 'st_hid', by: 'bob', text: 'HID_STORY', hideFromMe: true },
            { id: 'st_gh', by: 'ghost', text: 'GHOST_STORY' },
        ],
    });
    // Raw object not mutated by asObj/liftPhoto.
    assert.equal(rawNews.body, 'Read [SOCIAL:nv-img]');
    assert.equal(rawNews.img, undefined);
    for (const leak of ['HID_MAIL', 'HID_NEWS', 'HID_FORUM', 'HID_COM', 'HID_SOC', 'GHOST_SOC', 'HID_JOB', 'HID_Q', 'HID_WORK', 'HID_NOTE', 'DEL_NOTE', 'LOCK_CAL', 'OTHER_CAL', 'HID_CAL', 'HID_MISC', 'HID_STORY', 'GHOST_STORY', 'UNLISTED_HL', 'DISABLED_HL', 'HFM_HL']) {
        assert.ok(!html.includes(leak), `leaked hidden item: ${leak}`);
    }
    assert.ok(!screenHtml(html, 'mail').includes('DROP_MAIL'), 'mailModel-dropped email omitted from Mail');
    assert.ok(screenHtml(html, 'phone').includes('OK_HL'));
    assert.ok(!screenHtml(html, 'apps').includes('INLINE_BLOCKED_NOTE'), 'notesModel/blockedNoteIds forwarded to renderHomeScreen');
    const doc = createMiniDom();
    doc.body.innerHTML = html;
    const sIdx = JSON.parse(doc.querySelector('[data-search-index]').dataset.searchIndex);
    assert.ok(!sIdx.some(x => String(x.title).includes('INLINE_BLOCKED_NOTE')), 'blocked inline note omitted from search index');

    // data-go indices preserved (reversed: hidden items sit at lower indices).
    assert.equal(doc.querySelector(`[data-mail-id="${expectedMailId}"]`).dataset.go, 'mail-2');
    assert.equal(doc.querySelector(`[data-mail-id="${expectedMailId}"] [data-act="mail-star"]`).getAttribute('aria-pressed'), 'true');
    assert.equal(sIdx.find(x => x.title === 'KeepMail').go, 'mail-2');
    assert.equal(doc.querySelector('[data-pane="news-all"] [data-fitem]').dataset.go, 'news-1');
    assert.equal(sIdx.find(x => x.title === 'KeepNews').go, 'news-1');
    assert.equal(doc.querySelector('[data-pane="forum-home"] .qf-post').dataset.go, 'forum-t-1');
    assert.equal(sIdx.find(x => x.title === 'KeepForum').go, 'forum-t-1');
    assert.equal(doc.querySelector('[data-screen="news-1"] [data-act="news-save"]').dataset.id, expectedNewsId);
    assert.equal(doc.querySelector('[data-screen="forum-t-1"] [data-vote-box]').dataset.voteBox, expectedForumId);
    assert.equal(doc.querySelector('[data-pane="social-feed"] .qs-post').dataset.postId, expectedSocialId);
    assert.equal(doc.querySelector('[data-screen="jobs-1"] [data-act="job-status"]').dataset.id, expectedJobId);
    assert.equal(doc.querySelector('[data-screen="work"] [data-work-id]').dataset.workId, expectedWorkId);
    // Legacy note deduped (1 card, not 2).
    assert.equal(doc.querySelectorAll('[data-pane="notes-all"] .qn-card').length, 1);
    assert.equal(doc.querySelector('[data-pane="notes-all"] .qn-card').dataset.noteCard, legId);
});

test('P6B.2A-1 T8: fuzz null/non-object entries across M7 arrays, [APP:constructor|x] & own-__proto__ (M7, M13)', () => {
    const protoNote = JSON.parse('{"id":"pn1","title":"Proto","body":"ok","__proto__":{"polluted":true}}');
    const protoPost = JSON.parse('{"id":"pp1","title":"ProtoP","__proto__":{"polluted":true}}');
    const e = makeEngine({
        groups: [null, 'bad', { name: 'T', members: ['alice', '@constructor', null] }],
        networks: [null, 42, { id: 'constructor', name: 'Bad' }],
        forumBoards: [null, 'x', { name: '' }, { name: 'gen' }],
        apps: [...ALL_APPS, null],
        characters: [
            null,
            { id: 'alice', name: 'Alice', handle: 'ali', rel: { bob: 'friend' }, networks: {} },
            { id: 'bob', name: 'Bob', handle: 'bobby' },
            { id: 'toString', name: 'TS', handle: 'ts' },
        ],
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[APP:constructor|x]\n[APP:__proto__|y]\n[APP:toString|z]\n[bob] 10:00** Hi', '');
    assert.equal(Object.getPrototypeOf(th.feeds), null);
    assert.equal(Object.keys(th.feeds).length, 0);
    th.messages.push(null, { kind: 'event', ev: 'CALL', state: 'ring', other: null, cfg: th.owner });
    th.chat.contact = null;

    const html = e.renderPhone(th, {
        interactive: true,
        prior: null,
        history: null,
        photoRoll: [null, 'bad', { id: 'p1', img: 'p1', where: 'Pier 9' }],
        photoAlbums: { people: [null, { id: 'bob', items: 'not-array' }], events: [null, { id: 'e1', items: [null] }] },
        calendarItems: [null, 'x', { id: 'c1', title: 'Ok', date: '2026-05-12' }],
        workModel: { memos: [null, 'x'], tasks: [null], shifts: [null], directory: [null, { id: 'ghost', name: 'Ghost' }] },
        notesModel: { items: [null, protoNote], deleted: [null, 123] },
        mailModel: { items: [null], drafts: [null, 'x'], sent: [null, 42] },
        weatherModel: {
            today: '2026-05-12', location: 'X',
            current: { cond: 'sunny', f: 60 },
            week: 'not-iterable', next: 123,
            hourly: [null, { hour: 10, f: 'bad', precipPct: 'bad' }],
            areas: [null, 123, {}, 'Harbor'],
            advisories: [null, 'x'],
            wind: 'not-plain',
        },
        contactsModel: {
            items: [null, { id: 'bob', sharedGroups: [null, 'x'], recentCalls: [null], sharedPhotos: [null] }],
            custom: [null, { id: 'cc_num', number: '555-0100', fav: true }],
        },
        interactions: {
            callLogs: [null, { id: 'cl1', with: 'bob', turns: [null, 'x'] }],
            voicemails: [null],
            browser: { tabs: [null], bookmarks: [null], history: [null] },
        },
        extraFeeds: {
            news: [null, protoPost],
            forum: [null, { title: 'F', comments: [null] }],
            browser: [null, { q: 'q', results: 'not-array' }],
            notes: [null, protoNote],
        },
    });
    assert.ok(html.includes('qt-phone-frame') && html.includes('in Pier 9'));
    assert.equal(({}).polluted, undefined, 'Object.prototype not polluted');

    // Also test null entries inside prior/history/week/next + direct renderers.
    const html2 = e.renderPhone(th, {
        interactive: true,
        prior: [null, 'x'],
        history: [null, { ckey: 'D:alice+bob', lines: [null] }, { ckey: 'D:alice+x', kind: 'dm', lines: [null, { sid: 'x', text: 'hi' }] }],
        weatherModel: { today: '2026-05-12', week: [null, { today: true, cond: 'sunny', hi: 70, lo: 50 }], next: [null, { cond: 'rain', hi: 60, lo: 40 }] },
    });
    assert.ok(html2.includes('qt-phone-frame'));
    assert.ok(renderShareSheet({ ctx: { interactive: true }, owner: { id: 'alice' }, theme: {}, allApps: [null], contacts: [null], groups: [null], blockedSet: new Set() }).includes('data-share-sheet'));
    assert.ok(renderChatScreen({ th, ctx: { interactive: true }, owner: th.owner, chat: { kind: 'dm', title: 'X', contact: null }, isLocked: false, chatsAccent: '', leftAva: '', hSub: '', strip: '', timestampText: '', threadHtml: '', loc: '', contacts: [null], blockedSet: new Set(), theme: {}, ava: () => '', avatarUrl: () => '', isNeverFor: () => false, appTermFn: (_, __, fb) => fb }).includes('data-screen="chat"'));
    assert.ok(!renderCallScreen({ ringCall: { other: null }, activeCall: { callId: 'c1', turns: [] }, owner: th.owner, dmTitle: () => '', avatarUrl: () => '', passLocked: false, interactive: false }).includes('data-autoring'));
    assert.equal(e.dmTitle({ nick: {} }, { id: 'constructor', handle: 'Ctor' }), 'Ctor');
    const cDoc = e.customAppDoc({ id: 'toString', label: 'X', html: '<p>hi</p>', css: '', js: '' }, 'alice', {});
    assert.equal((cDoc.doc.match(/<style\b/g) || []).length, 2, 'customAppDoc keeps exact 2 <style> tags');
});

test('P6B.2A-1 T9: Calendar data-ev/ISO/month/year/era, custom feed data-kind & Contacts Mail data-to (M8–M11, L8)', () => {
    const e = makeEngine({
        clock: { date: '2026-05-01', day: 5, time: '10:00' },
        appSchedule: [{ id: 'bk1', owner: 'alice', appId: 'x-spa', date: '2026-05-10', time: '15:00', title: 'Massage' }],
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', '');
    const html = e.renderPhone(th, {
        interactive: true,
        customApps: [{ id: 'gazette', label: 'Gazette', type: 'feed' }],
        interactions: { contacts: { bob: { email: 'custom-only@bob.example' } } },
        weatherModel: {
            customConditions: [{ id: 'ember_fall', label: 'Ember Fall', icon: '🔥' }],
            week: [{ date: '2026-05-10', cond: 'ember_fall' }, { date: '__proto__', cond: 'sunny' }],
        },
        calendarItems: [
            { id: 'ev1', title: 'Meet', date: '2026-05-10', time: '12:00', kind: 'work', with: ['bob', 'cara'], remind: true, editable: true, layer: 'personal' },
            { id: 'ev_slash', title: 'SlashDate', date: '05/12', layer: 'world' },
            { id: 'ev_day2', title: 'OldDay2', date: 'Day 2', day: 2, layer: 'world' },
            { id: 'ev_proto', title: 'ProtoDate', date: '__proto__', layer: 'world' },
        ],
    });
    const r = runVm(html);
    assert.equal(r.root.querySelector('[data-qcal]').dataset.calToday, '2026-05-01');
    assert.equal(r.root.querySelector('[data-cal-form]').dataset.calToday, '2026-05-01');
    const editBtn = r.root.querySelector('[data-act="cal-edit"]');
    const ev = JSON.parse(editBtn.dataset.ev);
    assert.equal(ev.remind, true);
    assert.equal(ev.kind, 'work');
    assert.deepEqual(ev.with, ['bob', 'cara']);
    editBtn.click();
    assert.equal(r.root.querySelector('[data-calf="remind"]').checked, true);
    r.root.querySelector('[data-act="cal-save"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'calendar' && m.op === 'update' && m.remind === true));

    const rows = r.root.querySelectorAll('[data-pane="calendar-agenda"] .qcal-row');
    assert.equal(rows.find(x => x.textContent.includes('SlashDate')).classList.contains('is-past'), false);
    assert.equal(rows.find(x => x.textContent.includes('OldDay2')).classList.contains('is-past'), true);
    assert.ok(rows.find(x => x.textContent.includes('Meet')).textContent.includes('🔥'), 'customConditions icon rendered');
    const calMeta = JSON.parse(r.root.querySelector('[data-cal-month]').dataset.calMonth);
    assert.equal(Object.prototype.hasOwnProperty.call(calMeta.events, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(calMeta.wx, '__proto__'), false);

    // Custom type:'feed' refresh uses data-kind=app.id, news uses data-kind="news".
    assert.equal(r.root.querySelector('[data-screen="news"] .qn-refresh').dataset.kind, 'news');
    assert.equal(r.root.querySelector('[data-screen="gazette"] .qn-refresh').dataset.kind, 'gazette');
    assert.equal(r.root.querySelector('[data-screen="gazette"] .qn-refresh').dataset.app, 'gazette');

    // Contacts Mail passes c.id instead of custom st.contacts[cid].email.
    assert.equal(r.root.querySelector('[data-screen="contact-0"] [data-act="mail-to"]').dataset.to, 'bob');

    // Fallback booking doesn't duplicate time; unclamped month 2026-99-01; year 0004 leap Feb; unset date + era.
    const fbHtml = e.renderPhone(th, { interactive: false });
    assert.ok(!screenHtml(fbHtml, 'calendar').includes('15:00 · 15:00'));
    const eBadMo = makeEngine({ clock: { date: '2026-99-01' }, phoneTheme: { era: '4E' } });
    const badCal = screenHtml(eBadMo.renderPhone(eBadMo.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), {}), 'calendar');
    assert.ok(!badCal.includes('undefined') && badCal.includes('No date set'));
    const eYr4 = makeEngine({ clock: { date: '0004-02-01' } });
    const yr4Doc = createMiniDom();
    yr4Doc.body.innerHTML = eYr4.renderPhone(eYr4.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), {});
    assert.equal(yr4Doc.querySelectorAll('[data-cal-grid] button.qcal-cell').length, 29);
});

test('P6B.2A-1 T10: themed EMOJI_BANKS, summarize() rich tokens, unstamped [POST:] & Weather default F (M14–M17, L11)', () => {
    const e = makeEngine({
        emojiBank: { happy: ['DEFAULT_HAPPY'], thumbsup: ['DEFAULT_OK'] },
        emojiTriggers: { happy: 'happy', joy: 'happy', ok: 'thumbsup' },
        phoneTheme: { emojiBank: 'arcane' },
        photoNever: { 'sec-pic': ['bob'] },
    });
    const th = e.parseThread([
        '[[PHONE:ALICE:WITH=bob]]',
        '[bob] 10:00** [happy] [joy] [ok] [reactions]',
        '[bob] 10:01** [VOICE:6s|"Meet at the lighthouse"]',
        '[bob] 10:02** [QUOTE:Alice|Where?] [SHARE:news|Storm|Heavy rain|https://x.com|sec-pic|Daily]',
        '[POST:alice|FRESH_INLINE_POST]',
    ].join('\n'), '');
    assert.ok(!th.messages[0].text.includes('DEFAULT_HAPPY') && !th.messages[0].text.includes('DEFAULT_OK'));
    assert.ok(th.messages[0].text.includes('[reactions]'), '[reactions] left untouched');
    assert.ok(EMOJI_BANKS.arcane.happy.some(em => th.messages[0].text.includes(em)));
    assert.ok(EMOJI_BANKS.arcane.ok.some(em => th.messages[0].text.includes(em)));

    // ctx.theme override re-applies from msg.src without double-converting.
    const kaoTheme = resolveTheme({ chat: { emojiBank: 'kaomoji' } });
    const kaoHtml = e.renderPhone(th, { theme: kaoTheme });
    assert.ok(EMOJI_BANKS.kaomoji.happy.some(em => screenHtml(kaoHtml, 'chat').includes(em)));

    // summarize() preserves voice transcript, quote, and share (with photoNever scrubbed).
    const sum = e.summarize(th);
    assert.ok(sum.lines[1].text.includes('Meet at the lighthouse') && sum.lines[1].text.startsWith('[VOICE:6s|'));
    assert.ok(sum.lines[2].text.includes('[QUOTE:Alice|Where?]') && sum.lines[2].text.includes('Heavy rain'));
    assert.ok(!sum.lines[2].text.includes('sec-pic'));

    // Unstamped [POST:] stays at the top with 65 stamped posts.
    const stamped = Array.from({ length: 65 }, (_, i) => ({ id: `sp_${i}`, by: 'bob', text: `Old ${i}`, day: 3, time: '12:00', at: 1000 + i }));
    const sDoc = createMiniDom();
    sDoc.body.innerHTML = e.renderPhone(th, { interactive: true, extraFeeds: { social: stamped } });
    const firstPost = sDoc.querySelector('[data-pane="social-feed"] .qs-post');
    assert.ok(firstPost && firstPost.textContent.includes('FRESH_INLINE_POST'));

    // Weather default F parity with home widget, 12h AM/PM, feels-only metrics, inline hides dead controls.
    const eWx = makeEngine({
        weather: {
            today: '2026-05-12', location: 'Port', time: '2:30 PM', areas: ['Port', 'Peak'],
            current: { cond: 'sunny', f: 75, hi: 80, lo: 50 },
            feelsLike: 66,
            hourly: [{ hour: 14, time: '2 PM', f: 'bad', precipPct: 'bad' }],
            week: [{ date: '2026-05-12', today: true, cond: 'sunny', hi: 80, lo: 50, now: 68 }],
        },
    });
    const wxHtml = eWx.renderPhone(eWx.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** Hi', ''), {
        interactive: false,
        homeLayout: { widgets: ['clock-weather'] },
    });
    const wDoc = createMiniDom();
    wDoc.body.innerHTML = wxHtml;
    assert.equal(wDoc.querySelector('[data-wx-root]').dataset.units, 'F');
    assert.equal(wDoc.querySelector('[data-wx-temp]').textContent, '68°');
    assert.equal(wDoc.querySelector('.qt-w-wx b').textContent, '68°');
    assert.equal(wDoc.querySelector('[data-act="wx-unit"]'), null, 'inline hides dead wx-unit buttons');
    assert.equal(wDoc.querySelector('[data-wx-area]'), null, 'inline hides dead area select');
    assert.ok(wDoc.querySelector('.qw-hr.is-now'), '12h PM time matched hour 14');
    assert.ok(wDoc.querySelector('.qw-metrics').textContent.includes('66°'), 'feels-only metrics rendered');
    assert.ok(!screenHtml(wxHtml, 'weather').includes('NaN'));
});

test('P6B.2A-1 M19/L/N: locked notes, snooping/passLocked frame attrs, minor fixes & button/id invariants', () => {
    const e = makeEngine({
        clock: { day: 3, date: '2026-05-12', time: '22:15' },
        apps: ALL_APPS.map(a => a.id === 'jobs' ? { ...a, icon: '⚔️' } : a),
        phoneTheme: { terms: { mail: { newsletters: 'Dispatches' } } },
    });
    const longTx = 'He said "hello" ' + 'x'.repeat(420);
    const dslTx = longTx.slice(0, 400).replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
    const th = e.parseThread([
        '[[PHONE:ALICE:DAY:WITH=bob]]',
        `[bob] 09:00** [CALL:bob:voicemail|"${dslTx}"]`,
        '[bob] 09:01** [CALL:bob:ring]',
        '[alice] 09:02** [UNSENT]',
        '[WORK:FRESH_WORK_MEMO]',
    ].join('\n'), '');
    const notesModel = {
        items: [
            { id: 'nl_pin', title: 'SecretTitle', body: 'NOPE_BODY', locked: true, unlocked: true, hasPin: true, tags: ['SEC_TAG'], folder: 'SEC_FOLDER' },
            { id: 'nl_nopin', title: 'NoPinTitle', body: 'NOPE_2', locked: true, unlocked: false, hasPin: false },
            { id: 'nl_open', title: 'Open', body: 'Hi' },
        ],
        deleted: [
            { id: 'nd_pin', title: 'DelLock', body: 'NOPE_DEL', locked: true, hasPin: true },
            { id: 'nd_nopin', title: 'DelNoPin', body: 'NOPE_DEL2', locked: true, hasPin: false },
        ],
    };
    // Snooping: data-snooping="1", locked note forced lockedOut, title/tags/folder redacted, deleted locked omitted, story own=false & viewCount=null.
    const snHtml = e.renderPhone(th, {
        interactive: true, snooping: true, notesModel,
        socialStories: [{ id: 'st_me', by: 'alice', text: 'Mine', viewCount: 7 }],
    });
    const snDoc = createMiniDom();
    snDoc.body.innerHTML = snHtml;
    assert.equal(snDoc.querySelector('.qt-phone-frame').dataset.snooping, '1');
    assert.ok(snHtml.includes('qt-phone-shell--night'), 'pop-out isNight follows story.clock.time');
    assert.ok(!snHtml.includes('NOPE_BODY') && !snHtml.includes('SEC_TAG') && !snHtml.includes('SEC_FOLDER') && !snHtml.includes('SecretTitle') && !snHtml.includes('DelLock'));
    assert.equal(snDoc.querySelector('[data-note-id="nl_pin"] [data-act="note-delete"]'), null);
    assert.equal(snDoc.querySelector('[data-note-id="nl_open"] .qn-pinbox'), null);
    const stPayload = JSON.parse(snDoc.querySelector('[data-act="story-open"]').dataset.stories);
    assert.equal(stPayload[0].own, false);
    assert.equal(stPayload[0].viewCount, null);

    // Owner interactive: locked note with hasPin=false message, deleted locked row has data-locked="1" + PIN input, viewCount '' -> null.
    const ownHtml = e.renderPhone(th, {
        interactive: true,
        notesModel: { ...notesModel, items: notesModel.items.map(n => n.id === 'nl_pin' ? { ...n, unlocked: false } : n) },
        socialStories: [{ id: 'st_me', by: 'alice', text: 'Mine', viewCount: '' }],
        shareTargets: [{ id: 'dm', label: 'DM' }, { id: 'group', label: 'Group' }],
        customApps: [{ id: 'portal2', label: 'Portal 2', type: 'login' }],
        workModel: { memos: [{ id: 'wm0', title: 'BaseMemo', read: true }], tasks: [], shifts: [], directory: [], kpis: { display: { unreadMemos: 0, openTasks: 0, clearance: 0 } } },
        hiddenChats: ['D:alice+cara'],
        history: [
            { ckey: 'D:alice+cara', kind: 'dm', members: ['alice', 'cara'], lines: [{ sid: 'cara', text: '📞 missed call: “HIDDEN_CALL”' }] },
            { ckey: th.ckey, kind: 'dm', members: ['alice', 'bob'], lines: [{ sid: 'bob', text: '📞 missed call: “DUP_CUR_CALL”' }] },
        ],
        interactions: {
            voicemails: [{ id: 'vm_long', from: 'bob', transcript: longTx, direction: 'in', read: false }],
            customContacts: [{ id: 'cc1', name: 'Taxi', number: '555-0000' }],
            jobs: { j_jr: { id: 'j_jr', status: 'saved', payout: 77 }, j_orph: { id: 'j_orph', title: 'Orphan', status: 'applied', payout: 50 } },
            mail: { drafts: [{ id: 'd1', to: 'bob', subject: 'D', body: 'B' }] },
        },
        extraFeeds: {
            forum: [{ id: 'fm1', title: 'Mixed', community: 'GENERAL', flair: '  Hot  ' }],
            jobs: [{ id: 'j_jr', title: 'Helper', rank: 'Junior', reward: '' }, { id: 'j_ic', title: 'Quest' }],
            browser: [{ q: 'empty', answer: 'UNIQUE_ANS', results: [] }],
            mail: [{ id: 'mnl', from: 'news', subject: 'Issue 1', body: 'Hi', kind: 'newsletter' }],
            portal2: [{ id: 'p2m', title: 'P2_ONLY' }],
        },
        prior: [{ sid: 'bob', time: '08:00', text: 'Earlier' }],
    });
    const oDoc = createMiniDom();
    oDoc.body.innerHTML = ownHtml;
    assert.equal(oDoc.querySelector('.qt-phone-frame').dataset.snooping, '0');
    assert.ok(!ownHtml.includes('SEC_TAG') && !ownHtml.includes('SEC_FOLDER'));
    assert.equal(oDoc.querySelector('[data-note-id="nl_pin"] [data-act="note-delete"]').dataset.locked, '1');
    assert.ok(oDoc.querySelector('[data-note-id="nl_nopin"]').textContent.includes('no PIN set'));
    const delRow = oDoc.querySelector('.qn-delrow[data-note-id="nd_pin"]');
    assert.equal(delRow.dataset.locked, '1');
    assert.equal(delRow.querySelector('[data-note-pin-input]').getAttribute('aria-label'), 'Note PIN');
    assert.equal(JSON.parse(oDoc.querySelector('[data-act="story-open"]').dataset.stories)[0].viewCount, null);
    // Share sheet dm/group attrs.
    const dmBtn = oDoc.querySelector('[data-act="share-pick"][data-target="dm"]');
    assert.equal(dmBtn.dataset.shareTarget, 'dm');
    assert.equal(dmBtn.dataset.shareSubTarget, 'chats');
    // Work: fresh th.feeds memo, numeric 0 KPI, Day # input, secondary login isolated.
    assert.ok(screenHtml(ownHtml, 'work').includes('FRESH_WORK_MEMO'));
    assert.ok(oDoc.querySelector('[data-work-shift-form] [data-ws="day"]'));
    assert.ok(oDoc.querySelectorAll('[data-screen="work"] .qwk-kpi b').some(b => b.textContent === '0'));
    assert.ok(screenHtml(ownHtml, 'portal2').includes('P2_ONLY') && !screenHtml(ownHtml, 'portal2').includes('BaseMemo'));
    // Phone: hiddenChats/cur ckey skipped, long quoted VM deduped, custom contact in Contacts tab.
    const phSec = screenHtml(ownHtml, 'phone');
    assert.ok(!phSec.includes('HIDDEN_CALL') && !phSec.includes('DUP_CUR_CALL'));
    assert.equal(oDoc.querySelectorAll('[data-pane="phone-vm"] .qp-vm').length, 1);
    assert.ok(oDoc.querySelector('[data-pane="phone-con"]').textContent.includes('Taxi'));
    // Forum case/trim & board chips.
    const fRow = oDoc.querySelector('[data-pane="forum-home"] .qf-post');
    assert.equal(fRow.dataset.tag, 'general');
    assert.equal(fRow.dataset.flair, 'Hot');
    assert.ok(oDoc.querySelector('[data-screen="forum-new"] [data-act="forum-pick-board"]'));
    // Jobs: intentional ⚔️ kept, empty icon defaults to 💼, Junior -> qa-rank-X, reward:'' falls back to tracked.payout, orphan detail screen.
    assert.ok(screenHtml(ownHtml, 'jobs').includes('⚔️') && screenHtml(ownHtml, 'jobs').includes('qa-rank-X') && screenHtml(ownHtml, 'jobs').includes('$77'));
    assert.ok(oDoc.querySelector('[data-screen="jobs-d-0"] [data-act="job-status"][data-status="done"]'));
    const eEmptyJob = makeEngine({ apps: ALL_APPS.map(a => a.id === 'jobs' ? { ...a, icon: '' } : a) });
    const ejHtml = eEmptyJob.renderPhone(th, { extraFeeds: { jobs: [{ id: 'j_def', title: 'Errand' }] } });
    assert.ok(screenHtml(ejHtml, 'jobs').includes('💼'));
    // Browser empty results: [] does not duplicate answer.
    assert.equal(screenHtml(ownHtml, 'browser-0').includes('is-answer'), false);
    // Mail newsletters term & lastTxt unsent & angry emoji in picker.
    assert.ok(screenHtml(ownHtml, 'mail').includes('Dispatches'));
    assert.ok(screenHtml(ownHtml, 'chats').includes('(unsent a message)'));
    assert.ok(oDoc.querySelectorAll('.qt-emoji-btn').some(b => EMOJI_BANKS.modern.angry.includes(b.dataset.emoji)));

    // passLocked omits data-ckey; inline omits data-active-call and draft mail-compose.
    const plHtml = e.renderPhone(th, { interactive: true, deviceState: { locked: true, passcode: '1234' } });
    assert.ok(!plHtml.includes('data-ckey='));
    const inHtml = e.renderPhone(th, {
        interactive: false,
        appData: { activeCall: { callId: 'lc1', cid: 'bob', turns: [{ by: 'bob', text: 'NOPE' }] } },
        interactions: { mail: { drafts: [{ id: 'd1', subject: 'D' }] } },
    });
    assert.ok(!inHtml.includes('data-active-call') && !inHtml.includes('data-act="mail-compose"'));

    // HTML invariants on rendered ownHtml: every <button> has type="button", no duplicate id=, no <button> in <label>.
    for (const btn of oDoc.querySelectorAll('button')) {
        assert.equal(btn.getAttribute('type'), 'button', `button missing type="button": ${btn.className}`);
    }
    const ids = oDoc.querySelectorAll('[id]').map(x => x.id).filter(Boolean);
    assert.equal(ids.length, new Set(ids).size, 'no duplicate HTML id attributes');
    assert.equal(oDoc.querySelectorAll('label button').length, 0, 'no <button> inside <label>');
});

/* ------------------------------------------------------------------ P6B.2A-2 Runtime & CSS Tests */

test('P6B.2A-2 T1: hidden photos, phxPhoto, viewer canMut/scoping, lock cleanup & Escape (H1, H2, L5, L6)', () => {
    const e = makeEngine({}, {
        images: {
            vis1: 'https://example.com/vis1.png',
            vis2: 'https://example.com/vis2.png',
            cam1: 'https://example.com/cam1.png',
            p_old: 'https://example.com/old.png',
            p_soc: 'https://example.com/soc.png',
        },
    });
    const th = e.parseThread(
        '[[PHONE:ALICE:WITH=bob]]\n[bob] 09:00** [SOCIAL:p_soc|Chat pic]\n[bob] 09:01** [VOICE:4s|"Hello there"]\n[bob] 09:02** Plain text',
        '',
    );
    const html = e.renderPhone(th, {
        interactive: true,
        deviceState: { passcode: '2468', locked: false },
        prior: [{ sid: 'bob', time: '08:00', text: '[SOCIAL:p_old|Old pic]' }],
        photoRoll: [
            { id: 'vis1', img: 'vis1', key: 'k_vis1', caption: 'Harbor', exif: { stamp: 'Day 3', location: 'Pier' } },
            { id: 'vis2', img: 'vis2', key: 'k_vis2', caption: 'Docks' },
        ],
        photoAlbums: {
            all: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }, { id: 'vis2', img: 'vis2', caption: 'Docks' }],
            hidden: [],
            hiddenUnlocked: false,
            hiddenHasPasscode: true,
            counts: { hidden: 2 },
        },
        extraFeeds: {
            camera: [{ id: 'cam1', img: 'cam1', caption: 'Cam shot' }],
            social: [{ id: 's1', by: 'bob', img: 'p_soc', text: 'Soc cap' }],
            forum: [{ id: 'f1', title: 'Thread', body: 'Body', img: 'p_soc', community: 'general' }],
            mail: [{ id: 'm1', from: 'bob', subject: 'Pic', body: 'See', img: 'p_soc' }],
        },
        socialStories: [{ id: 'st1', by: 'bob', text: 'Story one', bg: '#1e293b' }],
        notesModel: {
            items: [
                { id: 'nl1', title: 'Vault', body: 'TOP_SECRET', locked: true, unlocked: false, hasPin: true },
                { id: 'no1', title: 'Open', body: 'Initial body' },
            ],
            deleted: [
                { id: 'nd_np', title: 'NoPinDel', locked: true, hasPin: false },
            ],
        },
        shareTargets: [{ id: 'dm', label: 'DM' }, { id: 'copy', label: 'Copy' }],
    });
    const r = runVm(html);
    const toastTxt = () => { const t = r.root.querySelector('.qt-toast'); return (t && t.classList.contains('is-on')) ? t.textContent : ''; };

    // Navigate to gallery and reveal hidden album via click.
    const goGal = r.root.querySelector('.qt-grid [data-go="gallery"]') || r.root.querySelector('.qc-photos[data-go="gallery"]');
    goGal.click();
    assert.equal(r.root.querySelector('.qt-screen.is-active').dataset.screen, 'gallery');
    const sec = r.root.querySelector('[data-albsec="hidden"]');
    assert.ok(sec, 'hidden album section exists');
    const pinIn = sec.querySelector('[data-hidden-pin]');
    const revBtn = sec.querySelector('[data-act="photo-reveal-hidden"]');
    const lockBtn = sec.querySelector('[data-act="photo-lock-hidden"]');
    const gate = sec.querySelector('[data-hidden-gate]');
    const grid = sec.querySelector('[data-hidden-grid]');
    const errEl = sec.querySelector('[data-hidden-err]');
    assert.equal(lockBtn.hidden, true);
    assert.equal(grid.hidden, true);

    pinIn.value = '0000';
    revBtn.click();
    assert.equal(pinIn.value, '', 'PIN cleared after click');
    assert.ok(revBtn.classList.contains('is-busy'), 'reveal button becomes busy');
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'unlockHidden' && m.code === '0000'));

    // Failed unlock keeps gate visible, shows error, clears busy.
    r.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: false, unlocked: false, error: 'Wrong passcode.' } });
    assert.equal(errEl.textContent, 'Wrong passcode.');
    assert.equal(gate.hidden, false);
    assert.equal(grid.hidden, true);
    assert.equal(revBtn.classList.contains('is-busy'), false);
    assert.equal(revBtn.dataset.busyId, undefined);

    // Enter key on [data-hidden-pin] submits unlockHidden.
    pinIn.value = '2468';
    pinIn.fire('keydown', { key: 'Enter' });
    assert.equal(pinIn.value, '', 'PIN cleared on Enter submit');
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'unlockHidden' && m.code === '2468'));

    // Successful unlock populates [data-hidden-grid] with safeImg, fb fallback, data-photo-mut="1", EXIF allowlist.
    r.sendFromParent({
        phxPhoto: {
            op: 'unlockHidden', ok: true, unlocked: true,
            items: [
                { id: 'h1', img: 'h1', src: 'javascript:alert(1)', fb: 'https://example.com/fb1.png', caption: 'Fallback', exif: { stamp: 'Day 2', location: 'Vault', narrativeNote: 'LEAK_NOTE', prompt: 'LEAK_PROMPT' } },
                { id: 'h2', img: 'h2', src: '', fb: 'https://example.com/fb2.png', caption: 'EmptySrc', favorite: true },
                { id: 'h3', img: 'h3', src: 'https://example.com/h3.png', caption: 'Good' },
                null,
            ],
        },
    });
    assert.equal(sec.dataset.hiddenUnlocked, '1');
    assert.equal(gate.hidden, true);
    assert.equal(grid.hidden, false);
    assert.equal(lockBtn.hidden, false);
    assert.equal(sec.querySelector('.qg-albhead small').textContent, '3');
    const hCells = grid.querySelectorAll('.qg-cell');
    assert.equal(hCells.length, 3);
    assert.equal(hCells[0].dataset.src, '');
    assert.equal(hCells[0].dataset.fb, 'https://example.com/fb1.png');
    assert.ok(hCells[0].style.backgroundImage.includes('https://example.com/fb1.png'));
    assert.equal(hCells[0].dataset.photoMut, '1');
    const hEx = JSON.parse(hCells[0].dataset.exif);
    assert.equal(hEx.location, 'Vault');
    assert.equal(hEx.narrativeNote, undefined);
    assert.equal(hEx.prompt, undefined);
    assert.ok(hCells[1].style.backgroundImage.includes('https://example.com/fb2.png'));
    assert.ok(hCells[1].querySelector('.qg-fav'));

    // Unlocked hidden cell has canMut in viewer.
    hCells[2].click();
    const v = r.root.querySelector('.qg-viewer');
    assert.ok(v && v.classList.contains('is-on'));
    assert.equal(v.querySelector('[data-vop="del"]').hidden, false);
    assert.ok(v.querySelector('.qg-prev').getAttribute('aria-label'));
    assert.ok(v.querySelector('.qg-next').getAttribute('aria-label'));
    assert.ok(v.querySelector('[data-vop="close"]').getAttribute('aria-label'));
    v.querySelector('[data-vop="close"]').click();

    // photo-lock-hidden posts lockHidden (refresh: false) and clears/re-gates.
    r.posted.length = 0;
    lockBtn.click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'lockHidden' && m.refresh === false));
    assert.equal(sec.dataset.hiddenUnlocked, '0');
    assert.equal(grid.querySelectorAll('.qg-cell').length, 0);
    assert.equal(grid.hidden, true);
    assert.equal(gate.hidden, false);
    assert.equal(lockBtn.hidden, true);

    // albback re-gates and posts lockHidden.
    r.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: true, unlocked: true, items: [{ id: 'h3', src: 'https://example.com/h3.png' }] } });
    assert.equal(sec.dataset.hiddenUnlocked, '1');
    r.posted.length = 0;
    sec.querySelector('[data-act="albback"]').click();
    assert.equal(sec.dataset.hiddenUnlocked, '0');
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'lockHidden' && m.refresh === false));

    // Leaving gallery screen via data-go="apps" re-gates and posts lockHidden.
    r.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: true, unlocked: true, items: [{ id: 'h3', src: 'https://example.com/h3.png' }] } });
    r.posted.length = 0;
    r.root.querySelector('.qt-nav [data-go="apps"]').click();
    assert.equal(sec.dataset.hiddenUnlocked, '0');
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'lockHidden' && m.refresh === false));

    // Pending unlockHidden cancelled by albback ignores late phxPhoto ok:true and posts lockHidden.
    goGal.click();
    assert.equal(r.root.querySelector('.qt-screen.is-active').dataset.screen, 'gallery');
    pinIn.value = '2468';
    revBtn.click();
    sec.querySelector('[data-act="albback"]').click();
    assert.equal(revBtn.classList.contains('is-busy'), false);
    r.posted.length = 0;
    r.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: true, unlocked: true, items: [{ id: 'h_late', src: 'https://example.com/late.png' }] } });
    assert.equal(sec.dataset.hiddenUnlocked, '0');
    assert.equal(grid.querySelectorAll('.qg-cell').length, 0);
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'lockHidden' && m.refresh === false));

    // setWallpaper and setAvatar emit no optimistic toast; toast only on phxPhoto.
    r.advance(5000);
    const galCells = r.root.querySelectorAll('[data-screen="gallery"] .qg-cell[data-photo-mut="1"]');
    assert.ok(galCells.length >= 2);
    // Mark second cell paged to verify viewer excludes data-paged="1".
    const galScope = r.root.querySelector('[data-albsec="all"]') || galCells[0].parentNode;
    const scopeCells = galScope.querySelectorAll('[data-act="view"]');
    assert.ok(scopeCells.length >= 2, 'two gallery cells in same scope');
    scopeCells[1].dataset.paged = '1';
    scopeCells[0].click();
    assert.equal(v.querySelector('[data-vop="del"]').hidden, false);
    assert.ok(!v.list.includes(scopeCells[1]), 'viewer excludes data-paged="1"');
    assert.equal(toastTxt(), '');
    v.querySelector('[data-vop="wall"]').click();
    const nightBtn = v.querySelectorAll('.qg-vpanel button').find(b => b.textContent === 'Night');
    assert.ok(nightBtn);
    nightBtn.click();
    assert.equal(toastTxt(), '', 'no optimistic toast on setWallpaper');
    r.sendFromParent({ phxPhoto: { op: 'setWallpaper', ok: true, id: 'vis1', slot: 'night' } });
    assert.equal(toastTxt(), 'Wallpaper updated (Night)');
    r.sendFromParent({ phxPhoto: { op: 'setWallpaper', ok: false, id: 'vis1', error: 'Wallpaper rejected.' } });
    assert.equal(toastTxt(), 'Wallpaper rejected.');
    r.advance(5000);
    assert.equal(toastTxt(), '');
    v.querySelector('[data-vop="ava"]').click();
    assert.equal(toastTxt(), '', 'no optimistic toast on setAvatar');
    r.sendFromParent({ phxPhoto: { op: 'setAvatar', ok: true, id: 'vis1' } });
    assert.equal(toastTxt(), 'Avatar updated');
    r.sendFromParent({ phxPhoto: { op: 'setAvatar', ok: false, id: 'vis1', error: 'Must be public.' } });
    assert.equal(toastTxt(), 'Must be public.');

    // Escape closes viewer even when focused inside caption <input>, clearing panel, src, and list.
    v.querySelector('[data-vop="cap"]').click();
    const capIn = v.querySelector('.qg-vpanel input');
    assert.ok(capIn);
    capIn.focus();
    capIn.fire('keydown', { key: 'Escape' });
    assert.equal(v.classList.contains('is-on'), false);
    assert.equal(v.querySelector('.qg-vpanel').hidden, true);
    assert.equal(v.querySelector('img').hasAttribute('src'), false);
    assert.equal(v.list.length, 0);

    // Camera cell has canMut.
    const camView = r.root.querySelector('[data-screen="camera"] [data-photo-mut="1"]');
    assert.ok(camView);
    camView.click();
    assert.equal(v.querySelector('[data-vop="del"]').hidden, false);
    v.querySelector('[data-vop="close"]').click();

    // Non-gallery images (chat, social, forum, mail) cannot mutate; chat excludes unshown .qt-oldwrap.
    const oldView = r.root.querySelector('[data-screen="chat"] .qt-oldwrap [data-act="view"]');
    const chatView = r.root.querySelectorAll('[data-screen="chat"] [data-act="view"]').find(el => !el.closest('.qt-oldwrap'));
    assert.ok(oldView, 'prior chat view item in .qt-oldwrap present');
    assert.ok(chatView, 'chat view item present');
    for (const [label, el] of [
        ['chat', chatView],
        ['social', r.root.querySelector('.qs-tile[data-act="view"]')],
        ['forum', r.root.querySelector('[data-screen="forum"] [data-act="view"], [data-screen="forum-0"] [data-act="view"]')],
        ['mail', r.root.querySelector('[data-screen="mail-0"] [data-act="view"]')],
    ]) {
        assert.ok(el, `${label} view element present`);
        el.dataset.photoId = 'p_soc';
        r.posted.length = 0;
        el.click();
        assert.equal(v.querySelector('[data-vop="del"]').hidden, true, `${label} hides delete`);
        assert.equal(v.querySelector('[data-vop="hide"]').hidden, true, `${label} hides hide`);
        v.querySelector('[data-vop="del"]').fire('click');
        assert.ok(!r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'delete'), `${label} blocks forced delete`);
        if (label === 'chat') assert.ok(!v.list.includes(oldView), 'viewer excludes unshown .qt-oldwrap');
        v.querySelector('[data-vop="close"]').click();
    }

    // Escape closes msgmenu, share sheet, and story viewer; outside click dismisses msgmenu.
    const plainBub = r.root.querySelectorAll('[data-screen="chat"] .qt-bubble[data-raw]').find(b => b.textContent.includes('Plain text'));
    plainBub.click();
    assert.ok(r.root.querySelector('.qt-msgmenu'));
    r.root.querySelector('.qt-phone-shell').fire('click');
    assert.equal(r.root.querySelector('.qt-msgmenu'), null, 'outside click closes msgmenu');

    plainBub.click();
    assert.ok(r.root.querySelector('.qt-msgmenu'));
    plainBub.fire('keydown', { key: 'Escape' });
    assert.equal(r.root.querySelector('.qt-msgmenu'), null, 'Escape closes msgmenu');

    r.root.querySelector('[data-act="share"]').click();
    const sh = r.root.querySelector('[data-share-sheet]');
    assert.equal(sh.hidden, false);
    sh.fire('keydown', { key: 'Escape' });
    assert.equal(sh.hidden, true, 'Escape closes share sheet');

    r.root.querySelector('[data-act="story-open"]').click();
    assert.ok(r.root.querySelector('.qs-story-viewer'));
    r.root.querySelector('.qs-story-viewer').fire('keydown', { key: 'Escape' });
    assert.equal(r.root.querySelector('.qs-story-viewer'), null, 'Escape closes story viewer');

    // cc-lock dismisses all overlays, stops voice timers, clears hidden grid & unlocked notes, wipes PINs, aborts FileReader.
    r.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: true, unlocked: true, items: [{ id: 'h3', src: 'https://example.com/h3.png' }] } });
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nl1', unlocked: true, note: { id: 'nl1', title: 'Vault', body: 'TOP_SECRET' } } });
    const nlWrap = r.root.querySelector('[data-note-wrap][data-note-id="nl1"]');
    assert.equal(nlWrap.querySelector('[data-note-unlocked]').hidden, false);
    assert.equal(nlWrap.querySelector('[data-note-lockbox]').hidden, true);
    pinIn.value = '1111';
    const nPin = nlWrap.querySelector('[data-note-pin-input]');
    nPin.value = '2222';
    const nSetPin = r.root.querySelector('[data-note-setpin]');
    nSetPin.value = '3333';
    const voiceBtn = r.root.querySelector('[data-act="voice-play"]');
    voiceBtn.click();
    const upIn = r.root.querySelector('[data-cam-upload]');
    upIn.files = [{ name: 'pic.png', type: 'image/png', size: 100, _manual: true }];
    upIn.fire('change');
    const fr = r.fileReaders[r.fileReaders.length - 1];
    assert.ok(fr && !fr.aborted);
    scopeCells[0].click();
    r.root.querySelector('[data-act="story-open"]').click();
    r.root.querySelector('[data-act="share"]').click();
    plainBub.click();
    assert.ok(r.intervals.size > 0);

    r.root.querySelector('[data-act="cc-lock"]').click();
    assert.equal(v.classList.contains('is-on'), false);
    assert.equal(r.root.querySelector('.qs-story-viewer'), null);
    assert.equal(sh.hidden, true);
    assert.equal(r.root.querySelector('.qt-msgmenu'), null);
    assert.equal(r.intervals.size, 0, 'voice and story intervals stopped on lock');
    assert.equal(fr.aborted, true, 'active FileReader aborted on lock');
    assert.equal(grid.querySelectorAll('.qg-cell').length, 0);
    assert.equal(gate.hidden, false);
    assert.equal(nlWrap.querySelector('[data-note-unlocked]').hidden, true);
    assert.equal(nlWrap.querySelector('[data-note-unlocked]').textContent, '');
    assert.equal(nlWrap.querySelector('[data-note-lockbox]').hidden, false);
    assert.ok(r.root.querySelector('.qn-delrow[data-note-id="nd_np"] [data-note-err]').textContent.includes('no PIN set'), 'static no-PIN message preserved');
    assert.equal(pinIn.value, '');
    assert.equal(nPin.value, '');
    assert.equal(nSetPin.value, '');

    // While locked, isLockActive() blocks contextmenu, long-press, Enter submits, focusout note save, viewers, and social menu.
    r.posted.length = 0;
    plainBub.fire('contextmenu');
    plainBub.fire('pointerdown');
    r.advance(1000);
    assert.equal(r.root.querySelector('.qt-msgmenu'), null);
    const sIn = r.root.querySelector('[data-search]');
    sIn.value = 'secret';
    sIn.fire('keydown', { key: 'Enter' });
    const csIn = r.root.querySelector('[data-cs-input]');
    csIn.value = 'hello';
    csIn.fire('keydown', { key: 'Enter' });
    pinIn.value = '2468';
    pinIn.fire('keydown', { key: 'Enter' });
    nPin.value = '9999';
    nPin.fire('keydown', { key: 'Enter' });
    const openNoteBody = r.root.querySelector('[data-note-wrap][data-note-id="no1"] [data-note]');
    openNoteBody.value = 'Edited while locked';
    openNoteBody.fire('focusout');
    r.root.querySelector('[data-act="story-open"]').fire('click');
    scopeCells[0].fire('click');
    const socMenuBtn = r.root.querySelector('[data-act="social-menu"]');
    assert.ok(socMenuBtn);
    socMenuBtn.fire('click');
    assert.equal(r.root.querySelector('.qs-story-viewer'), null);
    assert.equal(v.classList.contains('is-on'), false);
    assert.equal(r.root.querySelector('.qt-msgmenu'), null);
    assert.equal(r.phxMsgs().length, 0, 'no phx messages while locked');
    r.pagehide();
});

test('P6B.2A-2 T2: locked notes currentPin, phxNote targeting/revert/img & focusout (H3, L7)', () => {
    const e = makeEngine();
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:00** Hi', '');
    const html = e.renderPhone(th, {
        interactive: true,
        notesModel: {
            items: [
                { id: 'nl_lock', title: 'Locked', body: 'NOPE', locked: true, unlocked: false, hasPin: true },
                { id: 'nl_un', title: 'UnlockedLock', body: 'Secret', locked: true, unlocked: true, hasPin: true, pinned: false, checklist: [{ id: 'ck1', text: 'Step 1', done: false }] },
                { id: 'no_1', title: 'Plain', body: 'Same body', pinned: false },
            ],
            deleted: [
                { id: 'nd_1', title: 'DeletedLocked', body: 'NOPE', locked: true, hasPin: true },
            ],
        },
    });
    const r = runVm(html);
    const toastTxt = () => { const t = r.root.querySelector('.qt-toast'); return (t && t.classList.contains('is-on')) ? t.textContent : ''; };

    // Locked active note-delete reads, sends, and clears currentPin.
    const lockWrap = r.root.querySelector('[data-note-wrap][data-note-id="nl_lock"]');
    const lockPin = lockWrap.querySelector('[data-note-pin-input]');
    lockPin.value = '4321';
    lockWrap.querySelector('[data-act="note-delete"]').click();
    assert.equal(lockPin.value, '');
    assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === 'delete' && m.id === 'nl_lock' && m.currentPin === '4321'));

    // Enter on [data-note-pin-input] submits note-unlock inside [data-note-wrap], not inside .qn-delrow.
    r.posted.length = 0;
    lockPin.value = '1234';
    lockPin.fire('keydown', { key: 'Enter' });
    assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === 'unlock' && m.id === 'nl_lock' && m.pin === '1234'));

    const delRow = r.root.querySelector('.qn-delrow[data-note-id="nd_1"]');
    const delPin = delRow.querySelector('[data-note-pin-input]');
    r.posted.length = 0;
    delPin.value = '5555';
    delPin.fire('keydown', { key: 'Enter' });
    assert.equal(r.phxMsgs().length, 0, 'Enter in .qn-delrow does not trigger note-unlock');

    // .qn-delrow restore & purge read/send/clear currentPin; phxNote !ok targets .qn-delrow [data-note-err].
    delRow.querySelector('[data-act="note-restore"]').click();
    assert.equal(delPin.value, '');
    assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === 'restore' && m.id === 'nd_1' && m.currentPin === '5555'));
    delPin.value = '6666';
    delRow.querySelector('[data-act="note-purge"]').click();
    assert.equal(delPin.value, '');
    assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === 'purge' && m.id === 'nd_1' && m.currentPin === '6666'));

    r.sendFromParent({ phxNote: { op: 'restore', ok: false, id: 'nd_1', error: 'Bad PIN.' } });
    assert.equal(delRow.querySelector('[data-note-err]').textContent, 'Bad PIN.');
    assert.equal(toastTxt(), 'Bad PIN.', 'toasts when target wrap is outside active screen');

    // note-pin (including locked with [data-note-pin-input]) and note-chk-toggle revert on !ok.
    const unWrap = r.root.querySelector('[data-note-wrap][data-note-id="nl_un"]');
    const extraPin = r.doc.createElement('input');
    extraPin.setAttribute('data-note-pin-input', '');
    extraPin.value = '7777';
    unWrap.appendChild(extraPin);
    const pinBtn = unWrap.querySelector('[data-act="note-pin"]');
    assert.equal(pinBtn.getAttribute('aria-pressed'), 'false');
    pinBtn.click();
    assert.equal(extraPin.value, '');
    assert.equal(pinBtn.getAttribute('aria-pressed'), 'true');
    assert.ok(r.phxMsgs().some(m => m.phx === 'note' && m.op === 'pin' && m.id === 'nl_un' && m.currentPin === '7777'));
    r.sendFromParent({ phxNote: { op: 'pin', ok: false, id: 'nl_un', error: 'Denied' } });
    assert.equal(pinBtn.classList.contains('is-on'), false);
    assert.equal(pinBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(pinBtn.dataset.pinned, '0');

    const chkBtn = unWrap.querySelector('[data-act="note-chk-toggle"]');
    assert.equal(chkBtn.getAttribute('aria-pressed'), 'false');
    chkBtn.click();
    assert.equal(chkBtn.getAttribute('aria-pressed'), 'true');
    r.sendFromParent({ phxNote: { op: 'toggleCheck', ok: false, id: 'nl_un', checkId: 'ck1', error: 'Denied' } });
    assert.equal(chkBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(chkBtn.closest('.qn-chk').classList.contains('is-done'), false);

    // note-unlock-clear clears [data-note-setpin].
    const setPin = unWrap.querySelector('[data-note-setpin]');
    setPin.value = '8888';
    unWrap.querySelector('[data-act="note-unlock-clear"]').click();
    assert.equal(setPin.value, '');

    // phxNote with unknown id does not overwrite a different active note's dataset.noteId; empty r.error toasts.
    const plainWrap = r.root.querySelector('[data-note-wrap][data-note-id="no_1"]');
    const plainScr = plainWrap.closest('.qt-screen').dataset.screen;
    r.root.querySelector(`[data-go="${plainScr}"]`).click();
    r.sendFromParent({ phxNote: { op: 'save', ok: true, id: 'nt_unknown' } });
    assert.equal(plainWrap.dataset.noteId, 'no_1');
    r.advance(5000);
    r.sendFromParent({ phxNote: { op: 'save', ok: false, id: 'nt_unknown', error: '' } });
    assert.equal(toastTxt(), 'Could not update note.');
    r.advance(5000);
    r.sendFromParent({ phxNote: { op: 'save', ok: false, id: 'no_1', error: '' } });
    assert.equal(toastTxt(), 'Could not update note.');

    // phxNote unlocked renders sanitized r.note.img (rejects javascript: and .svg) and handles isDeleted.
    const ub = lockWrap.querySelector('[data-note-unlocked]');
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nl_lock', unlocked: true, note: { title: 'T', body: 'B', img: 'javascript:alert(1)' } } });
    assert.equal(ub.querySelector('img'), null);
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nl_lock', unlocked: true, note: { title: 'T', body: 'B', img: 'https://example.com/x.svg' } } });
    assert.equal(ub.querySelector('img'), null);
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nl_lock', unlocked: true, note: { title: 'T', body: 'B', img: 'https://example.com/ok.png' } } });
    assert.equal(ub.querySelector('img').src, 'https://example.com/ok.png');
    r.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nd_1', unlocked: true, isDeleted: true, note: { title: 'Del', body: 'B' } } });
    assert.ok(toastTxt().includes('Deleted note unlocked'));

    // focusout skips unchanged note and skips when relatedTarget is note-delete or note-lock.
    r.posted.length = 0;
    const plainBody = plainWrap.querySelector('[data-note]');
    plainBody.fire('focusout');
    assert.equal(r.phxMsgs().length, 0, 'unchanged focusout does not save');
    plainBody.value = 'Changed body';
    plainBody.fire('focusout', { relatedTarget: plainWrap.querySelector('[data-act="note-delete"]') });
    plainBody.fire('focusout', { relatedTarget: plainWrap.querySelector('[data-act="note-lock"]') });
    assert.equal(r.phxMsgs().length, 0, 'focusout toward delete/lock does not save');
    plainBody.fire('focusout');
    assert.equal(r.phxMsgs().filter(m => m.phx === 'note' && m.op === 'save').length, 1);
    r.pagehide();
});

test('P6B.2A-2 T3: busyId isolation, live-call races, phxBusy errors & phxStatus neutrality (M1, M2, M9)', () => {
    const e = makeEngine();
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[alice] 09:00** Earlier sent', '');
    const html = e.renderPhone(th, {
        interactive: true,
        mailModel: {
            items: [{ id: 'm1', from: 'bob', fromId: 'bob', subject: 'Digest', body: 'Hi', read: false, starred: false, folder: 'inbox', subscription: { subId: 'sub_1', label: 'Digest', canUnsubscribe: true, unsubscribed: false } }],
            drafts: [],
            sent: [{ id: 'sn1', to: 'bob', toName: 'Bob', subject: 'Sent', body: 'Hello' }],
        },
        extraFeeds: {
            mail: [{ id: 'm1', from: 'bob', subject: 'Digest', body: 'Hi' }],
            news: [{ id: 'n1', title: 'Headline', body: 'Story' }],
            social: [{ id: 's1', by: 'bob', text: 'Post one' }],
            forum: [{ id: 'f1', title: 'Topic', body: 'Discuss', community: 'general' }],
        },
        interactions: {
            callLogs: [{ id: 'cl1', cid: 'bob', name: 'Bob', number: '555-0101', direction: 'out', status: 'answered', stamp: '09:00' }],
        },
    });
    const r = runVm(html);
    const toastTxt = () => { const t = r.root.querySelector('.qt-toast'); return (t && t.classList.contains('is-on')) ? t.textContent : ''; };

    // Overlapping busyId isolation across mail, social, forum, browser, news, post, and snap.
    const mAi = r.root.querySelector('[data-act="mail-ai-reply"]');
    mAi.click();
    assert.ok(mAi.classList.contains('is-busy'));
    r.sendFromParent({ phxBusy: false, kind: 'mail', id: 'star:m1', op: 'star', ok: true });
    assert.ok(mAi.classList.contains('is-busy'), 'mail star does not clear aiReply');
    r.sendFromParent({ phxBusy: false, kind: 'mail', id: 'aiReply:sn1', op: 'aiReply', ok: true });
    assert.equal(mAi.classList.contains('is-busy'), false);
    assert.equal(mAi.dataset.busyId, undefined);

    const sAi = r.root.querySelector('[data-act="social-ai-reply"]');
    sAi.click();
    r.sendFromParent({ phxBusy: false, kind: 'social', id: 'like:s1', op: 'like', ok: true });
    r.sendFromParent({ phxBusy: false, kind: 'social', id: 's1', op: 'like', ok: true });
    assert.ok(sAi.classList.contains('is-busy'), 'social like does not clear aiReply');
    r.sendFromParent({ phxBusy: false, kind: 'social', id: 'aiReply:s1', op: 'aiReply', ok: true });
    assert.equal(sAi.classList.contains('is-busy'), false);

    const fAi = r.root.querySelector('[data-act="forum-ai-reply"]');
    fAi.click();
    r.sendFromParent({ phxBusy: false, kind: 'forum', id: 'vote:f1', op: 'vote', ok: true });
    assert.ok(fAi.classList.contains('is-busy'), 'forum vote does not clear aiReply');
    r.sendFromParent({ phxBusy: false, kind: 'forum', id: 'aiReply:f1', op: 'aiReply', ok: true });
    assert.equal(fAi.classList.contains('is-busy'), false);

    const brIn = r.root.querySelector('[data-screen="browser"] [data-search]');
    const brAi = r.root.querySelector('[data-screen="browser"] [data-act="br-search-ai"]');
    brIn.value = 'harbor';
    brAi.click();
    assert.ok(brAi.classList.contains('is-busy'));
    r.sendFromParent({ phxReader: { ok: false, error: 'Missing' } });
    assert.ok(brAi.classList.contains('is-busy'), 'phxReader does not clear br-search-ai');
    // Search phxBusy error clears stuck Searching with AI… hint.
    const brOut = r.root.querySelector('[data-screen="browser"] [data-results]');
    assert.ok(brOut.textContent.includes('Searching with AI'));
    r.sendFromParent({ phxBusy: false, kind: 'search', id: 'search:browser', op: 'search', ok: false, error: 'AI search off.' });
    assert.equal(brAi.classList.contains('is-busy'), false);
    assert.ok(!brOut.textContent.includes('Searching with AI') && brOut.textContent.includes('AI search off.'));

    const nCom = r.root.querySelector('[data-act="news-ai"][data-op="aiComment"]');
    const nFol = r.root.querySelector('[data-act="news-ai"][data-op="aiFollowup"]');
    nCom.click(); nFol.click();
    r.sendFromParent({ phxBusy: false, kind: 'refreshfeed', id: 'aiComment:n1', op: 'aiComment', ok: true });
    assert.equal(nCom.classList.contains('is-busy'), false);
    assert.ok(nFol.classList.contains('is-busy'), 'aiComment does not clear aiFollowup');
    r.sendFromParent({ phxBusy: false, kind: 'refreshfeed', id: 'aiFollowup:n1', op: 'aiFollowup', ok: true });
    assert.equal(nFol.classList.contains('is-busy'), false);

    // postattach vs post isolation + post failure restores composer & toasts without double-toasting postattach.
    const comp = r.root.querySelector('[data-compose="social"]');
    const attBtn = r.root.querySelector('[data-act="postattach"]');
    const postBtn = r.root.querySelector('[data-act="post"]');
    comp.value = 'Draft post';
    attBtn.click();
    postBtn.click();
    assert.equal(comp.value, '');
    assert.equal(toastTxt(), 'Posting…');
    r.advance(5000);
    r.sendFromParent({ phxBusy: false, kind: 'post', id: 'attach:social', op: 'postattach', ok: false, error: 'Attach err' });
    assert.equal(attBtn.classList.contains('is-busy'), false);
    assert.ok(postBtn.classList.contains('is-busy'), 'postattach does not clear post');
    assert.equal(toastTxt(), '', 'postattach phxBusy does not double-toast');
    r.sendFromParent({ phxBusy: false, kind: 'post', id: 'post:social', op: 'post', ok: false, error: 'Post rejected' });
    assert.equal(postBtn.classList.contains('is-busy'), false);
    assert.equal(comp.value, 'Draft post', 'composer restored on post failure');
    assert.equal(toastTxt(), 'Post rejected');

    // phxShot clears snap vs upload regardless of shot id.
    const shutter = r.root.querySelector('[data-act="snap"]');
    shutter.click();
    assert.ok(shutter.classList.contains('is-busy'));
    r.sendFromParent({ phxShot: { ok: true, id: 'shot9', url: 'https://example.com/s9.png', caption: 'Nine' } });
    assert.equal(shutter.classList.contains('is-busy'), false);
    const upIn = r.root.querySelector('[data-cam-upload]');
    upIn.files = [{ name: 'u.png', type: 'image/png', size: 100 }];
    upIn.fire('change');
    r.advance(5);
    assert.ok(shutter.classList.contains('is-busy'));
    r.sendFromParent({ phxShot: { ok: true, id: 'up9', uploaded: true, url: 'https://example.com/u9.png' } });
    assert.equal(shutter.classList.contains('is-busy'), false);

    // mail-unsub reverts disabled & label on phxBusy failure.
    const unsub = r.root.querySelector('[data-act="mail-unsub"]');
    const origLabel = unsub.textContent;
    unsub.click();
    assert.equal(unsub.disabled, true);
    r.sendFromParent({ phxBusy: false, kind: 'mail', id: 'unsub:sub_1', op: 'unsubscribe', ok: false, error: 'Cannot unsub' });
    assert.equal(unsub.disabled, false);
    assert.equal(unsub.textContent, origLabel);

    // Live call: hangup during dial sends callEnd with cid; late phxCall does not resurrect and sends callEnd with callId.
    const cs = r.root.querySelector('.qt-callscreen');
    const liveBtn = r.root.querySelector('[data-act="call-live-start"][data-cid="bob"]');
    assert.ok(liveBtn);
    r.posted.length = 0;
    liveBtn.click();
    assert.equal(cs.dataset.state, 'dial');
    assert.ok(liveBtn.classList.contains('is-busy'));
    cs.querySelector('[data-act="hangup"]').click();
    assert.equal(liveBtn.classList.contains('is-busy'), false);
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callEnd' && m.cid === 'bob'));
    r.posted.length = 0;
    r.sendFromParent({ phxCall: true, live: true, callId: 'lc_late', cid: 'bob', answered: true, turns: [{ by: 'bob', text: 'Hi' }] });
    assert.notEqual(cs.dataset.state, 'live');
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callEnd' && m.callId === 'lc_late'));

    // Live call timeout sends callEnd and clears busy.
    r.advance(2000);
    r.posted.length = 0;
    liveBtn.click();
    r.advance(35000);
    assert.equal(liveBtn.classList.contains('is-busy'), false);
    assert.equal(cs.dataset.state, 'result');
    assert.ok(r.phxMsgs().some(m => m.phx === 'phone' && m.op === 'callEnd' && m.cid === 'bob'));

    // Live call turn: Enter while .is-busy does not spam; error && !ended syncs liveTurns and holds status past 1s tick; phxBusy error toasts; secs resets on next open.
    liveBtn.click();
    r.sendFromParent({ phxCall: true, live: true, callId: 'lc_1', cid: 'bob', name: 'Bob', answered: true, turns: [{ by: 'bob', text: 'Hello' }], turnsLeft: 5 });
    assert.equal(cs.dataset.state, 'live');
    r.advance(3000);
    assert.equal(cs.querySelector('.qt-cs-status').textContent, '00:03');
    const csIn = cs.querySelector('[data-cs-input]');
    const csSend = cs.querySelector('[data-act="call-live-send"]');
    r.posted.length = 0;
    csIn.value = 'First turn';
    csIn.fire('keydown', { key: 'Enter' });
    assert.ok(csSend.classList.contains('is-busy'));
    csIn.value = 'Spam turn';
    csIn.fire('keydown', { key: 'Enter' });
    assert.equal(r.phxMsgs().filter(m => m.op === 'callTurn').length, 1);
    r.sendFromParent({ phxCall: true, live: true, callId: 'lc_1', cid: 'bob', ended: false, error: 'Turn failed', turns: [{ by: 'bob', text: 'Hello' }] });
    assert.ok(!cs.querySelector('[data-cs-log]').textContent.includes('First turn'), 'liveTurns rolled back');
    r.advance(1500);
    assert.equal(cs.querySelector('.qt-cs-status').textContent, 'Turn failed', 'error status held past 1s tick');
    r.advance(2500);
    assert.match(cs.querySelector('.qt-cs-status').textContent, /^\d\d:\d\d$/);
    r.sendFromParent({ phxBusy: false, kind: 'call', id: 'callTurn:lc_1', op: 'callTurn', ok: false, error: 'No active call.' });
    assert.equal(toastTxt(), 'No active call.');
    cs.querySelector('[data-act="hangup"]').click();
    r.advance(2000);
    // Next call resets secs to 00:00 when hung up during dial.
    liveBtn.click();
    cs.querySelector('[data-act="hangup"]').click();
    assert.equal(cs.querySelector('.qt-cs-status').textContent, 'Call ended · 00:00');
    r.advance(2000);

    // status: 'blocked' without d.blocked vs neutral unavailable no_answer.
    liveBtn.click();
    r.sendFromParent({ phxCall: true, live: true, cid: 'bob', answered: false, status: 'blocked' });
    assert.equal(cs.querySelector('.qt-cs-status').textContent, 'Blocked');
    assert.equal(cs.querySelector('[data-act="cs-vm"]').hidden, true);
    assert.equal(cs.querySelector('[data-act="cs-txt"]').hidden, true);
    assert.equal(cs.querySelector('[data-act="call-with-ai"]').hidden, true);

    liveBtn.click();
    r.sendFromParent({ phxCall: true, live: true, cid: 'bob', answered: false, blocked: false, status: 'no_answer', reason: 'unavailable', error: 'Could not reach Bob. They are currently unavailable.' });
    assert.equal(cs.querySelector('.qt-cs-status').textContent, 'No answer');
    assert.ok(!cs.querySelector('.qt-cs-status').textContent.includes('Blocked'));
    assert.ok(!cs.querySelector('.qt-cs-caption').textContent.toLowerCase().includes('blocked'));

    // Empty call-with-ai bails; dial without cid uses 3000ms.
    const aiCallBtn = cs.querySelector('[data-act="call-with-ai"]');
    const emptyDial = r.doc.createElement('button');
    emptyDial.dataset.act = 'dial';
    emptyDial.dataset.name = 'Unknown';
    r.root.querySelector('.qt-phone-shell').appendChild(emptyDial);
    r.timeoutDelays.length = 0;
    emptyDial.click();
    assert.ok(r.timeoutDelays.includes(3000) && !r.timeoutDelays.includes(30000));
    aiCallBtn.dataset.cid = '';
    aiCallBtn.dataset.number = '';
    r.posted.length = 0;
    aiCallBtn.fire('click');
    assert.equal(r.phxMsgs().length, 0, 'empty call-with-ai bails');

    // data-active-call restore: empty turns -> dial; turnsLeft === 0 -> ended; non-passcode lock restores on unlock.
    const rEmpty = runVm(e.renderPhone(th, { interactive: true, appData: { activeCall: { callId: 'ac_e', cid: 'bob', name: 'Bob', turns: [], maxTurns: 4 } } }));
    assert.equal(rEmpty.root.querySelector('.qt-callscreen').dataset.state, 'dial');
    rEmpty.pagehide();

    const rDone = runVm(e.renderPhone(th, { interactive: true, appData: { activeCall: { callId: 'ac_d', cid: 'bob', name: 'Bob', turns: [{ by: 'bob', text: 'Bye' }], maxTurns: 1 } } }));
    const csDone = rDone.root.querySelector('.qt-callscreen');
    assert.equal(csDone.dataset.state, 'result');
    assert.equal(csDone.querySelector('[data-cs-live]').hidden, true);
    rDone.pagehide();

    const rLock = runVm(e.renderPhone(th, {
        interactive: true,
        deviceState: { locked: true, passcode: '' },
        appData: { activeCall: { callId: 'ac_l', cid: 'bob', name: 'Bob', turns: [{ by: 'bob', text: 'Still here' }], maxTurns: 5 } },
    }));
    assert.equal(rLock.root.querySelector('.qt-callscreen').dataset.state, 'off');
    rLock.root.querySelector('[data-act="unlock"]').click();
    assert.equal(rLock.root.querySelector('.qt-callscreen').dataset.state, 'live');
    rLock.pagehide();

    // phxBusy send error clears .qt-sending/.qt-remote-typing and marks Failed.
    const chatIn = r.root.querySelector('.qt-input-real');
    chatIn.value = 'Ping';
    r.root.querySelector('[data-act="send"]').click();
    r.sendFromParent({ phxTyping: true });
    assert.ok(r.root.querySelector('.qt-sending'));
    assert.ok(r.root.querySelector('.qt-remote-typing'));
    r.sendFromParent({ phxBusy: false, kind: 'send', id: 'send', op: 'send', ok: false, error: 'Send failed' });
    assert.equal(r.root.querySelector('.qt-sending'), null);
    assert.equal(r.root.querySelector('.qt-remote-typing'), null);
    const metas = r.root.querySelectorAll('.qt-row-meta--right');
    assert.equal(metas[metas.length - 1].textContent, 'Failed');

    // phxStatus without .qt-sending does not overwrite older meta; Unavailable stays neutral; Error; Delivered hides notice.
    metas[metas.length - 1].textContent = '09:05 · Read';
    const notice = r.root.querySelector('[data-chat-notice]');
    r.sendFromParent({ phxStatus: 'Blocked', blocked: true, reason: 'you_blocked' });
    assert.equal(metas[metas.length - 1].textContent, '09:05 · Read');
    assert.equal(notice.hidden, false);
    r.sendFromParent({ phxStatus: 'Unavailable', blocked: false, reason: 'unavailable' });
    assert.equal(notice.hidden, false);
    assert.ok(!notice.textContent.toLowerCase().includes('blocked'));
    assert.ok(notice.textContent.toLowerCase().includes('unavailable'));
    r.sendFromParent({ phxStatus: 'Error', error: 'Attachment invalid.' });
    assert.equal(notice.textContent, 'Attachment invalid.');
    r.sendFromParent({ phxStatus: 'Delivered' });
    assert.equal(notice.hidden, true);
    r.pagehide();
});

test('P6B.2A-2 T4: snooping leave-no-trace, targetOrigin/ev.origin, malformed payloads & !interactive guards (M3, M4)', () => {
    const e = makeEngine();
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:00** Hi', '');

    // Snooping: no mail:markRead, no work:markRead (keeps NEW), no photoview, hidden/note unlock blocked, viewer canMut false.
    const snHtml = e.renderPhone(th, {
        interactive: true,
        snooping: true,
        extraFeeds: { mail: [{ id: 'm1', from: 'bob', subject: 'Hi', body: 'Body' }] },
        mailModel: { items: [{ id: 'm1', from: 'bob', subject: 'Hi', body: 'Body', read: false, folder: 'inbox' }], drafts: [], sent: [] },
        workModel: { signedIn: true, memos: [{ id: 'wm1', title: 'Memo', body: 'Text', read: false }], tasks: [], shifts: [], directory: [] },
        photoRoll: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }],
        notesModel: { items: [{ id: 'nl1', title: 'Vault', body: 'NOPE', locked: true, unlocked: false, hasPin: true }], deleted: [] },
    });
    const sn = runVm(snHtml);
    sn.posted.length = 0;
    sn.root.querySelector('[data-go="mail-0"]').click();
    const wRow = sn.root.querySelector('[data-screen="work"] [data-work-id="wm1"]');
    wRow.click();
    assert.equal(wRow.dataset.read, '0');
    assert.ok(wRow.textContent.includes('NEW'));
    const gCell = sn.root.querySelector('[data-screen="gallery"] .qg-cell');
    gCell.click();
    assert.equal(sn.root.querySelector('.qg-viewer [data-vop="del"]').hidden, true, 'viewer hides mut while snooping');
    // Inject synthetic hidden section while snooping.
    const fakeSec = sn.doc.createElement('div');
    fakeSec.dataset.albsec = 'hidden';
    fakeSec.innerHTML = '<div data-hidden-gate><input data-hidden-pin value="1234"><button type="button" data-act="photo-reveal-hidden">Reveal</button></div><div data-hidden-grid hidden></div>';
    sn.root.querySelector('[data-screen="gallery"]').appendChild(fakeSec);
    fakeSec.querySelector('[data-act="photo-reveal-hidden"]').click();
    sn.sendFromParent({ phxPhoto: { op: 'unlockHidden', ok: true, unlocked: true, items: [{ id: 'h1', src: 'https://example.com/h1.png' }] } });
    assert.equal(fakeSec.querySelectorAll('[data-hidden-grid] .qg-cell').length, 0);
    const snWrap = sn.root.querySelector('[data-note-id="nl1"]');
    let snUb = snWrap.querySelector('[data-note-unlocked]');
    if (!snUb) { snUb = sn.doc.createElement('div'); snUb.dataset.noteUnlocked = ''; snUb.hidden = true; snWrap.appendChild(snUb); }
    sn.sendFromParent({ phxNote: { op: 'unlock', ok: true, id: 'nl1', unlocked: true, note: { title: 'Vault', body: 'LEAK', img: 'https://example.com/leak.png' } } });
    assert.equal(snUb.textContent, '');
    assert.equal(snUb.hidden, true);
    assert.equal(snUb.querySelector('img'), null);
    assert.ok(!sn.phxMsgs().some(m => (m.phx === 'mail' && m.op === 'markRead') || (m.phx === 'work' && m.op === 'markRead') || m.phx === 'photoview' || m.phx === 'photo'));
    sn.pagehide();

    // photoview strips data: URI from src + targetOrigin = http://localhost:8000.
    const ownHtml = e.renderPhone(th, {
        interactive: true,
        deviceState: { passcode: '1234', locked: false },
        photoRoll: [{ id: 'vis1', img: 'vis1', caption: 'Harbor' }],
        photoAlbums: { hidden: [], hiddenUnlocked: false, hiddenHasPasscode: true, counts: { hidden: 1 } },
    });
    const r = runVm(ownHtml);
    const cell = r.root.querySelector('[data-screen="gallery"] .qg-cell');
    cell.dataset.src = 'data:image/png;base64,iVBORw0KGgo=';
    cell.click();
    const pvMsg = r.phxMsgs().find(m => m.phx === 'photoview');
    assert.ok(pvMsg && pvMsg.src === '', 'photoview omits data: URI');
    assert.ok(r.postedOrigins.length > 0 && r.postedOrigins.every(o => o === 'http://localhost:8000'));

    // Mismatched ev.origin (evil & undefined) rejected for all phx* messages.
    const shutter = r.root.querySelector('[data-act="snap"]');
    shutter.click();
    for (const badOrig of ['http://evil.example', undefined]) {
        r.sendFromParentOrigin({ phxPhoto: { op: 'unlockHidden', ok: true, items: [{ id: 'h1', src: 'https://example.com/h1.png' }] } }, badOrig);
        r.sendFromParentOrigin({ phxBadges: { apps: { chats: { unread: 99 } } } }, badOrig);
        r.sendFromParentOrigin({ phxBusy: false, kind: 'snap', id: 'snap', ok: true }, badOrig);
        r.sendFromParentOrigin({ phxShot: { ok: true, id: 's1', url: 'https://example.com/s1.png' } }, badOrig);
        r.sendFromParentOrigin({ phxCall: true, kind: 'hotline', number: '411', transcript: 'NOPE' }, badOrig);
        r.sendFromParentOrigin({ phxStatus: 'Error', error: 'SPOOF' }, badOrig);
    }
    assert.equal(r.root.querySelector('[data-albsec="hidden"]').dataset.hiddenUnlocked, '0');
    assert.ok(shutter.classList.contains('is-busy'));
    assert.notEqual(r.root.querySelector('.qt-app[data-seen="chats"]').dataset.badge, '99');
    assert.equal(r.root.querySelector('.qt-callscreen').dataset.state, 'off');
    assert.equal(r.root.querySelector('[data-chat-notice]').hidden, true);
    r.root.querySelector('[data-act="cc-lock"]').click();
    r.sendFromParentOrigin({ phxUnlock: true }, 'http://evil.example');
    assert.equal(r.root.querySelector('.qt-screen.is-active').dataset.screen, 'lock');

    // Array and malformed phx* payloads are safely ignored.
    for (const bad of [
        [],
        null,
        'str',
        { phxShare: [] },
        { phxPhoto: [] },
        { phxReader: { ok: true, page: [] } },
        { phxReader: { ok: true, page: 'bad' } },
        { phxNote: [] },
        { phxWeather: [] },
        { phxBadges: [] },
        { phxTyping: [] },
        { phxStatus: [] },
        { phxUnlock: 'yes' },
    ]) {
        assert.doesNotThrow(() => r.sendFromParent(bad));
    }
    assert.equal(r.root.querySelector('.qt-remote-typing'), null);
    assert.equal(r.root.querySelector('.qt-screen.is-active').dataset.screen, 'lock');
    r.pagehide();

    // about:srcdoc uses parent.location.origin; fully opaque uses '*' and accepts source: parent.
    const rSrc = runVm(ownHtml, { locOrigin: 'null', winOrigin: 'null', parentOrigin: 'http://localhost:8000' });
    assert.ok(rSrc.postedOrigins.length > 0 && rSrc.postedOrigins.every(o => o === 'http://localhost:8000'));
    rSrc.pagehide();

    const rOpq = runVm(ownHtml, { locOrigin: 'null', winOrigin: 'null', parentOrigin: null });
    assert.ok(rOpq.postedOrigins.length > 0 && rOpq.postedOrigins.every(o => o === '*'));
    rOpq.sendFromParentOrigin({ phxStatus: 'Error', error: 'Opaque ok' }, 'null');
    assert.equal(rOpq.root.querySelector('[data-chat-notice]').textContent, 'Opaque ok');
    rOpq.pagehide();

    // interactive: false synthetic frame posts 0 phx messages, spawns 0 FileReaders, leaves shutter & wx-unit unchanged.
    const synHtml = `<div class="qt-phone-frame" data-owner="ALICE" data-interactive="0"><div class="qt-phone-shell">
      <div class="qt-screen is-active" data-screen="chat">
        <div data-cam-root><input type="file" data-cam-upload><button type="button" data-act="snap">Snap</button></div>
        <input data-compose="social" value="hi"><button type="button" data-act="postattach" data-app="social">A</button><button type="button" data-act="post" data-app="social">P</button>
        <button type="button" data-act="newnote" data-app="notes">N</button>
        <button type="button" data-act="refreshfeed" data-app="news" data-kind="news">R</button>
        <button type="button" data-act="openchat" data-ckey="D:alice+bob">O</button>
        <button type="button" data-act="newchat" data-cid="bob">NC</button>
        <input class="qt-input-real" value="hello"><button type="button" data-act="send">S</button>
        <textarea data-note="k1" data-app="notes">legacy</textarea>
        <button type="button" data-act="setaction" data-key="x">SA</button>
        <button type="button" data-act="editgroup" data-group="Night Crew">EG</button>
        <button type="button" data-act="cc-toggle" data-key="dnd">CC</button>
        <input type="range" data-cc-range="brightness" value="50">
        <input type="checkbox" data-set="sound">
        <div data-wx-root data-units="F"><button type="button" class="is-on" data-act="wx-unit" data-unit="F" aria-pressed="true">F</button><button type="button" data-act="wx-unit" data-unit="C" aria-pressed="false">C</button></div>
        <div data-albsec="hidden"><input data-hidden-pin value="1234"><button type="button" data-act="photo-reveal-hidden">Rev</button></div>
      </div>
    </div></div>`;
    const rIn = runVm(synHtml);
    const inUp = rIn.root.querySelector('[data-cam-upload]');
    inUp.files = [{ name: 'a.png', type: 'image/png', size: 100 }];
    inUp.fire('change');
    for (const act of ['postattach', 'post', 'newnote', 'snap', 'refreshfeed', 'openchat', 'newchat', 'send', 'setaction', 'editgroup', 'cc-toggle', 'photo-reveal-hidden']) {
        rIn.root.querySelector(`[data-act="${act}"]`).click();
    }
    rIn.root.querySelector('[data-note="k1"]').fire('focusout');
    rIn.root.querySelector('[data-cc-range]').fire('change');
    rIn.root.querySelector('[data-set]').fire('change');
    const wxC = rIn.root.querySelector('[data-act="wx-unit"][data-unit="C"]');
    wxC.click();
    assert.equal(rIn.phxMsgs().length, 0, 'no phx messages when !interactive');
    assert.equal(rIn.fileReaders.length, 0, 'no FileReader spawned when !interactive');
    assert.equal(rIn.root.querySelector('[data-act="snap"]').classList.contains('is-busy'), false);
    assert.equal(wxC.classList.contains('is-on'), false);
    assert.equal(wxC.getAttribute('aria-pressed'), 'false');
    rIn.pagehide();
});

test('P6B.2A-2 T5: FileReader, safeImg, stories, clipboard, gestures, broken images, txtt, timers & mini-DOM (M5, M6, L1–L4, L7, T4, T5)', async () => {
    const e = makeEngine({}, { images: { p1: 'https://example.com/p1.png' } });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:00** [SOCIAL:p1|Look]\n[bob] 09:01** [SOCIAL-pic|Alt]\n[bob] 09:02** Select me', '');
    const html = e.renderPhone(th, {
        interactive: true,
        extraFeeds: {
            social: [{ id: 'sp1', by: 'bob', img: 'p1', text: 'Sunset caption' }],
        },
        socialStories: [
            { id: 'st1', by: 'bob', text: 'One', bg: '#123456', img: 'https://example.com/s1.png' },
            { id: 'st2', by: 'bob', text: 'Two', bg: 'rgb(10, 20, 30)' },
            { id: 'st3', by: 'bob', text: 'Three', bg: 'hsl(200, 50%, 40%)' },
            { id: 'st4', by: 'bob', text: 'Four', bg: 'url(javascript:alert(1))' },
        ],
        interactions: {
            callLogs: [{ id: 'cl1', cid: 'bob', name: 'Bob', number: '555-0101', direction: 'in', status: 'missed', stamp: '08:30' }],
        },
    });
    const r = runVm(html);
    const up = r.root.querySelector('[data-cam-upload]');
    const shutter = r.root.querySelector('[data-act="snap"]');

    // FileReader validation: reject bad sizes and encoded .svg; accept avif and bmp.
    for (const bad of [
        { name: 'a.png', type: 'image/png', size: 0 },
        { name: 'a.png', type: 'image/png', size: -1 },
        { name: 'a.png', type: 'image/png', size: NaN },
        { name: 'a.png', type: 'image/png', size: undefined },
        { name: 'a.png', type: 'image/png', size: 5242881 },
        { name: 'a.%73vg', type: 'image/png', size: 100 },
    ]) {
        up.files = [bad];
        up.fire('change');
    }
    assert.equal(r.fileReaders.length, 0, 'invalid upload files rejected');
    for (const [ext, mime] of [['avif', 'image/avif'], ['bmp', 'image/bmp']]) {
        assert.ok(RASTER_MIMES.includes(mime));
        up.files = [{ name: `ok.${ext}`, type: mime, size: 64, _dataUrl: `data:${mime};base64,AAAA` }];
        up.fire('change');
        r.advance(5);
        assert.ok(r.phxMsgs().some(m => m.phx === 'camera' && m.op === 'upload' && m.name === `ok.${ext}`));
        r.sendFromParent({ phxShot: { ok: true, uploaded: true, id: `u_${ext}`, url: `https://example.com/${ext}.png` } });
    }
    // Concurrent upload blocked while busy; abort on pagehide; forced onload after lock ignored.
    up.files = [{ name: 'm1.png', type: 'image/png', size: 64, _manual: true }];
    up.fire('change');
    const frCount = r.fileReaders.length;
    up.files = [{ name: 'm2.png', type: 'image/png', size: 64, _manual: true }];
    up.fire('change');
    assert.equal(r.fileReaders.length, frCount, 'concurrent upload blocked while busy');
    r.pagehide();
    assert.equal(r.fileReaders[frCount - 1].aborted, true, 'FileReader aborted on pagehide');
    assert.equal(shutter.classList.contains('is-busy'), false);

    // safeImg rejects non-base64 data:, query-param .svg, encoded .svg, double-encoded .svg, javascript:.
    const probe = r.doc.createElement('div');
    probe.dataset.act = 'view';
    probe.dataset.cap = 'probe';
    r.root.querySelector('.qt-phone-shell').appendChild(probe);
    for (const badUrl of [
        'data:image/png;utf8,abc',
        '/thumbnail?file=x.svg&v=1',
        'https://x.com/a.%73vg',
        'https://x.com/a%252esvg',
        'javascript:alert(1)',
    ]) {
        probe.dataset.src = badUrl;
        probe.click();
        assert.equal(r.root.querySelector('.qg-viewer img').hasAttribute('src'), false, `safeImg rejects ${badUrl}`);
        r.root.querySelector('.qg-viewer [data-vop="close"]').click();
    }

    // openStoryViewer: [null, false] starts no interval; bg & img src reset; is-viewed only after all slides.
    const badRing = r.doc.createElement('button');
    badRing.dataset.act = 'story-open';
    badRing.dataset.stories = JSON.stringify([null, false]);
    r.root.querySelector('.qt-phone-shell').appendChild(badRing);
    const ivBefore = r.intervals.size;
    badRing.click();
    assert.equal(r.root.querySelector('.qs-story-viewer'), null);
    assert.equal(r.intervals.size, ivBefore);

    const ring = r.root.querySelector('[data-screen="social"] [data-act="story-open"]');
    ring.dataset.stories = JSON.stringify([
        { id: 'st1', by: 'bob', text: 'One', bg: '#123456', img: 'https://example.com/s1.png' },
        { id: 'st2', by: 'bob', text: 'Two', bg: 'rgb(10, 20, 30)' },
        { id: 'st3', by: 'bob', text: 'Three', bg: 'hsl(200, 50%, 40%)' },
        { id: 'st4', by: 'bob', text: 'Four', bg: 'url(javascript:alert(1))' },
    ]);
    ring.classList.remove('is-viewed');
    ring.click();
    const sv = r.root.querySelector('.qs-story-viewer');
    const svImg = sv.querySelector('.qs-sv-body img');
    const nextBtn = sv.querySelectorAll('.qs-sv-foot button').find(b => b.textContent.includes('Next'));
    assert.equal(sv.style.backgroundColor, '#123456');
    assert.equal(svImg.src, 'https://example.com/s1.png');
    assert.equal(ring.classList.contains('is-viewed'), false);
    nextBtn.click();
    assert.equal(sv.style.backgroundColor, 'rgb(10, 20, 30)');
    assert.equal(svImg.hasAttribute('src'), false, 'text-only slide removes img src');
    assert.equal(ring.classList.contains('is-viewed'), false);
    nextBtn.click();
    assert.equal(sv.style.backgroundColor, 'hsl(200, 50%, 40%)');
    nextBtn.click();
    assert.equal(sv.style.backgroundColor, '', 'invalid story.bg resets to empty');
    assert.equal(ring.classList.contains('is-viewed'), true, 'is-viewed set after final slide');
    nextBtn.click();
    assert.equal(r.root.querySelector('.qs-story-viewer'), null);

    // Combined click+click+dblclick on photo post produces 1 like and 1 action containing .qs-cap text.
    const dblEl = r.root.querySelector('[data-screen="social"] [data-act="dbl"]');
    assert.ok(dblEl);
    r.posted.length = 0;
    dblEl.click();
    r.advance(50);
    dblEl.click();
    dblEl.fire('dblclick');
    const likes = r.phxMsgs().filter(m => m.phx === 'social' && m.op === 'like');
    const acts = r.phxMsgs().filter(m => m.phx === 'action');
    assert.equal(likes.length, 1);
    assert.equal(acts.length, 1);
    assert.ok(String(acts[0].text || '').includes('Sunset caption'), 'like action uses .qs-cap before .qs-media');

    // openPhoneQuick focuses [data-qp-qtext] after unhiding.
    const qBtn = r.root.querySelector('[data-act="qp-vm-open"]');
    assert.ok(qBtn);
    qBtn.click();
    assert.equal(r.doc.activeElement, r.root.querySelector('[data-qp-qtext]'));

    // Bubble long-press on [SOCIAL:] opens menu and release click does not open lightbox; [SOCIAL-pic] omits textarea; selection skips menu.
    const bubs = r.root.querySelectorAll('[data-screen="chat"] .qt-bubble[data-raw]');
    const socBub = bubs.find(b => String(b.dataset.raw || '').includes('[SOCIAL:'));
    const socView = socBub.querySelector('[data-act="view"]') || socBub;
    socView.fire('pointerdown');
    r.advance(650);
    assert.ok(r.root.querySelector('.qt-msgmenu'));
    socView.fire('pointerup');
    socView.click();
    assert.equal(r.root.querySelector('.qg-viewer').classList.contains('is-on'), false, 'release click after long-press does not open lightbox');
    r.root.querySelector('.qt-phone-shell').fire('click');

    const dashBub = r.doc.createElement('div');
    dashBub.className = 'qt-bubble';
    dashBub.dataset.raw = '[SOCIAL-pic]';
    dashBub.dataset.own = '1';
    dashBub.textContent = 'Social dash';
    socBub.parentNode.appendChild(dashBub);
    dashBub.click();
    assert.ok(r.root.querySelector('.qt-msgmenu'), '[SOCIAL-...] opens menu');
    assert.equal(r.root.querySelector('.qt-msgmenu textarea'), null, '[SOCIAL-...] omits edit textarea');
    r.root.querySelector('.qt-phone-shell').fire('click');

    const selBub = bubs.find(b => b.textContent.includes('Select me'));
    r.setSelection('hi');
    selBub.click();
    assert.equal(r.root.querySelector('.qt-msgmenu'), null, 'single tap with text selection skips menu');
    r.setSelection('');

    // hideBrokenImg: .qt-mini gets qt-photo-missing; meme <img> with empty data-fba/data-fbb gets visibility hidden.
    const mini = r.doc.createElement('div');
    mini.className = 'qt-mini';
    const miniImg = r.doc.createElement('img');
    miniImg.dataset.socialImg = '1';
    mini.appendChild(miniImg);
    r.root.querySelector('.qt-phone-shell').appendChild(mini);
    miniImg.fire('error');
    assert.ok(mini.classList.contains('qt-photo-missing'));

    const memeImg = r.doc.createElement('img');
    memeImg.dataset.fba = '';
    memeImg.dataset.fbb = '';
    r.root.querySelector('.qt-phone-shell').appendChild(memeImg);
    memeImg.fire('error');
    assert.equal(memeImg.style.visibility, 'hidden');

    // Forced FileReader onload after cc-lock is ignored.
    up.files = [{ name: 'late.png', type: 'image/png', size: 64, _manual: true }];
    up.fire('change');
    const lateFr = r.fileReaders[r.fileReaders.length - 1];
    r.root.querySelector('[data-act="cc-lock"]').click();
    r.posted.length = 0;
    lateFr.finish(true);
    assert.ok(!r.phxMsgs().some(m => m.phx === 'camera' && m.op === 'upload'));
    r.pagehide();

    // Clipboard fallback & error handling.
    const rCb1 = runVm(html, { clipboardReject: true });
    rCb1.sendFromParent({ phxShare: { ok: true, target: 'copy', copyText: 'hello' } });
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual(rCb1.execCopied, ['hello']);
    assert.equal(rCb1.root.querySelector('.qt-toast').textContent, 'Copied to clipboard');
    rCb1.pagehide();

    const rCb2 = runVm(html, { clipboardReject: true, execCommandThrows: true });
    rCb2.sendFromParent({ phxShare: { ok: true, target: 'copy', copyText: 'hello' } });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(rCb2.doc.body.children.filter(c => c.tagName === 'TEXTAREA').length, 0, 'no leaked textarea');
    assert.equal(rCb2.root.querySelector('.qt-toast').textContent, 'Could not copy to clipboard');
    rCb2.pagehide();

    const rCb3 = runVm(html, { hasClipboard: false, execCommandResult: false });
    rCb3.sendFromParent({ phxShare: { ok: true, target: 'copy', copyText: 'hello' } });
    assert.equal(rCb3.root.querySelector('.qt-toast').textContent, 'Could not copy to clipboard');
    rCb3.pagehide();

    // txtt toMs keeps 500 as 500 (not 500000); setTyping strips javascript: avatar; pagehide clears GLITCH/DEAD/ALERT/txtt/toast/snap/inline search.
    const fxHtml = `<div class="qt-phone-frame" data-owner="ALICE" data-interactive="0" data-fx="GLITCH DEAD ALERT">
      <div class="qt-phone-shell">
        <div class="qt-fx"></div><div class="qt-overlay-glitch"></div><div class="qt-dead"></div>
        <div class="qt-banner">Alert</div>
        <div class="qt-screen is-active" data-screen="chat">
          <div class="qt-txtt-block" data-txtt-id="t5" data-typing-ms="500">
            <div data-role="txtt-typing-row"><img data-role="txtt-typing-avatar"></div>
            <div data-role="txtt-message" data-speaker-key="BOB" data-avatar-src="javascript:alert(1)">Hi</div>
          </div>
          <input data-search="browser" value="first"><div data-results="browser"></div>
        </div>
      </div>
    </div>`;
    const rFx = runVm(fxHtml);
    assert.ok(rFx.timeoutDelays.includes(500) && !rFx.timeoutDelays.includes(500000));
    assert.equal(rFx.root.querySelector('[data-role="txtt-typing-avatar"]').hasAttribute('src'), false);
    const sIn = rFx.root.querySelector('[data-search]');
    sIn.fire('keydown', { key: 'Enter' });
    rFx.advance(300);
    sIn.value = 'second';
    sIn.fire('keydown', { key: 'Enter' });
    rFx.advance(500);
    assert.ok(!rFx.root.querySelector('[data-results]').textContent.includes('first'), 'repeat inline search cancels earlier timer');
    rFx.pagehide();
    assert.equal(rFx.timers.size, 0, 'pagehide clears all FX/txtt/search timers');
    assert.equal(rFx.intervals.size, 0, 'pagehide clears all intervals');

    const rSnap = runVm(html);
    rSnap.root.querySelector('[data-act="snap"]').click();
    assert.ok(rSnap.timers.size > 0, 'snap flash/toast/busy timers scheduled');
    rSnap.pagehide();
    assert.equal(rSnap.timers.size, 0, 'pagehide clears snap and toast timers');
    assert.equal(rSnap.intervals.size, 0);

    // Mini-DOM self-checks.
    const md = createMiniDom();
    md.body.innerHTML = '<div class="a">one<b>two</b>three</div><div class="a b" data-k="v"></div><input type="checkbox" checked><select><option value="Spire Peak">Spire Peak</option></select>';
    assert.throws(() => md.querySelector('div['), SyntaxError);
    assert.throws(() => md.querySelector('div:bogus'), SyntaxError);
    assert.equal(md.querySelectorAll('.a:not(.b)').length, 1);
    assert.equal(md.querySelectorAll('input:checked').length, 1);
    assert.equal(md.querySelectorAll("[data-k='v']").length, 1);
    const sel = md.querySelector('select');
    sel.value = 'spire peak';
    assert.equal(sel.value, '');
    sel.value = 'Spire Peak';
    assert.equal(sel.value, 'Spire Peak');
    const firstDiv = md.querySelector('.a');
    assert.equal(firstDiv.textContent, 'onetwothree');
    firstDiv.append('!');
    assert.equal(firstDiv.textContent, 'onetwothree!');
    firstDiv.hidden = true;
    assert.equal(firstDiv.hasAttribute('hidden'), true);
    firstDiv.removeAttribute('hidden');
    assert.equal(firstDiv.hidden, false);
});

test('P6B.2A-2 T6: weather, refresh:false sync, camera, reader, calendar, mail, work, forum, share, group jump & 16 aria-pressed (H6, M7–M9, N2, 2A-1 §6–§7)', () => {
    const e = makeEngine({}, {
        images: {
            vis1: 'https://example.com/vis1.png',
            vis2: 'https://example.com/vis2.png',
            cam0: 'https://example.com/cam0.png',
        },
        settings: { fillerMode: 'off' },
    });
    const th = e.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 09:00** Hey', '');
    const html = e.renderPhone(th, {
        interactive: true,
        shareTargets: [{ id: 'dm', label: 'DM' }, { id: 'group', label: 'Group' }, { id: 'mail', label: 'Mail' }],
        history: [
            { ckey: 'D:alice+cara', kind: 'dm', members: ['alice', 'cara'], lines: [{ sid: 'cara', text: 'Yo' }] },
        ],
        badges: { chats: { unread: 0, threads: { 'D:alice+cara': 0 } } },
        mailModel: {
            items: [{ id: 'm1', from: 'bob', subject: 'Hi', body: 'Body', read: false, starred: false, folder: 'inbox' }],
            drafts: [{
                id: 'dr_att', to: 'bob', subject: 'With att', body: 'See attached',
                img: 'unlisted_img_9',
                attachments: [{ kind: 'file', name: 'ledger.pdf', snippet: 'Q3' }],
            }],
            sent: [],
        },
        extraFeeds: {
            mail: [{ id: 'm1', from: 'bob', subject: 'Hi', body: 'Body' }],
            news: [{ id: 'n1', title: 'News 1', body: 'Body 1' }, { id: 'n2', title: 'News 2', body: 'Body 2' }],
            social: [{ id: 's1', by: 'bob', text: 'Soc 1' }],
            forum: [{ id: 'f1', title: 'Forum 1', body: 'Body', community: 'general', flair: 'Hot' }],
            jobs: [{ id: 'j1', title: 'Courier', reward: '$120' }, { id: 'j2', title: 'Volunteer' }],
            camera: [{ id: 'cam0', img: 'cam0', caption: 'Old shot' }],
        },
        photoRoll: [
            { id: 'vis1', img: 'vis1', caption: 'FavOne', favorite: true },
            { id: 'vis2', img: 'vis2', caption: 'PlainTwo', favorite: false },
        ],
        photoAlbums: {
            all: [{ id: 'vis1', img: 'vis1', caption: 'FavOne' }, { id: 'vis2', img: 'vis2', caption: 'PlainTwo' }],
            favorites: [{ id: 'vis1', img: 'vis1', caption: 'FavOne' }],
        },
        workModel: {
            signedIn: true,
            memos: [{ id: 'wm1', title: 'Memo 1', body: 'Read me', read: false }],
            tasks: [{ id: 'tk1', title: 'Task 1', done: false }],
            shifts: [],
            directory: [],
            kpis: { unreadMemos: 1, openTasks: 1, clearance: 2, display: { unreadMemos: 1, openTasks: 1, clearance: 2 } },
        },
        notesModel: {
            items: [{ id: 'nt1', title: 'OldTitle', body: 'OldBody', pinned: false, checklist: [{ id: 'ck1', text: 'Item', done: false }] }],
            deleted: [],
        },
        calendarItems: [
            { id: 'ev1', title: 'Meet', date: '2026-05-15', time: '18:00', layer: 'personal', editable: true, kind: 'meeting', with: ['bob', 'cara'], remind: true },
            { id: 'ev2', title: 'Gala', date: '2026-05-15', time: '20:00', layer: 'world' },
        ],
        weatherModel: {
            today: '2026-05-12', units: 'F', location: 'Old Harbor', area: 'Old Harbor', areas: ['Old Harbor', 'Spire Peak'],
            current: { cond: 'sunny', f: 68, hi: 72, lo: 55 },
            week: [{ date: '2026-05-12', day: 'Tue', today: true, cond: 'sunny', hi: 72, lo: 55 }],
        },
        interactions: {
            voicemails: [{ id: 'vm1', from: 'bob', transcript: 'Call back', direction: 'in', read: false }],
            callLogs: [{ id: 'cl1', cid: 'bob', name: 'Bob', direction: 'out', status: 'answered', stamp: '08:00' }],
        },
    });
    const r = runVm(html);
    const toastTxt = () => { const t = r.root.querySelector('.qt-toast'); return (t && t.classList.contains('is-on')) ? t.textContent : ''; };

    // H6: chat-jump-group on unstarted library group posts chat:compose with full members, group, vibe.
    const grpChip = r.root.querySelector('[data-act="chat-jump-group"][data-group="Night Crew"]');
    assert.ok(grpChip, 'library group chip rendered');
    grpChip.click();
    const grpMsg = r.phxMsgs().find(m => m.phx === 'chat' && m.op === 'compose' && m.group === 'Night Crew');
    assert.ok(grpMsg, 'posts chat:compose (not openchat)');
    assert.deepEqual([...grpMsg.members].sort(), ['alice', 'bob', 'cara']);
    assert.equal(grpMsg.vibe, 'banter');

    // M7: phxWeather fuzz (nulls, non-finite f, bad wind, 200 hourly capped at 72, pinEl after place, case-insensitive select, !ok revert).
    const wxRoot = r.root.querySelector('[data-wx-root]');
    const hugeHourly = [null, 'bad', { hour: 1, time: '01:00', f: NaN }, ...Array.from({ length: 197 }, (_, i) => ({ hour: i % 24, time: '12:00', f: 50 + (i % 10) }))];
    r.sendFromParent({
        phxWeather: {
            ok: true, unit: 'F', area: 'spire peak',
            model: {
                today: '2026-05-12', units: 'F', location: 'Spire Peak', area: 'spire peak',
                areas: ['Old Harbor', 'Spire Peak'],
                current: { cond: 'sunny', f: 60, hi: 65, lo: 45, src: 'user' },
                wind: { kph: NaN, mph: 'bad' },
                advisories: [null, 42],
                hourly: hugeHourly,
                week: [null, { date: '2026-05-12', day: 'Tue', today: true, cond: 'sunny', hi: 65, lo: 45, src: 'user' }],
                next: [null, false],
            },
        },
    });
    assert.equal(wxRoot.querySelector('[data-wx-area]').value, 'Spire Peak');
    const hrs = wxRoot.querySelectorAll('.qw-hr');
    assert.equal(hrs.length, 72, 'hourly capped at 72');
    assert.ok(wxRoot.querySelectorAll('.qw-hbar i').every(i => !String(i.style.height || '').includes('NaN')));
    const placeEl = wxRoot.querySelector('[data-wx-place]');
    assert.ok(placeEl.nextElementSibling && placeEl.nextElementSibling.classList.contains('qw-pin'), 'pinEl placed directly after [data-wx-place]');
    assert.ok(wxRoot.querySelector('.qw-metrics').textContent.includes('—'));
    const wxF = wxRoot.querySelector('[data-act="wx-unit"][data-unit="F"]');
    const wxC = wxRoot.querySelector('[data-act="wx-unit"][data-unit="C"]');
    wxC.click();
    assert.equal(wxC.getAttribute('aria-pressed'), 'true');
    assert.equal(wxF.getAttribute('aria-pressed'), 'false');
    r.sendFromParent({ phxWeather: { ok: false, error: 'Bad unit' } });
    assert.equal(wxC.classList.contains('is-on'), false);
    assert.equal(wxC.getAttribute('aria-pressed'), 'false');
    assert.equal(wxF.classList.contains('is-on'), true);
    assert.equal(wxF.getAttribute('aria-pressed'), 'true');
    assert.equal(toastTxt(), 'Bad unit');

    // M8: applyBadgePayload & show('chat') sync li.dataset.unread + Unread filter.
    const caraLi = r.root.querySelector('.qt-li[data-ckey="D:alice+cara"]');
    const bobLi = r.root.querySelector(`.qt-li[data-ckey="${th.ckey}"]`);
    r.sendFromParent({ phxBadges: { chats: { 'D:alice+cara': 2, [th.ckey]: 1 } } });
    assert.equal(caraLi.dataset.unread, '1');
    assert.equal(bobLi.dataset.unread, '1');
    assert.equal(caraLi.querySelector('.qt-unread').textContent, '2');
    const unreadChip = r.root.querySelector('[data-screen="chats"] [data-chat-filter="unread"]');
    assert.ok(unreadChip);
    unreadChip.click();
    assert.notEqual(caraLi.style.display, 'none');
    assert.notEqual(bobLi.style.display, 'none');
    bobLi.click();
    assert.equal(bobLi.dataset.unread, '0');
    assert.equal(bobLi.style.display, 'none');

    // M8: news-save, social-save (+ duplicate like), forum-save, photo fav, br-bookmark, br-tab-from-reader.
    const nSave = r.root.querySelector('[data-act="news-save"][data-id="n1"]');
    nSave.click();
    assert.equal(nSave.getAttribute('aria-pressed'), 'true');
    assert.ok(r.root.querySelector('[data-pane="news-saved"]').textContent.includes('News 1'));

    const sSave = r.root.querySelector('[data-act="social-save"][data-id="s1"]');
    sSave.click();
    assert.equal(sSave.getAttribute('aria-pressed'), 'true');
    assert.ok(r.root.querySelector('[data-pane="social-saved"]').textContent.includes('Soc 1'));
    const sLikes = r.root.querySelectorAll('[data-act="like"][data-id="s1"]');
    assert.ok(sLikes.length >= 2, 'duplicate like button in feed and saved');
    sLikes[0].click();
    assert.ok(sLikes.every(b => b.classList.contains('is-on') && b.getAttribute('aria-pressed') === 'true'));

    const fSave = r.root.querySelector('[data-act="forum-save"][data-id="f1"]');
    fSave.click();
    assert.equal(fSave.getAttribute('aria-pressed'), 'true');
    assert.ok(r.root.querySelector('[data-pane="forum-saved"]').textContent.includes('Forum 1'));

    const vis2Cell = r.root.querySelector('[data-screen="gallery"] .qg-cell[data-photo-id="vis2"]');
    vis2Cell.click();
    r.root.querySelector('.qg-viewer [data-vop="fav"]').click();
    assert.ok(vis2Cell.querySelector('.qg-fav'));
    assert.equal(r.root.querySelectorAll('[data-albsec="favorites"] .qg-cell').length, 2);
    r.root.querySelector('.qg-viewer [data-vop="close"]').click();

    // M9: Reader 'Loading…' excluded from lastReaderPage/bookmark, cleared on !ok, br-bookmark resets, br-tab-from-reader refresh:true, search empty & stale.
    const openBtn = r.doc.createElement('button');
    openBtn.dataset.act = 'br-open';
    openBtn.dataset.app = 'browser';
    openBtn.dataset.url = 'https://aether.net/p1';
    openBtn.dataset.title = 'Page One';
    r.root.querySelector('.qt-phone-shell').appendChild(openBtn);
    openBtn.click();
    const rd = r.root.querySelector('[data-br-reader]');
    assert.equal(rd.querySelector('[data-br-rbody]').textContent, 'Loading…');
    assert.equal(JSON.parse(rd.dataset.page).snippet, '');
    r.sendFromParent({ phxReader: { ok: false, error: 'Not found.' } });
    assert.equal(rd.querySelector('[data-br-rbody]').textContent, '');
    const bmBtn = rd.querySelector('[data-act="br-bookmark"]');
    bmBtn.click();
    assert.ok(bmBtn.classList.contains('is-on'));
    const bmMsg = r.phxMsgs().find(m => m.phx === 'browser' && m.op === 'bookmark');
    assert.equal(bmMsg.snippet, '');
    assert.ok(r.root.querySelector('[data-screen="browser"] .qbr-bms').textContent.includes('Page One'));
    rd.querySelector('[data-act="br-tab-from-reader"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'browser' && m.op === 'tabOpen' && m.refresh === true));
    openBtn.dataset.url = 'https://aether.net/p2';
    openBtn.dataset.title = 'Page Two';
    openBtn.click();
    assert.equal(bmBtn.classList.contains('is-on'), false, 'br-bookmark resets on new page');

    const brIn = r.root.querySelector('[data-screen="browser"] [data-search]');
    const brOut = r.root.querySelector('[data-screen="browser"] [data-results]');
    brIn.value = 'fresh';
    r.root.querySelector('[data-screen="browser"] [data-act="br-search"]').click();
    r.sendFromParent({ phxSearch: true, app: 'browser', q: 'stale', results: [{ title: 'STALE_HIT', url: 'https://a.net' }] });
    assert.ok(!brOut.textContent.includes('STALE_HIT'));
    r.sendFromParent({ phxSearch: true, app: 'browser', q: 'fresh', results: [] });
    assert.ok(brOut.textContent.includes('No results found.'));

    // M8: note-save / note-tint sync card title, tint, folder, tags, data-share-item.
    const ntWrap = r.root.querySelector('[data-note-wrap][data-note-id="nt1"]');
    ntWrap.querySelector('[data-note-title]').value = 'NewTitle';
    ntWrap.querySelector('[data-note]').value = 'NewBody';
    ntWrap.querySelector('[data-note-folder]').value = 'Leads';
    ntWrap.querySelector('[data-note-tags]').value = 'alpha, beta';
    ntWrap.querySelector('[data-act="note-tint"][data-tint="sage"]').click();
    ntWrap.querySelector('[data-act="note-save"]').click();
    const ntCard = r.root.querySelector('[data-note-card="nt1"]');
    assert.ok(ntCard.querySelector('b').textContent.includes('NewTitle'));
    assert.equal(ntCard.dataset.tint, 'sage');
    assert.equal(ntCard.dataset.folder, 'Leads');
    assert.ok(ntCard.textContent.includes('#alpha'));
    const ntShare = JSON.parse(ntWrap.querySelector('[data-act="share"]').dataset.shareItem);
    assert.equal(ntShare.title, 'NewTitle');
    assert.equal(ntShare.body, 'NewBody');

    // M8: work KPIs & vm-read toggle.
    const wScr = r.root.querySelector('[data-screen="work"]');
    const kpis = () => wScr.querySelectorAll('.qwk-kpi b').map(b => b.textContent);
    assert.deepEqual(kpis().slice(0, 2), ['1', '1']);
    wScr.querySelector('[data-work-id="wm1"]').click();
    assert.equal(kpis()[0], '0');
    wScr.querySelector('[data-act="work-unread"]').click();
    assert.equal(kpis()[0], '1');
    const wkTask = wScr.querySelector('[data-act="work-task-toggle"]');
    wkTask.click();
    assert.equal(wkTask.getAttribute('aria-pressed'), 'true');
    assert.equal(kpis()[1], '0');

    const vmRow = r.root.querySelector('[data-pane="phone-vm"] .qp-vm');
    const vmBtn = vmRow.querySelector('[data-act="vm-read"]');
    vmBtn.click();
    assert.ok(!vmRow.textContent.includes('· Unread'));
    vmBtn.click();
    assert.ok(vmRow.textContent.includes('· Unread'));

    // Camera: phxShot dataset, cam-send id || key, cam-retake soft-delete & revert, cam-done refresh.
    const cam = r.root.querySelector('[data-cam-root]');
    const cThumb = cam.querySelector('.qc-thumb');
    const cView = cam.querySelector('[data-cam-view]');
    const cCnt = cam.querySelector('.qc-photos small');
    assert.ok(cCnt);
    const prevId = cThumb.dataset.photoId;
    const prevCnt = cCnt.textContent;
    r.sendFromParent({ phxShot: { ok: true, id: 'id_99', key: 'key_77', img: 'img_99', url: 'https://example.com/99.png', caption: 'Fresh' } });
    for (const el of [cThumb, cView]) {
        assert.equal(el.dataset.photoMut, '1');
        assert.equal(el.dataset.photoId, 'id_99');
        assert.equal(el.dataset.photoKey, 'key_77');
        assert.equal(el.dataset.photoImg, 'img_99');
        assert.equal(el.dataset.rawCap, 'Fresh');
    }
    assert.notEqual(cCnt.textContent, prevCnt);
    cam.querySelector('[data-act="cam-send"]').click();
    const sh = r.root.querySelector('[data-share-sheet]');
    assert.equal(sh.hidden, false);
    sh.querySelector('[data-act="share-pick"][data-target="dm"]').click();
    sh.querySelector('[data-share-recip]').value = 'dm:bob';
    sh.querySelector('[data-act="share-send-chat"]').click();
    const camShare = r.phxMsgs().find(m => m.phx === 'share');
    assert.ok(camShare);
    assert.equal(camShare.item.img, 'id_99');
    sh.fire('keydown', { key: 'Escape' });

    r.posted.length = 0;
    cam.querySelector('[data-act="cam-retake"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'photo' && m.op === 'delete' && m.id === 'id_99' && m.refresh === false));
    assert.ok(!r.phxMsgs().some(m => m.op === 'purge'));
    assert.equal(cThumb.dataset.photoId, prevId);
    assert.equal(cView.dataset.photoId, prevId);
    assert.equal(cCnt.textContent, prevCnt);

    r.sendFromParent({ phxShot: { ok: true, id: 'id_100', url: 'https://example.com/100.png', caption: 'Keep' } });
    r.posted.length = 0;
    cam.querySelector('[data-act="cam-done"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'camera' && m.op === 'refresh'));

    // Calendar: cal-edit -> cal-save preserves kind/with/remind (hasOwn safe); cal-new resets date; empty date/day stays open; syncCalLayers; year 0000 Feb = 29 days.
    const calForm = r.root.querySelector('[data-cal-form]');
    const protoIn = r.doc.createElement('input');
    protoIn.dataset.calf = 'toString';
    calForm.appendChild(protoIn);
    r.root.querySelector('[data-act="cal-edit"]').click();
    assert.equal(protoIn.value, '', 'cal-edit uses hasOwn');
    assert.equal(calForm.querySelector('[data-calf="remind"]').checked, true);
    r.posted.length = 0;
    calForm.querySelector('[data-act="cal-save"]').click();
    const calUp = r.phxMsgs().find(m => m.phx === 'calendar' && m.op === 'update');
    assert.equal(calUp.kind, 'meeting');
    assert.deepEqual(calUp.with, ['bob', 'cara']);
    assert.equal(calUp.remind, true);

    r.root.querySelector('[data-act="cal-new"]').click();
    assert.equal(calForm.querySelector('[data-calf="date"]').value, calForm.dataset.calToday);
    assert.equal(calForm.querySelector('[data-calf="kind"]').value, '');
    assert.equal(calForm.querySelector('[data-calf="with"]').value, '');
    assert.equal(calForm.querySelector('[data-calf="remind"]').checked, false);
    calForm.querySelector('[data-calf="title"]').value = 'No date';
    calForm.querySelector('[data-calf="date"]').value = '';
    calForm.querySelector('[data-calf="day"]').value = '';
    r.posted.length = 0;
    calForm.querySelector('[data-act="cal-save"]').click();
    assert.equal(calForm.hidden, false);
    assert.equal(r.phxMsgs().length, 0);

    const worldLayer = r.root.querySelector('[data-act="cal-layer"][data-layer="world"]');
    worldLayer.click();
    assert.equal(worldLayer.getAttribute('aria-pressed'), 'false');
    const dayCell = r.root.querySelector('[data-act="cal-day"][data-date="2026-05-15"]');
    assert.ok(dayCell);
    dayCell.click();
    const dayList = r.root.querySelector('[data-cal-daylist]');
    assert.ok(!dayList.textContent.includes('Gala'));
    worldLayer.click();
    assert.equal(worldLayer.getAttribute('aria-pressed'), 'true');
    assert.ok(dayList.textContent.includes('Gala'), 'syncCalLayers repaints [data-cal-daylist]');

    const moPane = r.root.querySelector('[data-cal-month]');
    const moMeta = JSON.parse(moPane.dataset.calMonth);
    moMeta.y = 0; moMeta.m = 0;
    moPane.dataset.calMonth = JSON.stringify(moMeta);
    moPane.querySelector('[data-act="cal-step"][data-dir="1"]').click();
    assert.equal(moPane.querySelectorAll('[data-act="cal-day"]').length, 29, 'year 0000 Feb has 29 days');

    // Mail: draft data-attachments & unlisted data-img preserved, cleared on fresh compose.
    const drBtn = r.root.querySelector('[data-act="mail-compose"][data-draft-id="dr_att"]');
    assert.ok(drBtn);
    drBtn.click();
    const mForm = r.root.querySelector('[data-mail-form]');
    assert.equal(mForm.querySelector('[data-mail-atts]').hidden, false);
    assert.ok(mForm.querySelector('[data-mail-atts]').textContent.includes('ledger.pdf'));
    const mImg = mForm.querySelector('select[data-mf="img"]');
    assert.equal(mImg.value, 'unlisted_img_9');
    r.posted.length = 0;
    mForm.querySelector('[data-act="mail-save-draft"]').click();
    const sdMsg = r.phxMsgs().find(m => m.phx === 'mail' && m.op === 'saveDraft');
    assert.equal(sdMsg.img, 'unlisted_img_9');
    assert.equal(sdMsg.attachments[0].name, 'ledger.pdf');
    mForm.querySelector('[data-act="mail-send"]').click();
    const smMsg = r.phxMsgs().find(m => m.phx === 'mail' && m.op === 'send');
    assert.equal(smMsg.img, 'unlisted_img_9');
    assert.equal(smMsg.attachments[0].name, 'ledger.pdf');
    const freshCompose = r.root.querySelectorAll('[data-act="mail-compose"]').find(b => !b.dataset.draftId);
    freshCompose.click();
    assert.equal(mImg.querySelector('option[data-temp-img="1"]'), null);
    assert.equal(mForm.querySelector('[data-mail-atts]').hidden, true);

    // Work shift day (numeric when present, omitted when blank).
    const wsForm = r.root.querySelector('[data-work-shift-form]');
    wsForm.querySelector('[data-ws="title"]').value = 'Guard';
    wsForm.querySelector('[data-ws="day"]').value = '4';
    r.posted.length = 0;
    wsForm.querySelector('[data-act="work-shift-add"]').click();
    assert.equal(r.phxMsgs().find(m => m.op === 'addShift').day, 4);
    wsForm.querySelector('[data-ws="title"]').value = 'Patrol';
    wsForm.querySelector('[data-ws="day"]').value = '';
    r.posted.length = 0;
    wsForm.querySelector('[data-act="work-shift-add"]').click();
    assert.equal(r.phxMsgs().find(m => m.op === 'addShift').day, undefined);

    // Forum board picker chip.
    const fChip = r.root.querySelector('[data-screen="forum-new"] [data-act="forum-pick-board"][data-board="rumors"]');
    fChip.click();
    assert.equal(r.root.querySelector('[data-screen="forum-new"] [data-fn="community"]').value, 'rumors');

    // Share sheet dm/group highlight, sub-pane, recipient filtering, reset, and allowlist.
    const badShare = r.doc.createElement('button');
    badShare.dataset.act = 'share';
    badShare.dataset.shareItem = '{"kind":"note","title":"Clean","evil":"DROP","__proto__":{"polluted":true}}';
    r.root.querySelector('.qt-phone-shell').appendChild(badShare);
    sh.querySelector('[data-share-mail-to]').value = 'stale@example.com';
    sh.querySelector('[data-share-recip]').value = 'dm:bob';
    badShare.click();
    assert.equal(sh.querySelector('[data-share-mail-to]').value, '');
    assert.equal(sh.querySelector('[data-share-recip]').value, '');
    const dmPick = sh.querySelector('[data-act="share-pick"][data-target="dm"]');
    const grPick = sh.querySelector('[data-act="share-pick"][data-target="group"]');
    const recip = sh.querySelector('[data-share-recip]');
    grPick.click();
    assert.equal(grPick.classList.contains('is-on'), true);
    assert.equal(dmPick.classList.contains('is-on'), false);
    assert.equal(sh.querySelector('[data-share-sub="chats"]').hidden, false);
    const dmOpts = recip.querySelectorAll('option[data-share-kind="dm"]');
    const grOpts = recip.querySelectorAll('option[data-share-kind="group"]');
    assert.ok(dmOpts.length > 0 && dmOpts.every(o => o.hidden));
    assert.ok(grOpts.length > 0 && grOpts.every(o => !o.hidden));
    r.posted.length = 0;
    recip.value = 'group:Night Crew';
    sh.querySelector('[data-act="share-send-chat"]').click();
    const shMsg = r.phxMsgs().find(m => m.phx === 'share');
    assert.equal(shMsg.item.evil, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(shMsg.item, '__proto__'), false);
    sh.fire('keydown', { key: 'Escape' });

    // job-status numeric payout & omits empty deadline/payout.
    const jBtn = r.root.querySelector('[data-act="job-status"]');
    jBtn.dataset.payout = '120';
    jBtn.dataset.deadline = '';
    r.posted.length = 0;
    jBtn.click();
    const jm1 = r.phxMsgs().find(m => m.phx === 'job');
    assert.strictEqual(jm1.payout, 120);
    assert.equal(Object.prototype.hasOwnProperty.call(jm1, 'deadline'), false);
    jBtn.dataset.payout = '';
    r.posted.length = 0;
    jBtn.click();
    const jm2 = r.phxMsgs().find(m => m.phx === 'job');
    assert.equal(Object.prototype.hasOwnProperty.call(jm2, 'payout'), false);

    // insert-emoji flushes draft.
    r.root.querySelector('[data-act="chat-attach-toggle"]').click();
    r.posted.length = 0;
    r.root.querySelector('[data-act="insert-emoji"]').click();
    assert.ok(r.phxMsgs().some(m => m.phx === 'chat' && m.op === 'draft'));

    // applyScopeFilter & data-qp-filter empty state on 0 matches + trimmed flair.
    const phScr = r.root.querySelector('[data-screen="phone"]');
    phScr.querySelector('[data-qp-filter="missed"]').click();
    const qpEmp = phScr.querySelector('[data-filter-empty]');
    assert.ok(qpEmp && !qpEmp.hidden, 'data-qp-filter shows empty state on 0 matches');
    const nScr = r.root.querySelector('[data-screen="news"]');
    const nSearch = nScr.querySelector('[data-filter]');
    assert.ok(nSearch);
    nSearch.value = 'zzzz_no_match';
    nSearch.fire('input');
    const nEmp = nScr.querySelector('[data-filter-empty]');
    assert.ok(nEmp && !nEmp.hidden, 'applyScopeFilter shows empty state on 0 matches');
    nSearch.value = '';
    nSearch.fire('input');
    assert.equal(nEmp.hidden, true);
    const fScr = r.root.querySelector('[data-screen="forum"]');
    const fPost = fScr.querySelector('.qf-post[data-flair]');
    assert.equal(fPost.dataset.flair, 'Hot');
    const flairSel = fScr.querySelector('[data-facet="flair"]');
    assert.ok(flairSel);
    fPost.dataset.flair = '  Hot  ';
    flairSel.value = 'Hot';
    flairSel.fire('change');
    assert.notEqual(fPost.style.display, 'none', 'flair facet trims whitespace');

    // Remaining aria-pressed toggle controls (completing all 16).
    for (const sel of [
        '[data-act="contact-fav"]',
        '[data-act="block"]',
        '[data-act="mail-star"]',
        '[data-act="vote"][data-dir="1"]',
        '[data-act="favboard"]',
        '[data-act="br-incognito"]',
        '[data-act="note-chk-toggle"]',
        '[data-act="note-pin"]',
        '[data-act="cam-mode"][data-mode="selfie"]',
    ]) {
        const el = r.root.querySelector(sel);
        assert.ok(el, `toggle exists: ${sel}`);
        const before = el.getAttribute('aria-pressed');
        assert.ok(before === 'true' || before === 'false', `initial aria-pressed on ${sel}`);
        el.click();
        assert.equal(el.getAttribute('aria-pressed'), before === 'true' ? 'false' : 'true', `toggled aria-pressed on ${sel}`);
    }
    r.pagehide();
});

test('P6B.2A-2 T7: CSS specificity, z-index scale, contrast & prefers-reduced-motion (H4, H5, M10–M14, L5, L8, L9, N3)', () => {
    const pCss = PHONE_CSS_FN();
    const aCss = APPS_CSS;

    const hexToRgb = h => {
        const s = String(h).trim().replace(/^#/, '');
        const full = s.length === 3 ? s.split('').map(c => c + c).join('') : s;
        return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
    };
    const mix = (c1, c2, w1) => c1.map((v, i) => v * w1 + c2[i] * (1 - w1));
    const lum = rgb => {
        const lin = rgb.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    const contrast = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const specOf = sel => {
        const ids = (sel.match(/#[a-zA-Z_-]/g) || []).length;
        const cls = (sel.match(/\.[a-zA-Z_-]/g) || []).length + (sel.match(/\[[^\]]+\]/g) || []).length;
        const cleaned = sel.replace(/\[[^\]]+\]/g, '').replace(/[.#][a-zA-Z0-9_-]+/g, '').replace(/:[a-zA-Z-]+(\([^)]*\))?/g, '');
        const tags = (cleaned.match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) || []).length;
        return [ids, cls, tags];
    };
    const specGt = (a, b) => a[0] !== b[0] ? a[0] > b[0] : (a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2]);

    // H4: Weather cards beat .glass (0,5,0 > 0,4,0), color-scheme:dark, .qw-area option.
    const glassSel = '.qt-phone-frame[data-surface="light"][data-themed="1"] .glass';
    const wxWeekSel = '.qt-phone-frame[data-surface][data-themed="1"] .qw .qw-week';
    const wxCardSel = '.qt-phone-frame[data-surface][data-themed="1"] .qw .qw-mcard';
    assert.ok(pCss.includes(glassSel));
    assert.ok(aCss.includes(wxWeekSel) && aCss.includes(wxCardSel));
    assert.ok(specGt(specOf(wxWeekSel), specOf(glassSel)));
    assert.deepEqual(specOf(wxWeekSel), [0, 5, 0]);
    assert.match(aCss, /\.qw\{[^}]*color-scheme:dark/);
    assert.ok(aCss.includes('.qw-area option{background:#0f172a;color:#fff}'));

    // H5: Camera tokens & ghost button contrast >= 4.5.
    const camRule = /\.qx-camera\{([^}]*)\}/.exec(aCss);
    assert.ok(camRule && camRule[1].includes('--qx-card:#1c1c1e') && camRule[1].includes('color-scheme:dark'));
    const camGhostBg = mix(hexToRgb('#fff'), hexToRgb('#1c1c1e'), 0.10);
    assert.ok(contrast(hexToRgb('#fff'), camGhostBg) >= 4.5);

    // M10: .qx-row-inline > .qx-in.
    assert.ok(aCss.includes('.qx-row-inline>.qx-in{flex:1 1 0;width:auto;min-width:0}'));

    // M11: strict z-index scale.
    const zOf = cls => {
        const re = new RegExp(`(?:^|[}\\s,])${cls.replace('.', '\\.')}\\{([^}]*)\\}`, 'm');
        const m = re.exec(pCss);
        assert.ok(m, `rule found for ${cls}`);
        const zm = /z-index:(\d+)/.exec(m[1]);
        assert.ok(zm, `z-index found for ${cls}`);
        return Number(zm[1]);
    };
    const order = ['.qt-screens', '.qg-viewer', '.qs-story-viewer', '.qt-msgmenu', '.qt-share-sheet', '.qt-nc', '.qt-callscreen', '.qt-banners', '.qt-toast', '.qt-fx', '.qt-dead', '.qt-notch'];
    const zs = order.map(zOf);
    for (let i = 1; i < zs.length; i++) {
        assert.ok(zs[i] > zs[i - 1], `expected ${order[i]} (${zs[i]}) > ${order[i - 1]} (${zs[i - 1]})`);
    }

    // M12: all 8 genre weather rules prefixed with .qw. and positioned after .qw.is-night.
    const nightIdx = aCss.indexOf('.qw.is-night{');
    assert.ok(nightIdx >= 0);
    for (const g of ['acid_rain', 'ashfall', 'mana_storm', 'eclipse', 'blood_moon', 'dust_storm', 'aurora', 'aether_fog']) {
        const gi = aCss.indexOf(`.qw.qw-${g}{`);
        assert.ok(gi > nightIdx, `.qw.qw-${g} must appear after .qw.is-night`);
    }

    // M13: incognito tokens/contrast, flat right bubble inversions, --qa-accent-text.
    const incRule = /\.qbr-root\.is-incognito\{([^}]*)\}/.exec(aCss);
    assert.ok(incRule && incRule[1].includes('--qa-accent-text:#93c5fd') && incRule[1].includes('--phx-ok:#4ade80') && incRule[1].includes('color-scheme:dark'));
    assert.ok(contrast(hexToRgb('#93c5fd'), hexToRgb('#222634')) >= 4.5);
    assert.ok(contrast(hexToRgb('#4ade80'), hexToRgb('#222634')) >= 4.5);
    assert.ok(pCss.includes('.qt-phone-frame[data-bubble="flat"][data-themed="1"] .qt-row--right .qt-bubble .qt-voice-btn{background:var(--phx-accent-ink)'));
    assert.ok(pCss.includes('.qt-phone-frame[data-bubble="flat"][data-themed="1"] .qt-row--right .qt-bubble .qt-voice-prog{background:var(--phx-accent-ink)}'));
    assert.ok(pCss.includes('.qt-phone-frame[data-bubble="flat"][data-themed="1"] .qt-row--right .qt-bubble .qt-quote{border-left-color:var(--phx-accent-ink)'));
    assert.match(pCss, /\.qt-share-card-url\{[^}]*var\(--qa-accent-text/);
    assert.match(pCss, /\.qt-quote-bar-txt b\{[^}]*var\(--qa-accent-text/);

    // M14: cascade overrides.
    assert.ok(pCss.includes('.qt-msgmenu .qt-msgmenu-reacts button{'));
    assert.ok(specGt(specOf('.qt-msgmenu .qt-msgmenu-reacts button'), specOf('.qt-msgmenu button')));
    assert.ok(pCss.includes('.qt-phone-frame .is-busy{opacity:.55;pointer-events:none}'));

    // L5, L8, L9, N3 & 2A-1 utility classes.
    assert.ok(aCss.includes('.qx-in:focus-visible{'));
    assert.ok(pCss.includes('.qg-viewer.is-zoom img{transform:scale(2);transform-origin:top left'));
    assert.match(pCss, /\.qg-vbar button\.is-on\{[^}]*color:var\(--phx-danger-ink,#fff\)/);
    const livePad = /\.qt-callscreen\[data-live="1"\]\{[^}]*padding-bottom:(\d+)px/.exec(pCss);
    assert.ok(livePad && Number(livePad[1]) >= 28);
    assert.match(pCss, /\.qt-ccard-btns\{[^}]*flex-wrap:wrap/);
    assert.match(pCss, /\.qt-bubble--share\{[^}]*min-width:min\(190px,76%\)/);
    assert.match(pCss, /\.qt-bubble--voice\{[^}]*min-width:min\(190px,76%\)/);
    assert.ok(aCss.includes('.qc-mode.is-on{color:#ffd60a'));
    assert.ok(contrast(hexToRgb('#ffd60a'), mix(hexToRgb('#fff'), hexToRgb('#000'), 0.12)) >= 4.5);
    assert.match(aCss, /\.qx-phone \.qp-row small\{[^}]*opacity:1/);
    assert.match(aCss, /\.qs-who small\{[^}]*opacity:1/);
    assert.match(aCss, /\.qf-down\{[^}]*opacity:1/);
    assert.doesNotMatch(aCss, /\.qcal-row\.is-past\{[^}]*opacity:/);
    assert.ok(THEME_PACK_LIST.length >= 8);
    const parseColor = (c, over) => {
        const s = String(c).trim();
        const rm = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
        if (rm) {
            const rgb = [Number(rm[1]), Number(rm[2]), Number(rm[3])];
            const a = rm[4] !== undefined ? Number(rm[4]) : 1;
            return over && a < 1 ? mix(rgb, over, a) : rgb;
        }
        return hexToRgb(s);
    };
    for (const pack of THEME_PACK_LIST) {
        const pid = typeof pack === 'string' ? pack : pack.id;
        const pal = resolveTheme({ chat: { pack: pid } }).theme.palette;
        const bgRgb = parseColor(pal.bg);
        const cardRgb = parseColor(pal.card, bgRgb);
        const draftFg = mix(parseColor(pal.warn, cardRgb), parseColor(pal.fg, cardRgb), 0.45);
        assert.ok(contrast(draftFg, cardRgb) >= 4.5, `draft contrast on card for ${pid}`);
        assert.ok(contrast(draftFg, bgRgb) >= 4.5, `draft contrast on bg for ${pid}`);
    }
    assert.ok(pCss.includes('@media (prefers-reduced-motion: reduce)'));
    assert.ok(aCss.includes('@media (prefers-reduced-motion: reduce)'));
    assert.ok(aCss.includes('.qx-social[data-variant="photo-grid"] .qs-media:not(.is-text)'));
    assert.ok(aCss.includes('.qx-feed[data-variant="terminal"] .qn-hero-txt b'));
    assert.ok(aCss.includes('.qw-advisory.is-watch{'));
    assert.ok(aCss.includes('.qn-del-lock{'));
    assert.ok(aCss.includes('.qm-draft-atts{'));
    assert.ok(aCss.includes('.qf-bchips{'));
    assert.ok(pCss.includes('.qa-rank-X'));
    assert.ok(pCss.includes('.qt-phone-frame [hidden]{display:none!important}'));
});

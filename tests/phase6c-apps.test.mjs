import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
    createEngine, CUSTOM_APP_CSP, CUSTOM_APP_CSP_FONTS,
} from '../src/engine.js';
import { GOOGLE_FONTS_LINK } from '../src/world-design.js';
import { PHONE_CSS_FN } from '../src/phone-css.js';
import { iframeMain } from '../src/phone-runtime.js';
import {
    renderCallbackCard, renderBurnerPicker, renderMessagePreview, renderInlineMessageBody,
    renderShareSheet, renderShareCard, renderChatsListAndConvos, renderContactsScreens,
    renderPhoneApp, renderMailApp, renderChatScreen,
} from '../src/phone-apps-comms.js';
import { renderSocialApp } from '../src/phone-apps-feeds.js';
import { renderNotesApp, renderGalleryApp, renderCameraApp } from '../src/phone-apps-life.js';
import {
    renderSnoopLockedGate, renderSnoopDeviceGate, renderSnoopBanner, renderDiscoverySheet,
    renderSnoopLogSection, renderAlertsOverlay, renderCluesScreen,
    renderWalletApp, renderMapsApp, renderVoiceMemosApp, renderMusicApp, renderClockApp,
} from '../src/phone-apps-extra.js';
import {
    voicemailTombstoneKey, voicemailTombstoneEntries, publicAppStateFor, stableItemId,
} from '../src/phone-interactions.js';
import { applyBurnerToPost } from '../src/phone-mechanics.js';
import { findSlots } from '../src/images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../src');

/* ---------------- Compact HTML mini-DOM + VM harness ---------------- */

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const unesc = s => String(s || '')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const toKebab = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

function makeClassList(el) {
    const set = () => new Set(String(el._attrs.get('class') || '').split(/\s+/).filter(Boolean));
    const save = s => el._attrs.set('class', [...s].join(' '));
    return {
        add(...xs) { const s = set(); xs.filter(Boolean).forEach(x => s.add(x)); save(s); },
        remove(...xs) { const s = set(); xs.forEach(x => s.delete(x)); save(s); },
        contains(x) { return set().has(x); },
        toggle(x, force) {
            const s = set();
            const on = force === undefined ? !s.has(x) : !!force;
            if (on) s.add(x); else s.delete(x);
            save(s);
            return on;
        },
    };
}

function makeDataset(el) {
    return new Proxy({}, {
        get(_, prop) {
            if (typeof prop !== 'string') return undefined;
            const k = 'data-' + toKebab(prop);
            return el._attrs.has(k) ? el._attrs.get(k) : undefined;
        },
        set(_, prop, val) {
            if (typeof prop === 'string') el._attrs.set('data-' + toKebab(prop), String(val));
            return true;
        },
        deleteProperty(_, prop) {
            if (typeof prop === 'string') el._attrs.delete('data-' + toKebab(prop));
            return true;
        },
        has(_, prop) {
            return typeof prop === 'string' && el._attrs.has('data-' + toKebab(prop));
        },
    });
}

function matchSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rest = sel.trim();
    if (!rest) return false;
    const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagM) {
        if (el.tagName !== tagM[1].toUpperCase()) return false;
        rest = rest.slice(tagM[0].length);
    }
    while (rest.length) {
        if (rest.startsWith('.')) {
            const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
            if (!m || !el.classList.contains(m[1])) return false;
            rest = rest.slice(m[0].length);
        } else if (rest.startsWith('[')) {
            const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
            if (!m) return false;
            const attr = m[1].toLowerCase();
            if (!el._attrs.has(attr)) return false;
            if (m[2] !== undefined || m[3] !== undefined || m[4] !== undefined) {
                const want = m[2] ?? m[3] ?? m[4];
                if (el._attrs.get(attr) !== want) return false;
            }
            rest = rest.slice(m[0].length);
        } else {
            return false;
        }
    }
    return true;
}

function matchOne(el, selector) {
    const parts = selector.trim().split(/\s+/);
    let idx = parts.length - 1;
    if (!matchSimple(el, parts[idx])) return false;
    let cur = el.parentNode;
    idx--;
    while (idx >= 0) {
        if (parts[idx] === '>') {
            idx--;
            if (!cur || !matchSimple(cur, parts[idx])) return false;
            cur = cur.parentNode;
            idx--;
        } else {
            while (cur && !matchSimple(cur, parts[idx])) cur = cur.parentNode;
            if (!cur) return false;
            cur = cur.parentNode;
            idx--;
        }
    }
    return true;
}

function matchSel(el, selector) {
    return selector.split(',').some(s => matchOne(el, s));
}

class MiniNode {
    constructor(tag, doc, { isFragment = false, isText = false, text = '' } = {}) {
        this.ownerDocument = doc;
        this.nodeType = isText ? 3 : (isFragment ? 11 : 1);
        this.tagName = isText ? '#text' : (isFragment ? '#fragment' : tag.toUpperCase());
        this._text = text;
        this._attrs = new Map();
        this.children = [];
        this.parentNode = null;
        this.style = {};
        this.hidden = false;
        this.disabled = false;
        this.checked = false;
        this.selected = false;
        this.open = false;
        this._value = undefined;
        this._listeners = new Map();
        if (this.nodeType === 1) {
            this.classList = makeClassList(this);
            this.dataset = makeDataset(this);
            if (this.tagName === 'TEMPLATE' && doc && doc._inertTemplates) {
                this.content = new MiniNode('#fragment', doc, { isFragment: true });
            }
        }
    }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this._attrs.set('class', String(v || '')); }
    get type() { return this._attrs.get('type') || ''; }
    set type(v) { this._attrs.set('type', String(v || '')); }
    get value() {
        if (this.tagName === 'SELECT') {
            if (this._value !== undefined) return this._value;
            const opts = this.children.filter(c => c.tagName === 'OPTION');
            const sel = opts.find(o => o.selected) || opts[0];
            return sel ? sel.value : '';
        }
        if (this.tagName === 'TEXTAREA') return this._value !== undefined ? this._value : this.textContent;
        if (this._value !== undefined) return this._value;
        return this._attrs.has('value') ? this._attrs.get('value') : '';
    }
    set value(v) {
        this._value = String(v == null ? '' : v);
        if (this.tagName === 'SELECT') {
            this.children.filter(c => c.tagName === 'OPTION').forEach(o => { o.selected = o.value === this._value; });
        }
    }
    get textContent() {
        if (this.nodeType === 3) return this._text;
        return this.children.map(c => c.textContent).join('');
    }
    set textContent(v) {
        if (this.nodeType === 3) { this._text = String(v ?? ''); return; }
        this.children.forEach(c => { c.parentNode = null; });
        this.children = [];
        const s = String(v ?? '');
        if (s) this.appendChild(new MiniNode('#text', this.ownerDocument, { isText: true, text: s }));
    }
    get nextElementSibling() {
        if (!this.parentNode) return null;
        const arr = this.parentNode.children;
        for (let i = arr.indexOf(this) + 1; i < arr.length; i++) if (arr[i].nodeType === 1) return arr[i];
        return null;
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) {
        const lk = String(k).toLowerCase();
        const sv = String(v ?? '');
        this._attrs.set(lk, sv);
        if (lk === 'hidden') this.hidden = true;
        if (lk === 'disabled') this.disabled = true;
        if (lk === 'checked') this.checked = true;
        if (lk === 'selected') this.selected = true;
        if (lk === 'open') this.open = true;
        if (lk === 'srcdoc') this.srcdoc = sv;
    }
    getAttribute(k) {
        const lk = String(k).toLowerCase();
        return this._attrs.has(lk) ? this._attrs.get(lk) : null;
    }
    hasAttribute(k) { return this._attrs.has(String(k).toLowerCase()); }
    removeAttribute(k) {
        const lk = String(k).toLowerCase();
        this._attrs.delete(lk);
        if (lk === 'hidden') this.hidden = false;
        if (lk === 'disabled') this.disabled = false;
        if (lk === 'checked') this.checked = false;
        if (lk === 'selected') this.selected = false;
    }
    appendChild(node) {
        if (node.nodeType === 11) {
            const kids = node.children.slice();
            node.children = [];
            kids.forEach(k => this.appendChild(k));
            return node;
        }
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.push(node);
        return node;
    }
    insertBefore(node, ref) {
        if (!ref) return this.appendChild(node);
        const idx = this.children.indexOf(ref);
        if (idx < 0) return this.appendChild(node);
        if (node.nodeType === 11) {
            const kids = node.children.slice();
            node.children = [];
            kids.forEach((k, i) => { k.parentNode = this; this.children.splice(idx + i, 0, k); });
            return node;
        }
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.splice(idx, 0, node);
        return node;
    }
    replaceChildren(...nodes) {
        this.children.forEach(c => { c.parentNode = null; });
        this.children = [];
        nodes.forEach(n => this.appendChild(n));
    }
    remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
    }
    contains(other) {
        for (let c = other; c; c = c.parentNode) if (c === this) return true;
        return false;
    }
    closest(sel) {
        for (let c = this; c && c.nodeType === 1; c = c.parentNode) if (matchSel(c, sel)) return c;
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        const walk = n => {
            for (const ch of n.children) {
                if (ch.nodeType !== 1) continue;
                if (matchSel(ch, sel)) out.push(ch);
                walk(ch);
            }
        };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(tp, fn) {
        if (!this._listeners.has(tp)) this._listeners.set(tp, []);
        this._listeners.get(tp).push(fn);
    }
    dispatchEvent(ev) {
        const e = Object.assign({
            target: this, isTrusted: true, _stopped: false,
            preventDefault() {},
            stopPropagation() { this._stopped = true; },
        }, ev);
        for (let c = this; c; c = c.parentNode) {
            const fns = (c._listeners && c._listeners.get(e.type)) || [];
            for (const fn of fns.slice()) fn(e);
            if (e._stopped) return true;
        }
        if (this.ownerDocument && this !== this.ownerDocument) {
            const dfns = this.ownerDocument._listeners.get(e.type) || [];
            for (const fn of dfns.slice()) fn(e);
        }
        return true;
    }
    click() { this.dispatchEvent({ type: 'click' }); }
    focus() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 200, height: 100, bottom: 100, right: 200 }; }
}

function parseHtml(html, { inertTemplates = true } = {}) {
    const doc = {
        _inertTemplates: inertTemplates,
        _listeners: new Map(),
        documentElement: { style: { setProperty() {} } },
        createElement(tag) { return new MiniNode(tag, doc); },
        addEventListener(tp, fn) {
            if (!doc._listeners.has(tp)) doc._listeners.set(tp, []);
            doc._listeners.get(tp).push(fn);
        },
        querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
        querySelector(sel) { return doc.body.querySelector(sel); },
    };
    doc.body = new MiniNode('body', doc);
    doc._tagErrors = [];
    const stack = [doc.body];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^\s"'=<>`]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    const attrRe = /([^\s"'=<>`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = tokenRe.exec(html))) {
        if (m[0].startsWith('<!--')) continue;
        if (m[1]) {
            const closeTag = m[1].toUpperCase();
            const topTagOf = n => (n.nodeType === 11 ? n._tplTag : n.tagName);
            const curTop = stack.length > 1 ? topTagOf(stack[stack.length - 1]) : '';
            if (curTop === closeTag) {
                stack.pop();
            } else {
                doc._tagErrors.push(`mismatched </${closeTag.toLowerCase()}> (expected ${curTop ? `</${curTop.toLowerCase()}>` : 'none'})`);
                for (let i = stack.length - 1; i >= 1; i--) {
                    if (topTagOf(stack[i]) === closeTag) { stack.length = i; break; }
                }
            }
        } else if (m[2]) {
            const tag = m[2].toLowerCase();
            const el = new MiniNode(tag, doc);
            let am;
            attrRe.lastIndex = 0;
            while ((am = attrRe.exec(m[3] || ''))) {
                const val = am[2] !== undefined ? unesc(am[2]) : (am[3] !== undefined ? unesc(am[3]) : (am[4] !== undefined ? unesc(am[4]) : ''));
                el.setAttribute(am[1], val);
            }
            stack[stack.length - 1].appendChild(el);
            if (!m[4] && !VOID_TAGS.has(tag)) {
                if (el.content) { el.content._tplTag = 'TEMPLATE'; stack.push(el.content); }
                else stack.push(el);
            }
        } else if (m[5]) {
            stack[stack.length - 1].appendChild(new MiniNode('#text', doc, { isText: true, text: unesc(m[5]) }));
        }
    }
    for (let i = stack.length - 1; i >= 1; i--) {
        const n = stack[i];
        doc._tagErrors.push(`unclosed <${(n.nodeType === 11 ? n._tplTag : n.tagName).toLowerCase()}>`);
    }
    return doc;
}

function bootRuntime(html, { origin = 'https://st.local', sounds = false, inertTemplates = true } = {}) {
    const doc = parseHtml(html, { inertTemplates });
    const posted = [];
    const winListeners = new Map();
    const timers = new Map();
    const intervals = new Map();
    let nextId = 1;
    let audioClosed = 0;
    const parent = { postMessage(msg, target) { posted.push({ msg, target }); } };
    function FakeAudioContext() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
        this.createOscillator = () => ({ frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} });
        this.createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} });
        this.close = () => { this.state = 'closed'; audioClosed++; return Promise.resolve(); };
    }
    const win = {
        origin,
        __PHX__: { ready: 'phx_iframe_ready', id: 'f1', sounds, tld: '.com' },
        AudioContext: FakeAudioContext,
        addEventListener(tp, fn) {
            if (!winListeners.has(tp)) winListeners.set(tp, []);
            winListeners.get(tp).push(fn);
        },
    };
    const sandbox = {
        window: win, document: doc, parent,
        location: { origin, href: origin + '/' },
        Event: function Event(type) { this.type = type; },
        setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
        clearInterval(id) { intervals.delete(id); },
        Promise, Set, Map, WeakMap, Array, Object, String, Number, Math, JSON, RegExp, Date, isFinite, parseInt,
        navigator: {},
    };
    vm.runInNewContext(`(${iframeMain.toString()})()`, sandbox);
    const sendFrom = (data, { source = parent, evOrigin = origin } = {}) => {
        for (const fn of (winListeners.get('message') || []).slice()) {
            fn({ data, source, origin: evOrigin });
        }
    };
    const firePagehide = () => {
        for (const fn of (winListeners.get('pagehide') || []).slice()) fn({ type: 'pagehide' });
    };
    const tickIntervals = (times = 1) => {
        for (let t = 0; t < times; t++) {
            for (const rec of [...intervals.values()]) rec.fn();
        }
    };
    return {
        doc, posted, timers, intervals, parent,
        msgs: () => posted.map(p => p.msg).filter(m => m && m.phx),
        sendFrom, firePagehide, tickIntervals,
        getAudioClosed: () => audioClosed,
    };
}

function assertHtmlInvariants(html, label = '') {
    const doc = parseHtml(html, { inertTemplates: false });
    assert.deepEqual(doc._tagErrors, [], `${label}: malformed HTML tags: ${doc._tagErrors.join('; ')}`);
    const ids = new Set();
    const walk = (n, inLabel = false) => {
        for (const ch of n.children) {
            if (ch.nodeType !== 1) continue;
            if (ch.tagName === 'BUTTON') {
                assert.equal(ch.getAttribute('type'), 'button', `${label}: <button> missing type="button" (${ch.className})`);
                assert.equal(inLabel, false, `${label}: <button> nested inside <label>`);
            }
            const id = ch.getAttribute('id');
            if (id) {
                assert.ok(!ids.has(id), `${label}: duplicate id="${id}"`);
                ids.add(id);
            }
            for (const [k, v] of ch._attrs.entries()) {
                assert.ok(!/^on[a-z]+$/i.test(k), `${label}: inline handler ${k} on <${ch.tagName}>`);
                if (k === 'src' || k === 'data-src' || k === 'data-fb' || k === 'href') {
                    assert.ok(!/^\s*(?:javascript:|vbscript:|file:|data:image\/svg|data:text\/html|\/\/)/i.test(v), `${label}: unsafe ${k}=${v}`);
                    if (/^\s*data:/i.test(v)) {
                        assert.ok(/^\s*data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,/i.test(v), `${label}: non-raster data URI in ${k}=${v}`);
                    }
                }
            }
            walk(ch, inLabel || ch.tagName === 'LABEL');
        }
    };
    walk(doc.body, false);
    assert.ok(!/<script\b/i.test(html), `${label}: raw <script> in rendered phone HTML`);
    assert.ok(!/<img[^>]*onerror=/i.test(html), `${label}: raw onerror in rendered phone HTML`);
}

function baseStory(overrides = {}) {
    return {
        clock: { day: 3, date: '2026-10-12', time: '14:30' },
        characters: [
            { id: 'alice', name: 'Alice', handle: 'alice', rel: { bob: 'friend' }, num: { bob: true } },
            { id: 'bob', name: 'Bob', handle: 'bobby', rel: { alice: 'friend' }, num: { alice: true } },
            { id: 'cara', name: 'Cara', handle: 'cara', rel: { alice: 'friend' }, num: { alice: true } },
        ],
        groups: [{ name: 'Crew', members: ['alice', 'bob', 'cara'] }],
        apps: [
            { id: 'chats', label: 'Messages', icon: '💬', type: 'chats', color: '#34c759' },
            { id: 'contacts', label: 'Contacts', icon: '👤', type: 'contacts', color: '#0a84ff' },
            { id: 'phone', label: 'Phone', icon: '📞', type: 'phone', color: '#30d158' },
            { id: 'social', label: 'Social', icon: '📸', type: 'social', color: '#ec4899' },
            { id: 'forum', label: 'Forum', icon: '💬', type: 'forum', color: '#ff4500' },
            { id: 'mail', label: 'Mail', icon: '✉️', type: 'mail', color: '#0b57d0' },
            { id: 'notes', label: 'Notes', icon: '📝', type: 'notes', color: '#d97706' },
            { id: 'gallery', label: 'Photos', icon: '🖼️', type: 'gallery', color: '#0a84ff' },
            { id: 'calendar', label: 'Calendar', icon: '📅', type: 'calendar', color: '#ef4444' },
            { id: 'weather', label: 'Weather', icon: '🌤️', type: 'weather', color: '#0ea5e9' },
            { id: 'wallet', label: 'Wallet', icon: '💳', type: 'wallet', color: '#10b981', optIn: true },
            { id: 'maps', label: 'Maps', icon: '🗺️', type: 'maps', color: '#0ea5e9', optIn: true },
            { id: 'voicememos', label: 'Voice Memos', icon: '🎙️', type: 'voicememos', color: '#f43f5e', optIn: true },
            { id: 'music', label: 'Music', icon: '🎵', type: 'music', color: '#8b5cf6', optIn: true },
            { id: 'clock', label: 'Clock', icon: '⏰', type: 'clock', color: '#f59e0b', optIn: true },
        ],
        ...overrides,
    };
}

const sampleExtraApps = () => ({
    wallet: {
        currency: '$', balance: 245.5, allowNegative: false,
        accounts: [{ id: 'sav', name: 'Savings', kind: 'savings', balance: 1000, currency: '$' }],
        ledger: [{ id: 'tx1', direction: 'out', amount: 12.5, title: 'Coffee', peerName: 'Bob', note: 'Latte', day: 3, time: '09:00' }],
        receipts: [{ id: 'rc1', title: 'Cafe Receipt', merchant: 'Bean Co', amount: 12.5, items: ['2× Latte'] }],
        passes: [{ id: 'ps1', kind: 'ticket', title: 'Ferry Pass', issuer: 'Harbor', code: 'FP-99', expires: 'Day 9', emoji: '⛴️' }],
        inventory: [{ id: 'it1', name: 'Brass Key', n: 2, emoji: '🗝️', note: 'Locker 4' }],
    },
    maps: {
        currentArea: 'Harbor', mapImage: 'harbor-map', mapImageUrl: 'https://st.local/map.png',
        pins: [
            { id: 'p1', label: 'Home', x: 25, y: 40, kind: 'home', note: 'Apt 3B', shared: false },
            { id: 'p2', label: 'City Hall', x: 70, y: 20, kind: 'star', note: 'Landmark', shared: true },
        ],
        places: [
            { id: 'pl1', label: 'Pier 9', area: 'Harbor', kind: 'dock', source: 'saved', favorite: true },
            { id: 'pl2', label: 'Old Tower', area: 'Midtown', kind: 'lore', source: 'world', favorite: false },
        ],
        shareMode: 'selected', shareLocationWith: ['bob'],
        sharedLocations: [{ id: 'bob', name: 'Bob', area: 'Midtown' }],
        lastCheckIn: 'Pier 9',
    },
    voicememos: {
        items: [
            { id: 'vm1', title: 'Dock Log', speakerName: 'Alice', transcript: 'First beat.\nSecond beat.', durationSec: 2, found: true, locked: false, hasPin: false, played: false, tags: ['clue'] },
            { id: 'vm2', title: 'Secret Tape', transcript: 'HIDDEN_VM_BODY', durationSec: 10, locked: true, hasPin: true, unlocked: false },
            { id: 'vm3', title: 'Pinless Tape', transcript: 'HIDDEN_PINLESS', durationSec: 10, locked: true, hasPin: false, unlocked: false },
        ],
    },
    music: {
        tracks: [{ id: 'tr1', title: 'Night Drive', artist: 'Kestrel', album: 'Neon', genre: 'Synth', durationSec: 210 }],
        playlists: [
            { id: 'pl1', name: 'My Mix', desc: 'Personal', shared: false, trackIds: ['tr1'], tracks: [] },
            { id: 'pl2', name: 'City Hits', desc: 'World', shared: true, trackIds: ['tr1'], tracks: [] },
        ],
        stations: [{ id: 'st1', name: 'Pirate FM', freq: '104.7', genre: 'Indie', host: 'DJ V', transcript: 'Storm rolling in.' }],
        episodes: [
            { id: 'ep1', show: 'Harbor Watch', title: 'Ep 1', host: 'Sam', summary: 'Fog', transcript: 'Full transcript here.', shared: false, durationSec: 600 },
            { id: 'ep2', show: 'World Feed', title: 'Ep 2', host: 'Gov', summary: 'Shared', transcript: 'Shared text.', shared: true, durationSec: 300 },
        ],
        liked: ['tr1'],
        nowPlaying: { id: 'tr1', kind: 'track', title: 'Night Drive', artist: 'Kestrel', album: 'Neon', playing: false },
    },
    clock: {
        clock: { day: 3, date: '2026-10-12', time: '14:30' },
        alarms: [
            { id: 'am1', label: 'Shift', time: '06:30', days: ['mon', 'fri'], enabled: true, repeat: true, snoozedUntil: '2026-10-12@06:40' },
            { id: 'am2', label: 'Watch', time: '23:55', days: [], enabled: true, repeat: false, snoozedUntil: 'day:4@00:05' },
        ],
        zones: [{ id: 'tz1', label: 'Orbital', offsetMin: 180 }],
        countdowns: [
            { id: 'cd1', label: 'Launch', targetDay: 5, targetTime: '12:00', source: 'custom', remaining: { label: '1d 21h' } },
            { id: 'cd2', label: 'CAL_SECRET_MEET', targetDay: 4, targetTime: '18:00', source: 'calendar', remaining: { label: '1d 3h' } },
        ],
    },
});

const BASIC_SCRIPT = '[[PHONE:alice:DAY]]\n[bob] 14:20** Hey there\n[alice] 14:21** Hi Bob';

/* ---------------- 1. Static invariants: ESM cycles, iframeMain, CSS ---------------- */

test('P6C-2A.1: zero ESM cycles & forbidden imports from engine and phone-apps-*', () => {
    const forbidden = new Set(['phone-mechanics.js', 'phone-extra-apps.js', 'photo-callbacks.js', 'phone-app-actions.js']);
    const roots = ['engine.js', 'phone-apps-comms.js', 'phone-apps-feeds.js', 'phone-apps-life.js', 'phone-apps-extra.js'];
    const importRe = /\b(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]\.\/([^'"]+\.js)['"]/g;
    const dynImportRe = /\bimport\s*\(\s*['"]\.\/([^'"]+\.js)['"]\s*\)/g;
    const readDeps = file => {
        const src = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
        const deps = [];
        let m;
        importRe.lastIndex = 0;
        while ((m = importRe.exec(src))) deps.push(m[1]);
        dynImportRe.lastIndex = 0;
        while ((m = dynImportRe.exec(src))) deps.push(m[1]);
        return deps;
    };
    const visiting = new Set();
    const visited = new Set();
    const walk = (file, trail) => {
        assert.ok(!forbidden.has(file), `Forbidden transitive import ${file} via ${trail.join(' -> ')}`);
        assert.ok(!visiting.has(file), `ESM cycle detected: ${[...trail, file].join(' -> ')}`);
        if (visited.has(file)) return;
        visiting.add(file);
        for (const dep of readDeps(file)) walk(dep, [...trail, dep]);
        visiting.delete(file);
        visited.add(file);
    };
    for (const r of roots) walk(r, [r]);
});

test('P6C-2A.2: iframeMain self-containment, zero unsafe sinks, tracked timers only, and CSS z-index scale', () => {
    const rtFile = fs.readFileSync(path.join(SRC_DIR, 'phone-runtime.js'), 'utf8');
    assert.ok(!/^\s*import\b/m.test(rtFile), 'phone-runtime.js must have zero module-scope imports');
    const fnSrc = iframeMain.toString();
    assert.ok(!/<\/script/i.test(fnSrc), 'iframeMain must not contain </script');
    assert.equal(fnSrc.match(/\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write|new\s+Function/g), null);
    assert.equal((fnSrc.match(/\bsetTimeout\b/g) || []).length, 1, 'only tracked schedule() may call setTimeout');
    assert.equal((fnSrc.match(/\bsetInterval\b/g) || []).length, 1, 'only tracked scheduleEvery() may call setInterval');

    const css = PHONE_CSS_FN();
    assert.ok(!/<\/style/i.test(css));
    assert.ok(!/--qx-accent\b/.test(css));
    const zOf = cls => {
        const m = new RegExp(`\\.${cls}\\{[^}]*z-index:(\\d+)`).exec(css);
        assert.ok(m, `missing z-index for .${cls}`);
        return Number(m[1]);
    };
    const zBanners = zOf('qt-banners');
    const zAlertBd = zOf('qt-alerts-backdrop');
    const zAlerts = zOf('qt-alerts');
    const zAlertStack = zOf('qt-alerts-stack');
    const zToast = zOf('qt-toast');
    assert.ok(zBanners < zAlertBd && zAlertBd >= 76 && zAlerts >= 76 && zAlerts <= 78 && zAlertStack <= 78 && zAlertStack < zToast);
    assert.ok(zOf('qt-share-sheet') < zOf('qt-disc-sheet') && zOf('qt-disc-sheet') < zOf('qt-nc'));
});

/* ---------------- 2. External Google Fonts & customAppDoc owner isolation ---------------- */

test('P6C-2A.3: externalFonts default-on & falsy variants across PHONE, INTERNAL, and customAppDoc', () => {
    assert.ok(!CUSTOM_APP_CSP.includes('fonts.googleapis.com'));
    assert.ok(!CUSTOM_APP_CSP.includes('fonts.gstatic.com'));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes("style-src 'unsafe-inline' https://fonts.googleapis.com;"));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes('font-src data: https://fonts.gstatic.com;'));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes("connect-src 'none'"));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes('img-src data: blob:'));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes("frame-src 'none'"));
    assert.ok(CUSTOM_APP_CSP_FONTS.includes("object-src 'none'"));
    assert.ok(!CUSTOM_APP_CSP_FONTS.includes('unsafe-eval'));

    const app = { id: 'x-demo', label: 'Demo', html: '<p>Hi</p>', css: 'p{margin:0}', js: '' };
    const eng = createEngine(baseStory());
    for (const tp of ['PHONE', 'INTERNAL']) {
        const d = eng.buildSrcdoc(tp, '<div>x</div>', 'id1');
        assert.ok(d.includes(GOOGLE_FONTS_LINK), `${tp} default-on should include GOOGLE_FONTS_LINK`);
        assert.ok(d.includes("frame-src 'none'"), `${tp} CSP keeps frame-src 'none'`);
    }
    const cd = eng.customAppDoc(app, 'alice', {}).doc;
    assert.ok(cd.includes(CUSTOM_APP_CSP_FONTS));
    assert.ok(cd.includes(GOOGLE_FONTS_LINK));
    assert.equal((cd.match(/<style\b/gi) || []).length, 2);
    assert.ok(!/<base\b/i.test(cd));

    for (const off of [false, 0, 'false', '0', 'no', 'off', ' FALSE ']) {
        for (const tp of ['PHONE', 'INTERNAL']) {
            const d = eng.buildSrcdoc(tp, '<div>x</div>', 'id1', { externalFonts: off });
            assert.ok(!d.includes('fonts.googleapis.com'), `${tp} off=${JSON.stringify(off)}`);
            assert.ok(!d.includes('fonts.gstatic.com'), `${tp} off=${JSON.stringify(off)}`);
        }
        const cOff = eng.customAppDoc(app, 'alice', {}, [], { externalFonts: off }).doc;
        assert.ok(cOff.includes(CUSTOM_APP_CSP));
        assert.ok(!cOff.includes('fonts.googleapis.com'));
        assert.ok(!cOff.includes('fonts.gstatic.com'));
        assert.equal((cOff.match(/<style\b/gi) || []).length, 2);
    }
    // story.look.externalFonts takes precedence over stale boolean story.externalFonts
    const engLookOff = createEngine(baseStory({ look: { externalFonts: 'false' }, externalFonts: true }));
    assert.ok(!engLookOff.buildSrcdoc('PHONE', '<div>x</div>', 'id2').includes('fonts.googleapis.com'));
    assert.ok(!engLookOff.customAppDoc(app, 'alice', {}).doc.includes('fonts.googleapis.com'));
});

test('P6C-2A.4: customAppDoc isolates orders, bookings, logs, and metersByOwner and fails closed on invalid owner', () => {
    const eng = createEngine(baseStory({
        appSchedule: [{ id: 's1', appId: 'x-trk', owner: 'unknown', title: 'UNKNOWN_SCHED' }],
    }));
    const app = {
        id: 'x-trk', label: 'Tracker', html: '<div></div>',
        data: {
            orders: [{ by: 'alice', item: 'A_ORD' }, { by: 'bob', owner: 'alice', item: 'B_ORD' }],
            bookings: [{ by: 'alice', title: 'A_BOOK' }, { by: 'bob', title: 'B_BOOK' }, { by: 'unknown', title: 'U_BOOK' }],
            logs: [{ tag: 'sys', text: 'SHARED_LOG' }, { by: 'alice', text: 'A_LOG' }, { by: 'bob', text: 'B_LOG' }],
            metersByOwner: { alice: { hp: 'A_HP' }, bob: { hp: 'B_HP' }, unknown: { hp: 'U_HP' }, proto: { hp: 'P_HP' } },
        },
    };
    const aDoc = eng.customAppDoc(app, 'alice', {}).doc;
    for (const ok of ['A_ORD', 'A_BOOK', 'A_LOG', 'SHARED_LOG', 'A_HP']) assert.ok(aDoc.includes(ok), `missing ${ok}`);
    for (const bad of ['B_ORD', 'B_BOOK', 'U_BOOK', 'B_LOG', 'B_HP', 'U_HP', 'P_HP']) assert.ok(!aDoc.includes(bad), `leaked ${bad}`);

    for (const badOwner of ['', '   ', null, {}, { id: '' }, '__proto__', { id: '__proto__' }, 'constructor']) {
        const d = eng.customAppDoc(app, badOwner, {}).doc;
        for (const bad of ['A_ORD', 'B_ORD', 'A_BOOK', 'B_BOOK', 'U_BOOK', 'A_LOG', 'B_LOG', 'SHARED_LOG', 'A_HP', 'B_HP', 'U_HP', 'P_HP', 'UNKNOWN_SCHED']) {
            assert.ok(!d.includes(bad), `owner=${JSON.stringify(badOwner)} leaked ${bad}`);
        }
    }
});

/* ---------------- 3. Performance: lazy iframe, inline defer, phxPause/pagehide ---------------- */

test('P6C-2A.5: lazy-mount custom app iframe, eager when active, never mounted when snoop-locked', () => {
    const eng = createEngine(baseStory());
    const th = eng.parseThread(BASIC_SCRIPT);
    const customApps = [{ id: 'shop', label: 'Shop', html: '<p>SHOP_SECRET</p>' }];

    const html = eng.renderPhone(th, { interactive: true, customApps });
    const rt = bootRuntime(html);
    const frame = rt.doc.querySelector('iframe.qt-appframe[data-appid="x-shop"]');
    assert.ok(frame);
    assert.equal(frame.getAttribute('srcdoc'), null);
    assert.ok(frame.getAttribute('data-lazy-srcdoc').includes('SHOP_SECRET'));

    // Navigate to x-shop -> mounts srcdoc and strips data-lazy-srcdoc
    const tile = rt.doc.querySelector('[data-go="x-shop"]');
    assert.ok(tile);
    tile.click();
    assert.ok(frame.srcdoc.includes('SHOP_SECRET'));
    assert.equal(frame.getAttribute('data-lazy-srcdoc'), null);

    // Initially active -> eager srcdoc
    const eagerHtml = eng.renderPhone(th, { interactive: true, customApps, startScreen: 'x-shop' });
    const eagerDoc = parseHtml(eagerHtml);
    const ef = eagerDoc.querySelector('iframe.qt-appframe[data-appid="x-shop"]');
    assert.ok(ef.getAttribute('srcdoc').includes('SHOP_SECRET'));
    assert.equal(ef.getAttribute('data-lazy-srcdoc'), null);

    // Snoop-locked custom app -> no iframe or doc embedded at all
    const lockedHtml = eng.renderPhone(th, {
        interactive: true, customApps, startScreen: 'x-shop',
        snoop: { active: true, viewerId: 'bob', targetId: 'alice', unlockedDevice: true, hasPasscode: true, stillLockedApps: ['x-shop'] },
    });
    assert.ok(!lockedHtml.includes('SHOP_SECRET'));
    assert.equal(parseHtml(lockedHtml).querySelector('iframe.qt-appframe'), null);
    assert.ok(parseHtml(lockedHtml).querySelector('[data-screen="x-shop"][data-snoop-locked="1"]'));
});

test('P6C-2A.6: inline hidden-screen deferral (default <template> + empty skip, and strict deferHidden: true)', () => {
    const eng = createEngine(baseStory());
    const th = eng.parseThread(BASIC_SCRIPT);
    const html = eng.renderPhone(th, {
        interactive: false,
        extraFeeds: { social: [{ id: 's1', by: 'bob', text: 'INLINE_SOC_POST' }] },
    });
    const rt = bootRuntime(html, { inertTemplates: true });
    // Empty camera & wallet are lightweight deferred stubs
    assert.ok(rt.doc.querySelector('[data-screen="camera"][data-deferred="1"]'));
    assert.ok(rt.doc.querySelector('[data-screen="wallet"][data-deferred="1"]'));
    // Populated social is inert inside <template> until navigated to
    assert.equal(rt.doc.querySelector('[data-screen="social"]'), null);
    assert.ok(rt.doc.querySelector('template[data-lazy-screen="social"]'));
    rt.doc.querySelector('[data-go="social"]').click();
    assert.ok(rt.doc.querySelector('[data-screen="social"].is-active'));
    assert.equal(rt.doc.querySelector('template[data-lazy-screen="social"]'), null);

    // Strict deferHidden omits even populated hidden screens
    const strict = eng.renderPhone(th, {
        interactive: false, deferHidden: true,
        extraFeeds: { social: [{ id: 's1', by: 'bob', text: 'STRICT_HIDDEN_POST' }] },
    });
    assert.ok(!strict.includes('STRICT_HIDDEN_POST'));
    assert.ok(strict.includes('Hey there'));
    assert.ok(parseHtml(strict).querySelector('[data-screen="social"][data-deferred="1"]'));
});

test('P6C-2A.7: phxPause and pagehide clear tracked timers, memo/music playback, and Web Audio with origin/source guard', () => {
    const eng = createEngine(baseStory({ look: { sounds: true } }));
    const th = eng.parseThread(BASIC_SCRIPT);
    const html = eng.renderPhone(th, { interactive: true, extraApps: sampleExtraApps(), startScreen: 'voicememos' });
    const rt = bootRuntime(html, { sounds: true });

    // Trigger Web Audio via tap on a [data-go], start voice memo and music tick
    rt.doc.querySelector('[data-go="voicememos"]').click();
    const vmBtn = rt.doc.querySelector('[data-vm-card="vm1"] [data-act="vm-play"]');
    vmBtn.click();
    rt.sendFrom({ phxMusic: { ok: true, op: 'play', nowPlaying: { id: 'tr1', title: 'Night Drive', playing: true } } });
    assert.ok(rt.intervals.size >= 2);
    assert.ok(rt.doc.querySelector('[data-vm-card="vm1"]').classList.contains('is-playing'));

    // Spoofed source & wrong origin are ignored
    rt.sendFrom({ phxPause: true }, { source: {} });
    rt.sendFrom({ phxPause: true }, { evOrigin: 'https://evil.example' });
    assert.ok(rt.intervals.size >= 2);
    assert.equal(rt.getAudioClosed(), 0);

    // Valid phxPause stops everything
    rt.sendFrom({ phxPause: true });
    assert.equal(rt.timers.size, 0);
    assert.equal(rt.intervals.size, 0);
    assert.equal(rt.doc.querySelector('[data-vm-card="vm1"]').classList.contains('is-playing'), false);
    assert.equal(rt.getAudioClosed(), 1);

    // Restart memo and verify pagehide also stops it
    vmBtn.click();
    assert.ok(rt.intervals.size >= 1);
    rt.firePagehide();
    assert.equal(rt.intervals.size, 0);
    assert.equal(rt.timers.size, 0);
});

/* ---------------- 4. [CALLBACK:...] & Social throwback & deletedVoicemails ---------------- */

test('P6C-2A.8: [CALLBACK] parsing, rendering, meme/caption/stamp, callbackBadge, photoNever, [QUOTE:], summarize, applyEmoji, photoview', () => {
    const story = baseStory({
        photoNever: { 'secret-pic': ['bob'] },
        emojiBank: { callback: ['🎉'], 'callback:beach-1': ['🎉'] },
    });
    const eng = createEngine(story, {
        images: { 'beach-1': 'https://st.local/beach.png', 'secret-pic': 'https://st.local/secret.png' },
        canSee: id => id !== 'missing-pic',
    });
    assert.equal(eng.applyEmoji('[CALLBACK] [CALLBACK:beach-1] [CALLBACK:beach-1|Day 1]'), '[CALLBACK] [CALLBACK:beach-1] [CALLBACK:beach-1|Day 1]');

    const script = [
        '[[PHONE:alice:DAY]]',
        '[bob] 10:00** [CALLBACK:beach-1]',
        '[bob] 10:01** [CALLBACK:beach-1|Day 1] "Best sunset <script>"',
        '[alice] 10:02** [CALLBACK:beach-1] "TOP LINE" "BOTTOM LINE"',
        '[alice] 10:03** [CALLBACK:secret-pic|Day 9] "NEVER_CAP"',
        '[alice] 10:04** [QUOTE:Bob|hi] [CALLBACK:secret-pic] "NEVER_QCAP"',
        '[alice] 10:05** [QUOTE:Bob|hi] [CALLBACK:beach-1|Day 2] "Quoted ok"',
        '[alice] 10:06** [CALLBACK:missing-pic]',
    ].join('\n');
    const th = eng.parseThread(script);
    assert.equal(findSlots(th).length, 0, 'callbacks must never trigger image generation slots');

    const sum = eng.summarize(th);
    const sumText = JSON.stringify(sum);
    assert.ok(sumText.includes('↩ Throwback photo'));
    assert.ok(sumText.includes('↩ Throwback: Best sunset <script>'));
    assert.ok(sumText.includes('↩ Throwback: TOP LINE / BOTTOM LINE'));
    assert.ok(!sumText.includes('secret-pic'));
    assert.ok(!sumText.includes('NEVER_CAP'));
    assert.ok(!sumText.includes('NEVER_QCAP'));

    const html = eng.renderPhone(th, {
        interactive: true,
        extraFeeds: {
            social: [
                { id: 'sp1', by: 'bob', text: 'Remember this', img: 'beach-1', callback: true, throwback: 'Day 1' },
                { id: 'sp2', by: 'alice', text: 'Oops', img: 'secret-pic', callback: true, throwback: 'Day 9' },
            ],
        },
    });
    assertHtmlInvariants(html, 'callbacks');
    assert.ok(html.includes('↩ Throwback · Day 1'));
    assert.ok(html.includes('Best sunset &lt;script&gt;'));
    assert.ok(html.includes('qt-meme-caption-top'));
    assert.ok(html.includes('TOP LINE'));
    assert.ok(html.includes('BOTTOM LINE'));
    assert.ok(html.includes('Quoted ok'));
    assert.ok(html.includes('↩ Throwback unavailable'));
    assert.ok(html.includes('qs-cb-chip'));
    assert.ok(html.includes('qs-cb-view'));
    // In chat screen, secret-pic is blocked for bob (a chat member) including data-raw
    const chatDoc = parseHtml(html);
    const chatScr = chatDoc.querySelector('[data-screen="chat"]');
    const chatRaw = chatScr.querySelectorAll('[data-raw]').map(e => e.getAttribute('data-raw')).join(' ');
    assert.ok(!chatRaw.includes('secret-pic'));
    assert.ok(!chatScr.textContent.includes('NEVER_CAP'));
    assert.ok(!chatScr.textContent.includes('NEVER_QCAP'));
    assert.ok(!chatScr.querySelector('[data-act="snap"]'));

    // For bob's own phone, social post sp2 with secret-pic must scrub callback chip & throwback
    const bobTh = eng.parseThread('[[PHONE:bob:DAY]]\n[alice] 10:00** hi');
    const bobHtml = eng.renderPhone(bobTh, {
        interactive: true,
        extraFeeds: { social: [{ id: 'sp2', by: 'alice', text: 'Oops', img: 'secret-pic', callback: true, throwback: 'SECRET_STAMP' }] },
    });
    assert.ok(!bobHtml.includes('SECRET_STAMP'));
    assert.ok(!bobHtml.includes('qs-cb-chip'));

    // callbackBadge: false hides chips on both chat and social
    const noBadge = eng.renderPhone(th, {
        interactive: true, callbackBadge: false,
        extraFeeds: { social: [{ id: 'sp1', by: 'bob', text: 'Remember', img: 'beach-1', callback: true, throwback: 'Day 1' }] },
    });
    assert.ok(!noBadge.includes('qt-cb-chip'));
    assert.ok(!noBadge.includes('qs-cb-chip'));

    // Lightbox click triggers photoview + Share Sheet button opens share sheet
    const rt = bootRuntime(html);
    const cbCard = rt.doc.querySelector('[data-screen="chat"] .qt-cb-card[data-act="view"]');
    cbCard.click();
    const pv = rt.msgs().find(m => m.phx === 'photoview');
    assert.ok(pv && pv.id === 'beach-1' && pv.callback === true);
    rt.doc.querySelector('[data-screen="chat"] .qt-cb-share').click();
    assert.equal(rt.doc.querySelector('[data-share-sheet]').hidden, false);

    // Direct renderCallbackCard with missing URL & javascript: URL
    assert.ok(renderCallbackCard({ id: 'x', mode: 'plain' }, { photoUrl: () => 'javascript:alert(1)' }).includes('unavailable'));
    assert.ok(renderCallbackCard({ id: 'x', mode: 'plain' }, { photoUrl: () => '' }).includes('unavailable'));
    assert.ok(!renderCallbackCard({ id: 'x', mode: 'plain' }, { isNeverFor: () => true }).includes('data-act="view"'));
});

test('P6C-2A.9: 6B carry-over #2 suppresses deletedVoicemails by id and tombstoneKey', () => {
    const eng = createEngine(baseStory());
    const script = [
        '[[PHONE:alice:DAY]]',
        '[CALL:bob:voicemail|"Pick up the parcel"]',
        '[CALL:cara:voicemail|"Keep this one"]',
    ].join('\n');
    const th = eng.parseThread(script);
    const tomb = voicemailTombstoneKey('bob', 'Pick up the parcel');
    const html = eng.renderPhone(th, {
        interactive: true,
        interactions: { deletedVoicemails: [tomb] },
    });
    const doc = parseHtml(html);
    const vmPane = doc.querySelector('[data-pane="phone-vm"]');
    assert.ok(vmPane);
    assert.ok(!vmPane.textContent.includes('Pick up the parcel'));
    assert.ok(vmPane.textContent.includes('Keep this one'));

    // Also suppress by explicit ev_<id>
    const caraRow = vmPane.querySelector('[data-vm-id]');
    const caraId = caraRow.getAttribute('data-vm-id');
    const html2 = eng.renderPhone(th, {
        interactive: true,
        interactions: { deletedVoicemails: [tomb, caraId] },
    });
    assert.ok(!parseHtml(html2).querySelector('[data-pane="phone-vm"]').textContent.includes('Keep this one'));
});

/* ---------------- 5. Five opt-in apps + XSS + non-scalar + disabled opt-in gating ---------------- */

test('P6C-2A.10: all 5 opt-in apps render, dispatch actions, enforce clock no-aiFill, no shared:true, no station mutate, no onViewed', () => {
    const eng = createEngine(baseStory());
    const th = eng.parseThread(BASIC_SCRIPT);
    const html = eng.renderPhone(th, { interactive: true, extraApps: sampleExtraApps() });
    assertHtmlInvariants(html, '5-extra-apps');

    const rt = bootRuntime(html);
    // Clock has NO aiFill button; other 4 do
    for (const id of ['wallet', 'maps', 'voicememos', 'music']) {
        assert.ok(rt.doc.querySelector(`[data-screen="${id}"] [data-act="extra-ai-fill"]`), `${id} missing aiFill`);
    }
    const clockScr = rt.doc.querySelector('[data-screen="clock"]');
    assert.equal(clockScr.querySelector('[data-act="extra-ai-fill"]'), null);
    assert.ok(!clockScr.textContent.includes('aiFill'));
    // Even a synthetic clock aiFill button is rejected by runtime
    const fakeFill = rt.doc.createElement('button');
    fakeFill.setAttribute('data-act', 'extra-ai-fill');
    fakeFill.setAttribute('data-app', 'clock');
    clockScr.appendChild(fakeFill);
    fakeFill.click();
    assert.equal(rt.msgs().filter(m => m.phx === 'clock' && m.op === 'aiFill').length, 0);

    // Wallet transfer + aiFill
    const wlForm = rt.doc.querySelector('[data-wl-transfer]');
    wlForm.querySelector('[data-wlf="to"]').value = 'bob';
    wlForm.querySelector('[data-wlf="amount"]').value = '25';
    wlForm.querySelector('[data-wlf="note"]').value = 'Dinner';
    wlForm.querySelector('[data-act="wl-transfer"]').click();
    const trMsg = rt.msgs().find(m => m.phx === 'wallet' && m.op === 'transfer');
    assert.deepEqual({ to: trMsg.to, amount: trMsg.amount, note: trMsg.note }, { to: 'bob', amount: 25, note: 'Dinner' });
    rt.doc.querySelector('[data-screen="wallet"] [data-act="extra-ai-fill"]').click();
    assert.ok(rt.msgs().some(m => m.phx === 'wallet' && m.op === 'aiFill' && m.manual === true));

    // Maps: shared pin has no delete button; canvas click sets x/y; save never sends shared: true
    const mapsScr = rt.doc.querySelector('[data-screen="maps"]');
    assert.ok(mapsScr.querySelector('[data-act="mp-pin-del"][data-id="p1"]'));
    assert.equal(mapsScr.querySelector('[data-act="mp-pin-del"][data-id="p2"]'), null);
    mapsScr.querySelector('[data-map-canvas]').dispatchEvent({ type: 'click', clientX: 100, clientY: 25 });
    const pf = mapsScr.querySelector('[data-mp-pin-form]');
    assert.equal(pf.querySelector('[data-mpf="x"]').value, '50.0');
    assert.equal(pf.querySelector('[data-mpf="y"]').value, '25.0');
    pf.querySelector('[data-mpf="label"]').value = 'Cafe';
    pf.querySelector('[data-act="mp-pin-save"]').click();
    const pinMsg = rt.msgs().find(m => m.phx === 'maps' && m.op === 'addPin');
    assert.ok(pinMsg && pinMsg.shared === undefined && pinMsg.x === 50 && pinMsg.y === 25);

    // Voice Memos: 24-bar waveform, no onViewed, locked bodies hidden, pinless message, markPlayed emitted once
    const vmScr = rt.doc.querySelector('[data-screen="voicememos"]');
    assert.equal(vmScr.querySelectorAll('[data-vm-card="vm1"] [data-vm-wave] i').length, 48); // 24 in All + 24 in Found
    assert.equal(vmScr.querySelector('[data-vm-card="vm1"]').querySelectorAll('[data-vm-wave] i').length, 24);
    assert.ok(!html.includes('onViewed'));
    assert.ok(!html.includes('HIDDEN_VM_BODY'));
    assert.ok(!html.includes('HIDDEN_PINLESS'));
    assert.ok(vmScr.textContent.includes('No PIN set — unlock in Studio'));
    const playBtn = vmScr.querySelector('[data-vm-card="vm1"] [data-act="vm-play"]');
    playBtn.click();
    rt.tickIntervals(4);
    playBtn.click(); // pause
    playBtn.click(); // resume
    assert.equal(rt.msgs().filter(m => m.phx === 'voicememos' && m.op === 'markPlayed').length, 1);
    // Lock with empty PIN omits pin key; PIN > 32 chars is rejected
    vmScr.querySelector('[data-vm-card="vm1"] [data-act="vm-lock"]').click();
    const lockMsg = rt.msgs().find(m => m.phx === 'voicememos' && m.op === 'lock');
    assert.ok(lockMsg && !Object.prototype.hasOwnProperty.call(lockMsg, 'pin'));
    rt.sendFrom({ phxVoiceMemos: { ok: true, op: 'lock' } });
    const pinIn = vmScr.querySelector('[data-vm-card="vm1"] [data-vm-setpin]');
    assert.equal(pinIn.getAttribute('maxlength'), '32');
    pinIn.value = '1'.repeat(33);
    vmScr.querySelector('[data-vm-card="vm1"] [data-act="vm-lock"]').click();
    assert.equal(rt.msgs().filter(m => m.phx === 'voicememos' && m.op === 'lock').length, 1);
    assert.ok(vmScr.querySelector('[data-extra-err="voicememos"]').textContent.includes('32'));

    // Music: no addStation/removeStation, shared playlist/episode read-only, playback refresh: false
    const muScr = rt.doc.querySelector('[data-screen="music"]');
    assert.ok(!html.includes('addStation') && !html.includes('removeStation'));
    assert.ok(muScr.querySelector('[data-act="mu-del-pl"][data-id="pl1"]'));
    assert.equal(muScr.querySelector('[data-act="mu-del-pl"][data-id="pl2"]'), null);
    assert.ok(muScr.querySelector('[data-act="mu-del-ep"][data-id="ep1"]'));
    assert.equal(muScr.querySelector('[data-act="mu-del-ep"][data-id="ep2"]'), null);
    muScr.querySelector('[data-act="mu-play"][data-id="tr1"]').click();
    const muMsg = rt.msgs().find(m => m.phx === 'music' && m.op === 'play');
    assert.ok(muMsg && muMsg.refresh === false);

    // Clock: computed world clock (14:30 + 180m = 17:30), snoozedUntil dayKey@HH:MM formatting, calendar countdown read-only, alarm save
    assert.ok(clockScr.textContent.includes('17:30'));
    assert.ok(clockScr.textContent.includes('Snoozed → 06:40'));
    assert.ok(clockScr.textContent.includes('Snoozed → Day 4 00:05'));
    assert.ok(!clockScr.textContent.includes('@06:40') && !clockScr.textContent.includes('@00:05'));
    assert.ok(clockScr.querySelector('[data-act="ck-cd-del"][data-id="cd1"]'));
    assert.equal(clockScr.querySelector('[data-act="ck-cd-del"][data-id="cd2"]'), null);
    const af = clockScr.querySelector('[data-ck-alarm-form]');
    af.querySelector('[data-ckf="time"]').value = '08:15';
    af.querySelector('[data-ckf="label"]').value = 'Wake';
    af.querySelector('[data-ck-day][value="mon"]').checked = true;
    af.querySelector('[data-act="ck-alarm-save"]').click();
    const amMsg = rt.msgs().find(m => m.phx === 'clock' && m.op === 'addAlarm');
    assert.deepEqual(amMsg.days, ['mon']);
    assert.equal(amMsg.repeat, true);

    // Never send shared: true in any message
    assert.ok(rt.msgs().every(m => m.shared !== true));
});

test('P6C-2A.11: XSS escaping, non-scalar objects, BAD_KEYS, null/locked extra apps, and disabled opt-in app blocking', () => {
    const bad = { toString: 1, valueOf: 1 };
    const xss = '<img src=x onerror=alert(1)><script>evil()</script>';
    const eng = createEngine(baseStory());
    const th = eng.parseThread(BASIC_SCRIPT + '\n[ALERT:wallet|WALLET_ALERT_LEAK]');
    const html = eng.renderPhone(th, {
        interactive: true,
        extraApps: {
            wallet: { currency: xss, balance: bad, ledger: [{ id: '__proto__', title: xss, note: bad, amount: bad }], passes: [{ id: 'constructor', title: 'SKIP_BAD' }], inventory: [{ id: 'i1', name: bad, note: xss }] },
            maps: { currentArea: bad, mapImageUrl: 'data:image/svg+xml;base64,PHN2Zz4=', pins: [{ id: 'toString', label: 'BAD' }, { id: 'ok', label: xss, x: bad, y: 150 }] },
            voicememos: { locked: true, appId: 'voicememos' },
            music: null,
            clock: { clock: { time: bad }, alarms: [{ id: 'a1', time: bad, label: xss }] },
        },
        snoop: { active: true, viewerId: 'bob', targetId: 'alice', unlockedDevice: true, hasPasscode: true, passcodeHint: 'pet', stillLockedApps: [] },
    });
    assertHtmlInvariants(html, 'xss-nonscalar');
    assert.ok(!html.includes('SKIP_BAD'));
    assert.ok(!html.includes('data:image/svg+xml'));
    assert.ok(html.includes('&lt;script&gt;evil()&lt;/script&gt;'));
    assert.ok(parseHtml(html).querySelector('[data-screen="voicememos"] [data-snoop-gate]'));
    assert.ok(parseHtml(html).querySelector('[data-screen="music"]').textContent.includes('disabled'));

    // Disabled opt-in apps blocked via optInApps and hiddenApps in tiles, screens, search, NC, banners, widgets, and routing
    const disHtml = eng.renderPhone(th, {
        interactive: true,
        startScreen: 'wallet',
        optInApps: { wallet: false, maps: true, voicememos: false, music: false, clock: true },
        hiddenApps: ['clock'],
        extraApps: sampleExtraApps(),
        extraFeeds: { wallet: [{ id: 'w1', title: 'WALLET_FEED_LEAK' }] },
        sharedUpdates: [{ appId: 'wallet', title: 'WALLET_UPD_LEAK', go: 'wallet' }],
        deviceState: { nowPlaying: { title: 'Song', artist: 'Art', playing: true } },
        homeLayout: { widgets: ['now-playing'] },
    });
    const rt = bootRuntime(disHtml);
    assert.equal(rt.doc.querySelector('.qt-phone-frame').getAttribute('data-start'), 'apps');
    assert.ok(rt.doc.querySelector('[data-screen="apps"].is-active'));
    for (const off of ['wallet', 'voicememos', 'music', 'clock']) {
        assert.equal(rt.doc.querySelector(`[data-screen="${off}"]`), null, `${off} screen should be omitted`);
        assert.equal(rt.doc.querySelector(`[data-go="${off}"]`), null, `${off} deep link should be omitted`);
    }
    assert.ok(rt.doc.querySelector('[data-screen="maps"]'));
    assert.ok(!disHtml.includes('WALLET_ALERT_LEAK'));
    assert.ok(!disHtml.includes('WALLET_FEED_LEAK'));
    assert.ok(!disHtml.includes('WALLET_UPD_LEAK'));
    // Runtime blocks crafted deep link even if a DOM node existed
    const fakeScr = rt.doc.createElement('div');
    fakeScr.className = 'qt-screen';
    fakeScr.setAttribute('data-screen', 'wallet');
    rt.doc.querySelector('.qt-screens').appendChild(fakeScr);
    const fakeLink = rt.doc.createElement('button');
    fakeLink.setAttribute('data-go', 'wallet');
    rt.doc.body.appendChild(fakeLink);
    fakeLink.click();
    assert.equal(fakeScr.classList.contains('is-active'), false);
});

/* ---------------- 6. Four immersion mechanics + bare 6B compat + .is-busy ---------------- */

test('P6C-2A.12: snoop banner, unlockDevice code, end restorePov, stillLockedApps gating, discovery, snoopLog, viewStory, bare 6B compat', () => {
    const eng = createEngine(baseStory({
        appSchedule: [{ id: 'ev1', owner: 'alice', title: 'SCHED_LEAK', day: 4, time: '10:00' }],
    }));
    const th = eng.parseThread('[[PHONE:alice:DAY]]\n[bob] 12:00** CHAT_SECRET_MSG');

    // Bare 6B snooping (no ctx.snoop): no snoop banner, no deleted photos, no hidden unlock, viewStory sends snooping: true
    const bareHtml = eng.renderPhone(th, {
        interactive: true, snooping: true,
        notesModel: { items: [{ id: 'n1', title: 'N1', body: 'NOTE_SECRET', locked: true, hasPin: true }], deleted: [{ id: 'nd1', title: 'DL', body: 'DEL_LOCK', locked: true, hasPin: true }] },
        photoAlbums: { hidden: [{ id: 'hp1', img: 'hp1.png', hidden: true }], deleted: [{ id: 'dp1', img: 'dp1.png', deleted: true }], counts: { hidden: 1 } },
        socialStories: [{ id: 'st1', by: 'bob', text: 'Hi' }],
    });
    assert.equal(parseHtml(bareHtml).querySelector('[data-snoop-bar]'), null);
    assert.equal(parseHtml(bareHtml).querySelector('[data-act="note-unlock"]'), null);
    assert.equal(parseHtml(bareHtml).querySelector('[data-album="hidden"]'), null);
    assert.equal(parseHtml(bareHtml).querySelector('[data-album="deleted"]'), null);
    const bareRt = bootRuntime(bareHtml);
    bareRt.doc.querySelector('[data-act="story-open"]').click();
    assert.equal(bareRt.msgs().find(m => m.op === 'viewStory').snooping, true);

    // Locked-device 6C snoop: unlockDevice sends `code` (NOT `passcode`), end sends `restorePov: true`
    const devLockHtml = eng.renderPhone(th, {
        interactive: true,
        snoop: { active: true, viewerId: 'bob', targetId: 'alice', mode: 'snoop', leaveTrace: true, unlockedDevice: false, hasPasscode: true, passcodeHint: '0000' },
    });
    assert.ok(!devLockHtml.includes('CHAT_SECRET_MSG'));
    assert.ok(!devLockHtml.includes('toggleTrace'));
    const dlRt = bootRuntime(devLockHtml);
    assert.ok(dlRt.doc.querySelector('[data-snoop-trace-badge]').textContent.includes('Leaves trace'));
    dlRt.doc.querySelector('[data-snoop-dev-code]').value = '1234';
    dlRt.doc.querySelector('[data-act="snoop-unlock-device"]').click();
    const ud = dlRt.msgs().find(m => m.phx === 'snoop' && m.op === 'unlockDevice');
    assert.equal(ud.code, '1234');
    assert.equal(ud.passcode, undefined);
    dlRt.doc.querySelector('[data-act="snoop-end"]').click();
    const endMsg = dlRt.msgs().find(m => m.phx === 'snoop' && m.op === 'end');
    assert.equal(endMsg.restorePov, true);

    // Unlocked-device 6C snoop with stillLockedApps gating across screens, widgets, search, and clock countdowns
    const snoopHtml = eng.renderPhone(th, {
        interactive: true,
        snoop: {
            active: true, viewerId: 'bob', targetId: 'alice', mode: 'borrowed',
            leaveTrace: false, allowDeleted: true, unlockedDevice: true,
            hasPasscode: true, passcodeHint: 'dog',
            stillLockedApps: ['chats', 'notes', 'gallery', 'calendar', 'music'],
        },
        homeLayout: { widgets: ['pinned-note', 'photo-frame', 'next-event', 'now-playing'] },
        deviceState: { nowPlaying: { title: 'MUSIC_LEAK', artist: 'A', playing: true } },
        notesModel: { items: [{ id: 'n1', title: 'NOTE_LEAK', body: 'NOTE_BODY_LEAK', pinned: true }] },
        photoRoll: [{ id: 'ph1', img: 'https://st.local/PHOTO_LEAK.png', caption: 'PHOTO_CAP_LEAK' }],
        extraApps: sampleExtraApps(),
        socialStories: [{ id: 'st1', by: 'cara', text: 'Story' }],
        snoopLog: [{ id: 'sl1', actorLabel: 'Someone', detail: 'LOG_HIDDEN_WHILE_SNOOP' }],
        settingsModel: [{ title: 'General', rows: [] }],
    });
    assertHtmlInvariants(snoopHtml, 'snoop-locked-apps');
    for (const leak of ['CHAT_SECRET_MSG', 'NOTE_LEAK', 'NOTE_BODY_LEAK', 'PHOTO_LEAK', 'PHOTO_CAP_LEAK', 'SCHED_LEAK', 'MUSIC_LEAK', 'CAL_SECRET_MEET', 'LOG_HIDDEN_WHILE_SNOOP']) {
        assert.ok(!snoopHtml.includes(leak), `stillLockedApps leaked ${leak}`);
    }
    const sRt = bootRuntime(snoopHtml);
    assert.ok(sRt.doc.querySelector('[data-snoop-trace-badge]').textContent.includes('Leave-no-trace'));
    // viewStory during explicit 6C snoop omits snooping: true
    sRt.doc.querySelector('[data-act="story-open"]').click();
    const vs = sRt.msgs().find(m => m.op === 'viewStory');
    assert.equal(vs.snooping, undefined);
    // unlockApp sends appId + code
    const gate = sRt.doc.querySelector('[data-screen="notes"] [data-snoop-gate]');
    gate.querySelector('[data-snoop-app-code]').value = '9999';
    gate.querySelector('[data-act="snoop-unlock-app"]').click();
    const ua = sRt.msgs().find(m => m.phx === 'snoop' && m.op === 'unlockApp');
    assert.deepEqual({ appId: ua.appId, code: ua.code }, { appId: 'notes', code: '9999' });
    // discoveryCandidate on snooped markPlayed offers button -> opens sheet -> sends confirmed: true (no queueText)
    sRt.sendFrom({ phxVoiceMemos: { ok: true, op: 'markPlayed', id: 'vm1', discoveryCandidate: { kind: 'voicememo', refId: 'vm1', aboutId: 'alice', text: 'Heard dock code' } } });
    const discBtn = sRt.doc.querySelector('[data-vm-card="vm1"] [data-vm-disc] [data-act="snoop-discover-open"]');
    assert.ok(discBtn);
    discBtn.click();
    const ds = sRt.doc.querySelector('[data-disc-sheet]');
    assert.equal(ds.hidden, false);
    ds.querySelector('[data-disc-queue]').checked = true;
    ds.querySelector('[data-act="snoop-discover-send"]').click();
    const rd = sRt.msgs().find(m => m.phx === 'snoop' && m.op === 'recordDiscovery');
    assert.equal(rd.confirmed, true);
    assert.equal(rd.queue, true);
    assert.equal(rd.queueText, undefined);
    assert.equal(rd.text, 'Heard dock code');

    // Explicit snoop with allowDeleted: true shows Recently Deleted read-only + note/hidden unlock without duplicate toast
    const sDelHtml = eng.renderPhone(th, {
        interactive: true,
        snoop: { active: true, viewerId: 'bob', targetId: 'alice', allowDeleted: true, unlockedDevice: true, hasPasscode: true, stillLockedApps: [] },
        notesModel: { items: [{ id: 'n1', title: 'Secret', body: 'X', locked: true, hasPin: true }], deleted: [{ id: 'nd1', title: 'Old', body: 'DEL_BODY' }] },
        photoAlbums: { hidden: [], deleted: [{ id: 'dp1', img: 'https://st.local/d.png', deleted: true }], counts: { hidden: 1 }, hiddenHasPasscode: true },
    });
    const sdRt = bootRuntime(sDelHtml);
    assert.ok(sdRt.doc.querySelector('[data-pane="notes-del"]').textContent.includes('DEL_BODY'));
    assert.equal(sdRt.doc.querySelector('[data-act="note-restore"]'), null);
    assert.ok(sdRt.doc.querySelector('[data-album="deleted"]'));
    assert.ok(sdRt.doc.querySelector('[data-act="photo-reveal-hidden"]'));
    sdRt.doc.querySelector('[data-act="photo-reveal-hidden"]').click();
    sdRt.sendFrom({ phxSnoop: { ok: true, op: 'unlockHidden' } });
    sdRt.sendFrom({ phxPhoto: { ok: true, op: 'unlockHidden', items: [{ id: 'hp1', src: 'https://st.local/h.png', caption: 'Hidden' }] } });
    const hCell = sdRt.doc.querySelector('[data-hidden-grid] .qg-cell');
    assert.ok(hCell && hCell.getAttribute('data-photo-mut') === null);

    // Owner-side snoopLog in Settings: hides viewerId when absent or caught === false
    const ownHtml = eng.renderPhone(th, {
        interactive: true,
        settingsModel: [{ title: 'General', rows: [] }],
        snoopLog: [
            { id: 'l1', kind: 'unlock_fail', actorLabel: 'Unknown', detail: 'Wrong PIN', caught: false, viewerId: 'cara' },
            { id: 'l2', kind: 'open_app', actorLabel: 'Caught user', detail: 'Opened Notes', caught: true, viewerId: 'bob' },
        ],
    });
    const logEl = parseHtml(ownHtml).querySelector('[data-snoop-log]');
    assert.ok(logEl);
    assert.ok(!logEl.textContent.includes('cara'));
    assert.ok(logEl.textContent.includes('bobby'));
});

test('P6C-2A.13: burner switcher (incl. explicit burnerId: ""), alerts (passLocked & dismiss), clues (no premise, snoop confirm), and .is-busy clearing', () => {
    const eng = createEngine(baseStory());
    const th = eng.parseThread(BASIC_SCRIPT);
    const burners = [
        { id: 'b1', label: 'Ghost', handle: 'ghost9', number: '555-0199', channels: ['chats', 'phone'], active: true, selected: true, linkedMysteryId: 'MYST_LEAK', secretName: 'SEC_LEAK' },
    ];
    assert.equal(renderBurnerPicker({ interactive: true, snooping: true, burners }, { handle: 'alice' }, 'chats'), '');

    const alerts = [
        { id: 'al1', kind: 'wea', severity: 'extreme', issuer: 'City', title: 'Storm Warning', body: 'Stay indoors' },
        { id: 'al2', kind: 'curfew', severity: 'advisory', issuer: 'Watch', title: 'Curfew', body: '22:00', isTargeted: true },
        { id: 'al3', kind: 'wea', severity: 'info', title: 'DISMISSED_ALERT', dismissed: true },
    ];
    // passLocked: overlay omitted (non-dismissible), targeted & dismissed excluded from lock screen
    const lockedAlertHtml = eng.renderPhone(th, {
        interactive: true, alerts,
        deviceState: { locked: true, passcode: '1234' },
    });
    assert.equal(parseHtml(lockedAlertHtml).querySelector('[data-alerts-overlay]'), null);
    assert.equal(parseHtml(lockedAlertHtml).querySelector('[data-act="alert-dismiss"]'), null);
    assert.ok(lockedAlertHtml.includes('Storm Warning'));
    assert.ok(!lockedAlertHtml.includes('Curfew'));
    assert.ok(!lockedAlertHtml.includes('DISMISSED_ALERT'));

    // Unlocked: burners, alerts, clues (no extra home-screen tile, no premise, no author scope)
    const html = eng.renderPhone(th, {
        interactive: true, burners, alerts,
        shareArcs: [{ id: 'arc1', label: 'Harbor Case', premise: 'ARC_PREMISE_LEAK' }],
        clues: [
            { id: 'c1', title: 'Wet Ticket', snippet: 'Pier 9', status: 'open', arcId: 'arc1', tags: ['dock'], premise: 'CLUE_PREMISE_LEAK', img: 'https://st.local/t.png' },
            { id: 'c2', title: 'AUTHOR_ONLY_CLUE', scope: 'author' },
        ],
        extraApps: sampleExtraApps(),
    });
    assertHtmlInvariants(html, 'mechanics');
    assert.ok(!html.includes('MYST_LEAK') && !html.includes('SEC_LEAK'));
    assert.ok(!html.includes('ARC_PREMISE_LEAK') && !html.includes('CLUE_PREMISE_LEAK') && !html.includes('AUTHOR_ONLY_CLUE'));
    const rt = bootRuntime(html);
    assert.equal(rt.doc.querySelector('[data-screen="apps"] [data-go="phxclues"]'), null, 'no extra default home-screen tile for clues');

    // Burner: send with b1 selected, then switch to primary (''), and send on social (no matching burner -> '')
    const chatInp = rt.doc.querySelector('.qt-input-real');
    chatInp.value = 'one';
    rt.doc.querySelector('[data-act="send"]').click();
    assert.equal(rt.msgs().find(m => m.phx === 'send' && m.text === 'one').burnerId, 'b1');
    rt.sendFrom({ phxStatus: 'Delivered' });

    const socInp = rt.doc.querySelector('[data-compose="social"]');
    socInp.value = 'hello';
    rt.doc.querySelector('[data-act="post"]').click();
    assert.equal(rt.msgs().find(m => m.phx === 'post').burnerId, '');

    const bSel = rt.doc.querySelector('[data-screen="chat"] [data-burner-select]');
    bSel.value = '';
    bSel.dispatchEvent({ type: 'change' });
    assert.ok(rt.msgs().some(m => m.phx === 'burner' && m.op === 'select' && m.id === ''));
    assert.ok(bSel.classList.contains('is-busy'));
    chatInp.value = 'two';
    rt.doc.querySelector('[data-act="send"]').click();
    assert.equal(rt.msgs().find(m => m.phx === 'send' && m.text === 'two').burnerId, '');

    // Alert dismiss & dismissAll
    const dBtn = rt.doc.querySelector('[data-act="alert-dismiss"][data-id="al1"]');
    dBtn.click();
    assert.ok(dBtn.classList.contains('is-busy'));
    rt.sendFrom({ phxAlert: { ok: true, op: 'dismiss', id: 'al1' } });
    assert.equal(rt.doc.querySelector('[data-alert-card][data-alert-id="al1"]'), null);
    rt.sendFrom({ phxAlert: { ok: true, op: 'dismissAll' } });
    assert.equal(rt.doc.querySelector('[data-alerts-overlay]').hidden, true);

    // .is-busy clearing on ALL 9 phx* replies (with ok: false error reporting)
    const pairs = [
        ['snoop', 'phxSnoop'], ['burner', 'phxBurner'], ['alert', 'phxAlert'], ['clue', 'phxClue'],
        ['wallet', 'phxWallet'], ['maps', 'phxMaps'], ['voicememos', 'phxVoiceMemos'], ['music', 'phxMusic'], ['clock', 'phxClock'],
    ];
    for (const [kind, key] of pairs) {
        const probe = rt.doc.createElement('button');
        probe.className = 'is-busy';
        probe.setAttribute('data-busy-kind', kind);
        rt.doc.body.appendChild(probe);
        rt.sendFrom({ [key]: { ok: false, op: 'test', error: `err-${kind}` } });
        assert.equal(probe.classList.contains('is-busy'), false, `${key} did not clear .is-busy`);
        assert.ok(rt.doc.querySelector('.qt-toast').textContent.includes(`err-${kind}`), `${key} did not toast error`);
    }

    // Clue add while snooping requires confirmed: true and notifies viewer's case folder
    const scHtml = eng.renderPhone(th, {
        interactive: true,
        snoop: { active: true, viewerId: 'bob', targetId: 'alice', unlockedDevice: true, stillLockedApps: [] },
        clues: [],
    });
    const scRt = bootRuntime(scHtml);
    const cf = scRt.doc.querySelector('[data-clue-form]');
    cf.querySelector('[data-clf="title"]').value = 'Keycard';
    cf.querySelector('[data-act="clue-add"]').click();
    assert.equal(scRt.msgs().filter(m => m.phx === 'clue').length, 0);
    cf.querySelector('[data-clue-confirm]').checked = true;
    cf.querySelector('[data-act="clue-add"]').click();
    const cm = scRt.msgs().find(m => m.phx === 'clue' && m.op === 'add');
    assert.equal(cm.confirmed, true);
    scRt.sendFrom({ phxClue: { ok: true, op: 'add', id: 'c9', clues: [] } });
    assert.ok(scRt.doc.querySelector('[data-clue-notice]').textContent.includes('bobby'));
    assert.ok(scRt.doc.querySelector('[data-clue-notice]').textContent.includes('case folder'));
});

/* ---------------- 7. P6C-2A-1 Review Fixes (T1–T8) ---------------- */

const mkEnv = (app, overrides = {}) => ({
    app,
    th: { ckey: 'D:alice+bob', day: 3, messages: [], feeds: {} },
    rnd: () => 0.5,
    extraFeeds: {},
    ctx: { interactive: true },
    story: baseStory(),
    owner: { id: 'alice', name: 'Alice', handle: 'alice' },
    theme: {},
    variant: '',
    accent: '',
    items: [],
    fresh: 0,
    contacts: [],
    groups: [],
    blockedSet: new Set(),
    allApps: baseStory().apps,
    wrap: (b, e = '') => `<div class="qt-screen" data-screen="${app.id}">${b}</div>${e}`,
    detailScreen: (id, _lbl, b) => `<div class="qt-screen" data-screen="${id}">${b}</div>`,
    search: ph => `<div class="qx-search"><input data-filter placeholder="${ph}"></div>`,
    hint: t => `<div class="qt-hint">${t}</div>`,
    T: (_a, _k, fb) => fb,
    appLabel: (_id, fb) => fb,
    asObj: x => (x && typeof x === 'object' ? x : { text: String(x || '') }),
    imgStyle: (img, _seed, _own) => (img ? `background-image:url('${img}')` : 'background:#222'),
    photoUrl: id => (id ? `https://st.local/${id}.png` : ''),
    photoUrls: id => (id ? [`https://st.local/${id}.png`] : []),
    isNeverFor: () => false,
    canSee: () => true,
    hasSpoiler: () => false,
    ava: (c, cls) => `<div class="${cls}"><img src="https://st.local/ava/${c.id}.png" alt=""><b>${c.handle || '?'}</b></div>`,
    avatarUrl: c => `https://st.local/ava/${c.id}.png`,
    charById: id => ({ id, name: id, handle: id, virtual: false }),
    dmTitle: (_o, c) => c.handle || c.name || '',
    getCharPublic: id => ({ id, name: id, handle: id, virtual: true }),
    getCharPublicKnown: () => null,
    applyEmoji: s => s,
    seeded: () => () => 0.25,
    socialPeople: () => [],
    relLabel: () => '',
    ...overrides,
});

test('P6C-2A.14 (T1): snoopLog caught===true, hidden-char suppression, string caughtRisk, deduped actor, discovery & gates', () => {
    const chars = {
        bob: { id: 'bob', name: 'Bob', handle: 'bobby', virtual: false },
        cara: { id: 'cara', name: 'Cara', handle: 'cara', virtual: false },
        shadow: { id: 'shadow', name: 'Shadow', handle: 'shade', hideFromMe: true, virtual: false },
        badh: { id: 'badh', name: 'FallbackName', handle: { toString: 1, valueOf: 1 }, virtual: false },
    };
    const logHtml = renderSnoopLogSection([
        { id: '1', kind: 'open_app', actorLabel: 'Unknown access', detail: 'Undef caught', viewerId: 'cara', caughtRisk: 'low' },
        { id: '2', kind: 'open_app', actorLabel: 'Unknown access', detail: 'Truthy string caught', caught: 'yes', viewerId: 'cara', caughtRisk: 'medium' },
        { id: '3', kind: 'open_app', actorLabel: 'Unknown access', detail: 'High risk row', caught: false, viewerId: 'cara', caughtRisk: 'high' },
        { id: '4', kind: 'open_app', actorLabel: 'Unknown access', detail: 'None/num risk', caught: false, caughtRisk: 85 },
        { id: '5', kind: 'open_app', actorLabel: 'shadow', detail: 'Hidden actor', caught: true, viewerId: 'shadow' },
        { id: '6', kind: 'open_app', actorLabel: 'bob', detail: 'PM style actorLabel', caught: true, viewerId: 'bob' },
        { id: '7', kind: 'open_app', actorLabel: 'Unknown access', detail: 'Bad handle', caught: true, viewerId: 'badh' },
    ], { charById: id => chars[id] || null });
    assertHtmlInvariants(logHtml, 'snoop-log-t1');
    assert.ok(!logHtml.includes('cara'), 'viewerId must stay hidden when caught is not strictly true');
    assert.ok(!logHtml.includes('shadow') && !logHtml.includes('shade'), 'hidden-char viewerId/actor suppressed');
    assert.ok(logHtml.includes('Low risk'));
    assert.ok(logHtml.includes('Medium risk'));
    assert.ok(logHtml.includes('High risk'));
    assert.ok(!logHtml.includes('Risk 85%'));
    assert.ok(logHtml.includes('<b>bobby</b>') && !logHtml.includes('bob (bobby)'), 'actor === rawVid prefers vName');
    assert.ok(logHtml.includes('FallbackName'));

    // renderDiscoverySheet filters out snoop.viewerId and virtual contacts
    const discHtml = renderDiscoverySheet({
        snoop: { active: true, viewerId: 'bob', targetId: 'alice' },
        owner: { id: 'alice', name: { toString: 1 }, handle: 'ali' },
        contacts: [
            { name: 'Bob', c: { id: 'bob', name: 'Bob' } },
            { name: 'Cara', c: { id: 'cara', name: 'Cara' } },
            { name: 'Ghost', c: { id: 'ghost', name: 'Ghost', virtual: true } },
        ],
    });
    assertHtmlInvariants(discHtml, 'disc-sheet-t1');
    const opts = parseHtml(discHtml).querySelectorAll('[data-disc-about] option').map(o => o.getAttribute('value'));
    assert.deepEqual(opts, ['alice', 'cara']);
    assert.ok(discHtml.includes('ali'));

    // renderSnoopDeviceGate: active flag, hasPasscode override, appTerm, no data-pass-hash, hint 160 + pre-slice spoiler
    const inactiveGate = renderSnoopDeviceGate({
        snoop: { active: true, hasPasscode: false, passcodeHint: 'a'.repeat(170) + 'SPOIL' },
        owner: { name: { toString: 1 }, handle: 'ali' },
        interactive: false,
        active: false,
        hasPasscode: true,
        hasSpoiler: s => s.includes('SPOIL'),
    });
    assertHtmlInvariants(inactiveGate, 'snoop-dev-gate-inactive');
    const igEl = parseHtml(inactiveGate).querySelector('[data-screen="lock"]');
    assert.equal(igEl.classList.contains('is-active'), false);
    assert.equal(igEl.getAttribute('data-has-passcode'), '1');
    assert.ok(!inactiveGate.includes('data-pass-hash'));
    assert.ok(inactiveGate.includes('ali’s phone is locked.'));

    const activeGate = renderSnoopDeviceGate({
        snoop: { active: true, hasPasscode: false },
        interactive: true,
        theme: { terms: { lock: { unlock: 'Press rune' } } },
    });
    assert.ok(parseHtml(activeGate).querySelector('[data-screen="lock"]').classList.contains('is-active'));
    assert.ok(activeGate.includes('Press rune'));

    const spoilerHintGate = renderSnoopDeviceGate({
        snoop: { active: true, hasPasscode: true, passcodeHint: 'x'.repeat(170) + 'SPOIL' },
        interactive: true,
        hasSpoiler: s => s.includes('SPOIL'),
    });
    assert.ok(!spoilerHintGate.includes('Hint:'));

    // renderSnoopLockedGate with bare 6B snoop: null
    const bareGate = renderSnoopLockedGate({ appId: 'wallet', label: 'Wallet', snoop: null, interactive: true });
    assert.ok(bareGate.includes('This app is locked.'));
    assert.ok(!bareGate.includes('No passcode set'));

    // renderSnoopBanner non-scalar handle fallback
    const ban = renderSnoopBanner({ snoop: { active: true, targetId: 'alice' }, owner: { id: 'alice', handle: {}, name: 'Alice' } });
    assert.ok(ban.includes('Alice'));
});

test('P6C-2A.15 (T2): applyBurnerToPost in Social & Mail, burner picker precedence/ownerId/channels, forum placeholder', () => {
    const story = baseStory({
        characters: [
            { id: 'alice', name: 'Alice Mercer', handle: 'alice', avatar: 'https://st.local/alice.png', rel: { bob: 'friend' }, num: { bob: true } },
            { id: 'bob', name: 'Bob Vance', handle: 'bobby', avatar: 'https://st.local/bob.png', rel: { alice: 'friend' }, num: { alice: true } },
        ],
    });
    const pEmoji = applyBurnerToPost({ id: 'bp1', by: 'alice', text: 'Non-ASCII post' }, { handle: '👻影' }).item;
    const pCase = applyBurnerToPost({ id: 'bp2', by: 'alice', text: 'Case post' }, { handle: '@Ghost_9' }).item;
    const pSurname = applyBurnerToPost({
        id: 'bp3', by: 'bob', text: 'Surname post',
        comments: [applyBurnerToPost({ by: 'bob', text: 'Anon reply' }, { handle: 'Vance' }).item],
    }, { handle: 'Vance' }).item;
    const stAnon = applyBurnerToPost({ id: 'bst1', by: 'bob', text: 'Anon story' }, { handle: 'Vance' }).item;
    const stOwnerName = applyBurnerToPost({ id: 'bst2', by: 'alice', text: 'Not mine' }, { handle: 'alice' }).item;
    const mBurner = applyBurnerToPost({ id: 'bm1', by: 'bob', subject: 'Tip', body: 'Meet at 9' }, { handle: 'Vance', email: 'ghost@drop.test' }, { setFrom: true }).item;
    const mSurname = applyBurnerToPost({ id: 'bm2', by: 'bob', subject: 'No email', body: 'Hi' }, { handle: 'Vance' }, { setFrom: true }).item;

    const eng = createEngine(story);
    const th = eng.parseThread(BASIC_SCRIPT);
    const html = eng.renderPhone(th, {
        interactive: true,
        extraFeeds: { social: [pEmoji, pCase, pSurname], mail: [mBurner, mSurname], forum: [{ id: 'ft1', title: 'T', body: 'B', community: 'gen' }] },
        socialStories: [stAnon, stOwnerName],
        burners: [{ id: 'bf', label: 'Mask', handle: '@Mask_1', channels: ['forum'], selected: true }],
    });
    assertHtmlInvariants(html, 'burners-t2');
    const doc = parseHtml(html);

    const post1 = doc.querySelector('[data-post-id="bp1"]');
    assert.equal(post1.querySelector('.qs-who b').textContent, '👻影');
    assert.equal(post1.querySelector('.qs-head').getAttribute('data-go'), null);
    assert.equal(post1.querySelector('.qs-head img'), null);
    assert.equal(post1.querySelector('[data-act="social-menu"]').getAttribute('data-own'), '0');
    assert.equal(doc.querySelectorAll('[data-screen="social-me"] .qs-tile').length, 0, 'non-ASCII burner must not land on owner profile');

    const post2 = doc.querySelector('[data-post-id="bp2"]');
    assert.equal(post2.querySelector('.qs-who b').textContent, '@Ghost_9');

    const post3 = doc.querySelector('[data-post-id="bp3"]');
    assert.equal(post3.querySelector('.qs-who b').textContent, 'Vance');
    assert.equal(post3.querySelector('.qs-head').getAttribute('data-go'), null);
    assert.equal(post3.querySelector('.qs-head img'), null);
    assert.ok(!post3.textContent.includes('bobby'));
    assert.ok(post3.querySelector('.qs-comments').textContent.includes('Vance'));

    // Anon stories never merge into owner's story or resolve to Bob Vance
    const storyEls = doc.querySelectorAll('[data-screen="social"] [data-act="story-open"]');
    const allSt = storyEls.flatMap(el => JSON.parse(el.getAttribute('data-stories')));
    assert.ok(allSt.every(s => s.own === false && s.viewCount === null && s.handle !== 'bobby'));
    assert.ok(storyEls.every(el => el.querySelector('img') === null));

    // Mail burner keeps email in replyTo and skips getCharPublic on surname
    const mail0 = doc.querySelector('[data-mail-detail="bm1"]');
    assert.equal(mail0.querySelectorAll('.qm-from b')[1].textContent, 'ghost@drop.test');
    assert.equal(mail0.querySelector('[data-act="mail-compose"]').getAttribute('data-to'), 'ghost@drop.test');
    const mail1 = doc.querySelector('[data-mail-detail="bm2"]');
    assert.equal(mail1.querySelectorAll('.qm-from b')[1].textContent, 'Vance');
    assert.equal(mail1.querySelector('.qm-from img'), null);

    // Forum placeholder uses active burner handle
    const frIn = doc.querySelector('[data-fr="anonHandle"]');
    const fnIn = doc.querySelector('[data-fn="anonHandle"]');
    assert.ok(frIn.getAttribute('placeholder').includes('@Mask_1'));
    assert.ok(fnIn.getAttribute('placeholder').includes('@Mask_1'));

    // Direct renderSocialApp & renderMailApp pass '' as ownerArg for anon/burner images
    const seenOwners = [];
    renderSocialApp(mkEnv({ id: 'social', label: 'Social', type: 'social' }, {
        extraFeeds: { social: [{ id: 's1', by: 'Vance', anon: true, burner: true, img: 'pic1', callback: true, text: 'hi' }] },
        callbackUrls: (id, own) => { seenOwners.push(['cb', id, own]); return ['https://st.local/pic1.png']; },
        imgStyle: (id, _s, own) => { seenOwners.push(['st', id, own]); return 'background:#111'; },
    }));
    assert.ok(seenOwners.every(([, , own]) => own === ''));
    const mailOwners = [];
    renderMailApp(mkEnv({ id: 'mail', label: 'Mail', type: 'mail' }, {
        items: [{ id: 'm1', by: 'Vance', from: 'v@drop.test', anon: true, burner: true, subject: 'S', body: 'B', img: 'att1' }],
        photoUrl: (_id, own) => { mailOwners.push(own); return 'https://st.local/att1.png'; },
    }));
    assert.deepEqual(mailOwners, ['']);

    // renderBurnerPicker: activeBurnerId: '' beats selected: true, channels: [], ownerId mismatch, non-scalar handle, 40/120 caps
    const longNum = '5'.repeat(40);
    const longEmail = `${'a'.repeat(110)}@drop.test`;
    const pk = renderBurnerPicker({
        interactive: true,
        activeBurnerId: '',
        burners: [
            { id: 'b1', ownerId: 'alice', label: 'One', number: longNum, email: longEmail, channels: ['phone', 'mail'], selected: true },
            { id: 'b2', ownerId: 'bob', label: 'OTHER_OWNER', channels: ['phone'] },
            { id: 'b3', label: 'EMPTY_CH', channels: [] },
        ],
    }, { id: 'alice', handle: { toString: 1 }, name: 'AliceName' }, 'phone');
    const pkDoc = parseHtml(pk);
    assert.equal(pkDoc.querySelector('select').value, '', 'explicit activeBurnerId="" overrides selected:true');
    assert.ok(!pk.includes('OTHER_OWNER') && !pk.includes('EMPTY_CH'));
    assert.ok(pk.includes('AliceName'));
    assert.ok(pk.includes(longNum));
    const pkMail = renderBurnerPicker({
        interactive: true,
        burners: [{ id: 'b1', label: 'One', email: longEmail, channels: ['mail'] }],
    }, { id: 'alice', handle: 'alice' }, 'mail');
    assert.ok(pkMail.includes(longEmail));
    assert.equal(renderBurnerPicker({ interactive: true, burners: [{ id: 'b3', label: 'X', channels: [] }] }, { id: 'alice' }, 'chats'), '');
});

test('P6C-2A.16 (T3): social callback scrubbing/canSee/meme/tile/dbl, renderMessagePreview, renderCallbackCard null/spoiler/badge', () => {
    const socHtml = renderSocialApp(mkEnv({ id: 'social', label: 'Social', type: 'social' }, {
        extraFeeds: {
            social: [
                { id: 'pre', by: 'bob', text: 'Pre-scrubbed', callback: true, throwback: 'PRE_SCRUB_TB' },
                { id: 'blk', by: 'bob', text: 'Blocked', img: 'blocked-pic', callback: true, throwback: 'BLOCKED_TB' },
                { id: 'badk', by: 'bob', text: 'BadKey', img: '  __proto__ ', callback: true, throwback: 'BADK_TB' },
                { id: 'meme', by: 'alice', text: 'Meme time', img: '  cat-meme  ', callback: true, throwback: 'Day 2' },
            ],
        },
        callbackUrls: id => (id === 'cat-meme' ? ['javascript:1', 'https://st.local/memes/cat.png'] : []),
        photoUrl: () => '',
        imgStyle: () => 'background:#333',
    }));
    assertHtmlInvariants(socHtml, 'social-cb-t3');
    assert.ok(!socHtml.includes('PRE_SCRUB_TB'));
    assert.ok(!socHtml.includes('BLOCKED_TB'));
    assert.ok(!socHtml.includes('BADK_TB'));
    const sDoc = parseHtml(socHtml);
    assert.equal(sDoc.querySelector('[data-post-id="pre"] .qs-cb-chip'), null);
    assert.equal(sDoc.querySelector('[data-post-id="blk"] .qs-cb-chip'), null);
    const blkShare = JSON.parse(sDoc.querySelector('[data-post-id="blk"] [data-act="share"]').getAttribute('data-share-item'));
    assert.equal(blkShare.img, '');
    const memeView = sDoc.querySelector('[data-post-id="meme"] .qs-cb-view');
    assert.ok(memeView);
    assert.equal(memeView.getAttribute('data-src'), 'https://st.local/memes/cat.png');
    assert.equal(memeView.closest('[data-act="dbl"]'), null, 'cbView must not be nested inside data-act="dbl"');
    assert.ok(sDoc.querySelector('[data-post-id="meme"] .qs-media').getAttribute('style').includes('https://st.local/memes/cat.png'));
    assert.equal(sDoc.querySelector('[data-screen="social-me"] .qs-tile[data-photo-id="cat-meme"]').getAttribute('data-callback'), '1');

    // callbackBadge: false strips stamp/throwback from data-cap, shareAttrs, and figcaption, and omits has-cb-badge
    const socNoBadge = renderSocialApp(mkEnv({ id: 'social', label: 'Social', type: 'social' }, {
        ctx: { interactive: true, callbackBadge: false },
        extraFeeds: { social: [{ id: 'm1', by: 'bob', text: 'Remember', img: 'cat-meme', callback: true, throwback: 'STAMP_HIDE' }] },
        callbackUrls: () => ['https://st.local/memes/cat.png'],
    }));
    assert.ok(!socNoBadge.includes('qs-cb-chip'));
    assert.ok(!socNoBadge.includes('STAMP_HIDE'));

    const cbOn = renderCallbackCard({ id: 'beach', mode: 'meme', top: 'HI', bottom: 'BYE', stamp: 'Day 1' }, {
        photoUrl: () => 'https://st.local/b.png', interactive: true, callbackBadge: true, appLabel: 'Comms',
    });
    assert.ok(parseHtml(cbOn).querySelector('.qt-cb-card').classList.contains('has-cb-badge'));
    assert.ok(cbOn.includes('data-share-label="Comms"'));

    const cbOff = renderCallbackCard({ id: 'beach', mode: 'caption', caption: 'Nice', stamp: 'STAMP_HIDE' }, {
        photoUrl: () => 'https://st.local/b.png', interactive: true, callbackBadge: false, appLabel: 'Comms',
    });
    const cbOffDoc = parseHtml(cbOff);
    assert.equal(cbOffDoc.querySelector('.qt-cb-card').classList.contains('has-cb-badge'), false);
    assert.ok(!cbOff.includes('STAMP_HIDE'));
    assert.ok(!cbOff.includes('Throwback'));
    assert.equal(cbOffDoc.querySelector('figcaption').textContent, 'Nice');

    // renderCallbackCard null helpers, spoiler gating, and >120 id rejection
    assert.ok(renderCallbackCard({ id: 'beach', mode: 'plain' }, null).includes('unavailable'));
    assert.ok(renderCallbackCard({ id: 'a'.repeat(121), mode: 'plain' }, { photoUrl: () => 'https://st.local/a.png' }).includes('unavailable'));
    const spoil = s => s.includes('SPOIL');
    assert.ok(renderCallbackCard({ id: 'SPOIL-1', mode: 'plain' }, { photoUrl: () => 'https://st.local/a.png', hasSpoiler: spoil }).includes('unavailable'));
    assert.ok(!renderCallbackCard({ id: 'ok', mode: 'meme', top: 'SPOIL', bottom: 'B' }, { photoUrl: () => 'https://st.local/a.png', hasSpoiler: spoil }).includes('SPOIL'));
    assert.ok(!renderCallbackCard({ id: 'ok', mode: 'caption', caption: 'SPOIL' }, { photoUrl: () => 'https://st.local/a.png', hasSpoiler: spoil }).includes('SPOIL'));

    // renderMessagePreview & inline scrubbing (including backlog in renderChatsListAndConvos)
    const never = (id, who) => id === 'sec' && who === 'bob';
    assert.equal(renderMessagePreview('[CALLBACK:sec] "CAP"', { isNeverFor: never, viewer: 'alice', audience: ['bob'] }), '↩ Throwback unavailable');
    assert.equal(renderMessagePreview('[CALLBACK:ok] "SPOIL"', { hasSpoiler: spoil }), '↩ Throwback unavailable');
    assert.equal(renderMessagePreview('Look [CALLBACK:sec] "CAP" now', { isNeverFor: never, viewer: 'bob' }), 'Look ↩ Throwback unavailable now');
    const inl = renderInlineMessageBody('Hey [CALLBACK:sec] "CAP" there', { isNeverFor: never, viewer: 'bob' });
    assert.ok(!inl.html.includes('sec') && !inl.html.includes('CAP'));
    const cl = renderChatsListAndConvos({
        ctx: { interactive: true },
        owner: { id: 'alice', name: 'Alice', handle: 'alice' },
        chats: [{ name: 'Bob', cid: 'bob', ckey: 'D:alice+bob', preview: '[CALLBACK:sec] "BACKLOG_CAP"', lines: [{ sid: 'alice', text: 'See [CALLBACK:sec] "LINE_CAP"' }] }],
        contacts: [], groups: [], isLocked: false, chatsAccent: '', blockedSet: new Set(),
        appLabel: (_i, fb) => fb, ava: () => '<div class="qt-li-ava"></div>', charById: id => ({ id, handle: id }),
        vibeLabel: v => v, groupVibes: [], inlineHelpers: { isNeverFor: never, viewer: 'alice' }, appTermFn: (_a, _k, fb) => fb,
    });
    assert.ok(!cl.listScreen.includes('BACKLOG_CAP') && cl.listScreen.includes('Throwback unavailable'));
    assert.ok(!cl.convoScreens.includes('LINE_CAP'));
    assert.ok(renderShareCard({ kind: 'voice', title: 'Memo' }).includes('🎙️'));
});

test('P6C-2A.17 (T4): alerts overlay inline/ID-less/BAD_KEY non-modal, local close, hidden skip, dismissAll count, 600-char body', () => {
    const longBody = 'B'.repeat(600);
    const inlineHtml = renderAlertsOverlay([
        { id: 'a1', severity: 'extreme', title: 'Quake', body: longBody },
        { id: 'a2', severity: 'warning', title: 'HIDDEN_AL', hidden: true },
        { id: 'a3', severity: 'info', title: 'Spoil', body: 'x'.repeat(550) + 'SPOIL' },
    ], { interactive: false, hasSpoiler: s => s.includes('SPOIL') });
    assertHtmlInvariants(inlineHtml, 'alerts-inline-t4');
    const inDoc = parseHtml(inlineHtml);
    assert.equal(inDoc.querySelector('[data-alerts-overlay]').classList.contains('is-modal'), false);
    assert.equal(inDoc.querySelector('.qt-alerts-backdrop'), null);
    assert.equal(inDoc.querySelector('[data-act="alert-dismiss"]').getAttribute('data-local'), '1');
    assert.ok(!inlineHtml.includes('HIDDEN_AL') && !inlineHtml.includes('SPOIL'));
    assert.ok(inlineHtml.includes(longBody));

    const idlessHtml = renderAlertsOverlay([
        { id: '', severity: 'extreme', title: 'No ID' },
        { id: '__proto__', severity: 'warning', title: 'Bad ID' },
        { id: 'ok1', severity: 'info', title: 'One valid' },
    ], { interactive: true });
    assertHtmlInvariants(idlessHtml, 'alerts-idless-t4');
    const idDoc = parseHtml(idlessHtml);
    assert.equal(idDoc.querySelector('[data-alerts-overlay]').classList.contains('is-modal'), false);
    assert.equal(idDoc.querySelector('.qt-alerts-backdrop'), null);
    assert.equal(idDoc.querySelector('[data-act="alert-dismiss-all"]'), null, 'only 1 host-dismissible card');
    const localBtns = idDoc.querySelectorAll('[data-act="alert-dismiss"][data-local="1"]');
    assert.equal(localBtns.length, 2);
    assert.ok(localBtns.every(b => b.getAttribute('data-id') === null));
    assert.equal(idDoc.querySelector('[data-act="alert-dismiss"][data-id="ok1"]').getAttribute('data-local'), null);
});

test('P6C-2A.18 (T5): clues hidden arcs, no raw arcId fallback, resolved arc select, Share Sheet order & snoop, clues lock, author-only', () => {
    const spoil = s => s.includes('SPOIL');
    const clHtml = renderCluesScreen({
        ctx: {
            interactive: true,
            shareArcs: [
                { id: 'arc_ok', label: 'Open Arc' },
                { id: 'arc_hid', label: 'HID_LBL', hideFromMe: true },
                { id: 'arc_hid2', label: 'HID_LBL2', hidden: true },
            ],
            clues: [
                { id: 'c1', title: 'Hidden arc clue', arcId: 'arc_hid', arcLabel: 'HID_LBL', note: 'line1\nline2', tags: ['ok', '__proto__', 'constructor'], img: 'ph1' },
                { id: 'c2', title: 'Unlabeled arc clue', arcId: 'RAW_ARC_ID', arcLabel: '' },
                { id: 'c3', title: 'Resolved clue', arcId: 'arc_old', arcLabel: 'Resolved arc' },
                { id: 'c4', title: 'Tag spoil', tags: ['SPOIL'] },
                { id: 'c5', title: 'Url spoil', url: 'https://st.local/SPOIL' },
                { id: 'c6', title: 'Arc spoil', arcId: 'SPOIL_ARC' },
                { id: 'c7', title: 'Img spoil', img: 'SPOIL_IMG' },
                { id: 'c8', title: 'Blocked img', img: 'https://st.local/denied.png' },
            ],
        },
        owner: { id: 'alice' },
        photoUrl: ref => (ref === 'ph1' ? 'https://st.local/ph1.png' : ''),
        hasSpoiler: spoil,
        accent: '" onclick="alert(1);background:url(javascript:1)',
    });
    assertHtmlInvariants(clHtml, 'clues-t5');
    assert.ok(!clHtml.includes('arc_hid') && !clHtml.includes('HID_LBL') && !clHtml.includes('RAW_ARC_ID'));
    assert.ok(!clHtml.includes('SPOIL') && !clHtml.includes('denied.png'));
    assert.ok(!clHtml.includes('__proto__') && !clHtml.includes('constructor'));
    const cDoc = parseHtml(clHtml);
    assert.equal(cDoc.querySelector('[data-screen="phxclues"]').getAttribute('style'), null);
    assert.equal(cDoc.querySelector('[data-clue-id="c1"] img.qcl-img').getAttribute('data-photo-id'), 'ph1');
    assert.equal(cDoc.querySelector('[data-clue-id="c1"] [data-clue-note]').value, 'line1\nline2');
    assert.equal(cDoc.querySelector('[data-clue-id="c2"]').getAttribute('data-arc'), '');
    assert.equal(cDoc.querySelector('[data-clue-id="c2"] [data-act="clue-unlink-arc"]'), null);
    const resSel = cDoc.querySelector('[data-clue-id="c3"] [data-clue-arc-sel]');
    assert.equal(resSel.value, 'arc_old');
    assert.ok(resSel.querySelector('option[selected]').hasAttribute('disabled'));
    assert.ok(resSel.textContent.includes('Resolved arc'));

    // Direct-call ctx.snoop (with snooping: false), viewer isNeverFor, and isLocked
    const clSnoop = renderCluesScreen({
        ctx: {
            interactive: true,
            snoop: { active: true, viewerId: 'bob', targetId: 'alice' },
            clues: [{ id: 'c1', title: 'Pic', img: 'bob-never' }],
            photoRoll: [{ id: 'bob-never', img: 'bob-never', caption: 'BOB_NEVER' }],
        },
        owner: { id: 'alice' },
        snooping: false,
        photoUrl: () => 'https://st.local/x.png',
        isNeverFor: (id, who) => id === 'bob-never' && who === 'bob',
    });
    assert.equal(parseHtml(clSnoop).querySelector('[data-act="clue-remove"]'), null);
    assert.ok(parseHtml(clSnoop).querySelector('[data-clue-confirm]'));
    assert.ok(!clSnoop.includes('bob-never') && !clSnoop.includes('BOB_NEVER'));
    const clLocked = renderCluesScreen({ ctx: { interactive: true, clues: [{ id: 'c1', title: 'T' }] }, owner: { id: 'alice' }, isLocked: true });
    assert.equal(parseHtml(clLocked).querySelector('[data-clue-form]'), null);
    assert.equal(parseHtml(clLocked).querySelector('[data-act="clue-remove"]'), null);

    // Share Sheet arc order, no-arc pinning, clueCount filtering, snoop mutating-target hiding, trimmed clues lock
    const shHtml = renderShareSheet({
        ctx: {
            interactive: true,
            shareArcs: [{ id: 'a1', label: 'First' }, { id: 'ah', label: 'NOPE', hideFromMe: true }, { id: 'a2', label: 'Second' }],
            clues: [{ id: 'c1', title: 'Ok' }, { id: 'c2', title: 'H', hidden: true }, { id: '__proto__', title: 'B' }, { id: 'c3', title: 'SPOIL' }],
        },
        owner: { id: 'alice' }, theme: {}, allApps: baseStory().apps, contacts: [], groups: [], blockedSet: new Set(), hasSpoiler: spoil,
    });
    assertHtmlInvariants(shHtml, 'share-t5');
    const shDoc = parseHtml(shHtml);
    assert.deepEqual(shDoc.querySelectorAll('[data-share-arc] option').map(o => [o.getAttribute('value'), o.textContent]), [
        ['a1', 'First'], ['a2', 'Second'], ['', 'Case folder (no arc)'],
    ]);
    assert.ok(shDoc.querySelector('[data-act="clues-open"]').textContent.includes('· 1'));

    const shNoArc = renderShareSheet({ ctx: { interactive: true, shareArcs: [] }, owner: { id: 'alice' }, theme: {}, allApps: [], contacts: [], groups: [] });
    assert.ok(parseHtml(shNoArc).querySelector('[data-act="share-pick"][data-target="clue"]'));

    const shSnoop = renderShareSheet({
        ctx: { interactive: true, snoop: { active: true, viewerId: 'bob', stillLockedApps: [' clues '] } },
        owner: { id: 'alice' }, theme: {}, allApps: baseStory().apps, contacts: [], groups: [],
    });
    const shSDoc = parseHtml(shSnoop);
    assert.equal(shSDoc.querySelector('[data-act="clues-open"]'), null);
    assert.deepEqual(shSDoc.querySelectorAll('[data-act="share-pick"]').map(b => b.getAttribute('data-target')), ['copy']);

    // Notes: non-interactive with only author/hidden clues hides Clues button; trimmed clues lock hides it too
    const ntAuthor = renderNotesApp(mkEnv({ id: 'notes', label: 'Notes', type: 'notes' }, {
        ctx: { interactive: false, clues: [{ id: 'c1', scope: 'author', title: 'A' }, { id: 'c2', hidden: true, title: 'H' }] },
    }));
    assert.equal(parseHtml(ntAuthor).querySelector('[data-go="phxclues"]'), null);
    const ntLocked = renderNotesApp(mkEnv({ id: 'notes', label: 'Notes', type: 'notes' }, {
        ctx: { interactive: true, snoop: { active: true, stillLockedApps: [' clues '] } },
    }));
    assert.equal(parseHtml(ntLocked).querySelector('[data-go="phxclues"]'), null);
});

test('P6C-2A.19 (T6): extra-app fixes (music trackIds, maps gating/personal/chat, wallet caps/index/rounding, vm tags/lines/6B, clock, spoilers, appTerm)', () => {
    const spoil = s => s.includes('SPOIL');
    const terms = { wallet: { balance: 'Vault' }, maps: { pins: 'Markers' }, voicememos: { found: 'Relics' }, music: { radio: 'Ether' }, clock: { alarms: 'Bells' } };
    const T = (a, k, fb) => (terms[a] && terms[a][k]) || fb;

    // Music: trackIds resolution, mixed dedupe, shared playlist isolation, empty nowPlaying, shared track no delete, spoiler counts
    const muHtml = renderMusicApp(mkEnv({ id: 'music', label: 'Music', type: 'music' }, {
        T, hasSpoiler: spoil,
        ctx: {
            interactive: true,
            extraApps: {
                music: {
                    tracks: [
                        { id: 'tr1', title: 'Night Drive', artist: 'Kestrel' },
                        { id: 'tr2', title: 'Shared Song', shared: true },
                        { id: 'tr3', title: 'Hidden', genre: 'SPOIL' },
                    ],
                    playlists: [
                        { id: 'pl1', name: 'My Mix', shared: false, trackIds: ['tr1', 'tr2'], tracks: [{ id: 'tr2', title: 'Shared Song' }, { id: 'tr9', title: 'SPOIL' }] },
                        { id: 'pl2', name: 'City Hits', shared: true, trackIds: ['tr1'], tracks: [] },
                        { id: 'pl3', name: 'SPOIL_PL', shared: false },
                    ],
                    stations: [{ id: 's1', name: 'Ok', freq: 'SPOIL' }],
                    nowPlaying: {},
                },
            },
        },
    }));
    assertHtmlInvariants(muHtml, 'music-t6');
    const muDoc = parseHtml(muHtml);
    assert.ok(!muHtml.includes('SPOIL'));
    assert.equal(muDoc.querySelector('[data-mu-np]').getAttribute('data-playing'), '0');
    assert.equal(muDoc.querySelector('[data-mu-title]').textContent, 'Nothing playing');
    assert.equal(muDoc.querySelector('[data-act="mu-del-track"][data-id="tr2"]'), null);
    const plBoxes = muDoc.querySelectorAll('[data-pane="music-pl"] .qmu-box');
    assert.ok(plBoxes[0].textContent.includes('Night Drive') && plBoxes[0].textContent.includes('2 tracks'));
    assert.ok(!plBoxes[1].textContent.includes('Night Drive') && plBoxes[1].textContent.includes('0 tracks'));
    assert.equal(muDoc.querySelector('[data-tab="music-tr"]').textContent, 'Tracks · 2');
    assert.equal(muDoc.querySelector('[data-tab="music-st"]').textContent, 'Ether');

    // Maps: source:personal/shared no delete, mapImageUrl gating + no echo, long data URI, trailing .svg, custom input, chat lock
    const mpBlocked = renderMapsApp(mkEnv({ id: 'maps', label: 'Maps', type: 'maps' }, {
        T, hasSpoiler: spoil,
        canSee: ref => !ref.includes('denied'),
        ctx: {
            interactive: true,
            photoRoll: [{ id: 'p_ok', img: 'p_ok', caption: 'OK' }],
            extraApps: {
                maps: {
                    currentArea: 'SPOIL_AREA', lastCheckIn: 'SPOIL_CI',
                    mapImage: 'denied-map', mapImageUrl: 'https://st.local/ok.png',
                    places: [
                        { id: 'a', label: 'Personal', source: 'personal' },
                        { id: 'b', label: 'SharedSaved', source: 'saved', shared: true },
                        { id: 'c', label: 'Saved', source: 'saved' },
                        { id: 'd', label: 'Spoil', kind: 'SPOIL', source: 'rare' },
                    ],
                },
            },
        },
    }));
    assertHtmlInvariants(mpBlocked, 'maps-t6');
    assert.ok(!mpBlocked.includes('denied-map') && !mpBlocked.includes('SPOIL') && !mpBlocked.includes('rare'));
    const mpDoc = parseHtml(mpBlocked);
    assert.equal(mpDoc.querySelector('.qmp-img'), null);
    assert.equal(mpDoc.querySelector('[data-act="mp-place-del"][data-id="a"]'), null);
    assert.equal(mpDoc.querySelector('[data-act="mp-place-del"][data-id="b"]'), null);
    assert.ok(mpDoc.querySelector('[data-act="mp-place-del"][data-id="c"]'));
    assert.equal(mpDoc.querySelectorAll('[data-mp-img-form]').length, 2, 'select + custom URL/ID form when photos exist');
    assert.equal(mpDoc.querySelector('[data-tab="maps-pins"]').textContent, 'Markers');
    assert.equal(mpDoc.querySelector('[data-tab="maps-places"]').textContent, 'Places · 3');

    const mpNeverUrl = renderMapsApp(mkEnv({ id: 'maps', label: 'Maps', type: 'maps' }, {
        isNeverFor: ref => ref.includes('never-url'),
        ctx: { interactive: true, extraApps: { maps: { mapImage: 'ok-id', mapImageUrl: 'https://st.local/never-url.png' } } },
    }));
    assert.ok(!mpNeverUrl.includes('never-url') && !mpNeverUrl.includes('ok-id'));

    const mpNoFb = renderMapsApp(mkEnv({ id: 'maps', label: 'Maps', type: 'maps' }, {
        photoUrl: () => '',
        ctx: { interactive: true, snoop: { active: true, stillLockedApps: ['chats'] }, extraApps: { maps: { mapImage: 'https://st.local/secret.png', places: [{ id: 'ch', label: 'CHAT_PLACE', source: 'chat' }] } } },
    }));
    assert.ok(!mpNoFb.includes('secret.png') && !mpNoFb.includes('CHAT_PLACE'));

    const longData = `data:image/png;base64,${'AAAA'.repeat(200)}`;
    const mpData = renderMapsApp(mkEnv({ id: 'maps', label: 'Maps', type: 'maps' }, {
        ctx: { interactive: true, extraApps: { maps: { mapImageUrl: longData } } },
    }));
    assert.equal(parseHtml(mpData).querySelector('.qmp-img').getAttribute('src'), longData);
    const mpSvg = renderMapsApp(mkEnv({ id: 'maps', label: 'Maps', type: 'maps' }, {
        ctx: { interactive: true, extraApps: { maps: { mapImageUrl: `https://st.local/${'a'.repeat(520)}.svg` } } },
    }));
    assert.equal(parseHtml(mpSvg).querySelector('.qmp-img'), null);

    // Wallet: 16-char currency, 1.005 rounding, min="0" adj, receipt direction/refunded, inv min="1" & data-index, ZWJ emoji, spoilers
    const zwj = '👨\u200d👩\u200d👧\u200d👦👨\u200d👩\u200d👧\u200d👦';
    const wlHtml = renderWalletApp(mkEnv({ id: 'wallet', label: 'Wallet', type: 'wallet' }, {
        T, hasSpoiler: spoil,
        ctx: {
            interactive: true,
            extraApps: {
                wallet: {
                    currency: 'IMPERIALCREDITS1', balance: 1.005, allowNegative: false,
                    accounts: [{ id: 'ac1', name: 'SPOIL', balance: 5 }],
                    receipts: [
                        { id: 'r1', title: 'Refund', amount: 10, direction: 'in', refunded: true },
                        { id: 'r2', title: 'Ok', amount: 5, items: ['SPOIL_ITEM'] },
                    ],
                    passes: [{ id: 'p1', title: 'P', expires: 'SPOIL' }],
                    inventory: [
                        { name: 'Unproj', n: 2, emoji: zwj },
                        { name: 'BadIdx', n: 1, index: -1 },
                    ],
                },
            },
        },
    }));
    assertHtmlInvariants(wlHtml, 'wallet-t6');
    const wlDoc = parseHtml(wlHtml);
    assert.ok(!wlHtml.includes('SPOIL') && !wlHtml.includes('idx_0'));
    assert.ok(wlHtml.includes('Vault') && wlHtml.includes('1.01 IMPERIALCREDITS1'));
    assert.equal(wlDoc.querySelector('[data-wlf="currency"]').getAttribute('maxlength'), '16');
    assert.equal(wlDoc.querySelector('[data-wlf="balance"]').getAttribute('min'), '0');
    assert.ok(wlHtml.includes('Refunded') && wlHtml.includes('+10 IMPERIALCREDITS1'));
    assert.equal(wlDoc.querySelector('[data-tab="wallet-rec"]').textContent, 'Receipts · 1');
    assert.equal(wlDoc.querySelector('[data-tab="wallet-pass"]').textContent, 'Passes');
    const uBtn = wlDoc.querySelector('[data-act="wl-use-item"]');
    assert.equal(uBtn.getAttribute('data-index'), '0');
    assert.equal(uBtn.getAttribute('data-id'), null);
    assert.equal(wlDoc.querySelector('[data-wl-item-edit] [data-wlf="n"]').getAttribute('min'), '1');
    assert.equal(wlDoc.querySelectorAll('[data-act="wl-use-item"]').length, 1, 'invalid index omits edit actions');
    assert.ok(wlHtml.includes(zwj));

    // Voice Memos: 12x32 tags, >60 lines, Found logs slots, locked non-snoop title spoiler, hero count, bare 6B snooping
    const tags12 = Array.from({ length: 12 }, (_, i) => `t${String(i).padStart(2, '0')}${'x'.repeat(29)}`);
    const lines75 = Array.from({ length: 75 }, (_, i) => `Line ${i + 1}`).join('\n');
    const vmHtml = renderVoiceMemosApp(mkEnv({ id: 'voicememos', label: 'Memos', type: 'voicememos' }, {
        T, hasSpoiler: spoil,
        ctx: {
            interactive: true,
            extraApps: {
                voicememos: {
                    items: [
                        { id: 'v1', title: 'Log', transcript: lines75, found: true, tags: tags12 },
                        { id: 'v2', title: 'SPOIL_LOCKED', locked: true, hasPin: true },
                        { id: 'v3', title: 'Tagged', tags: ['SPOIL_TAG'] },
                    ],
                },
            },
        },
    }));
    assertHtmlInvariants(vmHtml, 'vm-t6');
    const vmDoc = parseHtml(vmHtml);
    assert.ok(!vmHtml.includes('SPOIL'));
    assert.ok(vmDoc.querySelector('.qa-hero small').textContent.includes('1 memos'));
    assert.equal(vmDoc.querySelector('[data-tab="voicememos-found"]').textContent, 'Relics · 1');
    const tagIn = vmDoc.querySelector('[data-vm-edit-form] [data-vmf="tags"]');
    assert.equal(tagIn.getAttribute('maxlength'), '420');
    assert.equal(tagIn.value, tags12.join(', '));
    assert.ok(vmDoc.querySelector('[data-pane="voicememos-all"] [data-vm-tx]').textContent.includes('Line 75'));
    assert.ok(vmDoc.querySelector('[data-pane="voicememos-found"] [data-vm-card="v1"] [data-vm-disc]'));
    assert.ok(vmDoc.querySelector('[data-pane="voicememos-found"] [data-vm-card="v1"] [data-vm-err]'));

    const vmBare = renderVoiceMemosApp(mkEnv({ id: 'voicememos', label: 'Memos', type: 'voicememos' }, {
        ctx: { interactive: true, snooping: true, extraApps: { voicememos: { items: [{ id: 'v1', title: 'S', locked: true, hasPin: true, unlocked: true, transcript: 'NOPE' }] } } },
    }));
    assert.ok(!vmBare.includes('NOPE') && vmBare.includes('Locked memos are unavailable while snooping.'));

    // Clock: multi-@ snoozedUntil, day:N with ckDate, aria-label, data-repeat, days allowlist, formatThemeTime, hideFromMe/spoiler, custom-ID calendar lock
    const ckHtml = renderClockApp(mkEnv({ id: 'clock', label: 'Clock', type: 'clock' }, {
        T, hasSpoiler: spoil,
        theme: { timeFormat: '12h' },
        allApps: [{ id: 'almanac', label: 'Almanac', type: 'calendar' }],
        ctx: {
            interactive: true,
            extraApps: {
                clock: {
                    clock: { day: 3, date: '2026-10-12', time: '14:30' },
                    alarms: [
                        { id: 'a1', label: 'Bad', time: '06:00', days: ['mon', 'bogus'], repeat: true, snoozedUntil: 'a@b@06:10' },
                        { id: 'a2', label: 'DayKey', time: '07:00', days: [], repeat: true, snoozedUntil: 'day:3@07:10' },
                        { id: 'a3', label: 'HID_AL', hideFromMe: true },
                        { id: 'a4', label: 'SPOIL_AL' },
                    ],
                    zones: [{ id: 'z1', label: 'SPOIL_Z' }, { id: 'z2', label: 'HID_Z', hideFromMe: true }],
                    countdowns: [{ id: 'cd1', label: 'Gala', targetDay: 5, targetTime: '18:00', source: 'custom' }],
                },
            },
        },
    }));
    assertHtmlInvariants(ckHtml, 'clock-t6');
    const ckDoc = parseHtml(ckHtml);
    assert.ok(!ckHtml.includes('a@b') && !ckHtml.includes('BOG') && !ckHtml.includes('HID_') && !ckHtml.includes('SPOIL'));
    assert.ok(ckDoc.body.textContent.includes('Snoozed → Day 3'), 'day:3 must not collapse to sameDay when ckDate is set');
    assert.equal(ckDoc.querySelector('[data-act="ck-alarm-snooze"]').getAttribute('aria-label'), 'Snooze 10 minutes');
    assert.equal(ckDoc.querySelector('[data-act="ck-alarm-edit"][data-id="a1"]').getAttribute('data-repeat'), '0');
    assert.equal(ckDoc.querySelector('[data-act="ck-alarm-edit"][data-id="a2"]').getAttribute('data-repeat'), '1');
    assert.equal(ckDoc.querySelector('[data-tab="clock-al"]').textContent, 'Bells · 2');
    assert.equal(ckDoc.querySelector('[data-tab="clock-wc"]').textContent, 'World Clock');
    assert.ok(ckDoc.querySelector('[data-pane="clock-cd"]').textContent.includes('6:00 PM'));

    const ckCalLock = renderClockApp(mkEnv({ id: 'clock', label: 'Clock', type: 'clock' }, {
        allApps: [{ id: 'almanac', label: 'Almanac', type: 'calendar' }],
        isSnoopLocked: k => k === 'almanac',
        ctx: { interactive: true, snoop: { active: true, stillLockedApps: ['almanac'] }, extraApps: { clock: { countdowns: [{ id: 'cd', label: 'ALMANAC_LEAK', source: 'calendar' }] } } },
    }));
    assert.ok(!ckCalLock.includes('ALMANAC_LEAK'));
});

test('P6C-2A.20 (T7): null-proto & non-scalar inputs, stale owner unlock flags, cross-app locks, snoop UI edge cases, invariant check', () => {
    const bad = { toString: 1, valueOf: 1 };
    const np = obj => Object.assign(Object.create(null), obj);

    assert.doesNotThrow(() => {
        assertHtmlInvariants(renderVoiceMemosApp(mkEnv({ id: 'voicememos', label: 'VM', type: 'voicememos' }, {
            ctx: { interactive: true, extraApps: np({ voicememos: np({ items: [np({ id: 'v1', title: bad, speaker: bad, transcript: bad, tags: [bad, Object.create(null)], durationSec: bad })] }) }) },
        })), 'np-vm');
        assertHtmlInvariants(renderMusicApp(mkEnv({ id: 'music', label: 'Mu', type: 'music' }, {
            ctx: { interactive: true, extraApps: np({ music: np({ tracks: [np({ id: 't1', title: bad, artist: bad, genre: bad })], playlists: [np({ id: 'p1', name: bad, trackIds: [bad] })], nowPlaying: np({ title: bad }) }) }) },
        })), 'np-mu');
        assertHtmlInvariants(renderCluesScreen({ ctx: np({ interactive: true, shareArcs: [np({ id: bad, label: bad }), np({ id: 'a1', label: bad })], clues: [np({ id: 'c1', title: bad, snippet: bad, note: bad, tags: [bad], img: bad, url: bad })] }), owner: np({ id: 'alice' }), accent: bad }), 'np-clues');
        assertHtmlInvariants(renderAlertsOverlay([np({ id: bad, title: 'Ok', body: bad, issuer: bad, severity: bad })], { interactive: true }), 'np-alerts');
        assertHtmlInvariants(renderSnoopLogSection([np({ kind: bad, detail: bad, actorLabel: bad, viewerId: bad, caughtRisk: bad })]), 'np-log');
        assertHtmlInvariants(renderBurnerPicker(np({ interactive: true, activeBurnerId: bad, burners: [np({ id: 'b1', label: bad, handle: bad, number: bad, email: bad })] }), np({ id: 'alice', handle: bad, name: bad }), 'chats'), 'np-burn');
        assertHtmlInvariants(renderShareSheet({ ctx: np({ interactive: true, shareArcs: [np({ id: bad, label: bad }), np({ id: 'a1', label: bad })] }), owner: np({ id: 'alice' }), theme: {}, allApps: [], contacts: [], groups: [] }), 'np-share');
        assertHtmlInvariants(renderSocialApp(mkEnv({ id: 'social', label: 'Social', type: 'social' }, {
            extraFeeds: { social: [np({ id: 's1', by: 'bob', text: bad, img: 'pic', callback: true, throwback: 'D1' }), np({ id: 's2', by: bad, anon: true, text: Object.create(null) })] },
        })), 'np-soc');
        assertHtmlInvariants(renderPhoneApp(mkEnv({ id: 'phone', label: 'Phone', type: 'phone' }, {
            ctx: { interactive: true, interactions: np({ voicemails: [np({ id: bad, from: bad, number: bad, transcript: bad, time: bad })], callLogs: [np({ id: bad, with: bad, status: 'voicemail', transcript: bad })], deletedVoicemails: ['vmt:00000000'] }) },
        })), 'np-phone');
    });

    // Stale owner unlocked/hiddenUnlocked ignored during active snoop + legacyKey note match + deleted note checklist/img + Infinity pin
    const snoop = { active: true, viewerId: 'bob', targetId: 'alice', allowDeleted: true, unlockedNotes: ['nt_leg1'], unlockedMemos: [], unlockedHidden: false, hasPasscode: false, passcodeHint: 'h'.repeat(200) };
    const vmStale = renderVoiceMemosApp(mkEnv({ id: 'voicememos', label: 'VM', type: 'voicememos' }, {
        ctx: { interactive: true, snoop, extraApps: { voicememos: { items: [{ id: 'v1', title: 'T', transcript: 'STALE_VM', locked: true, unlocked: true, hasPin: true }] } } },
    }));
    assert.ok(!vmStale.includes('STALE_VM'));

    const ntStale = renderNotesApp(mkEnv({ id: 'notes', label: 'Notes', type: 'notes' }, {
        items: [{ title: 'Leg', legacyKey: 'leg1', locked: true, body: 'LEG_OK' }],
        ctx: {
            interactive: true, snoop,
            notesModel: {
                items: [
                    { id: 'n1', title: 'T', body: 'STALE_NOTE', locked: true, unlocked: true, hasPin: true },
                    { id: 'nt_leg1', title: 'Leg', body: 'LEG_OK', locked: true, unlocked: false, hasPin: true },
                    { id: 'ninf', title: 'Inf', body: 'X', locked: true, pin: Infinity },
                ],
                deleted: [{ id: 'nd1', title: 'Del', body: 'B', img: 'delpic', checklist: [{ id: 'k1', text: 'DEL_CHK', done: true }] }],
            },
        },
    }));
    assert.ok(!ntStale.includes('STALE_NOTE'));
    assert.ok(ntStale.includes('LEG_OK'));
    assert.ok(ntStale.includes('DEL_CHK') && ntStale.includes('delpic.png'));
    assert.equal(parseHtml(ntStale).querySelector('[data-note-id="ninf"] [data-act="note-unlock"]'), null, 'Infinity pin is not a valid PIN');

    const ntNonInt = renderNotesApp(mkEnv({ id: 'notes', label: 'Notes', type: 'notes' }, {
        ctx: { interactive: false, snoop, notesModel: { items: [], deleted: [{ id: 'nd2', title: 'L', locked: true, hasPin: true }] } },
    }));
    assert.ok(ntNonInt.includes('This note is locked.') && !ntNonInt.includes('No PIN set'));

    const glStale = renderGalleryApp(mkEnv({ id: 'gallery', label: 'Photos', type: 'gallery' }, {
        ctx: { interactive: true, snoop, photoAlbums: { hiddenUnlocked: true, hidden: [{ id: 'hp', img: 'STALE_HP', hidden: true }], counts: { hidden: 1 } } },
    }));
    assert.ok(!glStale.includes('STALE_HP'));

    // Pinless Studio-bypassed snoop omits photo-lock-hidden
    const glBypass = renderGalleryApp(mkEnv({ id: 'gallery', label: 'Photos', type: 'gallery' }, {
        ctx: { interactive: true, snoop: { ...snoop, unlockedHidden: true }, photoAlbums: { hidden: [{ id: 'hp', img: 'okhp', hidden: true }], counts: { hidden: 1 } } },
    }));
    assert.equal(parseHtml(glBypass).querySelector('[data-act="photo-lock-hidden"]'), null);
    const glHint = renderGalleryApp(mkEnv({ id: 'gallery', label: 'Photos', type: 'gallery' }, {
        ctx: { interactive: true, snoop: { ...snoop, hasPasscode: true }, photoAlbums: { hidden: [], counts: { hidden: 1 } } },
    }));
    assert.equal(parseHtml(glHint).querySelector('.qt-lock-phint').textContent, `Hint: ${'h'.repeat(160)}`);

    // Camera omits data-photo-mut during snoop & hides shots when gallery is locked
    const camSnoop = renderCameraApp(mkEnv({ id: 'camera', label: 'Camera', type: 'camera' }, {
        extraFeeds: { camera: [{ id: 'c1', img: 'shot1', caption: 'SHOT' }] },
        ctx: { interactive: true, snoop },
    }));
    assert.ok(!camSnoop.includes('data-photo-mut') && !camSnoop.includes('data-act="snap"'));
    const camLocked = renderCameraApp(mkEnv({ id: 'camera', label: 'Camera', type: 'camera' }, {
        extraFeeds: { camera: [{ id: 'c1', img: 'SHOT_LEAK', caption: 'SHOT' }] },
        ctx: { interactive: true, snoop: { ...snoop, stillLockedApps: ['gallery'] } },
    }));
    assert.ok(!camLocked.includes('SHOT_LEAK'));

    // Chat screen omits data-draft and dial/editgroup during 6C snoop
    const chSnoop = renderChatScreen({
        th: { ckey: 'D:alice+bob', draft: 'DRAFT_LEAK' },
        ctx: { interactive: true, snoop },
        owner: { id: 'alice', name: 'Alice', handle: 'alice' },
        chat: { kind: 'dm', title: 'Bob', contact: { id: 'bob' } },
        isLocked: false, chatsAccent: '', leftAva: '', hSub: '', strip: '', timestampText: '', threadHtml: '', loc: '',
        contacts: [], blockedSet: new Set(), theme: {}, ava: () => '<div></div>', avatarUrl: () => '', isNeverFor: () => false, appTermFn: (_a, _k, fb) => fb,
    });
    assert.ok(!chSnoop.includes('DRAFT_LEAK') && !chSnoop.includes('data-act="dial"'));

    // Cross-app stillLockedApps: Contacts & Phone
    const coRes = renderContactsScreens({
        ctx: { interactive: true, snoop: { active: true, stillLockedApps: ['chats', 'gallery', 'phone'] } },
        story: baseStory(), owner: { id: 'alice', name: 'Alice', handle: 'alice' }, chats: [],
        contacts: [{ name: 'Bob', c: { id: 'bob', name: 'Bob', handle: 'bobby' }, sharedGroups: [{ name: 'GRP_LEAK' }], sharedPhotos: [{ img: 'PH_LEAK' }], recentCalls: [{ status: 'CALL_LEAK' }] }],
        contactsAccent: '', blockedSet: new Set(), allApps: baseStory().apps,
        appLabel: (_i, fb) => fb, ava: () => '<div></div>', avatarUrl: () => '', photoUrl: id => `https://st.local/${id}.png`, isNeverFor: () => false,
    });
    assert.ok(!coRes.detailScreens.includes('GRP_LEAK') && !coRes.detailScreens.includes('PH_LEAK') && !coRes.detailScreens.includes('CALL_LEAK'));

    const phRes = renderPhoneApp(mkEnv({ id: 'phone', label: 'Phone', type: 'phone' }, {
        th: { ckey: 'D:alice+bob', messages: [{ kind: 'event', ev: 'CALL', other: { id: 'bob' }, state: 'voicemail', transcript: 'TH_CALL_LEAK' }] },
        contacts: [{ name: 'CON_LEAK', c: { id: 'bob', name: 'Bob' } }],
        ctx: {
            interactive: true,
            snoop: { active: true, stillLockedApps: ['contacts', 'chats'] },
            contactsModel: { custom: [{ id: 'cc1', name: 'CUSTOM_LEAK', number: '555-9999' }] },
            interactions: { customContacts: [{ id: 'cc2', name: 'INTER_LEAK', number: '555-8888' }] },
        },
    }));
    assert.ok(!phRes.includes('TH_CALL_LEAK') && !phRes.includes('CON_LEAK') && !phRes.includes('CUSTOM_LEAK') && !phRes.includes('INTER_LEAK'));

    // assertHtmlInvariants catches unclosed/mismatched tags, data:text/html, and //
    assert.throws(() => assertHtmlInvariants('<div><span></div>', 'bad-close'));
    assert.throws(() => assertHtmlInvariants('<a href="data:text/html,hi">x</a>', 'bad-data'));
    assert.throws(() => assertHtmlInvariants('<img src="//evil.example/x.png">', 'bad-proto-rel'));
});

test('P6C-2A.21 (T8): voicemail deletion with both who & number, stableItemId vm parity, Recents suppression, publicAppStateFor vmt:', () => {
    const rawIdless = { from: 'bob', number: '555-0101', transcript: 'Secret parcel drop', direction: 'in' };
    const expectedId = stableItemId('vm', rawIdless);
    const ph1 = renderPhoneApp(mkEnv({ id: 'phone', label: 'Phone', type: 'phone' }, {
        ctx: {
            interactive: true,
            interactions: {
                voicemails: [rawIdless],
                callLogs: [{ id: 'cl1', number: '555-0101', status: 'voicemail', transcript: 'Secret parcel drop' }],
                deletedVoicemails: [expectedId],
            },
        },
    }));
    assert.ok(!ph1.includes('Secret parcel drop'), 'deleted stored VM with who+number suppresses number-only recent & Recents transcript');

    // publicAppStateFor-projected vmt: parity
    const mem = {
        cast: { alice: { id: 'alice', name: 'Alice' }, bob: { id: 'bob', name: 'Bob' } },
        appState: {
            alice: {
                deletedVoicemails: voicemailTombstoneEntries({ id: 'vm_9', from: 'bob', number: '555-0102', transcript: 'Meet at dock' }),
            },
        },
    };
    const pub = publicAppStateFor(mem, 'alice');
    assert.ok(pub.deletedVoicemails.some(k => k.startsWith('vmt:')));
    const ph2 = renderPhoneApp(mkEnv({ id: 'phone', label: 'Phone', type: 'phone' }, {
        th: { ckey: 'D:alice+bob', messages: [{ kind: 'event', ev: 'CALL', other: { id: 'bob' }, state: 'voicemail', transcript: 'Meet at dock' }] },
        ctx: { interactive: true, interactions: pub },
    }));
    assert.ok(!ph2.includes('Meet at dock'));
});

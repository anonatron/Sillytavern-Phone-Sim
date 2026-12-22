import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, docObj, elements, prompts, toasts, setFetch } = mock;

globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;

const MEM = await import('../src/memory.js');
const ENG = await import('../src/engine.js');
const STYLE = await import('../src/style.js');
const PROF = await import('../src/profiles.js');
const LORE = await import('../src/lore.js');
const IMG = await import('../src/images.js');
const STUDIO = await import('../src/ui-studio.js');
const SETUI = await import('../src/ui-settings.js');
const INBOX = await import('../src/ui-inbox.js');
const STATEUI = await import('../src/ui-state.js');
const UI = await import('../src/ui.js');
const UIPLOT = await import('../src/ui-plot.js');
const UILORE = await import('../src/ui-lore.js');
const UIPEOPLE = await import('../src/ui-people.js');
const UIPROF = await import('../src/ui-profiles.js');
const UIIMG = await import('../src/ui-images.js');
const UIH = await import('../src/ui-helpers.js');
const UIAPPS = await import('../src/ui-apps.js');
const UIRULES = await import('../src/ui-rules.js');
const UIBUD = await import('../src/ui-budget.js');
const UICOP = await import('../src/ui-copilot.js');
const UIWEB = await import('../src/ui-web.js');
const UIASSIST = await import('../src/ui-assist.js');
const EVENTS = await import('../src/events.js');
const IDX = await import('../index.js');

const origCreateElement = docObj.createElement;
const origGetById = docObj.getElementById;
const origQuerySel = docObj.querySelector;
const origBodyAppend = docObj.body.appendChild;

// All 140 data-s attributes from 1b76672:src/ui.js settingsHtml (dynamic keys expanded in test).
const OLD_DRAWER_KEYS = [
    'ai.appTokens', 'ai.auto', 'ai.calls', 'ai.contextMessages', 'ai.customKey', 'ai.customModel',
    'ai.customUrl', 'ai.enabled', 'ai.expansion', 'ai.maxTokens', 'ai.pauseBackground', 'ai.replies',
    'ai.search', 'ai.source', 'ai.temperature', 'ai.usePreset', 'autoAcceptCast', 'autoHackFx',
    'autoPopout', 'autoWeather', 'automations.afterReply', 'automations.combine',
    'automations.combinedMax', 'dateStamps', 'defaultPov', 'enabled', 'events.chance',
    'events.chanceStep', 'events.enabled', 'events.mode', 'events.perDay', 'events.perTurn',
    'events.tokens', 'feeds.schedule.${k}.every', 'feeds.schedule.${k}.focus',
    'feeds.schedule.${k}.mode', 'feeds.schedule.${k}.tokens', 'fillerMode', 'flavorChats', 'fx',
    'images.approval', 'images.backend', 'images.customKey', 'images.customModel',
    'images.customUrl', 'images.enabled', 'images.negative', 'images.perDay', 'images.perTurn',
    'images.promptMode', 'images.queue', 'images.size', 'images.style', 'images.uses.${v}',
    'imgBase', 'inline', 'inlineLast', 'integrations.bunnymo.autoAttach',
    'integrations.bunnymo.enabled', 'integrations.bunnymo.useInPrompts',
    'integrations.bunnymo.writeForNew', 'integrations.des.clock', 'integrations.des.enabled',
    'integrations.des.location', 'integrations.des.scene', 'integrations.des.weather',
    'integrations.tunnel.mode', 'liveReveal', 'memories.approve', 'memories.enabled',
    'memories.every', 'memories.maxMessages', 'memories.perChar', 'names.leakToast',
    'names.tellReal', 'narrator.depth', 'narrator.direction', 'narrator.groupBeat',
    'narrator.groupBeatEvery', 'narrator.groupBeatLines', 'narrator.inject', 'narrator.legacyTags',
    'narrator.recap', 'narrator.recapLines', 'narrator.staticDepth', 'narrator.tiered',
    'narrator.worldDepth', 'npcs.offscreen', 'npcs.offscreenMax', 'offscreenLife.enabled',
    'offscreenLife.every', 'offscreenLife.images', 'offscreenLife.maxPeople',
    'offscreenLife.minAbsent', 'offscreenLife.networks', 'offscreenLife.tokens',
    'outreach.contactsCount', 'outreach.enabled', 'outreach.fillMessages', 'outreach.mode',
    'outreach.perTurn', 'outreach.tokens', 'phoneLinesVisible', 'phoneLook.frost',
    'phoneLook.textSize', 'photos.offerToAI', 'rules.enabled', 'rules.mode', 'rules.perTurn',
    'rules.tokens', 'showChip', 'story.badge', 'story.countMinor', 'story.countTexts',
    'story.desStrict', 'story.holdOffScene', 'story.queue', 'story.queueBudget',
    'story.queueStyle', 'story.recapScope', 'story.sceneTopK', 'story.sceneWindow', 'style.${k}',
    'style.inject', 'style.strictPov', 'vision.customKey', 'vision.customModel',
    'vision.customUrl', 'vision.enabled', 'vision.source', 'weather.ahead', 'weather.askStart',
    'weather.climate', 'weather.enabled', 'weather.every', 'weather.hemisphere', 'weather.inject',
    'weather.units', 'web.psychology', 'web.rawSecrets',
];

const VOID_TAGS = new Set(['INPUT', 'IMG', 'BR', 'HR', 'META', 'LINK', 'SOURCE', 'AREA', 'COL', 'WBR']);
const decodeEnt = s => String(s || '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const camelize = k => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const dasherize = k => k.replace(/([A-Z])/g, '-$1').toLowerCase();

/** Minimal HTML-parsing, selector-matching, async-event-dispatching DOM node for Studio tests. */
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
        get firstChild() { return el.children[0] || null; },
        get lastElementChild() { return el.children[el.children.length - 1] || null; },
        style: {},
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
        replaceWith(other) {
            if (!el.parentNode) return;
            const p = el.parentNode; const i = p.children.indexOf(el);
            if (i >= 0) { other.parentNode = p; p.children[i] = other; el.parentNode = null; }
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
        get innerHTML() { return rawHtml; },
        set innerHTML(h) {
            rawHtml = String(h ?? '');
            el.children = [];
            textVal = '';
            valueSet = false;
            parseInto(el, rawHtml, ownerDoc);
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
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9-]+)((?:\s+[^\s"'=<>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(html))) {
        if (m[0].startsWith('<!--')) continue;
        if (m[5] !== undefined) {
            const top = stack[stack.length - 1];
            if (top.tagName === 'TEXTAREA' || top.tagName === 'OPTION' || top.tagName === 'H4' || top.tagName === 'SUMMARY' || top.tagName === 'SMALL') {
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
                if (stack[i].tagName === tag) { stack.length = i; break; }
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
        if (!selfClose) stack.push(node);
    }
}

function matchCompound(el, raw) {
    if (!el || el.nodeType !== 1) return false;
    let s = raw.trim();
    if (!s) return false;
    if (s === '*') return true;
    // Attribute tokens
    const attrs = [];
    s = s.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, v1, v2, v3) => {
        attrs.push([k.trim().toLowerCase(), v1 !== undefined ? v1 : v2 !== undefined ? v2 : v3]);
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
    for (const [k, v] of attrs) {
        if (!el.hasAttribute(k)) return false;
        if (v !== undefined && el.getAttribute(k) !== v) return false;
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

function assertNoInlineHandlers(html, label) {
    // Strip text nodes and check only opening tags for inline on*= attributes.
    const tags = String(html || '').match(/<[a-zA-Z][^>]*>/g) || [];
    for (const tg of tags) {
        assert.ok(!/\son[a-z]+\s*=/i.test(tg), `${label}: unexpected inline handler in ${tg}`);
    }
}

function resetSt() {
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    docObj.createElement = origCreateElement;
    docObj.getElementById = origGetById;
    docObj.querySelector = origQuerySel;
    docObj.body.appendChild = origBodyAppend;
    docObj.activeElement = null;
    elements.clear();
    try { localStorage.removeItem('phx-ui-mode'); } catch (e) { /* */ }
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p4a2';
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
    IDX.state.des = null;
    IDX.state.pop = { pov: null, ckey: null, key: null, screen: null, activeScreen: null };
    IDX.state.popScreens = Object.create(null);
    IDX.state.popFrame = null;
    IDX.state.memory.file = 'phonesim-chat-p4a2.json';
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    IDX.state.memory.mem = null;
    const s = IDX.S();
    s.ai.pauseBackground = true;
    s.fillerMode = 'canned';
    s.flavorChats = 0;
    s.photos.autoScan = false;
    s.weather.askStart = false;
    return s;
}

function makeChat() {
    const m = MEM.emptyMemory('chat-p4a2');
    m.clock = { day: 3, date: '2026-03-14', time: '21:30' };
    m.turn = 10;
    m.cast.alice = {
        id: 'alice', name: 'Alice', handle: 'ali', hasPhone: true, kind: 'character',
        role: 'detective',
        secret: { names: ['Aurelia Vance', 'Aurelia'], knownBy: ['bob'], revealed: false },
        persona: { outer: 'calm', inner: 'anxious', secrets: 'stole_the_emerald_ledger' },
        bio: 'private_bio_token_xyz',
    };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bobby', hasPhone: true, kind: 'character', role: 'baker' };
    m.cast.ghost = {
        id: 'ghost', name: 'Nightcaller', handle: 'unknown_9', hasPhone: false, kind: 'mystery',
        mystery: {
            hideFromMe: true, revealed: false, linkedTo: 'bob',
            truth: 'obsidian_harbor_syndicate_boss',
            motive: 'revenge_for_sunken_ferry',
            endgame: 'burn_the_clocktower_archive',
            knows: 'vault_code_9941',
            nextHint: 'drop_brass_key_at_pier',
            brief: 'Speaks in short riddles.',
        },
    };
    IDX.state.memory.mem = m;
    IDX.rebuildEngine();
    return m;
}

test('manifest version is >= 4.43.0', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    const [maj, min, pat] = String(manifest.version || '').split('.').map(Number);
    assert.ok([maj, min, pat].every(Number.isInteger), `invalid semver: ${manifest.version}`);
    assert.ok(maj > 4 || (maj === 4 && (min > 43 || (min === 43 && pat >= 0))), `expected >= 4.43.0, got ${manifest.version}`);
});

test('thin drawer keeps essentials only, calls ensureWandMenu, and orphans zero data-s keys', async () => {
    const s = resetSt();
    const m = makeChat();
    m.loreInbox.push({ id: 'l1', book: 'b', entry: { comment: 'c', content: 'x' } });

    const dh = SETUI.drawerHtml(s, IDX.api);
    for (const must of [
        'data-s="enabled"', 'data-s="ai.pauseBackground"', 'name="phx-scope"',
        'id="phx_profile"', 'data-s="ai.source"', 'data-s="ai.customUrl"',
        'data-s="ai.customModel"', 'data-s="ai.customKey"', 'id="phx-budget"',
        'data-ui="open"', 'data-ui="manage"', 'data-inbox-badge',
        'data-jump="overview:inbox"', 'data-jump="settings:costs"', 'data-jump="settings:costs:routing"',
    ]) {
        assert.ok(dh.includes(must), `drawer missing ${must}`);
    }
    for (const gone of [
        'data-s="narrator.direction"', 'data-s="weather.enabled"', 'data-ui="offdayrun"',
        'data-s="images.enabled"', 'data-s="vision.enabled"', 'data-s="integrations.des.enabled"',
        'data-ui="locked"', 'data-s="memories.enabled"', 'data-s="showLauncher"',
    ]) {
        assert.ok(!dh.includes(gone), `drawer should not contain ${gone}`);
    }
    assertNoInlineHandlers(dh, 'drawerHtml');

    // initSettingsUi mounts drawer and invokes ensureWandMenu
    let wandCalls = 0;
    const host = makeNode('div', { id: 'extensions_settings2' });
    docObj.createElement = tag => makeNode(tag);
    docObj.getElementById = id => (id === 'extensions_settings2' ? host : (id === 'phx-settings-root' ? host.children[0] || null : null));
    const apiWrap = Object.assign(Object.create(IDX.api), IDX.api, { ensureWandMenu: () => { wandCalls++; } });
    await UI.initSettingsUi(apiWrap);
    assert.equal(wandCalls, 1);
    assert.ok(host.children[0] && host.children[0].id === 'phx-settings-root');
    // Restore API pointer to real IDX.api
    await UI.initSettingsUi(IDX.api);

    // Collect every rendered data-s across Drawer + all Studio settings panels + cast list (ui.js)
    const opts = { simple: false, openMap: new Map(), hasChat: true };
    const uiSrc = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
    const styleHtml = SETUI.styleNarratorHtml(s, IDX.api, opts);
    const weatherHtml = SETUI.weatherSettingsHtml(s, IDX.api, opts);
    const displayHtml = SETUI.displaySettingsHtml(s, IDX.api, opts);
    const allHtml = [
        dh,
        SETUI.apiSettingsHtml(s, IDX.api, opts),
        styleHtml,
        weatherHtml,
        displayHtml,
        SETUI.integrationsSettingsHtml(s, IDX.api, opts),
        SETUI.libraryDataHtml(s, IDX.api, opts),
        SETUI.automationsSettingsHtml(s, IDX.api, opts),
        SETUI.memoriesSettingsHtml(s, IDX.api, opts),
        SETUI.namesSecretsHtml(s),
        SETUI.npcAdvHtml(s, IDX.api, opts),
        SETUI.appsSettingsHtml(s, IDX.api, opts),
        SETUI.picturesSettingsHtml(s, IDX.api, opts),
        uiSrc,
    ].join('\n');

    const present = new Set([...allHtml.matchAll(/data-s="([^"]+)"/g)].map(x => x[1]));
    const expected = [];
    for (const k of OLD_DRAWER_KEYS) {
        if (k.includes('feeds.schedule.${k}.')) {
            for (const fk of Object.keys(s.feeds.schedule || {})) expected.push(k.replace('${k}', fk));
        } else if (k === 'images.uses.${v}') {
            for (const [uv] of IMG.IMAGE_USES) expected.push(`images.uses.${uv}`);
        } else if (k === 'style.${k}') {
            for (const sk of Object.keys(STYLE.STYLE_DIALS)) expected.push(`style.${sk}`);
        } else {
            expected.push(k);
        }
    }
    const missing = expected.filter(k => !present.has(k));
    assert.deepEqual(missing, [], `orphaned data-s keys: ${missing.join(', ')}`);

    // Newly exposed DEFAULTS + P4A.1 settings
    const newlyExposed = [
        'showLauncher', 'notifications.sharedRead',
        'notifications.sharedApps.news', 'notifications.sharedApps.forum',
        'notifications.sharedApps.weather', 'notifications.sharedApps.social',
        'notifications.sharedApps.calendar', 'notifications.sharedApps.jobs',
        'web.beliefs', 'readReceipts', 'historyLines',
        'photos.maxOffered', 'photos.autoScan', 'photos.eventScope',
        'npcs.offscreenMax', 'npcs.promoteAfter', 'memories.timeFormat',
    ];
    for (const k of newlyExposed) assert.ok(present.has(k), `missing newly exposed setting ${k}`);
    assert.ok(allHtml.includes('data-path="avatar"'));
    assert.ok(allHtml.includes('data-ui="actions"'));
    assert.ok(styleHtml.includes('data-jump="plot:quests:threads"'));
    assert.ok(!styleHtml.includes('data-ui="locked"'));
    assert.ok(weatherHtml.includes('data-ui="setstart"'));
    assert.ok(displayHtml.includes('data-ui="homereset"'));
});

test('resolveRoute, parseJump, and no-chat-open global Studio mode', async () => {
    resetSt();
    assert.equal(STUDIO.STUDIO_HUBS.length, 6);
    const cases = [
        ['overview', 'overview', 'inbox'], ['inbox', 'overview', 'inbox'],
        ['cast', 'cast', 'cast'], ['chars', 'cast', 'cast'], ['web', 'cast', 'web'],
        ['networks', 'cast', 'networks'], ['groups', 'cast', 'groups'],
        ['world', 'cast', 'world'], ['npcs', 'cast', 'npcs'],
        ['quests', 'plot', 'quests'], ['arcs', 'plot', 'quests'],
        ['timeline', 'plot', 'quests'], ['threads', 'plot', 'quests'],
        ['events', 'plot', 'events'], ['rules', 'plot', 'events'], ['copilot', 'plot', 'copilot'],
        ['ledger', 'continuity', 'ledger'], ['watcher', 'continuity', 'watcher'],
        ['canon', 'continuity', 'canon'], ['lore', 'continuity', 'lore'],
        ['memories', 'continuity', 'memories'], ['memory', 'continuity', 'state'],
        ['names', 'continuity', 'names'], ['state', 'continuity', 'state'],
        ['apps', 'apps', 'apps'], ['images', 'apps', 'images'], ['pictures', 'apps', 'images'],
        ['themes', 'apps', 'themes'],
        ['costs', 'settings', 'costs'], ['inspect', 'settings', 'costs'],
        ['settings', 'settings', 'costs'], ['api', 'settings', 'api'],
        ['style', 'settings', 'style'], ['weather', 'settings', 'weather'],
        ['display', 'settings', 'display'], ['integrations', 'settings', 'integrations'],
        ['library', 'settings', 'library'],
    ];
    for (const [tab, hub, sub] of cases) {
        const r = STUDIO.resolveRoute({ tab }, { hasChat: true });
        assert.equal(r.hub, hub, `tab ${tab} hub`);
        assert.equal(r.sub, sub, `tab ${tab} sub`);
    }
    assert.equal(STUDIO.resolveRoute({ tab: 'timeline' }).arcSub, 'timeline');
    assert.equal(STUDIO.resolveRoute({ tab: 'threads' }).arcSub, 'threads');
    assert.equal(STUDIO.resolveRoute({ tab: 'inspect' }).costSub, 'inspect');
    assert.deepEqual(STUDIO.resolveRoute({}, { hasChat: true, focusId: 'alice' }), { hub: 'cast', sub: 'cast' });
    assert.deepEqual(STUDIO.resolveRoute({}, { hasChat: true }), { hub: 'overview', sub: 'inbox' });
    // Prototype-key safety
    assert.equal(STUDIO.hubById('__proto__'), null);
    assert.deepEqual(STUDIO.resolveRoute({ hub: '__proto__', tab: 'constructor' }, { hasChat: true }), { hub: 'overview', sub: 'inbox' });

    // parseJump preserves colons inside event/rule IDs
    assert.deepEqual(STUDIO.parseJump('events:rule:r1'), { tab: 'events', event: 'rule:r1' });
    assert.deepEqual(STUDIO.parseJump('plot:events:rule:r1'), { hub: 'plot', sub: 'events', event: 'rule:r1' });
    assert.deepEqual(STUDIO.parseJump('settings:costs:caps'), { hub: 'settings', sub: 'costs', costSub: 'caps' });
    assert.deepEqual(STUDIO.parseJump('apps:apps:__home'), { hub: 'apps', sub: 'apps', app: '__home' });
    assert.deepEqual(STUDIO.parseJump('images:needed'), { tab: 'images', picView: 'needed' });

    // No-chat-open global Studio mode
    IDX.state.settingsScope = 'chat';
    docObj.createElement = tag => makeNode(tag);
    let captured = null;
    stCtx.callGenericPopup = async (root, _type, _v, opts) => {
        captured = { root, opts };
        // Navigate to library sub-tab while no chat is open
        const libBtn = root.querySelector('[data-sub="library"]');
        assert.ok(libBtn);
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'api');
        assert.ok(root.innerHTML.includes('id="phx_vprofile"'), 'global api pane includes vision settings when no chat is open');
        for (const hid of ['overview', 'cast', 'plot', 'continuity', 'apps']) {
            assert.equal(root.querySelector(`[data-hub="${hid}"]`).disabled, true, `${hid} should be disabled without chat`);
        }
        assert.equal(root.querySelector('[data-hub="settings"]').disabled, false);
        assert.equal(root.querySelector('[data-scope-btn="chat"]').disabled, true);
        await libBtn.dispatch('click');
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'library');
        assert.ok(root.querySelector('[data-libjson]'));
        assert.ok(!root.querySelector('[data-act="wipe"]'));
        return true;
    };
    await UI.openManager(null, { tab: 'images' });
    assert.ok(captured);
    assert.equal(captured.opts.allowVerticalScrolling, true);
    assert.equal(IDX.state.settingsScope, 'global');
});

test('Review Inbox renders all 8+ queues, escapes XSS, respects hideFromMe, and runs actions', async () => {
    resetSt();
    const m = makeChat();
    const xss = '<img src=x onerror=alert(1)>';
    const boundarySpoiler = 'A'.repeat(190) + 'obsidian_harbor_syndicate_boss';
    m.cast.newbie = { id: 'newbie', name: `Zed ${xss}`, kind: 'npc', pending: true, role: 'courier' };
    m.cast.newbie2 = { id: 'newbie2', name: 'Mina', kind: 'npc', pending: true };
    m.watcher = {
        pending: [{ id: 'wp1', kind: 'rel', a: 'ghost', b: 'bob', value: 'ally', certainty: 'clear', quote: 'obsidian_harbor_syndicate_boss' }],
        flags: [{ id: 'wf1', value: `Flag ${xss}` }],
        log: [],
    };
    m.conflicts = [{ id: 'cf1', status: 'open', src: 'lore', book: 'City', fact: `Fact ${xss}`, excerpt: boundarySpoiler, winner: 'story', factSrc: 'story' }];
    m.loreInbox = [{ id: 'lo1', book: 'City', charId: 'ghost', entry: { comment: 'Note on Bob', content: boundarySpoiler } }];
    m.memoryInbox = [{ id: 'mm1', who: 'alice', entry: { comment: 'Memory 1', content: 'revenge_for_sunken_ferry' } }];
    m.quests = [{
        id: 'q1', name: 'Harbor Case', status: 'active', premise: 'ULTRA_SECRET_ARC_PREMISE',
        revealUnlocked: false, stage: 0,
        stages: [{ name: 'Clue', phase: 'setup' }, { name: 'Showdown', phase: 'climax' }],
        pendingAdvance: { from: 0, to: 1, reason: 'vault_code_9941' },
    }, {
        id: 'q2', name: 'Bakery Arc', status: 'active', stage: 0,
        stages: [{ name: 'Mix', phase: 'setup' }, { name: 'Bake', phase: 'rising' }],
        pendingAdvance: { from: 0, to: 1, reason: 'dough rose' },
    }];
    m.suggestions = [{ id: 'sg1', eventId: 'ev1', name: `Sug ${xss}`, prompt: 'burn_the_clocktower_archive' }];
    m.imageSlots = [{ id: 'is1', desc: 'Bob in coat', owner: 'ghost', use: 'photos', reason: 'test' }];
    m.deferred = [{ id: 'df1', kind: 'events', label: 'Deferred job', est: 420 }];

    const calls = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        neededPhotos: () => [{ id: 'np1', desc: 'Rainy street', owner: 'alice' }],
        deferredQueue: () => m.deferred,
        acceptCast: ids => { calls.push(['acceptCast', ids]); ids.forEach(id => { if (m.cast[id]) delete m.cast[id].pending; }); },
        watcherAction: (a, id) => { calls.push(['watcher', a, id]); if (a === 'accept') m.watcher.pending = m.watcher.pending.filter(x => x.id !== id); },
        memoryAction: async (id, a) => { calls.push(['mem', id, a]); m.memoryInbox = m.memoryInbox.filter(x => x.id !== id); },
        arcAdvanceAction: (id, a, o) => { calls.push(['arc', id, a, o]); const q = m.quests.find(x => x.id === id); if (q) delete q.pendingAdvance; },
        askStoryStart: async o => { calls.push(['askStoryStart', o]); },
        openStorySetup: undefined,
    });

    const html = INBOX.overviewHtml(api);
    assertNoInlineHandlers(html, 'overviewHtml');
    assert.ok(!html.includes('<img src=x'), 'XSS must be escaped');
    assert.ok(html.includes('&lt;img src=x'));
    for (const secret of [
        'obsidian_harbor_syndicate_boss', 'obsidian_harbor', 'revenge_for_sunken_ferry',
        'burn_the_clocktower_archive', 'vault_code_9941', 'ULTRA_SECRET_ARC_PREMISE',
        'Note on Bob', 'Bob in coat',
    ]) {
        assert.ok(!html.includes(secret), `overviewHtml leaked spoiler: ${secret}`);
    }
    for (const dkey of ['ix-cast', 'ix-watcher', 'ix-canon', 'ix-lore', 'ix-memories', 'ix-arcs', 'ix-suggestions', 'ix-images', 'ix-deferred']) {
        assert.ok(html.includes(`data-dkey="${dkey}"`), `missing inbox queue ${dkey}`);
    }
    assert.ok(html.includes('Rainy street'));
    assert.ok(html.includes('Deferred job'));

    const host = makeNode('div');
    INBOX.renderOverviewTab(host, api, {});
    await host.querySelector('[data-ix="cast-all"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['acceptCast', ['newbie', 'newbie2']]);
    await host.querySelector('[data-ix="w-ok"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['watcher', 'accept', 'wp1']);
    await host.querySelector('[data-ix="lore-drop"]').dispatch('click');
    assert.equal(m.loreInbox.length, 0);
    await host.querySelector('[data-ix="mem-drop"]').dispatch('click');
    assert.equal(m.memoryInbox.length, 0);
    await host.querySelector('[data-ix="arc-ok"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['arc', 'q2', 'approve', undefined]);

    // arc-unlock requires confirmation
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-ix="arc-unlock"]').dispatch('click');
    assert.ok(m.quests[0].pendingAdvance, 'denied confirm must not unlock');
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-ix="arc-unlock"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['arc', 'q1', 'approve', { unlock: true }]);

    await host.querySelector('[data-ix="sug-drop"]').dispatch('click');
    assert.equal(m.suggestions.length, 0);
    await host.querySelector('[data-ix="img-drop"]').dispatch('click');
    assert.equal(m.imageSlots.length, 0);

    // Story Setup fallback and hook
    await host.querySelector('[data-ix="setup"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['askStoryStart', { force: true }]);
    api.openStorySetup = async () => { calls.push(['openStorySetup']); };
    await host.querySelector('[data-ix="setup"]').dispatch('click');
    assert.deepEqual(calls.at(-1), ['openStorySetup']);
});

test('Studio Quick Search matches items, expands collapsed details, and never leaks spoilers', () => {
    resetSt();
    const m = makeChat();
    m.cast.bob.outreach = { enabled: false, channels: ['dm'] };
    m.quests = [{
        id: 'arc_fog', name: 'Fog Over Pier', status: 'active',
        premise: 'secret_premise_cobalt_99', revealBrief: 'secret_reveal_brief_77',
        stages: [{ name: 'Lantern Signal', notes: 'secret_stage_note_55' }],
    }];
    m.events = [{ id: 'ev_gala', name: 'Midnight Gala', enabled: true, type: 'social', prompt: 'hidden_event_prompt_42' }];
    m.rules = [{ id: 'r_ping', name: 'Rainy Ping', enabled: true, then: { action: 'flag' } }];
    m.appCadence = [{ id: 'cd1', space: 'forum', who: 'ai', enabled: true, every: 4 }];
    IDX.state.media.items = [
        { key: 'p1', id: 'sunset_pier', desc: 'Golden sunset pier', kind: 'photo', owner: 'alice', file: 'alice__sunset.png' },
        { key: 'p2', id: 'ghost_pic', desc: 'Masked selfie', kind: 'photo', owner: 'ghost', file: 'ghost__mask.png' },
        { key: 'p3', id: 'leak_pic', desc: 'Aurelia Vance passport', kind: 'photo', owner: 'alice', file: 'alice__id.png' },
    ];

    assert.ok(STUDIO.searchStudio('ai.pauseBackground', IDX.api).some(h => h.path === 'ai.pauseBackground'));
    assert.ok(STUDIO.searchStudio('0 background tokens', IDX.api).some(h => h.path === 'ai.pauseBackground'), 'matches tooltip text');
    assert.ok(STUDIO.searchStudio('detective', IDX.api).some(h => h.kind === 'character' && h.charId === 'alice'));
    assert.ok(STUDIO.searchStudio('Lantern Signal', IDX.api).some(h => h.kind === 'arc' && h.questId === 'arc_fog'));
    assert.ok(STUDIO.searchStudio('Midnight Gala', IDX.api).some(h => h.kind === 'automation' && h.event === 'ev_gala'));
    assert.ok(STUDIO.searchStudio('Rainy Ping', IDX.api).some(h => h.event === 'rule:r_ping'));
    assert.ok(STUDIO.searchStudio('forum cadence', IDX.api).some(h => h.event === '__cadence'));
    assert.ok(STUDIO.searchStudio('Bob outreach', IDX.api).some(h => h.event === 'outreach:bob'));
    assert.ok(STUDIO.searchStudio('Home screen', IDX.api).some(h => h.kind === 'app' && h.app === '__home'));
    assert.ok(STUDIO.searchStudio('Golden sunset', IDX.api).some(h => h.kind === 'photo' && h.photo === 'p1'));

    // Searching "bob" must NEVER surface the hidden mystery linkedTo bob
    const bobHits = STUDIO.searchStudio('bob', IDX.api);
    assert.ok(bobHits.some(h => h.charId === 'bob'));
    assert.ok(!bobHits.some(h => h.charId === 'ghost' || /nightcaller/i.test(h.label)));

    for (const forbidden of [
        'obsidian_harbor_syndicate_boss', 'revenge_for_sunken_ferry', 'burn_the_clocktower_archive',
        'Aurelia', 'Vance', 'stole_the_emerald_ledger', 'private_bio_token_xyz',
        'secret_premise_cobalt_99', 'secret_reveal_brief_77', 'secret_stage_note_55',
        'hidden_event_prompt_42', 'Masked selfie', 'passport',
    ]) {
        assert.deepEqual(STUDIO.searchStudio(forbidden, IDX.api), [], `search leaked "${forbidden}"`);
    }

    // No-chat search omits chat-only items
    assert.equal(STUDIO.searchStudio('Midnight Gala', IDX.api, { hasChat: false }).length, 0);
    assert.ok(STUDIO.searchStudio('ai.appTokens', IDX.api, { hasChat: false }).some(h => h.hub === 'settings' && h.sub === 'api'));

    // revealSearchTarget opens collapsed ancestors, updates openMap, highlights & focuses
    const root = makeNode('div');
    root.innerHTML = `<details data-dkey="outer"><summary>O</summary><details data-dkey="inner"><summary>I</summary><label>T <input data-s="ai.temperature" value="0.7"></label></details></details>`;
    const openMap = new Map();
    const el = STUDIO.revealSearchTarget(root, { path: 'ai.temperature' }, openMap);
    assert.ok(el);
    assert.equal(root.querySelector('[data-dkey="outer"]').open, true);
    assert.equal(root.querySelector('[data-dkey="inner"]').open, true);
    assert.equal(openMap.get('outer'), true);
    assert.equal(openMap.get('inner'), true);
    assert.equal(el.closest('label').classList.contains('phx-hl-flash'), true);
    assert.equal(el.focused, true);
});

test('Automations hub: switches, feeds, off-screen life, disabled outreach, photo undo, and zero-cost Why', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.bob.outreach = { enabled: false, schedule: 'every', every: 3, channels: ['dm'], target: 'pov', state: { runs: 1 } };
    m.events = [{ id: 'ev1', name: 'Storm Alert', enabled: false, prompt: 'rain', tokens: 600, state: {} }];
    m.rules = [{ id: 'r1', name: 'Set Flag', enabled: true, when: {}, often: { mode: 'once', n: 1 }, then: { action: 'flag', flag: 'x' }, state: {} }];
    m.appCadence = [{ id: 'cd1', space: 'news', who: 'ai', enabled: true, every: 5, last: 8, tokens: 500 }];
    m.activityLog = [
        { id: 'ac1', text: 'Alice shared sunset.png with Bob', turn: 9, at: 1000 },
        { id: 'ac2', holder: 'ghost', text: 'obsidian_harbor_syndicate_boss', turn: 9, at: 1001 },
    ];

    const rows = IDX.api.automationRows();
    const bobRow = rows.find(r => r.kind === 'outreach' && r.id === 'bob');
    assert.ok(bobRow, 'disabled outreach row must stay visible');
    assert.equal(bobRow.on, false);

    const ah = SETUI.automationsSettingsHtml(s, IDX.api, { simple: false, openMap: new Map() });
    for (const must of [
        'data-s="events.enabled"', 'data-s="rules.enabled"', 'data-s="outreach.enabled"',
        'data-s="automations.combine"', 'data-feedrun=', 'data-ui="offrun"', 'data-ui="offdayrun"',
        'data-auton="outreach|bob"', 'data-autowhy="outreach|bob"',
    ]) {
        assert.ok(ah.includes(must), `automationsSettingsHtml missing ${must}`);
    }

    // offdayrun _status & chatEpoch handling
    let offMode = 'ok';
    const wrap = makeNode('div');
    wrap.innerHTML = ah;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        offscreenDay: async (_day, opts) => {
            if (offMode === 'busy') { opts._status.busy = true; return 0; }
            if (offMode === 'budget') { opts._status.budget = true; return 0; }
            if (offMode === 'err') { opts._status.error = 'boom'; return 0; }
            if (offMode === 'stale') { IDX.state.chatEpoch++; return 2; }
            return 2;
        },
    });
    SETUI.bindSettingsEvents(wrap, api);
    const btn = wrap.querySelector('[data-ui="offdayrun"]');
    const statusEl = wrap.querySelector('[data-offdaywho]');
    m.clock.day = 1;
    await btn.dispatch('click');
    assert.match(statusEl.textContent, /Day 2/);
    m.clock.day = 3;
    await btn.dispatch('click');
    assert.match(statusEl.textContent, /Summarized Day 2 for 2/);
    offMode = 'busy'; await btn.dispatch('click'); assert.match(statusEl.textContent, /already running/);
    offMode = 'budget'; await btn.dispatch('click'); assert.match(statusEl.textContent, /token budget/);
    offMode = 'err'; await btn.dispatch('click'); assert.match(statusEl.textContent, /Failed: boom/);
    offMode = 'stale'; await btn.dispatch('click'); assert.equal(statusEl.textContent, 'Running…');

    // renderEventsTab: Suggest rules, Recent photo shares + Undo, disabled outreach toggle
    const undone = [];
    const plotApi = Object.assign(Object.create(IDX.api), IDX.api, {
        undoActivity: async id => { undone.push(id); m.activityLog = m.activityLog.filter(x => x.id !== id); },
    });
    const host = makeNode('div');
    UIPLOT.renderEventsTab(host, plotApi, { focusEvent: 'outreach:bob', hideCombineBox: true });
    assert.ok(host.innerHTML.includes('data-ev="suggestrules"'));
    assert.ok(host.innerHTML.includes('Recent photo shares'));
    assert.ok(!host.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    const outChk = host.querySelector('[data-outon="bob"]');
    assert.ok(outChk && outChk.checked === false);
    outChk.checked = true;
    await outChk.dispatch('change');
    assert.equal(m.cast.bob.outreach.enabled, true);
    const undoBtn = host.querySelector('[data-ra="undoac"][data-ac="ac1"]');
    assert.ok(undoBtn);
    await undoBtn.dispatch('click');
    assert.deepEqual(undone, ['ac1']);

    // Zero-cost explainAutomation across all 6 kinds
    let aiCalls = 0;
    stCtx.generateRaw = async () => { aiCalls++; return '{}'; };
    for (const [k, id] of [['event', 'ev1'], ['rule', 'r1'], ['cadence', 'cd1'], ['outreach', 'bob'], ['offlife', 'all'], ['offday', 'all']]) {
        const info = STUDIO.explainAutomation(IDX.api, k, id);
        assert.equal(typeof info.ok, 'boolean');
        assert.ok(info.reasons.length >= 2, `${k} has reasons`);
        const h = STUDIO.explainAutomationHtml(info);
        assert.ok(h.includes('0 tokens'));
        assertNoInlineHandlers(h, `explainAutomationHtml(${k})`);
    }
    assert.equal(aiCalls, 0, 'explainAutomation must make zero AI calls');
});

test('Character editor 5 sub-tabs, hasPhone:false memories, entity/BunnyMo hiding, lore tri-state, people __new & mystery', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.nophone = { id: 'nophone', name: 'Nora', handle: 'nora', hasPhone: false, kind: 'character', memories: { on: true, tokens: 300 } };
    m.cast.corp = { id: 'corp', name: 'Metro Transit', handle: 'metro', hasPhone: false, kind: 'entity' };
    IDX.rebuildEngine();

    assert.equal(UI.CHAR_TABS.length, 5);
    s.integrations.bunnymo.enabled = false;
    const idHtmlOff = UI.characterEditorHtml('alice', IDX.api, 'identity');
    for (const [k] of UI.CHAR_TABS) assert.ok(idHtmlOff.includes(`data-ctab="${k}"`));
    assert.ok(!idHtmlOff.includes('data-f="tags"'), 'BunnyMo tags hidden when disabled');
    assert.ok(!idHtmlOff.includes('names.tellReal'), 'tellReal moved out of secretSection');
    assert.ok(idHtmlOff.includes('data-jump="continuity:names"'));
    const nsHtml = SETUI.namesSecretsHtml(s);
    assert.ok(nsHtml.includes('data-s="names.tellReal"'));
    assert.ok(nsHtml.includes('data-s="web.rawSecrets"'));
    assert.ok(nsHtml.includes('data-s="names.leakToast"'));
    s.integrations.bunnymo.enabled = true;
    assert.ok(UI.characterEditorHtml('alice', IDX.api, 'identity').includes('data-f="tags"'));

    // hasPhone: false hides phone-only fields while keeping Character Memories visible
    const npPhone = UI.characterEditorHtml('nophone', IDX.api, 'phone');
    assert.ok(!npPhone.includes('data-f="bgDay"'));
    assert.ok(!npPhone.includes('data-col="l"'));
    assert.ok(!npPhone.includes('data-act="buildapp"'));
    const npData = UI.characterEditorHtml('nophone', IDX.api, 'data');
    assert.ok(!npData.includes('data-reset="history"'));
    assert.ok(npData.includes('data-act="delete"'));
    const npAuto = UI.characterEditorHtml('nophone', IDX.api, 'autonomy');
    assert.ok(npAuto.includes('data-mem="on"'), 'Character Memories visible when hasPhone is false');

    // entity hides irrelevant fields
    const entId = UI.characterEditorHtml('corp', IDX.api, 'identity');
    assert.ok(!entId.includes('data-f="hasPhone"'));
    assert.ok(!entId.includes('data-f="places"'));
    assert.ok(!entId.includes('data-f="look"'));
    assert.ok(!entId.includes('data-sec="names"'));
    assert.ok(!entId.includes('data-f="tags"'));
    assert.ok(!UI.characterEditorHtml('corp', IDX.api, 'people').includes('data-people'));
    assert.ok(!UI.characterEditorHtml('corp', IDX.api, 'autonomy').includes('data-mem="on"'));

    // runMemories includes hasPhone: false AND honors memories.timeFormat === '12'
    s.memories.approve = true;
    s.memories.timeFormat = '12';
    stCtx.chat = [{ name: 'Story', mes: 'Nora walked into the quiet harbor café and ordered tea.', is_user: false }];
    let seenPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => {
        seenPrompt = prompt;
        return JSON.stringify({ memories: [{ who: 'nophone', title: 'Harbor tea', content: 'Ordered tea at the café.', about: [], topics: ['tea'] }] });
    };
    const wrote = await IDX.runMemories({ force: true, manual: true });
    assert.equal(wrote, 1);
    assert.match(seenPrompt, /9:30 PM/);
    assert.equal(m.memoryInbox[0].who, 'nophone');

    // ui-lore.js tri-state inherit / yes / no + effectiveDefaults + draftLore
    s.lore.sources.characters.on = true;
    s.lore.sources.characters.autoApprove = false;
    const loreHost = makeNode('div');
    UILORE.renderLoreTab(loreHost, IDX.api, { loreSrc: 'char:alice' });
    const onSel = loreHost.querySelector('select[data-lc="on"]');
    const aaSel = loreHost.querySelector('select[data-lc="autoApprove"]');
    assert.ok(onSel && aaSel, 'per-char on and autoApprove must be <select>');
    assert.equal(onSel.value, 'inherit');
    onSel.value = 'no'; await onSel.dispatch('change');
    assert.equal(m.cast.alice.lore.on, false);
    onSel.value = 'yes'; await onSel.dispatch('change');
    assert.equal(m.cast.alice.lore.on, true);
    onSel.value = 'inherit'; await onSel.dispatch('change');
    assert.equal(Object.prototype.hasOwnProperty.call(m.cast.alice.lore, 'on'), false);
    assert.equal(LORE.effectiveDefaults({ on: false }, { on: 'inherit' }).on, false);
    assert.equal(LORE.effectiveDefaults({ on: false }, { on: 'yes' }).on, true);
    assert.equal(LORE.effectiveDefaults({ on: true }, { on: 'no' }).on, false);

    // draftLore respects 'inherit' string (not truthy!) and false override
    s.ai.pauseBackground = false;
    s.lore.sources.characters.on = false;
    m.cast.alice.lore = { on: 'inherit' };
    let loreAi = 0;
    stCtx.generateRaw = async () => { loreAi++; return JSON.stringify({ entries: [{ title: 'T', content: 'C', keys: ['alice'] }] }); };
    assert.deepEqual(await IDX.draftLore('characters', 'Alice likes tea', { charId: 'alice' }), []);
    assert.equal(loreAi, 0);
    s.lore.sources.characters.on = true;
    m.cast.alice.lore = { on: false };
    assert.deepEqual(await IDX.draftLore('characters', 'Alice likes tea', { charId: 'alice' }), []);
    assert.equal(loreAi, 0);
    m.cast.alice.lore = {};
    const drafted = await IDX.draftLore('characters', 'Alice likes tea', { charId: 'alice' });
    assert.equal(drafted.length, 1);
    assert.equal(loreAi, 1);

    // setPeopleRows & ui-people.js __new guard + mystery-link preservation + 7-col .phx-prow.is-net
    PROF.setPeopleRows(m.cast.alice, [
        { id: '__new', type: 'friend', number: true },
        { id: 'grp:Roomies', type: 'friend', number: true },
        { id: '__proto__', type: 'friend', number: true },
        { id: 'ghost', type: 'rival', number: false, savedAs: 'Unknown' },
        { id: 'bob', type: 'friend', number: true, savedAs: 'Bobby' },
    ]);
    assert.deepEqual(Object.keys(m.cast.alice.rel).sort(), ['bob', 'ghost']);
    assert.ok(!Object.prototype.hasOwnProperty.call(m.cast.alice.rel, '__new'));

    m.networks = [{ id: 'crew', name: 'Crew' }];
    m.groups = [{ name: 'Roomies', members: ['alice', 'bob'] }];
    m.cast.alice.netRel = { crew: { type: 'coworker', number: true } };
    const pWrap = makeNode('div');
    pWrap.innerHTML = UIPEOPLE.peopleSection(m.cast.alice, m, IDX.api);
    const netRow = pWrap.querySelector('.phx-prow.is-net');
    const netCells = netRow ? netRow.children.filter(ch => !ch.classList.contains('phx-pnetwho')) : [];
    assert.equal(netCells.length, 7, `expected 7 main-row cells in .phx-prow.is-net, got ${netCells.length}`);
    // Editing Bob's savedAs preserves mystery link to ghost
    const bobRow = pWrap.querySelectorAll('[data-prow]').find(r => r.querySelector('[data-pp="id"]').value === 'bob');
    const savedInp = bobRow.querySelector('[data-pp="savedAs"]');
    savedInp.value = 'Bob B';
    await UIPEOPLE.peopleChange(savedInp, m.cast.alice, IDX.state.memory, IDX.api);
    assert.equal(m.cast.alice.rel.ghost, 'rival');
    assert.equal(m.cast.alice.nick.bob, 'Bob B');
    // Selecting __new and cancelling restores the previous ID from data-prev and keeps the relationship
    stCtx.callGenericPopup = async () => '';
    const bobSel = bobRow.querySelector('[data-pp="id"]');
    const prevBobRel = m.cast.alice.rel.bob;
    bobSel.value = '__new';
    const res = await UIPEOPLE.peopleChange(bobSel, m.cast.alice, IDX.state.memory, IDX.api);
    assert.equal(res, false);
    assert.equal(bobSel.value, 'bob');
    assert.ok(!Object.prototype.hasOwnProperty.call(m.cast.alice.rel, '__new'));
    savedInp.value = 'Bob Baker';
    await UIPEOPLE.peopleChange(savedInp, m.cast.alice, IDX.state.memory, IDX.api);
    assert.equal(m.cast.alice.rel.bob, prevBobRel);
    assert.equal(m.cast.alice.nick.bob, 'Bob Baker');
    // Switching a pending group row to __new and cancelling never saves literal '__new'
    bobSel.value = 'grp:Roomies';
    await UIPEOPLE.peopleChange(bobSel, m.cast.alice, IDX.state.memory, IDX.api);
    pWrap.innerHTML = UIPEOPLE.peopleSection(m.cast.alice, m, IDX.api);
    const grpRow = pWrap.querySelector('[data-grp]');
    const grpCells = grpRow ? grpRow.children.filter(ch => !ch.classList.contains('phx-pnetwho')) : [];
    assert.equal(grpCells.length, 7, 'pending group row must also have 7 main-row cells');
    const grpSel = grpRow.querySelector('[data-pp="id"]');
    grpSel.value = '__new';
    await UIPEOPLE.peopleChange(grpSel, m.cast.alice, IDX.state.memory, IDX.api);
    assert.ok(!Object.prototype.hasOwnProperty.call(m.cast.alice.rel, '__new'));
});

test('State Inspector, Ledger, Memories body, Names overview, and Wipe', async () => {
    resetSt();
    const m = makeChat();
    const xss = '<script>alert(1)</script>';
    m.world = { networkName: 'HarborTel' };
    m.notes = ['Public note', 'Secret: obsidian_harbor_syndicate_boss'];
    m.flags = [`met_${xss}`];
    m.blocked = ['old_npc'];
    m.inventory = {
        alice: [{ name: 'Brass key', n: 1, emoji: '🔑' }, { name: 'obsidian_harbor_syndicate_boss', n: 1, emoji: '🗝' }],
        ghost: [{ name: 'Bob_badge', n: 1, emoji: '🪪' }],
    };
    m.minds = {
        alice: { facts: [{ text: 'Saw a boat', from: 'chat' }, { text: 'revenge_for_sunken_ferry', from: 'chat' }] },
        ghost: { facts: [{ text: 'I am Bob', from: 'chat' }] },
    };
    m.narratorNotes = [{ mesId: 2, text: 'burn_the_clocktower_archive' }];
    m.ruleLog = [{ turn: 1, at: 1000, name: 'R1', summary: 'vault_code_9941' }];
    m.outreachLog = [{ turn: 2, at: 1000, from: 'ghost', to: ['alice'], channels: ['dm'], summary: 'Bob signed it' }];
    m.activityLog = [{ id: 'a1', turn: 3, at: 1000, text: 'Shared pic' }];
    m.deferred = [{ id: 'd1', kind: 'events', label: 'Wait job', est: 100 }];

    const ops = [];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        deferredQueue: () => m.deferred,
        runDeferredNow: async id => { ops.push(['run', id]); },
        dropDeferred: id => { ops.push(['drop', id]); m.deferred = m.deferred.filter(x => x.id !== id); },
        clearDeferred: () => { ops.push(['clear']); m.deferred = []; },
        undoActivity: async id => { ops.push(['undo', id]); },
        knowledgeLedger: () => ({
            byChar: { alice: [], ghost: [] },
            entries: [
                { holder: 'ghost', source: 'mind', text: 'I am Bob' },
                { holder: 'alice', source: 'mind', about: 'ghost', text: 'Maybe Bob' },
                { holder: 'alice', source: 'mind', text: 'Saw a boat' },
            ],
        }),
        memoryAction: async (id, act, val) => { ops.push(['mem', id, act, val]); },
    });

    const host = makeNode('div');
    STATEUI.renderStateTab(host, api, {});
    const sh = host.innerHTML;
    assertNoInlineHandlers(sh, 'stateInspectorHtml');
    assert.ok(!sh.includes('<script>alert(1)</script>'));
    for (const bad of ['obsidian_harbor_syndicate_boss', 'revenge_for_sunken_ferry', 'burn_the_clocktower_archive', 'vault_code_9941', 'Bob_badge', 'I am Bob', 'Bob signed it']) {
        assert.ok(!sh.includes(bad), `stateInspectorHtml leaked ${bad}`);
    }

    // Edit world, notes (insert above redacted line), flags, blocked, inventory, minds, narratorNotes, logs, deferred
    const wInp = host.querySelector('[data-stw="chatAppName"]');
    wInp.value = 'Chirp'; await wInp.dispatch('change');
    assert.equal(m.world.chatAppName, 'Chirp');

    const notesTa = host.querySelector('[data-st-notes]');
    assert.equal(notesTa.value, 'Public note');
    assert.equal(host.querySelectorAll('[data-st-hnote]').length, 1);
    notesTa.value = 'Inserted top\nPublic note';
    await notesTa.dispatch('change');
    assert.deepEqual(m.notes, ['Inserted top', 'Public note', 'Secret: obsidian_harbor_syndicate_boss']);

    host.querySelector('[data-st-flagnew]').value = 'door_open';
    await host.querySelector('[data-sta="flag-add"]').dispatch('click');
    assert.ok(m.flags.includes('door_open'));
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-sta="flag-del"][data-i="1"]').dispatch('click');
    assert.ok(m.flags.includes('door_open'));
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-sta="flag-del"][data-i="1"]').dispatch('click');
    assert.ok(!m.flags.includes('door_open'));

    await host.querySelector('[data-sta="unblock"]').dispatch('click');
    assert.deepEqual(m.blocked, []);

    const invN = host.querySelector('[data-inv-row="alice"][data-i="0"] [data-invf="n"]');
    invN.value = ''; await invN.dispatch('change');
    assert.equal(m.inventory.alice[0].n, 1);
    invN.value = '3'; await invN.dispatch('change');
    assert.equal(m.inventory.alice[0].n, 3);
    await host.querySelector('[data-sta="inv-del"][data-cid="alice"][data-i="0"]').dispatch('click');
    assert.equal(m.inventory.alice.length, 1);

    host.querySelector('[data-st-mindwho]').value = 'alice';
    host.querySelector('[data-st-mindtext]').value = 'New clue';
    await host.querySelector('[data-sta="mind-add"]').dispatch('click');
    assert.equal(m.minds.alice.facts.at(-1).text, 'New clue');
    await host.querySelector('[data-sta="mind-del"][data-cid="alice"][data-i="0"]').dispatch('click');
    assert.equal(m.minds.alice.facts.length, 2);

    await host.querySelector('[data-sta="nn-del"][data-i="0"]').dispatch('click');
    assert.equal(m.narratorNotes.length, 0);
    await host.querySelector('[data-sta="act-undo"]').dispatch('click');
    await host.querySelector('[data-sta="def-run"]').dispatch('click');
    await host.querySelector('[data-sta="def-clear"]').dispatch('click');
    assert.equal(m.deferred.length, 0);
    await host.querySelector('[data-sta="rlog-clear"]').dispatch('click');
    await host.querySelector('[data-sta="olog-clear"]').dispatch('click');
    assert.equal(m.ruleLog.length, 0);
    assert.equal(m.outreachLog.length, 0);
    assert.deepEqual(ops, [['undo', 'a1'], ['run', 'd1'], ['clear']]);

    // Ledger & Names overview & Memories body spoiler guards
    const lgHost = makeNode('div');
    STATEUI.renderLedgerTab(lgHost, api, {});
    assert.ok(lgHost.innerHTML.includes('Saw a boat'));
    assert.ok(!lgHost.innerHTML.includes('I am Bob'));
    assert.ok(!lgHost.innerHTML.includes('Maybe Bob'));

    const noHtml = STATEUI.namesOverviewHtml(m, api);
    assert.ok(!noHtml.includes('Aurelia'));
    assert.ok(noHtml.includes('hidden (spoiler-safe)'));

    m.memoryInbox = [{ id: 'ms1', who: 'alice', entry: { comment: 'Clue', content: 'obsidian_harbor_syndicate_boss', key: ['obsidian_harbor_syndicate_boss'], keysecondary: [] } }];
    const mmHost = makeNode('div');
    STATEUI.renderMemoriesBody(mmHost, api, {});
    assert.ok(!mmHost.innerHTML.includes('obsidian_harbor_syndicate_boss'));
    assert.equal(mmHost.querySelector('[data-memtext]'), null, 'spoiler memory omits editable textarea');
    await mmHost.querySelector('[data-memact="ok"]').dispatch('click');
    assert.deepEqual(ops.at(-1), ['mem', 'ms1', 'ok', undefined], 'approving redacted memory does not overwrite content');

    // wipeChatMemory resets via emptyMemory, preserves chatId, clears popScreens, calls updateInjection + updateBadge
    let inj = 0, badge = 0;
    IDX.state.popScreens.alice = { screen: 'home' };
    IDX.state.undo = [{ chatId: 'chat-p4a2', label: 'x' }, { chatId: 'other', label: 'y' }];
    m.customJunk = 123;
    const wipeApi = Object.assign(Object.create(IDX.api), IDX.api, {
        updateInjection: () => { inj++; },
        updateBadge: () => { badge++; },
    });
    assert.equal(UI.wipeChatMemory(wipeApi), true);
    assert.equal(IDX.state.memory.mem.chatId, 'chat-p4a2');
    assert.deepEqual(IDX.state.memory.mem.cast, {});
    assert.equal(IDX.state.memory.mem.customJunk, undefined);
    assert.equal(Object.getPrototypeOf(IDX.state.popScreens), null);
    assert.deepEqual(Object.keys(IDX.state.popScreens), []);
    assert.deepEqual(IDX.state.undo.map(x => x.chatId), ['other']);
    assert.equal(inj, 1);
    assert.equal(badge, 1);
});

test('appProfiles / saveAppProfile / resetAppSkins unification preserves installedOn and x-* skins', () => {
    resetSt();
    const m = makeChat();
    const firstLib = IDX.appProfiles().find(a => a.source === 'library');
    assert.ok(firstLib);
    m.appProfiles[firstLib.id] = { installedOn: ['alice'] };
    m.appSkins = {
        [firstLib.id]: { label: 'Custom Feed', icon: '🌟' },
        'x-tracker': { label: 'My Tracker', icon: '🛰', color: '#123456' },
    };
    const merged = IDX.appProfiles().find(a => a.id === firstLib.id);
    assert.equal(merged.label, 'Custom Feed');
    assert.equal(merged.icon, '🌟');

    IDX.saveAppProfile(firstLib.id, { label: 'Renamed Feed', about: 'hi' });
    assert.deepEqual(m.appProfiles[firstLib.id].installedOn, ['alice'], 'library installedOn preserved');
    assert.equal(m.appSkins[firstLib.id].label, 'Renamed Feed');
    assert.equal(IDX.saveAppProfile('__proto__', { label: 'bad' }), null);

    IDX.resetAppSkins();
    assert.equal(m.appSkins[firstLib.id], undefined);
    assert.equal(m.appProfiles[firstLib.id].label, undefined);
    assert.deepEqual(m.appSkins['x-tracker'], { label: 'My Tracker', icon: '🛰', color: '#123456' });
});

test('CONTEXT_PRESETS/TIER_SET single source, contrastInk bubbles, settings bindings, openManager guards, ui-images, askStoryStart, and style.css', async () => {
    const s = resetSt();
    const m = makeChat();

    // CONTEXT_PRESETS & TIER_SET single source of truth
    assert.equal(IDX.api.TIER_SET, STYLE.TIER_SET);
    assert.equal(IDX.CONTEXT_PRESETS, STYLE.CONTEXT_PRESETS);
    assert.deepEqual(STYLE.CONTEXT_PRESETS.balanced.set, STYLE.TIER_SET.balanced);
    assert.deepEqual(STYLE.CONTEXT_PRESETS.rich.set, STYLE.TIER_SET.max);
    for (const [k, v] of Object.entries(STYLE.TIER_SET.light)) assert.equal(STYLE.CONTEXT_PRESETS.light.set[k], v);
    IDX.applyContextPreset('max');
    assert.equal(s.ai.maxTokens, STYLE.TIER_SET.max['ai.maxTokens']);
    assert.equal(s.ai.contextMessages, STYLE.TIER_SET.max['ai.contextMessages']);
    const rec = STYLE.styleRecommended({ perspective: 'deep3rd', plot: 'epic', narrator: 'unreliable', world: 'immersive' });
    assert.equal(rec['ai.maxTokens'], STYLE.TIER_SET.max['ai.maxTokens']);

    // contrastInk in paletteFrom and engine.js
    const pal = PROF.paletteFrom('#f8fafc', '#0f172a');
    assert.equal(pal.leftText, '#111827');
    assert.equal(pal.rightText, '#fff8fd');
    const eng = ENG.createEngine({
        characters: [
            { id: 'sun', name: 'Sun', colors: { leftBg: 'rgba(250,250,250,0.95)', leftBorder: '#fafafa', leftText: '#fafdff', rightBg: 'rgba(15,23,42,0.9)', rightBorder: '#0f172a', rightText: '#fff8fd' } },
        ],
    });
    assert.equal(eng.charById('sun').palette.leftText, '#111827', 'legacy bright bubble upgraded to dark ink');
    assert.equal(eng.charById('sun').palette.rightText, '#fff8fd');
    const th = eng.parseThread('[[PHONE:SUN]]\n[bob] 10:00** hi', '', { allowEmpty: true });
    const doc = eng.renderPhone(th);
    assert.ok(doc.includes('--bubble-left-frost:rgba(244,246,252'), 'light frost for dark-ink bubble');
    assert.ok(doc.includes('--bubble-right-frost:rgba(14,16,28'), 'dark frost for light-ink bubble');

    // bindSettingsEvents: no double-fire, cleared number safety, notifications/showLauncher side effects, data-sreset, sync
    let saves = 0, rebuilds = 0, refreshes = 0, badges = 0;
    const bApi = Object.assign(Object.create(IDX.api), IDX.api, {
        saveSettings: () => { saves++; },
        rebuildEngine: () => { rebuilds++; },
        refreshPopout: () => { refreshes++; },
        updateBadge: () => { badges++; },
    });
    const wrap = makeNode('div');
    wrap.innerHTML = `
      <label><input type="checkbox" data-s="showLauncher" checked></label>
      <label><input type="checkbox" data-s="notifications.sharedRead" checked></label>
      <label><select data-s="ai.source"><option value="main">M</option><option value="custom">C</option></select></label>
      <div class="phx-src phx-src-custom"></div>
      <div class="phx-src phx-src-profile"><select id="phx_profile" data-profile-sel="ai"></select></div>
      <select id="phx_vprofile" data-profile-sel="vision"></select>
      <label><input type="number" data-s="ai.contextMessages" value="${s.ai.contextMessages}"></label>
      <input data-path="avatar" value="">
      <textarea data-ui="actions"></textarea>
      <span data-inbox-badge></span>
      <button type="button" data-sreset="ai.contextMessages">↺</button>
    `;
    SETUI.bindSettingsEvents(wrap, bApi, { onSync: () => SETUI.syncSettingsContainer(wrap, bApi) });

    const chk = wrap.querySelector('[data-s="showLauncher"]');
    chk.checked = false;
    await chk.dispatch('input');
    assert.equal(saves, 0, 'checkbox must not commit on input');
    await chk.dispatch('change');
    assert.equal(saves, 1);
    assert.equal(rebuilds, 1); assert.equal(refreshes, 1); assert.equal(badges, 1);

    const nChk = wrap.querySelector('[data-s="notifications.sharedRead"]');
    nChk.checked = false;
    await nChk.dispatch('change');
    assert.equal(badges, 2);

    const sel = wrap.querySelector('[data-s="ai.source"]');
    sel.value = 'custom';
    await sel.dispatch('input');
    assert.equal(saves, 2, 'select must not commit on input');
    await sel.dispatch('change');
    assert.equal(saves, 3);
    assert.equal(wrap.querySelector('.phx-src-custom').style.display, '');
    assert.equal(wrap.querySelector('.phx-src-profile').style.display, 'none');

    const num = wrap.querySelector('[data-s="ai.contextMessages"]');
    const beforeNum = s.ai.contextMessages;
    num.value = '';
    await num.dispatch('input');
    assert.equal(s.ai.contextMessages, beforeNum, 'cleared number must not coerce to 0');
    await num.dispatch('focusout');
    assert.equal(num.value, String(beforeNum));
    num.value = '';
    await num.dispatch('change');
    assert.equal(num.value, String(beforeNum));

    // data-sreset restores default
    await wrap.querySelector('[data-sreset="ai.contextMessages"]').dispatch('click');
    assert.equal(s.ai.contextMessages, IDX.api.DEFAULTS.ai.contextMessages);

    // syncSettingsContainer syncs path, actions, profile dropdowns, inbox badge
    s.ai.profileId = 'p-ai'; s.vision.profileId = 'p-vis';
    s.actions = [{ label: 'Ping', prompt: 'Say hi' }];
    m.loreInbox.push({ id: 'lx', book: 'b', entry: { content: 'c' } });
    SETUI.syncSettingsContainer(wrap, bApi);
    assert.equal(wrap.querySelector('[data-path="avatar"]').value, s.paths.avatar);
    assert.equal(wrap.querySelector('[data-ui="actions"]').value, 'Ping | Say hi');
    assert.equal(wrap.querySelector('#phx_profile').value, 'p-ai');
    assert.equal(wrap.querySelector('#phx_vprofile').value, 'p-vis');
    assert.equal(wrap.querySelector('[data-inbox-badge]').textContent, '1');

    // profileChange ignores blank number input
    m.cast.bob.outreach = { enabled: true, every: 4 };
    const blankO = makeNode('input', { type: 'number', 'data-o': 'every', value: '' });
    assert.equal(UIPROF.profileChange(blankO, m.cast.bob, IDX.state.memory, IDX.api), false);
    assert.equal(m.cast.bob.outreach.every, 4);

    // openManager: Review -> inbox, no fallthrough save, data-sreset != data-reset, Simple/Advanced, dirty warning, wipe confirm
    m.cast.pend = { id: 'pend', name: 'Pia', pending: true, kind: 'npc' };
    let memSaves = 0, resetCalls = 0;
    IDX.state.memory.save = () => { memSaves++; };
    const origResetChar = IDX.state.memory.resetChar;
    IDX.state.memory.resetChar = () => { resetCalls++; };
    docObj.createElement = tag => makeNode(tag);
    let confirmAns = false;
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return confirmAns;
        const root = arg;
        // Characters -> Review points to inbox, not images
        const rev = root.querySelector('.phx-cast-list [data-tab="inbox"]');
        assert.ok(rev, 'Review button must open inbox');
        // Unrelated change does not fall through to save()
        const before = memSaves;
        const stray = makeNode('input', { 'data-unrelated': '1', value: 'x' });
        root.appendChild(stray);
        await stray.dispatch('change');
        assert.equal(memSaves, before, 'unrelated change must not trigger save()');
        // data-sreset does not invoke M.resetChar
        s.autoAcceptCast = true;
        await root.querySelector('[data-sreset="autoAcceptCast"]').dispatch('click');
        assert.equal(s.autoAcceptCast, IDX.api.DEFAULTS.autoAcceptCast);
        assert.equal(resetCalls, 0);
        // Simple / Advanced toggle
        assert.equal(root.classList.contains('is-simple-mode'), true);
        await root.querySelector('[data-st-mode]').dispatch('click');
        assert.equal(root.classList.contains('is-simple-mode'), false);
        // Switch to 5-tab sub-tab and remember across redraw
        await root.querySelector('[data-ctab="autonomy"]').dispatch('click');
        assert.equal(root.querySelector('[data-ctab-pane]').dataset.ctabPane, 'autonomy');
        // Navigate to library, dirty-save warning blocks leaving when denied, wipe requires confirm
        await root.querySelector('[data-hub="settings"]').dispatch('click');
        await root.querySelector('[data-sub="library"]').dispatch('click');
        const ta = root.querySelector('[data-libjson]');
        ta.value = '{"characters":[]}';
        await ta.dispatch('input');
        confirmAns = false;
        await root.querySelector('[data-sub="api"]').dispatch('click');
        assert.equal(root.querySelector('[data-sub-pane]').dataset.subPane, 'library', 'dirty guard kept user on library');
        await root.querySelector('[data-act="wipe"]').dispatch('click');
        assert.ok(m.cast.alice, 'wipe denied keeps cast');
        confirmAns = true;
        await root.querySelector('[data-act="wipe"]').dispatch('click');
        assert.deepEqual(m.cast, {}, 'wipe confirmed resets cast');
        assert.equal(root.querySelector('[data-libjson]').value, '{"characters":[]}', 'wipe preserves unsaved global library JSON');
        assert.equal(root.querySelector('[data-lib-dirty]').hidden, false);
        return true;
    };
    try {
        await UI.openManager('alice', { tab: 'cast' });
    } finally {
        IDX.state.memory.resetChar = origResetChar;
    }

    // ui-images.js photorule & openev call ui.openTab('events', ...)
    const m2 = makeChat();
    m2.events = [{ id: 'ev_pic', name: 'Pic Event', enabled: true }];
    const item = { key: 'k1', id: 'pic1', owner: 'alice', kind: 'photo', role: 'event', eventId: 'ev_pic', desc: 'Gala shot', file: 'alice__gala.png', url: '/user/images/a.png', src: 'phonesim', named: true };
    IDX.state.media.items = [item];
    IDX.state.media.byKey = new Map([['k1', item]]);
    IDX.state.media.scannedAt = Date.now();
    const opened = [];
    const imgHost = makeNode('div');
    UIIMG.renderImagesTab(imgHost, IDX.api, { picView: 'events', openTab: (t, ex) => opened.push([t, ex]) });
    const prBtn = imgHost.querySelector('button[data-mi="photorule"]');
    assert.ok(prBtn);
    await prBtn.dispatch('click');
    assert.equal(opened[0][0], 'events');
    assert.match(opened[0][1], /^rule:/);
    const evBtn = imgHost.querySelector('button[data-mi="openev"]');
    assert.ok(evBtn);
    await evBtn.dispatch('click');
    assert.deepEqual(opened[1], ['events', 'ev_pic']);

    // askStoryStart({ force: false }) vs ({ force: true })
    let popups = 0, lastOpts = null;
    stCtx.callGenericPopup = async (_b, _t, _v, o) => { popups++; lastOpts = o; return false; };
    s.weather.askStart = false;
    await IDX.api.askStoryStart({ force: false });
    assert.equal(popups, 0);
    await IDX.api.askStoryStart({ force: true });
    assert.equal(popups, 1);
    assert.equal(lastOpts.allowVerticalScrolling, true);

    // style.css invariants
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    const dimRule = css.match(/\.phx-dim\s*\{[^}]*\}/);
    assert.ok(dimRule && !/break-all/.test(dimRule[0]), '.phx-dim must not use break-all');
    assert.match(css, /\.phx-break\s*\{[^}]*overflow-wrap:\s*anywhere/);
    const netRule = css.match(/\.phx-prow\.is-net\s*\{\s*grid-template-columns:\s*([^;]+);/);
    assert.ok(netRule);
    const cols = netRule[1].trim().match(/minmax\([^)]+\)|\S+/g);
    assert.equal(cols.length, 7, `.phx-prow.is-net should have 7 columns, got ${cols.join(' | ')}`);
    assert.ok(!/rgba\(\s*255\s*,\s*255\s*,\s*255/.test(css), 'style.css should have no hardcoded white-alpha rgba');
    assert.match(css, /\.phx-cast-edit\s*\{[^}]*overflow-y:\s*auto/);
    assert.match(css, /\.phx-bud-chart\s*\{[^}]*overflow-x:\s*auto/);
    const sheetZ = css.match(/#phx-popout\.is-sheet\s*\{[^}]*z-index:\s*(\d+)/);
    assert.ok(sheetZ && Number(sheetZ[1]) < 3000, 'mobile .is-sheet z-index must be below 3000');
});

test('H1 & M13: no buttons/tips/resets inside labels, unique label[for], no inline handlers, detached tooltips', async () => {
    const s = resetSt();
    const m = makeChat();
    m.cast.corp = { id: 'corp', name: 'Harbor Corp', kind: 'entity', hasPhone: false, entity: { type: 'org' } };
    const drawer = SETUI.drawerHtml(s, IDX.api);
    const checkPane = (name, html, forbiddenIds = null) => {
        assertNoInlineHandlers(html, name);
        const node = makeNode('div');
        node.innerHTML = html;
        assert.equal(node.querySelectorAll('label button').length, 0, `${name}: <button> inside <label>`);
        assert.equal(node.querySelectorAll('label [data-tip-wrap]').length, 0, `${name}: tip inside <label>`);
        assert.equal(node.querySelectorAll('label [data-sreset]').length, 0, `${name}: resetBtn inside <label>`);
        const ids = new Map();
        for (const el of node.querySelectorAll('[id]')) {
            if (!el.id) continue;
            ids.set(el.id, (ids.get(el.id) || 0) + 1);
            assert.equal(ids.get(el.id), 1, `${name}: duplicate id ${el.id}`);
            if (forbiddenIds) assert.ok(!forbiddenIds.has(el.id), `${name}: id ${el.id} collides with drawer`);
        }
        for (const lbl of node.querySelectorAll('label[for]')) {
            const targetId = lbl.getAttribute('for');
            assert.equal(ids.get(targetId), 1, `${name}: label[for="${targetId}"] missing unique target`);
        }
        return new Set(ids.keys());
    };
    const drawerIds = checkPane('drawer', drawer);
    for (const hasChat of [true, false]) {
        const opts = { simple: false, openMap: new Map(), hasChat };
        const panels = [
            ['api', SETUI.apiSettingsHtml(s, IDX.api, opts)],
            ['style', SETUI.styleNarratorHtml(s, IDX.api, opts)],
            ['weather', SETUI.weatherSettingsHtml(s, IDX.api, opts)],
            ['display', SETUI.displaySettingsHtml(s, IDX.api, opts)],
            ['integrations', SETUI.integrationsSettingsHtml(s, IDX.api, opts)],
            ['library', SETUI.libraryDataHtml(s, IDX.api, opts)],
            ['automations', SETUI.automationsSettingsHtml(s, IDX.api, opts)],
            ['memories', SETUI.memoriesSettingsHtml(s, IDX.api, opts)],
            ['names', SETUI.namesSecretsHtml(s)],
            ['npcs', SETUI.npcAdvHtml(s, IDX.api, opts)],
            ['apps', SETUI.appsSettingsHtml(s, IDX.api, opts)],
            ['pictures', SETUI.picturesSettingsHtml(s, IDX.api, opts)],
        ];
        for (const [name, html] of panels) checkPane(`${name}(hasChat=${hasChat})`, html, drawerIds);
    }
    for (const cid of ['alice', 'ghost', 'corp']) {
        for (const [tabId] of UI.CHAR_TABS) {
            const html = UI.characterEditorHtml(cid, IDX.api, tabId);
            checkPane(`char:${cid}:${tabId}`, html, drawerIds);
        }
    }

    // [data-tip-pop] click inside a <label> calls preventDefault; detached root survives opening click (M13)
    const docListeners = new Map();
    const fakeDoc = {
        activeElement: null,
        addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
        removeEventListener(t, fn) { docListeners.set(t, (docListeners.get(t) || []).filter(x => x !== fn)); },
    };
    const root = makeNode('div', {}, fakeDoc);
    root.isConnected = false;
    root.innerHTML = `<label class="checkbox_label"><input type="checkbox"> Opt ${UIH.tip('Helpful detail')}</label>`;
    const ctrl = UIH.bindTooltips(root);
    const fireDocClick = target => { for (const fn of [...(docListeners.get('click') || [])]) fn({ target }); };
    // Bubbling opening click while still detached must not destroy listeners
    fireDocClick(makeNode('button', {}, fakeDoc));
    assert.ok((docListeners.get('click') || []).length > 0, 'detached root keeps tooltip listener before first mount');
    // Mount and interact
    root.isConnected = true;
    const tipBtn = root.querySelector('[data-tip-btn]');
    const tipWrap = root.querySelector('[data-tip-wrap]');
    const tipPop = root.querySelector('[data-tip-pop]');
    await tipBtn.dispatch('click');
    assert.equal(tipWrap.classList.contains('is-pinned'), true);
    const popEv = await tipPop.dispatch('click');
    assert.equal(popEv.defaultPrevented, true, 'clicking inside [data-tip-pop] inside a <label> prevents label toggle');
    // Detach after having been connected: next doc click auto-destroys
    root.isConnected = false;
    fireDocClick(makeNode('button', {}, fakeDoc));
    assert.equal((docListeners.get('click') || []).length, 0, 'tooltip listener auto-destroys after unmount');
    ctrl.destroy();
});

test('H2: spoiler details never persist across mysteries; per-char dkeys scoped and cleared on chat change/wipe', async () => {
    resetSt();
    const m = makeChat();
    m.cast.ghost2 = {
        id: 'ghost2', name: 'Phantom', kind: 'mystery', hasPhone: false,
        mystery: { hideFromMe: true, revealed: false, truth: 'second_secret_truth' },
    };
    m.cast.alice.relHistory = { bob: [{ type: 'friend', day: 1 }] };
    m.cast.alice.outreach = { enabled: true, every: 3 };
    m.cast.alice.memories = { on: true, tokens: 400 };
    m.networks = [{ id: 'n1', name: 'Guild', members: [] }];
    m.groups = [{ name: 'Crew', members: ['alice', 'bob'] }];
    IDX.S().web.psychology = true;
    const aliceAll = UI.CHAR_TABS.map(([tabId]) => UI.characterEditorHtml('alice', IDX.api, tabId)).join('\n');
    for (const prefix of ['prof-secret', 'char-chats', 'char-danger', 'prof-mem', 'prof-outreach', 'prof-groups', 'prof-nets', 'prof-psych', 'rel-history', 'people-adv']) {
        assert.ok(aliceAll.includes(`data-dkey="${prefix}:alice"`), `missing scoped dkey ${prefix}:alice`);
        assert.ok(!aliceAll.includes(`data-dkey="${prefix}"`), `unscoped dkey ${prefix} leaked`);
    }
    const ghostHtml = UI.characterEditorHtml('ghost', IDX.api, 'identity');
    assert.ok(ghostHtml.includes('data-dkey="prof-mystery:ghost"'));
    const gNode = makeNode('div'); gNode.innerHTML = ghostHtml;
    const sp = gNode.querySelector('details.phx-spoiler');
    assert.ok(sp && !sp.hasAttribute('data-dkey'), '.phx-spoiler must not carry data-dkey');

    docObj.createElement = tag => makeNode(tag);
    stCtx.callGenericPopup = async (arg, type) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return true;
        const root = arg;
        const sp1 = root.querySelector('details.phx-spoiler');
        sp1.open = true; await sp1.dispatch('toggle');
        await root.querySelector('[data-sel="ghost2"]').dispatch('click');
        const sp2 = root.querySelector('details.phx-spoiler');
        assert.equal(sp2.open, false, 'opening mystery A spoiler must not auto-open mystery B');
        // Per-char prof-secret isolation and reset on chat switch
        await root.querySelector('[data-sel="alice"]').dispatch('click');
        const secA = root.querySelector('details[data-dkey="prof-secret:alice"]');
        secA.open = true; await secA.dispatch('toggle');
        await root.querySelector('[data-sel="bob"]').dispatch('click');
        const secB = root.querySelector('details[data-dkey="prof-secret:bob"]');
        assert.equal(secB.open, false);
        secB.open = true; await secB.dispatch('toggle');
        await root.querySelector('[data-sel="alice"]').dispatch('click');
        await root.querySelector('[data-sel="bob"]').dispatch('click');
        assert.equal(root.querySelector('details[data-dkey="prof-secret:bob"]').open, true, 'openMap keeps bob open within same chat');
        // Simulate chat switch with a new memory containing bob (whose prof-secret defaults closed)
        const m2 = makeChat();
        assert.notEqual(m2, m);
        IDX.state.chatEpoch++;
        await root.querySelector('[data-sel="bob"]').dispatch('click');
        assert.equal(root.querySelector('details[data-dkey="prof-secret:bob"]').open, false, 'openMap clears on chat switch');
        // Open api-adv and wipe -> openMap clears
        await root.querySelector('[data-hub="settings"]').dispatch('click');
        await root.querySelector('[data-sub="api"]').dispatch('click');
        const apiAdv = root.querySelector('details[data-dkey="api-adv"]');
        apiAdv.open = true; await apiAdv.dispatch('toggle');
        await root.querySelector('[data-sub="library"]').dispatch('click');
        await root.querySelector('[data-act="wipe"]').dispatch('click');
        await root.querySelector('[data-sub="api"]').dispatch('click');
        assert.equal(root.querySelector('details[data-dkey="api-adv"]').open, false, 'openMap clears on wipe');
        return true;
    };
    await UI.openManager('ghost', { tab: 'cast' });
});

test('M1, M9 (apps), M10 (apps), M11 (savedata), L7 (levers), N5 (safeColor)', async () => {
    resetSt();
    const m = makeChat();
    m.phones.alice = { apps: [{ id: 'x-bad', label: 'Bad', icon: '⚡', color: 'red;background-image:url(javascript:1)' }] };
    const charAppsHtml = UI.characterEditorHtml('alice', IDX.api, 'phone');
    assert.ok(charAppsHtml.includes('Bad'), 'phone tab renders character custom app');
    assert.ok(!charAppsHtml.includes('javascript:1'), 'ui.js must sanitize custom app color with safeColor');

    const app = {
        id: 'x-forum', label: 'Club Forum', icon: '💬', color: 'red;position:fixed',
        source: 'custom', kit: 'forum', disabled: false, installedOn: ['bob'],
        html: '<p>orig</p>', css: '', js: '', data: { boards: [{ name: 'General', threads: [] }] },
        levers: { postsPerFill: 4 },
    };
    m.appProfiles = { 'x-forum': app };
    const opened = [];
    const saved = [];
    let resets = 0, fills = 0, edits = 0, leaveCalls = 0;
    const dirtySet = new Set();
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        appProfiles: () => [app],
        homeApps: () => [{ id: 'news', label: 'News', icon: '📰', color: 'blue;x:1', base: { label: 'News', icon: '📰', color: '#334155' } }],
        openPopout: o => opened.push(o),
        saveAppProfile: (id, patch) => { saved.push([id, patch]); Object.assign(app, patch); },
        setAppInstalled: (id, cid, on) => {
            const set = new Set(app.installedOn || []);
            if (on) set.add(cid); else set.delete(cid);
            app.installedOn = [...set];
        },
        fillApp: async () => { fills++; app.data = { boards: [{ name: 'Filled', threads: [] }] }; },
        editAppAI: async () => { edits++; app.html = '<p>ai</p>'; },
        resetAppSkins: () => { resets++; },
    });
    const ui = {
        appSel: 'x-forum',
        setDirty: (k, on) => { if (on) dirtySet.add(k); else dirtySet.delete(k); },
        confirmLeave: async () => { leaveCalls++; return true; },
    };
    const host = makeNode('div');
    IDX.state.pop.pov = 'alice';
    UIAPPS.renderAppsTab(host, api, ui);
    assert.ok(!host.innerHTML.includes('position:fixed'), 'ui-apps must sanitize app color');
    assert.ok(host.querySelector('details[data-dkey="app-code:x-forum"]'));
    assert.ok(host.querySelector('details[data-dkey="app-data:x-forum"]'));
    assert.ok(host.querySelector('details[data-dkey="app-levers:x-forum"]'));

    // M1: openphone keeps x- prefix and picks installed[0] when active POV lacks it
    await host.querySelector('[data-aa="openphone"]').dispatch('click');
    assert.deepEqual(opened[0], { screen: 'x-forum', pov: 'bob' });
    IDX.state.pop.pov = 'bob';
    await host.querySelector('[data-aa="openphone"]').dispatch('click');
    assert.deepEqual(opened[1], { screen: 'x-forum' });
    // Disabled and uninstalled cases
    app.disabled = true;
    UIAPPS.renderAppsTab(makeNode('div'), api, { appSel: 'x-forum' });
    const disChk = host.querySelector('[data-ap="disabled"]');
    disChk.checked = true; await disChk.dispatch('change');
    assert.equal(host.querySelector('[data-aa="openphone"]').disabled, true);
    const toastBefore = toasts.length;
    await host.querySelector('[data-aa="openphone"]').dispatch('click');
    assert.equal(opened.length, 2);
    assert.ok(toasts.length > toastBefore);
    disChk.checked = false;
    host.querySelector('[data-ap="disabled"]').checked = false;
    await host.querySelector('[data-ap="disabled"]').dispatch('change');
    const bobInst = host.querySelector('[data-ainst="bob"]');
    bobInst.checked = false; await bobInst.dispatch('change');
    assert.equal(host.querySelector('[data-aa="openphone"]').disabled, true);
    await host.querySelector('[data-aa="openphone"]').dispatch('click');
    assert.equal(opened.length, 2);
    host.querySelector('[data-ainst="bob"]').checked = true;
    await host.querySelector('[data-ainst="bob"]').dispatch('change');

    // L7: blank numeric lever restores on change & focusout
    const lv = host.querySelector('[data-alv="postsPerFill"]');
    lv.value = ''; await lv.dispatch('change');
    assert.equal(lv.value, '4');
    assert.equal(app.levers.postsPerFill, 4);
    lv.value = 'abc'; await lv.dispatch('focusout');
    assert.equal(lv.value, '4');

    // M9: same-app click is a no-op; label/install/savedata preserve unsaved code/data
    const codeTa = host.querySelector('[data-acode="html"]');
    codeTa.value = '<p>draft</p>'; await codeTa.dispatch('input');
    const dataTa = host.querySelector('[data-adata]');
    dataTa.value = '{"boards":[{"name":"Draft"}]}'; await dataTa.dispatch('input');
    assert.ok(dirtySet.has('app-code') && dirtySet.has('app-data'));
    await host.querySelector('[data-asel="x-forum"]').dispatch('click');
    assert.equal(leaveCalls, 0, 'same-app click must not trigger confirmLeave');
    const lblInp = host.querySelector('[data-ap="label"]');
    lblInp.value = 'Renamed'; await lblInp.dispatch('change');
    assert.equal(host.querySelector('[data-acode="html"]').value, '<p>draft</p>');
    assert.equal(host.querySelector('[data-adata]').value, '{"boards":[{"name":"Draft"}]}');
    assert.equal(host.querySelector('[data-acode-dirty]').hidden, false);
    assert.equal(host.querySelector('[data-adata-dirty]').hidden, false);
    const aliceInst = host.querySelector('[data-ainst="alice"]');
    aliceInst.checked = true; await aliceInst.dispatch('change');
    assert.equal(host.querySelector('[data-acode="html"]').value, '<p>draft</p>');

    // fill & aiedit confirm when dirty
    stCtx.callGenericPopup = async () => false;
    await host.querySelector('[data-aa="fill"]').dispatch('click');
    assert.equal(fills, 0);
    host.querySelector('[data-aedit]').value = 'add banner';
    await host.querySelector('[data-aa="aiedit"]').dispatch('click');
    assert.equal(edits, 0);

    // M11: savedata rejects non-object & bad boards, sanitizes __proto__, keeps unsaved code
    const savedBefore = saved.length;
    for (const bad of ['[]', '"str"', 'null', '{"boards":"bad"}', '{"boards":[{"threads":"bad"}]}']) {
        host.querySelector('[data-adata]').value = bad;
        await host.querySelector('[data-aa="savedata"]').dispatch('click');
    }
    assert.equal(saved.length, savedBefore);
    host.querySelector('[data-adata]').value = '{"__proto__":{"polluted":1},"boards":[{"name":"OK","threads":[]}]}';
    await host.querySelector('[data-aa="savedata"]').dispatch('click');
    assert.equal(Object.prototype.hasOwnProperty.call(app.data, '__proto__'), false);
    assert.equal(({}).polluted, undefined);
    assert.equal(dirtySet.has('app-data'), false);
    assert.equal(host.querySelector('[data-acode="html"]').value, '<p>draft</p>');
    assert.equal(dirtySet.has('app-code'), true);

    // M9: delete clears both dirty flags
    host.querySelector('[data-adata]').value = '{"boards":[]}';
    await host.querySelector('[data-adata]').dispatch('input');
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-aa="delete"]').dispatch('click');
    assert.equal(dirtySet.size, 0);
    assert.equal(m.appProfiles['x-forum'], undefined);

    // M10: homereset and delete respect chatEpoch
    const homeHost = makeNode('div');
    UIAPPS.renderAppsTab(homeHost, api, { appSel: '__home' });
    assert.ok(!homeHost.innerHTML.includes('blue;x:1'));
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return true; };
    await homeHost.querySelector('[data-aa="homereset"]').dispatch('click');
    assert.equal(resets, 0, 'homereset must abort after chatEpoch change');

    m.appProfiles['x-forum'] = app;
    const delHost = makeNode('div');
    UIAPPS.renderAppsTab(delHost, api, { appSel: 'x-forum' });
    await delHost.querySelector('[data-aa="delete"]').dispatch('click');
    assert.ok(m.appProfiles['x-forum'], 'delete must abort after chatEpoch change');
});

test('M2 & M3: containsHiddenSpoiler clues/leaning/candidates/wordMatch/tags and searchStudio exclusions', () => {
    resetSt();
    const m = makeChat();
    m.cast.al = { id: 'al', name: 'Al', kind: 'character', hasPhone: true };
    m.cast.clara = { id: 'clara', name: 'Clara', kind: 'character', hasPhone: true };
    m.cast.ghost.mystery.clues = 'silver_cufflink_pier; cedar_smoke_note';
    m.cast.ghost.mystery.leaning = 'al';
    m.cast.ghost.mystery.candidates = [{ id: 'clara', score: 0.7 }, 'Dorian'];

    assert.equal(STUDIO.containsHiddenSpoiler(m, 'found silver_cufflink_pier today'), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'smelled cedar_smoke_note'), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'maybe Al did it', { aboutId: 'ghost' }), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'also a quiet evening', { aboutId: 'ghost' }), false, 'wordMatch avoids al in also');
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'bobby pin on desk', { aboutId: 'ghost' }), false, 'wordMatch avoids bob in bobby');
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'suspect Clara', { aboutId: ['alice', 'ghost'] }), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, 'suspect Dorian', { aboutId: 'ghost' }), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, '<think>Bob is Nightcaller</think>'), true);
    assert.equal(STUDIO.containsHiddenSpoiler(m, '<filter="notes">Nightcaller is actually Bob</filter>'), true);

    // M3: searchStudio checks IDs/names/handles/cadences/apps/linked-mystery arcs and skips excluded photos
    m.cast.aurelia_cid = { id: 'aurelia_cid', name: 'Safe Name', handle: 'safe_h', kind: 'character', outreach: { enabled: true } };
    m.cast.spy = { id: 'spy', name: 'Aurelia', handle: 'h_spy', kind: 'character', outreach: { enabled: true } };
    m.cast.spy2 = { id: 'spy2', name: 'Cover', handle: 'Aurelia_9', kind: 'character', outreach: { enabled: true } };
    m.quests = [
        { id: 'arc_aurelia', name: 'Public Arc', status: 'active' },
        { id: 'arc_link', name: 'Bob Watch', status: 'active', linkedMysteries: ['ghost'] },
    ];
    m.events = [{ id: 'ev_aurelia', name: 'Quiet Event', enabled: true }];
    m.rules = [
        { id: 'rule_aurelia', name: 'Quiet Rule', enabled: true, scope: { kind: 'chat' } },
        { id: 'rule_prof', name: 'Bob Ping', enabled: true, scope: { kind: 'profile', id: 'ghost' } },
    ];
    m.appCadence = [
        { id: 'cd1', space: 'Aurelia Board', who: 'alice', enabled: true },
        { id: 'cd2', space: 'News', who: 'Aurelia', enabled: true },
    ];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        cadenceList: () => m.cadences,
        appProfiles: () => [
            { id: 'x-aurelia', label: 'SafeApp', about: 'notes' },
            { id: 'x-ok', label: 'Aurelia Mail', about: 'notes' },
            { id: 'x-about', label: 'HarborApp', about: 'vault_code_9941' },
        ],
    });
    assert.deepEqual(STUDIO.searchStudio('Aurelia', api, { hasChat: true }), []);
    assert.deepEqual(STUDIO.searchStudio('vault_code_9941', api, { hasChat: true }), []);
    assert.deepEqual(STUDIO.searchStudio('Aurelia Board', api, { hasChat: true }), []);
    assert.deepEqual(STUDIO.searchStudio('Aurelia Mail', api, { hasChat: true }), []);
    // Safe display labels remain searchable without exposing spoiler-bearing IDs/about in label or meta
    const safeAppHit = STUDIO.searchStudio('SafeApp', api, { hasChat: true })[0];
    assert.ok(safeAppHit && !`${safeAppHit.label} ${safeAppHit.meta}`.toLowerCase().includes('aurelia'));
    const bobHits = STUDIO.searchStudio('Bob Watch', api, { hasChat: true });
    assert.ok(!bobHits.some(h => h.label === 'Bob Watch'), 'linked-mystery arc mentioning linked identity must be hidden');
    const ruleHits = STUDIO.searchStudio('Bob Ping', api, { hasChat: true });
    assert.ok(!ruleHits.some(h => h.label === 'Bob Ping'), 'profile rule on hidden mystery mentioning linked identity must be hidden');

    IDX.state.media.items = [
        { key: 'p1', id: 'p1', desc: 'sunset_uniq_1', owner: 'alice', notHere: true },
        { key: 'p2', id: 'p2', desc: 'sunset_uniq_2', owner: 'alice', circuit: 'other' },
        { key: 'p3', id: 'p3', desc: 'sunset_uniq_3', owner: 'alice', ignore: true },
        { key: 'p4', id: 'p4', desc: 'sunset_uniq_4', owner: 'alice', role: 'ignore' },
        { key: 'p5', id: 'p5', desc: 'sunset_uniq_5', owner: 'alice', role: 'hidden' },
        { key: 'p6', id: 'p6', desc: 'sunset_uniq_6', owner: 'alice', role: 'photo' },
    ];
    const pHits = STUDIO.searchStudio('sunset_uniq', api, { hasChat: true }).filter(h => h.kind === 'photo');
    assert.deepEqual(pHits.map(h => h.photoKey || h.label), [pHits[0] && (pHits[0].photoKey || pHits[0].label)]);
    assert.equal(pHits.length, 1);
    assert.ok(pHits[0].label.includes('sunset_uniq_6'));
    IDX.state.media.items = [];
});

test('M4, M5, L4, N3, N8: inbox redaction, bulk confirm/skip, double-click guard, sug-run, stale arc, open-arc', async () => {
    resetSt();
    const m = makeChat();
    const longVal = 'Z'.repeat(150) + ' obsidian_harbor_syndicate_boss';
    m.watcher = {
        pending: [
            { id: 'wp_long', kind: 'fact', a: 'alice', value: longVal, certainty: 'clear' },
            { id: 'wp_party', kind: 'fact', a: 'alice', parties: ['alice', 'ghost'], value: 'Bob met here', certainty: 'clear' },
            { id: 'wp_ok', kind: 'fact', a: 'alice', value: 'Bought bread', certainty: 'clear' },
        ],
        flags: [
            { id: 'wf1', a: 'ghost', value: 'Bob flagged' },
            { id: 'wf2', a: 'alice', value: 'Normal flag' },
        ],
        log: [],
    };
    m.conflicts = [{ id: 'cf1', status: 'open', src: 'lore', book: 'City', a: 'alice', b: 'ghost', fact: 'Bob conflict', excerpt: 'ok', winner: 'story' }];
    m.loreInbox = [
        { id: 'lo_red', book: 'City', knowers: ['alice', 'ghost'], entry: { comment: 'Safe', content: 'Bob was spotted' } },
        { id: 'lo_ok', book: 'City', knowers: ['alice'], entry: { comment: 'Dock', content: 'Boats docked' } },
    ];
    m.memoryInbox = [
        { id: 'mm_ghost', who: 'ghost', entry: { comment: 'Innocuous title', content: 'Innocuous rain' } },
        { id: 'mm_ok', who: 'alice', entry: { comment: 'Tea', content: 'Drank tea' } },
    ];
    m.quests = [
        { id: 'q_link', name: 'Shadow', status: 'active', stage: 0, linkedMysteries: ['ghost'], stages: [{ name: 'A' }, { name: 'B' }], pendingAdvance: { from: 0, to: 1, reason: 'Bob slipped' } },
        { id: 'q_stale', name: 'StaleArc', status: 'active', stage: 1, stages: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], pendingAdvance: { from: 0, to: 1, reason: 'old' } },
    ];
    m.events = [{ id: 'ev1', name: 'Rain', enabled: true }];
    m.suggestions = [
        { id: 'sg1', eventId: 'ev1', name: 'Fire Rain', prompt: 'rain starts' },
        { id: 'sg2', eventId: 'ev1', name: 'Fire Rain 2', prompt: 'rain again' },
    ];
    m.deferred = [{ id: 'df1', kind: 'lore', charId: 'ghost', label: 'Bob deferred', est: 50 }];

    const ops = [];
    let releaseLore = null;
    let fireResult = false;
    let fireBumpsEpoch = false;
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        deferredQueue: () => m.deferred,
        watcherAction: (a, id) => {
            ops.push(['w', a, id]);
            if (a === 'accept' || a === 'dismiss') m.watcher.pending = m.watcher.pending.filter(x => x.id !== id);
            if (a === 'dismissAll') m.watcher.pending = [];
            if (a === 'clearFlags') m.watcher.flags = [];
        },
        writeLore: async it => {
            ops.push(['lore', it.id]);
            if (releaseLore) await new Promise(r => { releaseLore = r; });
            return true;
        },
        memoryAction: async (id, act, val) => {
            ops.push(['mem', id, act, val]);
            if (act === 'ok' || act === 'drop') m.memoryInbox = m.memoryInbox.filter(x => x.id !== id);
        },
        conflictAction: async (a, id) => { ops.push(['cf', a, id]); },
        fireEvent: async () => { ops.push(['fire']); if (fireBumpsEpoch) IDX.state.chatEpoch++; return fireResult; },
    });
    const html = INBOX.overviewHtml(api);
    for (const bad of ['obsidian_harbor_syndicate_boss', 'ZZZZZZ', 'Bob met here', 'Bob flagged', 'Bob conflict', 'Bob was spotted', 'Innocuous title', 'Innocuous rain', 'Bob slipped', 'StaleArc', 'Bob deferred']) {
        assert.ok(!html.includes(bad), `overviewHtml leaked ${bad}`);
    }

    const host = makeNode('div');
    const openCalls = [];
    const ui = { questSel: 'keep', openTab: (t, ex, more) => openCalls.push([t, ex, more]), refreshBadges: () => {} };
    INBOX.renderOverviewTab(host, api, ui);

    // N8: open-arc forwards questId without mutating ui.questSel
    await host.querySelector('[data-ix="open-arc"][data-id="q_link"]').dispatch('click');
    assert.equal(ui.questSel, 'keep');
    assert.deepEqual(openCalls[0], ['quests', 'arcs', { questId: 'q_link' }]);

    // M5: bulk actions require confirm and skip redacted rows
    stCtx.callGenericPopup = async () => false;
    for (const act of ['w-all', 'w-dropall', 'wf-clear', 'lore-all', 'mem-all', 'sug-dropall']) {
        await host.querySelector(`[data-ix="${act}"]`).dispatch('click');
    }
    assert.equal(ops.length, 0);
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-ix="w-all"]').dispatch('click');
    assert.deepEqual(ops.filter(x => x[0] === 'w'), [['w', 'accept', 'wp_ok']]);
    await host.querySelector('[data-ix="lore-all"]').dispatch('click');
    assert.deepEqual(ops.filter(x => x[0] === 'lore'), [['lore', 'lo_ok']]);
    await host.querySelector('[data-ix="mem-all"]').dispatch('click');
    assert.deepEqual(ops.filter(x => x[0] === 'mem').map(x => [x[1], x[2]]), [['mm_ok', 'ok']]);

    // Double-click guard on lore-ok
    m.loreInbox.push({ id: 'lo_dbl', book: 'City', knowers: ['alice'], entry: { comment: 'D', content: 'x' } });
    INBOX.renderOverviewTab(host, api, ui);
    const lBtn = host.querySelector('[data-ix="lore-ok"][data-id="lo_dbl"]');
    releaseLore = true;
    const p1 = lBtn.dispatch('click');
    assert.equal(lBtn.disabled, true);
    await lBtn.dispatch('click');
    releaseLore();
    await p1;
    releaseLore = null;
    assert.equal(ops.filter(x => x[0] === 'lore' && x[1] === 'lo_dbl').length, 1);

    // sug-run keeps suggestion on falsy fireEvent, deletes on truthy + alive, keeps on stale epoch
    fireResult = false;
    await host.querySelector('[data-ix="sug-run"][data-id="sg1"]').dispatch('click');
    assert.ok(m.suggestions.some(x => x.id === 'sg1'));
    fireResult = true;
    await host.querySelector('[data-ix="sug-run"][data-id="sg1"]').dispatch('click');
    assert.ok(!m.suggestions.some(x => x.id === 'sg1'));
    fireBumpsEpoch = true;
    await host.querySelector('[data-ix="sug-run"][data-id="sg2"]').dispatch('click');
    assert.ok(m.suggestions.some(x => x.id === 'sg2'));
    // Entry alive() guard ignores clicks after epoch change
    const opsAfter = ops.length;
    await host.querySelector('[data-ix="cf-dismiss"][data-id="cf1"]').dispatch('click');
    assert.equal(ops.length, opsAfter);

    // L4: npcPromote suppresses "All review queues are clear"
    const mClean = makeChat();
    const npcApi = Object.assign(Object.create(IDX.api), IDX.api, {
        deferredQueue: () => [],
        neededPhotos: () => [],
        npcStatus: () => ({ promote: [{ id: 'bob', name: 'Bob', count: 6 }] }),
    });
    assert.ok(!INBOX.overviewHtml(npcApi).includes('All review queues are clear'));
    assert.ok(mClean);

    // N3 + M5 in renderMemoriesBody: drop skips edit, alive() checked at entry, badge counts rendered items (L9)
    mClean.memoryInbox = [
        null,
        { id: 'bad', who: '__proto__', entry: { comment: 'x', content: 'y' } },
        { id: 'm1', who: 'alice', entry: { comment: 'C1', content: 'Body 1' } },
        { id: 'm2', who: 'alice', entry: { comment: 'C2', content: 'vault_code_9941' } },
    ];
    mClean.memoryLog = [null, { who: 'ghost', title: 'Quiet rain', at: 1000 }];
    const mOps = []; let badgeN = 0, refN = 0;
    const mApi = Object.assign(Object.create(IDX.api), IDX.api, {
        updateBadge: () => { badgeN++; },
        memoryAction: async (id, act, val) => {
            mOps.push([id, act, val]);
            if (act === 'ok' || act === 'drop') mClean.memoryInbox = mClean.memoryInbox.filter(x => !x || x.id !== id);
        },
    });
    const mHost = makeNode('div');
    STATEUI.renderMemoriesBody(mHost, mApi, { refreshBadges: () => { refN++; } });
    assert.ok(badgeN >= 1 && refN >= 1);
    assert.ok(mHost.innerHTML.includes('Memory inbox <span class="phx-badge phx-badge-warn">2</span>'));
    assert.ok(!mHost.innerHTML.includes('Quiet rain'), 'memoryLog must mask hidden mystery owner');
    await mHost.querySelector('[data-memid="m1"] [data-memact="drop"]').dispatch('click');
    assert.deepEqual(mOps, [['m1', 'drop', undefined]], 'drop must skip memoryAction(edit)');
    IDX.state.chatEpoch++;
    await mHost.querySelector('[data-memid="m2"] [data-memact="drop"]').dispatch('click');
    assert.equal(mOps.length, 1, 'stale renderMemoriesBody ignores clicks');
});

test('M6 & L9: ui-assist SKIP, multi hidden notes delete, ledger guards/sharedWith, queue/deferred/ruleLog/transcripts', async () => {
    resetSt();
    const m = makeChat();
    docObj.createElement = tag => makeNode(tag);
    const aWrap = makeNode('div');
    aWrap.innerHTML = `
      <textarea class="text_pole" data-st-notes></textarea>
      <textarea class="text_pole" data-s="narrator.direction"></textarea>
      <textarea class="text_pole" data-ui="actions"></textarea>
      <textarea class="text_pole" data-f="bio"></textarea>
    `;
    UIASSIST.enhanceAssist(aWrap, IDX.api);
    assert.equal(aWrap.querySelector('[data-st-notes]').dataset.aienh, undefined);
    assert.equal(aWrap.querySelector('[data-s="narrator.direction"]').dataset.aienh, undefined);
    assert.equal(aWrap.querySelector('[data-ui="actions"]').dataset.aienh, undefined);
    assert.equal(aWrap.querySelector('[data-f="bio"]').dataset.aienh, '1');

    m.notes = ['Keep me', 'H1 obsidian_harbor_syndicate_boss', 'H2 vault_code_9941'];
    m.queue = [{ status: 'new', checked: true, by: 'ghost', text: 'Bob queued this' }];
    m.deferred = [null, { id: 'd1', kind: 'lore', charId: 'ghost', label: 'Bob wait', est: 10 }];
    m.rules = [{ id: 'r1', scope: { kind: 'profile', id: 'ghost' } }];
    m.ruleLog = [null, { rule: 'r1', turn: 1, at: 1000, name: 'Bob rule', summary: 'Bob ran' }];
    m.activityLog = [null, { id: 'a1', turn: 1, at: 1000, text: 'Ok act' }];
    m.outreachLog = [null, { turn: 1, at: 1000, from: 'alice', to: ['ghost'], summary: 'Bob pinged' }];
    const api = Object.assign(Object.create(IDX.api), IDX.api, {
        deferredQueue: () => m.deferred,
        threadSummaries: () => [{
            ckey: 'vault_code_9941', title: 'Bob secret thread', members: ['alice', 'ghost'],
            lines: [{ sid: 'ghost', time: '21:00', text: 'Bob calling' }],
        }],
        knowledgeLedger: () => ({
            byChar: { alice: [], bob: [], ghost: [] },
            entries: [
                { holder: 'ghost', about: 'bob', source: 'knows', text: 'hidden', sharedWith: ['alice'] },
                { holder: 'alice', about: 'ghost', source: 'knows', text: 'clue', sharedWith: ['bob'] },
                { holder: 'alice', about: 'alice', source: 'knows', text: 'Shared recipe', sharedWith: ['bob'] },
            ],
        }),
    });
    const host = makeNode('div');
    STATEUI.renderStateTab(host, api, {});
    for (const bad of ['Bob queued this', 'Bob wait', 'Bob rule', 'Bob ran', 'Bob pinged', 'Bob secret thread', 'Bob calling', 'vault_code_9941', 'obsidian_harbor_syndicate_boss']) {
        assert.ok(!host.innerHTML.includes(bad), `stateInspector leaked ${bad}`);
    }
    assert.equal(host.querySelectorAll('[data-st-hnote]').length, 2);
    const ta = host.querySelector('[data-st-notes]');
    ta.value = 'Edited'; await ta.dispatch('change');
    assert.deepEqual(m.notes, ['Edited', 'H1 obsidian_harbor_syndicate_boss', 'H2 vault_code_9941']);
    stCtx.callGenericPopup = async () => true;
    await host.querySelector('[data-sta="note-del"][data-hi="0"]').dispatch('click');
    assert.deepEqual(m.notes, ['Edited', 'H2 vault_code_9941']);

    // Ledger guards & sharedWith co-knower filter
    const lHost = makeNode('div');
    STATEUI.renderLedgerTab(lHost, api, {});
    assert.equal(lHost.querySelectorAll('[data-lg-open]').length, 3);
    assert.equal((lHost.innerHTML.match(/\(with Bob\)/g) || []).length, 1, 'aboutHid row hides sharedWith');
    const qInp = lHost.querySelector('[data-lg-q]');
    qInp.value = 'bob'; await qInp.dispatch('input');
    const rowsAfterQ = lHost.querySelectorAll('[data-lg-open]');
    assert.equal(rowsAfterQ.length, 0, 'searching bob must not match hidden holder r.about');
    lHost.querySelector('[data-lg-q]').value = '';
    await lHost.querySelector('[data-lg-q]').dispatch('input');
    const whoSel = lHost.querySelector('[data-lg-who]');
    whoSel.value = 'bob'; await whoSel.dispatch('change');
    assert.ok(lHost.innerHTML.includes('Shared recipe'), 'co-knower in sharedWith appears in st.who filter');
    assert.ok(!lHost.innerHTML.includes('clue'), 'aboutHid entry must not leak via sharedWith filter');
    assert.equal(lHost.querySelectorAll('[data-lg-open]').length, 1);
});

test('M7, M12, M15, L5, N1, N7, Core M7 & Core H1: settings sync, vtest, overrides, no-chat parity', async () => {
    const s = resetSt();
    const m = makeChat();
    docObj.createElement = tag => makeNode(tag);
    let saves = 0, syncs = 0, badges = 0, queueUis = 0, memSaves = 0, autosDraws = 0, evDraws = 0, scans = 0;
    const injCalls = [], sharedCalls = [], budgetOpts = [], opened = [];
    let vRes = { ok: true, model: 'gpt-4o-mini', why: 'ok', at: 1 };
    let vBump = false, scanBump = false, redraws = 0;
    IDX.state.memory.save = () => { memSaves++; };
    m.weather = { days: { 1: {} }, climate: 'coastal' };
    m.events = [{ id: 'ev|pipe', name: 'Pipe Ev', enabled: true }];
    const bApi = Object.assign(Object.create(IDX.api), IDX.api, {
        saveSettings: () => { saves++; },
        updateInjection: o => { injCalls.push(o); },
        refreshQueueUi: () => { queueUis++; },
        updateBadge: () => { badges++; },
        refreshPopout: () => {},
        rebuildEngine: () => {},
        decorateAll: () => {},
        runWeather: () => {},
        syncSharedReadToggle: (k, en) => { sharedCalls.push([k, en]); },
        testVision: async () => { if (vBump) IDX.state.chatEpoch++; return vRes; },
        visionStatus: () => ({ ok: true, text: 'Ready' }),
        setAutomationOn: () => {},
        redrawBudget: o => { budgetOpts.push(o); },
        runMemories: async () => 2,
        scanCast: async () => { scans++; if (scanBump) IDX.state.chatEpoch++; },
    });
    const wrap = makeNode('div');
    wrap.classList.add('is-simple-mode');
    wrap.innerHTML = SETUI.apiSettingsHtml(s, bApi, { simple: true }) + SETUI.picturesSettingsHtml(s, bApi, { simple: true }) + `
      <input type="checkbox" data-s="notifications.sharedRead" checked>
      <input type="checkbox" data-s="notifications.sharedApps.news" checked>
      <textarea data-s="narrator.direction"></textarea>
      <input type="checkbox" data-s="weather.enabled" checked>
      <select data-s="feeds.schedule.news.mode"><option value="day">day</option><option value="off">off</option></select>
      <input type="number" data-s="feeds.schedule.news.every" value="10">
      <input type="number" data-s="feeds.schedule.social.tokens" value="1000">
      <button type="button" data-ui="ovclear">Clear</button>
      <button type="button" data-ui="resetdir">Reset dir</button>
      <button type="button" data-ui="scan">Scan</button>
      <button type="button" data-ui="memrun">Mem</button><small data-memwho></small>
      <input type="checkbox" data-auton="event|ev|pipe">
      <button type="button" data-autoopen="event|ev|pipe">Open</button>
      <button type="button" data-autowhy="event|ev|pipe">Why</button><div data-why-slot></div>
      <textarea data-ui="actions"></textarea>
      <select data-lib><option value="default">d</option><option value="custom">c</option></select>
      <textarea data-libjson></textarea>
    `;
    SETUI.bindSettingsEvents(wrap, bApi, {
        onSync: () => { syncs++; SETUI.syncSettingsContainer(wrap, bApi); },
        onOpenManager: (_f, o) => opened.push(o),
        onAutosDraw: () => { autosDraws++; },
        onEventsRedraw: () => { evDraws++; },
        onRedraw: () => {
            redraws++;
            const old = wrap.querySelector('[data-memwho]');
            if (old) old.replaceWith(makeNode('small', { 'data-memwho': '' }));
        },
    });

    // Core M7 & Core H1 & N7
    wrap.querySelector('[data-s="notifications.sharedRead"]').checked = false;
    await wrap.querySelector('[data-s="notifications.sharedRead"]').dispatch('change');
    wrap.querySelector('[data-s="notifications.sharedApps.news"]').checked = false;
    await wrap.querySelector('[data-s="notifications.sharedApps.news"]').dispatch('change');
    assert.deepEqual(sharedCalls, [['notifications.sharedRead', false], ['notifications.sharedApps.news', false]]);
    const badgesBefore = badges;
    wrap.querySelector('[data-s="narrator.direction"]').value = 'Be crisp';
    await wrap.querySelector('[data-s="narrator.direction"]').dispatch('change');
    assert.deepEqual(injCalls[injCalls.length - 1], { skipBadge: true });
    assert.equal(queueUis, 1);
    assert.equal(badges, badgesBefore, 'narrator.direction must not call redundant updateBadge()');
    wrap.querySelector('[data-s="weather.enabled"]').checked = false;
    await wrap.querySelector('[data-s="weather.enabled"]').dispatch('change');
    assert.equal(memSaves, 1, 'clearing m.weather calls M.save()');

    // M12: advGroup gains .has-changed and .phx-adv-badge on edit, keeps when collapsed, loses on reset
    const apiAdv = wrap.querySelector('details[data-dkey="api-adv"]');
    assert.equal(apiAdv.classList.contains('has-changed'), false);
    const tempInp = wrap.querySelector('[data-s="ai.temperature"]');
    tempInp.value = '1.25'; await tempInp.dispatch('change');
    apiAdv.open = false;
    assert.equal(apiAdv.classList.contains('has-changed'), true);
    assert.ok(apiAdv.querySelector('.phx-adv-badge'));
    await wrap.querySelector('[data-sreset="ai.temperature"]').dispatch('click');
    assert.equal(apiAdv.classList.contains('has-changed'), false);
    assert.equal(apiAdv.querySelector('.phx-adv-badge'), null);

    // M12: revealSearchTarget on hidden .phx-src-custom and .phx-vsrc-custom
    s.ai.source = 'main'; s.vision.source = 'st';
    SETUI.showSrcIn(wrap, bApi);
    const t1 = STUDIO.revealSearchTarget(wrap, { path: 'ai.customUrl', label: 'Endpoint URL' });
    assert.equal(t1.dataset.s, 'ai.source');
    assert.equal(t1.focused, true);
    assert.ok(t1.closest('.phx-fld').querySelector('[data-reveal-hint]'));
    const t2 = STUDIO.revealSearchTarget(wrap, { path: 'vision.customModel', label: 'Vision model' });
    assert.equal(t2.dataset.s, 'vision.source');
    assert.ok(t2.closest('.phx-fld').querySelector('[data-reveal-hint]'));

    // M12 + L4: ui-lore lore-adv changed badge & badge sync
    m.loreInbox = [{ id: 'li1', book: 'City', knowers: ['public'], entry: { comment: 'A', content: 'B', key: ['k'], keysecondary: [], position: 0, order: 100, probability: 100 } }];
    let lBadge = 0, lRef = 0;
    const lHost = makeNode('div');
    UILORE.renderLoreTab(lHost, Object.assign(Object.create(bApi), bApi, { updateBadge: () => { lBadge++; } }), { simple: true, refreshBadges: () => { lRef++; } });
    const lAdv = lHost.querySelector('details[data-dkey="lore-adv"]');
    assert.equal(lAdv.classList.contains('has-changed'), false);
    const depthInp = lHost.querySelector('[data-lc="depth"]');
    depthInp.value = '7'; await depthInp.dispatch('change');
    assert.equal(lAdv.classList.contains('has-changed'), true);
    assert.ok(lAdv.querySelector('.phx-adv-badge'));
    await lHost.querySelector('[data-lo="reject"]').dispatch('click');
    assert.equal(lBadge, 1); assert.equal(lRef, 1);

    // M7: vtest guards aborted, stale, epoch mismatch, and succeeds cleanly in chat scope
    IDX.state.settingsScope = 'chat';
    const vBtn = wrap.querySelector('[data-ui="vtest"]');
    const s0 = saves, sy0 = syncs;
    vRes = { ok: false, aborted: true }; await vBtn.dispatch('click');
    vRes = { ok: false, stale: true }; await vBtn.dispatch('click');
    vRes = { ok: true, model: 'm', why: 'ok', at: 2 }; vBump = true; await vBtn.dispatch('click');
    assert.equal(saves, s0); assert.equal(syncs, sy0);
    vBump = false; await vBtn.dispatch('click');
    assert.equal(saves, s0 + 1); assert.equal(syncs, sy0 + 1);
    assert.equal(m.settingsOverride && m.settingsOverride.vision && m.settingsOverride.vision.check, undefined);

    // M15: feeds.schedule.* syncs only matching .mode; data-sreset clears override when global matches default
    wrap.querySelector('[data-s="feeds.schedule.social.tokens"]').value = '1200';
    await wrap.querySelector('[data-s="feeds.schedule.social.tokens"]').dispatch('change');
    wrap.querySelector('[data-s="feeds.schedule.news.every"]').value = '12';
    await wrap.querySelector('[data-s="feeds.schedule.news.every"]').dispatch('change');
    assert.equal(IDX.api.isOverridden('feeds.newsDaily'), false);
    assert.equal(IDX.api.isOverridden('feeds.forumDaily'), false);
    wrap.querySelector('[data-s="feeds.schedule.news.mode"]').value = 'off';
    await wrap.querySelector('[data-s="feeds.schedule.news.mode"]').dispatch('change');
    assert.equal(IDX.api.isOverridden('feeds.newsDaily'), true);
    assert.equal(IDX.api.isOverridden('feeds.forumDaily'), false);

    wrap.querySelector('[data-s="ai.maxTokens"]').value = '9999';
    await wrap.querySelector('[data-s="ai.maxTokens"]').dispatch('change');
    assert.equal(IDX.api.isOverridden('ai.maxTokens'), true);
    await wrap.querySelector('[data-sreset="ai.maxTokens"]').dispatch('click');
    assert.equal(IDX.api.isOverridden('ai.maxTokens'), false, 'data-sreset clears override when global equals default');
    IDX.api.rawSettings().ai.maxTokens = 7777;
    await wrap.querySelector('[data-sreset="ai.maxTokens"]').dispatch('click');
    assert.equal(IDX.api.isOverridden('ai.maxTokens'), true, 'data-sreset sets override when global differs from default');
    assert.equal(IDX.S().ai.maxTokens, IDX.api.DEFAULTS.ai.maxTokens);

    // L5: markOverridesIn covers profileId, paths.*, actions, library, customLibrary
    for (const [p, v] of [['ai.profileId', 'p1'], ['vision.profileId', 'p2'], ['paths.avatar', 'x/{id}'], ['actions', []], ['library', 'custom'], ['customLibrary', { characters: [] }]]) {
        IDX.api.ovSet(p.split('.'), v);
    }
    SETUI.markOverridesIn(wrap, bApi);
    for (const p of ['ai.profileId', 'vision.profileId', 'paths.avatar', 'actions', 'library', 'customLibrary']) {
        assert.ok(wrap.querySelector(`[data-ovclear="${p}"]`), `missing override dot for ${p}`);
    }

    // L5: bindProfileDropdowns avoids double-save on cmManaged change
    let cmCb = null;
    stCtx.ConnectionManagerRequestService = { handleDropdown: (_sel, _cur, cb) => { cmCb = cb; } };
    const pWrap = makeNode('div');
    pWrap.innerHTML = '<select id="phx_studio_profile" data-profile-sel="ai"></select>';
    SETUI.bindProfileDropdowns(pWrap, bApi, { onSync: () => {} });
    SETUI.bindSettingsEvents(pWrap, bApi, { onSync: () => {} });
    const pSaves = saves;
    cmCb({ id: 'p-new' });
    const pSel = pWrap.querySelector('select');
    pSel.value = 'p-new'; await pSel.dispatch('change');
    assert.equal(saves, pSaves + 1, 'cmManaged dropdown saves once');
    delete stCtx.ConnectionManagerRequestService;

    // L5: ovclear, resetdir, resetpaths require confirm; memrun re-queries; data-auton skips dup autos; scan guards epoch; N1 splitPipe
    stCtx.callGenericPopup = async () => false;
    const ovBefore = IDX.api.overrideCount();
    await wrap.querySelector('[data-ui="ovclear"]').dispatch('click');
    assert.equal(IDX.api.overrideCount(), ovBefore);
    await wrap.querySelector('[data-ui="resetdir"]').dispatch('click');
    assert.equal(IDX.S().narrator.direction, 'Be crisp');
    await wrap.querySelector('[data-ui="resetpaths"]').dispatch('click');
    assert.equal(IDX.S().paths.avatar, 'x/{id}');
    stCtx.callGenericPopup = async () => true;
    await wrap.querySelector('[data-ui="ovclear"]').dispatch('click');
    assert.equal(IDX.api.overrideCount(), 0);

    await wrap.querySelector('[data-ui="memrun"]').dispatch('click');
    assert.ok(wrap.querySelector('[data-memwho]').textContent.includes('2 memories'));
    await wrap.querySelector('[data-auton]').dispatch('change');
    assert.equal(autosDraws, 1); assert.equal(evDraws, 1);
    assert.deepEqual(budgetOpts[budgetOpts.length - 1], { skipAutos: true });
    await wrap.querySelector('[data-autoopen]').dispatch('click');
    assert.deepEqual(opened[0], { tab: 'events', event: 'ev|pipe' });
    await wrap.querySelector('[data-autowhy]').dispatch('click');
    assert.ok(wrap.querySelector('[data-why-slot]').innerHTML.includes('Pipe Ev'));
    const rdBefore = redraws; scanBump = true;
    await wrap.querySelector('[data-ui="scan"]').dispatch('click');
    assert.equal(scans, 1); assert.equal(redraws, rdBefore);

    // M15: no-chat mode exposes every OLD_DRAWER_KEYS setting and every SETTINGS_CATALOG entry
    IDX.state.memory.mem = null;
    IDX.state.settingsScope = 'global';
    const ncOpts = { simple: false, openMap: new Map(), hasChat: false };
    const ncHtml = [
        SETUI.apiSettingsHtml(IDX.S(), IDX.api, ncOpts),
        SETUI.styleNarratorHtml(IDX.S(), IDX.api, ncOpts),
        SETUI.weatherSettingsHtml(IDX.S(), IDX.api, ncOpts),
        SETUI.displaySettingsHtml(IDX.S(), IDX.api, ncOpts),
        SETUI.integrationsSettingsHtml(IDX.S(), IDX.api, ncOpts),
        SETUI.libraryDataHtml(IDX.S(), IDX.api, ncOpts),
    ].join('\n');
    const ncKeys = new Set([...ncHtml.matchAll(/data-s="([^"]+)"/g)].map(x => x[1]));
    const expected = [];
    for (const k of OLD_DRAWER_KEYS) {
        if (k.includes('feeds.schedule.${k}.')) for (const fk of Object.keys(IDX.S().feeds.schedule || {})) expected.push(k.replace('${k}', fk));
        else if (k === 'images.uses.${v}') for (const [uv] of IMG.IMAGE_USES) expected.push(`images.uses.${uv}`);
        else if (k === 'style.${k}') for (const sk of Object.keys(STYLE.STYLE_DIALS)) expected.push(`style.${sk}`);
        else expected.push(k);
    }
    assert.deepEqual(expected.filter(k => !ncKeys.has(k)), [], 'no-chat settings must expose all drawer data-s keys');
    for (const q of ['autoAcceptCast', 'automations.combine', 'memories.enabled', 'names.tellReal', 'npcs.promoteAfter']) {
        const hits = STUDIO.searchStudio(q, IDX.api, { hasChat: false });
        assert.ok(hits.some(h => h.path === q && h.hub === 'settings'), `no-chat searchStudio missing ${q}`);
    }
});

test('M7 (export), M8 (wipe), Core import, M9 (dirty/gdraft/onClosing), M10, M11, L2, L6, cleanup', async () => {
    resetSt();
    const m = makeChat();
    m.groups = [{ name: 'Roomies', members: ['alice', 'bob'] }];
    m.blocks = { stale_blk: { key: 'stale_blk' } };
    m.settingsOverride = {
        ai: { customKey: 'sk-secret', customUrl: 'https://priv.example', maxTokens: 1234 },
        vision: { check: { ok: false, why: 'sk-leak' } },
    };
    IDX.api.rawSettings().customLibrary = { characters: [{ id: 'base', name: 'Base' }], groups: [] };
    IDX.state.settingsScope = 'chat';

    // M8: wipeChatMemory calls resetChatTransientState and keeps other-chat undo
    const prevEpoch = IDX.state.chatEpoch;
    const prevAbort = IDX.state.chatAbort;
    IDX.state.generating.add('k1');
    IDX.state.newsBusy = true;
    IDX.state.backlogBusy = { alice: true };
    IDX.state.undo = [{ chatId: 'other-chat', label: 'keep' }, { chatId: 'chat-p4a2', label: 'drop' }];
    UI.wipeChatMemory(IDX.api);
    assert.ok(IDX.state.chatEpoch > prevEpoch);
    if (prevAbort) assert.equal(prevAbort.signal.aborted, true);
    assert.notEqual(IDX.state.chatAbort, prevAbort);
    assert.equal(IDX.state.generating.size, 0);
    assert.equal(IDX.state.newsBusy, false);
    assert.deepEqual(IDX.state.backlogBusy, {});
    assert.deepEqual(IDX.state.undo.map(x => x.chatId), ['other-chat']);

    // Recreate chat for openManager tests
    const m2 = makeChat();
    m2.groups = [{ name: 'Roomies', members: ['alice', 'bob'] }];
    m2.blocks = { stale_blk: { key: 'stale_blk' } };
    m2.settingsOverride = {
        ai: { customKey: 'sk-secret', customUrl: 'https://priv.example', maxTokens: 1234 },
        vision: { check: { ok: false, why: 'sk-leak' } },
    };
    m2.cast.ghost.bio = 'Actually Bob in disguise';
    IDX.state.settingsScope = 'chat';

    const createdInputs = [];
    let exportedBlob = null, stripCalledWith = null, uploadCalls = [];
    const origCreateUrl = URL.createObjectURL, origRevokeUrl = URL.revokeObjectURL, origSetTimeout = globalThis.setTimeout;
    URL.createObjectURL = b => { exportedBlob = b; return 'blob:test'; };
    URL.revokeObjectURL = () => {};
    docObj.createElement = tag => {
        const n = makeNode(tag);
        n.click = () => { if (n.tagName === 'INPUT') createdInputs.push(n); };
        return n;
    };
    const origWin = globalThis.window;
    const winListeners = new Map();
    globalThis.window = Object.assign(Object.create(origWin || {}), origWin || {}, {
        addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
        removeEventListener(t, fn) { winListeners.set(t, (winListeners.get(t) || []).filter(x => x !== fn)); },
    });
    const wrapApi = Object.assign(Object.create(IDX.api), IDX.api, {
        stripSettingsSecrets: ov => { stripCalledWith = ov; return IDX.api.stripSettingsSecrets(ov); },
        uploadPicture: async (file, opts) => { uploadCalls.push([file, opts]); },
        undoLast: () => { uploadCalls.push(['undo']); return true; },
    });
    const origRefresh = IDX.state.store.refresh;
    IDX.state.store.refresh = async () => {};
    await UI.initSettingsUi(wrapApi);

    let confirmAns = false;
    let popupDepth = 0;
    stCtx.callGenericPopup = async (arg, type, _v, opts) => {
        if (type === stCtx.POPUP_TYPE.CONFIRM) return confirmAns;
        popupDepth++;
        const root = arg;
        if (popupDepth === 2) {
            // Stacked Studio gets unique profile dropdown ID
            assert.notEqual(root.querySelector('[data-profile-sel="ai"]').id, 'phx_studio_profile');
            popupDepth--;
            return true;
        }
        assert.equal((winListeners.get('beforeunload') || []).length, 1);
        assert.equal(opts.onClosing(), true, 'clean onClosing returns true synchronously');

        // L6: cast-list scroll preserved across sel & charTab
        root.querySelector('.phx-cast-list').scrollTop = 140;
        await root.querySelector('[data-sel="bob"]').dispatch('click');
        assert.equal(root.querySelector('.phx-cast-list').scrollTop, 140);
        await root.querySelector('[data-ctab="people"]').dispatch('click');
        assert.equal(root.querySelector('.phx-cast-list').scrollTop, 140);

        // L6: search Escape clears hits and stops propagation
        const sInp = root.querySelector('[data-st-search]');
        sInp.value = 'temperature'; await sInp.dispatch('input');
        assert.equal(root.querySelector('[data-st-results]').hidden, false);
        let stopped = false;
        await sInp.dispatch('keydown', { key: 'Escape', stopPropagation: () => { stopped = true; } });
        assert.equal(stopped, true);
        assert.equal(root.querySelector('[data-st-results]').hidden, true);

        // L2: data-kv rejects non-allowlisted key and strips empty/proto keys
        await root.querySelector('[data-sel="alice"]').dispatch('click');
        const badKv = makeNode('textarea', { 'data-kv': 'bio' }); badKv.value = 'x = y';
        root.appendChild(badKv); await badKv.dispatch('change');
        assert.equal(m2.cast.alice.bio, 'private_bio_token_xyz');
        const okKv = makeNode('textarea', { 'data-kv': 'rel' }); okKv.value = '!!! = skip\nconstructor = bad\n__proto__ = bad\nprototype = bad\nbob = friend';
        root.appendChild(okKv); await okKv.dispatch('change');
        for (const bk of ['', 'constructor', 'prototype', '__proto__']) {
            assert.equal(Object.prototype.hasOwnProperty.call(m2.cast.alice.rel, bk), false, `rel must not contain ${bk}`);
        }
        assert.equal(m2.cast.alice.rel.bob, 'friend');

        // M10: data-up allowlist, owner snapshot, missing file, epoch guard
        const badUp = makeNode('button', { 'data-up': 'bio' });
        root.appendChild(badUp); await badUp.dispatch('click');
        assert.equal(createdInputs.length, 0);
        await root.querySelector('[data-ctab="phone"]').dispatch('click');
        await root.querySelector('[data-up="avatar"]').dispatch('click');
        const upInp = createdInputs[0];
        assert.ok(upInp);
        upInp.files = []; await upInp.onchange();
        assert.equal(uploadCalls.length, 0);
        await root.querySelector('[data-sel="bob"]').dispatch('click');
        upInp.files = [{ name: 'a.png' }]; await upInp.onchange();
        assert.equal(uploadCalls[0][1].owner, 'alice', 'data-up snapshots owner before file dialog');

        // M9: group draft cleared on confirmLeave; same-group click is no-op
        await root.querySelector('[data-sub="groups"]').dispatch('click');
        await root.querySelector('[data-gsel="Roomies"]').dispatch('click');
        const gName = root.querySelector('[data-g="name"]');
        gName.value = 'DirtyName'; await gName.dispatch('input');
        await root.querySelector('[data-mrm="bob"]').dispatch('click');
        confirmAns = false;
        await root.querySelector('[data-gsel="Roomies"]').dispatch('click');
        assert.equal(root.querySelectorAll('[data-mrm]').length, 1, 'same-group click keeps draft');
        assert.equal(await opts.onClosing(), false, 'dirty onClosing blocks when denied');
        confirmAns = true;
        await root.querySelector('[data-sub="cast"]').dispatch('click');
        await root.querySelector('[data-sub="groups"]').dispatch('click');
        assert.equal(root.querySelectorAll('[data-mrm]').length, 2, 'discarded gdraft must not resurrect');

        // Stacked Studio ID check
        stCtx.ConnectionManagerRequestService = { handleDropdown: () => {} };
        try { await UI.openManager(null, { tab: 'api' }); }
        finally { delete stCtx.ConnectionManagerRequestService; }

        // Library: export, castToLib, savelib, dirty guards, prune/data-lib/import preserve draft, data-libfile epoch
        await root.querySelector('[data-hub="settings"]').dispatch('click');
        await root.querySelector('[data-sub="library"]').dispatch('click');
        globalThis.setTimeout = () => 0;
        try { await root.querySelector('[data-act="export"]').dispatch('click'); }
        finally { globalThis.setTimeout = origSetTimeout; }
        assert.ok(stripCalledWith && stripCalledWith.vision, 'export passes settingsOverride to stripSettingsSecrets');
        const exp = JSON.parse(await exportedBlob.text());
        assert.equal(exp.settingsOverride.ai.customKey, undefined);
        assert.equal(exp.settingsOverride.ai.customUrl, undefined);
        assert.equal(exp.settingsOverride.ai.maxTokens, 1234);
        assert.equal(exp.settingsOverride.vision && exp.settingsOverride.vision.check, undefined);

        // M11: castToLib deep-clones in chat scope and strips hideFromMe mystery
        await root.querySelector('[data-act="castToLib"]').dispatch('click');
        assert.deepEqual(IDX.api.rawSettings().customLibrary.characters.map(c => c.id), ['base']);
        assert.deepEqual(IDX.api.rawSettings().customLibrary.groups, []);
        const libText = root.querySelector('[data-libjson]').value;
        assert.ok(!libText.includes('obsidian_harbor_syndicate_boss'));
        assert.ok(!libText.includes('Actually Bob in disguise'));

        // M11: savelib validates and strips __proto__
        for (const bad of ['[]', '{}', '{"characters":"no"}', '{"characters":[1]}']) {
            root.querySelector('[data-libjson]').value = bad;
            await root.querySelector('[data-act="savelib"]').dispatch('click');
        }
        root.querySelector('[data-libjson]').value = '{"__proto__":{"p":1},"characters":[{"id":"ok","name":"OK"}]}';
        await root.querySelector('[data-act="savelib"]').dispatch('click');
        assert.deepEqual(IDX.S().customLibrary.characters.map(c => c.id), ['ok']);
        assert.equal(Object.prototype.hasOwnProperty.call(IDX.S().customLibrary, '__proto__'), false);

        // M9: data-st-mode, data-st-undo, prune, data-lib, and Core import preserve/guard dirty library JSON
        const ta = root.querySelector('[data-libjson]');
        ta.value = '{"characters":[{"id":"draft"}]}'; await ta.dispatch('input');
        confirmAns = false;
        const wasSimple = root.classList.contains('is-simple-mode');
        await root.querySelector('[data-st-mode]').dispatch('click');
        assert.equal(root.classList.contains('is-simple-mode'), wasSimple);
        const undoBtn = root.querySelector('[data-st-undo]');
        if (undoBtn) {
            await undoBtn.dispatch('click');
            assert.ok(!uploadCalls.some(x => x[0] === 'undo'));
        }
        confirmAns = true;
        await root.querySelector('[data-act="prune"]').dispatch('click');
        assert.equal(root.querySelector('[data-libjson]').value, '{"characters":[{"id":"draft"}]}');
        const libSel = root.querySelector('[data-lib]');
        libSel.value = 'default'; await libSel.dispatch('change');
        assert.equal(root.querySelector('[data-libjson]').value, '{"characters":[{"id":"draft"}]}');

        const imp = root.querySelector('[data-import]');
        imp.files = [{ text: async () => JSON.stringify({
            chatId: 'old-chat',
            publicFeeds: { guild: [{ id: 'g1', title: 'Quest' }] },
            settingsOverride: { ai: { customKey: 'sk-bad' }, vision: { check: { why: 'bad' } } },
        }) }];
        await imp.dispatch('change');
        assert.equal(m2.chatId, 'chat-p4a2');
        assert.ok(m2.ancestorChatIds.includes('old-chat'));
        assert.equal(m2.publicFeeds.guild, undefined);
        assert.equal(m2.publicFeeds.jobs.length, 1);
        assert.equal(m2.settingsOverride.ai && m2.settingsOverride.ai.customKey, undefined);
        assert.equal(m2.settingsOverride.vision && m2.settingsOverride.vision.check, undefined);
        assert.equal(root.querySelector('[data-libjson]').value, '{"characters":[{"id":"draft"}]}');

        // M10: data-libfile aborts when chatEpoch changes during file.text()
        const lf = root.querySelector('[data-libfile]');
        lf.files = [{ text: async () => { IDX.state.chatEpoch++; return '{"characters":[{"id":"stale"}]}'; } }];
        await lf.dispatch('change');
        assert.ok(!(IDX.S().customLibrary.characters || []).some(c => c.id === 'stale'));
        popupDepth--;
        return true;
    };
    try {
        await UI.openManager('alice', { tab: 'cast' });
        assert.equal((winListeners.get('beforeunload') || []).length, 0, 'beforeunload removed on close');
    } finally {
        URL.createObjectURL = origCreateUrl;
        URL.revokeObjectURL = origRevokeUrl;
        globalThis.setTimeout = origSetTimeout;
        globalThis.window = origWin;
        IDX.state.store.refresh = origRefresh;
        await UI.initSettingsUi(IDX.api);
    }

    // L2: reviewFill sanitizes JSON and skips prototype keys
    resetSt(); makeChat();
    docObj.createElement = tag => makeNode(tag);
    let applied = null;
    stCtx.callGenericPopup = async () => true;
    await UIPROF.openFillPopup('alice', Object.assign(Object.create(IDX.api), IDX.api, {
        fillProfile: async () => ({ fields: JSON.parse('{"constructor":"x","outreach":{"__proto__":{"z":1},"every":5}}') }),
        applyProfile: (_id, vals) => { applied = vals; },
    }));
    assert.equal(Object.prototype.hasOwnProperty.call(applied, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(applied.outreach, '__proto__'), false);
    assert.equal(applied.outreach.every, 5);
});

test('M10 (plot/people), L1, L3, L6, L7, L8, N4, N6: rules, explainAutomation, budget, images, numeric restore, CSS', async () => {
    const s = resetSt();
    const m = makeChat();
    docObj.createElement = tag => makeNode(tag);

    // N4: Rewrite older chats hidden when hasPhone === false
    s.fillerMode = 'ai';
    assert.ok(UIPEOPLE.peopleSection(m.cast.alice, m, IDX.api).includes('data-pa="backlog"'));
    assert.ok(!UIPEOPLE.peopleSection(m.cast.ghost, m, IDX.api).includes('data-pa="backlog"'));

    // M10: ui-people guards (peopleChange, peopleClick, duplicatesClick)
    let merged = 0, backlogs = 0;
    const ppApi = Object.assign(Object.create(IDX.api), IDX.api, {
        mergeCharacters: async () => { merged++; },
        generateBacklog: async () => { backlogs++; },
    });
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return 'New Person'; };
    const pSel = makeNode('select', { 'data-pp': 'id', 'data-prev': 'bob' });
    pSel.value = '__new';
    await UIPEOPLE.peopleChange(pSel, m.cast.alice, IDX.state.memory, ppApi);
    assert.ok(!m.cast.new_person);
    const dupBtn = makeNode('button', { 'data-dup': 'merge', 'data-a': 'alice', 'data-b': 'bob' });
    await UIPEOPLE.duplicatesClick(dupBtn, IDX.state.memory, ppApi);
    assert.equal(merged, 0);
    const blBtn = makeNode('button', { 'data-pa': 'backlog' });
    await UIPEOPLE.peopleClick(blBtn, m.cast.alice, IDX.state.memory, ppApi);
    assert.equal(backlogs, 0);

    // M10 + L7: ui-plot caddel, undoac, outsend epoch guards + blank numeric restore
    m.cadences = [{ id: 'c1', space: 'news', who: 'any', every: 5, tokens: 600, enabled: true }];
    m.activityLog = [{ id: 'ac1', text: 'Shared' }];
    m.cast.alice.outreach = { enabled: true, every: 3 };
    m.events = [EVENTS.newEvent({ id: 'ev1', name: 'Ev1', enabled: true, mode: 'suggest', tokens: 800, contextMessages: 6 })];
    const plApi = Object.assign(Object.create(IDX.api), IDX.api, {
        cadenceList: () => m.cadences,
        undoActivity: async () => { IDX.state.chatEpoch++; m.activityLog = []; },
        sendOutreach: async () => { IDX.state.chatEpoch++; m.cast.alice.name = 'ShouldNotRedraw'; },
    });
    const plHost = makeNode('div');
    UIPLOT.renderEventsTab(plHost, plApi, { focusEvent: '__cadence' });
    const cfEv = plHost.querySelector('[data-cf="every"]');
    cfEv.value = ''; await cfEv.dispatch('change'); assert.equal(cfEv.value, '5');
    cfEv.value = ''; await cfEv.dispatch('focusout'); assert.equal(cfEv.value, '5');
    const autoMax = plHost.querySelector('[data-auto="combinedMax"]');
    const prevMax = autoMax.value;
    autoMax.value = ''; await autoMax.dispatch('change'); assert.equal(autoMax.value, prevMax);
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return true; };
    await plHost.querySelector('[data-ev="caddel"]').dispatch('click');
    assert.equal(m.cadences.length, 1, 'caddel aborts on chatEpoch change');

    const plHost2 = makeNode('div');
    UIPLOT.renderEventsTab(plHost2, plApi, { focusEvent: 'ev1' });
    const evTok = plHost2.querySelector('[data-e="tokens"]');
    evTok.value = ''; await evTok.dispatch('change'); assert.equal(evTok.value, '800');
    const evCtx = plHost2.querySelector('[data-e="contextMessages"]');
    evCtx.value = ''; await evCtx.dispatch('change'); assert.equal(m.events[0].contextMessages, undefined);
    const uaBtn = plHost2.querySelector('[data-ra="undoac"]');
    if (uaBtn) {
        const beforeHtml = plHost2.innerHTML;
        await uaBtn.dispatch('click');
        assert.equal(plHost2.innerHTML, beforeHtml);
    }
    const plHost3 = makeNode('div');
    UIPLOT.renderEventsTab(plHost3, plApi, { focusEvent: 'outreach:alice' });
    await plHost3.querySelector('[data-ev="outsend"]').dispatch('click');
    assert.ok(!plHost3.innerHTML.includes('ShouldNotRedraw'));
    m.cast.alice.name = 'Alice';

    // L1 + L7: standalone ui-rules does not restore r:* open state; restores blank data-r number
    m.rules = [
        IDX.api.newRule({ id: 'r1', name: 'R1', often: { mode: 'everyN', n: 4 } }),
        IDX.api.newRule({ id: 'r2', name: 'R2', often: { mode: 'everyN', n: 7 } }),
    ];
    const rHost = makeNode('div');
    const rUi = { openRule: 'r1' };
    UIRULES.renderRulesTab(rHost, IDX.api, rUi);
    const rn = rHost.querySelector('[data-r="often.n"]');
    rn.value = ''; await rn.dispatch('change'); assert.equal(rn.value, '4');
    const d2 = rHost.querySelector('details[data-rid="r2"]');
    d2.open = true; await d2.dispatch('toggle');
    assert.equal(rHost.querySelector('details[data-rid="r1"]').open, false, 'r1 must not be reopened by restoreUiState');
    assert.equal(rHost.querySelector('details[data-rid="r2"]').open, true);

    // L3: explainAutomation
    s.ai.enabled = false;
    s.ai.pauseBackground = true;
    const exSug = STUDIO.explainAutomation(Object.assign(Object.create(IDX.api), IDX.api, {
        dryRunAutomations: () => ({ events: [{ id: 'ev1', due: true, why: 'ready' }] }),
    }), 'event', 'ev1');
    assert.equal(exSug.ok, true, 'suggest-mode event does not require AI');
    s.ai.enabled = true; s.ai.pauseBackground = false;
    s.offscreenLife.enabled = true; m.offLifeLast = 0;
    m.deferred = [{ dedupeKey: 'offscreen-life:all', kind: 'offscreen-life' }];
    const exOl = STUDIO.explainAutomation(Object.assign(Object.create(IDX.api), IDX.api, { offscreenCandidates: () => ['bob'] }), 'offlife', '');
    assert.equal(exOl.deferred, true); assert.equal(exOl.ok, false);
    s.npcs.offscreen = 'on'; s.npcs.offscreenMax = 0; m.deferred = [];
    assert.equal(STUDIO.explainAutomation(IDX.api, 'offday', '').ok, false);
    s.npcs.offscreenMax = 3; m.feedsDoneDay = { __offscreen: 3 };
    assert.equal(STUDIO.explainAutomation(IDX.api, 'offday', '').ok, false);
    m.feedsDoneDay = { __offscreen: 2 }; m.deferred = [{ dedupeKey: 'offday:3', kind: 'offscreen' }];
    const exOd = STUDIO.explainAutomation(IDX.api, 'offday', '');
    assert.equal(exOd.deferred, true); assert.equal(exOd.ok, false);
    assert.equal(STUDIO.explainAutomation(IDX.api, 'bogus_kind', '').ok, false);

    // L6: resolveRoute cross-hub rawSub, focusPhoto resets filters, ui-budget costSub='log' + deferred scroll + confirms
    const cr = STUDIO.resolveRoute({ hub: 'cast', sub: 'timeline' }, { hasChat: true });
    assert.equal(cr.hub, 'cast'); assert.equal(cr.arcSub, undefined);
    const cr2 = STUDIO.resolveRoute({ hub: 'cast', sub: 'inspect' }, { hasChat: true });
    assert.equal(cr2.costSub, undefined);

    const focusItem = { key: 'k1', id: 'pic1', owner: 'alice', kind: 'photo', role: 'photo', desc: 'Harbor', file: 'alice__harbor.png', url: '/user/images/h.png', src: 'phonesim', named: true };
    IDX.state.media.items = [focusItem];
    IDX.state.media.byKey = new Map([['k1', focusItem]]);
    IDX.state.media.scannedAt = Date.now();
    const imgUi = { pf: { q: 'old', kind: 'avatar', ev: 'ev1', show: 'unused' }, focusPhoto: 'k1' };
    UIIMG.renderImagesTab(makeNode('div'), IDX.api, imgUi);
    assert.deepEqual([imgUi.pf.q, imgUi.pf.kind, imgUi.pf.ev, imgUi.pf.show], ['pic1', '', '', 'all']);
    IDX.state.media.items = [];

    let usageResets = 0, qClears = 0;
    const ccApi = Object.assign(Object.create(IDX.api), IDX.api, {
        resetUsage: () => { usageResets++; },
        clearDeferred: () => { qClears++; m.deferred = []; },
        deferredQueue: () => m.deferred,
    });
    const ccHost = makeNode('div'); ccHost.isConnected = false;
    const ccUi = { costSub: 'log' };
    UIBUD.renderCostCenterTab(ccHost, ccApi, ccUi);
    assert.equal(ccUi.costSub, 'overview');
    const logEl = ccHost.querySelector('[data-cc-log]');
    if (logEl) {
        assert.equal(logEl.scrolled, undefined, 'scroll deferred while detached');
        ccHost.isConnected = true;
        await new Promise(r => setTimeout(r, 10));
        assert.equal(logEl.scrolled, true);
    }
    const ccNum = ccHost.querySelector('input[type="number"][data-cc-set]');
    if (ccNum) {
        const prev = ccNum.value;
        ccNum.value = ''; await ccNum.dispatch('change'); assert.equal(ccNum.value, prev);
    }
    stCtx.callGenericPopup = async () => false;
    await ccHost.querySelector('[data-cc="reset-usage"]').dispatch('click');
    assert.equal(usageResets, 0);
    await ccHost.querySelector('[data-cc-sub="queue"]').dispatch('click');
    await ccHost.querySelector('[data-cc="clear-q"]').dispatch('click');
    assert.equal(qClears, 0);

    // L7: ui-copilot, ui-web, ui-profiles, ui-state numeric restore
    const copHost = makeNode('div');
    UICOP.renderCopilotTab(copHost, IDX.api, {});
    const copN = copHost.querySelector('[data-dc="copilot.every"]');
    const copPrev = copN.value;
    copN.value = ''; await copN.dispatch('change'); assert.equal(copN.value, copPrev);
    copN.value = ''; await copN.dispatch('focusout'); assert.equal(copN.value, copPrev);

    const webHost = makeNode('div');
    UIWEB.renderWebTab(webHost, IDX.api, {});
    const webN = webHost.querySelector('input[type="number"][data-wsetting]');
    assert.ok(webN);
    const webPrev = webN.value;
    webN.value = ''; await webN.dispatch('change'); assert.equal(webN.value, webPrev);

    const memN = makeNode('input', { type: 'number', 'data-mem': 'tokens', value: '' });
    assert.equal(UIPROF.profileChange(memN, m.cast.bob, IDX.state.memory, IDX.api), false);
    assert.equal(memN.value, '400');
    const myN = makeNode('input', { type: 'number', 'data-my': 'every', value: '' });
    assert.equal(UIPROF.profileChange(myN, m.cast.bob, IDX.state.memory, IDX.api), false);
    assert.equal(m.cast.bob.mystery, undefined, 'blank data-my must not create c.mystery');

    m.inventory = { alice: [{ name: 'Key', n: 3, emoji: '🔑' }] };
    const stHost = makeNode('div');
    STATEUI.renderStateTab(stHost, IDX.api, {});
    const invN = stHost.querySelector('[data-inv-row="alice"][data-i="0"] [data-invf="n"]');
    invN.value = ''; await invN.dispatch('change'); assert.equal(invN.value, '3');
    invN.value = ''; await invN.dispatch('focusout'); assert.equal(invN.value, '3');

    // L8 & N6: style.css invariants
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    assert.ok(!/\.phx-pov\b/.test(css));
    assert.match(css, /\.phx-st-pov\b/);
    assert.match(css, /\.phx-hub-badge\{[^}]*background:#b45309/);
    assert.match(css, /\.phx-sw-sh-open b\{[^}]*background:#0369a1/);
    assert.match(css, /\.phx-tip-pop\{[^}]*backdrop-filter:blur\(14px\)/);
    assert.match(css, /\.phx-st-results\{[^}]*backdrop-filter:blur\(14px\)/);
    assert.match(css, /\.phx-bud-track\{[^}]*width:max-content/);
    assert.match(css, /\.phx-lib-pane/);
    assert.match(css, /\.phx-prow\.is-net>span:empty\{display:none\}/);
    assert.match(css, /@media \(max-width:800px\)\{\.phx-cast-list\{max-height:35vh\}\.phx-cast-edit\{max-height:none;overflow-y:visible\}\}/);
});

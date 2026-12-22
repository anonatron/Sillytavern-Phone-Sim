// Minimal SillyTavern + DOM stub for running Phone Sim modules in node:test.
export function installStMock() {
    const winListeners = new Map();
    const docListeners = new Map();
    const elements = new Map();
    const prompts = new Map();
    const toasts = [];
    const events = new Map();
    let fetchImpl = async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() });

    const makeEl = (tag = 'div') => ({
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        innerHTML: '',
        textContent: '',
        hidden: false,
        srcdoc: '',
        dataset: {},
        style: { setProperty() {}, removeProperty() {} },
        classList: {
            _s: new Set(),
            add(c) { this._s.add(c); },
            remove(c) { this._s.delete(c); },
            toggle(c, on) { if (on === undefined) on = !this._s.has(c); if (on) this._s.add(c); else this._s.delete(c); return on; },
            contains(c) { return this._s.has(c); },
        },
        children: [],
        appendChild(ch) { this.children.push(ch); return ch; },
        remove() {},
        setAttribute() {},
        getAttribute() { return null; },
        addEventListener() {},
        removeEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        closest() { return null; },
        matches() { return false; },
    });

    const stCtx = {
        extensionSettings: {},
        chatMetadata: {},
        chat: [],
        characters: [],
        characterId: 0,
        groups: [],
        groupId: '',
        name1: 'Alex',
        name2: 'Story',
        POPUP_TYPE: { TEXT: 1, CONFIRM: 2, INPUT: 3 },
        extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
        extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
        eventTypes: {
            APP_READY: 'app_ready',
            CHAT_CHANGED: 'chat_changed',
            MESSAGE_RECEIVED: 'message_received',
            MESSAGE_EDITED: 'message_edited',
            MESSAGE_SWIPED: 'message_swiped',
            MESSAGE_UPDATED: 'message_updated',
            MESSAGE_DELETED: 'message_deleted',
            GENERATION_AFTER_COMMANDS: 'generation_after_commands',
            GENERATION_STOPPED: 'generation_stopped',
            WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded',
        },
        eventSource: {
            on(ev, fn) { if (!events.has(ev)) events.set(ev, []); events.get(ev).push(fn); },
            removeListener(ev, fn) { if (events.has(ev)) events.set(ev, events.get(ev).filter(x => x !== fn)); },
            emit(ev, ...args) { return Promise.all((events.get(ev) || []).slice().map(fn => fn(...args))); },
        },
        _chatId: 'test-chat-1',
        _saves: 0,
        getCurrentChatId() { return this._chatId; },
        getRequestHeaders() { return { 'Content-Type': 'application/json' }; },
        saveSettingsDebounced() { this._saves++; },
        saveMetadata: async () => {},
        saveMetadataDebounced() {},
        setExtensionPrompt(key, text, pos, depth, scan, role) { prompts.set(key, { key, text, pos, depth, scan, role }); },
        callGenericPopup: async () => true,
        generateRaw: async () => '{}',
        ChatCompletionService: { processRequest: async () => ({ choices: [{ message: { content: '{}' } }] }) },
        ConnectionManagerRequestService: { sendRequest: async () => ({ content: '{}' }) },
        getWorldInfoNames: () => [],
        loadWorldInfo: async () => null,
        saveWorldInfo: async () => {},
        updateWorldInfoList: async () => {},
        getCharacterCardFields: () => ({ description: '', personality: '', scenario: '' }),
        registerSlashCommand() {},
        SlashCommandParser: { commands: {}, addCommandObject() {} },
    };

    const windowObj = {
        addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
        removeEventListener(type, fn) { winListeners.set(type, (winListeners.get(type) || []).filter(x => x !== fn)); },
        dispatch(type, ev) { for (const fn of winListeners.get(type) || []) fn(ev); },
        location: { origin: 'http://127.0.0.1:8000', href: 'http://127.0.0.1:8000/' },
    };

    const docObj = {
        baseURI: 'http://127.0.0.1:8000/',
        body: makeEl('body'),
        createElement: makeEl,
        getElementById(id) { return elements.get('#' + id) || null; },
        querySelector(sel) { return elements.get(sel) || null; },
        querySelectorAll() { return []; },
        addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
        removeEventListener(type, fn) { docListeners.set(type, (docListeners.get(type) || []).filter(x => x !== fn)); },
    };

    const store = new Map();
    const readyCallbacks = [];
    const jq = fn => { if (typeof fn === 'function') readyCallbacks.push(fn); return { append() {}, on() {}, find() { return this; } }; };

    globalThis.window = windowObj;
    globalThis.document = docObj;
    globalThis.location = windowObj.location;
    globalThis.getComputedStyle = () => ({ backgroundImage: '' });
    globalThis.jQuery = jq;
    globalThis.$ = jq;
    globalThis.SillyTavern = { getContext: () => stCtx };
    globalThis.toastr = {
        info: (msg, title) => { toasts.push({ level: 'info', msg, title }); return {}; },
        success: (msg, title) => { toasts.push({ level: 'success', msg, title }); return {}; },
        warning: (msg, title) => { toasts.push({ level: 'warning', msg, title }); return {}; },
        error: (msg, title) => { toasts.push({ level: 'error', msg, title }); return {}; },
        clear: () => {},
    };
    globalThis.localStorage = {
        getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k),
        clear: () => store.clear(),
    };
    globalThis.fetch = (url, init) => fetchImpl(url, init);
    if (typeof globalThis.FileReader === 'undefined') {
        globalThis.FileReader = class FileReader {
            readAsDataURL(blob) {
                Promise.resolve(blob.arrayBuffer()).then(buf => {
                    const b64 = Buffer.from(buf).toString('base64');
                    this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
                    if (this.onload) this.onload();
                    if (this.onloadend) this.onloadend();
                }, err => { if (this.onerror) this.onerror(err); });
            }
        };
    }

    return {
        stCtx, windowObj, docObj, elements, prompts, toasts, events, readyCallbacks, makeEl,
        setFetch(fn) { fetchImpl = fn; },
    };
}

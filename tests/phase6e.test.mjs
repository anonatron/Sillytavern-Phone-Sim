import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, toasts, elements, events, readyCallbacks, makeEl, setFetch } = mock;

const IDX = await import('../index.js');
const OB = await import('../src/onboarding.js');
const V = await import('../src/vault.js');
const SC = await import('../src/series-carry.js');
const AM = await import('../src/asset-manifest.js');
const MEM = await import('../src/memory.js');
const PI = await import('../src/phone-interactions.js');
const PEA = await import('../src/phone-extra-apps.js');
const PT = await import('../src/phone-theme.js');
const ARCS = await import('../src/arcs.js');
const { MediaLibrary } = await import('../src/media.js');

const origMemOpen = IDX.state.memory.open.bind(IDX.state.memory);
const origMemSave = IDX.state.memory.save.bind(IDX.state.memory);
const origEventTypes = Object.assign({}, stCtx.eventTypes);
const origGetRequestHeaders = stCtx.getRequestHeaders;
const defaultFetch = async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() });

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

function makeDisk() {
    const files = new Map();
    const writes = [];
    let chatsHandler = async () => ({ ok: true, status: 200, json: async () => [] });
    let onRead = null;
    const putJson = (name, obj, extra = {}) => {
        const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
        files.set(name, { text, ...extra });
    };
    const putRaw = (name, handler) => files.set(name, { handler });
    const install = () => {
        setFetch(async (url, init = {}) => {
            const u = String(url);
            if (u === '/api/characters/chats') {
                return chatsHandler(url, init);
            }
            if (u.startsWith('/api/files/upload') || u.startsWith('/api/files/delete') || u.startsWith('/api/images/upload') || u.startsWith('/api/images/delete')) {
                writes.push({ url: u, init });
                return { ok: true, status: 200, json: async () => ({}) };
            }
            if (u.startsWith('/api/images/list') || u.startsWith('/api/images/folders')) {
                return { ok: true, status: 200, json: async () => [] };
            }
            const m = /^\/user\/files\/([^?]+)/.exec(u);
            if (m) {
                const name = decodeURIComponent(m[1]);
                if (onRead) await onRead(name, init);
                const entry = files.get(name);
                if (!entry) return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
                if (entry.handler) return entry.handler(name, init);
                const headers = entry.headers || { get: k => (k.toLowerCase() === 'content-length' && entry.contentLength != null ? String(entry.contentLength) : null) };
                if (entry.jsonOnly) {
                    return { ok: true, status: 200, headers, json: async () => entry.obj };
                }
                return {
                    ok: true,
                    status: 200,
                    headers,
                    text: async () => entry.text,
                    json: async () => JSON.parse(entry.text),
                };
            }
            return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
        });
    };
    return {
        files,
        writes,
        putJson,
        putRaw,
        setChats(fn) { chatsHandler = fn; },
        setOnRead(fn) { onRead = fn; },
        install,
    };
}

function resetEnv({ chatId = 'cur-chat', fresh = true, disk = null } = {}) {
    OB.resetOnboardingRuntime({ clearOpeners: true });
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    IDX.state.memory.open = origMemOpen;
    IDX.state.memory.save = origMemSave;

    let aiCalls = 0;
    let settingSaves = 0;
    let memSaves = 0;
    let popups = 0;

    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx._chatId = chatId;
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png', description: 'Detective.', data: { extensions: {} } }];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx.name1 = 'Alex';
    stCtx.name2 = 'Maya';
    stCtx.getCharacterCardFields = () => ({ description: '', personality: '', scenario: '' });
    stCtx.loadWorldInfo = async () => null;
    stCtx.setExtensionPrompt = () => {};
    stCtx.saveSettingsDebounced = () => { settingSaves++; };
    stCtx.callGenericPopup = async () => { popups++; return false; };
    stCtx.generateRaw = async () => { aiCalls++; throw new Error('Unexpected AI call'); };
    stCtx.ChatCompletionService = { processRequest: async () => { aiCalls++; throw new Error('Unexpected AI call'); } };
    stCtx.ConnectionManagerRequestService = { sendRequest: async () => { aiCalls++; throw new Error('Unexpected AI call'); } };
    toasts.length = 0;
    elements.clear();

    const d = disk || makeDisk();
    d.install();

    IDX.resetChatTransientState();
    IDX.state.undo = [];
    IDX.state.store.setChat('cur-key', 'store-cur');
    IDX.state.media = new MediaLibrary();
    IDX.state.media.store = { items: {}, files: {}, redirects: {}, aliases: {}, tidied: {}, registry: {} };
    IDX.state.media.storeLoaded = true;
    IDX.state.mediaReady = true;

    const s = IDX.S();
    s.enabled = true;
    s.photos.autoScan = false;
    s.integrations.bunnymo.autoAttach = false;
    s.popout.open = false;
    settingSaves = 0;

    const m = fresh ? MEM.emptyMemory(chatId) : null;
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = chatId;
    IDX.state.memory.save = () => { memSaves++; };
    IDX.state.memory.librarySeed = id => (IDX.library().characters || []).find(c => c.id === id) || null;
    if (m) IDX.rebuildEngine();

    return {
        m,
        s,
        disk: d,
        getAiCalls: () => aiCalls,
        getSettingSaves: () => settingSaves,
        getMemSaves: () => memSaves,
        getPopups: () => popups,
    };
}

function makeRichSibling(chatId = 'sib-1', { secret = 'sk-live-secret9876543210abcdef', rawSecret = 'rawkey-9988776655443322' } = {}) {
    const packId = PT.THEME_PACK_IDS[0];
    const sib = MEM.emptyMemory(chatId);
    sib.updated = 1_750_000_000_000;
    sib.newChatPrompted = true;
    sib.turn = 42;
    sib.memCursor = 99;
    sib.clock = { day: 47, date: '2029-11-05', time: '23:15', updated: 123 };
    sib.blocks = { 'b1': { key: 'b1', script: '[[PHONE:maya]] old msg' } };
    sib.backlog = { maya: ['old backlog'] };
    sib.settingsOverride = {
        style: { perspective: 'thirdLimited', narrator: 'unreliable', strictPov: true },
        weather: { units: 'F', climate: 'coastal' },
        ai: { maxTokens: 2200, customKey: secret, customUrl: 'https://evil.example/v1' },
        onboarding: { welcomeSeen: true, newChatPrompt: false },
    };
    sib.phoneTheme = { pack: packId, carrier: 'AetherTel' };
    sib.phoneThemes = { maya: { carrier: 'MayaTel' } };
    sib.appSkins = { chats: { label: 'Cipher' } };
    sib.homeLayouts = { maya: { dock: ['chats', 'mail'] } };
    sib.deviceState = { maya: { battery: 77, passcode: '1234', lockedApps: ['notes'] } };
    sib.worldDesign = { era: 'neo-noir', palette: { primary: '#112233', accent: '#44aaff' } };
    sib.optInApps = { wallet: true, maps: false };
    sib.phoneOptInApps = { maya: { music: true } };
    sib.world = { networkName: 'AetherNet' };
    sib.worldSheet = {
        sections: {
            setting: { text: 'Rain-soaked harbor city.', hidden: false, locked: false, uses: ['texts'] },
            offlimits: { text: 'HIDDEN_OFFLIMITS_TEXT_999', hidden: true, locked: false, uses: ['texts'] },
        },
    };
    sib.forumBoards = [{ id: 'fb1', name: 'Harbor Talk', desc: 'Docks' }];
    sib.weather = {
        climate: 'coastal',
        customConditions: [{ id: 'neon_fog', label: 'Neon fog', icon: '🌫️' }],
        days: { '2029-11-05': { cond: 'rain', hi: 55, lo: 45, src: 'model' } },
    };
    sib.hotlines = [
        { id: 'hl1', number: '555-0100', name: 'Harbor Tip', prompt: 'SECRET_HOTLINE_PROMPT_111', dialedBy: ['maya'], dialedCount: 4 },
        { id: 'hl2', number: '555-0199', name: 'Ghost Line', prompt: 'SECRET_HOTLINE_PROMPT_222', hideFromMe: true },
    ];
    sib.quests = [ARCS.normalizeArc({ id: 'q1', name: 'Vault', premise: 'ARC_PREMISE_SPOILER_777', locked: true, hideFromMe: true, status: 'active' })];
    sib.clues = [{ id: 'cl1', title: 'CLUE_SPOILER_888', ownerId: 'maya', status: 'open' }];
    sib.burners = [{ id: 'bn1', ownerId: 'maya', number: '555-9999', handle: 'BURNER_SPOILER_666', active: true }];
    sib.cast = {
        maya: {
            id: 'maya',
            name: 'MayaLinVisibleName',
            kind: 'character',
            hasPhone: true,
            texting: `clipped lowercase ${rawSecret.slice(0, 8)}<think>x</think>${rawSecret.slice(8)}`,
            narrative: { enabled: true, voice: 'Dry alto', proseStyle: 'Crisp noir sentences' },
            secret: { names: ['SECRET_REAL_NAME_555'], knownBy: [], revealed: false },
        },
        phantom: {
            id: 'phantom',
            name: 'HIDDEN_PHANTOM_NAME_444',
            kind: 'mystery',
            hideFromMe: true,
            mystery: {
                hideFromMe: true,
                revealed: false,
                truth: 'HIDE_FROM_ME_BODY_333',
                motive: 'MYSTERY_MOTIVE_334',
                endgame: 'MYSTERY_ENDGAME_335',
                knows: 'MYSTERY_KNOWS_337',
                nextHint: 'MYSTERY_HINT_336',
            },
            narrative: { enabled: true, voice: 'HIDDEN_VOICE_222' },
        },
        pendingnpc: {
            id: 'pendingnpc',
            name: 'PendingPerson',
            kind: 'character',
            pending: true,
        },
    };
    AM.ensureCastUids(sib);
    sib.currentPov = 'maya';
    sib.povLocked = true;
    sib.groups = [{ name: 'Precinct', members: ['maya'] }];
    sib.networks = [{ id: 'net1', name: 'Harbor Watch', type: 'org' }];
    sib.appProfiles = {
        'x-ledger': {
            id: 'x-ledger',
            label: 'Ledger',
            source: 'custom',
            html: '<div>Ledger UI</div>',
            css: 'div{color:#fff}',
            js: 'console.log("ok");',
            permissions: { ai: 'allow', wallet: 'allow', notify: 'allow' },
            limits: { maxTokensPerCall: 1000, requireUserGesture: false, allowedFlags: ['flag_a'] },
        },
        chats: { label: 'Cipher', about: 'Encrypted' },
    };
    sib.phones = {
        maya: {
            apps: [{ id: 'scanner', label: 'Scanner', html: '<p>Scan</p>', css: '', js: '' }],
            feeds: { news: [{ id: 'n1', title: 'Old sibling news' }] },
            appState: { scanner: { last: 'old' } },
        },
    };
    sib.appCadence = [
        { id: 'cad1', app: 'x-ledger', every: 5, enabled: true, last: 50, lastDay: 30, runs: 9, state: { runs: 9, lastTurn: 40 } },
        {
            id: 'cad-sub', app: 'x-ledger', every: 2, enabled: true, paused: false,
            isSubscription: true, source: { appId: 'x-ledger' },
            last: 40, lastDay: 20, runs: 4,
            triggers: [{ id: 'ct1', type: 'every', n: 2, fired: true, firedAt: 99, count: 3 }],
        },
    ];
    sib.appFlags = { 'app:x-ledger:mode': 'dark', global_flag: 'yes', 'fired:e1': true };
    sib.rules = [
        {
            id: 'r1',
            name: 'Welcome ping',
            enabled: true,
            often: { mode: 'once', n: 1 },
            then: { action: 'notify', text: `Ping ${secret.slice(0, 10)}<think>hide</think>${secret.slice(10)} and ${rawSecret}` },
            fired: true,
            firedAt: 12345,
            lastTurn: 19,
            count: 7,
            fromTurn: 2,
            stageTurn: 3,
            cooldown: 4,
            state: { runs: 3, lastTurn: 19, day: 5, today: 2, lastAt: 99999, delayedUntil: 25 },
            triggers: [{ id: 't1', type: 'every', n: 3, lastTurn: 10, count: 4, fromTurn: 1 }],
        },
        {
            id: 'r-app',
            name: 'App rule',
            enabled: true,
            source: { appId: 'x-ledger', owner: 'maya' },
            then: { action: 'notify', text: 'App ping' },
            state: { runs: 1, lastTurn: 8, day: 1, today: 1, delayedUntil: null },
        },
    ];
    sib.events = [
        {
            id: 'e1',
            name: 'First storm',
            enabled: false,
            recurring: false,
            runs: 2,
            cooldownTurns: 6,
            prompt: `RULE_EVENT_PROMPT_000 ${rawSecret.slice(0, 7)}<think>z</think>${rawSecret.slice(7)}`,
            fired: true,
            firedAt: 777,
            count: 2,
            fromTurn: 4,
            stageTurn: 5,
            cooldown: 9,
            state: { bonus: 30, lastTurn: 12, lastAt: 888, lastStoryMin: 120, nextDue: 20, armedTurn: 15, delayedUntil: 18, level: 2 },
        },
        {
            id: 'e-hidden',
            name: 'Hidden app event',
            enabled: true,
            hideFromMe: true,
            source: { appId: 'x-ledger' },
            prompt: 'HIDDEN_EVENT_PROMPT_001',
        },
    ];
    return sib;
}

afterEach(() => {
    OB.resetOnboardingRuntime({ clearOpeners: true });
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    IDX.state.memory.open = origMemOpen;
    IDX.state.memory.save = origMemSave;
    IDX.state.settingsScope = 'global';
    stCtx.eventTypes = Object.assign({}, origEventTypes);
    stCtx.getRequestHeaders = origGetRequestHeaders;
    setFetch(defaultFetch);
    elements.clear();
});

/* ------------------------------------------------------------------ 1. Settings & Global-Only */

test('P6E.1 [1]: settings defaults, strict normalization, global-only semantics, flags & series-carry', () => {
    const env = resetEnv();
    assert.equal(OB.ONBOARDING_VERSION, 1);
    assert.ok(Object.isFrozen(OB.DEFAULT_ONBOARDING));
    assert.deepEqual(OB.DEFAULT_ONBOARDING, { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.deepEqual(IDX.api.DEFAULTS.onboarding, { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.notEqual(OB.defaultOnboardingSettings(), OB.DEFAULT_ONBOARDING);

    // normalizeOnboardingSettings strict guards (incl. 'false' never coercing to true)
    assert.deepEqual(OB.normalizeOnboardingSettings(null), { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.deepEqual(OB.normalizeOnboardingSettings([]), { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.deepEqual(OB.normalizeOnboardingSettings('bad'), { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.deepEqual(OB.normalizeOnboardingSettings({}), { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: 'false' }).newChatPrompt, false);
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: 'true' }).newChatPrompt, false);
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: null }).newChatPrompt, false);
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: 0 }).newChatPrompt, false);
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: false }).newChatPrompt, false);
    assert.equal(OB.normalizeOnboardingSettings({ newChatPrompt: true }).newChatPrompt, true);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeSeen: 'true' }).welcomeSeen, false);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeSeen: 1 }).welcomeSeen, false);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeSeen: true }).welcomeSeen, true);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: NaN }).welcomeVersion, 0);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: Infinity }).welcomeVersion, 0);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: -3 }).welcomeVersion, 0);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: '2' }).welcomeVersion, 0);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: 3.9 }).welcomeVersion, 3);
    assert.equal(OB.normalizeOnboardingSettings({ welcomeVersion: 999_999_999 }).welcomeVersion, OB.MAX_WELCOME_VERSION);

    // S() migration replaces non-plain s.onboarding
    for (const bad of [null, 'oops', false, [1, 2], 42]) {
        stCtx.extensionSettings = { phone_sim: { onboarding: bad } };
        const sv = IDX.S();
        assert.deepEqual(sv.onboarding, { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
        assert.deepEqual(IDX.rawSettings().onboarding, { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: true });
    }

    // Global-only semantics
    const m = env.m;
    const savesBefore = env.getMemSaves();
    IDX.ovSet(['onboarding', 'newChatPrompt'], false);
    IDX.ovSet(['onboarding'], { welcomeSeen: true, welcomeVersion: 5, newChatPrompt: false });
    assert.equal(m.settingsOverride, undefined);
    assert.equal(env.getMemSaves(), savesBefore);
    assert.equal(IDX.isOverridden('onboarding'), false);
    assert.equal(IDX.isOverridden('onboarding.newChatPrompt'), false);

    // Even if manually injected into m.settingsOverride, S().onboarding ignores it and overrideCount skips it
    m.settingsOverride = { onboarding: { welcomeSeen: true, newChatPrompt: false }, weather: { units: 'F' } };
    assert.equal(IDX.overrideCount(), 1);
    assert.equal(IDX.S().onboarding.welcomeSeen, false);
    assert.equal(IDX.S().onboarding.newChatPrompt, true);
    assert.equal(IDX.isOverridden('onboarding.newChatPrompt'), false);

    // Writing via S().onboarding in chat scope writes straight to rawSettings()
    IDX.state.settingsScope = 'chat';
    IDX.S().onboarding.newChatPrompt = false;
    assert.equal(IDX.rawSettings().onboarding.newChatPrompt, false);
    IDX.S().onboarding = { welcomeSeen: true, welcomeVersion: 2, newChatPrompt: true };
    assert.deepEqual(IDX.rawSettings().onboarding, { welcomeSeen: true, welcomeVersion: 2, newChatPrompt: true });
    assert.equal(m.settingsOverride.onboarding.newChatPrompt, false); // untouched, not written to override
    IDX.state.settingsScope = 'global';

    // stripSettingsSecrets remains untouched (onboarding is global-only, not a secret)
    assert.deepEqual(IDX.stripSettingsSecrets({ onboarding: { newChatPrompt: false }, ai: { customKey: 'x' } }), {
        onboarding: { newChatPrompt: false },
        ai: {},
    });

    // migrateImportedMemory strips onboarding from imported.settingsOverride
    const target = MEM.emptyMemory('imp-target');
    IDX.migrateImportedMemory({
        chatId: 'old',
        settingsOverride: { onboarding: { welcomeSeen: true, newChatPrompt: false }, weather: { units: 'F' }, ai: { customKey: 'sk-x' } },
    }, target, { skipStateReset: true });
    assert.deepEqual(target.settingsOverride, { weather: { units: 'F' }, ai: {} });

    // markWelcomeSeen
    IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
    const s0 = env.getSettingSaves();
    const mw1 = IDX.markWelcomeSeen();
    assert.deepEqual(mw1, { ok: true, changed: true, onboarding: { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true } });
    assert.equal(env.getSettingSaves(), s0 + 1);
    const mw2 = IDX.markWelcomeSeen({ version: 1 });
    assert.equal(mw2.changed, false);
    assert.equal(env.getSettingSaves(), s0 + 1);
    const mw3 = IDX.markWelcomeSeen({ version: 4 });
    assert.equal(mw3.changed, true);
    assert.equal(mw3.onboarding.welcomeVersion, 4);
    const mw4 = IDX.markWelcomeSeen({ version: 2 });
    assert.equal(mw4.changed, false);
    assert.equal(mw4.onboarding.welcomeVersion, 4);

    // setOnboardingSettings (allowlist + strict type rejection, even in chat scope)
    IDX.state.settingsScope = 'chat';
    assert.equal(IDX.setOnboardingSettings({ newChatPrompt: 'false' }).ok, false);
    assert.equal(IDX.setOnboardingSettings({ welcomeSeen: 1 }).ok, false);
    assert.equal(IDX.setOnboardingSettings({ welcomeVersion: -1 }).ok, false);
    assert.equal(IDX.setOnboardingSettings(null).ok, false);
    const so = IDX.setOnboardingSettings({ newChatPrompt: false, welcomeVersion: 2.7, extra: 'ignored', constructor: 'bad' });
    assert.equal(so.ok, true);
    assert.equal(so.changed, true);
    assert.deepEqual(IDX.rawSettings().onboarding, { welcomeSeen: true, welcomeVersion: 2, newChatPrompt: false });
    assert.equal(Object.prototype.hasOwnProperty.call(IDX.rawSettings().onboarding, 'extra'), false);
    IDX.state.settingsScope = 'global';

    // markNewChatPrompted + isMeaningfulMemory stays false
    const freshM = MEM.emptyMemory('fresh-flag');
    IDX.state.memory.mem = freshM;
    IDX.state.memory.chatId = 'fresh-flag';
    assert.equal(AM.isMeaningfulMemory(freshM), false);
    assert.equal(IDX.markNewChatPrompted({ chatEpoch: IDX.state.chatEpoch + 1 }).aborted, true);
    assert.equal(IDX.markNewChatPrompted({ chatId: 'wrong-chat' }).aborted, true);
    const ms0 = env.getMemSaves();
    const mp = IDX.markNewChatPrompted({ chatId: 'fresh-flag', chatEpoch: IDX.state.chatEpoch });
    assert.equal(mp.ok, true);
    assert.equal(mp.changed, true);
    assert.equal(freshM.newChatPrompted, true);
    assert.equal(env.getMemSaves(), ms0 + 1);
    assert.equal(AM.isMeaningfulMemory(freshM), false);
    assert.equal(IDX.markNewChatPrompted({ value: false }).newChatPrompted, false);

    // series-carry EPHEMERAL_MEMORY_KEYS & never copies newChatPrompted
    assert.ok(SC.EPHEMERAL_MEMORY_KEYS.includes('newChatPrompted'));
    const src = MEM.emptyMemory('book-1');
    src.newChatPrompted = true;
    src.world = { networkName: 'Net1' };
    const snap = SC.exportSeriesSnapshot({ m: src });
    assert.equal(JSON.stringify(snap).includes('newChatPrompted'), false);
    const tampered = JSON.parse(JSON.stringify(snap));
    tampered.newChatPrompted = true;
    tampered.data.newChatPrompted = true;
    const dstMerge = MEM.emptyMemory('book-2m');
    assert.equal(SC.applySeriesSnapshot(dstMerge, tampered, { mode: 'merge' }).ok, true);
    assert.equal(dstMerge.newChatPrompted, undefined);
    const dstMergeKeep = MEM.emptyMemory('book-2mk');
    dstMergeKeep.newChatPrompted = true;
    assert.equal(SC.applySeriesSnapshot(dstMergeKeep, tampered, { mode: 'merge' }).ok, true);
    assert.equal(dstMergeKeep.newChatPrompted, true);
    const dstRep = MEM.emptyMemory('book-2r');
    dstRep.newChatPrompted = true;
    assert.equal(SC.applySeriesSnapshot(dstRep, tampered, { mode: 'replace' }).ok, true);
    assert.equal(dstRep.newChatPrompted, undefined);
});

/* ------------------------------------------------------------------ 2. Openers, Triggers & Queue */

test('P6E.1 [2]: opener registration, non-blocking triggers, CHAT_CREATED orderings & serialized queue', async () => {
    const env = resetEnv({ chatId: 'chat-a' });
    const calls = [];

    // no-opener when unregistered
    assert.deepEqual(await IDX.openWelcomeWalkthrough(), { ok: false, reason: 'no-opener' });
    assert.deepEqual(await IDX.openNewChatSetup(), { ok: false, reason: 'no-opener' });

    // Invalid opener rejected; registering causes 0 popups
    assert.throws(() => IDX.registerOnboardingOpeners({ welcome: 'nope' }));
    IDX.registerOnboardingOpeners({
        welcome: async (_api, info) => { calls.push(['welcome', info]); return true; },
        newChat: async (_api, info) => { calls.push(['newChat', info]); return true; },
    });
    assert.equal(typeof IDX.getOnboardingOpeners().welcome, 'function');
    assert.equal(typeof IDX.getOnboardingOpeners().newChat, 'function');
    await tick(15);
    assert.equal(calls.length, 0);

    // onChatChanged before APP_READY causes 0 popups & askStartTimer === null
    await IDX.onChatChanged();
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    await tick(15);
    assert.equal(IDX.state.askStartTimer, null);
    assert.equal(IDX.state.setupPending, true);
    assert.equal(IDX.state.memory.mem.worldSheet, null);
    assert.equal(AM.isMeaningfulMemory(IDX.state.memory.mem), false);
    assert.equal(calls.length, 0);
    assert.equal(env.getPopups(), 0);

    // APP_READY with no opener causes 0 popups
    IDX.registerOnboardingOpeners(null);
    assert.deepEqual(IDX.getOnboardingOpeners(), { welcome: null, newChat: null });
    IDX.onAppReady();
    await IDX.onChatChanged();
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    await tick(15);
    assert.equal(calls.length, 0);
    assert.equal(IDX.state.askStartTimer, null);

    // Welcome marks seen on finish/skip/close (false, null, undefined), and NOT when throwing
    for (const ret of [true, false, null, undefined]) {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        let wc = 0;
        IDX.registerOnboardingOpeners({ welcome: async () => { wc++; return ret; } });
        IDX.onAppReady();
        await tick(15);
        assert.equal(wc, 1);
        assert.equal(IDX.rawSettings().onboarding.welcomeSeen, true);
        assert.equal(IDX.rawSettings().onboarding.welcomeVersion, OB.ONBOARDING_VERSION);
        // Never nags twice
        OB.resetOnboardingRuntime();
        IDX.onAppReady();
        await tick(15);
        assert.equal(wc, 1);
    }
    OB.resetOnboardingRuntime({ clearOpeners: true });
    IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
    IDX.registerOnboardingOpeners({ welcome: async () => { throw new Error('boom'); } });
    const errRes = await IDX.openWelcomeWalkthrough();
    assert.equal(errRes.ok, false);
    assert.equal(errRes.reason, 'error');
    assert.equal(IDX.rawSettings().onboarding.welcomeSeen, false);

    // Helper for CHAT_CREATED ordering tests (welcome already seen)
    const setupGroupReady = () => {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true };
        stCtx.groupId = 'grp-1';
        stCtx.groups = [{ id: 'grp-1', name: 'Crew', members: ['a.png', 'b.png', 'c.png'], chats: [] }];
        const opened = [];
        IDX.registerOnboardingOpeners({
            newChat: async (_api, info) => {
                opened.push(info);
                IDX.markNewChatPrompted({ chatId: info.chatId, chatEpoch: info.chatEpoch });
                return true;
            },
        });
        return opened;
    };

    // 2a. GROUP_CHAT_CREATED BEFORE CHAT_CHANGED (while old chat is populated)
    {
        const opened = setupGroupReady();
        const oldM = MEM.emptyMemory('grp-old');
        oldM.turn = 5;
        stCtx._chatId = 'grp-old';
        stCtx.chat = [{ mes: 'hi', is_user: true }];
        IDX.state.memory.mem = oldM;
        IDX.state.memory.chatId = 'grp-old';
        IDX.onAppReady();
        await tick(10);
        assert.equal(opened.length, 0);

        IDX.onChatCreated({ group: true }); // must NOT be consumed by old populated chat
        stCtx._chatId = 'grp-new-1';
        stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }, { mes: 'g3' }]; // 3 member greetings
        IDX.state.memory.open = async () => {
            const nm = MEM.emptyMemory('grp-new-1');
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = 'grp-new-1';
            return nm;
        };
        await IDX.onChatChanged();
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
        await tick(15);
        assert.equal(opened.length, 1);
        assert.equal(opened[0].chatId, 'grp-new-1');
        assert.equal(opened[0].fromCreated, true);
        assert.equal(opened[0].group, true);
    }

    // 2b. CHAT_CREATED DURING onChatChanged await
    {
        const opened = setupGroupReady();
        IDX.state.memory.mem = null;
        IDX.onAppReady();
        const gate = deferred();
        stCtx._chatId = 'grp-new-2';
        stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }];
        IDX.state.memory.open = async () => {
            await gate.promise;
            const nm = MEM.emptyMemory('grp-new-2');
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = 'grp-new-2';
            return nm;
        };
        const p = IDX.onChatChanged();
        IDX.onChatCreated({ group: true }); // fired mid-await
        await tick(10);
        assert.equal(opened.length, 0);
        gate.resolve();
        await p;
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
        await tick(15);
        assert.equal(opened.length, 1);
        assert.equal(opened[0].chatId, 'grp-new-2');
        assert.equal(opened[0].fromCreated, true);
    }

    // 2c. GROUP_CHAT_CREATED AFTER CHAT_CHANGED (and solo CHAT_CREATED after CHAT_CHANGED doesn't double-open)
    {
        const opened = setupGroupReady();
        IDX.state.memory.mem = null;
        IDX.onAppReady();
        stCtx._chatId = 'grp-new-3';
        stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }, { mes: 'g3' }];
        IDX.state.memory.open = async () => {
            const nm = MEM.emptyMemory('grp-new-3');
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = 'grp-new-3';
            return nm;
        };
        await IDX.onChatChanged();
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
        await tick(10);
        assert.equal(opened.length, 0); // 3 greetings without fromCreated yet
        IDX.onChatCreated({ group: true });
        await tick(45);
        assert.equal(opened.length, 1);
        assert.equal(opened[0].chatId, 'grp-new-3');

        // 4 greetings exceeds 3 members -> skipped
        stCtx._chatId = 'grp-new-4';
        stCtx.chat = [{ mes: 'greet1' }, { mes: 'greet2' }, { mes: 'greet3' }, { mes: 'greet4' }];
        IDX.state.memory.open = async () => {
            const nm = MEM.emptyMemory('grp-new-4');
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = 'grp-new-4';
            return nm;
        };
        await IDX.onChatChanged();
        IDX.onChatCreated({ group: true });
        await tick(45);
        assert.equal(opened.length, 1);

        // Solo CHAT_CREATED after CHAT_CHANGED opens strictly once
        stCtx.groupId = '';
        stCtx._chatId = 'solo-1';
        stCtx.chat = [{ mes: 'hello' }];
        IDX.state.memory.open = async () => {
            const nm = MEM.emptyMemory('solo-1');
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = 'solo-1';
            return nm;
        };
        await IDX.onChatChanged();
        IDX.onChatCreated({ group: false });
        await tick(15);
        assert.equal(opened.length, 2);
        assert.equal(opened[1].chatId, 'solo-1');
    }

    // 2d. Eligibility skip matrix
    {
        const baseS = () => ({ enabled: true, onboarding: { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true } });
        const fresh = () => MEM.emptyMemory('elig');
        assert.equal(IDX.shouldPromptNewChat(fresh(), baseS(), { chat: [{ mes: 'hi' }] }), true);
        assert.equal(IDX.shouldPromptNewChat(fresh(), baseS(), { chat: [{ mes: 'hi', is_user: true }] }), false);
        assert.equal(IDX.shouldPromptNewChat(fresh(), baseS(), { chat: [{ mes: '1' }, { mes: '2' }] }), false);
        const mMean = fresh(); mMean.turn = 1;
        assert.equal(IDX.shouldPromptNewChat(mMean, baseS(), { chat: [] }), false);
        const mBlankWs = fresh(); mBlankWs.worldSheet = { sections: { setting: { text: '' } }, updated: null };
        assert.equal(IDX.shouldPromptNewChat(mBlankWs, baseS(), { chat: [] }), true);
        const mFilledWs = fresh(); mFilledWs.worldSheet = { sections: { setting: { text: 'Harbor' } }, updated: null };
        assert.equal(IDX.shouldPromptNewChat(mFilledWs, baseS(), { chat: [] }), false);
        const mOv = fresh(); mOv.settingsOverride = { weather: { units: 'F' } };
        assert.equal(IDX.shouldPromptNewChat(mOv, baseS(), { chat: [] }), false);
        // Secret-only / onboarding-only override is empty after sanitization -> still eligible
        const mSecOv = fresh(); mSecOv.settingsOverride = { onboarding: { newChatPrompt: false }, ai: { customKey: 'sk-x' } };
        assert.equal(IDX.shouldPromptNewChat(mSecOv, baseS(), { chat: [] }), true);
        const mP = fresh(); mP.newChatPrompted = true;
        assert.equal(IDX.shouldPromptNewChat(mP, baseS(), { chat: [] }), false);
        const mD = fresh(); mD.setupDismissed = true;
        assert.equal(IDX.shouldPromptNewChat(mD, baseS(), { chat: [] }), false);
        const mC = fresh(); mC.setupCompleted = true;
        assert.equal(IDX.shouldPromptNewChat(mC, baseS(), { chat: [] }), false);
        const sOffPrompt = baseS(); sOffPrompt.onboarding.newChatPrompt = false;
        assert.equal(IDX.shouldPromptNewChat(fresh(), sOffPrompt, { chat: [] }), false);
        const sStrPrompt = baseS(); sStrPrompt.onboarding.newChatPrompt = 'false';
        assert.equal(IDX.shouldPromptNewChat(fresh(), sStrPrompt, { chat: [] }), false);
        const sDisabled = baseS(); sDisabled.enabled = false;
        assert.equal(IDX.shouldPromptNewChat(fresh(), sDisabled, { chat: [] }), false);
    }

    // 2e. Serialized queue: welcome -> queues newChat -> opens once; concurrent returns already-open
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        stCtx.groupId = '';
        stCtx._chatId = 'q-chat-1';
        stCtx.chat = [{ mes: 'greeting' }];
        IDX.state.memory.mem = MEM.emptyMemory('q-chat-1');
        IDX.state.memory.chatId = 'q-chat-1';
        const wGate = deferred();
        const ncGate = deferred();
        const log = [];
        IDX.registerOnboardingOpeners({
            welcome: async () => { log.push('w-open'); return wGate.promise; },
            newChat: async (_api, info) => { log.push(['nc-open', info.auto, info.fromWelcome]); return ncGate.promise; },
        });
        IDX.onAppReady();
        await tick(10);
        assert.deepEqual(log, ['w-open']);
        assert.equal(IDX.onboardingStatus().active, 'welcome');
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        assert.deepEqual(await IDX.openWelcomeWalkthrough(), { ok: false, reason: 'already-open', active: 'welcome' });
        assert.deepEqual(await IDX.openNewChatSetup(), { ok: false, reason: 'already-open', active: 'welcome' });

        wGate.resolve(true);
        await tick(10);
        assert.deepEqual(log, ['w-open', ['nc-open', true, false]]);
        assert.equal(IDX.onboardingStatus().active, 'newChat');
        assert.deepEqual(await IDX.openWelcomeWalkthrough(), { ok: false, reason: 'already-open', active: 'newChat' });
        ncGate.resolve(true);
        await tick(10);
        assert.equal(IDX.onboardingStatus().active, null);
    }

    // 2f. { openNewChat: true } handoff does NOT double-open, and works even when already prompted / chat.length > 1
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        stCtx._chatId = 'q-chat-2';
        stCtx.chat = [{ mes: 'greeting' }];
        const qm = MEM.emptyMemory('q-chat-2');
        IDX.state.memory.mem = qm;
        IDX.state.memory.chatId = 'q-chat-2';
        const wGate = deferred();
        const ncCalls = [];
        IDX.registerOnboardingOpeners({
            welcome: async () => wGate.promise,
            newChat: async (_api, info) => { ncCalls.push(info); return true; },
        });
        IDX.onAppReady();
        await tick(10);
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        wGate.resolve({ openNewChat: true });
        await tick(15);
        assert.equal(ncCalls.length, 1);
        assert.equal(ncCalls[0].auto, false);
        assert.equal(ncCalls[0].fromWelcome, true);

        // Manual welcome handoff on already-prompted chat with > 1 messages
        qm.newChatPrompted = true;
        stCtx.chat = [{ mes: '1', is_user: true }, { mes: '2' }, { mes: '3' }];
        IDX.registerOnboardingOpeners({ welcome: async () => ({ openNewChat: true }) });
        await IDX.openWelcomeWalkthrough();
        await tick(10);
        assert.equal(ncCalls.length, 2);
        assert.equal(ncCalls[1].auto, false);
    }

    // 2g. Toggling newChatPrompt: false during welcome cancels queued newChat
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        stCtx._chatId = 'q-chat-3';
        stCtx.chat = [];
        IDX.state.memory.mem = MEM.emptyMemory('q-chat-3');
        IDX.state.memory.chatId = 'q-chat-3';
        let nc = 0;
        IDX.registerOnboardingOpeners({
            welcome: async () => {
                IDX.rawSettings().onboarding.newChatPrompt = false;
                return true;
            },
            newChat: async () => { nc++; return true; },
        });
        IDX.onAppReady();
        await tick(15);
        assert.equal(nc, 0);
    }

    // 2h. chatEpoch switch cancels queued newChat without cancelling active welcome
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        stCtx._chatId = 'q-chat-4';
        stCtx.chat = [];
        IDX.state.memory.mem = MEM.emptyMemory('q-chat-4');
        IDX.state.memory.chatId = 'q-chat-4';
        const wGate = deferred();
        let nc = 0;
        IDX.registerOnboardingOpeners({
            welcome: async () => wGate.promise,
            newChat: async () => { nc++; return true; },
        });
        IDX.onAppReady();
        await tick(10);
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        IDX.resetChatTransientState();
        assert.equal(IDX.onboardingStatus().active, 'welcome');
        assert.equal(IDX.onboardingStatus().queuedNewChat, false);
        wGate.resolve(true);
        await tick(15);
        assert.equal(nc, 0);
    }

    assert.equal(env.getAiCalls(), 0);
});

/* ------------------------------------------------------------------ 3. vault.js readJsonDetailed */

test('P6E.1 [3]: vault.readJsonDetailed maxBytes (content-length, stream, text, json-only), signal & default path', async () => {
    resetEnv();

    // Default path when opts omitted: no signal in fetch init, calls r.json() directly, no bytes field
    let seenInit = null;
    let jsonCalled = 0;
    setFetch(async (_url, init) => {
        seenInit = init;
        return {
            ok: true,
            status: 200,
            headers: { get: () => '999999999' },
            json: async () => { jsonCalled++; return { hello: 'world' }; },
        };
    });
    const defRes = await V.readJsonDetailed('phonesim__a__memory.json');
    assert.deepEqual(defRes, { ok: true, status: 200, data: { hello: 'world' }, corrupt: false, error: '' });
    assert.equal(Object.prototype.hasOwnProperty.call(seenInit, 'signal'), false);
    assert.equal(jsonCalled, 1);

    // content-length > maxBytes cancels body
    let bodyCancelled = false;
    setFetch(async () => ({
        ok: true,
        status: 200,
        headers: { get: k => (k === 'content-length' ? '100' : null) },
        body: { cancel: async () => { bodyCancelled = true; }, getReader: () => { throw new Error('should not read'); } },
    }));
    const clRes = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 50 });
    assert.equal(clRes.ok, false);
    assert.equal(clRes.tooLarge, true);
    assert.equal(clRes.corrupt, false);
    assert.equal(bodyCancelled, true);

    // Streaming body.getReader() with multi-byte UTF-8 split across chunks
    const payload = JSON.stringify({ msg: 'héllo 🌟' });
    const rawBytes = new TextEncoder().encode(payload);
    const makeStreamRes = (buf, splitAt) => {
        const parts = [buf.slice(0, splitAt), buf.slice(splitAt)];
        let i = 0;
        let cancelled = false;
        let released = false;
        return {
            getCancelled: () => cancelled,
            getReleased: () => released,
            res: {
                ok: true,
                status: 200,
                headers: { get: () => null },
                body: {
                    getReader: () => ({
                        read: async () => (i < parts.length ? { done: false, value: parts[i++] } : { done: true, value: undefined }),
                        cancel: async () => { cancelled = true; },
                        releaseLock: () => { released = true; },
                    }),
                },
            },
        };
    };
    const stOk = makeStreamRes(rawBytes, 10); // splits inside UTF-8 'é' or near it
    setFetch(async () => stOk.res);
    const okStream = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: rawBytes.byteLength });
    assert.equal(okStream.ok, true);
    assert.deepEqual(okStream.data, { msg: 'héllo 🌟' });
    assert.equal(okStream.bytes, rawBytes.byteLength);
    assert.equal(stOk.getReleased(), true);

    const stBig = makeStreamRes(rawBytes, 10);
    setFetch(async () => stBig.res);
    const bigStream = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: rawBytes.byteLength - 1 });
    assert.equal(bigStream.ok, false);
    assert.equal(bigStream.tooLarge, true);
    assert.equal(stBig.getCancelled(), true);
    assert.equal(stBig.getReleased(), true);

    // r.text() fallback (multi-byte UTF-8 length > UTF-16 length)
    setFetch(async () => ({ ok: true, status: 200, text: async () => payload }));
    const txtOk = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: rawBytes.byteLength });
    assert.equal(txtOk.ok, true);
    assert.equal(txtOk.bytes, rawBytes.byteLength);
    const txtBig = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: payload.length });
    assert.equal(txtBig.tooLarge, true);

    // r.json()-only mock fallback
    setFetch(async () => ({ ok: true, status: 200, json: async () => ({ a: '1234567890' }) }));
    const jOk = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100 });
    assert.equal(jOk.ok, true);
    assert.equal(jOk.bytes, JSON.stringify({ a: '1234567890' }).length);
    const jBig = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 5 });
    assert.equal(jBig.ok, false);
    assert.equal(jBig.tooLarge, true);

    // signal abort: pre-aborted, AbortError on fetch, abort mid-stream
    const ac1 = new AbortController();
    ac1.abort();
    let fetched = false;
    setFetch(async () => { fetched = true; return { ok: true, status: 200, json: async () => ({}) }; });
    const ab1 = await V.readJsonDetailed('phonesim__a__memory.json', { signal: ac1.signal });
    assert.deepEqual(ab1, { ok: false, status: 0, data: null, corrupt: false, aborted: true, error: 'Aborted' });
    assert.equal(fetched, false);

    const ac2 = new AbortController();
    setFetch(async (_u, init) => {
        assert.equal(init.signal, ac2.signal);
        const e = new Error('The operation was aborted');
        e.name = 'AbortError';
        throw e;
    });
    const ab2 = await V.readJsonDetailed('phonesim__a__memory.json', { signal: ac2.signal });
    assert.equal(ab2.aborted, true);
    assert.equal(ab2.corrupt, false);

    const ac3 = new AbortController();
    let midCancelled = false;
    setFetch(async () => ({
        ok: true,
        status: 200,
        body: {
            getReader: () => ({
                read: async () => { ac3.abort(); return { done: false, value: new Uint8Array([123]) }; },
                cancel: async () => { midCancelled = true; },
                releaseLock: () => {},
            }),
        },
    }));
    const ab3 = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100, signal: ac3.signal });
    assert.equal(ab3.aborted, true);
    assert.equal(midCancelled, true);
});

/* ------------------------------------------------------------------ 4. Sibling Discovery & Inspection */

test('P6E.1 [4]: listSiblingChats & inspectSiblingChat (solo/group, cap, pool<=4, appsSplit, security, spoilers)', async () => {
    const env = resetEnv({ chatId: 'cur-chat' });
    const { disk } = env;
    const secret = 'sk-live-secret9876543210abcdef';
    const rawSecret = 'rawkey-9988776655443322';
    IDX.rawSettings().ai.customKey = secret;
    IDX.rawSettings().vision.customKey = rawSecret;

    // No active card/group
    stCtx.characters = [];
    const noCard = await IDX.listSiblingChats();
    assert.equal(noCard.ok, true);
    assert.equal(noCard.kind, '');
    assert.equal(noCard.target, null);
    assert.deepEqual(noCard.chats, []);
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png' }];

    // Inherited card theme + card opt-in apps (custom unlisted pack suppressed)
    const packId = PT.THEME_PACK_IDS[0];
    const ctFile = AM.cardThemeFile('maya.png');
    IDX.state.cardTheme = { schema: 'phonesim-theme/v1', pack: packId, appSkins: { chats: { label: 'SPOILER_SKIN' }, mail: { label: 'Post' } } };
    IDX.state.cardThemeMeta = { file: ctFile, loaded: true, found: true };
    IDX.rawSettings().cardOptInApps = { 'maya.png': { wallet: true, clock: false, bogus: true } };

    // Populate sibling files
    const rich = makeRichSibling('sib-rich', { secret, rawSecret });
    rich.updated = 1_700_000_000_000;
    disk.putJson(AM.chatFiles('sib-rich').memory, rich);

    const legacy = MEM.emptyMemory('sib-legacy');
    legacy.updated = 1_600_000_000_000;
    legacy.optInApps = { maps: true };
    disk.putJson(AM.chatFiles('sib-legacy').legacyMemory, legacy);

    const empty = MEM.emptyMemory('sib-empty');
    empty.updated = 1_650_000_000_000;
    disk.putJson(AM.chatFiles('sib-empty').memory, empty);

    const branch = MEM.emptyMemory('sib-branch');
    branch.updated = 1_710_000_000_000;
    branch.optInApps = { clock: true };
    disk.putJson(AM.chatFiles('sib-branch').memory, branch);

    const staleRename = MEM.emptyMemory('cur-old-name');
    staleRename.optInApps = { music: true };
    disk.putJson(AM.chatFiles('cur-old-name').memory, staleRename);

    const otherCard = MEM.emptyMemory('other-card-chat');
    otherCard.optInApps = { wallet: true };
    disk.putJson(AM.chatFiles('other-card-chat').memory, otherCard);

    disk.putJson(AM.chatFiles('sib-corrupt').memory, '{not valid json');
    disk.putJson(AM.chatFiles('sib-huge').memory, '{}', { contentLength: OB.MAX_SIBLING_FILE_BYTES + 1 });
    disk.putJson(AM.chatFiles('cur-chat').memory, rich);

    IDX.state.media.store.registry = {
        'store-cur': { file: 'cur-chat', files: ['cur-chat', 'sib-branch', 'cur-old-name'], avatar: 'maya.png', group: '', at: 1_710_000_000_000 },
        'store-1': { file: 'sib-rich', files: ['sib-rich'], avatar: 'maya.png', group: '', at: 1_700_000_000_000 },
        'store-2': { file: 'sib-legacy', avatar: 'maya.png', group: '', at: 1_600_000_000_000 },
        'store-other': { file: 'other-card-chat', avatar: 'bob.png', group: '', at: 1_900_000_000_000 },
        'store-grp': { file: 'other-card-chat', avatar: 'maya.png', group: 'g9', at: 1_900_000_000_000 },
    };
    disk.setChats(async () => ({
        ok: true,
        status: 200,
        json: async () => [
            { file_name: 'cur-chat.jsonl', last_mes: '2026-01-01T00:00:00Z' },
            { file_name: 'sib-rich.jsonl', last_mes: '2026-05-01T12:00:00Z' }, // newer via last_mes, deduped with registry
            { file_name: 'sib-branch.jsonl', last_mes: '2026-04-01T12:00:00Z' },
            { file_name: 'sib-empty.jsonl', last_mes: '2026-03-01T12:00:00Z' },
            { file_name: 'sib-corrupt.jsonl', last_mes: '2026-02-01T12:00:00Z' },
            { file_name: 'sib-huge.jsonl', last_mes: '2026-02-02T12:00:00Z' },
            { file_name: 'sib-missing.jsonl', last_mes: '2026-01-15T12:00:00Z' },
            { file_name: '../escape.jsonl' },
            { file_name: 'constructor.jsonl' },
        ],
    }));

    const list1 = await IDX.listSiblingChats();
    assert.equal(list1.ok, true);
    assert.equal(list1.kind, 'character');
    assert.deepEqual(list1.target, { kind: 'character', id: 'maya.png', name: 'Maya' });
    assert.deepEqual(list1.inherited, {
        hasCardTheme: true,
        cardThemePack: packId,
        cardAppSkinsCount: 2,
        cardOptInApps: { wallet: true, clock: false },
    });
    assert.deepEqual(list1.chats.map(c => c.file), ['sib-rich', 'sib-branch', 'sib-legacy']);
    assert.equal(list1.chats[2].sourceFile, AM.chatFiles('sib-legacy').legacyMemory);
    assert.equal(list1.corruptCount, 1);
    assert.equal(list1.tooLargeCount, 1);
    assert.equal(list1.skipped, 4); // empty + corrupt + huge + missing
    assert.equal(disk.writes.length, 0);
    assert.equal(env.getMemSaves(), 0);

    // Spoiler-safety sweep on JSON.stringify(list1)
    const dump = JSON.stringify(list1);
    for (const forbidden of [
        secret, rawSecret, 'SPOILER_SKIN', 'MayaLinVisibleName', 'HIDDEN_PHANTOM_NAME_444',
        'HIDE_FROM_ME_BODY_333', 'MYSTERY_MOTIVE_334', 'MYSTERY_ENDGAME_335', 'MYSTERY_HINT_336', 'MYSTERY_KNOWS_337',
        'HIDDEN_VOICE_222', 'SECRET_REAL_NAME_555',
        'ARC_PREMISE_SPOILER_777', 'CLUE_SPOILER_888', 'BURNER_SPOILER_666',
        'HIDDEN_OFFLIMITS_TEXT_999', 'SECRET_HOTLINE_PROMPT_111', 'SECRET_HOTLINE_PROMPT_222',
        'RULE_EVENT_PROMPT_000', 'HIDDEN_EVENT_PROMPT_001', 'evil.example', 'Cipher', '1234',
    ]) {
        assert.equal(dump.includes(forbidden), false, `Leaked forbidden string: ${forbidden}`);
    }

    // Verify exact counts on sib-rich
    const rc = list1.chats[0].counts;
    assert.equal(rc.settingsOverrides, 6); // 3 style + 2 weather + 1 ai.maxTokens
    assert.equal(rc.settingsGroups, 3);
    assert.equal(rc.phoneTheme, 1);
    assert.equal(rc.phoneThemes, 1);
    assert.equal(rc.appSkins, 1);
    assert.equal(rc.homeLayouts, 1);
    assert.equal(rc.deviceState, 1);
    assert.equal(rc.worldDesign, 1);
    assert.equal(rc.themeTotal, 6);
    assert.equal(rc.optInApps, 2);
    assert.equal(rc.phoneOptInApps, 1);
    assert.equal(rc.optInTotal, 3);
    assert.equal(rc.worldSheet, 2);
    assert.equal(rc.hotlines, 2);
    assert.equal(rc.hiddenHotlines, 1);
    assert.equal(rc.weatherCustom, 1);
    assert.equal(rc.cast, 2); // excludes pendingnpc
    assert.equal(rc.visibleCast, 1);
    assert.equal(rc.hiddenCast, 1);
    assert.equal(rc.narrativeVoices, 1); // excludes hidden phantom
    assert.equal(rc.apps, 2); // x-ledger + scanner
    assert.equal(rc.appProfiles, 2); // x-ledger + chats
    assert.equal(rc.rules, 2);
    assert.equal(rc.events, 2);
    assert.equal(rc.hiddenEvents, 1);
    assert.equal(rc.rulesTotal, 4);

    // Unlisted cardTheme.pack is suppressed
    IDX.state.cardTheme = { schema: 'phonesim-theme/v1', pack: 'SPOILER_PACK' };
    assert.equal(IDX.onboardingStatus().inherited.cardThemePack, '');

    // includeEmpty + object-shaped /api/characters/chats response
    disk.setChats(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ a: { file_name: 'sib-empty.jsonl' }, b: 'sib-rich.jsonl' }),
    }));
    const listObj = await IDX.listSiblingChats({ includeEmpty: true });
    assert.ok(listObj.chats.some(c => c.file === 'sib-empty' && c.hasData === false));

    // Fail-soft on /api/characters/chats error (no leak of error text)
    disk.setChats(async () => { throw new Error(`ECONNREFUSED ${secret}`); });
    const listFail = await IDX.listSiblingChats();
    assert.equal(listFail.ok, true);
    assert.ok(listFail.chats.some(c => c.file === 'sib-rich'));
    assert.ok(listFail.warnings.length >= 1);
    assert.equal(JSON.stringify(listFail).includes(secret), false);

    // Group discovery
    const grpSib = MEM.emptyMemory('grp-sib-1');
    grpSib.optInApps = { wallet: true };
    disk.putJson(AM.chatFiles('grp-sib-1').memory, grpSib);
    const grpSib2 = MEM.emptyMemory('grp-sib-2');
    grpSib2.optInApps = { maps: true };
    disk.putJson(AM.chatFiles('grp-sib-2').memory, grpSib2);
    stCtx.groupId = 'g1';
    stCtx.groups = [{ id: 'g1', name: 'Squad', members: ['a.png'], chats: ['cur-chat', 'grp-sib-1'] }];
    IDX.state.media.store.registry['store-g1'] = { file: 'grp-sib-2', avatar: '', group: 'g1', at: 1_800_000_000_000 };
    const gList = await IDX.listSiblingChats();
    assert.equal(gList.kind, 'group');
    assert.deepEqual(gList.chats.map(c => c.file).sort(), ['grp-sib-1', 'grp-sib-2']);
    stCtx.groupId = '';

    // 25-candidate cap + concurrency pool <= 4
    const capDisk = makeDisk();
    capDisk.install();
    IDX.state.media.store.registry = {};
    const many = [];
    for (let i = 1; i <= 30; i++) {
        const fn = `cap-${String(i).padStart(2, '0')}`;
        const cm = MEM.emptyMemory(fn);
        cm.updated = 1_700_000_000_000 + i * 1000;
        cm.optInApps = { wallet: true };
        capDisk.putJson(AM.chatFiles(fn).memory, cm);
        many.push({ file_name: `${fn}.jsonl`, last_mes: 1_700_000_000_000 + i * 1000 });
    }
    capDisk.setChats(async () => ({ ok: true, status: 200, json: async () => many }));
    let inFlight = 0;
    let maxInFlight = 0;
    let readCount = 0;
    capDisk.setOnRead(async () => {
        readCount++;
        inFlight++;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await tick(5);
        inFlight--;
    });
    const capRes = await IDX.listSiblingChats({ limit: 99 });
    assert.equal(capRes.chats.length, 25);
    assert.equal(readCount, 25);
    assert.equal(capRes.chats[0].file, 'cap-30');
    assert.equal(capRes.chats[24].file, 'cap-06');
    assert.ok(maxInFlight <= 4, `Expected concurrency <= 4, got ${maxInFlight}`);
    assert.ok(maxInFlight >= 2, `Expected pooled concurrency >= 2, got ${maxInFlight}`);

    // appsSplit === 1: valid merge, missing, corrupt, invalid schema, combined > 8MB
    disk.install();
    const splitSrc = makeRichSibling('split-ok', { secret, rawSecret });
    const { slim, appsDoc } = AM.splitMemoryApps(splitSrc);
    assert.equal(slim.appsSplit, 1);
    disk.putJson(AM.chatFiles('split-ok').memory, slim);
    disk.putJson(AM.chatFiles('split-ok').apps, appsDoc);
    const spOk = await IDX.inspectSiblingChat('split-ok');
    assert.equal(spOk.ok, true);
    assert.equal(spOk.appsUnavailable, false);
    assert.equal(spOk.available.apps, true);

    disk.putJson(AM.chatFiles('split-miss').memory, slim);
    const spMiss = await IDX.inspectSiblingChat('split-miss');
    assert.equal(spMiss.ok, true);
    assert.equal(spMiss.appsUnavailable, true);
    assert.equal(spMiss.available.apps, false);

    disk.putJson(AM.chatFiles('split-bad').memory, slim);
    disk.putJson(AM.chatFiles('split-bad').apps, '{bad');
    const spBad = await IDX.inspectSiblingChat('split-bad');
    assert.equal(spBad.appsUnavailable, true);

    disk.putJson(AM.chatFiles('split-schema').memory, slim);
    disk.putJson(AM.chatFiles('split-schema').apps, { schema: 'wrong/v99' });
    const spSchema = await IDX.inspectSiblingChat('split-schema');
    assert.equal(spSchema.appsUnavailable, true);

    disk.putJson(AM.chatFiles('split-big').memory, slim);
    disk.putJson(AM.chatFiles('split-big').apps, '{}', { contentLength: OB.MAX_SIBLING_FILE_BYTES });
    const spBig = await IDX.inspectSiblingChat('split-big');
    assert.equal(spBig.appsUnavailable, true);

    // Path traversal & all 13 BAD_KEYS rejection + current chat rejection
    for (const bad of ['', '   ', '.', '..', 'a..b', '../x', 'a/b', 'a\\b', 'a\0b', 'a\nb', 'x'.repeat(256), null, 123, ...PI.BAD_KEYS]) {
        assert.equal(OB.isSafeChatFileRef(bad), false, `Should reject: ${String(bad)}`);
        const r = await IDX.inspectSiblingChat(bad);
        assert.equal(r.ok, false);
    }
    const selfRes = await IDX.inspectSiblingChat('cur-chat');
    assert.deepEqual(selfRes, { ok: false, error: 'Cannot inspect the current chat.' });

    // 13-key BAD_KEYS in parsed JSON do not pollute prototype or mutate direct-ref mock object
    const rawObj = JSON.parse('{"chatId":"proto-sib","__proto__":{"polluted":1},"cast":{"constructor":{"name":"X"},"toString":{"name":"Y"},"ok":{"id":"ok","name":"Ok"}},"optInApps":{"wallet":true}}');
    disk.putJson(AM.chatFiles('proto-sib').memory, rawObj, { jsonOnly: true, obj: rawObj });
    const pRes = await IDX.inspectSiblingChat({ file: 'proto-sib' });
    assert.equal(pRes.ok, true);
    assert.equal(pRes.counts.cast, 1);
    assert.equal(({}).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(rawObj.cast, 'constructor'), true); // mock not mutated

    // Label strips hidden blocks, scrubs credentials, caps length (and '/' in </think> is rejected as a ref)
    assert.equal(OB.isSafeChatFileRef('Chat <think>x</think>'), false);
    const weirdName = `Chat ${secret.slice(0, 8)}<!--x-->${secret.slice(8)} ${'a'.repeat(150)} <think>hidden`;
    disk.putJson(AM.chatFiles(weirdName).memory, MEM.emptyMemory(weirdName));
    const wRes = await IDX.inspectSiblingChat(weirdName);
    assert.equal(wRes.ok, true);
    assert.equal(wRes.label.includes(secret), false);
    assert.ok(wRes.label.includes('[redacted]'));
    assert.equal(wRes.label.includes('<!--'), false);
    assert.ok(Array.from(wRes.label).length <= 120);
    const shortThink = 'Chat ok <think>secret_tail';
    disk.putJson(AM.chatFiles(shortThink).memory, MEM.emptyMemory(shortThink));
    const stRes = await IDX.inspectSiblingChat(shortThink);
    assert.equal(stRes.ok, true);
    assert.equal(stRes.label, 'Chat ok');

    // chatEpoch abort during inspectSiblingChat
    disk.setOnRead(async () => { IDX.state.chatEpoch++; });
    const ab = await IDX.inspectSiblingChat('sib-rich');
    assert.equal(ab.ok, false);
    assert.equal(ab.aborted, true);
    disk.setOnRead(null);
});

/* ------------------------------------------------------------------ 5. sanitizeSettingsOverride */

test('P6E.1 [5]: sanitizeSettingsOverride denylist, allowlist, dual <think>-split scrub, clamping & hardening', () => {
    resetEnv();
    const sKey = 'viewsecret-1122334455667788';
    const rKey = 'rawsecret-9988776655443322';
    const fakeS = { ai: { customKey: sKey, customUrl: 'https://view-host.example/v1' } };
    const fakeRaw = { ai: { customKey: rKey, customUrl: 'https://raw-host.example/v1' } };

    const raw = JSON.parse(`{
        "__proto__": { "polluted": true },
        "constructor": { "x": 1 },
        "toString": "bad",
        "valueOf": "bad",
        "hasOwnProperty": true,
        "onboarding": { "welcomeSeen": true, "newChatPrompt": false },
        "customLibrary": { "apps": [] },
        "layoutV": 9,
        "photosV": 9,
        "paths": { "shared": "/etc" },
        "popout": { "open": true },
        "cardOptInApps": { "maya.png": { "wallet": true } },
        "phoneTheme": { "accent": "#000" },
        "imgBase": "https://evil.example/",
        "customKey": "k", "apiKey": "k", "api_key": "k", "custom_key": "k",
        "customUrl": "u", "custom_url": "u", "accessToken": "t", "authToken": "t",
        "refreshToken": "t", "idToken": "t", "sessionToken": "t", "apiSecret": "s",
        "openrouterKey": "k", "password": "p", "passwd": "p", "bearer": "b",
        "cookie": "c", "authorization": "a", "endpoint": "e", "baseUrl": "u",
        "x-api-key": "k", "x-goog-api-key": "k", "x-auth-token": "t",
        "vision": { "enabled": true, "customModel": "vis-1", "customKey": "vk", "customUrl": "vu", "check": { "ok": true } },
        "ai": {
            "maxTokens": 2400,
            "appTokens": 9000,
            "customKey": "ak",
            "customUrl": "au",
            "tokensByKind": { "expand": 1800, "feed:social": 900, "apiKey": 100, "bad": "nope" },
            "tierByKind": { "expand": "strong", "replies": "bogus" },
            "tiers": {
                "fast": { "customModel": "m-fast", "temperature": 0.4, "maxContextChars": 16000, "customKey": "tk", "customUrl": "tu", "apiKey": "ak2" },
                "unknownTier": { "customModel": "x" }
            }
        },
        "web": { "hintTokens": 200, "secrets": true, "rawSecrets": false, "psychology": "on" },
        "events": { "tokens": 1500 },
        "feeds": {
            "schedule": { "news": { "mode": "every", "every": 6, "tokens": 1900, "focus": "docks" } },
            "tokens": { "news": 1700 }
        },
        "canon": { "books": { "WorldBook": { "mode": "override", "allowEdit": false, "auto": true, "apiKey": "no" } }, "desAuto": true },
        "lore": { "sources": { "world": { "depth": 4 } } },
        "narrator": {
            "direction": "Keep ${sKey.slice(0, 10)}<think>split</think>${sKey.slice(10)} and ${rKey.slice(0, 9)}<think>x</think>${rKey.slice(9)} out",
            "povHandoff": { "maxTokens": 9999, "phoneCommsMaxTokens": 10, "maxPresent": 99, "tier": "invalid", "enabled": false }
        },
        "apps": {
            "allowedFlags": ["f1"],
            "limits": { "maxTokensPerCall": 99999, "requireUserGesture": false, "allowedFlags": ["f2"] }
        },
        "style": { "strictPov": "yes", "perspective": "first" }
    }`);
    raw.ai.temperature = NaN;
    raw.ai.contextMessages = Infinity;
    raw.enabled = () => true;
    raw.fx = Symbol('s');
    raw.self = raw; // circular
    let deep = { leaf: 1 };
    for (let i = 0; i < 12; i++) deep = { nested: deep };
    raw.deep = deep;

    const res = IDX.sanitizeSettingsOverride(raw, { settings: fakeS, rawSettings: fakeRaw, trustPermissions: false });
    const ov = res.override;
    assert.ok(res.dropped > 25);
    assert.equal(({}).polluted, undefined);
    for (const k of ['onboarding', 'customLibrary', 'layoutV', 'photosV', 'paths', 'popout', 'cardOptInApps', 'phoneTheme', 'imgBase', 'customKey', 'apiKey', 'password', 'deep', 'self', 'enabled', 'fx']) {
        assert.equal(Object.prototype.hasOwnProperty.call(ov, k), false, `Expected ${k} stripped`);
    }
    assert.deepEqual(ov.vision, { enabled: true, customModel: 'vis-1' });
    assert.equal(ov.ai.maxTokens, 2400);
    assert.equal(ov.ai.appTokens, 9000);
    assert.deepEqual(ov.ai.tokensByKind, { expand: 1800, 'feed:social': 900 });
    assert.deepEqual(ov.ai.tierByKind, { expand: 'strong' });
    assert.deepEqual(ov.ai.tiers, { fast: { customModel: 'm-fast', temperature: 0.4, maxContextChars: 16000 } });
    assert.equal(ov.ai.temperature, undefined);
    assert.equal(ov.ai.contextMessages, undefined);
    assert.deepEqual(ov.web, { hintTokens: 200, secrets: true, rawSecrets: false, psychology: 'on' });
    assert.equal(ov.events.tokens, 1500);
    assert.deepEqual(ov.feeds.tokens, { news: 1700 });
    assert.deepEqual(ov.feeds.schedule.news, { mode: 'every', every: 6, tokens: 1900, focus: 'docks' });
    assert.deepEqual(ov.canon, { books: { WorldBook: { mode: 'override', allowEdit: false, auto: true } }, desAuto: true });
    assert.deepEqual(ov.lore, { sources: { world: { depth: 4 } } });
    assert.equal(ov.narrator.direction.includes(sKey), false);
    assert.equal(ov.narrator.direction.includes(rKey), false);
    assert.ok(ov.narrator.direction.includes('[redacted]'));
    assert.deepEqual(ov.narrator.povHandoff, {
        maxTokens: 1200,
        phoneCommsMaxTokens: 60,
        maxPresent: 8,
        enabled: false,
    });
    assert.deepEqual(ov.apps, { limits: { maxTokensPerCall: 4000, requireUserGesture: true } });
    assert.deepEqual(ov.style, { perspective: 'first' });

    // trustPermissions: true keeps allowedFlags and requireUserGesture: false
    const trusted = IDX.sanitizeSettingsOverride({
        apps: { allowedFlags: ['f1'], limits: { requireUserGesture: false, allowedFlags: ['f2'] } },
    }, { trustPermissions: true });
    assert.deepEqual(trusted.override.apps, {
        allowedFlags: ['f1'],
        limits: { requireUserGesture: false, allowedFlags: ['f2'] },
    });

    // Depth > 8 rejected even against a deeply nested defaults schema
    let deepDef = { leaf: 'x' };
    let deepVal = { leaf: 'y' };
    for (let i = 0; i < 10; i++) { deepDef = { n: deepDef }; deepVal = { n: deepVal }; }
    const deepRes = OB.sanitizeSettingsOverride(deepVal, { defaults: deepDef });
    assert.deepEqual(deepRes.override, {});
    assert.ok(deepRes.dropped >= 1);
});

/* ------------------------------------------------------------------ 6. applySiblingCarryOver */

test('P6E.1 [6]: applySiblingCarryOver section isolation, replace, single undo, guards & appsSplit', async () => {
    const secret = 'sk-live-secret9876543210abcdef';
    const rawSecret = 'rawkey-9988776655443322';
    const packId = PT.THEME_PACK_IDS[0];
    const setupWithSib = () => {
        const env = resetEnv({ chatId: 'target-chat' });
        IDX.rawSettings().ai.customKey = secret;
        IDX.rawSettings().vision.customKey = rawSecret;
        const sib = makeRichSibling('sib-1', { secret, rawSecret });
        env.disk.putJson(AM.chatFiles('sib-1').memory, sib);
        const rawBefore = JSON.stringify(IDX.rawSettings());
        const assertClean = () => {
            assert.equal(env.getAiCalls(), 0);
            assert.equal(JSON.stringify(IDX.rawSettings()), rawBefore);
            assert.equal(toasts.length, 0);
            assert.equal(env.disk.writes.length, 0);
        };
        return { ...env, sib, assertClean };
    };

    // 6a. settings only (merge overwriteMatches false vs true)
    {
        const { m, assertClean } = setupWithSib();
        m.settingsOverride = { style: { perspective: 'first' }, fx: false };
        const r1 = await IDX.applySiblingCarryOver('sib-1', { sections: ['settings'], mode: 'merge', overwriteMatches: false });
        assert.equal(r1.ok, true);
        assert.deepEqual(r1.applied, ['settings']);
        assert.equal(m.settingsOverride.style.perspective, 'first'); // existing wins
        assert.equal(m.settingsOverride.style.narrator, 'unreliable'); // missing filled
        assert.equal(m.settingsOverride.fx, false);
        assert.equal(m.settingsOverride.ai.customKey, undefined);
        assert.equal(m.settingsOverride.onboarding, undefined);
        assert.equal(m.phoneTheme, null);
        assert.equal(m.newChatPrompted, true);
        assert.equal(r1.chatEpoch, IDX.state.chatEpoch);

        const r2 = await IDX.applySiblingCarryOver('sib-1', { sections: ['settings'], mode: 'merge', overwriteMatches: true });
        assert.equal(r2.ok, true);
        assert.equal(m.settingsOverride.style.perspective, 'thirdLimited');
        assert.equal(m.settingsOverride.fx, false);
        assertClean();
    }

    // 6b. themes only (incl. worldDesign, NOT optInApps, NOT worldSheet)
    {
        const { m } = setupWithSib();
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: { themes: true } });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['themes']);
        assert.equal(m.phoneTheme.pack, packId);
        assert.equal(m.phoneThemes.maya.carrier, 'MayaTel');
        assert.equal(m.appSkins.chats.label, 'Cipher');
        assert.ok(m.worldDesign && m.worldDesign.era === 'neo-noir');
        assert.equal(m.deviceState.maya.passcode || '', ''); // stripped when !trustPermissions
        assert.deepEqual(m.optInApps, {});
        assert.deepEqual(m.phoneOptInApps, {});
        assert.equal(m.worldSheet, null);
    }

    // 6c. optInApps only (NOT phoneTheme/skins/layout/worldDesign)
    {
        const { m } = setupWithSib();
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['optInApps'] });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['optInApps']);
        assert.deepEqual(m.optInApps, { wallet: true, maps: false });
        assert.deepEqual(m.phoneOptInApps, { maya: { music: true } });
        assert.equal(m.phoneTheme, null);
        assert.equal(m.appSkins, undefined);
        assert.equal(m.worldDesign, null);
    }

    // 6d. world only (worldSheet + hotlines, NOT quests/clues/burners/worldDesign/clock)
    {
        const { m } = setupWithSib();
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['world'] });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['world']);
        assert.equal(m.world.networkName, 'AetherNet');
        assert.equal(m.worldSheet.sections.setting.text, 'Rain-soaked harbor city.');
        assert.equal(m.hotlines.length, 2);
        const hl1 = m.hotlines.find(x => x.id === 'hl1');
        assert.deepEqual(hl1.dialedBy || [], []);
        assert.equal(hl1.dialedCount || 0, 0);
        assert.equal(m.weather.customConditions.length, 1);
        assert.equal(m.weather.days, undefined);
        assert.deepEqual(m.quests, []);
        assert.deepEqual(m.clues, []);
        assert.deepEqual(m.burners, []);
        assert.equal(m.worldDesign, null);
        assert.equal(m.clock.day, null);
    }

    // 6e. cast only (uid, narrative, texting scrubbed, povFromMesId reset, pending excluded)
    {
        const { m, sib } = setupWithSib();
        m.currentPov = 'other';
        m.povFromMesId = 17;
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['cast'], overwriteMatches: true });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['cast']);
        assert.equal(m.cast.maya.uid, sib.cast.maya.uid);
        assert.equal(m.cast.maya.narrative.voice, 'Dry alto');
        assert.equal(m.cast.maya.texting.includes(rawSecret), false);
        assert.ok(m.cast.maya.texting.includes('[redacted]'));
        assert.equal(m.cast.pendingnpc, undefined);
        assert.equal(m.currentPov, 'maya');
        assert.equal(m.povFromMesId, null);
        assert.deepEqual(m.rules, []);
    }

    // 6f. apps: trustPermissions false vs true, preserving unchanged target perms & phone feeds
    {
        const { m, getAiCalls, disk } = setupWithSib();
        IDX.rawSettings().apps.limits.requireUserGesture = false;
        const rawSnap = JSON.stringify(IDX.rawSettings());
        m.appProfiles = {
            'x-local': {
                id: 'x-local', label: 'Local', source: 'custom', html: '<p>L</p>',
                permissions: { ai: 'allow', wallet: 'allow' },
                limits: { requireUserGesture: false, allowedFlags: ['keep'] },
            },
        };
        m.appCadence = [{ id: 'cad-local', app: 'x-local', every: 3, enabled: true, paused: false, isSubscription: true, last: 12, lastDay: 4, runs: 2 }];
        m.appFlags = { local_keep: 'stay' };
        m.phones = { maya: { apps: [], feeds: { news: [{ id: 'keep-n', title: 'Keep me' }] }, appState: { local: 1 } } };
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['apps'], trustPermissions: false });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['apps']);
        assert.deepEqual(m.appProfiles['x-local'].permissions, { ai: 'allow', wallet: 'allow' });
        assert.deepEqual(m.appProfiles['x-local'].limits, { requireUserGesture: false, allowedFlags: ['keep'] });
        assert.notEqual(m.appProfiles['x-ledger'].permissions.ai, 'allow');
        assert.equal(m.appProfiles['x-ledger'].permissions.wallet, 'off');
        assert.equal(m.appProfiles['x-ledger'].limits.requireUserGesture, true);
        assert.equal(m.appProfiles['x-ledger'].limits.allowedFlags, undefined);
        assert.equal(m.appProfiles['x-ledger'].imported, true);
        // Per-phone-only scanner gets a seeded hardened profile (H3)
        assert.ok(m.appProfiles['x-scanner']);
        assert.equal(m.appProfiles['x-scanner'].imported, true);
        assert.equal(IDX.getAppPermissions('x-scanner').images, 'ask');
        assert.equal(IDX.getAppPermissions('x-scanner').wallet, 'off');
        assert.equal(IDX.getAppLimits('x-scanner').requireUserGesture, true);
        // appCadence counters reset & untrusted subscription disabled/paused; local untouched (H2)
        const cadLocal = m.appCadence.find(c => c.id === 'cad-local');
        assert.equal(cadLocal.enabled, true);
        assert.equal(cadLocal.paused, false);
        assert.equal(cadLocal.last, 12);
        const cad1 = m.appCadence.find(c => c.id === 'cad1');
        assert.equal(cad1.enabled, true);
        assert.equal(cad1.last, null);
        assert.equal(cad1.lastDay, null);
        assert.equal(cad1.runs, 0);
        const cadSub = m.appCadence.find(c => c.id === 'cad-sub');
        assert.equal(cadSub.enabled, false);
        assert.equal(cadSub.paused, true);
        assert.equal(cadSub.last, null);
        assert.equal(cadSub.lastDay, null);
        assert.equal(cadSub.runs, 0);
        assert.equal(cadSub.triggers[0].fired, undefined);
        assert.equal(cadSub.triggers[0].count, undefined);
        assert.ok(r.warnings.some(w => /cadence/i.test(w)));
        // appFlags restricted to app:-prefixed under !trustPermissions; untouched target flag preserved (L8)
        assert.deepEqual(m.appFlags, { local_keep: 'stay', 'app:x-ledger:mode': 'dark' });
        assert.ok(r.warnings.some(w => /non-namespaced app flag/i.test(w)));
        assert.equal(m.phones.maya.apps.length, 1);
        assert.deepEqual(m.phones.maya.feeds.news, [{ id: 'keep-n', title: 'Keep me' }]);
        assert.deepEqual(m.phones.maya.appState, { local: 1 });
        assert.deepEqual(m.rules, []);
        assert.deepEqual(m.events, []);
        assert.equal(getAiCalls(), 0);
        assert.equal(JSON.stringify(IDX.rawSettings()), rawSnap);
        assert.equal(toasts.length, 0);
        assert.equal(disk.writes.length, 0);
    }
    {
        const { m, assertClean } = setupWithSib();
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['apps'], trustPermissions: true });
        assert.equal(r.ok, true);
        assert.equal(m.appProfiles['x-ledger'].permissions.ai, 'allow');
        assert.equal(m.appProfiles['x-ledger'].limits.requireUserGesture, false);
        assert.equal(m.appCadence.find(c => c.id === 'cad-sub').enabled, true);
        assert.equal(m.appCadence.find(c => c.id === 'cad-sub').paused, false);
        assert.equal(m.appCadence.find(c => c.id === 'cad-sub').last, null);
        assert.equal(m.appFlags.global_flag, 'yes');
        assertClean();
    }

    // 6g. rules + events (runtime reset, once-only preserved, <think>-split scrubbed, app-owned disabled when untrusted)
    {
        const { m } = setupWithSib();
        const r = await IDX.applySiblingCarryOver('sib-1', { sections: ['rules'], trustPermissions: false });
        assert.equal(r.ok, true);
        assert.deepEqual(r.applied, ['rules']);
        assert.equal(m.rules.length, 2);
        assert.equal(m.events.length, 2);
        const r1 = m.rules.find(x => x.id === 'r1');
        assert.equal(r1.fired, false);
        assert.equal(r1.lastTurn, null);
        assert.equal(r1.firedAt, undefined);
        assert.equal(r1.count, undefined);
        assert.equal(r1.fromTurn, undefined);
        assert.equal(r1.stageTurn, undefined);
        assert.equal(r1.cooldown, undefined);
        assert.deepEqual(r1.state, { runs: 0, lastTurn: null, day: null, today: 0, delayedUntil: null });
        assert.equal(r1.triggers[0].n, 3);
        assert.equal(r1.triggers[0].lastTurn, undefined);
        assert.equal(r1.triggers[0].count, undefined);
        assert.equal(r1.then.text.includes(secret), false);
        assert.equal(r1.then.text.includes(rawSecret), false);
        assert.equal(m.rules.find(x => x.id === 'r-app').enabled, false);
        const e1 = m.events.find(x => x.id === 'e1');
        assert.equal(e1.enabled, false); // spent/disabled event stays off with count warning (M9)
        assert.ok(r.warnings.some(w => /1 disabled or previously spent event/i.test(w)));
        assert.equal(e1.runs, 0);
        assert.equal(e1.cooldownTurns, 6);
        assert.equal(e1.fired, undefined);
        assert.equal(e1.firedAt, undefined);
        assert.equal(e1.state.lastTurn, null);
        assert.equal(e1.state.bonus, 0);
        assert.equal(e1.state.level, 0);
        assert.equal(e1.prompt.includes(rawSecret), false);
        assert.equal(m.events.find(x => x.id === 'e-hidden').enabled, false);
        assert.deepEqual(m.appProfiles, {});
    }
    {
        const { m } = setupWithSib();
        await IDX.applySiblingCarryOver('sib-1', { sections: ['rules'], trustPermissions: true });
        assert.equal(m.rules.find(x => x.id === 'r-app').enabled, true);
        assert.equal(m.events.find(x => x.id === 'e-hidden').enabled, true);
    }

    // 6h. replace requires confirmReplace when target has data, and ONLY replaces selected sections
    {
        const { m } = setupWithSib();
        m.blocks = { keep: { key: 'keep', script: '[[PHONE:bob]] stay' } };
        m.turn = 7;
        m.cast = { bob: { id: 'bob', name: 'Bob', kind: 'character' } };
        m.quests = [ARCS.normalizeArc({ id: 'keep-q', name: 'Keep Arc', status: 'active' })];
        m.optInApps = { clock: true };
        m.phoneTheme = { accent: '#999999' };
        m.phones = { maya: { apps: [{ id: 'oldapp', label: 'Old', html: '<p>O</p>' }], feeds: { news: [{ id: 'f1', title: 'Stay' }] }, appState: { k: 1 } } };

        const denied = await IDX.applySiblingCarryOver('sib-1', { sections: ['themes', 'apps'], mode: 'replace' });
        assert.equal(denied.ok, false);
        assert.equal(denied.needsConfirm, true);
        assert.equal(IDX.state.undo.length, 0);
        assert.equal(m.phoneTheme.accent, '#999999');

        const ok = await IDX.applySiblingCarryOver('sib-1', { sections: ['themes', 'apps'], mode: 'replace', confirmReplace: true });
        assert.equal(ok.ok, true);
        assert.equal(m.phoneTheme.pack, packId);
        assert.equal(m.phoneThemes.maya.carrier, 'MayaTel');
        assert.deepEqual(m.optInApps, { clock: true }); // unselected preserved!
        assert.ok(m.cast.bob && !m.cast.maya); // unselected preserved!
        assert.equal(m.quests[0].id, 'keep-q'); // unselected preserved!
        assert.ok(m.blocks.keep); // ephemeral preserved!
        assert.equal(m.turn, 7);
        assert.deepEqual(m.phones.maya.feeds.news, [{ id: 'f1', title: 'Stay' }]);
        assert.deepEqual(m.phones.maya.apps.map(a => a.id), ['scanner']);
    }

    // 6i. Single undoLast() reverts entire 7-section carry-over + no-op pushes 0 undo snapshots
    {
        const { m, assertClean } = setupWithSib();
        m.settingsOverride = { fx: false };
        m.optInApps = { clock: true };
        m.rules = [{ id: 'orig-r', name: 'Orig' }];
        m.hotlines = [{ id: 'orig-h', number: '555-0001', name: 'Orig' }];
        const beforeUndoLen = IDX.state.undo.length;
        const r = await IDX.applySiblingCarryOver('sib-1', {
            sections: OB.CARRY_OVER_SECTION_KEYS,
            mode: 'merge',
        });
        assert.equal(r.ok, true);
        assert.equal(r.applied.length, 7);
        assert.equal(r.counts.rules, 4); // incoming count, excluding orig-r (L1)
        assert.equal(r.counts.cast, 4);  // 2 cast + 1 group + 1 network (L1)
        assert.equal(IDX.state.undo.length, beforeUndoLen + 1);
        assert.equal(IDX.state.undo[IDX.state.undo.length - 1].label, 'Carry over from sibling chat');

        // Re-applying all 7 sections with overwriteMatches: false is a no-op -> 0 new undo snapshots
        const noop = await IDX.applySiblingCarryOver('sib-1', {
            sections: OB.CARRY_OVER_SECTION_KEYS,
            mode: 'merge',
            overwriteMatches: false,
        });
        assert.equal(noop.ok, true);
        assert.deepEqual(noop.applied, []);
        assert.equal(IDX.state.undo.length, beforeUndoLen + 1);
        assertClean();

        // Single undo reverts everything
        assert.equal(IDX.undoLast(), true);
        assert.deepEqual(m.settingsOverride, { fx: false });
        assert.equal(m.phoneTheme, null);
        assert.equal(m.worldDesign, null);
        assert.deepEqual(m.optInApps, { clock: true });
        assert.equal(m.worldSheet, null);
        assert.deepEqual(m.hotlines, [{ id: 'orig-h', number: '555-0001', name: 'Orig' }]);
        assert.deepEqual(m.cast, {});
        assert.deepEqual(m.appProfiles, {});
        assert.deepEqual(m.rules, [{ id: 'orig-r', name: 'Orig' }]);
        assert.deepEqual(m.events, []);
    }

    // 6j. Validation, cross-card, re-entrancy, chatEpoch abort, appsSplit carry-over
    {
        const { m, disk, sib } = setupWithSib();
        assert.equal((await IDX.applySiblingCarryOver('sib-1', { sections: [] })).ok, false);
        assert.equal((await IDX.applySiblingCarryOver('sib-1', { sections: {} })).ok, false);
        assert.equal((await IDX.applySiblingCarryOver('sib-1', { mode: 'bogus' })).ok, false);
        assert.equal((await IDX.applySiblingCarryOver('target-chat')).ok, false);
        assert.equal((await IDX.applySiblingCarryOver('sib-1', { chatEpoch: 999999 })).aborted, true);

        // Cross-card rejection
        IDX.state.media.store.registry['s-other'] = { file: 'sib-1', avatar: 'other.png', group: '' };
        const xc = await IDX.applySiblingCarryOver('sib-1', { sections: ['optInApps'] });
        assert.equal(xc.ok, false);
        assert.equal(xc.crossCard, true);
        const xcOk = await IDX.applySiblingCarryOver('sib-1', { sections: ['optInApps'], allowCrossCard: true });
        assert.equal(xcOk.ok, true);
        delete IDX.state.media.store.registry['s-other'];

        // Re-entrancy guard
        const gate = deferred();
        disk.setOnRead(async () => { await gate.promise; });
        const p1 = IDX.applySiblingCarryOver('sib-1', { sections: ['settings'] });
        const p2 = await IDX.applySiblingCarryOver('sib-1', { sections: ['themes'] });
        assert.equal(p2.ok, false);
        assert.equal(p2.busy, true);
        // Abort p1 via chatEpoch change
        IDX.state.chatEpoch++;
        gate.resolve();
        const r1 = await p1;
        assert.equal(r1.ok, false);
        assert.equal(r1.aborted, true);
        assert.equal(m.settingsOverride, undefined);
        disk.setOnRead(null);

        // appsSplit === 1: valid carry-over restores html/css/js; missing skips apps safely
        const { slim, appsDoc } = AM.splitMemoryApps(sib);
        disk.putJson(AM.chatFiles('sib-split').memory, slim);
        disk.putJson(AM.chatFiles('sib-split').apps, appsDoc);
        const sp = await IDX.applySiblingCarryOver('sib-split', { sections: ['apps'] });
        assert.equal(sp.ok, true);
        assert.equal(m.appProfiles['x-ledger'].html, '<div>Ledger UI</div>');
        assert.equal(m.phones.maya.apps[0].html, '<p>Scan</p>');

        disk.putJson(AM.chatFiles('sib-split-miss').memory, slim);
        const spMiss = await IDX.applySiblingCarryOver('sib-split-miss', { sections: ['apps'], mode: 'replace', confirmReplace: true });
        assert.equal(spMiss.ok, true);
        assert.deepEqual(spMiss.applied, []);
        assert.deepEqual(spMiss.skipped, ['apps']);
        assert.equal(spMiss.skippedReasons.apps, 'apps-unavailable');
        assert.equal(m.appProfiles['x-ledger'].html, '<div>Ledger UI</div>'); // not wiped!

        // Empty sibling no-op leaves newChatPrompted unset & pushes 0 undo snapshots;
        // settingsOverride-only target requires confirmReplace on replace
        const env2 = resetEnv({ chatId: 't-empty' });
        env2.disk.putJson(AM.chatFiles('sib-empty').memory, MEM.emptyMemory('sib-empty'));
        env2.disk.putJson(AM.chatFiles('sib-1').memory, sib);
        const emptyRes = await IDX.applySiblingCarryOver('sib-empty', { sections: ['settings', 'themes'] });
        assert.equal(emptyRes.ok, true);
        assert.deepEqual(emptyRes.applied, []);
        assert.equal(env2.m.newChatPrompted, undefined);
        assert.equal(IDX.state.undo.length, 0);

        env2.m.settingsOverride = { fx: false };
        const ovNeed = await IDX.applySiblingCarryOver('sib-1', { sections: ['settings'], mode: 'replace' });
        assert.equal(ovNeed.needsConfirm, true);
        assert.equal(IDX.state.undo.length, 0);

        // rules merge respects overwriteMatches false vs true
        env2.m.rules = [{ id: 'r1', name: 'Keep local', enabled: true }];
        await IDX.applySiblingCarryOver('sib-1', { sections: ['rules'], overwriteMatches: false });
        assert.equal(env2.m.rules.find(x => x.id === 'r1').name, 'Keep local');
        await IDX.applySiblingCarryOver('sib-1', { sections: ['rules'], overwriteMatches: true });
        assert.equal(env2.m.rules.find(x => x.id === 'r1').name, 'Welcome ping');

        // UID-remapped cast + phoneThemes merge with overwriteMatches: true
        const env3 = resetEnv({ chatId: 't-remap' });
        const remapSib = MEM.emptyMemory('sib-remap');
        const sharedUid = sib.cast.maya.uid;
        remapSib.cast = { mayaold: { id: 'mayaold', uid: sharedUid, name: 'Maya Updated', kind: 'character' } };
        remapSib.phoneThemes = { mayaold: { carrier: 'NewNet' } };
        env3.disk.putJson(AM.chatFiles('sib-remap').memory, remapSib);
        env3.m.cast = { maya: { id: 'maya', uid: sharedUid, name: 'Maya Local', kind: 'character' } };
        env3.m.phoneThemes = { maya: { carrier: 'OldNet' } };
        const rmRes = await IDX.applySiblingCarryOver('sib-remap', { sections: ['cast', 'themes'], overwriteMatches: true });
        assert.equal(rmRes.ok, true);
        assert.equal(env3.m.cast.maya.name, 'Maya Updated');
        assert.equal(env3.m.phoneThemes.maya.carrier, 'NewNet');

        // Failed staged import leaves target memory and undo stack untouched, redacting secrets & spoilers
        const env4 = resetEnv({ chatId: 't-fail' });
        env4.disk.putJson(AM.chatFiles('sib-1').memory, sib);
        let failMsg = `staged boom ${secret} ${rawSecret}`;
        const failApi = OB.createOnboardingApi(() => ({
            state: IDX.state,
            mem: () => env4.m,
            S: () => ({ ai: { customKey: secret } }),
            rawSettings: () => ({ ai: { customKey: rawSecret } }),
            ctx: () => stCtx,
            defaults: IDX.api.DEFAULTS,
            stripSettingsSecrets: IDX.stripSettingsSecrets,
            extraHost: () => ({
                origin: () => 'http://127.0.0.1:8000',
                appHost: () => ({ ctx: () => stCtx }),
                redactSecrets: t => t,
                migrateImportedMemory: () => { throw new Error(failMsg); },
            }),
            snapshot: () => { throw new Error('snapshot must not be called on failure'); },
            saveMemory: () => { throw new Error('saveMemory must not be called on failure'); },
            rebuildEngine: () => {},
        }), () => IDX.api);
        const failRes = await failApi.applySiblingCarryOver('sib-1', { sections: ['settings', 'cast'] });
        assert.equal(failRes.ok, false);
        assert.equal(failRes.error.includes(secret), false);
        assert.equal(failRes.error.includes(rawSecret), false);
        assert.equal(env4.m.settingsOverride, undefined);
        assert.deepEqual(env4.m.cast, {});
        assert.equal(IDX.state.undo.length, 0);

        // Spoiler straddling 160-char and 240-char boundaries is redacted before slicing
        for (const pad of [150, 235]) {
            failMsg = `${'x'.repeat(pad)}ARC_PREMISE_SPOILER_777`;
            const spFail = await failApi.applySiblingCarryOver('sib-1', { sections: ['cast'] });
            assert.equal(spFail.ok, false);
            assert.equal(spFail.error.includes('ARC_PREMISE'), false);
            assert.equal(spFail.error.includes('xxxx'), false);
        }
    }
});

/* ------------------------------------------------------------------ 7. applyFreshChatSetup */

test('P6E.1 [7]: applyFreshChatSetup strictly chat-scoped, validation, single undo & 0 AI calls', () => {
    const env = resetEnv({ chatId: 'fresh-1' });
    const { m } = env;
    m.cast = {
        maya: { id: 'maya', name: 'Maya', kind: 'character' },
        corp: { id: 'corp', name: 'Corp', kind: 'entity' },
        myst: { id: 'myst', name: 'Myst', kind: 'mystery', mystery: { revealed: false } },
        mystRev: { id: 'mystRev', name: 'MystRev', kind: 'mystery', mystery: { revealed: true } },
        pend: { id: 'pend', name: 'Pend', kind: 'character', pending: true },
        hid: { id: 'hid', name: 'Hid', kind: 'character', hideFromMe: true },
    };
    const rawBefore = JSON.stringify(IDX.rawSettings());

    // Rejects invalid activePov & clock with 0 mutations & 0 undo snapshots
    for (const badPov of ['corp', 'myst', 'mystRev', 'pend', 'hid', 'missing', 'constructor']) {
        const r = IDX.applyFreshChatSetup({ activePov: badPov, overrides: { 'weather.units': 'F' } });
        assert.equal(r.ok, false, `Expected activePov=${badPov} rejected`);
        assert.equal(m.settingsOverride, undefined);
        assert.equal(IDX.state.undo.length, 0);
    }
    for (const badClock of [{ date: '2026-02-30' }, { date: '03-14' }, { day: 0 }, { day: 1.5 }, { day: '2' }, { time: '25:00' }, { time: '9am' }]) {
        const r = IDX.applyFreshChatSetup({ clock: badClock });
        assert.equal(r.ok, false);
        assert.equal(IDX.state.undo.length, 0);
    }
    assert.equal(IDX.applyFreshChatSetup({}, { chatEpoch: IDX.state.chatEpoch + 1 }).aborted, true);
    assert.equal(IDX.applyFreshChatSetup({}, { chatId: 'other' }).aborted, true);

    // Full valid setup + disallowed/invalid overrides & optInApps rejected with warnings
    const res = IDX.applyFreshChatSetup({
        clock: { date: '2026-07-04', day: 3, time: '8:05' },
        activePov: 'maya',
        overrides: {
            'weather.climate': 'desert',
            'weather.units': 'F',
            'weather.autoWeatherAlerts': true,
            'style.perspective': 'thirdLimited',
            'style.narrator': 'unreliable',
            'style.strictPov': true,
            'narrator.povHandoff.enabled': true,
            'narrator.povHandoff.tier': 'world',
            'narrator.povHandoff.phoneComms': false,
            'ai.auto': false,
            'ai.pauseBackground': true,
            'photos.callbacks.enabled': false,
            'onboarding.newChatPrompt': false,
            'ai.customKey': 'sk-nope',
            'ai.customUrl': 'https://nope.example',
            onboarding: { newChatPrompt: false },
        },
        optInApps: {
            wallet: true,
            maps: false,
            music: 'inherit',
            clock: 'bad',
            unknownApp: true,
        },
    });
    assert.equal(res.ok, true);
    assert.equal(res.changed, true);
    assert.equal(IDX.state.undo.length, 1);
    assert.equal(m.newChatPrompted, true);
    assert.equal(m.clock.date, '2026-07-04');
    assert.equal(m.clock.day, 3);
    assert.equal(m.clock.time, '08:05');
    assert.equal(m.currentPov, 'maya');
    assert.ok(m.weather && m.weather.days && m.weather.days['2026-07-04']);
    assert.deepEqual(m.optInApps, { wallet: true, maps: false });
    assert.equal(m.settingsOverride.onboarding, undefined);
    assert.equal(m.settingsOverride.ai.customKey, undefined);
    assert.equal(m.settingsOverride.ai.customUrl, undefined);
    assert.equal(res.appliedOverrides.length, 12);
    assert.ok(res.rejected.includes('onboarding.newChatPrompt'));
    assert.ok(res.rejected.includes('ai.customKey'));
    assert.ok(res.rejected.includes('optInApps.clock'));
    assert.ok(res.rejected.includes('optInApps.unknownApp'));
    assert.equal(JSON.stringify(res.warnings).includes('sk-nope'), false);
    assert.equal(JSON.stringify(IDX.rawSettings()), rawBefore); // byte-for-byte unchanged!

    // Invalid enum rejected with 0 undo snapshot on no-op
    const badEnum = IDX.applyFreshChatSetup({
        overrides: { 'weather.units': 'K', 'style.narrator': 'bogus', 'narrator.povHandoff.tier': 'nope', 'ai.auto': 'false' },
    });
    assert.equal(badEnum.ok, true);
    assert.equal(badEnum.changed, false);
    assert.equal(IDX.state.undo.length, 1);
    assert.equal(m.settingsOverride.weather.units, 'F');

    // null clears override, '' clears activePov with lock: false, 'inherit' clears optInApp, preserves user-pinned weather day & areaDays
    m.povLocked = true;
    m.weather.days['2026-07-04'] = { cond: 'sentinel_old', hi: 111, lo: 99, src: 'model' };
    m.weather.days['2026-07-05'] = { cond: 'storm', hi: 60, lo: 50, src: 'user' };
    m.weather.areaDays = {
        harbor: {
            '2026-07-04': { cond: 'clear', hi: 90, lo: 70, src: 'model' },
            '2026-07-05': { cond: 'fog', hi: 55, lo: 48, src: 'user' },
        },
        dunes: {
            '2026-07-04': { cond: 'clear', hi: 105, lo: 80, src: 'model' },
        },
    };
    IDX.state.settingsScope = 'chat';
    const clr = IDX.applyFreshChatSetup({
        activePov: '',
        overrides: { 'weather.units': null, 'weather.climate': 'coastal' },
        optInApps: { wallet: 'inherit', maps: null },
    });
    IDX.state.settingsScope = 'global';
    assert.deepEqual(m.weather.days['2026-07-05'], { cond: 'storm', hi: 60, lo: 50, src: 'user' });
    assert.ok(m.weather.days['2026-07-04'] && m.weather.days['2026-07-04'].cond !== 'sentinel_old');
    assert.equal(m.weather.climate, 'coastal');
    assert.deepEqual(m.weather.areaDays, { harbor: { '2026-07-05': { cond: 'fog', hi: 55, lo: 48, src: 'user' } } });
    assert.equal(PEA.OPT_IN_APP_IDS.length, 5);
    assert.equal(clr.ok, true);
    assert.equal(clr.changed, true);
    assert.equal(m.currentPov, '');
    assert.equal(m.povLocked, false);
    assert.equal(m.settingsOverride.weather.units, undefined);
    assert.equal(m.settingsOverride.weather.climate, 'coastal');
    assert.deepEqual(m.optInApps, {});
    assert.equal(JSON.stringify(IDX.rawSettings()), rawBefore);

    // Undo both steps cleanly (startSet restored, setupPending recomputed, newChatPrompted stays true to avoid re-nag)
    assert.equal(IDX.undoLast(), true);
    assert.equal(m.settingsOverride.weather.units, 'F');
    assert.equal(m.currentPov, 'maya');
    assert.equal(m.povLocked, true);
    assert.equal(IDX.undoLast(), true);
    assert.equal(m.settingsOverride, undefined);
    assert.equal(m.clock.date, null);
    assert.equal(m.startSet, undefined);
    assert.equal(m.currentPov, undefined);
    assert.equal(m.povLocked, undefined);
    assert.equal(m.weather, undefined);
    assert.deepEqual(m.alerts, []);
    assert.equal(IDX.state.setupPending, true);
    assert.equal(m.newChatPrompted, true);
    assert.deepEqual(m.optInApps, {});
    assert.equal(JSON.stringify(IDX.rawSettings()), rawBefore);

    // markPrompted: false & snapshot: false
    delete m.newChatPrompted;
    const undoBefore = IDX.state.undo.length;
    const noSnap = IDX.applyFreshChatSetup({ overrides: { 'ai.auto': false } }, { markPrompted: false, snapshot: false });
    assert.equal(noSnap.ok, true);
    assert.equal(noSnap.changed, true);
    assert.equal(m.newChatPrompted, undefined);
    assert.equal(IDX.state.undo.length, undoBefore);
    assert.equal(env.getAiCalls(), 0);
});

/* ------------------------------------------------------------------ 8. Export Parity & bindOnboardingEvents */

test('P6E.1 [8]: api.* & named export parity, onboardingStatus & bindOnboardingEvents', async () => {
    const env = resetEnv({ chatId: 'bind-chat' });
    const expectedKeys = [
        'ONBOARDING', 'ONBOARDING_VERSION', 'DEFAULT_ONBOARDING',
        'MAX_SIBLING_CANDIDATES', 'MAX_SIBLING_FILE_BYTES', 'SIBLING_PROBE_CONCURRENCY',
        'CARRY_OVER_SECTIONS', 'CARRY_OVER_SECTION_KEYS', 'FRESH_SETUP_OVERRIDE_KEYS',
        'defaultOnboardingSettings', 'normalizeOnboardingSettings', 'isSafeChatFileRef',
        'shouldPromptNewChat', 'sanitizeSettingsOverride',
        'registerOnboardingOpeners', 'getOnboardingOpeners', 'resetOnboardingRuntime',
        'bindOnboardingEvents', 'onAppReady', 'onChatCreated',
        'markWelcomeSeen', 'setOnboardingSettings', 'markNewChatPrompted',
        'openWelcomeWalkthrough', 'openNewChatSetup', 'onboardingStatus',
        'listSiblingChats', 'inspectSiblingChat', 'applySiblingCarryOver', 'applyFreshChatSetup',
    ];
    for (const k of expectedKeys) {
        assert.notEqual(IDX[k], undefined, `Missing named export ${k}`);
        assert.equal(IDX.api[k], IDX[k], `Mismatch on api.${k}`);
    }
    assert.equal(IDX.api.ONBOARDING, OB);
    assert.equal(OB.CARRY_OVER_SECTIONS.length, 7);
    assert.deepEqual(
        OB.CARRY_OVER_SECTIONS.filter(s => s.defaultOn).map(s => s.key),
        ['settings', 'themes', 'optInApps'],
    );
    assert.equal(OB.FRESH_SETUP_OVERRIDE_KEYS.length, 12);

    // Mock eventSource with on-only (one-shot self-removal) + CHAT_CREATED + GROUP_CHAT_CREATED
    const map = new Map();
    const mockEs = {
        on(ev, fn) { if (!map.has(ev)) map.set(ev, []); map.get(ev).push(fn); },
        off(ev, fn) { map.set(ev, (map.get(ev) || []).filter(x => x !== fn)); },
        emit(ev) { for (const fn of (map.get(ev) || []).slice()) fn(); },
    };
    const mockEt = { APP_READY: 'app_ready', CHAT_CREATED: 'chat_created', GROUP_CHAT_CREATED: 'group_chat_created' };
    let wCount = 0;
    const ncEvents = [];
    IDX.registerOnboardingOpeners({
        welcome: async () => { wCount++; return true; },
        newChat: async (_api, info) => { ncEvents.push(info); return true; },
    });
    assert.equal(IDX.bindOnboardingEvents({ eventSource: mockEs }, mockEt), true);
    assert.equal(IDX.bindOnboardingEvents({ eventSource: mockEs }, mockEt), false); // deduped
    mockEs.emit('app_ready');
    assert.equal((map.get('app_ready') || []).length, 0, 'on-only APP_READY listener self-removes');
    await tick(20);
    assert.equal(wCount, 1);
    assert.equal(IDX.onboardingStatus().appReady, true);
    // Second emit after resetting welcomeSeen must NOT re-trigger one-shot APP_READY
    IDX.rawSettings().onboarding.welcomeSeen = false;
    mockEs.emit('app_ready');
    await tick(20);
    assert.equal(wCount, 1);
    IDX.rawSettings().onboarding.welcomeSeen = true;

    // Emit chat_created and group_chat_created through mockEs
    ncEvents.length = 0;
    stCtx.groupId = 'grp-ev';
    stCtx.groups = [{ id: 'grp-ev', name: 'EvCrew', members: ['a.png', 'b.png'], chats: [] }];
    stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }];
    env.m.newChatPrompted = false;
    mockEs.emit('group_chat_created');
    await tick(45);
    assert.equal(ncEvents.length, 1);
    assert.equal(ncEvents[0].group, true);
    stCtx.groupId = '';
    stCtx.chat = [{ mes: 'hi' }];
    env.m.newChatPrompted = false;
    mockEs.emit('chat_created');
    await tick(45);
    assert.equal(ncEvents.length, 2);
    assert.equal(ncEvents[1].group, false);

    OB.resetOnboardingRuntime();
    assert.equal((map.get('chat_created') || []).length, 0);
    assert.equal((map.get('group_chat_created') || []).length, 0);
    assert.equal(IDX.rawSettings().onboarding.welcomeSeen, true); // reset does not clear welcomeSeen

    // Mock eventSource with once()
    let onceUsed = false;
    const onceEs = {
        once(ev, fn) { if (ev === 'app_ready') onceUsed = true; this._fn = fn; },
        on() {},
    };
    assert.equal(IDX.bindOnboardingEvents({ eventSource: onceEs }, mockEt), true);
    assert.equal(onceUsed, true);
    OB.resetOnboardingRuntime();

    // Missing APP_READY (and non-string truthy APP_READY) schedules short fallback timer
    for (const badEt of [{}, { APP_READY: true }, { APP_READY: 123 }]) {
        const noReadyEs = { on() {} };
        assert.equal(IDX.bindOnboardingEvents({ eventSource: noReadyEs }, badEt), true);
        assert.equal(IDX.onboardingStatus().appReady, false);
        await tick(120);
        assert.equal(IDX.onboardingStatus().appReady, true);
        OB.resetOnboardingRuntime({ clearOpeners: true });
    }

    // Wired inside jQuery(async () => ...) via readyCallbacks (with APP_READY present, no stray popup after >25 ms)
    const prevEvents = new Map([...events.entries()].map(([k, v]) => [k, v.slice()]));
    const prevEt = Object.assign({}, stCtx.eventTypes);
    const settingsHost = makeEl('div');
    elements.set('#extensions_settings', settingsHost);
    const prevChat = stCtx._chatId;
    stCtx._chatId = '';
    IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
    try {
        stCtx.eventTypes.APP_READY = 'app_ready';
        stCtx.eventTypes.CHAT_CREATED = 'chat_created';
        stCtx.eventTypes.GROUP_CHAT_CREATED = 'group_chat_created';
        await readyCallbacks[0]();
        assert.ok((events.get('app_ready') || []).length >= 1);
        assert.ok((events.get('chat_created') || []).length >= 1);
        assert.ok((events.get('group_chat_created') || []).length >= 1);
        await tick(60);
        assert.equal(IDX.onboardingStatus().appReady, false);
        assert.equal(env.getPopups(), 0);
    } finally {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        elements.delete('#extensions_settings');
        stCtx._chatId = prevChat;
        stCtx.eventTypes = prevEt;
        events.clear();
        for (const [k, v] of prevEvents.entries()) events.set(k, v);
    }
    assert.equal(env.getAiCalls(), 0);
});

/* ------------------------------------------------------------------ 9. 6E-1A T2: sanitizeSettingsOverride & cleanLabel */

test('P6E.1 [9]: sanitizeSettingsOverride hardening (dotted keys, allowedFlags, style, books, cycles, tiers, cleanLabel)', () => {
    resetEnv();
    const secret = 'sk-live-straddle1234567890abcdef';
    IDX.rawSettings().ai.customKey = secret;

    // Literal dotted top-level keys rejected (M2)
    const dotted = IDX.sanitizeSettingsOverride({
        'ai.tokensByKind': { expand: 500 },
        'canon.desAuto': true,
        'apps.limits': { maxCallsPerTurn: 10 },
        'apps.allowedFlags': ['f1'],
        'narrator.povHandoff': { enabled: true },
    }, { trustPermissions: true });
    assert.deepEqual(dotted.override, {});
    assert.equal(dotted.count, 0);
    assert.equal(dotted.dropped, 5);

    // Partial opts.defaults respected (M2)
    const partial = OB.sanitizeSettingsOverride({
        weather: { units: 'F' },
        actions: [{ label: 'Hi', prompt: 'Say hi' }],
        ai: { tokensByKind: { expand: 500 } },
        feeds: { schedule: { news: { mode: 'day' } }, tokens: { news: 800 } },
    }, { defaults: { weather: { units: 'C' }, ai: {}, feeds: {} } });
    assert.deepEqual(partial.override, { weather: { units: 'F' }, feeds: { tokens: { news: 800 } } });
    assert.ok(partial.dropped >= 3);

    // _-prefixed dynamic-map keys dropped (L8)
    const under = IDX.sanitizeSettingsOverride({
        ai: { tokensByKind: { _priv: 100, expand: 200 }, tierByKind: { _priv: 'fast', expand: 'fast' } },
        feeds: { tokens: { _priv: 100, news: 300 }, schedule: { _priv: { mode: 'day' }, news: { mode: 'day' } } },
        canon: { books: { _priv: { mode: 'override' }, GoodBook: { mode: 'override' } } },
        apps: { limits: { _priv: 1, maxCallsPerTurn: 2 } },
    });
    assert.deepEqual(under.override.ai, { tokensByKind: { expand: 200 }, tierByKind: { expand: 'fast' } });
    assert.deepEqual(under.override.feeds, { tokens: { news: 300 }, schedule: { news: { mode: 'day' } } });
    assert.deepEqual(under.override.canon, { books: { GoodBook: { mode: 'override' } } });
    assert.deepEqual(under.override.apps, { limits: { maxCallsPerTurn: 2 } });

    // apps.allowedFlags & apps.limits.allowedFlags normalized via AB.normalizeAllowedFlags + 13-key isBadKey (M3)
    const manyFlags = ['__proto__', 'toString', 'valueOf', 'app:x', 'fired:e1', 'bad flag!', '', 'dup', 'dup'];
    for (let i = 0; i < 60; i++) manyFlags.push(`flag_${i}`);
    const afRes = IDX.sanitizeSettingsOverride({
        apps: {
            allowedFlags: manyFlags,
            limits: { allowedFlags: ['toString', 'valueOf', 'app:z', 'fired:z', 'ok_flag', ''] },
        },
    }, { trustPermissions: true });
    assert.equal(afRes.override.apps.allowedFlags.length, 50);
    assert.equal(afRes.override.apps.allowedFlags[0], 'dup');
    for (const bad of ['__proto__', 'toString', 'valueOf', 'app:x', 'fired:e1', 'bad flag!']) {
        assert.equal(afRes.override.apps.allowedFlags.includes(bad), false);
    }
    assert.deepEqual(afRes.override.apps.limits.allowedFlags, ['ok_flag']);
    assert.equal(afRes.dropped, (manyFlags.length - 50) + 5);

    // All-invalid arrays omitted; explicit [] preserved (L10)
    const allBad = IDX.sanitizeSettingsOverride({
        actions: [{ bad: true }, null],
        canon: { ranking: ['bogus', 'toString', ''] },
        apps: { allowedFlags: ['toString', 'app:x'], limits: { allowedFlags: ['fired:1'] } },
    }, { trustPermissions: true });
    assert.deepEqual(allBad.override, {});
    assert.equal(allBad.count, 0);
    assert.ok(allBad.dropped >= 8);
    const expEmpty = IDX.sanitizeSettingsOverride({ actions: [], canon: { ranking: ['lore', 'story', 'lore', 'bad'] } });
    assert.deepEqual(expEmpty.override.actions, []);
    assert.deepEqual(expEmpty.override.canon.ranking, ['lore', 'story']);

    // style.* enum validation (M4)
    const stBad = IDX.sanitizeSettingsOverride({
        style: { perspective: 'toString', plot: 'constructor', narrator: 'valueOf', world: 'immersive' },
    });
    assert.deepEqual(stBad.override, { style: { world: 'immersive' } });
    assert.equal(stBad.dropped, 3);

    // lore.sources.*.book, canon.books, images.folder (M5)
    for (const badBook of ['../x', 'a/b', 'a\\b', 'a%2e%2eb', 'a%252fb', ' . ', 'toString', 'a\nb', 'x'.repeat(161), `Book ${secret}`]) {
        const br = IDX.sanitizeSettingsOverride({
            lore: { sources: { world: { book: badBook } } },
            canon: { books: { [badBook]: { mode: 'edit', allowEdit: true, auto: true } } },
        });
        assert.deepEqual(br.override, {}, `Expected book rejected: ${badBook.slice(0, 30)}`);
    }
    const okBook = IDX.sanitizeSettingsOverride({
        lore: { sources: { world: { book: 'Harbor Lore' }, chars: { book: '' } } },
        images: { folder: '../../etc', enabled: true },
        npcs: { narrator: true },
    });
    assert.equal(okBook.override.lore.sources.world.book, 'Harbor Lore');
    assert.equal(okBook.override.images.folder, undefined);
    assert.equal(okBook.override.images.enabled, true);
    assert.equal(okBook.override.npcs.narrator, true); // L11 boolean npcs.narrator
    const emptyBook = IDX.sanitizeSettingsOverride({ lore: { sources: { world: { book: '' } } } });
    assert.equal(emptyBook.override.lore.sources.world.book, '');

    // Cycles in narrator.povHandoff, feeds.schedule, ai.tiers, canon.books (L9)
    const cyc = { enabled: true };
    cyc.narrator = { povHandoff: cyc };
    const sched = { mode: 'day' };
    sched.news = sched;
    cyc.feeds = { schedule: sched };
    const tiers = { customModel: 'x' };
    tiers.fast = tiers;
    cyc.ai = { tiers };
    const books = { auto: true };
    books.Main = books;
    cyc.canon = { books };
    const cycRes = IDX.sanitizeSettingsOverride(cyc);
    assert.deepEqual(cycRes.override, { enabled: true });

    // Tier clamping/enums + profileId preserved + extra DENIED_CRED_KEY_RE keys (N2)
    const tierRes = IDX.sanitizeSettingsOverride({
        ai: {
            profileId: 'prof-1',
            tiers: {
                fast: {
                    source: 'profile', fallbackTier: 'fast', retry429: 99, backoffMs: 999_999,
                    profileId: 'prof-2', fallbackProfileId: 'prof-3',
                },
                strong: { source: 'bogus', fallbackTier: 'standard', retry429: 2.9, backoffMs: 500 },
            },
        },
    });
    assert.equal(tierRes.override.ai.profileId, 'prof-1');
    assert.deepEqual(tierRes.override.ai.tiers.fast, {
        source: 'profile', retry429: 3, backoffMs: 60000, profileId: 'prof-2', fallbackProfileId: 'prof-3',
    });
    assert.deepEqual(tierRes.override.ai.tiers.strong, { fallbackTier: 'standard', retry429: 2, backoffMs: 500 });
    const extraCred = OB.sanitizeSettingsOverride(
        { apiUrl: 'x', proxyUrl: 'x', serverUrl: 'x', webhookUrl: 'x', passphrase: 'x', passHash: 'x', ok: 'y' },
        { defaults: { apiUrl: '', proxyUrl: '', serverUrl: '', webhookUrl: '', passphrase: '', passHash: '', ok: '' } },
    );
    assert.deepEqual(extraCred.override, { ok: 'y' });

    // cleanLabel >64 KB <think> + straddling secret returns '' (L12)
    const padLen = 65_536 - '<think></think>'.length - 8;
    const hugeName = `<think>${'a'.repeat(padLen)}</think>${secret}`;
    assert.ok(hugeName.length > 65_536);
    stCtx.characters = [{ name: hugeName, avatar: 'maya.png' }];
    stCtx.name2 = '';
    const st = IDX.onboardingStatus();
    assert.equal(st.target.name, '');
});

/* ------------------------------------------------------------------ 10. 6E-1A T3 + 6E-2A/2B: Triggers, Queue & Settings */

test('P6E.1 [10]: triggers, pendingCreated lifecycle, handoffs, aborted/jumped openers, early APP_READY & meaningfulness', async () => {
    const env = resetEnv({ chatId: 't3-a' });

    // welcomeVersion: -0 & S() migration of corrupt field types (L2, N1)
    assert.equal(Object.is(OB.normalizeOnboardingSettings({ welcomeVersion: -0 }).welcomeVersion, 0), true);
    assert.equal(Object.is(IDX.setOnboardingSettings({ welcomeVersion: -0 }).onboarding.welcomeVersion, 0), true);
    assert.equal(Object.is(IDX.markWelcomeSeen({ version: -0 }).onboarding.welcomeVersion, 0), true);
    stCtx.extensionSettings = { phone_sim: { onboarding: { welcomeSeen: 'yes', welcomeVersion: -1, newChatPrompt: 'false' } } };
    const migrated = IDX.S();
    assert.deepEqual(migrated.onboarding, { welcomeSeen: false, welcomeVersion: 0, newChatPrompt: false });
    stCtx.extensionSettings = { phone_sim: { onboarding: { welcomeSeen: false, welcomeVersion: -0, newChatPrompt: true } } };
    assert.equal(Object.is(IDX.S().onboarding.welcomeVersion, 0), true);

    // setOnboardingSettings validates patch before calling S() (N1)
    let sCalled = 0;
    const valApi = OB.createOnboardingApi(() => ({
        state: IDX.state,
        S: () => { sCalled++; return IDX.S(); },
        rawSettings: IDX.rawSettings,
    }), () => IDX.api);
    assert.equal(valApi.setOnboardingSettings({ welcomeVersion: -2 }).ok, false);
    assert.equal(sCalled, 0);

    // registerOnboardingOpeners atomicity (L4)
    const origW = async () => true;
    IDX.registerOnboardingOpeners({ welcome: origW });
    assert.throws(() => IDX.registerOnboardingOpeners({ welcome: async () => false, newChat: 'bad' }));
    assert.equal(IDX.getOnboardingOpeners().welcome, origW);
    assert.equal(IDX.getOnboardingOpeners().newChat, null);

    // markNewChatPrompted({ value: undefined }) defaults to true + blank m.chatId & numeric 0 chatId (L5, L6, 6E-2B #1)
    const blankM = MEM.emptyMemory('');
    IDX.state.memory.mem = blankM;
    IDX.state.memory.chatId = 'fallback-id';
    const mpUndef = IDX.markNewChatPrompted({ chatId: 'fallback-id', value: undefined });
    assert.equal(mpUndef.ok, true);
    assert.equal(mpUndef.newChatPrompted, true);
    assert.equal(mpUndef.chatId, 'fallback-id');
    assert.equal(IDX.onboardingStatus().chatId, 'fallback-id');
    blankM.chatId = 0;
    assert.equal(IDX.onboardingStatus().chatId, '0');
    assert.equal(IDX.markNewChatPrompted({ chatId: '0', value: false }).ok, true);
    assert.equal(IDX.markNewChatPrompted({ chatId: 'fallback-id' }).aborted, true);
    // Strict === true alignment on newChatPrompted (L5)
    blankM.newChatPrompted = 'false';
    const baseS = { enabled: true, onboarding: { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true } };
    assert.equal(IDX.onboardingStatus().newChatPrompted, false);
    assert.equal(IDX.shouldPromptNewChat(blankM, baseS, { chat: [] }), true);

    // isMeaningfulForOnboarding extra fields + __proto__ safety + apps.allowedFlags-only override (M8, N4)
    const extraCases = [
        ['appSkins', m => { m.appSkins = { chats: { label: 'X' } }; }],
        ['homeLayout', m => { m.homeLayout = { dock: ['chats'] }; }],
        ['homeLayouts', m => { m.homeLayouts = { maya: { dock: ['chats'] } }; }],
        ['deviceState', m => { m.deviceState = { maya: { passcode: '1234' } }; }],
        ['world', m => { m.world = { networkName: 'Net' }; }],
        ['forumBoards', m => { m.forumBoards = [{ id: 'b1', name: 'B' }]; }],
        ['appCadence', m => { m.appCadence = [{ id: 'c1', every: 3 }]; }],
        ['ws.locked', m => { m.worldSheet = { sections: { setting: { text: '', locked: true } }, updated: null }; }],
        ['ws.lore', m => { m.worldSheet = { sections: { setting: { text: '' } }, sources: { lore: ['Book1'] }, updated: null }; }],
        ['allowedFlags', m => { m.settingsOverride = { apps: { allowedFlags: ['f1'] } }; }],
        ['limits.allowedFlags', m => { m.settingsOverride = { apps: { limits: { allowedFlags: ['f1'] } } }; }],
    ];
    for (const [label, mutate] of extraCases) {
        const cm = MEM.emptyMemory('elig-x');
        mutate(cm);
        assert.equal(IDX.shouldPromptNewChat(cm, baseS, { chat: [] }), false, `Expected ineligible for ${label}`);
    }
    const protoM = JSON.parse('{"__proto__":{"polluted":1},"worldSheet":{"sections":{"setting":{"text":""}},"updated":null}}');
    assert.equal(IDX.shouldPromptNewChat(protoM, baseS, { chat: [] }), true);
    assert.equal(({}).polluted, undefined);

    // pendingCreated: disabled, newChatPrompt: false, throwing onChatChanged, superseded onChatChanged, macrotask gap (M6)
    const makeGroup = () => {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.S().enabled = true;
        IDX.rawSettings().onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true };
        stCtx.groupId = 'g-m6';
        stCtx.groups = [{ id: 'g-m6', name: 'Crew', members: ['a.png', 'b.png', 'c.png'], chats: [] }];
        stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }];
        IDX.state.memory.mem = null;
        IDX.state.memory.chatId = '';
        const opened = [];
        IDX.registerOnboardingOpeners({ newChat: async (_a, info) => { opened.push(info); return true; } });
        IDX.onAppReady();
        return opened;
    };
    const openGroupChat = async id => {
        stCtx._chatId = id;
        IDX.state.memory.open = async () => {
            const nm = MEM.emptyMemory(id);
            IDX.state.memory.mem = nm;
            IDX.state.memory.chatId = id;
            return nm;
        };
        await IDX.onChatChanged();
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
        await tick(25);
    };

    // Disabled state ignores onChatCreated
    {
        const opened = makeGroup();
        IDX.S().enabled = false;
        IDX.onChatCreated({ group: true });
        IDX.S().enabled = true;
        await openGroupChat('g-after-disabled');
        assert.equal(opened.length, 0);
    }
    // setOnboardingSettings({ newChatPrompt: false }) clears pendingCreated
    {
        const opened = makeGroup();
        IDX.onChatCreated({ group: true });
        IDX.setOnboardingSettings({ newChatPrompt: false });
        IDX.setOnboardingSettings({ newChatPrompt: true });
        await openGroupChat('g-after-toggle');
        assert.equal(opened.length, 0);
    }
    // Throwing onChatChanged clears claimed pendingCreated
    {
        const opened = makeGroup();
        IDX.onChatCreated({ group: true });
        stCtx._chatId = 'g-throw';
        IDX.state.memory.open = async () => { throw new Error('open failed'); };
        await assert.rejects(() => IDX.onChatChanged(), /open failed/);
        await openGroupChat('g-unrelated-1');
        assert.equal(opened.length, 0);
    }
    // Superseded onChatChanged clears claimed pendingCreated
    {
        const opened = makeGroup();
        const gate = deferred();
        IDX.onChatCreated({ group: true });
        stCtx._chatId = 'g-slow';
        IDX.state.memory.open = async () => { await gate.promise; return null; };
        const pSlow = IDX.onChatChanged();
        await openGroupChat('g-unrelated-2');
        gate.resolve();
        await pSlow;
        await tick(20);
        assert.equal(opened.length, 0);
    }
    // Macrotask gap between CHAT_CREATED (while old unprompted chat matches getCurrentChatId) and CHAT_CHANGED
    {
        const opened = makeGroup();
        const oldM = MEM.emptyMemory('g-old-unprompted');
        stCtx._chatId = 'g-old-unprompted';
        IDX.state.memory.mem = oldM;
        IDX.state.memory.chatId = 'g-old-unprompted';
        IDX.onChatCreated({ group: true });
        await tick(0); // macrotask gap before CHAT_CHANGED
        await openGroupChat('g-actual-new');
        assert.equal(opened.length, 1);
        assert.equal(opened[0].chatId, 'g-actual-new');
    }

    // Welcome { openNewChat: true } with bumped chatEpoch drains queuedNewChat for the newer chat (M7)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        stCtx.groupId = '';
        stCtx.chat = [{ mes: 'hi' }];
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        IDX.state.memory.mem = MEM.emptyMemory('w-old');
        IDX.state.memory.chatId = 'w-old';
        stCtx._chatId = 'w-old';
        const wGate = deferred();
        const nc = [];
        IDX.registerOnboardingOpeners({
            welcome: async () => wGate.promise,
            newChat: async (_a, info) => { nc.push(info); return true; },
        });
        IDX.onAppReady();
        await tick(15);
        await openGroupChat('w-new');
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        wGate.resolve({ openNewChat: true }); // omits chatEpoch -> mismatches bumped epoch
        await tick(20);
        assert.equal(nc.length, 1);
        assert.equal(nc[0].chatId, 'w-new');
        assert.equal(nc[0].auto, true);
    }

    // Welcome { jumped: true } suppresses drainQueuedNewChat and leaves newChatPrompted untouched (P6E.2 §4.3)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        const jm = MEM.emptyMemory('w-jump');
        IDX.state.memory.mem = jm;
        IDX.state.memory.chatId = 'w-jump';
        stCtx._chatId = 'w-jump';
        stCtx.chat = [];
        let nc = 0;
        const wGate = deferred();
        IDX.registerOnboardingOpeners({
            welcome: async () => wGate.promise,
            newChat: async () => { nc++; return true; },
        });
        IDX.onAppReady();
        await tick(15);
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        wGate.resolve({ ok: true, jumped: true, jumpTarget: 'series', openNewChat: false });
        await tick(20);
        assert.equal(nc, 0);
        assert.equal(jm.newChatPrompted, undefined);
        assert.equal(IDX.rawSettings().onboarding.welcomeSeen, true);
    }

    // Aborted opener propagation (6E-2A #1, 6E-2B #4) + auto welcome eligibility (N4) + result.chatEpoch (6E-2A #2)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        IDX.state.memory.mem = MEM.emptyMemory('w-abort');
        IDX.state.memory.chatId = 'w-abort';
        stCtx._chatId = 'w-abort';
        let nc = 0;
        const wGate = deferred();
        const abortPayload = { ok: false, aborted: true, reason: 'no-dom', openNewChat: false };
        IDX.registerOnboardingOpeners({
            welcome: async () => wGate.promise,
            newChat: async () => { nc++; return true; },
        });
        const wp = IDX.openWelcomeWalkthrough({ auto: true });
        // Queue a newChat while welcome is open
        IDX.onAppReady();
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        wGate.resolve(abortPayload);
        const wRes = await wp;
        await tick(20);
        assert.deepEqual(wRes, { ok: false, aborted: true, reason: 'no-dom', result: abortPayload });
        assert.equal(IDX.rawSettings().onboarding.welcomeSeen, false);
        assert.equal(nc, 0);

        // auto: true returns not-eligible once seen or disabled
        IDX.rawSettings().onboarding.welcomeSeen = true;
        assert.deepEqual(await IDX.openWelcomeWalkthrough({ auto: true }), { ok: false, reason: 'not-eligible' });

        // newChat aborted propagation & preferred integer result.chatEpoch
        const ncAbort = { ok: false, aborted: true, reason: 'no-dom' };
        IDX.registerOnboardingOpeners({ newChat: async () => ncAbort });
        assert.deepEqual(await IDX.openNewChatSetup(), { ok: false, aborted: true, reason: 'no-dom', result: ncAbort });
        IDX.registerOnboardingOpeners({ newChat: async () => ({ ok: true, chatEpoch: 777 }) });
        const ncOk = await IDX.openNewChatSetup();
        assert.equal(ncOk.ok, true);
        assert.equal(ncOk.chatEpoch, 777);
    }

    // Switching to eligible chat B while chat A's newChat popup is open queues & drains chat B (L7)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true };
        stCtx.chat = [];
        IDX.state.memory.mem = MEM.emptyMemory('nc-a');
        IDX.state.memory.chatId = 'nc-a';
        stCtx._chatId = 'nc-a';
        const aGate = deferred();
        const seen = [];
        IDX.registerOnboardingOpeners({
            newChat: async (_a, info) => {
                seen.push(info.chatId);
                if (info.chatId === 'nc-a') return aGate.promise;
                return true;
            },
        });
        IDX.onAppReady();
        await tick(15);
        assert.deepEqual(seen, ['nc-a']);
        await openGroupChat('nc-b');
        assert.equal(IDX.onboardingStatus().queuedNewChat, true);
        aGate.resolve({ ok: true });
        await tick(20);
        assert.deepEqual(seen, ['nc-a', 'nc-b']);
    }

    // captureEarlyAppReady captures APP_READY fired before flush (L1)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = OB.defaultOnboardingSettings();
        const map = new Map();
        const es = {
            on(ev, fn) { if (!map.has(ev)) map.set(ev, []); map.get(ev).push(fn); },
            removeListener(ev, fn) { map.set(ev, (map.get(ev) || []).filter(x => x !== fn)); },
            emit(ev) { for (const fn of (map.get(ev) || []).slice()) fn(); },
        };
        const et = { APP_READY: 'app_ready', CHAT_CREATED: 'chat_created' };
        const flush = OB.captureEarlyAppReady({ eventSource: es }, et);
        es.emit('app_ready'); // fires during async initSettingsUi
        assert.equal(IDX.onboardingStatus().appReady, false);
        let wc = 0;
        IDX.registerOnboardingOpeners({ welcome: async () => { wc++; return true; } });
        flush(IDX.api);
        assert.equal(IDX.onboardingStatus().appReady, true);
        assert.equal((map.get('app_ready') || []).length, 0);
        await tick(15);
        assert.equal(wc, 1);
    }

    assert.equal(env.getAiCalls(), 0);
});

/* ------------------------------------------------------------------ 11. 6E-1A T4: vault.readJsonDetailed edge cases */

test('P6E.1 [11]: vault.readJsonDetailed fail-closed maxBytes, try/catch, gzip, abort, chunks & BOM', async () => {
    resetEnv();

    // Throwing getRequestHeaders() with and without opts (M12)
    stCtx.getRequestHeaders = () => { throw new Error('no headers'); };
    const rNoOpt = await V.readJsonDetailed('phonesim__a__memory.json');
    assert.equal(rNoOpt.ok, false);
    assert.equal(rNoOpt.corrupt, false);
    const rWithOpt = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100 });
    assert.equal(rWithOpt.ok, false);
    stCtx.getRequestHeaders = origGetRequestHeaders;

    // Invalid explicit maxBytes fail closed without fetching; null is unlimited; signal: null omitted (M12, L18)
    let fetchCount = 0;
    let lastInit = null;
    setFetch(async (_u, init) => { fetchCount++; lastInit = init; return { ok: true, status: 200, json: async () => ({ ok: 1 }) }; });
    for (const bad of [0, -1, NaN, 1.5, '100', Infinity]) {
        const res = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: bad });
        assert.deepEqual(res, { ok: false, status: 0, data: null, corrupt: false, error: 'Invalid maxBytes.' });
    }
    assert.equal(fetchCount, 0);
    const nullMax = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: null, signal: null });
    assert.equal(nullMax.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(lastInit, 'signal'), false);

    // Throwing headers.get() and locked/throwing getReader() (M12)
    setFetch(async () => ({ ok: true, status: 200, headers: { get: () => { throw new Error('hdr boom'); } }, text: async () => '{}' }));
    const hdrErr = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 50 });
    assert.equal(hdrErr.ok, false);
    assert.equal(hdrErr.corrupt, false);

    setFetch(async () => ({ ok: true, status: 200, body: { getReader: () => { throw new TypeError('locked'); } } }));
    const lockErr = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 50 });
    assert.equal(lockErr.ok, false);
    assert.equal(lockErr.corrupt, false);

    // Gzipped content-length > maxBytes with small body succeeds; '1e9' ignored; huge digit string rejected (L18)
    setFetch(async () => ({
        ok: true, status: 200,
        headers: { get: k => (k === 'content-encoding' ? 'gzip' : (k === 'content-length' ? '999' : null)) },
        text: async () => '{"a":1}',
    }));
    const gz = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 20 });
    assert.equal(gz.ok, true);
    assert.deepEqual(gz.data, { a: 1 });

    setFetch(async () => ({
        ok: true, status: 200,
        headers: { get: k => (k === 'content-length' ? '1e9' : null) },
        text: async () => '{"a":2}',
    }));
    assert.equal((await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 20 })).ok, true);

    setFetch(async () => ({
        ok: true, status: 200,
        headers: { get: k => (k === 'content-length' ? '9'.repeat(400) : null) },
        text: async () => '{"a":3}',
    }));
    assert.equal((await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 20 })).tooLarge, true);

    // reader.read() network error returns corrupt: false (L18)
    setFetch(async () => ({
        ok: true, status: 200,
        body: { getReader: () => ({ read: async () => { throw new Error('ECONNRESET'); }, cancel: async () => {}, releaseLock: () => {} }) },
    }));
    const netErr = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100 });
    assert.equal(netErr.ok, false);
    assert.equal(netErr.corrupt, false);

    // Mid-stream abort on uncoupled ReadableStream (M13)
    const ac = new AbortController();
    let rsCancelled = false;
    const rs = new ReadableStream({
        start() {},
        cancel() { rsCancelled = true; },
    });
    setFetch(async () => ({ ok: true, status: 200, body: rs }));
    const pAbort = V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100, signal: ac.signal });
    setTimeout(() => ac.abort(), 10);
    const abRes = await pAbort;
    assert.equal(abRes.aborted, true);
    assert.equal(rsCancelled, true);

    // Numeric / object / oversized-string stream chunks (M13)
    for (const badChunk of [1e9, 0, { a: 1 }, false]) {
        setFetch(async () => ({
            ok: true, status: 200,
            body: { getReader: () => ({ read: async () => ({ done: false, value: badChunk }), cancel: async () => {}, releaseLock: () => {} }) },
        }));
        const cr = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100 });
        assert.equal(cr.ok, false);
        assert.equal(cr.corrupt, false);
    }
    setFetch(async () => ({
        ok: true, status: 200,
        body: { getReader: () => ({ read: async () => ({ done: false, value: 'x'.repeat(200) }), cancel: async () => {}, releaseLock: () => {} }) },
    }));
    const bigStr = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 50 });
    assert.equal(bigStr.tooLarge, true);

    // r.text() leading BOM stripped (L18)
    setFetch(async () => ({ ok: true, status: 200, text: async () => '\uFEFF{"bom":true}' }));
    const bomRes = await V.readJsonDetailed('phonesim__a__memory.json', { maxBytes: 100 });
    assert.equal(bomRes.ok, true);
    assert.deepEqual(bomRes.data, { bom: true });
});

/* ------------------------------------------------------------------ 12. 6E-1A T5: Discovery & Inspection edge cases */

test('P6E.1 [12]: discovery/inspection edge cases (chats errors, dates, cross-card, inherited, counts, signals, label spoiler)', async () => {
    const env = resetEnv({ chatId: 'cur-d' });
    const { disk } = env;

    // isSafeChatFileRef encoded traversal & ' . ' (L13)
    for (const bad of ['%2e%2e%2f', 'a%2fb', 'a%5cb', 'a%00b', 'a%252eb', ' . ', ' constructor ']) {
        assert.equal(OB.isSafeChatFileRef(bad), false, `Expected rejected: ${bad}`);
    }

    // Pre-aborted when !target returns aborted; limit: 0 skips POST (N4)
    stCtx.characters = [];
    const preAb = await IDX.listSiblingChats({ signal: { aborted: true } });
    assert.equal(preAb.ok, false);
    assert.equal(preAb.aborted, true);
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png' }];
    let postCalls = 0;
    disk.setChats(async () => { postCalls++; return { ok: true, status: 200, json: async () => [] }; });
    const lim0 = await IDX.listSiblingChats({ limit: 0 });
    assert.equal(lim0.ok, true);
    assert.equal(postCalls, 0);

    // /api/characters/chats { error }, { error: true }, bare string in plain object, missing Content-Type, oversized (M9, N4)
    const probed = [];
    disk.setOnRead(async name => { probed.push(name); });
    for (const errBody of [{ error: 'Not found' }, { error: true, message: 'nope' }, 'bad', null]) {
        probed.length = 0;
        disk.setChats(async () => ({ ok: true, status: 200, json: async () => errBody }));
        const er = await IDX.listSiblingChats();
        assert.equal(er.ok, true);
        assert.equal(probed.length, 0);
        assert.ok(er.warnings.some(w => /Could not fetch/i.test(w)));
    }
    let seenHeaders = null;
    stCtx.getRequestHeaders = () => ({ 'X-CSRF-Token': 't1' });
    disk.setChats(async (_u, init) => {
        seenHeaders = init.headers;
        return { ok: true, status: 200, json: async () => ({ stray: 'should-not-probe.jsonl' }) };
    });
    probed.length = 0;
    await IDX.listSiblingChats();
    assert.equal(probed.length, 0);
    assert.equal(seenHeaders['Content-Type'], 'application/json');
    stCtx.getRequestHeaders = origGetRequestHeaders;

    disk.setChats(async () => ({
        ok: true, status: 200,
        headers: { get: k => (k === 'content-length' ? String(3 * 1024 * 1024) : null) },
        json: async () => [],
    }));
    const bigList = await IDX.listSiblingChats();
    assert.ok(bigList.warnings.some(w => /Could not fetch/i.test(w)));
    disk.setOnRead(null);

    // Traversal avatar_url skips POST (M9)
    postCalls = 0;
    stCtx.characters = [{ name: 'Bad', avatar: '../evil.png' }];
    disk.setChats(async () => { postCalls++; return { ok: true, status: 200, json: async () => [] }; });
    const trav = await IDX.listSiblingChats();
    assert.equal(postCalls, 0);
    assert.ok(trav.warnings.some(w => /Could not fetch/i.test(w)));

    // activeTargetOf: object groupId returns null; missing name returns '' (never raw id/avatar) (N4, 6E-2B #3)
    stCtx.characters = [{ name: '', avatar: 'secret-file.png' }];
    stCtx.name2 = '';
    assert.deepEqual(IDX.onboardingStatus().target, { kind: 'character', id: 'secret-file.png', name: '' });
    stCtx.groupId = { bad: 1 };
    assert.equal(IDX.onboardingStatus().target, null);
    stCtx.groupId = 'grp-raw-id';
    stCtx.groups = [{ id: 'grp-raw-id', name: '', members: [] }];
    assert.deepEqual(IDX.onboardingStatus().target, { kind: 'group', id: 'grp-raw-id', name: '' });
    stCtx.groupId = '';
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png' }];

    // parseFilenameDate fallback, local time, 2099-01-01, rollover, s12ms, numeric-string epoch, sameStoreFiles & other-row prune (M10, N3, N4)
    const futureFile = 'Maya - 2099-01-01@10h00m00s';
    const fm = MEM.emptyMemory(futureFile);
    fm.updated = 1_700_000_000_000;
    fm.optInApps = { wallet: true };
    disk.putJson(AM.chatFiles(futureFile).memory, fm);

    const noUpdFile = 'Maya - 2026-05-01@14h30m22s12ms';
    const nm = MEM.emptyMemory(noUpdFile);
    nm.updated = 0; nm.created = 0;
    nm.optInApps = { maps: true };
    disk.putJson(AM.chatFiles(noUpdFile).memory, nm);

    const rollFile = 'Maya - 2026-02-31';
    const rm = MEM.emptyMemory(rollFile);
    rm.updated = 0; rm.created = 0;
    disk.putJson(AM.chatFiles(rollFile).memory, rm);
    assert.equal((await IDX.inspectSiblingChat(rollFile)).at, 0);
    const expectedLocal = new Date(2026, 4, 1, 14, 30, 22, 12).getTime();
    assert.equal((await IDX.inspectSiblingChat(noUpdFile)).at, expectedLocal);

    const oldBranch = MEM.emptyMemory('old-branch');
    oldBranch.updated = 1_650_000_000_000;
    oldBranch.optInApps = { clock: true };
    disk.putJson(AM.chatFiles('old-branch').memory, oldBranch);

    const otherStale = MEM.emptyMemory('other-stale');
    otherStale.optInApps = { music: true };
    disk.putJson(AM.chatFiles('other-stale').memory, otherStale);

    IDX.state.media.store.registry = {
        'store-cur': { file: 'cur-d', files: ['cur-d', 'old-branch'], avatar: 'maya.png', group: '', at: 1_999_000_000_000 },
        'store-f': { file: futureFile, files: [futureFile, 'other-stale'], avatar: 'maya.png', group: '', at: 1_700_000_000_000 },
    };
    disk.setChats(async () => ({
        ok: true, status: 200,
        json: async () => [
            { file_name: 'cur-d.jsonl' },
            { file_name: `${futureFile}.jsonl`, last_mes: '1700000005000' },
            { file_name: 'old-branch.jsonl' },
        ],
    }));
    const dList = await IDX.listSiblingChats();
    assert.deepEqual(dList.chats.map(c => c.file), [futureFile, 'old-branch']);
    assert.equal(dList.chats[0].at, 1_700_000_005_000);
    assert.equal(dList.chats[1].at, 1_650_000_000_000);
    const capped = await IDX.listSiblingChats({ limit: 1 });
    assert.ok(capped.warnings.some(w => /1 most recent of 2/.test(w)));

    // inspectSiblingChat cross-card block (incl. target === null) (M11, 6E-1B L6)
    const xcMem = MEM.emptyMemory('xc-chat');
    xcMem.optInApps = { wallet: true };
    disk.putJson(AM.chatFiles('xc-chat').memory, xcMem);
    IDX.state.media.store.registry['s-xc'] = { file: 'xc-chat', avatar: 'bob.png', group: '' };
    const xc1 = await IDX.inspectSiblingChat('xc-chat');
    assert.equal(xc1.ok, false);
    assert.equal(xc1.crossCard, true);
    assert.equal((await IDX.inspectSiblingChat('xc-chat', { allowCrossCard: true })).ok, true);
    stCtx.characters = [];
    const xcNull = await IDX.inspectSiblingChat('xc-chat');
    assert.equal(xcNull.crossCard, true);
    // Unregistered file still allowed when target === null
    assert.equal((await IDX.inspectSiblingChat(noUpdFile)).ok, true);
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png' }];

    // apps.json HTTP 500 warning says "could not be read", not "missing" (N4)
    const { slim } = AM.splitMemoryApps(makeRichSibling('sp-500'));
    disk.putJson(AM.chatFiles('sp-500').memory, slim);
    disk.putRaw(AM.chatFiles('sp-500').apps, async () => ({ ok: false, status: 500 }));
    const sp500 = await IDX.inspectSiblingChat('sp-500');
    assert.ok(sp500.warnings.some(w => /could not be read/i.test(w)));

    // inheritedOf: { schema, updatedAt }, empty appSkins, trimmed cardOptInApps, throwing cardThemeInfo (L14)
    const ctFile = AM.cardThemeFile('maya.png');
    IDX.state.cardThemeMeta = { file: ctFile, loaded: true, found: true };
    IDX.state.cardTheme = { schema: 'phonesim-theme/v1', updatedAt: 12345, appSkins: { chats: {} } };
    IDX.rawSettings().cardOptInApps = { '  maya.png  ': { wallet: true } };
    const inh = IDX.onboardingStatus().inherited;
    assert.equal(inh.hasCardTheme, false);
    assert.equal(inh.cardAppSkinsCount, 0);
    assert.deepEqual(inh.cardOptInApps, { wallet: true });
    const throwApi = OB.createOnboardingApi(() => ({
        state: IDX.state, mem: () => null, S: IDX.S, rawSettings: IDX.rawSettings, ctx: () => stCtx,
        cardThemeInfo: () => { throw new Error('boom'); },
    }), () => IDX.api);
    assert.deepEqual(throwApi.onboardingStatus().inherited.cardOptInApps, {});

    // summarizeSiblingData: non-x- custom + built-in contacts collision & non-slug pending phoneOptInApps (L15, L16)
    const sumM = MEM.emptyMemory('sum-1');
    sumM.cast = { alice_smith: { id: 'alice_smith', name: 'Alice', pending: true } };
    sumM.phoneOptInApps = { alice_smith: { wallet: true }, bob: { maps: true } };
    sumM.appProfiles = {
        mytool: { source: 'custom', html: '<p>t</p>' },
        contacts: { label: 'People' },
    };
    sumM.phones = {
        bob: { apps: [{ id: 'mytool', html: '<p>t</p>' }, { id: 'contacts', html: '<p>c</p>' }] },
    };
    disk.putJson(AM.chatFiles('sum-1').memory, sumM);
    const sumRes = await IDX.inspectSiblingChat('sum-1');
    assert.equal(sumRes.counts.phoneOptInApps, 1);
    assert.equal(sumRes.counts.apps, 2); // mytool + x-contacts (no double-count)
    assert.equal(sumRes.counts.appsTotal, 3); // 2 profiles + 1 phoneOnly (x-contacts)

    // Label containsHiddenSpoiler masks secret name, preserves normal character name (N4)
    const spFile = 'Chat about SECRET_REAL_NAME_555';
    disk.putJson(AM.chatFiles(spFile).memory, makeRichSibling(spFile));
    assert.equal((await IDX.inspectSiblingChat(spFile)).label, '(Hidden-title chat)');
    const okFile = 'Maya - Case 1';
    disk.putJson(AM.chatFiles(okFile).memory, makeRichSibling(okFile));
    assert.equal((await IDX.inspectSiblingChat(okFile)).label, 'Maya - Case 1');

    // combineSignals: a === b short-circuit & plain { aborted } mock (L17)
    let seenSig = null;
    disk.setOnRead(async (_n, init) => { seenSig = init.signal; });
    const chatSig = IDX.state.chatAbort.signal;
    assert.equal((await IDX.inspectSiblingChat('sum-1', { signal: chatSig })).ok, true);
    assert.equal(seenSig, chatSig);
    assert.equal((await IDX.inspectSiblingChat('sum-1', { signal: { aborted: false } })).ok, true);
    assert.equal((await IDX.inspectSiblingChat('sum-1', { signal: { aborted: true } })).aborted, true);
    disk.setOnRead(null);
});

/* ------------------------------------------------------------------ 13. 6E-1B T3: applySiblingCarryOver deep regressions */

test('P6E.1 [13]: applySiblingCarryOver needsConfirm, replace/merge, UID swap, POV, spoilers, scrubbing, triggers & popout', async () => {
    const secret = 'sk-live-view1122334455667788';
    const rawSecret = 'rawkey-8877665544332211';

    // Single-field needsConfirm (H1)
    const singleFields = [
        ['appSkins', m => { m.appSkins = { chats: { label: 'X' } }; }],
        ['homeLayout', m => { m.homeLayout = { dock: ['chats'] }; }],
        ['homeLayouts', m => { m.homeLayouts = { maya: { dock: ['chats'] } }; }],
        ['deviceState', m => { m.deviceState = { maya: { blocked: ['bob'] } }; }],
        ['world', m => { m.world = { networkName: 'N' }; }],
        ['forumBoards', m => { m.forumBoards = [{ id: 'b1', name: 'B' }]; }],
        ['appCadence', m => { m.appCadence = [{ id: 'c1', every: 2 }]; }],
        ['apps.allowedFlags', m => { m.settingsOverride = { apps: { allowedFlags: ['f1'] } }; }],
        ['optInApps', m => { m.optInApps = { wallet: true }; }],
        ['hotlines', m => { m.hotlines = [{ number: '555-0001', name: 'H' }]; }],
        ['rules', m => { m.rules = [{ id: 'r0', name: 'R' }]; }],
        ['events', m => { m.events = [{ id: 'e0', name: 'E' }]; }],
        ['worldSheet', m => { m.worldSheet = { sections: { setting: { text: 'City' } } }; }],
        ['cast', m => { m.cast = { bob: { id: 'bob', name: 'Bob' } }; }],
        ['blocked', m => { m.blocked = ['z']; }],
        ['renamedIds', m => { m.renamedIds = { a: 'b' }; }],
        ['mergedIds', m => { m.mergedIds = { a: 'b' }; }],
        ['notDupes', m => { m.notDupes = [['a', 'b']]; }],
        ['npcPromoteNo', m => { m.npcPromoteNo = ['z']; }],
        ['currentPov', m => { m.currentPov = 'maya'; }],
        ['weather.location', m => { m.weather = { location: 'Docks' }; }],
    ];
    for (const [label, mutate] of singleFields) {
        const env = resetEnv({ chatId: 'nc-t' });
        env.disk.putJson(AM.chatFiles('sib-e').memory, MEM.emptyMemory('sib-e'));
        mutate(env.m);
        const r = await IDX.applySiblingCarryOver('sib-e', { sections: OB.CARRY_OVER_SECTION_KEYS, mode: 'replace' });
        assert.equal(r.needsConfirm, true, `Expected needsConfirm for ${label}`);
    }

    // replace for settings/optInApps/world/cast/rules + empty sibling + includePasscodes decoupled (6E-2B #2)
    {
        const env = resetEnv({ chatId: 'rep-t' });
        const sib = makeRichSibling('sib-r', { secret, rawSecret });
        env.disk.putJson(AM.chatFiles('sib-r').memory, sib);
        env.disk.putJson(AM.chatFiles('sib-empty').memory, MEM.emptyMemory('sib-empty'));
        env.m.settingsOverride = { fx: false };
        env.m.optInApps = { clock: true };
        env.m.world = { old: 'x' };
        env.m.cast = { bob: { id: 'bob', name: 'Bob' } };
        env.m.rules = [{ id: 'old-r', name: 'Old' }];
        const r = await IDX.applySiblingCarryOver('sib-r', {
            sections: ['settings', 'themes', 'optInApps', 'world', 'cast', 'rules'],
            mode: 'replace',
            confirmReplace: true,
            trustPermissions: true, // includePasscodes omitted -> still stripped!
        });
        assert.equal(r.ok, true);
        assert.equal(env.m.settingsOverride.fx, undefined);
        assert.equal(env.m.optInApps.clock, undefined);
        assert.equal(env.m.world.old, undefined);
        assert.equal(env.m.cast.bob, undefined);
        assert.equal(env.m.rules.some(x => x.id === 'old-r'), false);
        assert.equal(env.m.deviceState.maya.passcode || '', '');

        const rPin = await IDX.applySiblingCarryOver('sib-r', {
            sections: ['themes'], mode: 'replace', confirmReplace: true, includePasscodes: true,
        });
        assert.equal(rPin.ok, true);
        assert.equal(env.m.deviceState.maya.passcode, '1234');

        // Empty sibling replace clears selected sections
        const rClr = await IDX.applySiblingCarryOver('sib-empty', {
            sections: ['settings', 'optInApps', 'world', 'cast', 'rules'],
            mode: 'replace',
            confirmReplace: true,
        });
        assert.equal(rClr.ok, true);
        assert.deepEqual(env.m.settingsOverride, {});
        assert.deepEqual(env.m.optInApps, {});
        assert.deepEqual(env.m.cast, {});
        assert.deepEqual(env.m.rules, []);
    }

    // sections omitted (defaultOn), null, BAD_KEYS, unknown-key warning vs { bogus: false }, traversal refs
    {
        const env = resetEnv({ chatId: 'sec-t' });
        env.disk.putJson(AM.chatFiles('sib-r').memory, makeRichSibling('sib-r'));
        assert.equal((await IDX.applySiblingCarryOver('sib-r', { sections: null })).ok, false);
        assert.equal((await IDX.applySiblingCarryOver('sib-r', { sections: ['constructor'] })).ok, false);
        for (const bad of ['../x', '%2e%2e%2f', ' . ', 'toString']) {
            assert.equal((await IDX.applySiblingCarryOver(bad)).ok, false);
        }
        const rDef = await IDX.applySiblingCarryOver('sib-r');
        assert.deepEqual(rDef.applied, ['settings', 'themes', 'optInApps']);
        const rNoWarn = await IDX.applySiblingCarryOver('sib-r', { sections: { optInApps: true, bogus: false } });
        assert.equal(rNoWarn.warnings.some(w => /unknown carry-over/i.test(w)), false);
        const rWarn = await IDX.applySiblingCarryOver('sib-r', { sections: { optInApps: true, bogus: true } });
        assert.equal(rWarn.warnings.some(w => /1 unknown carry-over/i.test(w)), true);
    }

    // Group-vs-character cross-card & target === null
    {
        const env = resetEnv({ chatId: 'xc-t' });
        env.disk.putJson(AM.chatFiles('sib-g').memory, makeRichSibling('sib-g'));
        IDX.state.media.store.registry['sg'] = { file: 'sib-g', avatar: 'maya.png', group: 'grp-9' };
        assert.equal((await IDX.applySiblingCarryOver('sib-g', { sections: ['optInApps'] })).crossCard, true);
        stCtx.characters = [];
        assert.equal((await IDX.applySiblingCarryOver('sib-g', { sections: ['optInApps'] })).crossCard, true);
    }

    // resetOnboardingRuntime() mid-await & stalled-fetch carryToken after resetChatTransientState() (M5)
    {
        const env = resetEnv({ chatId: 'busy-t' });
        env.disk.putJson(AM.chatFiles('sib-r').memory, makeRichSibling('sib-r'));
        const g1 = deferred();
        env.disk.setOnRead(async () => { await g1.promise; });
        const p1 = IDX.applySiblingCarryOver('sib-r', { sections: ['optInApps'] });
        OB.resetOnboardingRuntime();
        g1.resolve();
        assert.equal((await p1).aborted, true);
        assert.deepEqual(env.m.optInApps, {});

        const g2 = deferred();
        let first = true;
        env.disk.setOnRead(async () => { if (first) { first = false; await g2.promise; } });
        const pStall = IDX.applySiblingCarryOver('sib-r', { sections: ['optInApps'] });
        IDX.resetChatTransientState(); // chat switch while pStall is stuck
        const pNext = await IDX.applySiblingCarryOver('sib-r', { sections: ['optInApps'] });
        assert.equal(pNext.ok, true);
        g2.resolve();
        assert.equal((await pStall).aborted, true);
        env.disk.setOnRead(null);
    }

    // UID swap on phoneOptInApps & phoneThemes + duplicate UID keeps first (M7)
    {
        const env = resetEnv({ chatId: 'swap-t' });
        const used = new Set();
        const uidA = AM.freshCharUid(used); used.add(uidA);
        const uidB = AM.freshCharUid(used); used.add(uidB);
        env.m.cast = {
            alice: { id: 'alice', uid: uidA, name: 'Alice', kind: 'character' },
            bob: { id: 'bob', uid: uidB, name: 'Bob', kind: 'character' },
        };
        env.m.phoneOptInApps = { alice: { wallet: false }, bob: { wallet: false, maps: false } };
        env.m.phoneThemes = { alice: { carrier: 'OldA' }, bob: { carrier: 'OldB' } };
        const sw = MEM.emptyMemory('sib-swap');
        sw.cast = {
            alice: { id: 'alice', uid: uidB, name: 'BobFromAlice', kind: 'character' },
            bob: { id: 'bob', uid: uidA, name: 'AliceFromBob', kind: 'character' },
            dup: { id: 'dup', uid: uidB, name: 'DupIgnored', kind: 'character' },
        };
        sw.phoneOptInApps = { alice: { wallet: true }, bob: { music: true } };
        sw.phoneThemes = { alice: { carrier: 'NewForBob' } };
        env.disk.putJson(AM.chatFiles('sib-swap').memory, sw);
        const r = await IDX.applySiblingCarryOver('sib-swap', { sections: ['cast', 'themes', 'optInApps'], overwriteMatches: true });
        assert.equal(r.ok, true);
        assert.equal(env.m.phoneOptInApps.bob.wallet, true); // from src.alice, not src.bob
        assert.equal(env.m.phoneOptInApps.bob.maps, false);
        assert.equal(env.m.phoneOptInApps.alice.wallet, false); // src.bob had no wallet
        assert.equal(env.m.phoneThemes.bob.carrier, 'NewForBob');
        assert.equal(env.m.phoneThemes.alice.carrier, 'OldA'); // src.alice remapped away; src.bob had none
    }

    // Ineligible currentPov, povLocked merge, povFromMesId on same-POV replace, offscreen/offLife.last stripped (M6)
    {
        const env = resetEnv({ chatId: 'pov-t' });
        const ps = MEM.emptyMemory('sib-pov');
        ps.cast = {
            alice: { id: 'alice', name: 'Alice', kind: 'character', offscreen: [{ day: 1, text: 'old' }], offLife: { last: 40 } },
            hid: { id: 'hid', name: 'Hid', kind: 'character', hideFromMe: true },
        };
        AM.ensureCastUids(ps);
        ps.currentPov = 'hid';
        ps.povLocked = true;
        env.disk.putJson(AM.chatFiles('sib-pov').memory, ps);
        await IDX.applySiblingCarryOver('sib-pov', { sections: ['cast'] });
        assert.equal(env.m.currentPov, '');
        assert.equal(env.m.povLocked, false);
        assert.equal(env.m.cast.alice.offscreen, undefined);
        assert.equal(env.m.cast.alice.offLife, undefined);

        // merge overwriteMatches: false keeps bob unlocked when bob's povLocked is undefined
        const env2 = resetEnv({ chatId: 'pov-t2' });
        env2.m.cast = { bob: { id: 'bob', name: 'Bob', kind: 'character' } };
        env2.m.currentPov = 'bob';
        delete env2.m.povLocked;
        ps.currentPov = 'alice';
        ps.povLocked = true;
        env2.disk.putJson(AM.chatFiles('sib-pov2').memory, ps);
        await IDX.applySiblingCarryOver('sib-pov2', { sections: ['cast'], overwriteMatches: false });
        assert.equal(env2.m.currentPov, 'bob');
        assert.equal(env2.m.povLocked, false);

        // merge overwriteMatches: true with empty src.currentPov keeps bob & bob's povLocked: true
        env2.m.povLocked = true;
        ps.currentPov = '';
        ps.povLocked = false;
        env2.disk.putJson(AM.chatFiles('sib-pov3').memory, ps);
        await IDX.applySiblingCarryOver('sib-pov3', { sections: ['cast'], overwriteMatches: true });
        assert.equal(env2.m.currentPov, 'bob');
        assert.equal(env2.m.povLocked, true);

        // replace with same currentPov clears povFromMesId (and counts as changed)
        ps.currentPov = 'alice';
        ps.povLocked = true;
        env2.disk.putJson(AM.chatFiles('sib-pov4').memory, ps);
        await IDX.applySiblingCarryOver('sib-pov4', { sections: ['cast'], mode: 'replace', confirmReplace: true });
        env2.m.povFromMesId = 99;
        const rSame = await IDX.applySiblingCarryOver('sib-pov4', { sections: ['cast'], mode: 'replace', confirmReplace: true });
        assert.deepEqual(rSame.applied, ['cast']);
        assert.equal(env2.m.povFromMesId, null);
    }

    // Preserved state fields + merge overwriteMatches false/true + weather.location-only + id-less hotline + undefined phones.apps + rollback (M10, L2, L6, N2)
    {
        const env = resetEnv({ chatId: 'state-t' });
        const sib = MEM.emptyMemory('sib-wx');
        sib.weather = { location: 'Foggy Pier' };
        sib.hotlines = [{ id: 'h-new', number: '555-0200', name: 'New' }];
        sib.groups = [{ name: 'OnlyGroup', members: [] }];
        env.disk.putJson(AM.chatFiles('sib-wx').memory, sib);
        env.m.hotlines = [{ number: '555-0101', name: 'LocalNoId' }];
        env.m.phones = { bob: { feeds: {}, appState: {} } }; // apps is undefined
        const ct = { pack: PT.THEME_PACK_IDS[0] };
        const ctm = { file: 'x.json', loaded: true, found: true };
        IDX.state.cardTheme = ct;
        IDX.state.cardThemeMeta = ctm;
        IDX.state.mediaReady = true;
        IDX.state.settingsScope = 'chat';
        IDX.state.setupSessionDismissed = true;
        IDX.rawSettings().integrations.des.enabled = true;
        IDX.state.des = { location: 'Pier' };
        IDX.state.desSig = 'sig1';

        const r = await IDX.applySiblingCarryOver('sib-wx', { sections: ['world', 'cast'], overwriteMatches: true });
        assert.equal(r.ok, true);
        assert.equal(env.m.weather.location, 'Foggy Pier');
        assert.equal(r.counts.cast, 1); // groups-only count
        assert.deepEqual(env.m.hotlines.find(h => h.number === '555-0101'), { number: '555-0101', name: 'LocalNoId' });
        assert.equal(IDX.state.cardTheme, ct);
        assert.equal(IDX.state.cardThemeMeta, ctm);
        assert.equal(IDX.state.mediaReady, true);
        assert.equal(IDX.state.settingsScope, 'chat');
        assert.equal(IDX.state.setupSessionDismissed, true);
        assert.deepEqual(IDX.state.des, { location: 'Pier' });
        assert.equal(IDX.state.desSig, 'sig1');

        // Empty apps replace must not set copy.apps = [] on phone with undefined apps (L2)
        const rApps = await IDX.applySiblingCarryOver('sib-wx', { sections: ['apps'], mode: 'replace', confirmReplace: true });
        assert.deepEqual(rApps.applied, []);
        assert.equal(env.m.phones.bob.apps, undefined);

        // Strictly weather.location-only sibling has available.world === true and merges (M10)
        const envLoc = resetEnv({ chatId: 'loc-t' });
        const locSib = MEM.emptyMemory('sib-loc');
        locSib.weather = { location: 'North Quay' };
        envLoc.disk.putJson(AM.chatFiles('sib-loc').memory, locSib);
        const locInsp = await IDX.inspectSiblingChat('sib-loc');
        assert.equal(locInsp.available.world, true);
        const locRes = await IDX.applySiblingCarryOver('sib-loc', { sections: ['world'], mode: 'merge' });
        assert.deepEqual(locRes.applied, ['world']);
        assert.equal(envLoc.m.weather.location, 'North Quay');

        // merge overwriteMatches false vs true across themes/optInApps/world/cast/apps/events (T3)
        const envOw = resetEnv({ chatId: 'ow-t' });
        const owSib = makeRichSibling('sib-ow');
        envOw.disk.putJson(AM.chatFiles('sib-ow').memory, owSib);
        envOw.m.phoneTheme = { carrier: 'LocalTel' };
        envOw.m.optInApps = { wallet: false };
        envOw.m.world = { networkName: 'LocalNet' };
        envOw.m.cast = {
            maya: { id: 'maya', uid: owSib.cast.maya.uid, name: 'LocalMaya', kind: 'character' },
            localonly: { id: 'localonly', name: 'Untouched' }, // no uid: must stay untouched under overwriteMatches: true
        };
        envOw.m.appProfiles = { 'x-ledger': { id: 'x-ledger', label: 'LocalLedger', source: 'custom', html: '<p>Old</p>' } };
        envOw.m.events = [{ id: 'e1', name: 'LocalStorm', enabled: true }];
        const secs = ['themes', 'optInApps', 'world', 'cast', 'apps', 'rules'];
        await IDX.applySiblingCarryOver('sib-ow', { sections: secs, mode: 'merge', overwriteMatches: false });
        assert.equal(envOw.m.phoneTheme.carrier, 'LocalTel');
        assert.equal(envOw.m.optInApps.wallet, false);
        assert.equal(envOw.m.world.networkName, 'LocalNet');
        assert.equal(envOw.m.cast.maya.name, 'LocalMaya');
        assert.equal(envOw.m.appProfiles['x-ledger'].label, 'LocalLedger');
        assert.equal(envOw.m.events.find(e => e.id === 'e1').name, 'LocalStorm');
        await IDX.applySiblingCarryOver('sib-ow', { sections: secs, mode: 'merge', overwriteMatches: true });
        assert.equal(envOw.m.phoneTheme.carrier, 'AetherTel');
        assert.equal(envOw.m.optInApps.wallet, true);
        assert.equal(envOw.m.world.networkName, 'AetherNet');
        assert.equal(envOw.m.cast.maya.name, 'MayaLinVisibleName');
        assert.deepEqual(envOw.m.cast.localonly, { id: 'localonly', name: 'Untouched' });
        assert.equal(envOw.m.appProfiles['x-ledger'].label, 'Ledger');
        assert.equal(envOw.m.events.find(e => e.id === 'e1').name, 'First storm');

        // Non-writable property triggers rollback (L6)
        const envRo = resetEnv({ chatId: 'ro-t' });
        envRo.disk.putJson(AM.chatFiles('sib-r').memory, makeRichSibling('sib-r'));
        Object.defineProperty(envRo.m, 'optInApps', { value: {}, writable: false, configurable: true, enumerable: true });
        const roRes = await IDX.applySiblingCarryOver('sib-r', { sections: ['settings', 'optInApps'] });
        assert.equal(roRes.ok, false);
        assert.equal(envRo.m.settingsOverride, undefined);
        assert.equal(IDX.state.undo.length, 0);
    }

    // Spoiler-bearing warnings (hideFromMe cast id, burner secretName, >240-char split) + <think>-split prose & passphrase gating + triggers/ownership (M3, M4, M9)
    {
        const env = resetEnv({ chatId: 'scrub-t' });
        const splitS = `${secret.slice(0, 10)}<think>x</think>${secret.slice(10)}`;
        const splitR = `${rawSecret.slice(0, 8)}<filter="notes">y</filter>${rawSecret.slice(8)}`;
        const sb = MEM.emptyMemory('sib-scrub');
        sb.cast = {
            maya: { id: 'maya', name: 'Maya', kind: 'character', bio: `Bio ${splitS} ${splitR}` },
            shadow_id_99: { id: 'shadow_id_99', name: 'OtherName', kind: 'character', hideFromMe: true, avatar: 'http://evil.example/a.png' },
        };
        sb.worldSheet = { sections: { setting: { text: `City ${splitS}`, hidden: false, locked: false, uses: ['texts'] } } };
        sb.hotlines = [{ id: 'hl1', number: '555-0300', name: 'Tip', response: `Call ${splitR}` }];
        sb.forumBoards = [{ id: 'fb1', name: 'Secret', passphrase: 'open-sesame', gated: false }];
        sb.appProfiles = { 'x-a': { id: 'x-a', source: 'custom', about: `About ${splitS}`, html: '<!-- keep --><div>ok</div>' } };
        sb.burners = [{ id: 'b1', secretName: 'NIGHTJAR_77' }];
        sb.threads = [{ id: 'th1', hideFromMe: true, text: 'HIDDEN_THREAD_SECRET_88' }];
        sb.cast.NIGHTJAR_77 = { id: 'NIGHTJAR_77', name: 'Public', kind: 'character', avatar: 'http://evil.example/b.png' };
        sb.rules = [
            {
                id: 'rt1', name: 'Trig', enabled: true, lastDay: 9, delay: 2, pending: true, memCursor: 4, fromMesId: 5, lastMes: 6, lastMesId: 7,
                when: { triggers: [{ id: 'wt1', type: 'every', n: 2, fired: true, firedAt: 10, count: 3 }] },
                source: { appId: '<think>hidden</think>' },
            },
            { id: 'rt2', name: 'StrSrc', enabled: true, source: 'app:x-a' },
        ];
        sb.events = [
            {
                id: 'app-book1', name: 'Booking', enabled: true,
                conditions: { triggers: [{ id: 'ct1', type: 'every', n: 2, fired: true, count: 4 }] },
                source: { kind: 'schedule', id: 's1' },
            },
        ];
        env.disk.putJson(AM.chatFiles('sib-scrub').memory, sb);
        const dualApi = OB.createOnboardingApi(() => ({
            state: IDX.state,
            mem: () => env.m,
            S: () => ({ ai: { customKey: secret } }),
            rawSettings: () => ({ ai: { customKey: rawSecret } }),
            ctx: () => stCtx,
            defaults: IDX.api.DEFAULTS,
            stripSettingsSecrets: IDX.stripSettingsSecrets,
            extraHost: () => ({
                origin: () => 'http://127.0.0.1:8000',
                redactSecrets: t => t,
                migrateImportedMemory: IDX.migrateImportedMemory,
            }),
            resetChatTransientState: IDX.resetChatTransientState,
            snapshot: () => {},
            saveMemory: () => {},
            rebuildEngine: () => {},
        }), () => IDX.api);
        const r = await dualApi.applySiblingCarryOver('sib-scrub', { sections: ['cast', 'world', 'apps', 'rules'], trustPermissions: false });
        assert.equal(r.ok, true);
        assert.equal(JSON.stringify(r.warnings).includes('shadow_id_99'), false);
        assert.equal(JSON.stringify(r.warnings).includes('NIGHTJAR_77'), false);
        assert.equal(env.m.cast.maya.bio.includes(secret), false);
        assert.equal(env.m.cast.maya.bio.includes(rawSecret), false);
        assert.equal(env.m.worldSheet.sections.setting.text.includes(secret), false);
        assert.equal(env.m.hotlines[0].response.includes(rawSecret), false);
        assert.equal(env.m.forumBoards[0].passphrase, undefined);
        assert.equal(env.m.forumBoards[0].gated, true);
        assert.equal(env.m.appProfiles['x-a'].about.includes(secret), false);
        assert.equal(env.m.appProfiles['x-a'].html, '<!-- keep --><div>ok</div>');
        const rt1 = env.m.rules.find(x => x.id === 'rt1');
        assert.equal(rt1.enabled, false); // scrubbed appId still treated as app-owned
        assert.equal(rt1.lastDay, undefined);
        assert.equal(rt1.delay, undefined);
        assert.equal(rt1.pending, undefined);
        assert.equal(rt1.memCursor, undefined);
        assert.equal(rt1.fromMesId, undefined);
        assert.equal(rt1.when.triggers[0].fired, undefined);
        assert.equal(rt1.when.triggers[0].count, undefined);
        assert.equal(env.m.rules.find(x => x.id === 'rt2').enabled, false);
        const ev1 = env.m.events.find(x => x.id === 'app-book1');
        assert.equal(ev1.enabled, false);
        assert.equal(ev1.conditions.triggers[0].fired, undefined);
    }

    // Open #phx-popout zero-AI-call check + refreshPopout({ persist: false, skipBacklog: true }) (M8)
    {
        const env = resetEnv({ chatId: 'pop-t' });
        env.disk.putJson(AM.chatFiles('sib-r').memory, makeRichSibling('sib-r'));
        const s = IDX.S();
        s.ai.enabled = true;
        s.ai.pauseBackground = false;
        s.fillerMode = 'ai';
        s.flavorChats = 4;
        const pop = makeEl('div');
        pop.id = 'phx-popout';
        pop.classList.add('is-open');
        const body = makeEl('div');
        pop.querySelector = sel => (sel === '.phx-pop-body' ? body : null);
        elements.set('#phx-popout', pop);
        try {
            const r = await IDX.applySiblingCarryOver('sib-r', { sections: ['cast'] });
            assert.equal(r.ok, true);
            assert.ok(body.children.length >= 1, 'renderPopout must actually reach iframe creation');
            const f = IDX.applyFreshChatSetup({ clock: { date: '2026-08-01', time: '09:00' }, overrides: { 'ai.pauseBackground': false } });
            assert.equal(f.ok, true);
            await tick(10);
            assert.equal(env.getAiCalls(), 0);
        } finally {
            elements.delete('#phx-popout');
        }
    }
});

/* ------------------------------------------------------------------ 14. 6E-1B T4: applyFreshChatSetup, status & this-binding */

test('P6E.1 [14]: applyFreshChatSetup edge cases, onboardingStatus shape & this-binding', async () => {
    const env = resetEnv({ chatId: 'fs-t' });
    const { m } = env;
    const secret = 'sk-live-rejkey1234567890abcdef';
    IDX.rawSettings().ai.customKey = secret;
    m.cast = {
        maya: { id: 'maya', name: 'Maya', kind: 'character' },
        bigCorp: { id: 'bigCorp', name: 'BigCorp', kind: 'Entity' },
    };

    // Invalid clock edge cases (L3, T4)
    for (const bad of [
        { time: '24:00' }, { date: '   ' }, { time: '   ' },
        { date: '1900-02-29' }, { date: '0000-01-01' }, { day: 1_000_001 },
    ]) {
        assert.equal(IDX.applyFreshChatSetup({ clock: bad }).ok, false, `Expected rejected: ${JSON.stringify(bad)}`);
    }
    assert.equal(IDX.applyFreshChatSetup({ activePov: 'bigCorp' }).ok, false);
    assert.equal(IDX.applyFreshChatSetup({ povLocked: 'yes' }).ok, false);

    // Leap year 2024-02-29 (+ pinned day preserved across year >= 1000 setStoryStart) & year < 1000 (0850-05-01)
    assert.equal(IDX.applyFreshChatSetup({ clock: { date: '2024-02-29' } }).ok, true);
    assert.equal(m.clock.date, '2024-02-29');
    m.weather.days['2024-03-01'] = { cond: 'hail', hi: 40, lo: 32, src: 'user' };
    assert.equal(IDX.applyFreshChatSetup({ clock: { date: '2024-03-01' } }).ok, true);
    assert.deepEqual(m.weather.days['2024-03-01'], { cond: 'hail', hi: 40, lo: 32, src: 'user' });
    assert.equal(IDX.applyFreshChatSetup({ clock: { date: '0850-05-01', time: '07:30' } }).ok, true);
    assert.equal(m.clock.date, '0850-05-01');
    assert.equal(m.startSet, true);
    assert.ok(m.weather && m.weather.days && m.weather.days['0850-05-01']);

    // Unchanged clock.date + changed time/day preserves pinned & model weather days; actual date change keeps pinned (M1)
    m.weather.days['0850-05-02'] = { cond: 'snow', hi: 30, lo: 20, src: 'user' };
    m.weather.days['0850-05-03'] = { cond: 'keep_model', hi: 50, lo: 40, src: 'model' };
    assert.equal(IDX.applyFreshChatSetup({ clock: { date: '0850-05-01', time: '10:00', day: 4 } }).ok, true);
    assert.equal(m.clock.time, '10:00');
    assert.equal(m.clock.day, 4);
    assert.deepEqual(m.weather.days['0850-05-02'], { cond: 'snow', hi: 30, lo: 20, src: 'user' });
    assert.equal(m.weather.days['0850-05-03'].cond, 'keep_model');
    assert.equal(IDX.applyFreshChatSetup({ clock: { date: '0850-05-02' } }).ok, true);
    assert.deepEqual(m.weather.days['0850-05-02'], { cond: 'snow', hi: 30, lo: 20, src: 'user' });

    // Global-equal override is kept explicitly without wiping non-user weather days (L5)
    m.weather.days['0850-05-04'] = { cond: 'same_clim', hi: 55, lo: 45, src: 'model' };
    const eqRes = IDX.applyFreshChatSetup({ overrides: { 'weather.climate': 'auto', 'weather.units': undefined } });
    assert.equal(eqRes.ok, true);
    assert.equal(m.settingsOverride.weather.climate, 'auto');
    assert.equal(m.weather.days['0850-05-04'].cond, 'same_clim');
    assert.equal(IDX.applyFreshChatSetup({ overrides: { 'weather.climate': null } }).ok, true);
    assert.equal(m.weather.days['0850-05-04'].cond, 'same_clim');

    // povLocked without activePov & povFromMesId cleared on re-setting same POV (L3)
    const noPovLock = IDX.applyFreshChatSetup({ povLocked: true });
    assert.equal(noPovLock.ok, true);
    assert.ok(noPovLock.warnings.some(w => /povLocked/i.test(w)));
    assert.equal(IDX.applyFreshChatSetup({ activePov: 'maya', povLocked: false }).ok, true);
    assert.equal(IDX.applyFreshChatSetup({ povLocked: true }).changed, true);
    assert.equal(m.povLocked, true);
    m.povFromMesId = 12;
    assert.equal(IDX.applyFreshChatSetup({ activePov: 'maya' }).changed, true);
    assert.equal(m.povFromMesId, null);

    // Scrubbed/masked rejected keys, deduped warnings, decorateAll & refreshPopout opts (L4, M8)
    let decorated = 0;
    let popOpts = null;
    const hookApi = OB.createOnboardingApi(() => ({
        state: IDX.state, mem: () => m, S: IDX.S, rawSettings: IDX.rawSettings, ctx: () => stCtx,
        defaults: IDX.api.DEFAULTS, ovSet: IDX.ovSet, ovClear: IDX.ovClear,
        snapshot: () => {}, saveMemory: () => {}, rebuildEngine: () => {},
        decorateAll: () => { decorated++; },
        refreshPopout: opts => { popOpts = opts; },
    }), () => IDX.api);
    const badOv = JSON.parse(`{"__proto__":1,"constructor":1,"key_${secret}":1,"${'k'.repeat(200)}":1}`);
    const rejRes = hookApi.applyFreshChatSetup({
        overrides: badOv,
        optInApps: { toString: true, wallet: true },
    });
    assert.equal(rejRes.ok, true);
    assert.equal(JSON.stringify(rejRes.rejected).includes(secret), false);
    assert.equal(rejRes.rejected.includes('constructor'), false);
    assert.ok(rejRes.rejected.includes('<invalid>'));
    assert.ok(rejRes.rejected.includes('optInApps.<invalid>'));
    assert.ok(rejRes.rejected.every(k => k.length <= 95));
    assert.equal(rejRes.warnings.filter(w => w === 'Ignored unsupported override key.').length, 1);
    assert.equal(decorated, 1);
    assert.deepEqual(popOpts, { persist: false, skipBacklog: true });

    // Full onboardingStatus() shape + guarded missing state (L7)
    const st = IDX.onboardingStatus();
    assert.deepEqual(Object.keys(st).sort(), [
        'active', 'appReady', 'chatEpoch', 'chatId', 'eligibleForNewChat', 'hasChat',
        'hasOverrides', 'inherited', 'meaningful', 'newChatPrompted', 'onboarding',
        'openers', 'queuedNewChat', 'setupCompleted', 'setupDismissed', 'setupPending',
        'target', 'version',
    ]);
    const noStateApi = OB.createOnboardingApi(() => ({ mem: () => null, S: () => ({}), rawSettings: () => ({}), ctx: () => null }), () => IDX.api);
    assert.equal(noStateApi.onboardingStatus().chatEpoch, 0);

    // onboardingStatus().eligibleForNewChat reflects loadedCreated flags for multi-greeting group chat (N4)
    {
        OB.resetOnboardingRuntime({ clearOpeners: true });
        IDX.rawSettings().onboarding = { welcomeSeen: true, welcomeVersion: 1, newChatPrompt: true };
        stCtx.groupId = 'g-st';
        stCtx.groups = [{ id: 'g-st', name: 'G', members: ['a.png', 'b.png'], chats: [] }];
        stCtx.chat = [{ mes: 'g1' }, { mes: 'g2' }];
        stCtx._chatId = 'g-st-1';
        IDX.onChatCreated({ group: true });
        IDX.state.memory.open = async () => {
            const gm = MEM.emptyMemory('g-st-1');
            IDX.state.memory.mem = gm;
            IDX.state.memory.chatId = 'g-st-1';
            return gm;
        };
        await IDX.onChatChanged();
        if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
        assert.equal(IDX.onboardingStatus().eligibleForNewChat, true);
        stCtx.groupId = '';
        IDX.state.memory.mem = m;
        IDX.state.memory.chatId = 'fs-t';
        stCtx._chatId = 'fs-t';
    }

    // this-binding: detached, module namespace, wrapped api (N1, T4)
    const seenApis = [];
    IDX.registerOnboardingOpeners({
        welcome: async apiRef => { seenApis.push(apiRef); return true; },
        newChat: async apiRef => { seenApis.push(apiRef); return true; },
    });
    const { openWelcomeWalkthrough, openNewChatSetup } = IDX.api;
    const wrapped = Object.assign({}, IDX.api, { _tag: 'wrapped' });
    await openWelcomeWalkthrough();
    await IDX.openWelcomeWalkthrough();
    await wrapped.openWelcomeWalkthrough();
    await openNewChatSetup();
    await IDX.openNewChatSetup();
    await wrapped.openNewChatSetup();
    assert.equal(seenApis[0], IDX.api);
    assert.equal(seenApis[1], IDX.api);
    assert.equal(seenApis[2], wrapped);
    assert.equal(seenApis[3], IDX.api);
    assert.equal(seenApis[4], IDX.api);
    assert.equal(seenApis[5], wrapped);
    assert.equal(env.getAiCalls(), 0);
});

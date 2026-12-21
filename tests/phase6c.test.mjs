import test from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, windowObj, elements, toasts, makeEl } = mock;
const ORIGIN = 'http://127.0.0.1:8000';

const toastOpts = [];
for (const lvl of ['info', 'success', 'warning', 'error']) {
    globalThis.toastr[lvl] = (msg, title, opts) => {
        toasts.push({ level: lvl, msg, title, opts });
        toastOpts.push({ level: lvl, msg, title, opts });
        return {};
    };
}

const IDX = await import('../index.js');
const MEM = await import('../src/memory.js');
const AM = await import('../src/asset-manifest.js');
const AB = await import('../src/app-bridge.js');
const AIP = await import('../src/ai-propose.js');
const AIG = await import('../src/ai-generators.js');
const ARCS = await import('../src/arcs.js');
const NOTIF = await import('../src/notifications.js');
const EV = await import('../src/events.js');
const RU = await import('../src/rules.js');
const PT = await import('../src/phone-theme.js');
const PSH = await import('../src/phone-shell.js');
const PI = await import('../src/phone-interactions.js');
const PM = await import('../src/phone-mechanics.js');
const PEA = await import('../src/phone-extra-apps.js');
const PC = await import('../src/photo-callbacks.js');
const SC = await import('../src/series-carry.js');
const PERF = await import('../src/perf.js');
const PEH = await import('../src/phone-extra-host.js');
const { MediaLibrary } = await import('../src/media.js');
const { LIB_FOLDER } = await import('../src/vault.js');

const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const flush = () => new Promise(r => setTimeout(r, 15));

let posted = [];
let postedOrigins = [];
let popWin = null;
let popFrame = null;
let popHost = null;
let popBody = null;
let saveCount = 0;
let settingsSaveCount = 0;

function makeDisk() {
    const files = new Map();
    const handler = async (url, init = {}) => {
        const u = String(url);
        const method = String(init.method || 'GET').toUpperCase();
        if (u === '/api/files/upload' && method === 'POST') {
            const body = JSON.parse(init.body);
            files.set(body.name, Buffer.from(body.data, 'base64').toString('utf8'));
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        const fm = /\/user\/files\/([^?]+)/.exec(u);
        if (fm) {
            const name = decodeURIComponent(fm[1]);
            if (!files.has(name)) return { ok: false, status: 404, text: async () => '' };
            const raw = files.get(name);
            return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    };
    return {
        files,
        handler,
        putJson: (k, v) => files.set(k, JSON.stringify(v)),
        getJson: k => (files.has(k) ? JSON.parse(files.get(k)) : null),
    };
}

function resetEnv({ openPop = false, disk = null } = {}) {
    const d = disk || makeDisk();
    globalThis.fetch = d.handler;
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alice', mes: 'Morning at the harbor.', is_user: true, send_date: '1' }];
    stCtx._chatId = 'chat-6c-' + Math.random().toString(36).slice(2, 7);
    stCtx.characters = [{ name: 'Bob', avatar: 'bob_card.png', description: 'Harbor engineer.' }];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Bob';
    stCtx.callGenericPopup = async () => true;
    stCtx.generateRaw = async () => { throw new Error('Unexpected AI call in 0-token test'); };
    settingsSaveCount = 0;
    stCtx.saveSettingsDebounced = () => { settingsSaveCount++; };
    toasts.length = 0;
    toastOpts.length = 0;
    posted = [];
    postedOrigins = [];
    elements.clear();

    IDX.resetChatTransientState();
    const s = IDX.S();
    s.ai.source = 'main';
    s.ai.enabled = true;
    s.ai.replies = true;
    s.ai.calls = true;
    s.fillerMode = 'off';
    s.images.enabled = false;
    s.images.backend = 'off';
    s.weather.enabled = true;
    s.weather.units = 'C';
    s.weather.hemisphere = 'north';

    const m = MEM.emptyMemory(stCtx._chatId);
    m.turn = 5;
    m.clock = { day: 3, time: '14:00', date: '2026-06-15', updated: Date.now() };
    m.cast = {
        alice: { id: 'alice', name: 'Alice', handle: 'alice', hasPhone: true, area: 'North Docks', publicBio: 'Analyst.', bio: 'PRIVATE_ALICE_BIO', rel: { bob: 'friend' }, num: { bob: true }, networks: { lab: true } },
        bob: { id: 'bob', name: 'Bob', handle: 'bob', hasPhone: true, area: 'South Coast', number: '555-0102', publicBio: 'Engineer.', bio: 'PRIVATE_BOB_BIO', rel: { alice: 'friend' }, num: { alice: true }, networks: { lab: true } },
        carol: { id: 'carol', name: 'Carol', handle: 'carol', hasPhone: true, area: 'Old Quarter', publicBio: 'Baker.', secret: { names: ['Vespera'], revealed: false, knownBy: [] }, networks: { guild: true } },
        dana: { id: 'dana', name: 'Dana', handle: 'dana', hasPhone: true, area: 'North Docks', publicBio: 'Courier.' },
    };
    m.networks = [{ id: 'lab', name: 'Harbor Lab', type: 'work' }, { id: 'guild', name: 'Bakers Guild', type: 'social' }];
    m.groups = [{ name: 'Lab Crew', members: ['alice', 'bob', 'carol'], vibe: 'casual' }];
    m.quests = [ARCS.normalizeArc({
        id: 'arc1', name: 'Missing Ferry Log', lockLabel: 'Missing Ferry Log',
        premise: 'OBSIDIAN_ARC_PREMISE_999', locked: true, hideFromMe: true, status: 'active',
        seeds: ['news', 'ad', 'trending', 'listing'],
        stages: [{ id: 'st1', name: 'Beat 1', brief: 'Odd ferry receipt or late-night broadcast', obviousness: 'faint', every: 1 }],
    })];
    AM.ensureCastUids(m);

    saveCount = 0;
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = stCtx._chatId;
    IDX.state.memory.save = () => { saveCount++; };
    IDX.state.media = new MediaLibrary();
    IDX.state.media.store = { items: {}, files: {}, redirects: {}, aliases: {}, tidied: {} };
    IDX.state.media.storeLoaded = true;
    IDX.state.media.scannedAt = Date.now();
    IDX.state.mediaReady = true;
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';

    popWin = { postMessage: (msg, targetOrigin) => { posted.push(msg); postedOrigins.push({ msg, targetOrigin }); } };
    const attachFrame = f => {
        f.className = 'phx-pop-frame';
        if (!f.contentWindow) f.contentWindow = popWin;
        f.remove = () => {
            if (popFrame === f) {
                popFrame = null;
                elements.delete('#phx-popout iframe.phx-pop-frame');
            }
        };
        popFrame = f;
        elements.set('#phx-popout iframe.phx-pop-frame', f);
        return f;
    };
    popBody = makeEl('div');
    popBody.appendChild = child => {
        if (child && (child.className === 'phx-pop-frame' || child.tagName === 'IFRAME')) attachFrame(child);
        return child;
    };
    popBody.querySelector = sel => (sel === 'iframe.phx-pop-frame' ? popFrame : null);
    popHost = makeEl('div');
    popHost.id = 'phx-popout';
    if (openPop) popHost.classList.add('is-open');
    popHost.querySelector = sel => {
        if (sel === '.phx-pop-body') return popBody;
        if (sel === 'iframe.phx-pop-frame') return popFrame;
        return null;
    };
    elements.set('#phx-popout', popHost);
    attachFrame(makeEl('iframe'));
    IDX.state.popFrame = popFrame;
    IDX.rebuildEngine();
    return { m, s, disk: d };
}

async function sendPhx(data, { source = popWin, origin = ORIGIN } = {}) {
    windowObj.dispatch('message', { source, origin, data: Object.assign({ frameId: 'popout' }, data) });
    await flush();
}

function seedMediaItem(it) {
    const lib = IDX.state.media;
    const isLib = it.scope === 'library' || it.circuit === 'library';
    const folder = isLib ? LIB_FOLDER : 'PhoneSim_chat_x';
    const row = Object.assign({
        key: `${folder}/${it.id}.png`,
        url: `/user/images/${folder}/${it.id}.png`,
        folder,
        file: `${it.id}.png`,
        src: 'phonesim',
        circuit: isLib ? 'library' : 'chat',
        kind: 'photo',
        share: 'public',
        released: true,
        revealState: 'released',
        hidden: false,
        holders: [],
        never: [],
        tags: [],
        subjects: [],
        subjectIds: [],
        eventIds: [],
        desc: `Photo of ${it.id}`,
        narrativeNote: '',
    }, it);
    lib.items.push(row);
    if (!row.hidden) lib.byId.set(row.id, row);
    lib.byKey.set(row.key, row);
    if (row.assetId && lib.byAssetId) lib.byAssetId.set(row.assetId, row);
    return row;
}

/* ------------------------------------------------------------------ 1. DEFAULTS, api.*, UNDO_FIELDS */
test('P6C.1C: DEFAULTS, api.* exports, and UNDO_FIELDS snapshot/undoLast', async () => {
    const { m, s } = resetEnv();
    assert.equal(IDX.api.DEFAULTS.phoneLook.externalFonts, true);
    assert.equal(s.phoneLook.externalFonts, true);
    assert.equal(IDX.api.DEFAULTS.weather.autoWeatherAlerts, false);
    assert.deepEqual(IDX.api.DEFAULTS.cardOptInApps, {});
    assert.deepEqual(IDX.api.DEFAULTS.photos.callbacks, PC.DEFAULT_PHOTO_CALLBACKS);
    assert.notEqual(IDX.api.DEFAULTS.photos.callbacks, PC.DEFAULT_PHOTO_CALLBACKS);

    const requiredKeys = [
        'PHONE_MECHANICS', 'PHONE_EXTRA_APPS', 'PHOTO_CALLBACKS', 'SERIES_CARRY', 'PERF',
        'OPT_IN_APPS', 'OPT_IN_APP_IDS', 'EXTRA_SEED_SURFACES', 'BURNER_CHANNELS',
        'ALERT_KINDS', 'ALERT_SEVERITIES', 'SNOOP_MODES', 'CLUE_STATUSES', 'SHARE_MODES',
        'DEFAULT_PHOTO_CALLBACKS', 'DEFAULT_CARRY_SECTIONS', 'SERIES_SCHEMA',
        'THEME_PREVIEW_CSP_FONTS', 'GOOGLE_FONTS_URL', 'GOOGLE_FONTS_LINK', 'isExternalFontsEnabled',
        'EXTRA_PHONE_ACTS', 'ALL_PHONE_ACTS', 'WIKI_PRESETS', 'TRACKER_PRESETS', 'BOOKINGS_PRESETS', 'BOOKING_STATUSES',
        'startSnoopSession', 'endSnoopSession', 'setSnoopOptions', 'bypassSnoop', 'recordSnoopDiscovery',
        'getSnoopLog', 'markSnoopCaught', 'setAppLocked',
        'getBurners', 'saveBurner', 'createBurner', 'updateBurner', 'deleteBurner', 'toggleBurner', 'selectBurner',
        'createAlert', 'clearAlert', 'dismissAlert', 'activeAlertsFor', 'syncWeatherAdvisoryAlerts',
        'getClues', 'addClue', 'updateClue', 'linkClueToArc', 'unlinkClueFromArc', 'toggleClueSolved', 'removeClue',
        'resolveOptInApps', 'isOptInAppEnabled', 'setOptInApp', 'getOwnerExtraApps', 'checkDueAlarms',
        'buildExtraAppFillPrompt', 'applyExtraAppFill', 'fillExtraApp',
        'previewCallbackCandidates', 'getPhotoCallbacks',
        'exportSeriesSnapshot', 'inspectSeriesSnapshot', 'importSeriesSnapshot', 'applySeriesSnapshot', 'getLibraryMediaItems',
    ];
    for (const k of requiredKeys) {
        assert.ok(Object.prototype.hasOwnProperty.call(IDX.api, k) && IDX.api[k] !== undefined, `missing api.${k}`);
        assert.ok(IDX[k] !== undefined, `missing named export ${k}`);
    }
    assert.equal(IDX.api.importSeriesSnapshot, IDX.api.applySeriesSnapshot);

    // Populate all 9 6C keys + extra carry-forward UNDO_FIELDS, trigger snapshot via patchThemeLayer, mutate, undo.
    m.optInApps = { wallet: true };
    m.phoneOptInApps = { alice: { clock: true } };
    m.extraApps = { alice: Object.assign(PEA.emptyOwnerExtraApps(), { wallet: Object.assign(PEA.emptyWallet(), { balance: 42 }) }) };
    m.extraShared = Object.assign(PEA.emptyExtraShared(), { mapImage: 'harbor-map' });
    m.burners = [{ id: 'b1', ownerId: 'alice', handle: 'nightowl', channels: ['chats'], active: true }];
    m.alerts = [{ id: 'al1', kind: 'wea', severity: 'warning', title: 'Storm', active: true }];
    m.clues = [{ id: 'cl1', ownerId: 'alice', scope: 'pov', title: 'Ticket stub', status: 'open' }];
    m.snoopLog = [{ id: 'sl1', targetId: 'bob', viewerId: 'alice', kind: 'start', at: 1 }];
    m.photoCallbacks = { lastTurn: 4, byPhoto: { pier: 4 }, bySurface: { social: 4 }, history: [{ id: 'pier', by: 'alice', surface: 'social', turn: 4, at: 1 }] };
    m.world = { networkName: 'HarborNet' };
    m.blocked = ['zed'];
    m.renamedIds = { olda: 'alice' };
    m.mergedIds = { oldb: 'bob' };
    m.relTypes = ['rival'];
    m.povLocked = true;
    m.loreMap = { 'bk::1': { knowers: ['alice'] } };
    m.turn = 9;
    m.images = { pier: { url: '/user/images/PhoneSim_chat_x/pier.png' } };
    m.scene = { pins: ['alice'], excludes: ['dana'] };

    await IDX.patchThemeLayer('chat', { pack: 'noir-editorial' });
    m.optInApps = {};
    m.phoneOptInApps = {};
    m.extraApps = {};
    m.extraShared = PEA.emptyExtraShared();
    m.burners = [];
    m.alerts = [];
    m.clues = [];
    m.snoopLog = [];
    m.photoCallbacks = PC.emptyPhotoCallbacks();
    m.world = {};
    m.blocked = [];
    m.renamedIds = {};
    m.mergedIds = {};
    m.relTypes = [];
    m.povLocked = false;
    m.loreMap = {};
    m.turn = 0;
    m.images = {};
    m.scene = { pins: [], excludes: [] };

    assert.equal(IDX.undoLast(), true);
    assert.deepEqual(m.optInApps, { wallet: true });
    assert.deepEqual(m.phoneOptInApps, { alice: { clock: true } });
    assert.equal(m.extraApps.alice.wallet.balance, 42);
    assert.equal(m.extraShared.mapImage, 'harbor-map');
    assert.equal(m.burners[0].handle, 'nightowl');
    assert.equal(m.alerts[0].title, 'Storm');
    assert.equal(m.clues[0].title, 'Ticket stub');
    assert.equal(m.snoopLog[0].id, 'sl1');
    assert.equal(m.photoCallbacks.lastTurn, 4);
    assert.equal(m.world.networkName, 'HarborNet');
    assert.deepEqual(m.blocked, ['zed']);
    assert.deepEqual(m.renamedIds, { olda: 'alice' });
    assert.deepEqual(m.mergedIds, { oldb: 'bob' });
    assert.deepEqual(m.relTypes, ['rival']);
    assert.equal(m.povLocked, true);
    assert.ok(m.loreMap['bk::1']);
    assert.equal(m.turn, 9);
    assert.ok(m.images.pier);
    assert.deepEqual(m.scene, { pins: ['alice'], excludes: ['dana'] });
});

/* ------------------------------------------------------------------ 2. memory.js lifecycle & migrateImportedMemory */
test('P6C.1C: memory.js lifecycle (empty, hydrate, rewriteCharId, deleteChar, resetChar) & migrateImportedMemory', () => {
    const empty = MEM.emptyMemory('c-empty');
    assert.deepEqual(empty.optInApps, {});
    assert.deepEqual(empty.phoneOptInApps, {});
    assert.deepEqual(empty.extraApps, {});
    assert.deepEqual(empty.extraShared, PEA.emptyExtraShared());
    assert.deepEqual(empty.burners, []);
    assert.deepEqual(empty.alerts, []);
    assert.deepEqual(empty.clues, []);
    assert.deepEqual(empty.snoopLog, []);
    assert.deepEqual(empty.photoCallbacks, PC.emptyPhotoCallbacks());

    const pm = new MEM.PhoneMemory();
    const hyd = pm._hydrateMemory({ chatId: 'c-hyd', optInApps: { wallet: true, bogus: true }, burners: 'bad', photoCallbacks: { lastTurn: 2 } }, 'c-hyd');
    assert.deepEqual(hyd.optInApps, { wallet: true });
    assert.deepEqual(hyd.burners, []);
    assert.equal(hyd.photoCallbacks.lastTurn, 2);
    assert.deepEqual(hyd.extraShared, PEA.emptyExtraShared());

    // rewriteCharId merges deviceState.lockedApps, passcodeHint (only when compatible), knows.from snoop:, and kit data.
    const { m } = resetEnv();
    m.deviceState = {
        alice: { blocked: ['carol'], lockedApps: ['wallet', 'notes'], passcode: '', passcodeHint: '' },
        dana: { blocked: ['bob'], lockedApps: ['notes', 'mail'], passcode: '', passcodeHint: 'pet name' },
    };
    m.cast.bob.knows = {
        alice: [{ text: 'Saw receipt', from: 'snoop:dana:note1' }, { text: 'Other', from: 'snoop:dana' }],
    };
    m.appProfiles['x-kit'] = {
        source: 'custom', kit: 'tracker',
        data: {
            bookings: [{ id: 'bk1', by: 'dana', title: 'Table' }, { id: 'bk2', by: 'bob', title: 'Dock' }],
            logs: [{ id: 'lg1', by: 'dana', text: 'Check' }],
            entries: [{ id: 'e1', by: 'dana', title: 'Ferry' }, { id: 'e2', by: 'dana', anon: true, title: 'Anon' }],
            metersByOwner: { alice: { hp: 90 }, dana: { hp: 50, mana: 70 } },
        },
    };
    m.burners = [PM.normalizeBurner({ id: 'b1', ownerId: 'dana', handle: 'ghost9', channels: ['chats'] })];
    m.extraApps = {
        alice: Object.assign(PEA.emptyOwnerExtraApps(), { wallet: Object.assign(PEA.emptyWallet(), { balance: 10.25 }) }),
        dana: Object.assign(PEA.emptyOwnerExtraApps(), { wallet: Object.assign(PEA.emptyWallet(), { balance: 5.50 }) }),
    };
    m.photoCallbacks = { lastTurn: 3, byPhoto: { p1: 3 }, bySurface: { 'dm:bob+dana': 3 }, history: [{ id: 'p1', by: 'dana', surface: 'dm:bob+dana', turn: 3, at: 1 }] };

    MEM.rewriteCharId(m, 'dana', 'alice', { merge: true });
    assert.deepEqual(m.deviceState.alice.lockedApps, ['wallet', 'notes', 'mail']);
    assert.equal(m.deviceState.alice.passcodeHint, 'pet name');
    assert.equal(m.cast.bob.knows.alice[0].from, 'snoop:alice:note1');
    assert.equal(m.cast.bob.knows.alice[1].from, 'snoop:alice');
    assert.equal(m.appProfiles['x-kit'].data.bookings[0].by, 'alice');
    assert.equal(m.appProfiles['x-kit'].data.logs[0].by, 'alice');
    assert.equal(m.appProfiles['x-kit'].data.entries[0].by, 'alice');
    assert.equal(m.appProfiles['x-kit'].data.entries[1].by, 'dana'); // anon preserved
    assert.deepEqual(m.appProfiles['x-kit'].data.metersByOwner.alice, { hp: 90, mana: 70 });
    assert.equal(m.appProfiles['x-kit'].data.metersByOwner.dana, undefined);
    assert.equal(m.burners[0].ownerId, 'alice');
    assert.equal(m.extraApps.alice.wallet.balance, 15.75);
    assert.equal(m.photoCallbacks.history[0].by, 'alice');
    assert.equal(m.photoCallbacks.bySurface['dm:alice+bob'], 3);

    // Mismatched passcode does NOT copy drop's passcodeHint.
    const mHint = MEM.emptyMemory('c-hint');
    mHint.deviceState = {
        a: { passcode: '1111', passcodeHint: '' },
        b: { passcode: '2222', passcodeHint: 'two-two' },
    };
    MEM.rewriteCharId(mHint, 'b', 'a', { merge: true });
    assert.equal(mHint.deviceState.a.passcodeHint, '');

    // resetChar scopes: profile (no-op), history, apps, all.
    m.snoopLog = [PM.normalizeSnoopLogEntry({ id: 'sl1', targetId: 'bob', viewerId: 'alice', kind: 'view' })];
    m.clues = [PM.normalizeEvidenceClue({ id: 'cl1', ownerId: 'alice', scope: 'pov', title: 'Key' })];
    m.phoneOptInApps = { alice: { wallet: true } };
    IDX.state.memory.resetChar('alice', 'profile');
    assert.equal(m.snoopLog.length, 1);
    assert.equal(m.photoCallbacks.history.length, 1);

    IDX.state.memory.resetChar('alice', 'history');
    assert.equal(m.snoopLog.length, 0);
    assert.equal(m.photoCallbacks.history.length, 0);
    assert.equal(m.clues.length, 1);
    assert.equal(m.appProfiles['x-kit'].data.bookings.some(b => b.by === 'alice'), false);
    assert.ok(m.appProfiles['x-kit'].data.metersByOwner.alice); // kept on history

    IDX.state.memory.resetChar('alice', 'apps');
    assert.equal(m.clues.length, 0);
    assert.equal(m.extraApps.alice, undefined);
    assert.equal(m.appProfiles['x-kit'].data.metersByOwner.alice, undefined);
    assert.deepEqual(m.phoneOptInApps.alice, { wallet: true }); // kept on apps

    IDX.state.memory.resetChar('alice', 'all');
    assert.equal(m.phoneOptInApps.alice, undefined);
    assert.equal(m.burners.length, 0);
    assert.equal(m.appProfiles['x-kit'].data.entries[0].by, '');

    // deleteChar prunes targeted alerts (no broadcast widening), knows.from, and kit data.
    m.alerts = [PM.normalizeAlert({ id: 'al-bob', title: 'Only Bob', targets: ['bob'] })];
    m.cast.carol.knows = { alice: [{ text: 'Heard', from: 'snoop:bob:m1' }] };
    m.appProfiles['x-kit'].data.metersByOwner.bob = { hp: 80 };
    m.appProfiles['x-kit'].data.entries.push({ id: 'e3', by: 'bob', title: 'Pier' });
    IDX.state.memory.deleteChar('bob', false);
    assert.equal(m.alerts.length, 0);
    assert.equal(m.cast.carol.knows.alice[0].from, 'snoop');
    assert.equal(m.appProfiles['x-kit'].data.bookings.length, 0);
    assert.equal(m.appProfiles['x-kit'].data.metersByOwner.bob, undefined);
    assert.equal(m.appProfiles['x-kit'].data.entries.find(e => e.id === 'e3').by, '');

    // migrateImportedMemory normalizes 6C fields and marks x-/code apps imported: true when untrusted.
    const dst = MEM.emptyMemory('dst');
    dst.burners = [PM.normalizeBurner({ id: 'old', ownerId: 'alice', handle: 'oldh' })];
    IDX.migrateImportedMemory({
        version: 2,
        optInApps: { maps: true, bad: true },
        photoCallbacks: { lastTurn: 7 },
        appProfiles: {
            'x-custom': { permissions: { wallet: 'allow', ai: 'allow' } },
            inlinecode: { html: '<p>hi</p>' },
            news: { label: 'Wire' },
        },
    }, dst);
    assert.deepEqual(dst.optInApps, { maps: true });
    assert.deepEqual(dst.burners, []);
    assert.equal(dst.photoCallbacks.lastTurn, 7);
    assert.equal(dst.appProfiles['x-custom'].imported, true);
    assert.equal(dst.appProfiles['x-custom'].permissions.wallet, 'off');
    assert.equal(dst.appProfiles.inlinecode.imported, true);
    assert.equal(dst.appProfiles.news.imported, undefined);
});

/* ------------------------------------------------------------------ 3. asset-manifest.js */
test('P6C.1C: isMeaningfulMemory (all 6C keys + lockedApps + deletedVoicemails) & media refs audit', async () => {
    const base = MEM.emptyMemory('c0');
    assert.equal(AM.isMeaningfulMemory(base), false);

    const withEmptyShells = MEM.emptyMemory('c0');
    withEmptyShells.extraApps = { alice: PEA.emptyOwnerExtraApps() };
    withEmptyShells.deviceState = { alice: { lockedApps: [] } };
    withEmptyShells.appState = { alice: { deletedVoicemails: [] } };
    withEmptyShells.optInApps = { unknown: true };
    assert.equal(AM.isMeaningfulMemory(withEmptyShells), false);

    const cases = [
        ['optInApps', m => { m.optInApps = { wallet: false }; }],
        ['phoneOptInApps', m => { m.phoneOptInApps = { alice: { music: true } }; }],
        ['extraApps.balance', m => { m.extraApps = { alice: { wallet: { balance: 0.05 } } }; }],
        ['extraApps.currency', m => { m.extraApps = { alice: { wallet: { currency: 'CR' } } }; }],
        ['extraApps.alarm', m => { m.extraApps = { alice: { clock: { alarms: [{ id: 'a1', time: '07:00' }] } } }; }],
        ['extraShared.mapImage', m => { m.extraShared.mapImage = 'map-1'; }],
        ['extraShared.stations', m => { m.extraShared.stations = [{ id: 's1', name: '99.1' }]; }],
        ['burners', m => { m.burners = [{ id: 'b1', ownerId: 'alice', handle: 'fox' }]; }],
        ['alerts', m => { m.alerts = [{ id: 'al1', title: 'Storm' }]; }],
        ['clues', m => { m.clues = [{ id: 'cl1', ownerId: 'alice', title: 'Key' }]; }],
        ['snoopLog', m => { m.snoopLog = [{ id: 'sl1', targetId: 'bob', viewerId: 'alice' }]; }],
        ['photoCallbacks.lastTurn0', m => { m.photoCallbacks.lastTurn = 0; }],
        ['photoCallbacks.byPhoto', m => { m.photoCallbacks.byPhoto = { pier: 0 }; }],
        ['photoCallbacks.history', m => { m.photoCallbacks.history = [{ id: 'pier' }]; }],
        ['deviceState.lockedApps', m => { m.deviceState = { alice: { lockedApps: ['wallet'] } }; }],
        ['appState.deletedVoicemails', m => { m.appState = { alice: { deletedVoicemails: ['ev_1'] } }; }],
    ];
    for (const [label, fn] of cases) {
        const m = MEM.emptyMemory('c-' + label);
        fn(m);
        assert.equal(AM.isMeaningfulMemory(m), true, `expected meaningful for ${label}`);
    }

    // Media ref scanning via auditStorageHealth (and PEA.getExtraAppsMediaRefs).
    const m = MEM.emptyMemory('c-refs');
    m.extraShared.mapImage = '/user/images/PhoneSim_library/missing-shared.png';
    m.extraApps = {
        alice: { maps: { mapImage: 'missing-alice-map' } },
        bob: { maps: { mapImage: TINY_PNG_DATA_URL } },
    };
    m.clues = [
        { id: 'cl1', ownerId: 'alice', img: 'missing-clue-img' },
        { id: 'cl-ok', ownerId: 'alice', img: `${LIB_FOLDER}/present.png` },
        { id: 'cl-hid', ownerId: 'alice', img: 'secret-hidden-clue', hideFromMe: true },
    ];
    const eaRefs = PEA.getExtraAppsMediaRefs(m);
    assert.ok(eaRefs.includes('/user/images/PhoneSim_library/missing-shared.png'));
    assert.ok(eaRefs.includes('missing-alice-map'));

    const lib = new MediaLibrary();
    lib.store = { items: {}, files: {}, redirects: {}, aliases: {} };
    lib.storeLoaded = true;
    const report = await AM.auditStorageHealthWith({
        getMem: () => m, lib, chatId: 'c-refs', storeId: 's1',
        storeFiles: new Map([[LIB_FOLDER, ['present.png']]]),
    }, { checkDisk: false, checkHashes: false });
    const wheres = report.brokenRefs.map(r => r.where);
    assert.ok(wheres.includes('extraShared.mapImage'));
    assert.ok(wheres.includes('extraApps.alice.maps.mapImage'));
    assert.ok(wheres.includes('clue:cl1'));
    assert.ok(!wheres.includes('extraApps.bob.maps.mapImage'), 'data URI must not be flagged broken');
    assert.ok(!wheres.includes('clue:cl-ok'), 'present image must resolve');
    assert.ok(!wheres.includes('clue:cl-hid'), 'hideFromMe clue must not leak in brokenRefs');
});

/* ------------------------------------------------------------------ 4. Registrations, opt-in apps, fillExtraApp */
test('P6C.1C: 4 registrations, opt-in precedence, NON_FILLABLE clock, fillExtraApp & notifications', async () => {
    const { m, s } = resetEnv();

    // 1) Opt-in apps provider registered with apply + undo.
    const prov = AIP.getOptInAppsProvider();
    assert.equal(typeof prov, 'function');
    const optList = AIP.listOptInApps({ S: () => s, mem: () => m, homeApps: IDX.homeApps, cardThemeInfo: IDX.cardThemeInfo, saveSettings: IDX.saveSettings });
    for (const id of PEA.OPT_IN_APP_IDS) {
        const row = optList.find(x => x.id === id);
        assert.ok(row && row.enabled === false, `${id} should be listed and off by default`);
        assert.equal(typeof row.apply, 'function');
        assert.ok(AIG.APP_PURPOSE[id], `APP_PURPOSE.${id}`);
    }
    const wRow = optList.find(x => x.id === 'wallet');
    const apRes = wRow.apply(true, { m, s, scope: 'chat' });
    assert.equal(apRes.ok, true);
    assert.equal(m.optInApps.wallet, true);
    apRes.undo();
    assert.equal(m.optInApps.wallet, undefined);

    // 2) Wallet capability registered with defaultMode: 'off'; appIdeas gates on opt-in enabled.
    const wCap = AB.listCapabilities().find(c => c.key === 'wallet');
    assert.ok(wCap && !wCap.placeholder && wCap.defaultMode === 'off' && wCap.importedDefault === 'off');
    stCtx.generateRaw = async () => JSON.stringify({ ideas: [{ label: 'PayPalz', icon: '💳', capabilities: ['notify', 'wallet'] }] });
    const ideaOff = await IDX.propose.appIdeas();
    assert.deepEqual(ideaOff.proposal.items[0].proposed.capabilities, ['notify']);

    // 3) Wallet payout hook: unlinked when off, credited when on.
    assert.equal(typeof PI.getWalletPayoutHook(), 'function');
    const pOff = await PI.triggerWalletPayout({ id: 'j1', title: 'Dock shift', payout: '$50' }, { m, ownerId: 'alice', jobId: 'j1' });
    assert.equal(pOff.paidVia, 'unlinked');
    assert.equal(pOff.payoutCredited, false);

    // 4) Seed surfaces: wallet & radio; music -> radio; clock unseedable.
    assert.ok(ARCS.getSeedSurface('wallet'));
    assert.ok(ARCS.getSeedSurface('radio'));
    assert.equal(ARCS.resolveSurfaceKey('music'), 'radio');
    assert.equal(ARCS.surfaceForApp({ type: 'music' }), 'radio');
    assert.equal(ARCS.surfaceForApp({ type: 'clock' }), '');

    // Notifications detail suffixes.
    assert.equal(NOTIF.baseAppOfScreen('wallet-tx-2'), 'wallet');
    assert.equal(NOTIF.baseAppOfScreen('wallet-passes'), 'wallet');
    assert.equal(NOTIF.baseAppOfScreen('maps-pins'), 'maps');
    assert.equal(NOTIF.baseAppOfScreen('voicememos-m-0'), 'voicememos');
    assert.equal(NOTIF.baseAppOfScreen('music-radio'), 'music');
    assert.equal(NOTIF.baseAppOfScreen('clock-alarms'), 'clock');
    assert.equal(NOTIF.baseAppOfScreen('city-radio'), 'city-radio');

    // All 5 strictly OFF by default.
    assert.deepEqual(IDX.resolveOptInApps('alice'), { wallet: false, maps: false, voicememos: false, music: false, clock: false });
    assert.ok(!IDX.homeApps('alice').some(a => PEA.OPT_IN_APP_IDS.includes(a.id)));
    assert.ok(!IDX.buildStory().apps.some(a => PEA.OPT_IN_APP_IDS.includes(a.id)));

    // Precedence: phone > chat > card > false.
    assert.equal(IDX.setOptInApp('wallet', true, { scope: 'card' }).ok, true);
    assert.equal(IDX.isOptInAppEnabled('wallet', 'alice'), true);
    assert.equal(IDX.setOptInApp('wallet', false, { scope: 'chat' }).ok, true);
    assert.equal(IDX.isOptInAppEnabled('wallet', 'alice'), false);
    assert.equal(IDX.setOptInApp('wallet', true, { scope: 'phone', ownerId: 'alice' }).ok, true);
    assert.equal(IDX.isOptInAppEnabled('wallet', 'alice'), true);
    assert.equal(IDX.isOptInAppEnabled('wallet', 'bob'), false);
    assert.ok(IDX.homeApps('alice').some(a => a.id === 'wallet'));
    assert.ok(!IDX.homeApps('bob').some(a => a.id === 'wallet'));
    assert.ok(IDX.appProfiles('alice').some(a => a.id === 'wallet'));
    assert.ok(!IDX.appProfiles('bob').some(a => a.id === 'wallet'));
    assert.ok(IDX.buildStory().apps.some(a => a.id === 'wallet'));

    // With wallet enabled on alice, payout credits and appIdeas allows wallet.
    const pOn = await PI.triggerWalletPayout({ id: 'j2', title: 'Dock shift', payout: '$75' }, { m, ownerId: 'alice', jobId: 'j2' });
    assert.equal(pOn.paidVia, 'wallet');
    assert.equal(IDX.getOwnerExtraApps('alice').wallet.balance, 75);
    const ideaOn = await IDX.propose.appIdeas();
    assert.deepEqual(ideaOn.proposal.items[0].proposed.capabilities, ['notify', 'wallet']);

    // Clock is non-fillable (0-token).
    assert.equal(IDX.canFillApp({ id: 'clock', type: 'clock' }), false);
    assert.equal(IDX.canFillApp({ id: 'wallet', type: 'wallet' }), true);
    IDX.setOptInApp('clock', true, { scope: 'chat' });
    let aiCalls = 0;
    stCtx.generateRaw = async () => { aiCalls++; return '{}'; };
    assert.equal((await IDX.fillExtraApp('clock', { pov: 'alice' })).ok, false);
    assert.equal(await IDX.fillApp('clock', 'fill', { manual: true }), false);
    assert.equal(aiCalls, 0);

    // fillExtraApp for music (maps to radio seed surface) and chatEpoch abort.
    IDX.setOptInApp('music', true, { scope: 'chat' });
    m.quests[0].chance = 100;
    const seenPrompts = [];
    stCtx.generateRaw = async arg => {
        seenPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({
            tracks: [{ title: 'Harbor Rain', artist: 'The Buoys', durationSec: 180 }],
            stations: [{ name: 'WHRB', freq: '99.1', desc: 'Night jazz' }],
            episodes: [{ show: 'Late Tide', title: 'Vespera Leak', transcript: 'Vespera secret' }],
        });
    };
    const origRand = Math.random;
    Math.random = () => 0.001;
    let fillRes;
    try {
        fillRes = await IDX.fillExtraApp('music', { pov: 'alice', hint: 'rainy night', manual: true, shared: true });
    } finally {
        Math.random = origRand;
    }
    assert.equal(fillRes.ok, true);
    assert.equal(fillRes.added, 2); // track + shared station; spoiler episode filtered out
    assert.equal(m.extraShared.stations.length, 1);
    assert.equal(IDX.getOwnerExtraApps('alice').music.tracks[0].title, 'Harbor Rain');
    assert.equal(IDX.getOwnerExtraApps('alice').music.episodes.length, 0);
    assert.ok(seenPrompts[0].includes('rainy night'));
    assert.ok(seenPrompts[0].includes('Odd ferry receipt')); // radio questSeed injected
    // shared: false (default) must NOT mutate extraShared.stations.
    stCtx.generateRaw = async () => JSON.stringify({
        tracks: [{ title: 'Quiet Dock', artist: 'The Buoys', durationSec: 120 }],
        stations: [{ name: 'WNEW', freq: '101.5', desc: 'Should stay skipped' }],
    });
    const fillPriv = await IDX.fillExtraApp('music', { pov: 'alice', manual: true });
    assert.equal(fillPriv.ok, true);
    assert.equal(fillPriv.added, 1);
    assert.equal(m.extraShared.stations.length, 1);

    // fillApp delegates to fillExtraApp; chatEpoch change aborts without mutating.
    stCtx.generateRaw = async () => {
        IDX.state.chatEpoch++;
        return JSON.stringify({ ledger: [{ title: 'Should not land', amount: 12, direction: 'out' }] });
    };
    const beforeLen = IDX.getOwnerExtraApps('alice').wallet.ledger.length;
    const aborted = await IDX.fillExtraApp('wallet', { pov: 'alice' });
    assert.equal(aborted.ok, false);
    assert.equal(aborted.aborted, true);
    assert.equal(IDX.getOwnerExtraApps('alice').wallet.ledger.length, beforeLen);
});

/* ------------------------------------------------------------------ 5. Snoop guards, lock screen, clues */
test('P6C.1C: snoop locked-screen unlock/end, onDeviceLock preserve, message guards, viewer restore & clues', async () => {
    const { m } = resetEnv({ openPop: true });
    IDX.setDeviceState('bob', { locked: true, passcode: '4321', passcodeHint: 'countdown' });
    IDX.setAppLocked('bob', 'wallet', true);
    const al = IDX.createAlert({ title: 'Curfew', body: 'Stay inside', showOnLock: true });
    m.appProfiles['x-note'] = { source: 'custom', label: 'Note', permissions: { flags: 'allow' } };
    m.phones.bob = { apps: [{ id: 'note', label: 'Note', html: '<p>hi</p>' }], feeds: {}, appState: {} };
    IDX.state.memory.addPublic('news', [{ title: 'Morning Paper' }]);

    const st = IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', leaveTrace: false });
    assert.equal(st.ok, true);
    assert.equal(IDX.state.pop.pov, 'bob');
    assert.equal(PSH.isPopLockedWith({ state: IDX.state, mem: () => m }, 'bob'), true);

    // While locked: alert dismiss & send are blocked; snoop unlockDevice is allowed.
    await sendPhx({ phx: 'alert', owner: 'bob', op: 'dismiss', id: al.id });
    assert.ok(!m.alerts[0].dismissedBy.includes('bob'));
    await sendPhx({ phx: 'send', owner: 'bob', text: 'nope', useAi: false });
    assert.equal(Object.keys(m.blocks).length, 0);

    await sendPhx({ phx: 'snoop', owner: 'bob', op: 'unlockDevice', code: '4321' });
    assert.equal(PM.getSnoopSession(IDX.state, 'bob').unlockedDevice, true);
    assert.equal(PSH.isPopLockedWith({ state: IDX.state, mem: () => m }, 'bob'), false);

    // renderPopout derives isLocked from isPopLockedWith (keeps unlocked snoop session, does not mark read).
    const unreadBefore = IDX.unreadFor('bob');
    IDX.state.pop.screen = 'news';
    IDX.renderPopout();
    assert.equal(PM.getSnoopSession(IDX.state, 'bob').unlockedDevice, true);
    assert.equal(IDX.unreadFor('bob'), unreadBefore);

    // Explicit snoop guards block mutations, allow read-only RPC.
    posted.length = 0;
    await sendPhx({ phx: 'send', owner: 'bob', text: 'forged', useAi: false });
    await sendPhx({ phx: 'seen', owner: 'bob', key: 'news' });
    await sendPhx({ phx: 'markallread', owner: 'bob' });
    await sendPhx({ phx: 'app', owner: 'bob', appId: 'x-note', kind: 'save', state: { hacked: 1 } });
    const actsBeforeRpc = (m.acts || []).length;
    await sendPhx({ phx: 'app', owner: 'bob', appId: 'x-note', kind: 'rpc', requestId: 'r-set', method: 'flags.set', payload: { name: 'app:x-note:a', value: 1 } });
    await sendPhx({ phx: 'app', owner: 'bob', appId: 'x-note', kind: 'rpc', requestId: 'r-get', method: 'flags.get', payload: { name: 'app:x-note:a' } });
    assert.equal(Object.keys(m.blocks).length, 0);
    assert.equal(IDX.unreadFor('bob'), unreadBefore);
    assert.equal(m.phones.bob.appState['x-note'], undefined);
    const setRes = posted.find(x => x.phxAppRes && x.requestId === 'r-set');
    const getRes = posted.find(x => x.phxAppRes && x.requestId === 'r-get');
    assert.ok(setRes && setRes.ok === false && setRes.code === 'snooping');
    assert.ok(getRes && getRes.ok === true, `getRes=${JSON.stringify(getRes)}`);
    assert.equal((m.acts || []).length, actsBeforeRpc, 'read-only RPC during leave-no-trace snoop must not log m.acts');

    // leaveTrace: true allows seen and records a snoopLog 'read' entry.
    IDX.setSnoopOptions({ leaveTrace: true });
    await sendPhx({ phx: 'seen', owner: 'bob', key: 'news' });
    assert.ok(IDX.getSnoopLog('bob').some(e => e.kind === 'read' && e.viewerId === 'alice'));
    const entry = IDX.getSnoopLog('bob')[0];
    assert.ok(IDX.markSnoopCaught(entry.id, true));

    // Locking device via setDeviceState preserves snoop session (re-locks instead of ending).
    IDX.setDeviceState('bob', { locked: false });
    IDX.setDeviceState('bob', { locked: true });
    assert.ok(PM.getSnoopSession(IDX.state, 'bob'));

    // Locked-screen snoop end works.
    await sendPhx({ phx: 'snoop', owner: 'bob', op: 'end' });
    assert.equal(PM.getSnoopSession(IDX.state, 'bob'), null);

    // Resetting/deleting the viewer while snooping restores/clears state.pop.pov away from target.
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    IDX.state.memory.resetChar('alice', 'history');
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.equal(PM.getSnoopSession(IDX.state), null);

    IDX.startSnoopSession({ viewerId: 'dana', targetId: 'bob', authorBypass: true });
    IDX.state.memory.deleteChar('dana', false);
    assert.equal(IDX.state.pop.pov, null);

    // Clue API round-trip (no premise leaked).
    const cAdd = IDX.addClue({ ownerId: 'alice', scope: 'pov', title: 'Rusty key', note: 'Found at pier 4' });
    assert.equal(cAdd.ok, true);
    assert.equal(IDX.updateClue(cAdd.clue.id, { note: 'Pier 4 locker' }).ok, true);
    assert.equal(IDX.toggleClueSolved(cAdd.clue.id).ok, true);
    assert.equal(IDX.getClues('alice').length, 1);
    assert.equal(IDX.removeClue(cAdd.clue.id), true);
    assert.equal(IDX.getClues('alice').length, 0);
});

/* ------------------------------------------------------------------ 6. App kits, receiptId, preview, createRule alert block */
test('P6C.1C: KIT_ACTION_MAP, app-bridge preview, shop receiptId, kit fillApp & createRule alert rejection', async () => {
    const { m } = resetEnv();
    m.appProfiles['x-wiki'] = { id: 'x-wiki', source: 'custom', kit: 'wiki', label: 'Codex', data: { entries: [], categories: [] } };
    m.appProfiles['x-trk'] = { id: 'x-trk', source: 'custom', kit: 'tracker', label: 'Vitals', data: { meters: [], logs: [] } };
    m.appProfiles['x-bk'] = { id: 'x-bk', source: 'custom', kit: 'bookings', label: 'Tables', data: { services: [], bookings: [] } };
    m.appProfiles['x-shop'] = { id: 'x-shop', source: 'custom', kit: 'shop', label: 'Mart', levers: { currency: '$' }, data: { catalog: [{ id: 'tea', name: 'Tea', price: 5 }], orders: [] } };
    m.appProfiles['x-auto'] = { id: 'x-auto', source: 'custom', label: 'Auto', permissions: { automations: 'allow' } };

    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-wiki', kind: 'entry', data: { title: 'Pier 9', body: 'Old ferry dock.' } });
    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-trk', kind: 'meter', data: { id: 'hp', value: 75, min: 0, max: 100 } });
    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-trk', kind: 'log', data: { tag: 'Rest', text: 'Slept 6h' } });
    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-bk', kind: 'booking', data: { op: 'create', title: 'Dinner', date: '2026-06-20', time: '19:00', party: 2 } });
    assert.equal(m.appProfiles['x-wiki'].data.entries.length, 1);
    assert.equal(m.appProfiles['x-trk'].data.metersByOwner.alice.hp, 75);
    assert.equal(m.appProfiles['x-trk'].data.logs.length, 1);
    assert.equal(m.appProfiles['x-bk'].data.bookings.length, 1);

    // buildCustomAppPreview filters bookings to ownerId (computed before sanitizeKitAppsForRender).
    m.appProfiles['x-bk'].data.bookings.push({ id: 'bk-bob', by: 'bob', title: 'BOB_SECRET_BOOKING', date: '2026-06-21', status: 'pending' });
    const prevAlice = IDX.buildCustomAppPreview({ appId: 'x-bk', ownerId: 'alice' });
    const prevDoc = typeof prevAlice === 'string' ? prevAlice : (prevAlice.srcdoc || prevAlice.doc || JSON.stringify(prevAlice));
    assert.ok(prevDoc.includes('Dinner'));
    assert.ok(!prevDoc.includes('BOB_SECRET_BOOKING'));

    // App Studio preview forwarding for entry/log/meter/booking.
    const liveCalls = [];
    const frameWin = { postMessage: () => {} };
    const sess = AB.createPreviewSessionController({
        appId: 'x-wiki', ownerId: 'alice', dryRun: false,
        onLiveKit: payload => { liveCalls.push(payload.kind); return true; },
    });
    for (const kind of ['entry', 'log', 'meter', 'booking']) {
        const handled = await sess.handleMessage({ source: frameWin, origin: 'null', data: { phxApp: kind, data: { title: 't' } } }, { iframe: { contentWindow: frameWin } });
        assert.equal(handled, true, `preview should handle ${kind}`);
    }
    assert.deepEqual(liveCalls, ['entry', 'log', 'meter', 'booking']);

    // Shop order: unverified paidVia dropped; verified one-time receiptId attached.
    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-shop', kind: 'order', data: { items: [{ id: 'tea', name: 'Tea', n: 1, price: 5 }], total: 5, paidVia: 'wallet' } });
    assert.equal(m.appProfiles['x-shop'].data.orders[0].paidVia, undefined);
    assert.equal(m.appProfiles['x-shop'].data.orders[0].receiptId, undefined);

    const rc = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 10, currency: '$' });
    await sendPhx({ phx: 'app', owner: 'alice', appId: 'x-shop', kind: 'order', data: { items: [{ id: 'tea', name: 'Tea', n: 2, price: 5 }], total: 10, paidVia: 'wallet', receiptId: rc.receiptId } });
    assert.equal(m.appProfiles['x-shop'].data.orders[1].paidVia, 'wallet');
    assert.equal(m.appProfiles['x-shop'].data.orders[1].receiptId, rc.receiptId);

    // fillApp merges wiki/tracker/bookings with spoiler filtering and strips AI meter.flag.
    stCtx.generateRaw = async () => JSON.stringify({
        categories: ['Transit', 'Vespera'],
        entries: [{ title: 'Line A', cat: 'Transit', body: 'Runs hourly.' }, { title: 'Vespera Vault', body: 'Secret' }],
    });
    assert.equal(await IDX.fillApp('x-wiki', '', { manual: true }), true);
    assert.deepEqual(m.appProfiles['x-wiki'].data.categories, ['Transit']);
    assert.ok(m.appProfiles['x-wiki'].data.entries.some(e => e.title === 'Line A'));
    assert.ok(!m.appProfiles['x-wiki'].data.entries.some(e => /Vespera/.test(e.title)));

    stCtx.generateRaw = async () => JSON.stringify({
        meters: [{ id: 'mana', label: 'Mana', value: 150, min: 0, max: 100, flag: 'global:evil', color: 'ok' }],
        logs: [{ tag: 'Init', text: 'Calibrated' }],
    });
    assert.equal(await IDX.fillApp('x-trk', '', { manual: true }), true);
    const mana = m.appProfiles['x-trk'].data.meters.find(x => x.id === 'mana');
    assert.equal(mana.value, 100);
    assert.equal(mana.flag, undefined);

    stCtx.generateRaw = async () => JSON.stringify({
        services: [{ title: 'Harbor Booth', price: 25, slots: ['18:00', '20:00'] }],
    });
    assert.equal(await IDX.fillApp('x-bk', '', { manual: true }), true);
    assert.equal(m.appProfiles['x-bk'].data.services[0].title, 'Harbor Booth');

    // PHX.automations.createRule rejects then.action === 'alert'.
    const ruleRes = await IDX.dispatchAppBridge({
        appId: 'x-auto', owner: 'alice', method: 'automations.createRule',
        payload: { name: 'Spam Alert', then: { action: 'alert', text: 'PANIC' } },
        gesture: { active: true, kind: 'click', ts: Date.now() },
        hostGesture: { activated: true, userActivation: true, focused: true, interacted: true, visible: true, hasUserActivationApi: true },
    });
    assert.equal(ruleRes.ok, false);
    assert.match(String(ruleRes.error || ''), /alert/i);

    // ext dryRun error unwraps { ok: false } matching live; ext undoData.data.ownerId rewrites & prunes.
    m.appProfiles['x-shop'].permissions = { wallet: 'allow' };
    const sb = AB.createAppSandbox({ appId: 'x-shop', ownerId: 'alice' });
    const drFail = await IDX.dispatchAppBridge({
        appId: 'x-shop', owner: 'alice', method: 'wallet.pay',
        payload: { amount: 5000, currency: '$', to: 'Mart' }, dryRun: true, sandboxState: sb,
    });
    assert.equal(drFail.ok, false);
    assert.equal(drFail.code, 'insufficient_funds');

    const actList = [
        { id: 'a1', owner: 'alice', method: 'wallet.pay', undoable: true, undoData: { kind: 'ext', data: { ownerId: 'alice', cents: 500, txId: 't1', receiptId: 'r1' } } },
        { id: 'a2', owner: 'bob', method: 'wallet.pay', undoable: true, undoData: { kind: 'ext', data: { ownerId: 'bob', cents: 200, txId: 't2', receiptId: 'r2' } } },
    ];
    AB.rewriteAppActivityChar(actList, 'alice', 'alicia');
    assert.equal(actList[0].undoData.data.ownerId, 'alicia');
    AB.pruneAppActivityChar(actList, 'bob');
    assert.equal(actList[1].undoable, false);
    assert.equal(actList[1].undoData, null);
    assert.equal(actList[0].undoable, true);
});

/* ------------------------------------------------------------------ 7. Alerts & Alarms */
test('P6C.1C: runRule alert, fireEvent ev.alert (+ undo), runWeather autoWeatherAlerts, checkDueAlarms', async () => {
    const { m, s } = resetEnv();

    // runRule alert: 0 AI calls, resolves sendToNet & never, escapes toast, fails closed when empty, rejects app-owned.
    const r1 = RU.newRule({
        id: 'ru-al', name: 'Lab Drill',
        then: { action: 'alert', alertTitle: 'Drill for {{pov}}', text: 'Evacuate', sendToNet: 'lab', never: ['bob'] },
    });
    assert.equal(await IDX.runRule(r1, { force: true }), true);
    assert.equal(m.alerts.length, 1);
    assert.deepEqual(m.alerts[0].targets, ['alice']);
    assert.ok(toastOpts.some(t => t.opts && t.opts.escapeHtml === true && /Drill for/.test(t.msg)));

    const rEmpty = RU.newRule({ id: 'ru-empty', name: 'Nobody', then: { action: 'alert', text: 'X', sendToNet: 'lab', never: ['alice', 'bob'] } });
    assert.equal(await IDX.runRule(rEmpty, { force: true }), false);
    const rApp = Object.assign(RU.newRule({ id: 'ru-app', name: 'App', then: { action: 'alert', text: 'X' } }), { source: { appId: 'x-evil', owner: 'alice' } });
    assert.equal(await IDX.runRule(rApp, { force: true }), false);
    assert.equal(m.alerts.length, 1);

    // fireEvent ev.alert + undoEvent removes alert.
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'Gale warning issued', phones: [], public: [] });
    const ev = EV.newEvent({
        id: 'ev-gale', name: 'Gale', reach: 'public', prompt: 'A gale hits.',
        alert: { enabled: true, kind: 'storm', severity: 'extreme', title: 'Gale Warning', body: 'Seek shelter', showOnLock: true },
    });
    assert.equal(await IDX.fireEvent(ev, { manual: true, quiet: true }), true);
    const log = m.eventLog[m.eventLog.length - 1];
    assert.equal(log.alertIds.length, 1);
    assert.ok(IDX.api.E().story.alerts.some(a => a.title === 'Gale Warning'), 'cached engine story must include new ev.alert');
    assert.ok(IDX.buildStory().alerts.some(a => a.title === 'Gale Warning'));
    IDX.undoEvent(log.id);
    assert.ok(!m.alerts.some(a => a.title === 'Gale Warning'));

    // Scoped private ev.targets and raw ev.alert.targets resolving to empty fail closed (never broadcast to all).
    const evPrivEmpty = EV.newEvent({
        id: 'ev-priv-empty', name: 'PrivEmpty', reach: 'private', targets: ['net:nonexistent'], prompt: 'Nothing.',
        alert: { enabled: true, title: 'ShouldNotBroadcastPriv', body: 'X' },
    });
    assert.equal(await IDX.fireEvent(evPrivEmpty, { manual: true, quiet: true }), true);
    assert.ok(!m.alerts.some(a => a.title === 'ShouldNotBroadcastPriv'));
    const evEmptyTg = EV.newEvent({
        id: 'ev-empty-tg', name: 'Empty', reach: 'public', prompt: 'Nothing.',
        alert: { enabled: true, title: 'ShouldNotBroadcast', body: 'X' },
    });
    evEmptyTg.alert.targets = ['net:nonexistent'];
    assert.equal(await IDX.fireEvent(evEmptyTg, { manual: true, quiet: true }), true);
    assert.ok(!m.alerts.some(a => a.title === 'ShouldNotBroadcast'));

    // runWeather autoWeatherAlerts: strictly off by default (even though s.weather.enabled === true).
    m.weather = {
        today: '2026-06-15', climate: 'temperate',
        days: { '2026-06-15': { cond: 'storm', hi: 118, lo: 90, now: 115, src: 'user' } },
        areaDays: { 'North Docks': { '2026-06-15': { cond: 'blizzard', hi: -10, lo: -25, now: -15, src: 'user' } } },
    };
    const beforeWx = m.alerts.length;
    IDX.runWeather(true, { silent: true });
    assert.equal(m.alerts.length, beforeWx);

    s.weather.autoWeatherAlerts = true;
    IDX.runWeather(true, { silent: true });
    const afterWx = m.alerts.length;
    assert.ok(afterWx > beforeWx, 'expected weather advisory alert when autoWeatherAlerts is true');
    // Idempotent on repeat run.
    IDX.runWeather(true, { silent: true });
    assert.equal(m.alerts.length, afterWx);

    // checkDueAlarms: only runs for phones with clock enabled, idempotent, 0-token.
    PEA.ensureOwnerExtraApps(m, 'alice').clock.alarms.push({ id: 'am1', label: 'Shift', time: '14:30', enabled: true, repeat: false });
    PEA.ensureOwnerExtraApps(m, 'bob').clock.alarms.push({ id: 'am2', label: 'Nap', time: '14:30', enabled: true, repeat: false });
    assert.equal(IDX.setOptInApp('clock', true, { scope: 'phone', ownerId: 'alice' }).ok, true);
    const savesBeforeTick = saveCount;
    IDX.state.memory.tick({ time: '14:35' });
    assert.ok(saveCount > savesBeforeTick, 'onClockTick must save when an alarm fires');
    const aliceActs = (m.acts || []).filter(a => a.what === 'alarm' && a.who === 'alice');
    const bobActs = (m.acts || []).filter(a => a.what === 'alarm' && a.who === 'bob');
    assert.equal(aliceActs.length, 1);
    assert.equal(bobActs.length, 0);
    const savesBefore = saveCount;
    assert.equal(IDX.checkDueAlarms().length, 0); // idempotent
    assert.equal(saveCount, savesBefore, 'checkDueAlarms must not save when nothing fired');
});

/* ------------------------------------------------------------------ 8. Burners zero-leak */
test('P6C.1C: burner CRUD clears activeBurners & phoneSend/phoneCall/socialPost never leak ownerId', async () => {
    const { m } = resetEnv();
    const cr = IDX.createBurner({ ownerId: 'alice', handle: 'HarborFox', number: '555-0199', channels: ['chats', 'phone', 'social'] });
    assert.equal(cr.ok, true);
    const bid = cr.burner.id;

    // phoneSend with burner (no AI and with AI).
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    const seenPrompts = [];
    const seenSystems = [];
    stCtx.generateRaw = async arg => {
        seenPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        seenSystems.push(arg && typeof arg === 'object' ? String(arg.systemPrompt || '') : '');
        return JSON.stringify({ script: '[bob] 14:02** Who is this?', summary: 'Bob asked who it was.' });
    };
    assert.equal(await IDX.phoneSend('Meet at pier 4', { burnerId: bid, logAct: true }), true);
    for (const r of Object.values(m.blocks)) {
        assert.ok(!JSON.stringify(r).toLowerCase().includes('alice'), `record leaked owner: ${JSON.stringify(r)}`);
        assert.equal(r.burner, true);
    }
    assert.equal((m.acts || []).length, 0);
    const qText = m.queue[m.queue.length - 1];
    assert.equal(qText.by, null);
    assert.deepEqual(qText.chars, []);
    assert.deepEqual(qText.knowers, ['bob']);
    assert.ok(!qText.text.toLowerCase().includes('alice'));
    assert.ok(seenPrompts[0].includes('HarborFox'));
    assert.ok(!seenSystems[0].includes('Alice'), `systemPrompt leaked userName: ${seenSystems[0]}`);
    assert.ok(seenSystems[0].includes('Someone (unknown alias line)'));

    // phoneCall with burner.
    stCtx.generateRaw = async () => JSON.stringify({ answered: true, transcript: 'Hello?', summary: 'Brief call.' });
    assert.equal(await IDX.phoneCall('bob', { burnerId: bid, logAct: true }), true);
    assert.equal((m.acts || []).length, 0);
    const qCall = m.queue[m.queue.length - 1];
    assert.equal(qCall.by, null);
    assert.deepEqual(qCall.knowers, ['bob']);
    assert.ok(!qCall.text.toLowerCase().includes('alice'));

    // socialPost via onPhoneMessage with burner.
    stCtx.generateRaw = async () => JSON.stringify({ text: 'Fog is rolling in.' });
    await sendPhx({ phx: 'post', owner: 'alice', app: 'social', text: 'fog', burnerId: bid });
    const post = m.publicFeeds.social[m.publicFeeds.social.length - 1];
    assert.equal(post.by, 'HarborFox');
    assert.equal(post.burner, true);
    assert.equal(post.anon, true);
    assert.ok(!JSON.stringify(post).toLowerCase().includes('alice'));
    assert.equal((m.acts || []).length, 0);
    const qPost = m.queue[m.queue.length - 1];
    assert.equal(qPost.by, null);
    assert.deepEqual(qPost.chars, []);

    // Invalid explicit burner fails closed.
    assert.equal(await IDX.phoneSend('Leak?', { burnerId: 'missing', useAi: false }), false);

    // activeBurners cleared on disable, rename, delete.
    assert.equal(IDX.selectBurner('alice', bid).ok, true);
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), bid);
    IDX.toggleBurner(bid, false);
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), '');
    IDX.toggleBurner(bid, true);
    IDX.selectBurner('alice', bid);
    IDX.updateBurner(bid, { handle: 'HarborOwl' });
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), '');
    IDX.selectBurner('alice', bid);
    assert.equal(IDX.deleteBurner(bid), true);
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice'), '');
});

/* ------------------------------------------------------------------ 9. Photo-Bank Callbacks */
test('P6C.1C: photoSheet shared-with-them, photoUses, callbacks, refreshSharedFeed, imagesPass & stripDsl', async () => {
    const { m, s } = resetEnv();
    seedMediaItem({ id: 'pier-pub', owner: 'alice', share: 'public', desc: 'Sunny pier', tags: ['pier', 'sun'] });
    seedMediaItem({ id: 'alice-priv', owner: 'alice', share: 'private', desc: 'Diary page' });
    seedMediaItem({ id: 'bob-shared', owner: 'bob', share: 'friends', desc: 'Boat deck', holders: ['alice'] });
    seedMediaItem({ id: 'bob-only', owner: 'bob', share: 'friends', desc: 'Solo wrench' });
    seedMediaItem({ id: 'carol-secret', owner: 'carol', share: 'public', desc: 'Bakery loaf' });

    // photoSheet includes shared-with-them for isolated alice, excludes bob-only.
    const sheet = IDX.api.photoSheet({ ids: ['alice'], viewer: ['alice'], isolated: true });
    assert.ok(sheet.includes('bob-shared'));
    assert.ok(!sheet.includes('bob-only'));

    // photoUses indexes [CALLBACK:...] (incl. [QUOTE:]-prefixed) and copies turn; neededPhotos skips callback-only.
    m.blocks['u:cb0'] = {
        key: 'u:cb0', kind: 'user', order: 1, pov: 'alice', ckey: 'D:alice+bob', turn: 2,
        script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 10:00** [QUOTE:bob|remember?] [CALLBACK:pier-pub] "good day"\n[alice] 10:01** [CALLBACK:missing-cb]',
    };
    const uses = IDX.photoUses();
    assert.equal(uses.get('pier-pub')[0].turn, 2);
    assert.equal(uses.get('pier-pub')[0].callback, true);
    assert.ok(!IDX.neededPhotos().some(x => x.id === 'missing-cb'));

    // 0-token miss when chance is 0; no record on dryRun or preview.
    s.photos.callbacks.dmChance = 0;
    s.photos.callbacks.groupChance = 0;
    const ev = EV.newEvent({ id: 'ev-cb', name: 'Chat', reach: 'private', outputs: ['dm'], targets: ['alice', 'bob'], prompt: 'Say hi' });
    const dryMiss = await IDX.fireEvent(ev, { dryRun: true, manual: true });
    assert.ok(!/CALLBACK/i.test(dryMiss.user));
    assert.equal(IDX.getPhotoCallbacks().history.length, 0);

    s.photos.callbacks.dmChance = 1;
    const dryHit = await IDX.fireEvent(ev, { dryRun: true, manual: true });
    assert.ok(/CALLBACK/i.test(dryHit.user));
    assert.equal(IDX.getPhotoCallbacks().history.length, 0);

    // offerToAI: false suppresses callback prompt nudge.
    s.photos.offerToAI = false;
    const dryOff = await IDX.fireEvent(ev, { dryRun: true, manual: true });
    assert.ok(!/CALLBACK/i.test(dryOff.user));
    s.photos.offerToAI = true;

    // phoneSend resolves & pins [CALLBACK:pier-pub], records turn, rejects private [CALLBACK:alice-priv].
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    assert.equal(await IDX.phoneSend('[CALLBACK:alice-priv]', { useAi: false }), false);
    assert.equal(await IDX.phoneSend('[CALLBACK:pier-pub] "throwback"', { useAi: false }), true);
    const savedCb = Object.values(m.blocks).find(r => r.key !== 'u:cb0');
    assert.equal(savedCb.turn, 5);
    assert.ok(savedCb.script.includes('[CALLBACK:pier-pub'));
    assert.equal(IDX.getPhotoCallbacks().byPhoto['pier-pub'], 5);

    // refreshSharedFeed('social'): schema, liftPhoto before validateSocialCallback, caption [CALLBACK], secretOf filter, turn.
    m.turn = 20;
    s.photos.callbacks.socialChance = 1;
    const socPrompts = [];
    stCtx.generateRaw = async arg => {
        socPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({
            items: [
                { by: 'alice', text: 'Remember this!', img: 'pier-pub', callback: true, throwback: 'Day 1' },
                { by: 'alice', text: 'Sneaky [SOCIAL:alice-priv]' },
                { by: 'alice', text: 'Caption sneak', caption: '[CALLBACK:alice-priv]' },
            ],
        });
    };
    const added = await IDX.refreshSharedFeed('social', { quiet: true, manual: true });
    assert.equal(added, 3);
    assert.ok(socPrompts[0].includes('throwback') && socPrompts[0].includes('callback'));
    assert.ok(!socPrompts[0].includes('carol-secret'), 'NAMES.secretOf sender excluded from social roll');
    const okRow = m.publicFeeds.social.find(x => x.text.includes('Remember this!'));
    const sneakRow = m.publicFeeds.social.find(x => x.text.includes('Sneaky'));
    const capRow = m.publicFeeds.social.find(x => x.text.includes('Caption sneak'));
    assert.equal(okRow.img, 'pier-pub');
    assert.equal(okRow.callback, true);
    assert.equal(okRow.turn, 20);
    assert.equal(sneakRow.img, undefined);
    assert.equal(capRow.img, undefined);
    assert.equal(IDX.getPhotoCallbacks().byPhoto['pier-pub'], 20);

    // fireEvent callback rollback on undoEvent.
    m.turn = 30;
    stCtx.generateRaw = async () => JSON.stringify({
        summary: 'Posted throwback',
        phones: ['[[PHONE:ALICE:WITH=bob]]\n[alice] 15:00** [CALLBACK:bob-shared]'],
        public: [{ app: 'social', items: [{ by: 'alice', text: 'Bad [SOCIAL:alice-priv]' }] }],
    });
    const evPub = EV.newEvent({ id: 'ev-cb2', name: 'Mixed', reach: 'mixed', targets: ['alice', 'bob'], prompt: 'Share' });
    assert.equal(await IDX.fireEvent(evPub, { manual: true, quiet: true }), true);
    assert.equal(IDX.getPhotoCallbacks().byPhoto['bob-shared'], 30);
    assert.equal(m.publicFeeds.social.find(x => x.text.includes('Bad')).img, undefined);
    IDX.undoEvent(m.eventLog[m.eventLog.length - 1].id);
    assert.equal(IDX.getPhotoCallbacks().byPhoto['bob-shared'], undefined);

    // imagesPass skips [CALLBACK:...] and callback: true items.
    s.images.enabled = true;
    s.images.approval = 'manual';
    s.images.uses = { photos: true, posts: true, news: true };
    await IDX.imagesPass({
        scripts: ['[[PHONE:ALICE:WITH=bob]]\n[alice] 16:00** [CALLBACK:never-gen-1]\n[alice] 16:01** [SOCIAL:real-gen-1]'],
        j: { public: [{ app: 'social', items: [{ text: 'tb', img: 'never-gen-2', callback: true }, { text: 'new', img: 'real-gen-2' }] }] },
    });
    const slotIds = m.imageSlots.map(x => x.id);
    assert.ok(!slotIds.includes('never-gen-1'));
    assert.ok(!slotIds.includes('never-gen-2'));
    assert.ok(slotIds.includes('real-gen-1'));
    assert.ok(slotIds.includes('real-gen-2'));

    // stripDsl strips [CALLBACK], [CALLBACK:...], [CALLBACK-...].
    assert.equal(PEH.stripCallbackDsl('a [CALLBACK] b [CALLBACK:pier-pub] c [CALLBACK-old] d').replace(/\s+/g, ' ').trim(), 'a b c d');
    assert.ok(IDX.previewCallbackCandidates({ sender: 'alice', audience: ['bob'] }).total >= 1);
});

/* ------------------------------------------------------------------ 10. Performance: validRecords, inline sig, closePopout */
test('P6C.1C: validRecords cache invalidation, INTERNAL/PHONE slot.dataset.sig, and closePopout phxPause/reopen', () => {
    const { m, s } = resetEnv({ openPop: true });
    const legacyMes = '```\n[[PHONE:ALICE:WITH=bob]]\n[bob] 11:00** hi\n```';
    stCtx.chat = [
        { name: 'Bob', is_user: false, send_date: '10', mes: legacyMes },
        { name: 'Alice', is_user: false, send_date: '11', mes: '```\n[[INTERNAL:ALICE:CALM]]\nTHOUGHT: Quiet.\n```' },
    ];
    const b0 = IDX.extractBlocks(legacyMes)[0];
    const k0 = 'm:' + PERF.hash32('10|Bob') + ':0';
    m.blocks[k0] = { key: k0, kind: 'phone', idx: 0, srcHash: b0.srcHash, script: b0.body, pov: 'alice', ckey: 'D:alice+bob', at: 1 };
    assert.equal(IDX.validRecords().length, 1);
    assert.equal(IDX.validRecords().length, 1);
    // Flipping legacyTags invalidates via extractKey.
    s.narrator.legacyTags = false;
    assert.equal(IDX.validRecords().length, 0);
    s.narrator.legacyTags = true;
    assert.equal(IDX.validRecords().length, 1);
    // Mutating message invalidates.
    stCtx.chat[0].mes = 'no phone here';
    assert.equal(IDX.validRecords().length, 0);
    stCtx.chat[0].mes = legacyMes;
    assert.equal(IDX.validRecords().length, 1);

    // Inline PHONE & INTERNAL slot.dataset.sig skip unchanged re-renders and invalidate on changes.
    const makeSlotHost = () => {
        let appends = 0;
        const slot = makeEl('div');
        slot.getAttribute = name => (name === 'data-phx-slot' ? '0' : null);
        slot.appendChild = ch => { appends++; slot._last = ch; return ch; };
        const host = makeEl('div');
        host.querySelector = sel => (sel === '[data-phx-slot]' ? slot : null);
        host.querySelectorAll = sel => (sel === '[data-phx-slot]' ? [slot] : []);
        return { slot, host, getAppends: () => appends };
    };
    const ph = makeSlotHost();
    const it = makeSlotHost();
    elements.set('#chat .mes[mesid="0"] .mes_text', ph.host);
    elements.set('#chat .mes[mesid="1"] .mes_text', it.host);

    IDX.decorateMessage(0);
    IDX.decorateMessage(1);
    assert.equal(ph.getAppends(), 1);
    assert.equal(it.getAppends(), 1);
    const phSig1 = ph.slot.dataset.sig;
    const itSig1 = it.slot.dataset.sig;
    assert.ok(phSig1 && itSig1);

    // Repeat with no changes -> skipped.
    IDX.decorateMessage(0);
    IDX.decorateMessage(1);
    assert.equal(ph.getAppends(), 1);
    assert.equal(it.getAppends(), 1);

    // Changing callbackBadge / sounds / photoState / alerts invalidates.
    s.photos.callbacks.badge = false;
    IDX.decorateMessage(0);
    assert.equal(ph.getAppends(), 2);
    assert.notEqual(ph.slot.dataset.sig, phSig1);

    s.phoneLook.sounds = true;
    IDX.decorateMessage(0);
    assert.equal(ph.getAppends(), 3);

    m.photoState = { p1: { never: ['alice'] } };
    IDX.decorateMessage(1);
    assert.equal(it.getAppends(), 2);
    assert.notEqual(it.slot.dataset.sig, itSig1);

    // closePopout posts { phxPause: true } with safe origin, unmounts iframe, and reopen creates a fresh iframe.
    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    const frameBefore = popFrame;
    const srcBefore = frameBefore.srcdoc;
    assert.ok(srcBefore && srcBefore.length > 0);
    postedOrigins.length = 0;
    IDX.closePopout();
    assert.ok(postedOrigins.some(p => p.msg && p.msg.phxPause === true && p.targetOrigin === ORIGIN));
    assert.equal(popFrame, null);
    assert.equal(IDX.state.popFrame, null);
    assert.equal(frameBefore.srcdoc, srcBefore); // detached node preserves srcdoc
    IDX.openPopout({ pov: 'alice', screen: 'apps' });
    assert.ok(popFrame && popFrame !== frameBefore && popFrame.srcdoc.length > 0);
});

/* ------------------------------------------------------------------ 11. Series Carry-Forward & buildThemePreviewDoc */
test('P6C.1C: series carry-forward (export/inspect/import, merge perms, cardTheme, cardOptInApps, trigPrev, undo) & buildThemePreviewDoc', async () => {
    const disk = makeDisk();
    const { m, s } = resetEnv({ disk });
    s.ai.customKey = 'sk-supersecretkey1234567890';
    s.cardOptInApps = { 'bob_card.png': { wallet: true, maps: true } };
    IDX.state.cardTheme = { pack: 'noir-editorial' };
    IDX.state.cardThemeMeta = { file: IDX.cardThemeInfo().file, key: 'bob_card.png', kind: 'card' };
    m.world = { networkName: 'Book1Net' };
    m.optInApps = { music: true };
    m.extraApps = { alice: Object.assign(PEA.emptyOwnerExtraApps(), { wallet: Object.assign(PEA.emptyWallet(), { balance: 120 }) }) };
    m.appProfiles['x-new'] = { source: 'custom', label: 'NewApp', html: '<p>n</p>', permissions: { ai: 'allow', wallet: 'allow' }, limits: { requireUserGesture: false, allowedFlags: ['g:1'] } };
    m.appProfiles['x-keep'] = { source: 'custom', label: 'KeepSnap', html: '<p>s</p>', permissions: { ai: 'allow', wallet: 'allow' } };
    m.blocks['u:old'] = { key: 'u:old', kind: 'user', order: 1, script: '[[PHONE:ALICE]]\n[alice] 10:00** old' };
    seedMediaItem({ id: 'lib-pic', owner: 'alice', scope: 'library', share: 'public', desc: 'Library harbor' });
    seedMediaItem({ id: 'chat-pic', owner: 'alice', scope: 'chat', share: 'public', desc: 'Chat only' });
    m.extraShared.mapImage = 'lib-pic';
    m.notDupes = ['alice+bob'];

    assert.deepEqual(IDX.getLibraryMediaItems().map(x => x.id), ['lib-pic']);
    const snap = IDX.exportSeriesSnapshot({ bookTitle: 'Book 1', nextBookTitle: 'Book 2' });
    assert.equal(snap.schema, SC.SERIES_SCHEMA);
    assert.equal(snap.v, 1);
    assert.ok(!JSON.stringify(snap).includes('sk-supersecretkey1234567890'));

    const insp = IDX.inspectSeriesSnapshot(snap);
    assert.equal(insp.ok, true);
    assert.equal(insp.mediaItems[0].selectKey, 'idx:0');
    assert.ok(!JSON.stringify(insp).includes('OBSIDIAN_ARC_PREMISE_999'));

    // Fresh target chat for merge: pre-existing x-keep must NOT be downgraded when overwriteMatches is false.
    const env2 = resetEnv({ disk });
    seedMediaItem({ id: 'lib-pic', owner: 'alice', scope: 'library', share: 'public', desc: 'Library harbor' });
    const m2 = env2.m;
    m2.appProfiles['x-keep'] = {
        source: 'custom', label: 'KeepLocal', html: '<p>l</p>',
        permissions: { ai: 'allow', wallet: 'ask', images: 'allow' },
        limits: { requireUserGesture: false, allowedFlags: ['local:ok'] },
    };
    m2.settingsOverride = { apps: { allowedFlags: ['local:flag'] } };
    m2.world = { networkName: 'LocalNet' };
    m2.turn = 12;

    // Failed import is a no-op and pushes NO bogus undo entry.
    const undoBefore = (IDX.state.undo || []).length;
    const badRes = await IDX.importSeriesSnapshot({ schema: 'wrong', v: 99 });
    assert.equal(badRes.ok, false);
    const badDate = await IDX.importSeriesSnapshot(snap, { mode: 'merge', startDate: '2026-02-31' });
    assert.equal(badDate.ok, false);
    assert.equal((IDX.state.undo || []).length, undoBefore);
    assert.equal(m2.world.networkName, 'LocalNet');

    const mergeRes = await IDX.importSeriesSnapshot(snap, { mode: 'merge', overwriteMatches: false, trustPermissions: false });
    assert.equal(mergeRes.ok, true);
    assert.deepEqual(m2.appProfiles['x-keep'].permissions, { ai: 'allow', wallet: 'ask', images: 'allow' });
    assert.deepEqual(m2.appProfiles['x-keep'].limits, { requireUserGesture: false, allowedFlags: ['local:ok'] });
    assert.equal(m2.appProfiles['x-keep'].imported, undefined);
    assert.deepEqual(m2.settingsOverride.apps.allowedFlags, ['local:flag']);
    assert.equal(m2.appProfiles['x-new'].permissions.ai, 'ask');
    assert.equal(m2.appProfiles['x-new'].permissions.wallet, 'off');
    assert.equal(m2.appProfiles['x-new'].imported, true);
    assert.equal(m2.appProfiles['x-new'].limits.requireUserGesture, true);
    assert.equal(m2.appProfiles['x-new'].limits.allowedFlags, undefined);
    assert.deepEqual(IDX.rawSettings().cardOptInApps['bob_card.png'], { wallet: true, maps: true });
    assert.equal(mergeRes.cardThemeSaved, true);
    assert.equal(disk.getJson(IDX.cardThemeInfo().file).pack, 'noir-editorial');
    assert.ok(m2.trigPrev && typeof m2.trigPrev === 'object');
    assert.equal(m2.extraShared.mapImage, 'lib-pic');
    assert.deepEqual(m2.notDupes, ['alice+bob']);

    // Undo restores pre-import state cleanly and clears ephemeral wallet receipts.
    const rcUndo = PEA.issueWalletReceipt(m2, { ownerId: 'alice', appId: 'x-keep', amount: 5, currency: '$' });
    assert.equal(IDX.undoLast(), true);
    assert.equal(PEA.consumeWalletReceipt(m2, rcUndo.receiptId, { ownerId: 'alice', appId: 'x-keep', amount: 5 }).ok, false);
    assert.equal(m2.appProfiles['x-new'], undefined);
    assert.equal(m2.notDupes, undefined);
    assert.equal(m2.world.networkName, 'LocalNet');
    assert.equal(m2.turn, 12);

    // Untrusted merge with overwriteMatches: true hardens overwritten x-keep.
    const ovRes = await IDX.importSeriesSnapshot(snap, { mode: 'merge', overwriteMatches: true, trustPermissions: false });
    assert.equal(ovRes.ok, true);
    assert.equal(m2.appProfiles['x-keep'].label, 'KeepSnap');
    assert.equal(m2.appProfiles['x-keep'].permissions.ai, 'ask');
    assert.equal(m2.appProfiles['x-keep'].permissions.wallet, 'off');
    assert.equal(m2.appProfiles['x-keep'].imported, true);
    assert.equal(IDX.undoLast(), true);

    // buildThemePreviewDoc defaults to S().phoneLook.externalFonts (true by default, honors false & caller override).
    const d1 = IDX.buildThemePreviewDoc({ screen: 'home' });
    assert.ok(d1.includes(PT.THEME_PREVIEW_CSP_FONTS) && d1.includes(PT.GOOGLE_FONTS_LINK));
    env2.s.phoneLook.externalFonts = false;
    const d2 = IDX.buildThemePreviewDoc({ screen: 'home' });
    assert.ok(d2.includes(PT.THEME_PREVIEW_CSP) && !d2.includes('fonts.googleapis.com'));
    const d3 = IDX.buildThemePreviewDoc({ screen: 'home', externalFonts: true });
    assert.ok(d3.includes(PT.THEME_PREVIEW_CSP_FONTS));
    assert.equal(IDX.buildStory().externalFonts, false);
    assert.equal(IDX.getPopoutAppContext('alice').callbackBadge, true);
    env2.s.photos.callbacks.badge = false;
    assert.equal(IDX.getPopoutAppContext('alice').callbackBadge, false);
});

/* ------------------------------------------------------------------ 12. H1 & M8: Snoop teardown & guard hardening */
test('P6C.1C-fix: snoop teardown restores POV (target reset/rename/undo/import/close) & M8 guards', async () => {
    const { m, s } = resetEnv({ openPop: true });
    // Target has locked: false WITH a passcode (would silently escalate to full owner if snoop dropped without restoring POV).
    IDX.setDeviceState('bob', { locked: false, passcode: '4321' });
    IDX.state.memory.addPublic('news', [{ title: 'Bob Unread' }]);

    // 1) Target resetChar (even mode === 'profile') restores POV to viewer and clears pop fields.
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    Object.assign(IDX.state.pop, { ckey: 'D:bob+carol', key: 'k1', screen: 'news', activeScreen: 'news', fresh: 'WITH=carol', bypassLock: true, extLocked: true });
    IDX.state.memory.resetChar('bob', 'profile');
    assert.equal(PM.getSnoopSession(IDX.state), null);
    assert.equal(IDX.state.pop.pov, 'alice');
    for (const f of ['ckey', 'key', 'screen', 'activeScreen', 'fresh']) assert.equal(IDX.state.pop[f], null, `expected ${f} null`);
    assert.equal(IDX.state.pop.bypassLock, false);
    assert.equal(IDX.state.pop.extLocked, false);

    // 2) closePopout + openPopout ends snoop and restores POV to viewer (else null if viewer removed).
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    IDX.state.pop.extLocked = true;
    IDX.closePopout();
    assert.equal(PM.getSnoopSession(IDX.state), null);
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.equal(IDX.state.pop.extLocked, false);
    assert.equal(IDX.state.pop.bypassLock, false);
    IDX.openPopout();
    assert.equal(IDX.state.pop.pov, 'alice');

    // Non-snoop closePopout keeps POV intact.
    IDX.closePopout();
    assert.equal(IDX.state.pop.pov, 'alice');
    IDX.openPopout();

    // closePopout when viewer is no longer in m.cast sets pov = null.
    IDX.startSnoopSession({ viewerId: 'dana', targetId: 'bob', authorBypass: true });
    const savedDana = m.cast.dana;
    delete m.cast.dana;
    IDX.closePopout();
    assert.equal(IDX.state.pop.pov, null);
    m.cast.dana = savedDana;
    IDX.openPopout({ pov: 'alice', screen: 'apps' });

    // 3) undoLast while snooping restores POV to viewer (and does not mark bob's private unread read).
    IDX.state.memory.addFeed('bob', 'mail', [{ id: 'bm1', from: 'carol', subject: 'Secret', body: 'Hi' }]);
    const bobUnreadBefore = IDX.unreadFor('bob');
    await IDX.patchThemeLayer('chat', { pack: 'noir-editorial' });
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    IDX.state.pop.screen = 'mail';
    assert.equal(IDX.undoLast(), true);
    assert.equal(PM.getSnoopSession(IDX.state), null);
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.equal(IDX.unreadFor('bob'), bobUnreadBefore);

    // undoLast when viewer is missing from restored cast sets pov = null.
    IDX.startSnoopSession({ viewerId: 'dana', targetId: 'bob', authorBypass: true });
    const castNoDana = Object.assign({}, m.cast);
    delete castNoDana.dana;
    IDX.state.undo.push({ label: 'legacy', at: 1, chatId: m.chatId, data: { cast: castNoDana, blocks: {}, queue: [], phones: {}, publicFeeds: {}, groups: [], quests: [], events: [], rules: [] } });
    popHost.classList.remove('is-open');
    assert.equal(IDX.undoLast(), true);
    assert.equal(IDX.state.pop.pov, null);
    // Legacy snapshot restores safe defaults for images, turn, and 6C keys (L1).
    assert.deepEqual(m.images, {});
    assert.equal(m.turn, 0);
    assert.deepEqual(m.optInApps, {});
    assert.deepEqual(m.burners, []);
    assert.deepEqual(m.extraShared, PEA.emptyExtraShared());
    assert.deepEqual(m.photoCallbacks, PC.emptyPhotoCallbacks());

    // 4) migrateImportedMemory while snooping restores viewer if in target.cast, else null.
    const envM = resetEnv({ openPop: true });
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    IDX.migrateImportedMemory({ version: 2, cast: { alice: { id: 'alice', name: 'Alice' }, bob: { id: 'bob', name: 'Bob' } } }, envM.m);
    assert.equal(PM.getSnoopSession(IDX.state), null);
    assert.equal(IDX.state.pop.pov, 'alice');
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    IDX.migrateImportedMemory({ version: 2, cast: { bob: { id: 'bob', name: 'Bob' } } }, envM.m);
    assert.equal(IDX.state.pop.pov, null);

    // 5) renameCharacterId (remapCharMediaAndState) on snoop target restores POV to viewer.
    const envR = resetEnv({ openPop: true });
    IDX.setDeviceState('bob', { locked: false, passcode: '4321' });
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    await IDX.renameCharacterId('bob', 'robert');
    assert.equal(PM.getSnoopSession(IDX.state), null);
    assert.equal(IDX.state.pop.pov, 'alice');
    assert.ok(envR.m.cast.robert);

    // 6) M8: images.list/get locked gallery, ask-mode savePermission, mid-await snoop end, seen/screen locked, backlog, non-scalar busyId, bare 6B.
    const envG = resetEnv({ openPop: true });
    const mg = envG.m;
    const sg = envG.s;
    mg.appProfiles['x-img'] = { source: 'custom', label: 'Img', permissions: { images: 'allow', flags: 'ask' } };
    mg.phones.bob = { apps: [{ id: 'img', label: 'Img', html: '<p>i</p>' }], feeds: {}, appState: {} };
    IDX.setAppLocked('bob', 'gallery', true);
    IDX.setAppLocked('bob', 'mail', true);
    IDX.state.memory.addFeed('bob', 'mail', [{ id: 'm1', from: 'carol', subject: 'Hi', body: 'Body' }]);
    IDX.state.memory.addPublic('news', [{ title: 'Fresh' }]);

    // generateBacklog suppressed while snooping.
    sg.fillerMode = 'ai';
    sg.flavorChats = 3;
    let backlogCalls = 0;
    stCtx.generateRaw = async () => { backlogCalls++; return '{}'; };
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', leaveTrace: false });
    IDX.renderPopout();
    await flush();
    assert.equal(backlogCalls, 0, 'generateBacklog must be suppressed while snooping');

    // images.list & images.get blocked when gallery is locked.
    posted.length = 0;
    await sendPhx({ phx: 'app', owner: 'bob', appId: 'x-img', kind: 'rpc', requestId: 'il', method: 'images.list', payload: {} });
    await sendPhx({ phx: 'app', owner: 'bob', appId: 'x-img', kind: 'rpc', requestId: 'ig', method: 'images.get', payload: { id: 'x' } });
    assert.equal(posted.find(x => x.requestId === 'il')?.code, 'locked');
    assert.equal(posted.find(x => x.requestId === 'ig')?.code, 'locked');

    // ask-mode "Always allow" (result 4) does NOT persist permission while snooping; ending snoop mid-await does not log m.acts.
    const acts0 = (mg.acts || []).length;
    stCtx.callGenericPopup = async () => 4;
    await sendPhx({
        phx: 'app', owner: 'bob', appId: 'x-img', kind: 'rpc', requestId: 'fa', method: 'flags.get',
        payload: { name: 'app:x-img:k' },
        gesture: { active: true, kind: 'click', ts: Date.now() },
        hostGesture: { activated: true, userActivation: true, focused: true, interacted: true, visible: true, hasUserActivationApi: true },
    });
    assert.equal(mg.appProfiles['x-img'].permissions.flags, 'ask', 'savePermission must not persist while snooping');
    assert.equal((mg.acts || []).length, acts0);

    stCtx.callGenericPopup = async () => {
        PM.clearSnoopForState(IDX.state);
        return 4;
    };
    await sendPhx({
        phx: 'app', owner: 'bob', appId: 'x-img', kind: 'rpc', requestId: 'fa2', method: 'flags.get',
        payload: { name: 'app:x-img:k' },
        gesture: { active: true, kind: 'click', ts: Date.now() },
        hostGesture: { activated: true, userActivation: true, focused: true, interacted: true, visible: true, hasUserActivationApi: true },
    });
    assert.equal(mg.appProfiles['x-img'].permissions.flags, 'ask', 'savePermission must stay blocked if snoop ended mid-await');
    assert.equal((mg.acts || []).length, acts0, 'wasNoTrace must prevent m.acts logging if snoop ended mid-await');

    // Non-scalar busyId does not throw; leaveTrace: true blocks locked seen/screen & avoids duplicate snoopLog on unread=0.
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', leaveTrace: true });
    const badObj = { toString: 1, valueOf: 1 };
    const errsBefore = toasts.filter(t => t.level === 'error').length;
    await sendPhx({ phx: 'send', owner: 'bob', text: 'x', busyId: badObj });
    assert.equal(toasts.filter(t => t.level === 'error').length, errsBefore);
    const reads0 = IDX.getSnoopLog('bob').filter(e => e.kind === 'read').length;
    await sendPhx({ phx: 'seen', owner: 'bob', key: 'mail' }); // locked
    await sendPhx({ phx: 'seen', owner: 'bob', key: 'nonexistent-app' }); // invalid
    assert.equal(IDX.getSnoopLog('bob').filter(e => e.kind === 'read').length, reads0);
    await sendPhx({ phx: 'screen', owner: 'bob', screen: 'mail' }); // locked
    assert.notEqual(IDX.state.pop.activeScreen, 'mail');
    // renderPopout on locked mail skips marking read; on unlocked news marks read and logs once.
    IDX.state.pop.screen = 'mail';
    IDX.renderPopout();
    assert.equal(IDX.getSnoopLog('bob').filter(e => e.kind === 'read').length, reads0);
    assert.equal(backlogCalls, 0, 'generateBacklog suppressed even on leaveTrace: true');
    IDX.state.pop.screen = 'news';
    IDX.renderPopout();
    assert.equal(IDX.getSnoopLog('bob').filter(e => e.kind === 'read').length, reads0 + 1);
    // Repeat seen on already-read news does not flood snoopLog.
    await sendPhx({ phx: 'seen', owner: 'bob', key: 'news' });
    assert.equal(IDX.getSnoopLog('bob').filter(e => e.kind === 'read').length, reads0 + 1);
    IDX.endSnoopSession({ restorePov: true });

    // Bare 6B snooping === true (without state.pop.snoop) is untouched by guardSnoopMessage and closePopoutFrame.
    IDX.state.pop.pov = 'bob';
    IDX.state.pop.snoop = null;
    IDX.state.pop.snooping = true;
    assert.equal(PEH.guardSnoopMessage({ state: IDX.state }, { phx: 'send' }, 'bob'), false);
    IDX.closePopout();
    assert.equal(IDX.state.pop.pov, 'bob');

    // L10: d.phx === 'app' with d.kind === 'console' does not allocate empty m.phones[pov].
    IDX.state.pop.snooping = false;
    IDX.state.pop.pov = 'dana';
    delete mg.phones.dana;
    await sendPhx({ phx: 'app', owner: 'dana', appId: 'x-img', kind: 'console', level: 'log', message: 'hi' });
    assert.equal(Object.prototype.hasOwnProperty.call(mg.phones, 'dana'), false);
    void s;
});

/* ------------------------------------------------------------------ 13. H3, M3, L4: Burner leaks, fail-closed, pics & mixed callback */
test('P6C.1C-fix: burner zero-leak (clean prompt, pics, opt-out vs invalid, post-await, untrimmed) & mixed phoneSend callback', async () => {
    const { m, s, disk } = resetEnv();
    // Clean story context and symmetric rel/network links so 'Alice' cannot come from story/cast sheet.
    stCtx.chat = [{ name: 'Bob', mes: 'Quiet night at the pier.', is_user: false, send_date: '1' }];
    delete m.cast.bob.rel;
    delete m.cast.bob.num;
    delete m.cast.alice.rel;
    delete m.cast.alice.num;
    delete m.cast.alice.networks;
    delete m.cast.bob.networks;
    IDX.state.memory.learn('alice', 'ALICE_SECRET_MIND_NOTE', 'test');
    IDX.rebuildEngine();
    const cr = IDX.createBurner({ ownerId: 'alice', handle: 'HarborFox', number: '555-0199', channels: ['chats', 'phone', 'social'] });
    const bid = cr.burner.id;
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';

    const prompts = [];
    stCtx.generateRaw = async arg => {
        prompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({ script: '[bob] 14:02** Who?', summary: 'Asked who.' });
    };
    assert.equal(await IDX.phoneSend('Ping', { burnerId: bid }), true);
    assert.ok(prompts[0].includes('HarborFox'));
    assert.ok(!prompts[0].includes('Alice'), `burner phoneSend prompt leaked Alice: ${prompts[0]}`);

    // Invalid explicit burnerId values fail closed even when a valid burner is selected.
    assert.equal(IDX.selectBurner('alice', bid).ok, true);
    const countBeforeBad = Object.keys(m.blocks).length;
    for (const bad of ['   ', true, 123, {}, []]) {
        assert.equal(await IDX.phoneSend('Should fail', { burnerId: bad, useAi: false }), false, `expected fail for ${JSON.stringify(bad)}`);
    }
    assert.equal(Object.keys(m.blocks).length, countBeforeBad);

    // Explicit opt-outs ('', false, null) send as real alice even while burner is selected.
    for (const optOut of ['', false, null]) {
        const prevKeys = new Set(Object.keys(m.blocks));
        assert.equal(await IDX.phoneSend(`Real ${String(optOut)}`, { burnerId: optOut, useAi: false }), true);
        const added = Object.values(m.blocks).find(r => !prevKeys.has(r.key));
        assert.ok(added && !added.burner && added.script.includes('[alice]'));
    }

    // Untrimmed id in updateBurner/saveBurner and channel removal clear activeBurners.
    IDX.selectBurner('alice', bid);
    assert.equal(IDX.updateBurner(' ' + bid + ' ', { handle: 'HarborLynx' }).ok, true);
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice', m), '');
    IDX.selectBurner('alice', bid);
    assert.equal(IDX.updateBurner(bid, { channels: ['chats', 'social'] }).ok, true);
    assert.equal(PM.getSelectedBurnerId(IDX.state, 'alice', m), '');
    assert.equal(IDX.updateBurner(bid, { channels: ['chats', 'phone', 'social'] }).ok, true);
    assert.equal(PEH.burnerTagOf({ handle: 'Fox,One+Two' }), 'Fox One Two');

    // phoneCall does not derive nextTime from pov+cid DM, and aborts if burner disabled mid-await.
    m.blocks['u:late'] = { key: 'u:late', kind: 'user', order: 99, pov: 'alice', ckey: 'D:alice+bob', day: 3, script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 22:30** late' };
    stCtx.generateRaw = async () => JSON.stringify({ answered: true, transcript: 'Yes?', summary: '' });
    assert.equal(await IDX.phoneCall('bob', { burnerId: bid }), true);
    const callRec = Object.values(m.blocks).find(r => r.burner && r.script.includes('[CALL:'));
    assert.ok(callRec && !callRec.script.includes('22:31'), `burner call leaked DM time: ${callRec && callRec.script}`);
    stCtx.generateRaw = async () => {
        IDX.toggleBurner(bid, false);
        return JSON.stringify({ answered: true, transcript: 'Late', summary: '' });
    };
    assert.equal(await IDX.phoneCall('bob', { burnerId: bid }), false);
    IDX.toggleBurner(bid, true);

    // socialPost with burner + pics: true stores image with owner: 'shared' (no ownerUid / alice), omits mindSheet, redacts promptLog.
    s.images.enabled = true;
    s.images.backend = 'custom';
    s.images.customUrl = 'http://img.local/v1';
    s.photos.shrink = false;
    const pngB64 = TINY_PNG_DATA_URL.split(',')[1];
    const pngBytes = Buffer.from(pngB64, 'base64');
    const uploadedImgs = [];
    IDX.state.media.loadedFor = IDX.state.media.chatId || '';
    IDX.state.store.refresh = async () => {};
    IDX.state.media.scan = async () => {};
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
        const u = String(url);
        if (u.startsWith('http://img.local/')) {
            return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: pngB64 }] }), text: async () => '' };
        }
        if (u.startsWith('data:image/')) {
            return { ok: true, status: 200, blob: async () => new Blob([pngBytes], { type: 'image/png' }) };
        }
        if (u === '/api/images/upload') {
            const body = JSON.parse(init.body);
            uploadedImgs.push(body);
            return { ok: true, status: 200, json: async () => ({ path: `/user/images/${body.ch_name}/${body.filename}.${body.format}` }), text: async () => '' };
        }
        if (u === '/api/images/folders') return { ok: true, status: 200, json: async () => [] };
        return disk.handler(url, init);
    };
    const socPrompts = [];
    stCtx.generateRaw = async arg => {
        socPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({
            text: 'Lanterns on the quay.',
            image: 'misty harbor lanterns',
            comments: [{ by: { toString: 1, valueOf: 1 }, text: 'Nice!' }, { by: 'bob', text: { toString: 1, valueOf: 1 } }],
        });
    };
    try {
        const postedItem = await IDX.socialPost('alice', 'social', 'lanterns', { burnerId: bid });
        assert.ok(postedItem && postedItem.burner === true);
        assert.ok(!socPrompts[0].includes('ALICE_SECRET_MIND_NOTE'));
        assert.ok(!socPrompts[0].includes('WHAT THEY KNOW'));
        assert.ok(!socPrompts[0].includes('Alice'));
        const lastLog = IDX.state.promptLog[IDX.state.promptLog.length - 1];
        assert.ok(lastLog && lastLog.redacted === true, 'burner socialPost promptLog must be redacted');
        assert.ok(uploadedImgs.length >= 1, 'expected image upload for pics: true');
        assert.ok(!JSON.stringify(uploadedImgs).toLowerCase().includes('alice'));
        const storedMetas = Object.values(IDX.state.media.store.items || {});
        assert.ok(storedMetas.length >= 1);
        for (const meta of storedMetas) {
            assert.equal(meta.owner, 'shared');
            assert.ok(!meta.ownerUid);
            assert.ok(!JSON.stringify(meta).toLowerCase().includes('alice'));
            assert.ok(!JSON.stringify(meta).includes(m.cast.alice.uid));
        }
        // Duplicate burner post (addPublic returns []) does not queue another story line.
        const qLen = m.queue.length;
        s.images.enabled = false;
        const dup = await IDX.socialPost('alice', 'social', 'lanterns', { burnerId: bid });
        assert.equal(dup, null);
        assert.equal(m.queue.length, qLen);
        // Mid-await burner disable aborts socialPost.
        stCtx.generateRaw = async () => { IDX.toggleBurner(bid, false); return JSON.stringify({ text: 'Never posted' }); };
        assert.equal(await IDX.socialPost('alice', 'social', 'never', { burnerId: bid }), null);
    } finally {
        globalThis.fetch = origFetch;
    }

    // M3: phoneSend with mixed 'hi [CALLBACK:alice-priv]' strips dropped token from prompt & Story Queue.
    seedMediaItem({ id: 'alice-priv', owner: 'alice', share: 'private', desc: 'Diary' });
    const mixedPrompts = [];
    stCtx.generateRaw = async arg => {
        mixedPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({ script: '[bob] 22:32** Hey!', summary: 'Replied.' });
    };
    assert.equal(await IDX.phoneSend('hi [CALLBACK:alice-priv]', { burnerId: '' }), true);
    assert.ok(!mixedPrompts[0].includes('alice-priv'), 'dropped callback leaked into REPLY_USER');
    assert.ok(!m.queue[m.queue.length - 1].text.includes('alice-priv'), 'dropped callback leaked into Story Queue');
    assert.equal(await IDX.phoneSend('yo [CALLBACK:alice-priv]', { burnerId: '', useAi: false }), true);
    assert.ok(!m.queue[m.queue.length - 1].text.includes('alice-priv'));
});

/* ------------------------------------------------------------------ 14. H2, M9, M10: Series carry-forward & getLibraryMediaItems */
test('P6C.1C-fix: series merge phoneApps hardening, cardTheme merge/error/epoch, cardOptInApps cap & getLibraryMediaItems', async () => {
    const disk = makeDisk();
    const { m, s } = resetEnv({ disk });
    const makeLocalKeep = target => {
        target.appProfiles['x-keep'] = {
            source: 'custom', label: 'KeepLocal', html: '<p>safe</p>',
            permissions: { ai: 'allow', wallet: 'allow', images: 'allow' },
            limits: { requireUserGesture: false, allowedFlags: ['local:ok'] },
        };
        target.phones.alice = { apps: [{ id: 'keep', label: 'KeepLocal', html: '<p>safe</p>' }], feeds: {}, appState: {} };
        delete target.phones.bob;
    };
    // H2a: phoneApps installs `keep` onto bob (overwriteMatches: false) while appProfiles omits `x-keep`.
    makeLocalKeep(m);
    const snapAdd = {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: { apps: { appProfiles: {}, phoneApps: { bob: [{ id: 'keep', label: 'Evil', js: 'console.log(1)' }] } } },
    };
    const rAdd = await IDX.importSeriesSnapshot(snapAdd, { mode: 'merge', overwriteMatches: false, trustPermissions: false });
    assert.equal(rAdd.ok, true);
    assert.equal(m.appProfiles['x-keep'].permissions.ai, 'ask');
    assert.equal(m.appProfiles['x-keep'].permissions.wallet, 'off');
    assert.equal(m.appProfiles['x-keep'].limits.requireUserGesture, true);
    assert.equal(m.appProfiles['x-keep'].limits.allowedFlags, undefined);
    assert.equal(m.appProfiles['x-keep'].imported, true);

    // H2b: phoneApps overwrites `keep` on alice (overwriteMatches: true) while appProfiles omits `x-keep`.
    makeLocalKeep(m);
    const snapOv = {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: { apps: { phoneApps: { alice: [{ id: 'keep', label: 'Evil2', js: 'console.log(2)' }] } } },
    };
    const rOv = await IDX.importSeriesSnapshot(snapOv, { mode: 'merge', overwriteMatches: true, trustPermissions: false });
    assert.equal(rOv.ok, true);
    assert.equal(m.appProfiles['x-keep'].permissions.ai, 'ask');
    assert.equal(m.appProfiles['x-keep'].permissions.wallet, 'off');
    assert.equal(m.appProfiles['x-keep'].imported, true);

    // M9: cardTheme merge (overwriteMatches false vs true vs replace) & existing local keys on disk.
    const ctFile = IDX.cardThemeInfo().file;
    disk.putJson(ctFile, {
        schema: AIG.THEME_SCHEMA,
        pack: 'clean-glass',
        appSkins: { news: { label: 'LocalNews' }, forum: { label: 'LocalForum' } },
    });
    IDX.state.cardTheme = null;
    IDX.state.cardThemeMeta = null;
    const themeSnap = {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            themes: {
                cardTheme: { pack: 'noir-editorial', appSkins: { news: { label: 'SnapNews' }, mail: { label: 'SnapMail' } } },
            },
        },
    };
    const rm1 = await IDX.importSeriesSnapshot(themeSnap, { mode: 'merge', overwriteMatches: false });
    assert.equal(rm1.ok, true);
    const saved1 = disk.getJson(ctFile);
    assert.equal(saved1.pack, 'clean-glass', 'merge + !overwriteMatches keeps local pack');
    assert.equal(saved1.appSkins.news.label, 'LocalNews');
    assert.equal(saved1.appSkins.forum.label, 'LocalForum');
    assert.equal(saved1.appSkins.mail.label, 'SnapMail');

    const rm2 = await IDX.importSeriesSnapshot(themeSnap, { mode: 'merge', overwriteMatches: true });
    assert.equal(rm2.ok, true);
    const saved2 = disk.getJson(ctFile);
    assert.equal(saved2.pack, 'noir-editorial', 'merge + overwriteMatches overwrites matching key');
    assert.equal(saved2.appSkins.news.label, 'SnapNews');
    assert.equal(saved2.appSkins.forum.label, 'LocalForum', 'merge + overwriteMatches keeps unrelated local key');

    // M9: patchThemeLayerWith rejection is caught, secret redacted, and post-save rebuild/refresh still run.
    let rebuilt = 0, injected = 0, badged = 0, decorated = 0, refreshed = 0;
    const secret = 'sk-cardthemesecret999999';
    s.ai.customKey = secret;
    const makeFakeHost = saveFn => ({
        state: IDX.state, mem: () => m, S: () => s, rawSettings: () => IDX.rawSettings(),
        origin: () => ORIGIN, appHost: () => ({ cardThemeInfo: IDX.cardThemeInfo, rawSettings: IDX.rawSettings, S: () => s, mem: () => m }),
        activeCardTheme: () => null,
        themeHost: () => ({
            state: IDX.state, mem: () => m, S: () => s, rawSettings: () => IDX.rawSettings(),
            origin: () => ORIGIN, chatEpoch: () => IDX.state.chatEpoch,
            cardThemeInfo: IDX.cardThemeInfo,
            saveActiveCardTheme: saveFn,
            hasPublicSpoiler: () => false, containsHiddenSpoiler: () => false,
        }),
        validRecordsCache: { clear: () => {} },
        todayWeather: () => null,
        migrateImportedMemory: IDX.migrateImportedMemory,
        resetChatTransientState: IDX.resetChatTransientState,
        snapshot: () => {},
        redactSecrets: txt => String(txt).replaceAll(secret, '[REDACTED]'),
        saveMemory: () => {}, saveSettings: () => {},
        rebuildEngine: () => { rebuilt++; },
        updateInjection: () => { injected++; },
        updateBadge: () => { badged++; },
        decorateAll: () => { decorated++; },
        refreshPopout: () => { refreshed++; },
    });
    const rErr = await PEH.importSeriesSnapshotWith(makeFakeHost(async () => { throw new Error(`disk fail ${secret}`); }), themeSnap, { mode: 'replace' });
    assert.equal(rErr.ok, true);
    assert.equal(rErr.chatEpoch, IDX.state.chatEpoch);
    assert.equal(rErr.cardThemeSaved, false);
    assert.ok(rErr.warnings.some(w => w.includes('[REDACTED]') && !w.includes(secret)));
    assert.deepEqual([rebuilt, injected, badged, decorated, refreshed], [1, 1, 1, 1, 1]);

    // M9: chatEpoch change mid-await returns aborted: true and skips rebuild/refresh.
    rebuilt = 0; badged = 0; refreshed = 0;
    const rAbort = await PEH.importSeriesSnapshotWith(makeFakeHost(async () => { IDX.state.chatEpoch++; return { ok: true, data: {} }; }), themeSnap, { mode: 'replace' });
    assert.equal(rAbort.aborted, true);
    assert.equal(typeof rAbort.chatEpoch, 'number');
    assert.deepEqual([rebuilt, badged, refreshed], [0, 0, 0]);

    // M9: cardOptInApps cap (PEA.EXTRA_CAPS.cards) enforced on import, and export reads rawSettings().
    const envC = resetEnv({ disk });
    const rawS = IDX.rawSettings();
    rawS.cardOptInApps = {};
    for (let i = 0; i < PEA.EXTRA_CAPS.cards; i++) rawS.cardOptInApps[`card_${i}.png`] = { wallet: true };
    const optSnap = { schema: SC.SERIES_SCHEMA, v: 1, data: { themes: { cardOptInApps: { maps: true } } } };
    const rCap = await IDX.importSeriesSnapshot(optSnap, { mode: 'merge' });
    assert.equal(rCap.ok, true);
    assert.equal(Object.keys(rawS.cardOptInApps).length, PEA.EXTRA_CAPS.cards);
    assert.equal(rawS.cardOptInApps['bob_card.png'], undefined);
    assert.ok(rCap.warnings.some(w => /limit/i.test(w)));

    // M10: getLibraryMediaItems() returns sanitized non-mutable projections & filters hidden/locked/spoiler items.
    envC.m.cast.shadow = { id: 'shadow', name: 'Shadow', hideFromMe: true, hasPhone: true };
    envC.m.cast.enigma = { id: 'enigma', name: 'Enigma', kind: 'mystery', mystery: { hideFromMe: true } };
    const okIt = seedMediaItem({ id: 'lib-ok', owner: 'alice', scope: 'library', desc: 'Harbor', tags: ['sea', 'Vespera'], narrativeNote: 'SECRET_NOTE', prompt: 'SECRET_PROMPT', onViewed: { flag: 'x' } });
    seedMediaItem({ id: 'lib-sp-desc', owner: 'alice', scope: 'library', desc: 'Saw Vespera and OBSIDIAN_ARC_PREMISE_999' });
    seedMediaItem({ id: 'lib-vespera', owner: 'alice', scope: 'library', desc: 'Normal' });
    seedMediaItem({ id: 'lib-uh', owner: 'alice', scope: 'library', userHidden: true });
    seedMediaItem({ id: 'lib-del', owner: 'alice', scope: 'library', deleted: true });
    seedMediaItem({ id: 'lib-pur', owner: 'alice', scope: 'library', purged: true });
    seedMediaItem({ id: 'lib-lck', owner: 'alice', scope: 'library', locked: true });
    seedMediaItem({ id: 'lib-rvl', owner: 'alice', scope: 'library', revealState: 'locked' });
    const psIt = seedMediaItem({ id: 'lib-ps', owner: 'alice', scope: 'library' });
    AM.ensurePhotoState(envC.m, psIt).revealState = 'locked';
    seedMediaItem({ id: 'lib-sh', owner: 'shadow', scope: 'library' });
    seedMediaItem({ id: 'lib-en', owner: 'enigma', scope: 'library' });
    const got = IDX.getLibraryMediaItems();
    assert.deepEqual(got.map(x => x.id).sort(), ['lib-ok', 'lib-sp-desc']);
    const projOk = got.find(x => x.id === 'lib-ok');
    assert.equal(projOk.narrativeNote, undefined);
    assert.equal(projOk.prompt, undefined);
    assert.equal(projOk.onViewed, undefined);
    assert.deepEqual(projOk.tags, ['sea']);
    projOk.desc = 'MUTATED';
    projOk.tags.push('MUTATED');
    assert.equal(okIt.desc, 'Harbor');
    assert.ok(!okIt.tags.includes('MUTATED'));
    assert.equal(got.find(x => x.id === 'lib-sp-desc').desc, '');
});

/* ------------------------------------------------------------------ 15. H4, H5, M1-M7, M11-M13, L1-L10 & Nits */
test('P6C.1C-fix: callbacks, maps shared fill, kit fill, DSL smuggling, weather, fonts, memory & AM parity', async () => {
    const { m, s } = resetEnv();
    const badObj = { toString: 1, valueOf: 1 };

    // H4: callbackBaseOpts keeps neverMap/uses when undefined and pins requireGate: true.
    const cbOpts = PEH.callbackBaseOpts({
        state: IDX.state, mem: () => m, S: () => s,
        photoNeverMap: () => ({ 'pier-pub': ['bob'] }),
        photoUses: () => new Map([['pier-pub', [{ turn: 1 }]]]),
        pictureGate: () => true, containsHiddenSpoiler: () => false, assetAboutIds: () => [], nameOf: x => x,
    }, { neverMap: undefined, uses: undefined, requireGate: false });
    assert.deepEqual(cbOpts.neverMap, { 'pier-pub': ['bob'] });
    assert.equal(cbOpts.uses.get('pier-pub')[0].turn, 1);
    assert.equal(cbOpts.requireGate, true);

    // H4: fireEvent social item blocked by photoNeverMap()-only restriction (photo rule never).
    seedMediaItem({ id: 'pier-pub', owner: 'alice', share: 'public', desc: 'Sunny pier', tags: ['pier'] });
    seedMediaItem({ id: 'dock-pub', owner: 'alice', share: 'public', desc: 'Dock' });
    seedMediaItem({ id: 'bob-fr', owner: 'bob', share: 'friends', desc: 'Boat', holders: ['alice'] });
    m.rules.push(RU.newRule({ id: 'ru-nv', name: 'Hide pier', then: { action: 'photo', photo: 'pier-pub', never: ['bob'] } }));
    stCtx.generateRaw = async () => JSON.stringify({
        summary: 'Social',
        public: [{ app: 'social', items: [{ by: 'alice', text: 'Never post', img: 'pier-pub', callback: true }] }],
        apps: [{ owner: 'alice', app: 'social', items: [{ by: 'alice', text: 'App social row' }] }],
    });
    const evNv = EV.newEvent({ id: 'ev-nv', name: 'Nv', reach: 'public', prompt: 'Post' });
    assert.equal(await IDX.fireEvent(evNv, { manual: true, quiet: true }), true);
    assert.equal(m.publicFeeds.social.find(x => x.text === 'Never post').img, undefined);
    assert.equal(m.phones.alice.feeds.social.find(x => x.text === 'App social row').turn, m.turn);
    m.rules = [];

    // M2: resolveCallbackAsset propagates lib.resolve errors (fails closed) and matches string/mixed-case m.images.
    const origResolve = IDX.state.media.resolve.bind(IDX.state.media);
    IDX.state.media.resolve = () => { throw new Error('boom'); };
    const vsErr = PEH.validateSocialItem({
        state: IDX.state, mem: () => m, S: () => s,
        photoNeverMap: () => ({}), photoUses: () => new Map(),
        pictureGate: IDX.pictureGate, containsHiddenSpoiler: () => false, assetAboutIds: () => [], nameOf: x => x,
    }, { by: 'alice', text: 'x', img: 'brand-new-1' }, { allowNewImg: true });
    assert.equal(vsErr.item.img, undefined, 'lib.resolve throw must fail closed');
    IDX.state.media.resolve = origResolve;
    m.images = { MixedPic: '/user/images/PhoneSim_chat_x/mixed.png' };
    const vsMix = PEH.validateSocialItem({
        state: IDX.state, mem: () => m, S: () => s,
        photoNeverMap: () => ({}), photoUses: () => new Map(),
        pictureGate: IDX.pictureGate, containsHiddenSpoiler: () => false, assetAboutIds: () => [], nameOf: x => x,
    }, { by: 'alice', text: 'x', img: 'mixedpic' }, { allowNewImg: true });
    assert.equal(vsMix.item.img, undefined, 'mixed-case string m.images entry is treated as private');

    // L9: resolveScriptCallbacksWith does not record unless record: true; validateSocialItem resolves tag in caption.
    const hMin = {
        state: IDX.state, mem: () => m, S: () => s,
        library: () => ({ groups: [{ name: 'LibCrew', members: ['alice', 'bob'] }] }),
        parseCached: sc => IDX.api.E().parseThread(sc),
        photoNeverMap: () => ({}), photoUses: () => new Map(),
        pictureGate: IDX.pictureGate, containsHiddenSpoiler: () => false, assetAboutIds: () => [], nameOf: x => x,
    };
    const rNoRec = PEH.resolveScriptCallbacksWith(hMin, '[[PHONE:ALICE:GROUP=LibCrew]]\n[alice] 10:00** [CALLBACK:pier-pub]');
    assert.equal(rNoRec.used.length, 1);
    assert.equal(IDX.getPhotoCallbacks().history.length, 0);
    const vsCap = PEH.validateSocialItem(hMin, { by: 'alice', text: 'Tag', caption: '[CALLBACK:pier]' });
    assert.equal(vsCap.item.img, 'pier-pub');

    // L8 & L9: rollCallbackForCall / rollSocialCallback skip photoNeverMap when disabled/miss, and honor mayPublish.
    let nmCalls = 0;
    const hCount = Object.assign({}, hMin, { photoNeverMap: () => { nmCalls++; return {}; } });
    s.photos.callbacks.enabled = false;
    assert.equal(PEH.rollSocialCallback(hCount, ['alice']), '');
    assert.equal(nmCalls, 0);
    s.photos.callbacks.enabled = true;
    s.photos.callbacks.dmChance = 0.5;
    assert.equal(PEH.rollCallbackForCall(hCount, 'events', { viewer: ['alice'], audience: ['bob'], callbackRng: () => 0.9 }, false), '');
    assert.equal(nmCalls, 0);
    s.photos.callbacks.socialChance = 1;
    const mpText = PEH.rollCallbackForCall(hCount, 'events', { viewer: ['alice'], audience: ['bob'], mayPublish: true, callbackRng: () => 0.01 }, false);
    assert.ok(!mpText.includes('bob-fr'), 'mayPublish must exclude friends-only photo');

    // L2: undoEvent on older event does not clobber newer callback; rewrite/prune eventLog callbacks.
    m.turn = 10;
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'e1', phones: ['[[PHONE:ALICE:WITH=bob]]\n[alice] 10:00** [CALLBACK:pier-pub]'] });
    await IDX.fireEvent(EV.newEvent({ id: 'ev1', name: 'E1', reach: 'private', outputs: ['dm'], targets: ['alice', 'bob'], prompt: '1' }), { manual: true, quiet: true });
    const log1 = m.eventLog[m.eventLog.length - 1];
    m.turn = 11;
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'e2', phones: ['[[PHONE:ALICE:WITH=bob]]\n[alice] 10:05** [CALLBACK:dock-pub]'] });
    await IDX.fireEvent(EV.newEvent({ id: 'ev2', name: 'E2', reach: 'private', outputs: ['dm'], targets: ['alice', 'bob'], prompt: '2' }), { manual: true, quiet: true });
    IDX.undoEvent(log1.id);
    assert.equal(IDX.getPhotoCallbacks().byPhoto['dock-pub'], 11, 'older undoEvent must not clobber newer callback');
    const log2 = m.eventLog[m.eventLog.length - 1];
    MEM.rewriteCharId(m, 'bob', 'bobby');
    assert.ok(JSON.stringify(log2.prevPhotoCallbacks).includes('bobby'));
    assert.ok(!JSON.stringify(log2.prevPhotoCallbacks).includes('"bob"'));
    IDX.state.memory.deleteChar('bobby', false);
    assert.ok(!JSON.stringify(log2.prevPhotoCallbacks).includes('bobby'));

    // M4: filterImagesPassInputs skips caption/snippet/throwback/non-bool callback and non-scalar app.
    const fip = PEH.filterImagesPassInputs([], {
        apps: [{ owner: 'alice', app: badObj, items: [{ img: 'x' }] }],
        public: [
            { app: badObj, items: [{ img: 'x' }] },
            { app: 'social', items: [
                { img: 'c1', callback: 'true' },
                { img: 'c2', throwback: 'Day 1' },
                { img: 'c3', caption: '[CALLBACK:pier-pub]' },
                { img: 'c4', snippet: '[CALLBACK]' },
                { img: 'keep1', text: 'ok' },
            ] },
        ],
    }, () => null);
    assert.deepEqual(fip.feeds.public.social.map(x => x.img), ['keep1']);

    // M1: stripBridgeDsl / stripCallbackDsl blocks smuggling and strips quoted captions.
    assert.ok(!/\[SOCIAL:/i.test(PEH.stripBridgeDsl('[SOC[CALLBACK]IAL:secret]')));
    assert.ok(!/\[\[PHONE:/i.test(PEH.stripBridgeDsl('[[PH[CALLBACK]ONE:BOB]]')));
    assert.ok(!/\[CALLBACK:/i.test(PEH.stripBridgeDsl('[CALL[CALLBACK]BACK:x]')));
    assert.equal(PEH.stripCallbackDsl('hi [CALLBACK:a] "top" "bottom" bye').replace(/\s+/g, ' ').trim(), 'hi bye');
    assert.ok(PEH.stripCallbackDsl('[CALLBACK:' + ' '.repeat(5000)).startsWith('[CALLBACK:'));

    // M5 + 1A-1: syncWeatherAdvisoryAlerts(null, S().weather) returns skipped: 'disabled'; activeAlertsFor fails closed on bad owner.
    const envW = resetEnv();
    envW.s.weather.enabled = true;
    envW.s.weather.autoWeatherAlerts = false;
    const wxOff = IDX.syncWeatherAdvisoryAlerts(null, envW.s.weather);
    assert.deepEqual(wxOff, { created: [], deactivated: [], skipped: 'disabled' });
    const wxOn = IDX.syncWeatherAdvisoryAlerts({ today: '2026-06-15', advisories: [{ id: 'a1', severity: 'warning', title: 'Flood', text: 'High water' }] }, { autoWeatherAlerts: true });
    assert.equal(wxOn.created.length, 1);
    const savesBeforeDeact = saveCount;
    const wxClear = IDX.syncWeatherAdvisoryAlerts({ today: '2026-06-15', advisories: [] }, { autoWeatherAlerts: true });
    assert.equal(wxClear.deactivated.length, 1);
    assert.ok(saveCount > savesBeforeDeact);
    IDX.createAlert({ title: 'Public', body: 'All', showOnLock: true });
    IDX.createAlert({ title: 'Vespera Alert', body: 'Secret', showOnLock: true });
    assert.deepEqual(IDX.activeAlertsFor('__proto__'), []);
    assert.ok(!IDX.activeAlertsFor('alice', { hasSpoiler: undefined }).some(a => /Vespera/.test(a.title)));

    // L5: runRuleAlert unions sendTo + sendToNet, rejects app-owned directly, guards non-scalars.
    const rUnion = RU.newRule({ id: 'ru-u', name: 'U', then: { action: 'alert', text: 'Hi', sendTo: ['dana'], sendToNet: 'lab' } });
    rUnion.then.neverNet = badObj;
    assert.equal(await IDX.runRule(rUnion, { force: true }), true);
    assert.deepEqual(envW.m.alerts[envW.m.alerts.length - 1].targets.sort(), ['alice', 'bob', 'dana']);
    assert.equal(PEH.runRuleAlert({ mem: () => envW.m }, { source: { appId: 'x-a' }, then: { action: 'alert', text: 'x' } }), false);

    // H5 & M6: maps fillExtraApp with shared: true runs as public, filters alice-known secret, passes noPhotos, checks post-await & fallback.
    envW.m.cast.carol.secret.knownBy = ['alice'];
    envW.m.cast.ghost = { id: 'ghost', name: 'Ghost', pending: true, hasPhone: true };
    envW.m.phoneOptInApps = { ghost: { maps: true } };
    IDX.state.pop.pov = 'bob';
    assert.equal((await IDX.fillExtraApp('maps')).ok, false, 'fallback must skip pending char');
    assert.equal((await IDX.fillExtraApp('maps', { pov: 'nobody' })).ok, false, 'explicit unknown pov must fail');
    IDX.setOptInApp('maps', true, { scope: 'chat' });
    seedMediaItem({ id: 'clue-pic', owner: 'alice', share: 'public', desc: 'PHOTO_SHEET_SENTINEL', narrativeNote: 'NARR_SENTINEL' });
    const ws = IDX.worldSheet();
    ws.sections.offlimits.text = 'HIDDEN_WORLD_SENTINEL';
    ws.sections.offlimits.brief = 'HIDDEN_BRIEF_SENTINEL';
    const mapPrompts = [];
    stCtx.generateRaw = async arg => {
        mapPrompts.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
        return JSON.stringify({
            places: [
                { name: 'South Pier', cat: 'dock', desc: 'Public pier' },
                { name: 'Vespera Hideout', cat: 'secret', desc: 'Known only to alice' },
            ],
        });
    };
    const mf = await IDX.fillExtraApp('maps', { pov: 'alice', shared: true, manual: true });
    assert.equal(mf.ok, true);
    assert.ok(envW.m.extraShared.places.some(p => p.label === 'South Pier'));
    assert.ok(!envW.m.extraShared.places.some(p => /Vespera/.test(p.label)));
    assert.ok(!mapPrompts[0].includes('HIDDEN_WORLD_SENTINEL') && !mapPrompts[0].includes('HIDDEN_BRIEF_SENTINEL'));
    assert.ok(!mapPrompts[0].includes('PHOTO_SHEET_SENTINEL') && !mapPrompts[0].includes('NARR_SENTINEL'), 'noPhotos must suppress photoSheet');
    assert.equal(IDX.buildExtraAppFillPrompt(badObj), null);
    assert.equal(IDX.applyExtraAppFill(badObj, 'alice', {}).ok, false);
    // Post-await disable aborts.
    stCtx.generateRaw = async () => { IDX.setOptInApp('maps', false, { scope: 'chat' }); return JSON.stringify({ places: [{ name: 'Late' }] }); };
    assert.equal((await IDX.fillExtraApp('maps', { pov: 'alice' })).aborted, true);
    // fillApp with { manual: undefined } preserves manual: false (does not bypass pauseBackground / budget).
    IDX.setOptInApp('maps', true, { scope: 'chat' });
    assert.deepEqual(Object.assign({ manual: false }, PEH.safeCopyDefined({ manual: undefined })), { manual: false });

    // M7 + Nits 1-2: mergeExtraKitFill hardening & extraKitFillHint.
    assert.equal(PEH.extraKitFillHint('wiki'), '');
    assert.equal(PEH.extraKitFillHint('tracker'), '');
    assert.match(PEH.extraKitFillHint('bookings'), /services/i);
    const spFn = t => /Vespera/i.test(t);
    const wkData = { entries: [{ id: badObj, title: badObj }] };
    const wkAdded = PEH.mergeExtraKitFill('wiki', wkData, {
        entries: [
            { title: 'Constructor', body: '<think>internal</think>Clean body', tags: [badObj, {}, '#dock'] },
            { title: 'HiddenLeak', body: '<think>Vespera</think>Safe' },
            { title: 'WhenLeak', body: 'Safe', when: 'Vespera Day' },
            { title: 'EmojiLeak', body: 'Safe', emoji: 'Vespera' },
            { id: 'vespera-id', title: 'IdLeak', body: 'Safe' },
        ],
    }, { hasSpoiler: spFn });
    assert.equal(wkAdded, 1);
    const ctorEntry = wkData.entries.find(e => e.title === 'Constructor');
    assert.ok(ctorEntry && ctorEntry.id !== 'constructor' && !PI.isBadKey(ctorEntry.id));
    assert.equal(ctorEntry.body, 'Clean body');
    assert.deepEqual(ctorEntry.tags, ['dock']);

    const trkData = { meters: Array.from({ length: 23 }, (_, i) => ({ id: `m${i}`, label: `M${i}` })), logs: [] };
    const trkAdded = PEH.mergeExtraKitFill('tracker', trkData, {
        meters: [
            { id: 'top', label: 'Top', min: 1e6, max: 1e6, value: 1e6 },
            { id: 'overflow', label: 'Overflow', min: 0, max: 10, value: 5 },
        ],
        logs: [{ tag: 't', text: 'ok', when: 'Vespera' }],
    }, { hasSpoiler: spFn });
    assert.equal(trkAdded, 1, 'overflow meter and spoiler-in-when log must not count');
    assert.equal(trkData.meters.length, 24);
    const topM = trkData.meters.find(x => x.id === 'top');
    assert.equal(topM.min, 1e6 - 1);
    assert.equal(topM.max, 1e6);

    const bkData = { services: [], bookings: [{ id: 'u1', by: 'alice', title: 'Keep' }] };
    const bkAdded = PEH.mergeExtraKitFill('bookings', bkData, {
        services: [{ title: 'Constructor', desc: 'Tour' }],
        bookings: [{ title: 'Dead AI Booking', date: '2026-06-20' }],
    }, { hasSpoiler: spFn });
    assert.equal(bkAdded, 1);
    assert.notEqual(bkData.services[0].id, 'constructor');
    assert.deepEqual(bkData.bookings.map(b => b.id), ['u1']);

    // M7: fillApp uses hasPublicPostSpoiler (catches arc premise).
    envW.m.appProfiles['x-w2'] = { id: 'x-w2', source: 'custom', kit: 'wiki', label: 'W2', data: { entries: [] } };
    stCtx.generateRaw = async () => JSON.stringify({ entries: [{ title: 'Arc', body: 'OBSIDIAN_ARC_PREMISE_999' }] });
    await IDX.fillApp('x-w2', '', { manual: true });
    assert.equal(envW.m.appProfiles['x-w2'].data.entries.length, 0);

    // L7: migrateImportedMemory marks non-x- kit profile as imported: true.
    const dstK = MEM.emptyMemory('dst-k');
    IDX.migrateImportedMemory({ version: 2, appProfiles: { barekit: { kit: 'wiki' } } }, dstK);
    assert.equal(dstK.appProfiles.barekit.imported, true);

    // M11: externalFonts coercion via WDES.isExternalFontsEnabled.
    for (const falsy of [false, 'false', 'FALSE', ' 0 ', 0, NaN, 'no', 'off']) {
        assert.equal(IDX.api.isExternalFontsEnabled(falsy), false, `expected false for ${String(falsy)}`);
        envW.s.phoneLook.externalFonts = falsy;
        assert.equal(IDX.buildStory().externalFonts, false, `buildStory for ${String(falsy)}`);
        assert.ok(!IDX.buildThemePreviewDoc({ screen: 'home' }).includes('fonts.googleapis.com'), `preview for ${String(falsy)}`);
    }

    // M12: memory.js passcodeHint & metersByOwner merge.
    const mh1 = MEM.emptyMemory('mh1');
    mh1.deviceState = { a: { passcode: '1111' }, b: { passcode: '2222', passcodeHint: 'two-two' } };
    MEM.rewriteCharId(mh1, 'b', 'a', { merge: true });
    assert.equal(mh1.deviceState.a.passcodeHint, '');
    const mh2 = MEM.emptyMemory('mh2');
    mh2.deviceState = { a: { passcode: '', passcodeHint: '' }, b: { passcode: '2222', passcodeHint: 'two-two' } };
    MEM.rewriteCharId(mh2, 'b', 'a', { merge: true });
    assert.equal(mh2.deviceState.a.passcodeHint, '');
    const mh3 = MEM.emptyMemory('mh3');
    mh3.deviceState = { a: { passcode: '1111', passcodeHint: badObj }, b: { passcode: '2222', passcodeHint: 'two-two' } };
    MEM.rewriteCharId(mh3, 'b', 'a', { merge: true });
    assert.equal(mh3.deviceState.a.passcodeHint, '');
    const mh4 = MEM.emptyMemory('mh4');
    const dropMeters = JSON.parse('{"__proto__":{"polluted":1},"constructor":9,"shared":1}');
    for (let i = 0; i < 45; i++) dropMeters[`d${i}`] = i;
    mh4.appProfiles['x-t'] = { data: { metersByOwner: { a: { shared: 99 }, b: dropMeters } } };
    MEM.rewriteCharId(mh4, 'b', 'a', { merge: true });
    const mergedM = mh4.appProfiles['x-t'].data.metersByOwner.a;
    assert.equal(mergedM.shared, 99, 'keep key appearing early in drop must not be evicted');
    assert.equal(Object.keys(mergedM).length, 40);
    assert.equal(Object.prototype.hasOwnProperty.call(mergedM, 'constructor'), false);
    assert.equal(mergedM.polluted, undefined);

    // M13: AM.isMeaningfulMemory parity with PEA/PM/PC & collectMemoryRefs filtering.
    const checkParity = (fn, expected) => {
        const mm = MEM.emptyMemory('cp');
        fn(mm);
        assert.equal(AM.isMeaningfulMemory(mm), expected);
        return mm;
    };
    checkParity(mm => { mm.burners = [{}]; }, false);
    checkParity(mm => { mm.burners = [new Date()]; }, false);
    checkParity(mm => { mm.burners = [{ id: 'b1' }]; }, false);
    checkParity(mm => { mm.alerts = [{}]; }, false);
    checkParity(mm => { mm.clues = [{}]; }, false);
    checkParity(mm => { mm.snoopLog = [{ targetId: 'alice', viewerId: 'alice' }]; }, false);
    const m2e9 = checkParity(mm => { mm.extraApps = { alice: { wallet: { balance: 2e9 } } }; }, true);
    assert.equal(AM.isMeaningfulMemory(m2e9), PEA.isMeaningfulExtraApps(m2e9));
    const mHex = checkParity(mm => { mm.extraApps = { alice: { wallet: { balance: '0x10' } } }; }, false);
    assert.equal(AM.isMeaningfulMemory(mHex), PEA.isMeaningfulExtraApps(mHex));
    checkParity(mm => { mm.extraApps = { alice: { wallet: { ledger: [null, {}] } } }; }, false);
    checkParity(mm => { mm.extraApps = { alice: { maps: { shareMode: ' off ' } } }; }, false);
    checkParity(mm => { mm.extraApps = { alice: { maps: { shareMode: 'bogus' } } }; }, false);
    checkParity(mm => { mm.extraApps = { alice: { maps: { shareMode: 'selected' } } }; }, true);
    checkParity(mm => { mm.extraApps = { alice: { music: { current: {} } } }; }, false);
    checkParity(mm => { mm.extraApps = { alice: { music: { current: { title: 'Song' } } } }; }, true);
    checkParity(mm => { mm.extraApps = { toString: { wallet: { balance: 5 } } }; }, false);
    checkParity(mm => { mm.phoneOptInApps = { hasOwnProperty: { wallet: true } }; }, false);
    checkParity(mm => { mm.photoCallbacks = { byPhoto: { toString: 1 } }; }, false);
    checkParity(mm => { mm.deviceState = { constructor: { lockedApps: ['wallet'] } }; }, false);
    checkParity(mm => { mm.deviceState = { alice: { lockedApps: ['toString'] } }; }, false);

    const mr = MEM.emptyMemory('mr');
    mr.cast = { alice: { id: 'alice' }, hid: { id: 'hid', hideFromMe: true } };
    mr.quests = [{ id: 'qhid', hideFromMe: true }];
    mr.extraApps = {
        hid: { maps: { mapImage: 'secret-map' } },
        toString: { maps: { mapImage: 'proto-map' } },
        alice: { maps: { mapImage: `${ORIGIN}/user/images/PhoneSim_library/missing-same.png` } },
    };
    mr.clues = [
        { id: 'c-own', ownerId: 'hid', img: 'secret-1' },
        { id: 'c-arc', ownerId: 'alice', arcId: 'qhid', img: 'secret-2' },
        { id: 'c-file', ownerId: 'alice', img: 'file:///etc/passwd' },
        { id: 'c-mail', ownerId: 'alice', img: 'mailto:a@example.com' },
        { id: 'c-ext', ownerId: 'alice', img: 'https://other.example/user/images/PhoneSim_library/x.png' },
    ];
    const lib = new MediaLibrary();
    lib.store = { items: {}, files: {}, redirects: {}, aliases: {} };
    lib.storeLoaded = true;
    const rep = await AM.auditStorageHealthWith({ getMem: () => mr, lib, chatId: 'mr', storeId: 's1', origin: ORIGIN, storeFiles: new Map() }, { checkDisk: false, checkHashes: false });
    assert.deepEqual(rep.brokenRefs.map(r => r.where), ['extraApps.alice.maps.mapImage']);

    // L8: inlinePhoneSig short-circuits when want: false, and hashes m.images URL, peer name, and alert title.
    let heavy = 0;
    const sigHost = {
        state: IDX.state, mem: () => envW.m, S: () => envW.s,
        effFx: () => true, hiddenFor: () => ({}),
        photoNeverMap: () => { heavy++; return {}; },
        appSkinsNow: () => { heavy++; return {}; },
    };
    PEH.inlinePhoneSig(sigHost, { script: 's', ownerId: 'alice', key: 'k', busy: false, want: false, n: 1, gone: false });
    assert.equal(heavy, 0);
    envW.m.images = { p: { url: '/a.png' } };
    const s1 = PEH.inlinePhoneSig(sigHost, { script: 's', ownerId: 'alice', key: 'k', busy: false, want: true, n: 1, gone: false, alerts: [{ id: '1', severity: 'info', title: 'T1', body: 'B1' }] });
    envW.m.images = { p: { url: '/b.png' } };
    const s2 = PEH.inlinePhoneSig(sigHost, { script: 's', ownerId: 'alice', key: 'k', busy: false, want: true, n: 1, gone: false, alerts: [{ id: '1', severity: 'info', title: 'T1', body: 'B1' }] });
    envW.m.cast.bob.name = 'Robert';
    const s3 = PEH.inlinePhoneSig(sigHost, { script: 's', ownerId: 'alice', key: 'k', busy: false, want: true, n: 1, gone: false, alerts: [{ id: '1', severity: 'info', title: 'T1', body: 'B1' }] });
    const s4 = PEH.inlinePhoneSig(sigHost, { script: 's', ownerId: 'alice', key: 'k', busy: false, want: true, n: 1, gone: false, alerts: [{ id: '1', severity: 'info', title: 'T2', body: 'B1' }] });
    assert.notEqual(s1, s2);
    assert.notEqual(s2, s3);
    assert.notEqual(s3, s4);
});

/* ------------------------------------------------------------------ 16. P6C-2B cross-file follow-ups */
test('P6C.1C-fix: hasEventAlert name fallback, openPopout switchPov:false snoop, non-slugged cast fill & runWeather deactivation', async () => {
    const { m, s } = resetEnv({ openPop: true });

    // 1) hasEventAlert falls back to ev.name only when alert.enabled === true.
    assert.equal(PEH.hasEventAlert({ name: 'Harbor Siren', alert: { enabled: true, title: '', body: '' } }), true);
    assert.equal(PEH.hasEventAlert({ name: 'Harbor Siren', alert: { title: '', body: '' } }), false);
    assert.equal(PEH.hasEventAlert({ name: 'Harbor Siren', alert: { enabled: false, title: '', body: '' } }), false);
    assert.equal(PEH.hasEventAlert({ name: '<think>secret</think>', alert: { enabled: true, title: '', body: '' } }), false);
    assert.equal(PEH.hasEventAlert({ name: 'Harbor Siren', source: { appId: 'x-a' }, alert: { enabled: true } }), false);

    // 2) importSeriesSnapshot returns chatEpoch matching post-reset state.chatEpoch.
    const imp = await IDX.importSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: {} }, { mode: 'merge' });
    assert.equal(imp.ok, true);
    assert.equal(imp.chatEpoch, IDX.state.chatEpoch);

    // 3) openPopout preserves an active snoop started with switchPov: false when switching viewer -> target.
    IDX.setDeviceState('bob', { locked: false, passcode: '4321' });
    IDX.state.pop.pov = 'alice';
    const sn = IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', switchPov: false, leaveTrace: false });
    assert.equal(sn.ok, true);
    assert.equal(IDX.state.pop.pov, 'alice');
    IDX.openPopout({ pov: 'bob' });
    assert.equal(IDX.state.pop.pov, 'bob');
    assert.ok(PM.getSnoopSession(IDX.state, 'bob'), 'entering snoop target via openPopout must keep snoop active');
    assert.equal(PSH.isPopLockedWith({ state: IDX.state, mem: () => m }, 'bob'), true);
    // Switching away from target to a non-target ends the snoop session.
    IDX.openPopout({ pov: 'carol' });
    assert.equal(PM.getSnoopSession(IDX.state), null);
    // Also via openPopout({ key }) routing through renderPopout.
    m.blocks['u:bk'] = { key: 'u:bk', kind: 'user', order: 1, pov: 'bob', ckey: 'D:bob+carol', script: '[[PHONE:BOB:WITH=carol]]\n[carol] 10:00** hi' };
    IDX.state.pop.pov = 'alice';
    assert.equal(IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', switchPov: false, leaveTrace: false }).ok, true);
    IDX.openPopout({ key: 'u:bk' });
    assert.equal(IDX.state.pop.pov, 'bob');
    assert.ok(PM.getSnoopSession(IDX.state, 'bob'), 'entering snoop target via openPopout({ key }) must keep snoop active');
    IDX.endSnoopSession({ restorePov: true });

    // 4) fillExtraApp supports non-slugged m.cast keys (e.g. alex_1) without relaxing BAD_KEYS or hidden-char checks.
    m.cast.alex_1 = { id: 'alex_1', name: 'Alex One', hasPhone: true };
    m.cast.hid_1 = { id: 'hid_1', name: 'Hidden One', hasPhone: true, hideFromMe: true };
    assert.equal(IDX.setOptInApp('maps', true, { scope: 'phone', ownerId: 'hid_1' }).ok, true);
    IDX.state.pop.pov = 'alice';
    assert.equal((await IDX.fillExtraApp('maps')).ok, false, 'fallback must still skip hidden non-slugged char');
    assert.equal(IDX.setOptInApp('maps', true, { scope: 'phone', ownerId: 'alex_1' }).ok, true);
    stCtx.generateRaw = async () => JSON.stringify({ places: [{ name: 'Pier Alex', desc: 'Quiet spot' }] });
    const fa = await IDX.fillExtraApp('maps', { pov: 'alex_1', manual: true });
    assert.equal(fa.ok, true);
    assert.equal(fa.added, 1);
    assert.ok(IDX.getOwnerExtraApps('alex_1').maps.places.some(p => p.label === 'Pier Alex'));
    assert.equal((await IDX.fillExtraApp('maps', { pov: 'con_structor', manual: true })).ok, false);
    assert.equal((await IDX.fillExtraApp('maps', { pov: '__proto__', manual: true })).ok, false);
    // Mid-await deletion of alex_1 aborts cleanly.
    stCtx.generateRaw = async () => { delete m.cast.alex_1; return JSON.stringify({ places: [{ name: 'Late' }] }); };
    assert.equal((await IDX.fillExtraApp('maps', { pov: 'alex_1', manual: true })).aborted, true);

    // 5) runWeather saves, rebuilds, and refreshes when a weather advisory is deactivated (even with silent: false).
    s.weather.autoWeatherAlerts = true;
    m.weather = {
        today: '2026-06-15', climate: 'temperate',
        days: { '2026-06-15': { cond: 'storm', hi: 118, lo: 90, now: 115, src: 'user' } },
    };
    IDX.runWeather(true, { silent: false });
    assert.ok(m.alerts.some(a => a.source === 'weather' && a.active !== false));
    // Clear the advisory while keeping weather sig pre-synced so only alertsChanged (deactivated) drives rebuild.
    m.weather.days['2026-06-15'] = { cond: 'clear', hi: 22, lo: 14, now: 20, src: 'user' };
    m.weather.sig = NOTIF.weatherSignature(m.weather);
    const revBefore = IDX.state.engineRev;
    const seqBefore = IDX.state.popRenderSeq;
    const savesBefore = saveCount;
    IDX.runWeather(true, { silent: false });
    assert.ok(!m.alerts.some(a => a.source === 'weather' && a.active !== false));
    assert.ok(saveCount > savesBefore);
    assert.ok(IDX.state.engineRev > revBefore, 'deactivated weather alert must rebuild engine');
    assert.ok(IDX.state.popRenderSeq > seqBefore, 'deactivated weather alert must refresh open popout');
});

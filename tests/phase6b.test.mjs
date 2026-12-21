import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, windowObj, docObj, elements, toasts, makeEl } = mock;
const ORIGIN = 'http://127.0.0.1:8000';

// Capture toastr options so tests can verify escapeHtml: true on dynamic errors.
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
const PI = await import('../src/phone-interactions.js');
const PAA = await import('../src/phone-app-actions.js');
const EV = await import('../src/events.js');
const WX = await import('../src/weather.js');
const PSH = await import('../src/phone-shell.js');
const PT = await import('../src/phone-theme.js');
const AM = await import('../src/asset-manifest.js');
const AP = await import('../src/app-patch.js');
const KITS = await import('../src/appkits.js');
const ARCS = await import('../src/arcs.js');
const NOTIF = await import('../src/notifications.js');
const AB = await import('../src/app-bridge.js');
const { MediaLibrary } = await import('../src/media.js');
const { LIB_FOLDER } = await import('../src/vault.js');
const { DEFAULT_LIBRARY } = await import('../src/preset-default.js');

const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_B64}`;

const flush = () => new Promise(r => setTimeout(r, 15));

let posted = [];
let postedOrigins = [];
let popWin = null;
let popFrame = null;
let popHost = null;

function resetEnv({ openPop = false } = {}) {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alex', mes: 'Morning in the harbor.', is_user: true, send_date: '1' }];
    stCtx._chatId = 'chat-6b-' + Math.random().toString(36).slice(2, 7);
    stCtx.callGenericPopup = async () => true;
    stCtx.generateRaw = async () => { throw new Error('Unexpected AI call in 0-token test'); };
    toasts.length = 0;
    toastOpts.length = 0;
    posted = [];
    postedOrigins = [];
    elements.clear();
    PI.registerWalletPayoutHook(null);

    IDX.resetChatTransientState();
    const s = IDX.S();
    s.ai.source = 'main';
    s.ai.enabled = true;
    s.ai.replies = true;
    s.ai.calls = true;
    s.ai.search = true;
    s.fillerMode = 'off';
    s.images.enabled = false;
    s.images.backend = 'off';
    s.weather.enabled = true;
    s.weather.units = 'C';
    s.weather.hemisphere = 'north';
    s.weather.multiDayStorms = false;

    const m = MEM.emptyMemory(stCtx._chatId);
    m.clock = { day: 3, time: '14:00', date: '2026-06-15', updated: Date.now() };
    m.cast = {
        alice: { id: 'alice', name: 'Alice', handle: 'alice', hasPhone: true, work: 'Harbor Lab', role: 'Analyst', area: 'North Docks', publicBio: 'Public analyst.', bio: 'PRIVATE_ALICE_BIO_XYZ', rel: { bob: 'friend' }, num: { bob: true }, networks: { lab: true } },
        bob: { id: 'bob', name: 'Bob', handle: 'bob', hasPhone: true, work: 'Harbor Lab', role: 'Engineer', area: 'South Coast', number: '555-0102', birthday: '06-20', publicBio: 'Builds bridges.', bio: 'PRIVATE_BOB_BIO_XYZ', rel: { alice: 'friend' }, num: { alice: true }, networks: { lab: true } },
        carol: { id: 'carol', name: 'Carol', handle: 'carol', hasPhone: true, area: 'Old Quarter', publicBio: 'Baker.', bio: 'PRIVATE_CAROL_BIO_XYZ', secret: { names: ['Vespera'], revealed: false, knownBy: [] } },
        ghost: { id: 'ghost', name: 'Shadow', handle: 'shadow', kind: 'mystery', mystery: { revealed: false, hideFromMe: true, truth: 'SECRET_MYSTERY_TRUTH' }, publicBio: 'Hidden' },
        hiddenone: { id: 'hiddenone', name: 'HiddenOne', hideFromMe: true, area: 'SecretVaultArea', publicBio: 'Nope' },
        civic: { id: 'civic', name: 'Civic Transit', handle: 'civic', kind: 'entity', publicBio: 'Ferry and rail authority.', bio: 'PRIVATE_ENTITY_BIO', entity: { type: 'org', topics: 'ferries, schedules' } },
    };
    m.networks = [{ id: 'lab', name: 'Harbor Lab', type: 'work' }, { id: 'cabal', name: 'Cabal', secret: true }];
    m.groups = [{ name: 'Lab Crew', members: ['alice', 'bob', 'carol'], vibe: 'casual' }];
    m.quests = [{ id: 'arc1', name: 'The Vespera Conspiracy', lockLabel: 'Missing Ferry Log', premise: 'OBSIDIAN_ARC_PREMISE_999', locked: true, hideFromMe: true, status: 'active', clues: [] }];
    AM.ensureCastUids(m);

    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = stCtx._chatId;
    IDX.state.memory.save = () => {};
    IDX.state.media = new MediaLibrary();
    IDX.state.media.store = { items: {}, files: {}, redirects: {}, tidied: {} };
    IDX.state.media.storeLoaded = true;
    IDX.state.media.scannedAt = Date.now();
    IDX.state.mediaReady = true;
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';

    popWin = { postMessage: (msg, targetOrigin) => { posted.push(msg); postedOrigins.push({ msg, targetOrigin }); } };
    popFrame = makeEl('iframe');
    popFrame.className = 'phx-pop-frame';
    popFrame.contentWindow = popWin;
    const bodyEl = makeEl('div');
    bodyEl.querySelector = sel => (sel === 'iframe.phx-pop-frame' ? popFrame : null);
    popHost = makeEl('div');
    popHost.id = 'phx-popout';
    if (openPop) popHost.classList.add('is-open');
    popHost.querySelector = sel => {
        if (sel === '.phx-pop-body') return bodyEl;
        if (sel === 'iframe.phx-pop-frame') return popFrame;
        return null;
    };
    elements.set('#phx-popout', popHost);
    elements.set('#phx-popout iframe.phx-pop-frame', popFrame);
    IDX.state.popFrame = popFrame;
    IDX.rebuildEngine();
    return { m, s };
}

async function sendPhx(data, { source = popWin, origin = ORIGIN } = {}) {
    windowObj.dispatch('message', { source, origin, data: Object.assign({ frameId: 'popout' }, data) });
    await flush();
}

function seedMediaItem(it) {
    const lib = IDX.state.media;
    const row = Object.assign({
        key: `/user/images/PhoneSim_chat_x/${it.id}.png`,
        url: `/user/images/PhoneSim_chat_x/${it.id}.png`,
        src: 'phonesim',
        circuit: 'chat',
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
        desc: it.id,
        narrativeNote: '',
    }, it);
    lib.items.push(row);
    lib.byId.set(row.id, row);
    lib.byKey.set(row.key, row);
    if (row.assetId && lib.byAssetId) lib.byAssetId.set(row.assetId, row);
    return row;
}

test('P6B.1: stableItemId, pagination, prototype-key guards, normalization & isMeaningfulMemory', () => {
    // stableItemId uses explicit ID or deterministic content hash, never array index.
    assert.equal(PI.stableItemId('news', { id: 'n-42', title: 'A' }), 'n-42');
    const a = PI.stableItemId('news', { title: 'Harbor Fog', body: 'Delays', day: 2 });
    const b = PI.stableItemId('news', { title: 'Harbor Fog', body: 'Delays', day: 2 });
    const c = PI.stableItemId('news', { title: 'Harbor Sun', body: 'Delays', day: 2 });
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.ok(PI.stableItemId('news', { id: 'toString' }).startsWith('news_'));
    assert.ok(PI.stableItemId('news', { id: '__proto__' }).startsWith('news_'));

    // Reject BAD_KEYS BEFORE slugId (so '__proto__' never becomes 'proto').
    for (const bad of ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'to_string', '  __proto__  ', '']) {
        assert.equal(PI.safeOwnerId(bad), '', `expected safeOwnerId(${bad}) to be empty`);
    }
    assert.equal(PI.safeOwnerId('Alice'), 'alice');

    // Pagination defaults to 20 and supports Load more beyond 20.
    const list = Array.from({ length: 55 }, (_, i) => i);
    const p1 = PI.paginateItems(list);
    assert.equal(p1.items.length, 20);
    assert.equal(p1.hasMore, true);
    assert.equal(p1.nextOffset, 20);
    const p2 = PI.paginateItems(list, { offset: p1.nextOffset });
    assert.equal(p2.items[0], 20);
    const p3 = PI.paginateItems(list, { page: 3 });
    assert.equal(p3.items.length, 15);
    assert.equal(p3.hasMore, false);
    assert.equal(p3.nextOffset, null);

    // isMeaningfulMemory ignores emptyMemory and detects appState/hotlines/socialStories.
    const emp = MEM.emptyMemory('empty-1');
    assert.equal(AM.isMeaningfulMemory(emp), false);
    assert.deepEqual(PI.getOwnerAppState(emp, 'alice').likes, {});
    assert.equal(AM.isMeaningfulMemory(emp), false, 'read-only getOwnerAppState must not mutate');
    assert.equal(AM.isMeaningfulMemory({ appState: { alice: { weatherUnit: 'F' } } }), true);
    assert.equal(AM.isMeaningfulMemory({ hotlines: [{ id: 'h1' }] }), true);
    assert.equal(AM.isMeaningfulMemory({ socialStories: [{ id: 's1' }] }), true);

    // normalizeAppStateMap drops prototype keys and clamps arrays/maps.
    const raw = JSON.parse('{"__proto__":{"weatherUnit":"F"},"toString":{"weatherUnit":"F"},"constructor":{"weatherUnit":"F"},"alice":{"weatherUnit":"f","votes":{"t1":1,"t2":-1,"t3":99,"toString":1},"likes":{"social":["p1","p2"]}}}');
    const norm = PI.normalizeAppStateMap(raw);
    assert.deepEqual(Object.keys(norm), ['alice']);
    assert.equal(norm.alice.weatherUnit, 'F');
    assert.deepEqual(norm.alice.votes, { 'forum:t1': 1, 'forum:t2': -1 });
    assert.equal(norm.alice.likes['social:p1'], true);
    assert.equal(norm.alice.blocked, undefined, 'blocked must never be stored in m.appState');
});

test('P6B.1: memory lifecycle — rewriteCharId, deleteChar, resetChar (history vs all), migrateImportedMemory, UNDO_FIELDS', () => {
    const { m } = resetEnv();
    const stA = PI.ensureOwnerAppState(m, 'alice');
    stA.follows['social:bob'] = true;
    stA.mutedAuthors = ['bob'];
    stA.chats['D:alice+bob'] = { pinned: true, muted: false, archived: false, draft: 'hey' };
    stA.reactions['D:alice+bob|m1'] = [{ emoji: '❤️', by: 'bob' }, { emoji: '👍', by: 'alice' }];
    stA.contacts.bob = { fav: true, savedAs: 'Bobby', note: 'pal', number: '555-0102', birthday: '06-20', role: '', address: '', email: '' };
    stA.mail.sent.push({ id: 'ml1', to: 'bob', toName: 'Bob', from: 'alice', subject: 'Hi', body: 'Yo', replyTo: '', img: '', attachments: [], time: '10:00', day: 3, date: '', at: 1 });
    stA.voicemails.push({ id: 'vm1', from: 'bob', fromName: 'Bob', to: 'alice', number: '', transcript: 'call me', durationSec: 5, direction: 'in', read: false, time: '10:00', day: 3, date: '', at: 1 });
    stA.callLogs.push({ id: 'cl1', with: 'bob', withName: 'Bob', number: '', hotlineId: '', direction: 'out', status: 'answered', turns: [{ by: 'bob', text: 'hi', at: 1 }], transcript: 'hi', durationSec: 10, time: '10:00', day: 3, date: '', at: 1 });
    stA.browser.bookmarks.push({ id: 'bm1', title: 'Wiki', url: 'https://wiki.net', snippet: '', kind: 'world', refId: '', at: 1 });
    stA.browser.history.push({ id: 'bh1', q: 'ferry', title: 'ferry', url: '', kind: 'search', refId: '', at: 1 });
    stA.notes.items.push(PI.normalizeNote({ id: 'nt1', title: 'Keep', body: 'me' }));
    stA.weatherUnit = 'F';
    const stB = PI.ensureOwnerAppState(m, 'bob');
    stB.weatherUnit = 'F';
    stB.jobs.j1 = { id: 'j1', status: 'accepted', updatedAt: 1, deadline: '2026-06-18', payout: '$50', title: 'Fix', paidAt: null, calId: 'app-jobs-bob-jobj1', note: '' };
    m.hotlines = [PI.normalizeHotline({ id: 'hl1', number: '555-9999', label: 'Tip', response: 'ok', dialedBy: ['bob', 'alice'] })];
    m.socialStories = [PI.normalizeSocialStory({ id: 'st1', by: 'bob', text: 'hi', viewedBy: ['alice'] })];

    // rewriteCharId bob -> robert
    MEM.rewriteCharId(m, 'bob', 'robert');
    assert.ok(m.appState.robert && !m.appState.bob);
    assert.equal(m.appState.robert.jobs.j1.calId, 'app-jobs-robert-jobj1');
    assert.equal(m.appState.alice.follows['social:robert'], true);
    assert.equal(m.appState.alice.follows['social:bob'], undefined);
    assert.deepEqual(m.appState.alice.mutedAuthors, ['robert']);
    assert.ok(m.appState.alice.chats['D:alice+robert']);
    assert.equal(m.appState.alice.reactions['D:alice+robert|m1'][0].by, 'robert');
    assert.equal(m.appState.alice.contacts.robert.savedAs, 'Bobby');
    assert.equal(m.appState.alice.mail.sent[0].to, 'robert');
    assert.equal(m.appState.alice.voicemails[0].from, 'robert');
    assert.equal(m.appState.alice.callLogs[0].with, 'robert');
    assert.equal(m.appState.alice.callLogs[0].turns[0].by, 'robert');
    assert.ok(m.hotlines[0].dialedBy.includes('robert'));
    assert.equal(m.socialStories[0].by, 'robert');

    // resetChar('history') clears history/chats/voicemails/callLogs/mail.sent/dialedBy/viewedBy, preserves contacts/notes/bookmarks/weatherUnit.
    IDX.state.memory.resetChar('alice', 'history');
    assert.deepEqual(m.appState.alice.chats, {});
    assert.deepEqual(m.appState.alice.reactions, {});
    assert.deepEqual(m.appState.alice.voicemails, []);
    assert.deepEqual(m.appState.alice.callLogs, []);
    assert.deepEqual(m.appState.alice.browser.history, []);
    assert.deepEqual(m.appState.alice.mail.sent, []);
    assert.deepEqual(m.hotlines[0].dialedBy, ['robert']);
    assert.deepEqual(m.socialStories[0].viewedBy, []);
    assert.equal(m.appState.alice.browser.bookmarks.length, 1);
    assert.equal(m.appState.alice.notes.items.length, 1);
    assert.equal(m.appState.alice.contacts.robert.savedAs, 'Bobby');
    assert.equal(m.appState.alice.weatherUnit, 'F');

    // Re-seed alice's dial record to verify deleteChar('robert') leaves alice intact and resetChar('all') clears it.
    m.hotlines[0].dialedBy.push('alice');

    // deleteChar prunes robert everywhere.
    IDX.state.memory.deleteChar('robert', false);
    assert.equal(m.appState.robert, undefined);
    assert.equal(m.appState.alice.contacts.robert, undefined);
    assert.equal(m.appState.alice.follows['social:robert'], undefined);
    assert.deepEqual(m.appState.alice.mutedAuthors, []);
    assert.deepEqual(m.hotlines[0].dialedBy, ['alice']);
    assert.equal(m.socialStories.length, 0);

    // resetChar('all') removes alice's appState and hotline dialedBy.
    IDX.state.memory.resetChar('alice', 'all');
    assert.equal(m.appState.alice, undefined);
    assert.deepEqual(m.hotlines[0].dialedBy, []);

    // UNDO_FIELDS restores appState, hotlines, socialStories.
    const snap = JSON.parse(JSON.stringify(m));
    snap.appState = { alice: { weatherUnit: 'F' } };
    snap.hotlines = [{ id: 'hl_u', number: '111', normNumber: '111', label: 'U', response: 'r' }];
    snap.socialStories = [{ id: 'st_u', by: 'alice', text: 'undo' }];
    IDX.state.undo = [{ label: 't', at: Date.now(), chatId: m.chatId, data: snap }];
    IDX.undoLast();
    assert.equal(m.appState.alice.weatherUnit, 'F');
    assert.equal(m.hotlines[0].id, 'hl_u');
    assert.equal(m.socialStories[0].id, 'st_u');

    // migrateImportedMemory resets missing fields and normalizes present ones.
    IDX.migrateImportedMemory({ version: 2, cast: m.cast }, m);
    assert.deepEqual(m.appState, {});
    assert.deepEqual(m.hotlines, []);
    assert.deepEqual(m.socialStories, []);
    IDX.migrateImportedMemory(JSON.parse('{"version":2,"appState":{"__proto__":{"weatherUnit":"F"},"alice":{"weatherUnit":"C"}},"hotlines":[{"number":"555-HELP","label":"Help","response":"Hi"}],"weather":{"customConditions":[{"id":"toString","label":"Bad"},{"id":"spore_mist","label":"Spore mist","icon":"🍄"}]}}'), m);
    assert.deepEqual(Object.keys(m.appState), ['alice']);
    assert.equal(m.hotlines[0].normNumber, '5554357');
    assert.deepEqual(m.weather.customConditions.map(c => c.id), ['spore_mist']);
});

test('P6B.1: PHONE_ACTS expansion & dial trigger matching', () => {
    const keys = new Set(EV.PHONE_ACTS.map(x => x[0]));
    for (const k of ['text', 'call', 'post', 'search', 'photo', 'app', 'like', 'follow', 'save', 'vote', 'job', 'block', 'mail', 'bookmark', 'note', 'share', 'dial', 'transfer', 'comment', 'forum', 'voicemail', 'calendar']) {
        assert.ok(keys.has(k), `missing PHONE_ACTS key ${k}`);
    }
    assert.equal(EV.normalizeDialNumber('+1 (555) 019-9'), '+15550199');
    assert.equal(EV.normalizeDialNumber('555-HELP'), '5554357');
    assert.equal(EV.normalizeDialNumber('*67#'), '*67#');

    const env = {
        acts: [
            { what: 'dial', who: 'alice', to: ['5550199', 'hl_secret'], app: 'phone', number: '5550199', hotlineId: 'hl_secret', target: 'hl_secret' },
            { what: 'job', who: 'alice', to: [], app: 'jobs', target: 'j1', status: 'paid' },
        ],
    };
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'dial', to: '555-0199' }], 'all', env), true);
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'dial', to: 'hl_secret' }], 'all', env), true);
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'dial', number: '(555) 0199' }], 'all', env), true);
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'dial', number: '555-0000' }], 'all', env), false);
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'job', target: 'j1', status: 'paid' }], 'all', env), true);
    assert.equal(EV.triggersHold([{ type: 'phone', what: 'job', target: 'j1', status: 'saved' }], 'all', env), false);
    assert.ok(EV.triggerText({ type: 'phone', what: 'dial', who: 'alice', number: '555-0199' }).includes('dials a number'));
});

test('P6B.1: security gates (ownerMatches, lock, BAD_KEYS) & blocked-contact SSOT enforcement', async () => {
    const { m } = resetEnv();
    // Missing/wrong/prototype owner is rejected on new handlers.
    await sendPhx({ phx: 'social', op: 'like', id: 'p1' });
    await sendPhx({ phx: 'social', owner: 'bob', op: 'like', id: 'p1' });
    await sendPhx({ phx: 'social', owner: '__proto__', op: 'like', id: 'p1' });
    await sendPhx({ phx: 'social', owner: 'toString', op: 'like', id: 'p1' });
    assert.equal(m.appState.alice, undefined);

    // Locked phone rejects mutations.
    IDX.setDeviceState('alice', { locked: true, passcode: '1234' });
    await sendPhx({ phx: 'social', owner: 'alice', op: 'like', id: 'p1' });
    assert.equal(m.appState.alice, undefined);
    const lockedCtx = IDX.getPopoutAppContext('alice');
    assert.equal(lockedCtx.interactions, null);
    assert.equal(lockedCtx.appData, null);
    assert.deepEqual(lockedCtx.extraFeeds, {});
    assert.deepEqual(lockedCtx.photoRoll, []);
    IDX.setDeviceState('alice', { locked: false });

    // m.blocked (deleted char IDs) is NOT treated as a contact block.
    m.blocked = ['bob'];
    assert.equal(PI.isContactBlocked(m, 'alice', 'bob'), false);
    m.blocked = [];

    // Block via contact handler -> writes m.deviceState.alice.blocked + logs act.
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'block', cid: 'bob', on: true });
    assert.deepEqual(m.deviceState.alice.blocked, ['bob']);
    assert.equal(PI.isContactBlocked(m, 'alice', 'bob'), true);
    assert.ok(m.acts.some(a => a.what === 'block' && a.to.includes('bob')));

    // Outgoing DM blocked (0 AI calls, no record added, phxBusy cleared).
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    const sent = await IDX.phoneSend('hello');
    assert.equal(sent, false);
    assert.equal(Object.keys(m.blocks).length, 0);
    assert.ok(posted.some(x => x.phxStatus === 'Blocked'));
    assert.ok(posted.some(x => x.phxBusy === false && x.kind === 'send' && x.ok === false));

    // Outgoing call blocked (0 AI calls).
    const called = await IDX.phoneCall('bob');
    assert.equal(called, false);
    assert.ok(posted.some(x => x.phxCall && x.blocked === true));

    // Outreach from bob to alice blocked (0 AI calls).
    m.cast.bob.outreach = { enabled: true, channels: ['text'], target: 'picked', picked: ['alice'], mode: 'surprise' };
    const outOk = await IDX.sendOutreach('bob', { manual: true });
    assert.equal(outOk, false);

    // Incoming DM event script from bob to alice filtered out.
    const eng = IDX.state.engine || IDX.rebuildEngine();
    const kept = PAA.filterBlockedEventScripts(m, [
        '[[PHONE:ALICE:WITH=bob]]\n[bob] 14:01** hey',
        '[[PHONE:ALICE:WITH=carol]]\n[carol] 14:02** hi',
    ], sc => eng.parseThread(sc, '', { allowEmpty: true }));
    assert.equal(kept.length, 1);
    assert.ok(kept[0].includes('carol'));
});

test('P6B.1: Messages — findLine ckey, deleteChat cutoff, GROUPS vibe, pin/mute/archive/draft/react/unsend/quote/attach/compose', async () => {
    const { m, s } = resetEnv();
    s.ai.replies = false;

    // GROUPS vibe preserved across library override.
    const merged = PAA.mergeStoryGroups([{ name: 'Lab Crew', members: ['alice', 'bob'], vibe: 'secret' }], [{ name: 'Lab Crew', members: ['alice', 'bob', 'carol'] }]);
    assert.equal(merged[0].vibe, 'secret');
    assert.equal(IDX.buildStory().groupVibes['lab crew'], 'casual');

    // findLine respects ckey when two chats contain identical message text.
    m.blocks['u:1'] = { key: 'u:1', kind: 'user', order: 0.5, ckey: 'D:alice+bob', pov: 'alice', script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 10:00** same text', at: 1 };
    m.blocks['u:2'] = { key: 'u:2', kind: 'user', order: 0.6, ckey: 'D:alice+carol', pov: 'alice', script: '[[PHONE:ALICE:WITH=carol]]\n[alice] 10:01** same text', at: 2 };
    await IDX.api.messageOp({ op: 'edit', who: 'alice', raw: 'same text', text: 'edited bob only', ckey: 'D:alice+bob' });
    assert.ok(m.blocks['u:1'].script.includes('edited bob only'));
    assert.ok(m.blocks['u:2'].script.includes('same text'));

    // deleteChat cutoff: sending a new text at the SAME chat.length stays visible!
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    await IDX.phoneSend('before delete');
    IDX.deleteChat('alice', 'D:alice+bob', false);
    assert.equal(IDX.threadSummaries(Infinity, 'alice').some(x => x.ckey === 'D:alice+bob'), false);
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    await IDX.phoneSend('after delete fresh');
    const su = IDX.threadSummaries(Infinity, 'alice').find(x => x.ckey === 'D:alice+bob');
    assert.ok(su, 'new text sent after deleteChat at same chat.length must be visible');
    assert.equal(su.lines.length, 1);
    assert.ok(su.lines[0].text.includes('after delete fresh'));

    // pin/mute/archive/draft/react/unsend/attach/quote/compose.
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'pin', ckey: 'D:alice+bob', on: true });
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'mute', ckey: 'D:alice+bob', on: true });
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'draft', ckey: 'D:alice+bob', draft: 'wip' });
    assert.equal(m.appState.alice.chats['D:alice+bob'].pinned, true);
    assert.equal(m.appState.alice.chats['D:alice+bob'].draft, 'wip');
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'react', ckey: 'D:alice+bob', who: 'alice', raw: 'after delete fresh', emoji: '🔥' });
    assert.equal(Object.values(m.appState.alice.reactions)[0][0].emoji, '🔥');
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'quote', quote: { who: 'bob', text: 'hey' }, text: 'replying', useAi: false });
    assert.equal(m.appState.alice.chats['D:alice+bob'].draft, '', 'sending clears draft');
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', attach: { kind: 'location', place: 'Pier 4' } });
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', attach: { kind: 'voice', transcript: 'On my way now', durationSec: 4 } });
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', attach: { kind: 'contact', cid: 'bob' } });
    // Cannot attach hidden mystery contact.
    const beforeBlocks = Object.keys(m.blocks).length;
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', attach: { kind: 'contact', cid: 'ghost' } });
    assert.equal(Object.keys(m.blocks).length, beforeBlocks);
    // Unsend own message replaces with [UNSENT]; cannot unsend someone else's.
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'unsend', ckey: 'D:alice+bob', who: 'alice', raw: 'after delete fresh' });
    assert.ok(Object.values(m.blocks).some(r => r.script.includes('[UNSENT]')));
    // Compose new group.
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'compose', members: ['bob', 'carol'], group: 'Weekend', vibe: 'cozy' });
    assert.ok(m.groups.some(g => g.name === 'Weekend' && g.vibe === 'cozy'));
});

test('P6B.1: Contacts (publicBio only, customContacts) & Unified Share Sheet', async () => {
    const { m } = resetEnv();
    seedMediaItem({ id: 'pub-pic', owner: 'alice', share: 'public' });
    seedMediaItem({ id: 'priv-pic', owner: 'alice', share: 'private', never: ['bob'] });

    await sendPhx({ phx: 'contact', owner: 'alice', op: 'update', cid: 'bob', patch: { fav: true, savedAs: 'B', note: 'private note', role: 'Lead', address: '12 Dock Rd', email: 'bob@harbor.net' } });
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'saveUnknown', name: 'Locksmith', number: '555-0144' });
    const ctx = IDX.getPopoutAppContext('alice');
    const cmStr = JSON.stringify(ctx.contactsModel);
    assert.ok(!cmStr.includes('PRIVATE_BOB_BIO_XYZ'));
    assert.ok(!cmStr.includes('SECRET_MYSTERY_TRUTH'));
    assert.ok(!cmStr.includes('ghost'));
    assert.ok(ctx.contactsModel.items.find(x => x.id === 'bob').sharedGroups.some(g => g.name === 'Lab Crew'));
    assert.equal(ctx.contactsModel.custom[0].name, 'Locksmith');

    // Share arcs expose lockLabel only, never premise or secret name.
    assert.deepEqual(ctx.shareArcs, [{ id: 'arc1', label: 'Missing Ferry Log', locked: true }]);
    assert.ok(!JSON.stringify(ctx.shareArcs).includes('OBSIDIAN_ARC_PREMISE_999'));
    assert.ok(!JSON.stringify(ctx.shareArcs).includes('Vespera'));

    // Share to DM updates recipient knowers; blocks restricted image & spoiler.
    await sendPhx({ phx: 'share', owner: 'alice', target: 'dm', to: 'bob', item: { kind: 'news', id: 'n1', title: 'Ferry Delay', snippet: 'High tide', url: 'https://news.net/1', img: 'pub-pic' } });
    assert.ok(m.minds.bob.facts.some(f => f.text.includes('Ferry Delay')));
    await sendPhx({ phx: 'share', owner: 'alice', target: 'dm', to: 'bob', item: { kind: 'photo', title: 'Nope', img: 'priv-pic' } });
    assert.equal(posted.filter(x => x.phxShare).at(-1).phxShare.ok, false);
    await sendPhx({ phx: 'share', owner: 'alice', target: 'social', item: { kind: 'news', title: 'Leak Vespera', body: 'bad' } });
    assert.equal(posted.filter(x => x.phxShare).at(-1).phxShare.ok, false);
    await sendPhx({ phx: 'share', owner: 'alice', target: 'social', note: 'OBSIDIAN_ARC_PREMISE_999', item: { kind: 'news', title: 'Safe' } });
    assert.equal(posted.filter(x => x.phxShare).at(-1).phxShare.ok, false);

    // Share to social, mail draft, notes, clue, queue, copy.
    await sendPhx({ phx: 'share', owner: 'alice', target: 'social', item: { kind: 'news', title: 'Sunny Pier', snippet: 'Nice day' } });
    assert.ok(m.publicFeeds.social.some(p => p.text.includes('Sunny Pier')));
    await sendPhx({ phx: 'share', owner: 'alice', target: 'mail', to: 'bob', item: { kind: 'news', title: 'Clip', body: 'Body' } });
    assert.equal(m.appState.alice.mail.drafts.length, 1);
    await sendPhx({ phx: 'share', owner: 'alice', target: 'notes', item: { kind: 'news', title: 'Saved Clip', body: 'Details' } });
    assert.ok(m.appState.alice.notes.items.some(n => n.title === 'Saved Clip'));
    await sendPhx({ phx: 'share', owner: 'alice', target: 'clue', arcId: 'arc1', item: { kind: 'news', title: 'Manifest Stub', snippet: 'Pier 9' } });
    assert.equal(m.quests[0].clues.length, 1);
    await sendPhx({ phx: 'share', owner: 'alice', target: 'queue', item: { kind: 'news', title: 'Queued' } });
    await sendPhx({ phx: 'share', owner: 'alice', target: 'copy', item: { kind: 'news', title: 'CopyMe', url: 'https://a.net' } });
    assert.ok(posted.filter(x => x.phxShare).at(-1).phxShare.copyText.includes('CopyMe'));
    assert.ok(m.acts.filter(a => a.what === 'share').length >= 6);
});

test('P6B.1: Phone — hotlines CRUD/secret gating/dial/flag/event, voicemail, replyWithText, multi-turn live call', async () => {
    const { m } = resetEnv();
    m.events.push(EV.newEvent({ id: 'ev_tip', name: 'Tip Received', mode: 'suggest', prompt: 'A tip arrives.' }));
    const pub = IDX.saveHotline({ number: '555-0100', label: 'Weather Line', response: 'Clear skies.' });
    const sec = IDX.saveHotline({ number: '555-0199', label: 'Dead Drop', response: 'Leave the parcel at locker 4.', secret: true, setFlag: 'found_drop', eventId: 'ev_tip' });
    assert.ok(pub && sec);
    assert.equal(IDX.saveHotline({ id: 'other', number: '5550100', label: 'Dup' }), null, 'duplicate number rejected');

    // Secret hotline is NOT in buildStory or popout context before dialing.
    assert.ok(!JSON.stringify(IDX.buildStory().hotlines).includes('555-0199'));
    const beforeCtx = IDX.getPopoutAppContext('alice');
    assert.deepEqual(beforeCtx.hotlines.map(h => h.id), [pub.id]);
    assert.ok(!JSON.stringify(beforeCtx.hotlines).includes('Clear skies'));

    // Dialing secret hotline is 0-token, sets flag, arms suggest event, logs dial, and reveals it to alice only.
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '(555) 0199' });
    const callMsg = posted.filter(x => x.phxCall).at(-1);
    assert.equal(callMsg.kind, 'hotline');
    assert.ok(callMsg.transcript.includes('locker 4'));
    assert.ok(m.flags.includes('found_drop'));
    assert.ok(m.suggestions.some(x => x.eventId === 'ev_tip' && x.prompt === 'A tip arrives.'));
    assert.equal(callMsg.flagSet, undefined, 'secret hotline omits flagSet');
    assert.equal(callMsg.eventArmed, undefined, 'secret hotline omits eventArmed');
    assert.equal(callMsg.eventFired, undefined, 'secret hotline omits eventFired');
    assert.ok(IDX.getPopoutAppContext('alice').hotlines.some(h => h.id === sec.id));
    assert.ok(!IDX.getPopoutAppContext('bob').hotlines.some(h => h.id === sec.id));

    // Unknown number returns clean immediate no-answer (0 tokens).
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '999-8888' });
    assert.equal(posted.filter(x => x.phxCall).at(-1).status, 'no_answer');

    // Contact number lookup (0 tokens unless useAi: true).
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0102' });
    assert.equal(posted.filter(x => x.phxCall).at(-1).cid, 'bob');

    // Voicemail & replyWithText.
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'leaveVoicemail', cid: 'bob', transcript: 'Call me back about the ferry.' });
    assert.equal(m.appState.bob.voicemails.length, 1);
    const vmId = m.appState.bob.voicemails[0].id;
    IDX.state.pop.pov = 'bob';
    await sendPhx({ phx: 'phone', owner: 'bob', op: 'vmRead', id: vmId });
    assert.equal(m.appState.bob.voicemails[0].read, true);
    await sendPhx({ phx: 'phone', owner: 'bob', op: 'vmDelete', id: vmId });
    assert.equal(m.appState.bob.voicemails.length, 0);
    IDX.state.pop.pov = 'alice';
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'replyWithText', cid: 'bob', text: 'In a meeting!' });
    assert.ok(Object.values(m.blocks).some(b => b.script.includes('In a meeting!')));

    // Multi-turn live call (user-triggered AI, bounded, saved to Recents).
    let turn = 0;
    stCtx.generateRaw = async () => JSON.stringify({ answered: true, line: `Bob line ${++turn}`, ended: false });
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callStart', cid: 'bob' });
    const startMsg = posted.filter(x => x.phxCall && x.live).at(-1);
    assert.equal(startMsg.answered, true);
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callTurn', callId: startMsg.callId, text: 'Where are you?' });
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callEnd', callId: startMsg.callId });
    const endMsg = posted.filter(x => x.phxCall && x.ended).at(-1);
    assert.ok(endMsg.transcript.includes('Bob line 1') && endMsg.transcript.includes('Where are you?'));
    assert.ok(m.appState.alice.callLogs.some(c => c.id === startMsg.callId));
    assert.equal(IDX.deleteHotline(pub.id), true);
});

test('P6B.1: Mail, News, Social (publicFeeds, pickPostPhoto no-AI, Stories, snooping), Forum (anon safety)', async () => {
    const { m, s } = resetEnv();
    seedMediaItem({ id: 'pub1', owner: 'alice', share: 'public' });
    seedMediaItem({ id: 'priv1', owner: 'alice', share: 'private' });

    // Mail send, star, folder, read, and 1-click unsubscribe (ownership-checked).
    m.appCadence = [
        { id: 'sub-xnews-alice-1', subId: 'sub-xnews-alice-1', kind: 'subscription', name: 'Daily Harbor', target: 'alice', owner: 'alice', enabled: true, source: { appId: 'x-news', owner: 'alice', kind: 'subscribe' } },
        { id: 'sub-xnews-bob-1', subId: 'sub-xnews-bob-1', kind: 'subscription', name: 'Bob Digest', target: 'bob', owner: 'bob', enabled: true, source: { appId: 'x-news', owner: 'bob', kind: 'subscribe' } },
    ];
    IDX.state.memory.addFeed('alice', 'mail', [{ id: 'nl1', from: 'Daily Harbor', subject: 'Issue 1', body: 'Hello', kind: 'newsletter', subId: 'sub-xnews-alice-1' }]);
    const mailCtx = IDX.getPopoutAppContext('alice').mailModel;
    assert.equal(mailCtx.items[0].subscription.canUnsubscribe, true);
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'unsubscribe', subId: 'sub-xnews-bob-1' });
    assert.ok(m.appCadence.some(c => c.id === 'sub-xnews-bob-1'), 'cannot unsubscribe another phone');
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'unsubscribe', subId: 'sub-xnews-alice-1' });
    assert.ok(!m.appCadence.some(c => c.id === 'sub-xnews-alice-1'));
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'send', to: 'bob', subject: 'Report', body: 'Attached.', img: 'pub1' });
    assert.equal(m.appState.alice.mail.sent.length, 1);
    assert.ok(m.phones.bob.feeds.mail.some(x => x.subject === 'Report'));
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'star', id: 'nl1', on: true });
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'moveFolder', id: 'nl1', folder: 'archive' });
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'markRead', id: 'nl1' });
    assert.equal(m.appState.alice.mail.meta.nl1.folder, 'archive');
    assert.equal(PI.isRead(m.appState.alice, 'mail', 'nl1'), true);

    // News save, 0-token comment, storyClockTimestamp.
    IDX.state.memory.addPublic('news', [{ id: 'art1', title: 'Bridge Opens', body: 'Ribbon cut.', day: 3, time: '12:00' }]);
    assert.equal(PI.storyClockTimestamp({ day: 3, time: '12:00' }, m.clock).relative, '2h ago');
    await sendPhx({ phx: 'news', owner: 'alice', op: 'save', id: 'art1', on: true });
    await sendPhx({ phx: 'news', owner: 'alice', op: 'comment', id: 'art1', text: 'Great news!' });
    assert.equal(m.publicFeeds.news[0].comments.length, 1);

    // Social: socialPostPhoto publishes to publicFeeds chronologically; pickPostPhoto is strictly no-AI & clears only on confirm.
    m.publicFeeds.social = [{ id: 'old1', by: 'bob', text: 'Earlier', day: 1, time: '09:00', at: 100 }];
    const pItem = await IDX.socialPostPhoto('alice', 'social', 'Harbor snap', { imgId: 'pub1' });
    assert.equal(m.publicFeeds.social.at(-1).id, pItem.id);
    assert.equal(m.phones.alice?.feeds?.social, undefined);

    stCtx.callGenericPopup = async () => false; // cancel
    await sendPhx({ phx: 'postattach', owner: 'alice', app: 'social', text: 'Keep my draft' });
    assert.equal(posted.filter(x => x.phxPostAttach).at(-1).phxPostAttach.clear, false);
    stCtx.callGenericPopup = async () => true; // confirm text-only (must NOT call generateRaw!)
    await sendPhx({ phx: 'postattach', owner: 'alice', app: 'social', text: 'Verbatim no AI' });
    assert.equal(posted.filter(x => x.phxPostAttach).at(-1).phxPostAttach.clear, true);
    assert.ok(m.publicFeeds.social.some(x => x.text === 'Verbatim no AI'));

    // Social interactions & deleteOwnPost guard.
    await sendPhx({ phx: 'social', owner: 'alice', op: 'like', id: 'old1', on: true });
    await sendPhx({ phx: 'social', owner: 'alice', op: 'follow', target: 'bob', on: true });
    await sendPhx({ phx: 'social', owner: 'alice', op: 'pinPost', id: pItem.id, on: true });
    await sendPhx({ phx: 'social', owner: 'alice', op: 'deleteOwnPost', id: 'old1' });
    assert.ok(m.publicFeeds.social.some(x => x.id === 'old1'), 'cannot delete bob post');
    await sendPhx({ phx: 'social', owner: 'alice', op: 'deleteOwnPost', id: pItem.id });
    assert.ok(!m.publicFeeds.social.some(x => x.id === pItem.id));

    // Ephemeral 24h Stories + pictureGate + snooping hook.
    await sendPhx({ phx: 'social', owner: 'alice', op: 'postStory', text: 'Nope', img: 'priv1' });
    assert.equal(m.socialStories.length, 0);
    await sendPhx({ phx: 'social', owner: 'alice', op: 'postStory', text: '24h wave', img: 'pub1' });
    const stId = m.socialStories[0].id;
    IDX.state.pop.pov = 'bob';
    IDX.state.pop.snooping = true;
    await sendPhx({ phx: 'social', owner: 'bob', op: 'viewStory', id: stId });
    assert.deepEqual(m.socialStories[0].viewedBy, [], 'snooping must not mark story viewed');
    IDX.state.pop.snooping = false;
    await sendPhx({ phx: 'social', owner: 'bob', op: 'viewStory', id: stId });
    assert.deepEqual(m.socialStories[0].viewedBy, ['bob']);
    m.clock = { day: 4, time: '14:01', date: '2026-06-16' };
    assert.equal(IDX.getPopoutAppContext('bob').socialStories.length, 0, 'expired after 24h story-time');
    m.clock = { day: 3, time: '14:00', date: '2026-06-15' };
    IDX.state.pop.pov = 'alice';

    // Forum: anonHandle never leaks real owner ID into publicFeeds, queueStory, srcdoc ctx, or AI prompt!
    s.story.countMinor = true;
    const qBefore = m.queue.length;
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'newThread', community: 'docks', title: 'Odd lights', body: 'Saw them at 2am', anonHandle: 'nightowl_7' });
    const th = m.publicFeeds.forum[0];
    assert.equal(th.by, 'nightowl_7');
    assert.equal(th.anon, true);
    assert.ok(!JSON.stringify(th).includes('alice'));
    assert.equal(m.queue.length, qBefore + 1);
    assert.ok(m.queue.at(-1).text.includes('nightowl_7'));
    assert.ok(!m.queue.at(-1).text.toLowerCase().includes('alice'));
    assert.deepEqual(m.queue.at(-1).chars, []);
    assert.equal(IDX.getPopoutAppContext('alice').interactions.ownAnonIds, undefined);
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'reply', id: th.id, text: 'First reply', anonHandle: 'nightowl_7' });
    const r1 = th.comments[0];
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'reply', id: th.id, parentId: r1.id, text: 'Nested reply' });
    assert.equal(th.comments[1].parentId, r1.id);
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'vote', id: th.id, vote: -1 });
    assert.equal(PI.getVote(m.appState.alice, th.id), -1);
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'vote', id: th.id, vote: 0 });
    assert.equal(PI.getVote(m.appState.alice, th.id), 0);

    // Check forum aiReply prompt does not leak alice for anon-only thread.
    th.comments = [r1];
    let seenPrompt = '';
    stCtx.generateRaw = async arg => { seenPrompt = typeof arg === 'string' ? arg : JSON.stringify(arg); return JSON.stringify({ comments: [{ by: 'dockhand', text: 'Same here' }] }); };
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'aiReply', id: th.id });
    assert.ok(!seenPrompt.toLowerCase().includes('alice'));
    assert.equal(th.comments.length, 2);
});

test('P6B.1: Jobs (status flow, deadline->Calendar, idempotent wallet hook), Browser (local search, incognito), Work, Notes, Calendar', async () => {
    const { m, s } = resetEnv();

    // Jobs + wallet payout hook idempotency.
    const payouts = [];
    const unreg = IDX.registerWalletPayoutHook(p => { payouts.push(p); return { ok: true }; });
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'accepted', title: 'Inspect Pier', deadline: '2026-06-18', payout: '$250' });
    assert.ok(m.appState.alice.jobs.j1.calId);
    assert.ok(m.appSchedule.some(x => x.appId === 'jobs' && x.date === '2026-06-18' && x.status === 'booked'));
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'paid' });
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'paid' });
    assert.equal(payouts.length, 1, 'payout hook must be idempotent on paidAt');
    assert.equal(payouts[0].amount, 250);
    unreg();

    // Browser: 0-token searchLocalWeb is fail-closed on secrets/hidden/unmapped lore/premise.
    m.publicFeeds.news = [{ id: 'n1', title: 'Ferry Schedule Updated', body: 'New morning ferry.' }, { id: 'n2', title: 'Secret Vespera', body: 'Ferry leak' }];
    m.worldSheet = { sections: { places: { text: 'Pier 9 ferry terminal', hidden: false, uses: ['search'] }, offlimits: { text: 'Ferry bomb secret', hidden: true, uses: ['search'] } } };
    m.loreMap = {
        'W::1': { knowers: ['public'] },
        'W::2': { knowers: ['alice'] },
        'W::3': { knowers: ['bob'] },
        'W::4': { knowers: ['narrator'] },
    };
    IDX.state.activeLore = [
        { world: 'W', uid: 1, comment: 'Public Ferry Lore', content: 'The ferry runs hourly.' },
        { world: 'W', uid: 2, comment: 'Alice Ferry Note', content: 'Alice knows the ferry code.' },
        { world: 'W', uid: 3, comment: 'Bob Only Ferry', content: 'Bob secret ferry.' },
        { world: 'W', uid: 4, comment: 'Narrator Ferry', content: 'GM only ferry.' },
        { world: 'W', uid: 5, comment: 'Unmapped Ferry', content: 'Unmapped GM ferry.' },
    ];
    const hits = IDX.searchLocalWeb('alice', 'ferry');
    const titles = hits.map(h => h.title);
    assert.ok(titles.includes('Ferry Schedule Updated'));
    assert.ok(titles.includes('Civic Transit'));
    assert.ok(titles.includes('Public Ferry Lore'));
    assert.ok(titles.includes('Alice Ferry Note'));
    assert.ok(!titles.includes('Secret Vespera'));
    assert.ok(!titles.includes('Bob Only Ferry'));
    assert.ok(!titles.includes('Narrator Ferry'));
    assert.ok(!titles.includes('Unmapped Ferry'));
    assert.ok(!JSON.stringify(hits).includes('Ferry bomb secret'));
    assert.ok(!JSON.stringify(hits).includes('PRIVATE_ENTITY_BIO'));
    assert.ok(!JSON.stringify(hits).includes('.jp'));

    // Incognito writes no history.
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'incognito', on: true });
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'search', q: 'ferry' });
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'open', id: hits[0].id });
    assert.equal(m.appState.alice.browser.history.length, 0);
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'incognito', on: false });
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'search', q: 'ferry' });
    assert.equal(m.appState.alice.browser.history.length, 1);
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'bookmark', title: 'Ferry', url: hits[0].url });
    assert.equal(m.appState.alice.browser.bookmarks.length, 1);
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'clearHistory' });
    assert.equal(m.appState.alice.browser.history.length, 0);

    // Work: real KPIs (null / '—' when empty), POV-safe directory.
    const wk0 = IDX.getPopoutAppContext('alice').workModel;
    assert.equal(wk0.kpis.openTasks, null);
    assert.equal(wk0.kpis.display.openTasks, '—');
    assert.equal(wk0.kpis.display.clearance, '—');
    assert.deepEqual(wk0.directory.map(d => d.id), ['bob']);
    await sendPhx({ phx: 'work', owner: 'alice', op: 'signIn' });
    await sendPhx({ phx: 'work', owner: 'alice', op: 'addTask', title: 'Check gauges' });
    assert.equal(IDX.getPopoutAppContext('alice').workModel.kpis.openTasks, 1);

    // Notes: legacy second-edit does NOT duplicate; locked note PIN & body never leak; excluded from widget & search.
    IDX.state.memory.phone('alice').feeds.notes = [{ title: 'Old', body: 'v1' }];
    const lk = PI.legacyNoteKey({ title: 'Old', body: 'v1' });
    await sendPhx({ phx: 'note', owner: 'alice', app: 'notes', key: lk, title: 'Old', body: 'v2' });
    await sendPhx({ phx: 'note', owner: 'alice', app: 'notes', key: lk, title: 'Old', body: 'v3' });
    assert.equal(m.appState.alice.notes.items.length, 1);
    assert.equal(m.appState.alice.notes.items[0].body, 'v3');

    await sendPhx({ phx: 'note', owner: 'alice', op: 'save', title: 'Vault', body: 'TOP_SECRET_BODY', locked: true, pin: '7391', pinned: true, checklist: [{ id: 'c1', text: 'item', done: false }] });
    const lockedId = m.appState.alice.notes.items.find(n => n.title === 'Vault').id;
    const nCtx = IDX.getPopoutAppContext('alice');
    const nStr = JSON.stringify(nCtx);
    assert.ok(!nStr.includes('7391'), 'PIN must never appear in popout context');
    assert.ok(!nStr.includes('TOP_SECRET_BODY'), 'locked note body omitted until unlocked');
    const wHtml = PSH.renderHomeWidgets({ widgets: ['pinned-note'], owner: { id: 'alice' }, extraFeeds: nCtx.extraFeeds, allApps: [{ id: 'notes', type: 'notes' }] });
    assert.ok(!wHtml.includes('Vault'));
    const sIdx = PSH.buildSearchIndex({ ownerId: 'alice', extraFeeds: { notes: [...nCtx.extraFeeds.notes, { title: 'GoneNote', body: 'bye', deleted: true }] } });
    assert.ok(!sIdx.some(x => x.title === 'Vault' || x.title === 'GoneNote'));

    // Wrong PIN fails; right PIN unlocks body while still omitting PIN.
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: lockedId, pin: '0000' });
    assert.equal(IDX.getPopoutAppContext('alice').notesModel.items.find(n => n.id === lockedId).body, '');
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: lockedId, pin: '7391' });
    const uCtx = IDX.getPopoutAppContext('alice');
    assert.equal(uCtx.notesModel.items.find(n => n.id === lockedId).body, 'TOP_SECRET_BODY');
    assert.ok(!JSON.stringify(uCtx).includes('7391'));

    // Delete -> Recently Deleted -> restore -> delete -> purge (PIN required once delete clears unlock).
    await sendPhx({ phx: 'note', owner: 'alice', op: 'delete', id: lockedId });
    assert.equal(m.appState.alice.notes.deleted.length, 1);
    await sendPhx({ phx: 'note', owner: 'alice', op: 'restore', id: lockedId });
    assert.equal(m.appState.alice.notes.deleted.length, 1, 'restore of locked note requires PIN');
    await sendPhx({ phx: 'note', owner: 'alice', op: 'restore', id: lockedId, currentPin: '7391' });
    assert.equal(m.appState.alice.notes.deleted.length, 0);
    await sendPhx({ phx: 'note', owner: 'alice', op: 'delete', id: lockedId });
    assert.equal(m.appState.alice.notes.deleted.length, 0, 'delete of locked note requires PIN');
    await sendPhx({ phx: 'note', owner: 'alice', op: 'delete', id: lockedId, currentPin: '7391' });
    assert.equal(m.appState.alice.notes.deleted.length, 1);
    await sendPhx({ phx: 'note', owner: 'alice', op: 'purge', id: lockedId });
    assert.equal(m.appState.alice.notes.deleted.length, 1, 'purge of locked note requires PIN');
    await sendPhx({ phx: 'note', owner: 'alice', op: 'purge', id: lockedId, currentPin: '7391' });
    assert.equal(m.appState.alice.notes.deleted.length, 0);

    // Calendar: always installed even when mode === 'off'; onAppSchedule + merged birthdays/weather.
    s.feeds.schedule.calendar.mode = 'off';
    assert.ok(IDX.buildStory().apps.some(a => a.type === 'calendar'));
    IDX.runWeather(true, { silent: true });
    await sendPhx({ phx: 'calendar', owner: 'alice', op: 'create', title: 'Dentist', date: '2026-06-16', time: '09:30' });
    const calItems = IDX.getPopoutAppContext('alice').calendarItems;
    assert.ok(calItems.some(x => x.title === 'Dentist' && x.weatherIcon));
    assert.ok(calItems.some(x => x.layer === 'birthdays' && x.date === '2026-06-20'));
});

test('P6B.1: Weather (0-token, hemisphere, multiDayStorms, night, hourly/sun/moon/wind/advisories, genre/custom, pin/clear, areas)', async () => {
    const { m, s } = resetEnv();
    // Hemisphere flips seasons & temperatures.
    assert.equal(WX.seasonOf('2026-07-15', 'north'), 'summer');
    assert.equal(WX.seasonOf('2026-07-15', 'south'), 'winter');
    const wn = WX.updateWeather({}, '2026-07-15', { climate: 'continental', hemisphere: 'north', seed: 's1' });
    const ws = WX.updateWeather({}, '2026-07-15', { climate: 'continental', hemisphere: 'south', seed: 's1' });
    assert.ok(wn.days['2026-07-15'].hi > ws.days['2026-07-15'].hi + 20);

    // Default forbids consecutive bad-weather days; multiDayStorms allows them (capped).
    let hadConsecOff = false, hadConsecOn = false;
    for (let i = 0; i < 20; i++) {
        const wOff = WX.updateWeather({}, '2026-07-15', { climate: 'tropical', seed: 'k' + i, multiDayStorms: false });
        const dOff = Object.keys(wOff.days).sort().map(d => !!WX.CONDS[wOff.days[d].cond]?.bad);
        if (dOff.some((v, idx) => v && dOff[idx - 1])) hadConsecOff = true;
        const wOn = WX.updateWeather({}, '2026-07-15', { climate: 'tropical', seed: 'k' + i, multiDayStorms: true });
        const dOn = Object.keys(wOn.days).sort().map(d => !!WX.CONDS[wOn.days[d].cond]?.bad);
        if (dOn.some((v, idx) => v && dOn[idx - 1])) hadConsecOn = true;
    }
    assert.equal(hadConsecOff, false);
    assert.equal(hadConsecOn, true);

    // Night-sky, genre & custom conditions, pin/clear (src: 'user' preserved against DES).
    assert.equal(WX.isNight('23:30', { date: '2026-06-15' }), true);
    assert.equal(WX.isNight('13:00', { date: '2026-06-15' }), false);
    assert.equal(WX.condMeta('sunny', { night: true }).icon, '🌙');
    assert.equal(WX.parseCond('sudden acid rain'), 'acid_rain');

    IDX.setWeatherCustomConditions([{ id: 'ember_fall', label: 'Ember fall', icon: '🔥', bad: true, severe: 'warning', advisory: 'Watch for sparks.' }, { id: 'valueOf', label: 'Nope' }]);
    assert.deepEqual(m.weather.customConditions.map(c => c.id), ['ember_fall']);
    IDX.setWeatherDay('2026-06-15', { cond: 'ember_fall', hi: 30, lo: 20, units: 'C' });
    assert.equal(m.weather.days['2026-06-15'].src, 'user');
    WX.updateWeather(m.weather, '2026-06-15', { des: { weather: 'sunny', temperature: '10C' } });
    assert.equal(m.weather.days['2026-06-15'].cond, 'ember_fall', 'DES must not overwrite src:user');

    // In-app unit/area toggle + full model + phone-shell widget.
    await sendPhx({ phx: 'weather', owner: 'alice', op: 'setUnit', unit: 'F' });
    await sendPhx({ phx: 'weather', owner: 'alice', op: 'setArea', area: 'South Coast' });
    const wm = IDX.getWeatherModel({ ownerId: 'alice' });
    assert.equal(wm.units, 'F');
    assert.equal(wm.hourly.length, 24);
    assert.ok(wm.sun.sunrise && wm.sun.sunset && wm.moon.label && wm.wind.mph >= 0 && wm.feelsLike != null);
    assert.ok(wm.advisories.some(a => a.text.includes('sparks')));
    assert.ok(!wm.areas.includes('SecretVaultArea'));
    const wHtml = PSH.renderHomeWidgets({ widgets: ['clock-weather'], story: { weather: wm }, allApps: [{ id: 'weather', type: 'weather' }] });
    assert.ok(wHtml.includes('Ember fall') && wHtml.includes('🔥'));
    // Prototype-key cond in widget is safe.
    const badHtml = PSH.renderHomeWidgets({ widgets: ['clock-weather'], story: { weather: { units: 'C', week: [{ today: true, cond: 'toString', hi: 68 }] } } });
    assert.ok(!badHtml.includes('function'));

    assert.equal(IDX.clearWeatherDay('2026-06-15'), true);
    assert.equal(m.weather.days['2026-06-15'].src, 'model');
    assert.equal(s.weather.multiDayStorms, false);
});

test('P6B.1: Photos (dedupe, albums, EXIF, hide/delete, photoview), media.js it.named, Camera (6 modes, uploadPhoto), refreshfeed & phxBusy', async () => {
    const { m, s } = resetEnv();
    m.events.push(EV.newEvent({ id: 'ev_fest', name: 'Harbor Festival' }));
    seedMediaItem({ id: 'pic-a', assetId: 'img_aaaa1111', owner: 'alice', desc: 'Pier sunset', subjects: ['bob', 'ghost'], eventIds: ['ev_fest'], narrativeNote: 'SECRET_NARRATIVE_NOTE' });
    IDX.state.memory.phone('alice').feeds.gallery = [{ img: 'pic-a', caption: 'Pier sunset' }, { img: 'PIC-A', caption: 'dup' }];

    const roll = IDX.photoRoll('alice');
    assert.equal(roll.filter(p => p.id === 'pic-a').length, 1, 'feeds.gallery must be deduped');
    assert.ok(!JSON.stringify(roll).includes('SECRET_NARRATIVE_NOTE'));
    assert.deepEqual(roll[0].people.map(p => p.id), ['bob'], 'hidden mystery excluded from People album');
    assert.deepEqual(roll[0].events.map(e => e.label), ['Harbor Festival']);

    await sendPhx({ phx: 'photo', owner: 'alice', op: 'favorite', id: 'pic-a', on: true });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'editCaption', id: 'pic-a', caption: 'Golden hour' });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'setWallpaper', id: 'pic-a', slot: 'both' });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'setAvatar', id: 'pic-a' });
    assert.ok(m.cast.alice.bgDay && m.cast.alice.bgNight && m.cast.alice.avatar);
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'hide', id: 'pic-a' });
    assert.equal(IDX.photoRoll('alice').length, 0);
    const allRoll = IDX.photoRoll('alice', { includeHidden: true, includeDeleted: true });
    assert.equal(allRoll.length, 1);
    assert.equal(PSH.buildSearchIndex({ ownerId: 'alice', photoRoll: allRoll }).length, 0, 'hidden photo excluded from search');
    const pfHtml = PSH.renderHomeWidgets({ widgets: ['photo-frame'], owner: { id: 'alice' }, photoRoll: allRoll, photoUrl: () => '/user/images/x.png' });
    assert.ok(pfHtml.includes('No visible photos'));

    await sendPhx({ phx: 'photoview', owner: 'alice', id: 'pic-a' });
    assert.ok(!(m.acts || []).some(a => a.what === 'photo' && a.op === 'view' && a.target === 'pic-a'), 'hidden photo view blocked until unlocked');
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unlockHidden' });
    await sendPhx({ phx: 'photoview', owner: 'alice', id: 'pic-a' });
    assert.ok(m.acts.some(a => a.what === 'photo' && a.op === 'view' && a.target === 'pic-a'));

    // media.js it.named fix: owner-prefixed (library & folder), unprefixed, mismatched owner, changed desc, and needsDesc.
    const lib = new MediaLibrary();
    lib.chatId = 'c1'; lib.chatKey = 'c1';
    lib.cast = [{ id: 'alice', name: 'Alice', handle: 'alice' }];
    lib.castIds = new Set(['alice']);
    lib.store = {
        items: {
            '/u/2.png': { owner: 'alice', kind: 'photo', desc: 'coffee' },
            '/u/5.png': { owner: 'alice', kind: 'photo', desc: 'tea' },
            '/u/6.png': { owner: 'alice', kind: 'photo', desc: 'coffee' },
        },
        files: {}, redirects: {}, tidied: {},
    };
    lib.raw = [
        { src: 'phonesim', folder: LIB_FOLDER, file: 'alice__SOCIAL__alice-coffee.png', url: '/u/1.png' },
        { src: 'folder', folder: 'misc', file: 'alice__SOCIAL__alice-coffee.png', url: '/u/2.png' },
        { src: 'folder', folder: 'misc', file: 'SOCIAL__alice-coffee.png', url: '/u/3.png' },
        { src: 'folder', folder: 'misc', file: 'SOCIAL__alice.png', url: '/u/4.png' },
        { src: 'folder', folder: 'misc', file: 'SOCIAL__alice-coffee.png', url: '/u/5.png' },
        { src: 'folder', folder: 'misc', file: 'bob__SOCIAL__alice-coffee.png', url: '/u/6.png' },
        { src: 'phonesim', folder: LIB_FOLDER, file: 'shared__photo__item__12345678.png', url: '/u/7.png' },
    ];
    lib.rebuild();
    assert.equal(lib.byKey.get('/u/1.png').named, true);
    assert.equal(lib.byKey.get('/u/2.png').named, true);
    assert.equal(lib.byKey.get('/u/3.png').named, true);
    assert.equal(lib.byKey.get('/u/4.png').needsDesc, true);
    assert.equal(lib.byKey.get('/u/4.png').named, false);
    assert.equal(lib.byKey.get('/u/5.png').named, false);
    assert.equal(lib.byKey.get('/u/6.png').named, false);
    assert.equal(lib.byKey.get('/u/7.png').needsDesc, true);
    assert.equal(lib.byKey.get('/u/7.png').named, false);

    // Camera: 6 prompt-shaping modes + uploadPhoto raster/SVG/dotless-stem validation.
    for (const mode of PI.CAMERA_MODES) {
        const sh = PI.shapeCameraPrompt({ name: 'Alice', mode, hint: 'dock' });
        assert.equal(sh.mode, mode);
        assert.ok(sh.request.includes(mode.toUpperCase()));
    }
    assert.equal(PI.shapeCameraPrompt({ mode: 'selfie' }).facing, 'front');
    assert.equal(PI.sanitizeUploadStem('my.evil..file.name.png').includes('.'), false);
    const svgRes = await IDX.uploadPhoto('alice', { name: 'bad.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' });
    assert.equal(svgRes.ok, false);
    const fakePng = await IDX.uploadPhoto('alice', { name: 'fake.png', dataUrl: 'data:image/png;base64,' + Buffer.from('<svg></svg>').toString('base64') });
    assert.equal(fakePng.ok, false);
    const dec = PI.decodeRasterDataUrl(TINY_PNG_DATA_URL);
    assert.equal(dec.ok, true);
    assert.equal(dec.mime, 'image/png');

    // uploadPhoto via mocked host verifies 0-token & dotless stem passed to uploadPicture.
    let capturedUpload = null;
    const upRes = await PAA.uploadPhotoWith({
        state: IDX.state, mem: () => m, S: () => s, E: () => (IDX.state.engine || IDX.rebuildEngine()), nameOf: id => id,
        postToPop: msg => posted.push(msg), redactSecrets: x => x, isPopoutOpen: () => false,
        saveMemory: () => {}, rebuildEngine: () => {}, refreshPopout: () => {},
        uploadPicture: async (file, opts) => { capturedUpload = { file, opts }; return 'up-key-1'; },
    }, 'alice', { name: 'a.b.c.png', dataUrl: TINY_PNG_DATA_URL, caption: 'Uploaded', mode: 'scan' });
    assert.equal(upRes.ok, true);
    assert.ok(!capturedUpload.opts.name.includes('.'));
    assert.ok(posted.some(x => x.phxShot && x.phxShot.ok && x.phxShot.mode === 'scan'));

    // refreshfeed extends to calendar/jobs/mail/work & clears phxBusy on error with escapeHtml + redacted secrets.
    s.ai.customKey = 'sk-SUPERSECRET123456';
    stCtx.generateRaw = async () => { throw new Error('boom sk-SUPERSECRET123456'); };
    posted.length = 0;
    await sendPhx({ phx: 'refreshfeed', owner: 'alice', kind: 'mail', app: 'mail' });
    const busyMail = posted.find(x => x.phxBusy === false && x.kind === 'refreshfeed');
    assert.ok(busyMail && busyMail.ok === false);
    assert.ok(!busyMail.error.includes('sk-SUPERSECRET123456'));
    const errToast = toastOpts.filter(t => t.level === 'error').at(-1);
    assert.equal(errToast.opts?.escapeHtml, true);

    stCtx.generateRaw = async () => JSON.stringify({ items: [{ date: '2026-06-22', title: 'Solstice Fair', body: 'Music', kind: 'local' }] });
    s.feeds.schedule.calendar.mode = 'off';
    const addedCal = await IDX.refreshSharedFeed('calendar', { manual: true });
    assert.equal(addedCal, 1, 'Calendar Run now works even when mode === off');
});

test('P6B.1: preset-default neutralization & 3 upgraded App Kits', async () => {
    const { m } = resetEnv();
    // preset-default.js
    const jobsApp = DEFAULT_LIBRARY.apps.find(a => a.id === 'jobs');
    assert.equal(jobsApp.icon, '💼');
    for (const pool of ['partner', 'ex', 'crush', 'enemy']) {
        assert.ok(Array.isArray(DEFAULT_LIBRARY.flavor[pool]) && DEFAULT_LIBRARY.flavor[pool].length >= 3, `missing flavor pool ${pool}`);
    }
    const flavorStr = JSON.stringify(DEFAULT_LIBRARY.flavor).toLowerCase();
    for (const bleed of ['tch.', 'rice cooker', 'karaoke', 'training was brutal', 'the assignment', 'briefing at 0900']) {
        assert.ok(!flavorStr.includes(bleed), `unexpected flavor bleed: ${bleed}`);
    }
    assert.deepEqual(DEFAULT_LIBRARY.emojiBank.happy, [...PT.EMOJI_BANKS.modern.happy]);
    assert.ok(Object.values(DEFAULT_LIBRARY.emojiTriggers).every(k => Array.isArray(DEFAULT_LIBRARY.emojiBank[k])));
    assert.ok(DEFAULT_LIBRARY.txtt.typingMs > 0 && DEFAULT_LIBRARY.txtt.typingMs <= 5000);

    // 3 App Kits: valid JS syntax, zero scanAppWarnings, no plaintext passphrase, expected features.
    const fk = KITS.kitCode('forum', { preset: 'darknet', passphrase: 'open-sesame-secret' });
    const gk = KITS.kitCode('game', { variant: 'cipher' });
    const sk = KITS.kitCode('shop', { currency: '$', delivery: '20 min' });
    for (const [name, kit] of [['forum', fk], ['game', gk], ['shop', sk]]) {
        assert.doesNotThrow(() => new vm.Script(kit.js), `${name} kit JS must compile`);
        assert.deepEqual(AP.scanAppWarnings(kit), [], `${name} kit must produce zero scanAppWarnings`);
        assert.ok(!/\bon[a-z]+\s*=/i.test(kit.html + kit.js), `${name} kit must avoid inline on*= handlers`);
    }
    assert.ok(!fk.js.includes('open-sesame-secret'), 'forum kit must hash passphrase');
    assert.ok(fk.js.includes('Start thread') && fk.js.includes('D.boards'));
    assert.ok(gk.js.includes('Tap Rush') && gk.js.includes('Cipher') && gk.js.includes('Dice Duel'));
    assert.ok(sk.js.includes('data-cat=') && sk.js.includes('PHX.images') && sk.js.includes('PHX.wallet') && sk.js.includes('data-adv='));

    // sanitizeKitAppsForRender strips plaintext passphrases.
    const san = PAA.sanitizeKitAppsForRender({
        customApps: [{ id: 'x-club', kit: 'forum', levers: { passphrase: 'pw1' }, data: { boards: [{ id: 'b1', passphrase: 'pw2' }] } }],
    });
    assert.ok(!JSON.stringify(san).includes('pw1') && !JSON.stringify(san).includes('pw2'));
    assert.ok(san.customApps[0].data.boards[0].passHash);

    // onKitAction extensions: anon forum post, game variant score, shop order status progression.
    m.appProfiles['x-club'] = { id: 'x-club', label: 'Club', kit: 'forum', levers: { allowAnon: true }, data: KITS.kitDefaults('forum') };
    m.appProfiles['x-arc'] = { id: 'x-arc', label: 'Arcade', kit: 'game', data: KITS.kitDefaults('game') };
    m.appProfiles['x-mart'] = { id: 'x-mart', label: 'Mart', kit: 'shop', data: KITS.kitDefaults('shop') };
    await sendPhx({ phx: 'app', appId: 'x-club', kind: 'post', data: { board: 'general', thread: 't1', title: 'Whisper', text: 'psst', newThread: true, anonHandle: 'shade', tags: ['intel'], pinned: true } });
    const kt = m.appProfiles['x-club'].data.boards[0].threads[0];
    assert.equal(kt.by, 'shade');
    assert.equal(kt.anon, true);
    assert.deepEqual(kt.tags, ['intel']);
    assert.equal(kt.pinned, true);
    assert.ok(!JSON.stringify(kt).includes('alice'));

    await sendPhx({ phx: 'app', appId: 'x-arc', kind: 'score', data: { score: 240, game: 'cipher' } });
    assert.equal(m.appProfiles['x-arc'].data.scores[0].game, 'cipher');

    await sendPhx({ phx: 'app', appId: 'x-mart', kind: 'order', data: { id: 'ord_1', items: [{ name: 'Tea', n: 1, price: 4 }], total: 4, status: 'placed', paidVia: 'wallet' } });
    assert.equal(m.inventory.alice.length, 1);
    await sendPhx({ phx: 'app', appId: 'x-mart', kind: 'order', data: { op: 'status', orderId: 'ord_1', status: 'delivered' } });
    assert.equal(m.appProfiles['x-mart'].data.orders[0].status, 'delivered');
    assert.equal(m.inventory.alice.length, 1, 'status update must not duplicate inventory');
});

test('P6B.1: edge cases — chatEpoch guard, takePhoto askImage/paintMedia, callStart cleanup, photo lifecycle, spoiler guards', async () => {
    const { m, s } = resetEnv();

    // chatEpoch mid-await guard prevents stale AI mutation after chat switch.
    m.publicFeeds.forum = [{ id: 'ft_ep', community: 'docks', title: 'Tide', body: 'High tide', by: 'bob', comments: [] }];
    stCtx.generateRaw = async () => {
        IDX.state.chatEpoch += 1;
        return JSON.stringify({ comments: [{ by: 'stale', text: 'Should not land' }] });
    };
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'aiReply', id: 'ft_ep' });
    assert.equal(m.publicFeeds.forum[0].comments.length, 0);

    // takePhotoWith: askImage cancel & custom prompt -> paintMedia + phxShot/phxBusy.
    s.images.enabled = true;
    s.images.backend = 'sd';
    s.images.approval = 'ask';
    const shotKey = '/user/images/PhoneSim_chat_x/shot1.png';
    seedMediaItem({ id: 'shot1', key: shotKey, url: shotKey, assetId: 'img_shot0001', owner: 'alice', desc: 'Selfie at pier' });
    IDX.state.media.store.items[shotKey] = { share: 'private' };
    let painted = null; let created = 0;
    const mkCamHost = askResult => ({
        state: IDX.state, mem: () => m, S: () => s,
        E: () => (IDX.state.engine || IDX.rebuildEngine()),
        nameOf: id => id, currentLocation: () => 'Harbor Pier',
        postToPop: msg => posted.push(msg), redactSecrets: x => x,
        isPopoutOpen: () => false, saveMemory: () => {}, queueStory: () => null,
        rebuildEngine: () => {}, refreshPopout: () => {},
        askImage: async () => askResult,
        paintMedia: async (j, o) => { painted = { j, o }; return shotKey; },
        createMedia: async () => { created += 1; return shotKey; },
    });
    posted.length = 0;
    assert.equal(await PAA.takePhotoWith(mkCamHost({ go: false }), 'alice', 'pier', { mode: 'selfie', id: 's1' }), null);
    assert.equal(created, 0);
    assert.equal(painted, null);
    assert.ok(posted.some(x => x.phxShot && x.phxShot.ok === false && x.phxShot.error === 'Cancelled.'));
    assert.ok(posted.some(x => x.phxBusy === false && x.kind === 'snap' && x.id === 's1' && x.ok === false));

    posted.length = 0;
    const shotId = await PAA.takePhotoWith(mkCamHost({ go: true, prompt: 'warm sunset selfie' }), 'alice', 'pier', { mode: 'selfie', id: 's2' });
    assert.equal(shotId, 'shot1');
    assert.equal(created, 0);
    assert.equal(painted.j.prompt, 'warm sunset selfie');
    assert.ok(painted.o.meta.tags.includes('cam:selfie') && painted.o.meta.tags.includes('facing:front'));
    assert.ok(posted.some(x => x.phxShot && x.phxShot.ok === true && x.phxShot.id === 'shot1'));
    assert.ok(posted.some(x => x.phxBusy === false && x.kind === 'snap' && x.id === 's2' && x.ok === true));

    // callStart error & spoiler-blocked opening line clean up state.liveCalls.
    s.ai.calls = true;
    stCtx.generateRaw = async () => { throw new Error('line dropped'); };
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callStart', cid: 'bob' });
    assert.equal(IDX.state.liveCalls?.alice, undefined);
    stCtx.generateRaw = async () => JSON.stringify({ answered: true, line: 'Did you hear OBSIDIAN_ARC_PREMISE_999?' });
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callStart', cid: 'bob' });
    assert.equal(IDX.state.liveCalls?.alice, undefined);
    assert.ok(posted.some(x => x.phxCall && x.ended === true && x.error));

    // Photo unhide / delete / restore / purge lifecycle.
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'hide', id: 'shot1' });
    assert.equal(IDX.photoRoll('alice').some(p => p.id === 'shot1'), false);
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unhide', id: 'shot1' });
    assert.equal(IDX.photoRoll('alice').some(p => p.id === 'shot1'), true);
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'delete', id: 'shot1' });
    assert.equal(IDX.photoRoll('alice').some(p => p.id === 'shot1'), false);
    assert.equal(IDX.getPopoutAppContext('alice').photoAlbums.deleted.some(p => p.id === 'shot1'), true);
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'restore', id: 'shot1' });
    assert.equal(IDX.photoRoll('alice').some(p => p.id === 'shot1'), true);
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'delete', id: 'shot1' });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'purge', id: 'shot1' });
    assert.equal(IDX.photoRoll('alice', { includeHidden: true, includeDeleted: true }).some(p => p.id === 'shot1'), false);

    // Spoiler guards on share d.note and contact savedAs.
    posted.length = 0;
    await sendPhx({ phx: 'share', owner: 'alice', target: 'social', note: 'OBSIDIAN_ARC_PREMISE_999', item: { kind: 'news', id: 'n1', title: 'Safe headline', body: 'Safe body' } });
    assert.ok(posted.some(x => x.phxShare && x.phxShare.ok === false));
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'update', cid: 'bob', patch: { savedAs: 'OBSIDIAN_ARC_PREMISE_999' } });
    assert.notEqual(m.appState.alice?.contacts?.bob?.savedAs, 'OBSIDIAN_ARC_PREMISE_999');
    assert.notEqual(m.cast.alice.nick?.bob, 'OBSIDIAN_ARC_PREMISE_999');
    assert.ok(IDX.getPopoutAppContext('alice').contactsModel.items.some(c => c.id === 'bob'));
});

test('P6B.1A T1: lifecycle merges, caps, rewrite/prune/reset, BAD_KEYS, import/hydrate, normalization & isMeaningfulMemory', () => {
    // mergeOwnerAppState keep-over-drop at caps, jobs.paidAt + paidJobs earliest, notes/photos non-resurrection.
    const dropLikes = {};
    const keepLikes = {};
    for (let i = 0; i < PI.STORE_CAPS.scoped; i++) dropLikes[`social:d${i}`] = true;
    for (let i = 0; i < PI.STORE_CAPS.scoped; i++) keepLikes[`social:k${i}`] = true;
    const dropPinned = Array.from({ length: PI.STORE_CAPS.pinnedPosts }, (_, i) => `social:dp${i}`);
    const keepPinned = Array.from({ length: PI.STORE_CAPS.pinnedPosts }, (_, i) => `social:kp${i}`);
    const dropTabs = Array.from({ length: PI.STORE_CAPS.tabs }, (_, i) => ({ id: `dt${i}`, title: `D${i}`, url: `https://d${i}.net` }));
    const keepTabs = Array.from({ length: PI.STORE_CAPS.tabs }, (_, i) => ({ id: `kt${i}`, title: `K${i}`, url: `https://k${i}.net` }));
    const dropRx = Array.from({ length: PI.STORE_CAPS.reactionsPerMsg }, (_, i) => ({ emoji: '👎', by: `du${i}` }));
    const keepRx = Array.from({ length: PI.STORE_CAPS.reactionsPerMsg }, (_, i) => ({ emoji: '👍', by: `ku${i}` }));

    const merged = PI.mergeOwnerAppState({
        likes: keepLikes,
        pinnedPosts: keepPinned,
        browser: { tabs: keepTabs },
        reactions: { 'G:lab|m1': keepRx },
        jobs: {
            j1: { id: 'j1', status: 'done', paidAt: null, title: 'KeepJ1' },
            j2: { id: 'j2', status: 'paid', paidAt: 500, title: 'KeepJ2' },
        },
        paidJobs: { j1: 900, j3: 300 },
        notes: {
            items: [{ id: 'nk', title: 'Keep', body: 'ok' }],
            deleted: [{ id: 'ndel', title: 'Gone', body: 'x', deletedAt: 10 }],
            purged: ['npurge'],
        },
        photos: {
            favorites: ['pk'],
            deleted: [{ id: 'pdel', deletedAt: 20 }],
            purged: ['ppurge'],
        },
    }, {
        likes: dropLikes,
        pinnedPosts: dropPinned,
        browser: { tabs: dropTabs },
        reactions: { 'G:lab|m1': dropRx },
        jobs: {
            j1: { id: 'j1', status: 'paid', paidAt: 250, paidVia: 'wallet', payoutCredited: true, title: 'DropJ1' },
            j2: { id: 'j2', status: 'paid', paidAt: 100, title: 'DropJ2' },
        },
        paidJobs: { j1: 200, j4: 400 },
        notes: {
            items: [
                { id: 'ndel', title: 'Zombie', body: 'no' },
                { id: 'npurge', title: 'Zombie2', body: 'no' },
                { id: 'nd', title: 'DropAlive', body: 'yes' },
            ],
            deleted: [{ id: 'npurge', title: 'ZombieDel', body: 'no', deletedAt: 5 }],
        },
        photos: {
            favorites: ['ppurge', 'pd'],
            hidden: ['ppurge'],
            deleted: [{ id: 'ppurge', deletedAt: 5 }],
            captions: { ppurge: 'nope', pd: 'ok' },
        },
    });
    assert.equal(Object.keys(merged.likes).length, PI.STORE_CAPS.scoped);
    assert.equal(merged.likes['social:k0'], true);
    assert.equal(merged.likes['social:d0'], undefined);
    assert.equal(merged.pinnedPosts[0], 'social:kp0');
    assert.ok(!merged.pinnedPosts.includes('social:dp0'));
    assert.deepEqual(merged.browser.tabs.map(t => t.id), keepTabs.map(t => t.id));
    assert.equal(merged.reactions['G:lab|m1'].length, PI.STORE_CAPS.reactionsPerMsg);
    assert.ok(merged.reactions['G:lab|m1'].every(r => r.by.startsWith('ku')));
    assert.equal(merged.jobs.j1.paidAt, 250);
    assert.equal(merged.jobs.j1.title, 'KeepJ1');
    assert.equal(merged.jobs.j2.paidAt, 500);
    assert.equal(merged.paidJobs.j1, 200, 'earliest paidJobs timestamp preserved');
    assert.equal(merged.paidJobs.j3, 300);
    assert.equal(merged.paidJobs.j4, 400);
    assert.deepEqual(merged.notes.items.map(n => n.id).sort(), ['nd', 'nk']);
    assert.ok(!merged.notes.deleted.some(n => n.id === 'npurge'));
    assert.ok(!merged.photos.favorites.includes('ppurge'));
    assert.ok(!merged.photos.hidden.includes('ppurge'));
    assert.ok(!merged.photos.deleted.some(d => d.id === 'ppurge'));
    assert.equal(merged.photos.captions.ppurge, undefined);
    assert.equal(merged.photos.captions.pd, 'ok');

    // rewriteCharId merge (bob -> alice): self-refs dropped, chats draft keeps ck===nk, anon preserved,
    // mail.unsubscribed, browser entity refId, hotlines eventId/setFlag, m.acts target, swTrig target,
    // it.fromId, messageReactionKey u:<who>: + '|' escaping, and notes feed resync.
    const { m } = resetEnv();
    const stA = PI.ensureOwnerAppState(m, 'alice');
    const stB = PI.ensureOwnerAppState(m, 'bob');
    const stC = PI.ensureOwnerAppState(m, 'carol');
    stA.follows['social:bob'] = true;
    stA.mutedAuthors = ['bob'];
    stA.chats['D:alice+bob'] = { pinned: true, muted: false, archived: false, draft: 'self' };
    stA.mail.unsubscribed = ['app-news-bob-digest'];
    stA.browser.bookmarks.push({ id: 'be1', title: 'Bob', url: 'https://bob.net/', kind: 'entity', refId: 'bob', at: 1 });
    stA.notes.items.push(PI.normalizeNote({ id: 'na1', title: 'AliceNote', body: 'a' }));
    stB.notes.items.push(PI.normalizeNote({ id: 'nb1', title: 'BobNote', body: 'b' }));
    m.phones.alice = { apps: [], feeds: { notes: [{ id: 'na1', title: 'AliceNote', body: 'a' }] }, appState: {} };
    // Put D:alice+carol BEFORE D:bob+carol so a naive loop would overwrite keep with drop.
    stC.chats['D:alice+carol'] = { pinned: false, muted: false, archived: false, draft: 'KEEP_DRAFT' };
    stC.chats['D:bob+carol'] = { pinned: true, muted: false, archived: false, draft: 'DROP_DRAFT' };
    const rkPipe = PI.messageReactionKey('G:a|b', { who: 'bob', time: '10:00', raw: 'hello' });
    assert.ok(rkPipe.startsWith('G:a%7Cb|u:bob:'), `unexpected reaction key ${rkPipe}`);
    stC.reactions[rkPipe] = [{ emoji: '🔥', by: 'carol' }];
    m.hotlines = [PI.normalizeHotline({ id: 'hl_rw', number: '555-7777', label: 'RW', response: 'ok', eventId: 'app-x-bob-ev1', setFlag: 'app-x-bob-fl1', dialedBy: ['bob', 'alice'] })];
    m.socialStories = [PI.normalizeSocialStory({ id: 'ss_rw', by: 'alice', text: 'hi', viewedBy: ['bob', 'carol'], createdAt: 1000 })];
    m.acts = [{ what: 'job', who: 'carol', to: [], target: 'bob' }];
    m.events = [{ id: 'ev_t', triggers: [{ type: 'phone', what: 'dial', who: 'carol', target: 'bob' }] }];
    m.publicFeeds.forum = [
        { id: 'fp1', by: 'bob', from: 'bob', fromId: 'bob', anon: true, comments: [{ by: 'bob', anon: true, text: 'shh' }, { by: 'bob', text: 'hi' }] },
        { id: 'fp2', by: 'bob', from: 'bob', fromId: 'bob', anon: false, comments: [] },
    ];
    m.appProfiles['x-b'] = {
        id: 'x-b', kit: 'forum',
        data: {
            boards: [{
                id: 'g',
                threads: [
                    { id: 'ta', by: 'bob', anon: true, posts: [{ by: 'bob', anon: true, text: 'a' }, { by: 'bob', text: 'b' }] },
                    { id: 'tr', by: 'bob', posts: [] },
                ],
            }],
        },
    };
    MEM.rewriteCharId(m, 'bob', 'alice');
    assert.equal(m.appState.alice.follows['social:alice'], undefined);
    assert.deepEqual(m.appState.alice.mutedAuthors, []);
    assert.equal(m.appState.alice.chats['D:alice'], undefined);
    assert.equal(m.appState.alice.chats['D:alice+alice'], undefined);
    assert.deepEqual(m.appState.alice.mail.unsubscribed, ['app-news-alice-digest']);
    assert.equal(m.appState.alice.browser.bookmarks[0].refId, 'alice');
    assert.ok(m.phones.alice.feeds.notes.some(n => n.id === 'nb1'), 'notes feed resynced on merge');
    assert.equal(m.appState.carol.chats['D:alice+carol'].draft, 'KEEP_DRAFT');
    const rkAfter = rkPipe.replace('|u:bob:', '|u:alice:');
    assert.ok(m.appState.carol.reactions[rkAfter] && !m.appState.carol.reactions[rkPipe]);
    assert.equal(m.hotlines[0].eventId, 'app-x-alice-ev1');
    assert.equal(m.hotlines[0].setFlag, 'app-x-alice-fl1');
    assert.deepEqual(m.socialStories[0].viewedBy, ['carol']);
    assert.equal(m.acts[0].target, 'alice');
    assert.equal(m.events[0].triggers[0].target, 'alice');
    assert.equal(m.publicFeeds.forum[0].by, 'bob', 'anon feed item by untouched');
    assert.equal(m.publicFeeds.forum[0].fromId, 'bob', 'anon feed item fromId untouched');
    assert.equal(m.publicFeeds.forum[0].comments[0].by, 'bob', 'anon comment by untouched');
    assert.equal(m.publicFeeds.forum[0].comments[1].by, 'alice');
    assert.equal(m.publicFeeds.forum[1].fromId, 'alice');
    assert.equal(m.appProfiles['x-b'].data.boards[0].threads[0].by, 'bob');
    assert.equal(m.appProfiles['x-b'].data.boards[0].threads[0].posts[0].by, 'bob');
    assert.equal(m.appProfiles['x-b'].data.boards[0].threads[0].posts[1].by, 'alice');
    assert.equal(m.appProfiles['x-b'].data.boards[0].threads[1].by, 'alice');

    // resetChar('history') preserves surviving ph.feeds.mail meta/read and clears discoveredHotlines.
    const rEnv = resetEnv().m;
    const ra = PI.ensureOwnerAppState(rEnv, 'alice');
    rEnv.phones.alice = { apps: [], feeds: { mail: [{ id: 'keep_m', subject: 'Hi', body: 'ok' }] }, appState: {} };
    ra.mail.meta = { keep_m: { starred: true, folder: 'archive' }, stale_m: { starred: true, folder: 'spam' } };
    ra.read = { 'mail:keep_m': true, 'mail:stale_m': true, 'news:n1': true };
    ra.discoveredHotlines = ['hl1'];
    ra.paidJobs = { j1: 1234 };
    IDX.state.memory.resetChar('alice', 'history');
    assert.deepEqual(rEnv.appState.alice.mail.meta, { keep_m: { starred: true, folder: 'archive' } });
    assert.deepEqual(rEnv.appState.alice.read, { 'mail:keep_m': true });
    assert.deepEqual(rEnv.appState.alice.discoveredHotlines, []);
    assert.deepEqual(rEnv.appState.alice.paidJobs, { j1: 1234 }, 'paidJobs preserved on history reset');

    // resetChar('apps') clears app-scoped fields, paidJobs, and cancels owner jobs schedules/unrun events.
    const ra2 = PI.ensureOwnerAppState(rEnv, 'alice');
    ra2.follows['social:bob'] = true;
    ra2.mutedAuthors = ['bob'];
    ra2.reportedPosts = ['social:p1'];
    ra2.ownAnonIds = ['ft1'];
    ra2.discoveredHotlines = ['hl1'];
    ra2.weatherUnit = 'F';
    ra2.weatherArea = 'South Coast';
    rEnv.appSchedule = [
        { id: 's1', owner: 'alice', appId: 'jobs', evId: 'ev_j1', status: 'booked' },
        { id: 's2', owner: 'bob', appId: 'jobs', evId: 'ev_j2', status: 'booked' },
        { id: 's3', owner: 'alice', appId: 'calendar', evId: 'ev_c1', status: 'booked' },
    ];
    rEnv.events = [
        { id: 'ev_j1', runs: 0 },
        { id: 'ev_j1_src', runs: 0, source: { appId: 'jobs', owner: 'alice' } },
        { id: 'ev_j1_ran', runs: 1, source: { appId: 'jobs', owner: 'alice' } },
        { id: 'ev_j2', runs: 0, source: { appId: 'jobs', owner: 'bob' } },
        { id: 'ev_c1', runs: 0 },
    ];
    IDX.state.memory.resetChar('alice', 'apps');
    assert.deepEqual(rEnv.appState.alice.follows, {});
    assert.deepEqual(rEnv.appState.alice.mutedAuthors, []);
    assert.deepEqual(rEnv.appState.alice.reportedPosts, []);
    assert.deepEqual(rEnv.appState.alice.ownAnonIds, []);
    assert.deepEqual(rEnv.appState.alice.paidJobs, {});
    assert.deepEqual(rEnv.appState.alice.discoveredHotlines, []);
    assert.equal(rEnv.appState.alice.weatherUnit, '');
    assert.equal(rEnv.appState.alice.weatherArea, '');
    assert.equal(rEnv.appSchedule[0].status, 'cancelled');
    assert.equal(rEnv.appSchedule[1].status, 'booked');
    assert.equal(rEnv.appSchedule[2].status, 'booked');
    assert.deepEqual(rEnv.events.map(e => e.id), ['ev_j1_ran', 'ev_j2', 'ev_c1']);

    // deleteChar prunes c:D: chats/reactions, mail.drafts/sent, voicemails, callLogs & turns[].by.
    const ra3 = PI.ensureOwnerAppState(rEnv, 'alice');
    ra3.chats['c:D:alice+bob'] = { pinned: true, muted: false, archived: false, draft: '' };
    ra3.reactions['c:D:alice+bob|m1'] = [{ emoji: '👍', by: 'alice' }];
    ra3.reactions['G:lab|m2'] = [{ emoji: '👍', by: 'bob' }, { emoji: '❤️', by: 'carol' }];
    ra3.mail.drafts = [{ id: 'd1', to: 'bob', subject: 'x', body: 'y' }, { id: 'd2', to: 'carol', subject: 'x', body: 'y' }];
    ra3.mail.sent = [{ id: 's1', to: 'bob', from: 'alice', subject: 'x', body: 'y' }, { id: 's2', to: 'alice', from: 'bob', subject: 'x', body: 'y' }];
    ra3.voicemails = [{ id: 'v1', from: 'bob', to: 'alice', transcript: 'hi' }];
    ra3.callLogs = [
        { id: 'c1', with: 'bob', turns: [{ by: 'bob', text: 'hi' }] },
        { id: 'c2', with: 'carol', turns: [{ by: 'bob', text: 'cameo' }, { by: 'carol', text: 'yo' }] },
    ];
    IDX.state.memory.deleteChar('bob', false);
    assert.equal(rEnv.appState.alice.chats['c:D:alice+bob'], undefined);
    assert.equal(rEnv.appState.alice.reactions['c:D:alice+bob|m1'], undefined);
    assert.deepEqual(rEnv.appState.alice.reactions['G:lab|m2'].map(r => r.by), ['carol']);
    assert.deepEqual(rEnv.appState.alice.mail.drafts.map(d => d.id), ['d2']);
    assert.deepEqual(rEnv.appState.alice.mail.sent, []);
    assert.deepEqual(rEnv.appState.alice.voicemails, []);
    assert.deepEqual(rEnv.appState.alice.callLogs.map(c => c.id), ['c2']);
    assert.deepEqual(rEnv.appState.alice.callLogs[0].turns.map(t => t.by), ['carol']);

    // BAD_KEYS guards in rewriteInteractionsCharId/resetInteractionsChar & imported/hydrated weather.
    const protoBefore = Object.getPrototypeOf(rEnv.appState);
    PI.rewriteInteractionsCharId(rEnv, 'alice', '__proto__');
    PI.rewriteInteractionsCharId(rEnv, 'alice', 'constructor');
    PI.resetInteractionsChar(rEnv, '__proto__', 'all');
    PI.resetInteractionsChar(rEnv, 'toString', 'apps');
    assert.equal(Object.getPrototypeOf(rEnv.appState), protoBefore);
    assert.ok(rEnv.appState.alice);

    const impTarget = { weather: { customConditions: [{ id: 'old_c', label: 'Old' }], areaDays: { docks: { '2026-06-15': { cond: 'rain', src: 'user' } } } } };
    const badWx = JSON.parse('{"weather":{"days":{"__proto__":{"cond":"rain"},"not-iso":{"cond":"rain"},"2026-06-15":{"cond":"sunny","hi":70,"lo":55,"src":"user"}},"areaDays":{"__proto__":{"2026-06-15":{"cond":"rain"}},"toString":{"2026-06-15":{"cond":"rain"}},"docks":{"bad":{"cond":"rain"},"2026-06-15":{"cond":"fog","hi":60,"lo":50,"src":"user"}}}}}');
    PI.normalizeImportedInteractions(impTarget, badWx);
    assert.deepEqual(Object.keys(impTarget.weather.days), ['2026-06-15']);
    assert.deepEqual(Object.keys(impTarget.weather.areaDays), ['docks']);
    assert.deepEqual(Object.keys(impTarget.weather.areaDays.docks), ['2026-06-15']);
    assert.equal(impTarget.weather.customConditions, undefined, 'stale customConditions cleared when omitted');
    PI.normalizeImportedInteractions(impTarget, { weather: { days: {} } });
    assert.equal(impTarget.weather.areaDays, undefined, 'stale areaDays cleared when omitted');
    const hyd = IDX.state.memory._hydrateMemory(JSON.parse('{"version":2,"weather":"bad"}'), 'hc1');
    assert.equal(hyd.weather, undefined);

    // isMeaningfulMemory ignores emptyOwnerAppState and model-only weather, detects nested mail.meta & pinned weather.
    assert.equal(AM.isMeaningfulMemory({ appState: { alice: PI.emptyOwnerAppState() } }), false);
    assert.equal(AM.isMeaningfulMemory({ appState: { alice: { mail: { meta: { m1: { starred: true, folder: 'inbox' } } } } } }), true);
    assert.equal(AM.isMeaningfulMemory({ weather: { days: { '2026-06-15': { cond: 'sunny', src: 'model' } } } }), false);
    assert.equal(AM.isMeaningfulMemory({ weather: { days: { '2026-06-15': { cond: 'sunny', src: 'user' } } } }), true);
    assert.equal(AM.isMeaningfulMemory({ weather: { areaDays: { docks: { '2026-06-15': { cond: 'fog', src: 'user' } } } } }), true);
    assert.equal(AM.isMeaningfulMemory({ weather: { customConditions: [{ id: 'ember', label: 'Ember' }] } }), true);

    // ensureOwnerAppState STORE_CAPS.owners & normalizeAppStateMap unique count.
    const capMem = { appState: {} };
    for (let i = 0; i < PI.STORE_CAPS.owners; i++) assert.ok(PI.ensureOwnerAppState(capMem, `u${i}`));
    assert.equal(PI.ensureOwnerAppState(capMem, 'overflow'), null);
    assert.ok(PI.ensureOwnerAppState(capMem, 'u0'));
    const dupRaw = { U0: { weatherUnit: 'C' }, u0: { weatherUnit: 'F' } };
    for (let i = 1; i < PI.STORE_CAPS.owners; i++) dupRaw[`u${i}`] = { weatherUnit: 'C' };
    assert.equal(Object.keys(PI.normalizeAppStateMap(dupRaw)).length, PI.STORE_CAPS.owners);

    // normMail raw.meta wins over legacy; normBrowser deterministic tab ID & cleanSafeUrl; scoped IDs with ':'.
    const ns = PI.normalizeOwnerAppState({
        mail: { starred: ['m1'], folders: { m1: 'spam' }, meta: { m1: { starred: false, folder: 'archive' } } },
        browser: {
            tabs: [{ title: 'T', url: 'https://ok.net' }],
            bookmarks: [
                { id: 'b1', title: 'Bad1', url: 'javascript:alert(1)' },
                { id: 'b2', title: 'Bad2', url: 'data:text/html,hi' },
                { id: 'b3', title: 'Bad3', url: 'vbscript:msgbox(1)' },
                { id: 'b4', title: 'Bad4', url: '//evil.net' },
            ],
        },
        likes: { 'ext:42': true, 'news:9': true },
        votes: { 'ext:7': 1, 'forum:8': -1 },
    });
    assert.deepEqual(ns.mail.meta.m1, { starred: false, folder: 'archive' });
    const ns2 = PI.normalizeOwnerAppState({ browser: { tabs: [{ title: 'T', url: 'https://ok.net' }] } });
    assert.equal(ns.browser.tabs[0].id, ns2.browser.tabs[0].id);
    assert.ok(ns.browser.bookmarks.every(b => b.url === ''));
    assert.equal(PI.cleanSafeUrl('https://example.net/a'), 'https://example.net/a');
    assert.equal(PI.cleanSafeUrl('java\nscript:alert(1)'), '');
    assert.equal(ns.likes['social:ext:42'], true);
    assert.equal(ns.likes['news:9'], true);
    assert.equal(ns.votes['forum:ext:7'], 1);
    assert.equal(ns.votes['forum:8'], -1);

    // stableItemId extra fields, \u001f stripping, >96-char IDs; paginateItems Infinity.
    assert.notEqual(PI.stableItemId('cal', { title: 'M', start: '09:00' }), PI.stableItemId('cal', { title: 'M', start: '10:00' }));
    assert.notEqual(PI.stableItemId('jobs', { title: 'J', payout: '$10' }), PI.stableItemId('jobs', { title: 'J', payout: '$20' }));
    assert.notEqual(PI.stableItemId('news', { title: 'a\u001fb', body: '' }), PI.stableItemId('news', { title: 'a', body: 'b' }));
    const longA = 'x'.repeat(100) + 'A';
    const longB = 'x'.repeat(100) + 'B';
    assert.ok(PI.stableItemId('news', { id: longA }).length <= 96);
    assert.notEqual(PI.stableItemId('news', { id: longA }), PI.stableItemId('news', { id: longB }));
    const pInf = PI.paginateItems([1, 2, 3], { offset: Infinity });
    assert.ok(Number.isFinite(pInf.offset));
});

test('P6B.1A T2: wallet payout idempotency, paidJobs tombstone, concurrency, rollback, now=0 & parsePayoutAmount', async () => {
    const { m } = resetEnv();
    assert.equal(PI.parsePayoutAmount('-$250').amount, 0);
    assert.equal(PI.parsePayoutAmount('$-50').amount, 0);
    assert.equal(PI.parsePayoutAmount('-10 cr').amount, 0);
    assert.equal(PI.parsePayoutAmount(NaN).amount, null);
    assert.equal(PI.parsePayoutAmount(-50).amount, 0);
    assert.equal(PI.parsePayoutAmount('$250').amount, 250);

    // No-hook stamps paidVia: 'unlinked', payoutCredited: false, and ts > 0 even when now = 0.
    const st = PI.ensureOwnerAppState(m, 'alice');
    st.jobs.ju = { id: 'ju', status: 'paid', payout: '$10', title: 'Unlinked', paidAt: null };
    const rUn = await PI.triggerWalletPayout(st.jobs.ju, { m, ownerId: 'alice', jobId: 'ju', now: 0 });
    assert.equal(rUn.ok, true);
    assert.equal(rUn.paid, false);
    assert.equal(rUn.paidVia, 'unlinked');
    assert.equal(rUn.payoutCredited, false);
    assert.ok(rUn.paidAt > 0);
    assert.equal(PI.isJobPaid(m, 'alice', 'ju'), true);
    assert.equal(PI.getPaidJobTimestamp(m, 'alice', 'ju'), rUn.paidAt);

    // Legacy paidAt: 0 is treated as already paid (no double-pay).
    let calls = 0;
    PI.registerWalletPayoutHook(async () => { calls++; return { ok: true }; });
    const legacyJob = { id: 'jleg', payout: '$20', paidAt: 0 };
    const rLeg = await PI.triggerWalletPayout(legacyJob, { m, ownerId: 'alice', jobId: 'jleg' });
    assert.equal(rLeg.alreadyPaid, true);
    assert.equal(calls, 0);

    // paid -> done -> paid, and paid -> remove -> paid via paidJobs tombstone.
    st.jobs.j1 = { id: 'j1', status: 'paid', payout: '$100', title: 'Haul', paidAt: null };
    const r1 = await PI.triggerWalletPayout(st.jobs.j1, { m, ownerId: 'alice', jobId: 'j1', now: 5000 });
    assert.equal(r1.ok, true);
    assert.equal(r1.paid, true);
    assert.equal(r1.paidVia, 'wallet');
    assert.equal(r1.payoutCredited, true);
    assert.equal(calls, 1);
    st.jobs.j1.status = 'done';
    st.jobs.j1.status = 'paid';
    const r1b = await PI.triggerWalletPayout(st.jobs.j1, { m, ownerId: 'alice', jobId: 'j1', now: 6000 });
    assert.equal(r1b.alreadyPaid, true);
    assert.equal(calls, 1);
    PI.recordPaidJob(m, 'alice', 'j1', st.jobs.j1.paidAt);
    delete st.jobs.j1;
    st.jobs.j1 = { id: 'j1', status: 'paid', payout: '$100', title: 'Haul', paidAt: null };
    const r1c = await PI.triggerWalletPayout(st.jobs.j1, { m, ownerId: 'alice', jobId: 'j1', now: 7000 });
    assert.equal(r1c.alreadyPaid, true);
    assert.equal(r1c.paidAt, 5000);
    assert.equal(calls, 1);
    assert.equal(PI.publicAppStateFor(m, 'alice').paidJobs, undefined);

    // Rollback on throw, { ok: false }, and false — including interleaved ensureOwnerAppState.
    for (const [jid, impl] of [
        ['jf1', async () => { throw new Error('boom'); }],
        ['jf2', async () => ({ ok: false, error: 'nope' })],
        ['jf3', async () => false],
    ]) {
        let release;
        PI.registerWalletPayoutHook(() => new Promise((res, rej) => { release = () => impl().then(res, rej); }));
        st.jobs[jid] = { id: jid, status: 'paid', payout: '$50', title: 'Fail', paidAt: null };
        const p = PI.triggerWalletPayout(st.jobs[jid], { m, ownerId: 'alice', jobId: jid });
        assert.equal(PI.isJobPayoutInFlight(m, 'alice', jid), true);
        const stMid = PI.ensureOwnerAppState(m, 'alice');
        assert.equal(stMid, st, 'ensureOwnerAppState normalizes owner state in place');
        assert.equal(stMid.jobs[jid], st.jobs[jid], 'ensureOwnerAppState preserves job identity');
        await Promise.resolve();
        release();
        const rf = await p;
        assert.equal(rf.ok, false);
        assert.equal(m.appState.alice.jobs[jid].paidAt, null);
        assert.equal(PI.isJobPaid(m, 'alice', jid), false);
        assert.equal(PI.isJobPayoutInFlight(m, 'alice', jid), false);
    }

    // Concurrent async payout: 2nd awaits 1st (no early alreadyPaid), hook invoked once, safeCopy strips __proto__.
    let concCalls = 0;
    let seenPayload = null;
    let resolveConc;
    PI.registerWalletPayoutHook(payload => {
        concCalls++;
        seenPayload = payload;
        return new Promise(r => { resolveConc = r; });
    });
    const protoJob = JSON.parse('{"id":"jc","payout":"$75","title":"Conc","__proto__":{"polluted":true}}');
    st.jobs.jc = protoJob;
    const p1 = PI.triggerWalletPayout(protoJob, { m, ownerId: 'alice', jobId: 'jc', now: 9000 });
    let p2Done = false;
    const p2 = PI.triggerWalletPayout(protoJob, { m, ownerId: 'alice', jobId: 'jc', now: 9001 }).then(r => { p2Done = true; return r; });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(p2Done, false, 'concurrent call must await in-flight settlement');
    resolveConc({ ok: true });
    const [c1, c2] = await Promise.all([p1, p2]);
    assert.equal(concCalls, 1);
    assert.equal(c1.paid, true);
    assert.equal(c2.alreadyPaid, true);
    assert.equal(c2.inFlight, true);
    assert.equal(seenPayload.job.polluted, undefined);
    assert.equal(Object.getPrototypeOf(seenPayload.job), Object.prototype);
    PI.registerWalletPayoutHook(null);
});

test('P6B.1A T3: privacy/leaks — notes, publicAppStateFor, stories, view models, local search & phone-shell', () => {
    const { m } = resetEnv();
    const hasSpoiler = t => /Vespera|SECRET_TOK/i.test(String(t || ''));

    // Locked notes: untitled default, legacy body-derived title, tags/folder, deleted while snooping, verifyNotePin.
    const untitled = PI.normalizeNote({ body: 'TOP_SECRET_BODY\nline2', locked: true, pin: '1234', tags: ['vault', { bad: 1 }], folder: 'Private' });
    assert.equal(untitled.title, 'Locked note');
    assert.deepEqual(untitled.tags, ['vault']);
    assert.equal(PI.verifyNotePin({ locked: true, pin: '' }, ''), false);
    assert.equal(PI.verifyNotePin(null, '1234'), false);
    assert.equal(PI.verifyNotePin(untitled, '1234'), true);

    const legacyLocked = PI.normalizeNote({ id: 'nl', title: 'TOP_SECRET_BODY', body: 'TOP_SECRET_BODY\nmore', locked: true, pin: '1234', tags: ['t1'], folder: 'F1' });
    const pubLocked = PI.publicNoteFor(legacyLocked, { unlocked: false });
    assert.equal(pubLocked.title, 'Locked note');
    assert.deepEqual(pubLocked.tags, []);
    assert.equal(pubLocked.folder, '');
    const namedLocked = PI.normalizeNote({ id: 'nn', title: 'Custom Label', body: 'hidden', locked: true, pin: '1234' });
    assert.equal(PI.publicNoteFor(namedLocked, { unlocked: false, snooping: true }).title, 'Locked note');
    assert.equal(PI.publicNoteFor(namedLocked, { unlocked: false, isDeleted: true, snooping: true }), null);

    // syncNotesFeed preserves hideFromMe & matches legacyKey on untitled note.
    const stA = PI.ensureOwnerAppState(m, 'alice');
    const rawUntitled = { body: 'Plain untitled body' };
    const normU = PI.normalizeNote(rawUntitled);
    assert.equal(normU.legacyKey, PI.legacyNoteKey(rawUntitled));
    stA.notes.items = [normU, untitled];
    m.phones.alice = { apps: [], feeds: { notes: [{ id: 'hm', title: 'GM', body: 'hidden', hideFromMe: true }, rawUntitled] }, appState: {} };
    PI.syncNotesFeed(m.phones.alice, 'notes', stA);
    assert.ok(m.phones.alice.feeds.notes.some(n => n.id === 'hm' && n.hideFromMe === true));
    const syncedLocked = m.phones.alice.feeds.notes.find(n => n.id === untitled.id);
    assert.equal(syncedLocked.folder, '');
    assert.equal(syncedLocked.title, 'Locked note');

    // publicAppStateFor: photos.purged, canSeeImg, snooping, attachments, hideFromMe notes, isHiddenChar.
    stA.notes.items.push({ id: 'nh', title: 'Skip', body: 'x', hideFromMe: true });
    stA.photos = {
        favorites: ['ok_img', 'bad_img', 'hid_img'],
        hidden: ['hid_img', 'bad_img'],
        deleted: [{ id: 'del_img', deletedAt: 10 }, { id: 'bad_img', deletedAt: 11 }],
        purged: ['prg_img'],
        captions: { ok_img: 'nice', bad_img: 'leak', hid_img: 'priv', del_img: 'trash' },
    };
    stA.mail.drafts = [{ id: 'md1', to: 'bob', subject: 'Hi', body: 'b', attachments: ['bad_img', { kind: 'share', name: 'bad_img', img: 'bad_img', url: 'javascript:alert(1)' }] }];
    stA.follows = { 'social:bob': true, 'social:hiddenone': true };
    stA.mutedAuthors = ['bob', 'hiddenone'];
    stA.contacts.hiddenone = { fav: true, savedAs: 'H' };
    stA.reactions = {
        'D:alice+hiddenone|m1': [{ emoji: '👍', by: 'alice' }],
        'G:lab|u:hiddenone:abc': [{ emoji: '👍', by: 'alice' }],
        'G:lab|m2': [{ emoji: '👍', by: 'hiddenone' }, { emoji: '❤️', by: 'bob' }],
    };
    stA.voicemails = [{ id: 'vh', from: 'hiddenone', to: 'alice', transcript: 'x' }];
    stA.callLogs = [{ id: 'ch', with: 'hiddenone', turns: [] }, { id: 'cb', with: 'bob', turns: [{ by: 'hiddenone', text: 'x' }, { by: 'bob', text: 'ok' }] }];
    const canSeeImg = id => id !== 'bad_img';
    const pubOwn = PI.publicAppStateFor(m, 'alice', { canSeeImg });
    assert.equal(pubOwn.photos.purged, undefined);
    assert.equal(pubOwn.photos.captions.bad_img, undefined);
    assert.equal(pubOwn.photos.captions.hid_img, 'priv');
    assert.ok(!JSON.stringify(pubOwn.mail.drafts[0].attachments).includes('bad_img'));
    assert.ok(!JSON.stringify(pubOwn.mail.drafts[0].attachments).includes('javascript:'));
    assert.ok(!pubOwn.notes.items.some(n => n.id === 'nh'));
    assert.equal(pubOwn.follows['social:hiddenone'], undefined);
    assert.deepEqual(pubOwn.mutedAuthors, ['bob']);
    assert.equal(pubOwn.contacts.hiddenone, undefined);
    assert.deepEqual(Object.keys(pubOwn.reactions), ['G:lab|m2']);
    assert.deepEqual(pubOwn.reactions['G:lab|m2'].map(r => r.by), ['bob']);
    assert.deepEqual(pubOwn.voicemails, []);
    assert.deepEqual(pubOwn.callLogs.map(c => c.id), ['cb']);
    assert.deepEqual(pubOwn.callLogs[0].turns.map(t => t.by), ['bob']);
    const pubSnoop = PI.publicAppStateFor(m, 'alice', { canSeeImg, snooping: true });
    assert.deepEqual(pubSnoop.photos.hidden, []);
    assert.deepEqual(pubSnoop.photos.deleted, []);
    assert.deepEqual(pubSnoop.photos.favorites, ['ok_img']);
    assert.deepEqual(pubSnoop.photos.captions, { ok_img: 'nice' });

    // publicStoriesFor: snooping hides viewedBy/viewCount, mutedAuthors slug-norm, canSeeImg 3rd arg.
    stA.mutedAuthors = ['Carol!'];
    const now = 1_000_000;
    m.socialStories = [
        { id: 'sa', by: 'alice', text: 'mine', img: 'i_a', viewedBy: ['bob'], createdAt: now - 1000, expiresAt: now + 60000 },
        { id: 'sb', by: 'bob', text: 'bobs', img: 'i_b', viewedBy: [], createdAt: now - 500, expiresAt: now + 60000 },
        { id: 'sc', by: 'carol', text: 'muted', createdAt: now - 200, expiresAt: now + 60000 },
    ];
    const imgOpts = [];
    const stSnoop = PI.publicStoriesFor(m, 'alice', {
        now, snooping: true,
        canSeeImg: (id, oid, opts) => { imgOpts.push({ id, oid, opts }); return true; },
    });
    assert.ok(!stSnoop.some(s => s.id === 'sc'));
    const mineS = stSnoop.find(s => s.id === 'sa');
    assert.equal(mineS.viewedBy, undefined);
    assert.equal(mineS.viewCount, undefined);
    assert.equal(imgOpts.find(x => x.id === 'i_a').opts.isPublic, false);
    assert.equal(imgOpts.find(x => x.id === 'i_b').opts.isPublic, true);

    // containsArcPremise: "label :: premise" string lockedThreads and locked m.threads.
    m.lockedThreads = ['Safe Label :: HIDDEN_THREAD_PREMISE_42'];
    m.threads = [{ id: 't1', locked: true, text: 'LOCKED_MTHREAD_TEXT_99' }];
    assert.equal(PI.containsArcPremise(m, 'saw HIDDEN_THREAD_PREMISE_42 today'), true);
    assert.equal(PI.containsArcPremise(m, 'saw Safe Label today'), false);
    assert.equal(PI.containsArcPremise(m, 'LOCKED_MTHREAD_TEXT_99'), true);

    // buildShareArcs: BAD_KEY id, dormant, spoiler id/lockLabel, hideFromMe -> 'Active arc', no premise.
    m.quests = [
        { id: 'toString', name: 'Bad', status: 'active' },
        { id: 'q_dorm', name: 'Sleep', status: 'dormant' },
        { id: 'vespera_arc', lockLabel: 'Clean', status: 'active', hideFromMe: true },
        { id: 'q_sp', lockLabel: 'Vespera clue', status: 'active', hideFromMe: true },
        { id: 'q_hide', name: 'Secret Name', premise: 'NO_LEAK_PREM', status: 'active', hideFromMe: true },
    ];
    const arcs = PI.buildShareArcs(m, { hasSpoiler });
    assert.deepEqual(arcs, [{ id: 'q_hide', label: 'Active arc', locked: true }]);

    // buildContactsModel: deviceState[oid]: null, stranger excluded, c.number gating, safe() fields, hidden network.
    m.deviceState = { alice: null };
    m.cast.stranger = { id: 'stranger', name: 'Stranger', hasPhone: true, number: '555-0999' };
    m.cast.carol.number = '555-0303';
    m.cast.bob.role = 'Vespera agent';
    m.cast.bob.networks = { lab: true, cabal: true, hidnet: true };
    m.networks.push({ id: 'hidnet', name: 'Hid', hidden: true });
    stA.customContacts = [{ id: 'cc1', name: 'Plumber', note: 'SECRET_TOK', number: '555-1212' }];
    const cm = PI.buildContactsModel(m, 'alice', { groups: m.groups, hasSpoiler });
    assert.ok(!cm.items.some(c => c.id === 'stranger'));
    assert.equal(cm.items.find(c => c.id === 'carol').number, '', 'group-only peer without num hides cast number');
    const bobC = cm.items.find(c => c.id === 'bob');
    assert.equal(bobC.role, '');
    assert.deepEqual(bobC.networks, ['lab']);
    assert.equal(cm.custom[0].note, '');
    assert.deepEqual(cm.blocked, []);

    // buildCalendarItems: where spoiler, evId dedupe (and distinct evIds with same id), hidden with, appSchedule guest requires knowers.
    m.appSchedule = [
        { id: 'as1', evId: 'ev_dup', appId: 'x-a', owner: 'alice', title: 'Sync', date: '2026-06-16', time: '09:00', with: ['bob', 'hiddenone'], status: 'booked' },
        { id: 'as1_b', evId: 'ev_dup', appId: 'x-a', owner: 'alice', title: 'Sync', date: '2026-06-16', time: '09:00', status: 'booked' },
        { id: 'shared_id', evId: 'ev_x1', appId: 'x-a', owner: 'alice', title: 'DistinctA', date: '2026-06-16', status: 'booked' },
        { id: 'shared_id', evId: 'ev_x2', appId: 'x-b', owner: 'alice', title: 'DistinctB', date: '2026-06-16', status: 'booked' },
        { id: 'as2', owner: 'alice', title: 'Meet', date: '2026-06-16', where: 'SECRET_TOK', status: 'booked' },
        { id: 'as3', owner: 'bob', title: 'SecretGuest', date: '2026-06-16', with: ['alice'], status: 'booked' },
        { id: 'as4', owner: 'bob', title: 'KnownGuest', date: '2026-06-16', with: ['alice'], knowers: ['alice'], status: 'booked' },
    ];
    const cal = PI.buildCalendarItems(m, 'alice', { hasSpoiler });
    assert.equal(cal.filter(x => x.title === 'Sync').length, 1);
    assert.deepEqual(cal.find(x => x.title === 'Sync').with, ['bob']);
    assert.ok(cal.some(x => x.title === 'DistinctA') && cal.some(x => x.title === 'DistinctB'));
    assert.ok(!cal.some(x => x.title === 'Meet'));
    assert.ok(!cal.some(x => x.title === 'SecretGuest'));
    assert.ok(cal.some(x => x.title === 'KnownGuest'));

    // buildWorkModel: canSeeImg, locked, non-work/hidden network excluded from directory.
    m.networks.push({ id: 'fam', name: 'Family', type: 'family' });
    m.cast.alice.networks = { lab: true, fam: true, hidnet: true };
    m.cast.bob.role = 'Engineer';
    m.cast.carol.networks = { fam: true, hidnet: true };
    const wm = PI.buildWorkModel(m, 'alice', {
        extraFeeds: { work: [{ id: 'w1', title: 'Memo', body: 'ok', img: 'bad_img' }, { id: 'w2', title: 'Lock', locked: true }] },
        canSeeImg, hasSpoiler,
    });
    assert.equal(wm.memos.length, 1);
    assert.equal(wm.memos[0].img, '');
    assert.deepEqual(wm.directory.map(d => d.id), ['bob']);

    // buildMailModel: hasSpoiler, locked, non-plain s, paused/re-subscribed canUnsubscribe, blocked attachment.
    stA.mail.unsubscribed = ['sub_resub'];
    const mm = PI.buildMailModel(m, 'alice', {
        extraFeeds: {
            mail: [
                { id: 'm_sp', subject: 'SECRET_TOK', body: 'x' },
                { id: 'm_lk', subject: 'Locked', locked: true },
                { id: 'm_p', subject: 'Paused', subId: 'sub_paused', attachments: ['bad_img'] },
                { id: 'm_r', subject: 'Resub', subId: 'sub_resub' },
            ],
        },
        subscriptions: [null, 'bad', { id: 'sub_paused', name: 'P', paused: true }, { id: 'sub_resub', name: 'R', enabled: true }],
        canSeeImg, hasSpoiler,
    });
    assert.deepEqual(mm.items.map(x => x.id), ['m_p', 'm_r']);
    assert.equal(mm.items[0].subscription.canUnsubscribe, true);
    assert.ok(!JSON.stringify(mm.items[0].attachments).includes('bad_img'));
    assert.equal(mm.items[1].subscription.canUnsubscribe, true);
    assert.equal(mm.items[1].subscription.unsubscribed, false);

    // collectLocalWebDocs: isNearArea, flair/by/book, non-array sec.uses, info.chatId && !curCid, encodeURIComponent.
    m.publicFeeds.news = [
        { id: 'n far', title: 'Far News', body: 'ok', area: 'Mountain Peak' },
        { id: 'n near/1', title: 'Near News', body: 'ok', area: 'North Docks' },
        { id: 'n_by', title: 'Clean', body: 'ok', by: 'Vespera' },
    ];
    m.publicFeeds.forum = [{ id: 'f_fl', title: 'Post', body: 'ok', flair: 'SECRET_TOK' }];
    m.loreMap = {
        'GoodBook::1': { knowers: ['public'], chatId: 'chat-x' },
        'SECRET_TOK::2': { knowers: ['public'] },
    };
    const origCid = m.chatId;
    m.chatId = '';
    const docs = PI.collectLocalWebDocs(m, 'alice', {
        worldSheet: { sections: { setting: { text: 'Harbor city', uses: 'search' } } },
        loreEntries: [
            { world: 'GoodBook', uid: 1, comment: 'Scoped', content: 'body' },
            { world: 'SECRET_TOK', uid: 2, comment: 'Clean', content: 'body' },
        ],
        hasSpoiler,
    });
    m.chatId = origCid;
    const nearDoc = docs.find(d => d.title === 'Near News');
    assert.ok(nearDoc && nearDoc.url.includes(encodeURIComponent('n near/1')));
    assert.ok(!docs.some(d => ['Far News', 'Clean', 'Post', 'Scoped', 'Setting & era'].includes(d.title)));

    // phone-shell: latestSnippet, th.feeds.notes filter, buildSearchIndex photo slice after filter, blocked BAD_KEYS, clock-weather, lock hook.
    const notifs = PSH.buildNotifications({
        ownerId: 'alice',
        allApps: [{ id: 'notes', type: 'notes', icon: '📝' }, { id: 'camera', type: 'camera', icon: '📷' }],
        badges: { notes: { personal: 1, total: 1 }, camera: { personal: 1, total: 1 } },
        extraFeeds: {
            notes: [{ id: 'nd', title: 'DELETED_NOTE_LEAK', status: 'deleted' }],
            camera: [{ img: 'cam_hid', caption: 'HIDDEN_CAM_LEAK', userHidden: true }],
        },
    });
    assert.ok(!JSON.stringify(notifs).includes('DELETED_NOTE_LEAK'));
    assert.ok(!JSON.stringify(notifs).includes('HIDDEN_CAM_LEAK'));

    const roll65 = [
        ...Array.from({ length: 62 }, (_, i) => ({ img: `del_${i}`, caption: 'gone', status: 'deleted' })),
        { img: 'safe_63', caption: 'UNIQUE_SAFE_PHOTO' },
    ];
    const sIdx = PSH.buildSearchIndex({
        ownerId: 'alice',
        extraFeeds: { notes: [{ id: 'n_lk', title: 'Locked note', locked: true }] },
        th: { feeds: { notes: [{ id: 'n_lk', title: 'LEAKED_TH_NOTE', body: 'secret' }, { id: 'n_blk', title: 'BLK_TH', body: 'x' }] } },
        blockedNoteIds: ['n_blk'],
        photoRoll: roll65,
    });
    assert.ok(!JSON.stringify(sIdx).includes('LEAKED_TH_NOTE'));
    assert.ok(!JSON.stringify(sIdx).includes('BLK_TH'));
    assert.ok(JSON.stringify(sIdx).includes('UNIQUE_SAFE_PHOTO'));

    const dsNorm = PSH.normalizeDeviceState({ blocked: ['__proto__', 'toString', 'constructor', 'bob'] }, 'alice');
    assert.deepEqual(dsNorm.blocked, ['bob']);

    const wxHtml = PSH.renderHomeWidgets({
        widgets: ['clock-weather'],
        story: { weather: { units: 'F', current: { f: 73 }, week: [{ today: true, cond: 'sunny', hi: 88, lo: 60 }] } },
        owner: { id: 'alice' },
    });
    assert.ok(wxHtml.includes('73°'));

    let refreshed = 0;
    const lockedCalls = [];
    const shState = { pop: { pov: 'alice' }, unlockedNotes: Object.assign(Object.create(null), { alice: new Set(['n1']) }) };
    const shHost = {
        state: shState,
        mem: () => m,
        saveMemory: () => {},
        refreshPopout: () => { refreshed++; },
        isPopoutOpen: () => true,
    };
    m.deviceState = { alice: { locked: false, passcode: '' } };
    PSH.handleDeviceStateMessage(shHost, 'alice', { patch: { locked: true } });
    assert.equal(refreshed, 1, 'locking with unlockedNotes forces refresh even without passcode');
    assert.equal(shState.unlockedNotes.alice, undefined);
    shHost.onDeviceLock = oid => lockedCalls.push(oid);
    PSH.syncDeviceFxWith(shHost, 'alice', ['LOCK']);
    assert.deepEqual(lockedCalls, ['alice']);
});

test('P6B.1A T4: parseTimeMin 12h/24h, storyMinutes, story TTL/rollover, sortFeedChronological & sortKey', () => {
    assert.equal(EV.parseTimeMin('12:00 AM'), 0);
    assert.equal(EV.parseTimeMin('12:30 PM'), 750);
    assert.equal(EV.parseTimeMin('2:15 p.m.'), 855);
    assert.equal(EV.parseTimeMin('09:05:30'), 545);
    assert.equal(EV.parseTimeMin('13:00 PM'), null);
    assert.equal(EV.parseTimeMin('25:00'), null);
    assert.equal(EV.parseTimeMin('14:00x'), null);

    assert.equal(EV.storyMinutes({ day: 0, time: '10:00' }), null);
    assert.equal(EV.storyMinutes({ day: -2, time: '10:00' }), null);
    assert.equal(EV.storyMinutes({ day: 'abc', time: '10:00' }), null);
    assert.equal(EV.storyMinutes({ day: true, time: '10:00' }), null);
    assert.equal(EV.storyMinutes({ day: 2 }), 1440);

    // Missing clock.time rollover & future/rewound storyMin (day 1 = 0, day 2 = 1440, day 3 = 2880).
    assert.equal(PI.isStoryActive({ storyMin: 2000, expiresStoryMin: 3440 }, { day: 1, time: '01:00' }), false);
    assert.equal(PI.isStoryActive({ storyMin: 600, expiresStoryMin: 600 + 1440 }, { day: 2 }), true);
    assert.equal(PI.isStoryActive({ storyMin: 600, expiresStoryMin: 600 + 1440 }, { day: 3 }), false);
    // clock.date fallback when day is null.
    assert.equal(PI.isStoryActive({ date: '2026-06-15', time: '10:00' }, { day: null, date: '2026-06-16', time: '09:00' }), true);
    assert.equal(PI.isStoryActive({ date: '2026-06-15', time: '10:00' }, { day: null, date: '2026-06-16', time: '11:00' }), false);
    // Wall-clock fallback & missing createdAt not refreshed to Date.now().
    const noTs = PI.normalizeSocialStory({ id: 's0', by: 'alice', text: 'hi', bg: 'url(javascript:alert(1))', viewedBy: ['alice', 'bob'] });
    assert.equal(noTs.createdAt, 0);
    assert.equal(noTs.expiresAt, null);
    assert.equal(noTs.bg, '');
    assert.deepEqual(noTs.viewedBy, ['bob']);
    assert.equal(PI.isStoryActive(noTs, null, Date.now()), false);
    assert.equal(PI.isStoryActive({ createdAt: 5000, expiresAt: 9000 }, null, 4000), false);
    assert.equal(PI.isStoryActive({ createdAt: 5000, expiresAt: 9000 }, null, 6000), true);

    // publicStoriesFor sorts ascending (chronological) by createdAt tie-break.
    const { m } = resetEnv();
    m.socialStories = [
        { id: 's_new', by: 'bob', text: 'new', createdAt: 3000, expiresAt: 50000 },
        { id: 's_old', by: 'bob', text: 'old', createdAt: 1000, expiresAt: 50000 },
    ];
    assert.deepEqual(PI.publicStoriesFor(m, 'alice', { now: 5000 }).map(s => s.id), ['s_old', 's_new']);

    // sortFeedChronological transitivity across all 6 permutations of day-only, at-only, unstamped.
    const A = { id: 'day', day: 2, time: '10:00' };
    const B = { id: 'at', at: 1_700_000_000_000 };
    const C = { id: 'none' };
    for (const perm of [[A, B, C], [A, C, B], [B, A, C], [B, C, A], [C, A, B], [C, B, A]]) {
        assert.deepEqual(PI.sortFeedChronological(perm).map(x => x.id), ['none', 'at', 'day']);
    }
    const k1 = PI.storyClockTimestamp({ day: 1, time: '00:00', at: 999_999 }).sortKey;
    const k2 = PI.storyClockTimestamp({ day: 1, time: '00:00', at: 1_000_001 }).sortKey;
    const kAt = PI.storyClockTimestamp({ at: 1_900_000_000_000 }).sortKey;
    assert.ok(k2 > k1, 'sortKey must not wrap at 1e6');
    assert.ok(k1 > kAt, 'story-clock band stays above wall-clock band');
});

test('P6B.1A T5: events triggers, T9 collisions, app-bridge sanitizeTriggers, triggerText, hotlines & baseAppOfScreen', async () => {
    const nt = EV.newTrigger('phone');
    for (const f of ['number', 'target', 'status', 'hotlineId', 'op']) assert.equal(nt[f], '');

    const env = {
        acts: [
            {},
            { what: 'dial', who: 'alice', to: ['5550199', 'hl_cat'], number: '5550199', hotlineId: 'hl_cat', target: 'hl_cat' },
            { what: 'text', who: 'alice', to: ['ana'] },
            { what: 'text', who: 'alice', to: ['pam'] },
            { what: 'text', who: 'alice', to: ['bob'] },
            { what: 'photo', who: 'alice', op: 'view' },
        ],
    };
    assert.equal(EV.triggerHolds({ type: 'phone' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'dial', hotlineId: 'hl_cat' }, env), true);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'dial', hotlineId: 'hl_other' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'dial', target: 'hl_bat' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'text', to: 'bob' }, { acts: [{ what: 'text', who: 'alice', to: ['ana'] }] }), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'text', to: 'sam' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'text', number: '262' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'photo', op: 'snap' }, env), false);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'photo', op: 'view' }, env), true);
    assert.equal(EV.triggerHolds({ type: 'phone', what: 'photo' }, env), true);

    // app-bridge sanitizeTriggers preserves newTrigger('phone') fields via dispatchAppRpc.
    const { m, s } = resetEnv();
    m.appProfiles['x-auto'] = { id: 'x-auto', label: 'Auto', permissions: { automations: 'allow' } };
    const rpc = await AB.dispatchAppRpc({
        appId: 'x-auto', owner: 'alice', method: 'automations.createEvent',
        gesture: true, dryRun: false, confirmFn: async () => true,
        payload: {
            name: 'Dial watch', prompt: 'Ping',
            triggers: [{ type: 'phone', what: 'dial', who: 'alice', number: '555-0199', target: 't1', status: 'answered', hotlineId: 'hl_1', op: 'dial' }],
        },
    }, { mem: m, settings: s, runtime: AB.createBridgeRuntime(), save: () => {} });
    assert.equal(rpc.ok, true, JSON.stringify(rpc));
    const savedTr = m.events.find(e => e && e.name === 'Dial watch')?.triggers?.[0];
    assert.ok(savedTr, 'expected sanitized trigger stored on created event');
    assert.equal(savedTr.number, '555-0199');
    assert.equal(savedTr.target, 't1');
    assert.equal(savedTr.status, 'answered');
    assert.equal(savedTr.hotlineId, 'hl_1');
    assert.equal(savedTr.op, 'dial');

    // triggerText formatting.
    const tt = EV.triggerText({ type: 'phone', what: 'dial', who: 'alice', number: '555-0199', target: 'desk', hotlineId: 'hl_1', status: 'answered', op: 'dial' });
    for (const part of ['555-0199', 'desk', 'hl_1', 'answered']) assert.ok(tt.includes(part), `missing ${part} in ${tt}`);
    const ttMissing = EV.triggerText({ type: 'phone', who: 'alice' });
    assert.ok(!ttMissing.includes('undefined'));

    // normalizeDialNumber edge cases.
    for (const bad of [NaN, Infinity, -Infinity, 1e21, '+', '*#', '   ']) {
        assert.equal(EV.normalizeDialNumber(bad), '', `expected empty for ${String(bad)}`);
    }

    // normalizeHotline / normalizeHotlines / publicHotlinesFor.
    const longNum = '1'.repeat(60);
    const hl = PI.normalizeHotline({ number: longNum, label: 'Long', hideFromMe: true });
    assert.equal(hl.number.length, 60);
    assert.equal(hl.hideFromMe, true);
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `h${i}`, number: `555-${1000 + i}`, label: `L${i}` }));
    many.push({ id: 'h_dup', number: '555-1000', label: 'Dup' });
    assert.equal(PI.normalizeHotlines(many).length, 100);
    m.hotlines = [
        { id: 'h_hm', number: '555-0001', label: 'Hidden', hideFromMe: true, dialedBy: ['alice'], response: 'R', setFlag: 'F', eventId: 'E' },
        { id: 'h_sp', number: '555-VESPERA', label: 'Line' },
        { id: 'h_ok', number: '555-0002', label: 'Info', response: 'R', setFlag: 'F', eventId: 'E', dialedBy: ['alice'] },
        { id: 'h_ok2', number: '5550002', label: 'Info Dup' },
    ];
    const pubH = PI.publicHotlinesFor(m, 'alice', { hasSpoiler: t => /VESPERA/i.test(t) });
    assert.equal(pubH.length, 1);
    assert.equal(pubH[0].id, 'h_ok');
    for (const priv of ['hideFromMe', 'response', 'setFlag', 'eventId', 'dialedBy']) assert.equal(pubH[0][priv], undefined);
    assert.equal(PI.publicHotlinesFor(m, '', { hasSpoiler: t => /VESPERA/i.test(t) }).length, 1);
    assert.equal(PI.publicHotlinesFor(m, 'alice', { snooping: true, hasSpoiler: t => /VESPERA/i.test(t) }).some(h => h.id === 'h_hm'), false);

    // baseAppOfScreen (2A note #9).
    assert.equal(NOTIF.baseAppOfScreen('mail-s-0'), 'mail');
    assert.equal(NOTIF.baseAppOfScreen('mail-d-2'), 'mail');
    assert.equal(NOTIF.baseAppOfScreen('mail-compose'), 'mail');
    assert.equal(NOTIF.baseAppOfScreen('forum-new'), 'forum');
    assert.equal(NOTIF.baseAppOfScreen('browser-reader'), 'browser');
    assert.equal(NOTIF.baseAppOfScreen('chats-new'), 'chats');
    assert.equal(NOTIF.baseAppOfScreen('contact-new'), 'contacts');
    assert.equal(NOTIF.baseAppOfScreen('contact-c-0'), 'contacts');
    assert.equal(NOTIF.baseAppOfScreen('news'), 'news');
    assert.equal(NOTIF.baseAppOfScreen('my-new', new Set(['my-new'])), 'my-new');
});

test('P6B.1A T6: weather invariants, areaDays, customConditions, numOrNull, sun/moon/isNight, legacy upgrade & timeline', () => {
    // Storm streak <= MAX_STORM_STREAK (4).
    const cat = WX.condCatalog();
    for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
        const w = {};
        let d = '2026-07-01';
        for (let i = 0; i < 6; i++) {
            WX.updateWeather(w, d, { climate: 'tropical', seed, multiDayStorms: true });
            d = WX.addDays(d, 7);
        }
        let run = 0;
        for (const k of Object.keys(w.days).sort()) {
            const bad = !!(cat[w.days[k].cond] && cat[w.days[k].cond].bad);
            run = bad ? run + 1 : 0;
            assert.ok(run <= WX.MAX_STORM_STREAK, `streak ${run} exceeded cap for ${seed}`);
        }
    }

    // setWeatherDay / clearWeatherDay: BAD_KEYS, invalid ISO, invalid cond no orphan, hi<lo, C<->F, primaryLocation, cap.
    const w = { days: { '2026-06-15': { cond: 'sunny', hi: 75, lo: 55, src: 'model' } } };
    for (const bad of ['__proto__', 'constructor', 'toString']) {
        assert.equal(WX.setWeatherDay(w, '2026-06-15', { cond: 'storm' }, { area: bad }), null);
        assert.equal(WX.clearWeatherDay(w, '2026-06-15', { area: bad }), false);
    }
    assert.equal(w.days['2026-06-15'].cond, 'sunny');
    assert.equal(WX.setWeatherDay(w, '2026-13-99', { cond: 'rain' }), null);
    assert.equal(WX.setWeatherDay(w, '2026-06-15', { cond: 'no_such_cond' }, { area: 'OrphanBay' }), null);
    assert.equal(w.areaDays?.orphanbay, undefined);
    const swapped = WX.setWeatherDay(w, '2026-06-16', { cond: 'cloudy', hi: null, lo: 80 });
    assert.ok(swapped.lo <= swapped.hi);
    const cDay = WX.setWeatherDay(w, '2026-06-17', { cond: 'sunny', hi: 20, lo: 10, units: 'C' });
    assert.equal(cDay.hi, 68);
    assert.equal(cDay.lo, 50);
    WX.setWeatherDay(w, '2026-06-18', { cond: 'fog', hi: 60, lo: 50 }, { area: 'Harbor', primaryLocation: 'Harbor' });
    assert.equal(w.days['2026-06-18'].cond, 'fog');
    assert.equal(w.areaDays?.harbor, undefined);
    for (let i = 0; i < WX.MAX_WEATHER_AREAS; i++) {
        assert.ok(WX.setWeatherDay(w, '2026-06-15', { cond: 'rain', hi: 60, lo: 50 }, { area: `zone${i}` }));
    }
    assert.equal(WX.setWeatherDay(w, '2026-06-15', { cond: 'rain' }, { area: 'zone_over' }), null);

    // buildWeatherModel honors areaDays[primaryLoc] and returns pinnedDates/pinnedAreaDates/pinnedEntries.
    const wmStore = {
        days: { '2026-06-15': { cond: 'sunny', hi: 75, lo: 55, src: 'user' } },
        areaDays: {
            harbor: { '2026-06-15': { cond: 'fog', hi: 62, lo: 52, src: 'user' } },
            docks: { '2026-06-19': { cond: 'storm', hi: 58, lo: 48, src: 'user' } },
        },
    };
    const model = WX.buildWeatherModel(wmStore, { today: '2026-06-15', location: 'Harbor', area: 'Harbor' });
    assert.equal(model.current.cond, 'fog');
    assert.equal(model.current.hi, 62);
    assert.deepEqual(model.pinnedDates, ['2026-06-15', '2026-06-19']);
    assert.deepEqual(model.pinnedAreaDates.docks, ['2026-06-19']);
    assert.ok(model.pinnedEntries.some(e => e.date === '2026-06-19' && e.area === 'docks'));

    // areaDay doesn't copy global src: 'user' onto shifted row, safe against own __proto__ and non-plain override.
    const shifted = WX.areaDay(JSON.parse('{"cond":"sunny","hi":70,"lo":50,"src":"user","__proto__":{"p":1}}'), '2026-06-15', 'Uptown', {
        w: { areaDays: { uptown: { '2026-06-15': 'not-plain' } } },
    });
    assert.equal(shifted.src, 'model');
    assert.equal(shifted.p, undefined);

    // sanitizeCustomConditions & parseCond word boundary.
    const zwj = '👩\u200d🚀\u200d🌈'.repeat(2);
    const rawCustom = [
        { id: 'sunny', label: 'Override' },
        { id: 'acid_rain', label: 'OverrideGenre' },
        { id: {}, label: 'Obj' },
        { id: 'ash', label: '<b>Ash</b>', icon: zwj, sky: 'bad sky!', advisory: '<script>x</script>Watch' },
        ...Array.from({ length: 30 }, (_, i) => ({ id: `cc_${i}`, label: `Cond ${i}` })),
    ];
    const sc = WX.sanitizeCustomConditions(rawCustom);
    assert.equal(sc.length, WX.MAX_CUSTOM_CONDITIONS);
    assert.equal(sc[0].id, 'ash');
    assert.equal(sc[0].label, 'Ash');
    assert.equal(sc[0].sky, '');
    assert.ok(!sc[0].advisory.includes('<script>'));
    assert.ok(!/[\uD800-\uDBFF]$/.test(sc[0].icon), 'no split surrogate pair');
    assert.notEqual(WX.parseCond('fashion show', sc), 'ash');
    assert.equal(WX.parseCond('thick ash falling', sc), 'ash');

    // numOrNull, feelsLikeF, toF, hourlyCurve bounds, advisoriesFor, sunTimes, isNight, moonPhase, 4-digit ISO, weatherNote.
    assert.equal(WX.toF(true, 'F'), null);
    assert.equal(WX.toF([], 'F'), null);
    assert.equal(WX.toF('   ', 'F'), null);
    assert.equal(WX.feelsLikeF(Infinity), null);
    assert.equal(WX.feelsLikeF(''), null);
    assert.equal(WX.feelsLikeF(false), null);
    assert.deepEqual(WX.advisoriesFor({ cond: 'sunny', hi: null, lo: null, advisory: '   ' }), []);
    const hcNull = WX.hourlyCurve({ cond: 'sunny', hi: null, lo: null }, '2026-06-15');
    assert.equal(hcNull.length, 24);
    assert.ok(hcNull.every(h => h.f >= 56 && h.f <= 68), 'null hi/lo must not coerce to 0F');
    const hc = WX.hourlyCurve({ cond: 'sunny', hi: 80, lo: 60 }, '2026-06-15');
    assert.equal(hc.length, 24);
    assert.ok(hc.every(h => h.f >= 60 && h.f <= 80));
    const sunN = WX.sunTimes('2026-06-21', { hemisphere: 'north', climate: 'subarctic' });
    const sunS = WX.sunTimes('2026-06-21', { hemisphere: 'south', climate: 'subarctic' });
    assert.ok(sunN.dayLengthMin > sunS.dayLengthMin);
    assert.equal(WX.isNight('00:30', { dayStartHour: 0, nightStartHour: 18 }), false);
    assert.equal(WX.isNight('11:00 PM', { dayStartHour: 7, nightStartHour: 18 }), true);
    assert.ok(WX.moonPhase('2026-06-15').phase < 1);
    assert.equal(WX.addDays('0099-12-31', 1), '0100-01-01');
    assert.ok(!WX.weatherNote({ days: { '2026-06-15': { cond: 'bad\ncond', hi: 70, lo: 50 } } }, '2026-06-15').includes('bad\ncond'));

    // Legacy w.hemisphere === undefined / multiDayStorms === undefined upgrade keeps north/false days and regenerates on south.
    const legW = {
        climate: 'temperate',
        days: {
            '2026-06-15': { cond: 'fog', hi: 60, lo: 50, src: 'model' },
            '2026-06-16': { cond: 'fog', hi: 61, lo: 51, src: 'model' },
        },
    };
    WX.updateWeather(legW, '2026-06-15', { climate: 'temperate', hemisphere: 'north', multiDayStorms: false });
    assert.equal(legW.days['2026-06-16'].cond, 'fog');
    const legSouth = {
        climate: 'temperate',
        days: { '2026-06-15': { cond: 'heat', hi: 99, lo: 80, src: 'model' } },
    };
    WX.updateWeather(legSouth, '2026-06-15', { climate: 'temperate', hemisphere: 'south', multiDayStorms: false });
    assert.ok(legSouth.days['2026-06-15'].hi < 80, 'legacy store upgraded to south regenerates model day');

    // ARCS.buildStoryTimeline includes m.weather.areaDays src === 'user' and skips BAD_KEYS.
    const { m } = resetEnv();
    m.weather = JSON.parse('{"areaDays":{"__proto__":{"2026-06-15":{"cond":"rain","src":"user"}},"docks":{"2026-06-15":{"cond":"storm","hi":60,"lo":50,"src":"user"},"2026-06-16":{"cond":"sunny","src":"model"}}}}');
    const tl = ARCS.buildStoryTimeline(m, { weatherConds: WX.condCatalog() });
    const allItems = [...tl.days.flatMap(d => d.items || []), ...(tl.beyond || []), ...(tl.unscheduled || [])];
    assert.ok(allItems.some(it => it.refKey === 'wx:docks:2026-06-15' && it.area === 'docks'));
    assert.ok(!allItems.some(it => it.refKey === 'wx:docks:2026-06-16'));
    assert.ok(!allItems.some(it => String(it.refKey || '').includes('__proto__')));
});

test('P6B.1A T7: media.js it.named, BMP magic bytes, chat cutoff/order shrink & preset emojiBank/triggers', () => {
    const lib = new MediaLibrary();
    lib.chatId = 'c1'; lib.chatKey = 'c1';
    lib.cast = [{ id: 'alice', name: 'Alice', handle: 'alice' }];
    lib.castIds = new Set(['alice']);
    lib.renamed = { ali: 'alice' };
    lib.store = {
        items: {
            '/m/1.png': { owner: 'alice', kind: 'photo', desc: 'coffee' },
            '/m/2.png': { owner: '', kind: 'photo', desc: 'coffee' },
            '/m/3.png': { owner: 'alice', kind: 'photo', desc: 'coffee' },
            '/m/5.png': { desc: '   ' },
            '/m/6.png': { owner: 'alice', kind: 'photo', desc: '10:30 (a) coffee (b)' },
            '/m/7.png': { kind: 'meme' },
        },
        files: {}, redirects: {}, tidied: {},
    };
    lib.raw = [
        { src: 'phonesim', folder: LIB_FOLDER, file: 'bob__SOCIAL__alice-coffee.png', url: '/m/1.png' },
        { src: 'phonesim', folder: LIB_FOLDER, file: 'bob__SOCIAL__coffee.png', url: '/m/2.png' },
        { src: 'phonesim', folder: LIB_FOLDER, file: 'ali__SOCIAL__alice-coffee.png', url: '/m/3.png' },
        { src: 'folder', folder: 'misc', file: 'SOCIAL_alice-coffee.png', url: '/m/4.png' },
        { src: 'folder', folder: 'misc', file: 'SOCIAL__alice.png', url: '/m/5.png' },
        { src: 'folder', folder: 'misc', file: 'IMG_0001.png', url: '/m/6.png' },
        { src: 'phonesim', folder: LIB_FOLDER, file: 'shared__photo__coffee__12345678.png', url: '/m/7.png' },
    ];
    lib.rebuild();
    assert.equal(lib.byKey.get('/m/1.png').named, false, 'mismatched owner prefix in LIB_FOLDER');
    assert.equal(lib.byKey.get('/m/2.png').named, false, 'empty owner must not strip prefix');
    assert.equal(lib.byKey.get('/m/3.png').named, true, 'renamed owner prefix accepted');
    assert.equal(lib.byKey.get('/m/4.png').named, false, 'single _ must not match __');
    assert.equal(lib.byKey.get('/m/5.png').needsDesc, true, 'whitespace desc still needsDesc');
    assert.ok(lib.byKey.get('/m/6.png').schemaName.includes('coffee'), 'non-greedy paren strip preserves coffee');
    assert.equal(lib.byKey.get('/m/7.png').named, false, 'kind override without desc invalidates canonical match');

    // BMP magic-byte validation.
    assert.equal(PI.detectRasterBytesMime(new TextEncoder().encode('BM<svg xmlns="http://www.w3.org/2000/svg"></svg>')), '');
    const bmp = new Uint8Array(26);
    bmp[0] = 0x42; bmp[1] = 0x4d;
    bmp[10] = 26; // pixel offset = 26, reserved bytes 6..9 = 0
    assert.equal(PI.detectRasterBytesMime(bmp), 'image/bmp');
    bmp[6] = 1;
    assert.equal(PI.detectRasterBytesMime(bmp), '');

    // computeDeleteChatCutoff & nextUserRecordOrder after ST chat shrink.
    assert.equal(PI.computeDeleteChatCutoff([{ _order: null }], '', 0), 0);
    const shrinkM = { hiddenChats: { alice: { 'D:alice+bob': 9.9 } }, blocks: {} };
    const nextOrd = PI.nextUserRecordOrder(shrinkM, 2, 'D:alice+bob');
    assert.ok(nextOrd > 9.9, `expected order > 9.9 after shrink, got ${nextOrd}`);

    // All 7 EMOJI_BANKS.modern mood keys in DEFAULT_LIBRARY.emojiBank & emojiTriggers.
    const modernKeys = Object.keys(PT.EMOJI_BANKS.modern).filter(k => !['id', 'label', 'reactions'].includes(k));
    assert.equal(modernKeys.length, 7);
    for (const k of modernKeys) {
        assert.deepEqual(DEFAULT_LIBRARY.emojiBank[k], [...PT.EMOJI_BANKS.modern[k]], `mismatch in emojiBank.${k}`);
        assert.ok(Object.prototype.hasOwnProperty.call(DEFAULT_LIBRARY.emojiTriggers, k), `missing emojiTrigger key ${k}`);
        assert.ok(Array.isArray(DEFAULT_LIBRARY.emojiBank[DEFAULT_LIBRARY.emojiTriggers[k]]), `invalid emojiTrigger target for ${k}`);
    }
    assert.equal(DEFAULT_LIBRARY.emojiTriggers.laugh, 'laugh');
    assert.equal(DEFAULT_LIBRARY.emojiTriggers.shock, 'shock');
});

test('P6B.1A T8: App Kits runtime execution in vm (forum, shop, game)', async () => {
    function makeKitEnv(phxExtra = {}) {
        const sent = [];
        const saved = [];
        const listeners = new Map();
        const winListeners = new Map();
        const els = new Map();
        const timers = new Map();
        let nextTimer = 1;
        const cleared = [];
        const mkNode = id => {
            const n = {
                id, value: '', checked: false, placeholder: '', textContent: '', innerHTML: '',
                clientWidth: 240, clientHeight: 240, selectionStart: 0, focused: 0, sel: null,
                style: {}, children: [], _ls: new Map(),
                addEventListener(ev, fn) { n._ls.set(ev, fn); },
                appendChild(ch) { n.children.push(ch); },
                focus() { n.focused++; },
                setSelectionRange(a, b) { n.sel = [a, b]; },
            };
            return n;
        };
        const getEl = id => { if (!els.has(id)) els.set(id, mkNode(id)); return els.get(id); };
        const app = {
            innerHTML: '',
            addEventListener(ev, fn) { listeners.set(ev, fn); },
            querySelectorAll() { return []; },
        };
        const document = {
            activeElement: null,
            getElementById: id => (id === 'app' ? app : null),
            querySelector: sel => (sel.startsWith('#') ? getEl(sel.slice(1)) : null),
            createElement: () => mkNode('div'),
        };
        const window = { addEventListener(ev, fn) { winListeners.set(ev, fn); } };
        const PHX = Object.assign({
            app: { id: 'x-t', label: 'TestApp' },
            owner: { id: 'alice', name: 'Alice', handle: 'alice' },
            names: { alice: 'Alice', bob: 'Bob' },
            data: {},
            state: {},
            levers: {},
            send: (kind, payload) => sent.push({ kind, payload }),
            save: st => saved.push(JSON.parse(JSON.stringify(st))),
        }, phxExtra);
        const ctx = vm.createContext({
            PHX, document, window, Math, Date, Promise, Set, Array, Object, Number, String,
            setInterval: fn => { const id = nextTimer++; timers.set(id, fn); return id; },
            clearInterval: id => { cleared.push(id); timers.delete(id); },
        });
        const click = (attr, dataset = {}) => {
            const target = { closest: sel => (sel === `[${attr}]` ? { dataset } : null) };
            listeners.get('click')({ target });
        };
        return { ctx, app, document, sent, saved, listeners, winListeners, getEl, timers, cleared, click };
    }
    const tick = () => new Promise(r => setTimeout(r, 10));

    // --- FORUM ---
    const appHash = PI.hash32('topsecret');
    const bHash = PI.hash32('inner');
    const fKit = KITS.kitCode('forum', JSON.parse(`{"passHash":"${appHash}","__proto__":{"bad":1}}`));
    const fEnv = makeKitEnv({
        state: JSON.parse('{"anonHandle":"stale","unlockedBoards":["__app__","b:0"],"__proto__":{"polluted":true}}'),
        data: {
            boards: [
                null,
                { id: 'sec', name: 'Secret', about: 'SECRET_ABOUT_TEXT', passHash: bHash, threads: [null, { id: 't1', title: 'HiddenT', by: 'bob', posts: [null, { by: 'bob', text: 'hi' }] }] },
                { id: 'nohash', name: 'Sealed', about: 'SEALED_ABOUT', gated: true, threads: [] },
            ],
        },
    });
    vm.runInContext(fKit.js, fEnv.ctx);
    assert.ok(fEnv.app.innerHTML.includes('data-unlock="__app__"'), 'legacy __app__ key does not unlock hash-keyed app');
    fEnv.getEl('gp').value = '   ';
    fEnv.click('data-unlock', { unlock: '__app__' });
    assert.ok(fEnv.app.innerHTML.includes('Enter a passphrase.'));
    fEnv.getEl('gp').value = 'TOPSECRET';
    fEnv.click('data-unlock', { unlock: '__app__' });
    assert.ok(fEnv.saved.at(-1).unlockedBoards.includes(`app:${appHash}`));
    assert.equal(fEnv.saved.at(-1).anonHandle, undefined);
    assert.equal(fEnv.saved.at(-1).polluted, undefined);
    assert.ok(!fEnv.app.innerHTML.includes('SECRET_ABOUT_TEXT'));
    assert.ok(!fEnv.app.innerHTML.includes('SEALED_ABOUT'));
    // Gated board with no hash fails closed.
    fEnv.click('data-b', { b: '1' });
    fEnv.getEl('gp').value = 'anything';
    fEnv.click('data-unlock', { unlock: 'b:1' });
    assert.ok(fEnv.app.innerHTML.includes('cannot be unlocked'));
    // Locked board blocks view.t & data-reply until unlocked.
    fEnv.click('data-b', { b: '0' });
    fEnv.click('data-t', { t: '1' });
    assert.ok(!fEnv.app.innerHTML.includes('HiddenT'));
    fEnv.getEl('gp').value = 'inner';
    fEnv.click('data-unlock', { unlock: 'b:0' });
    assert.ok(fEnv.app.innerHTML.includes('SECRET_ABOUT_TEXT'));
    fEnv.click('data-t', { t: '1' });
    fEnv.getEl('an-on').checked = true;
    fEnv.getEl('an-h').value = 'shade';
    fEnv.listeners.get('change')({ target: { id: 'an-on' } });
    assert.ok(fEnv.getEl('re').placeholder.includes('shade'));
    fEnv.getEl('re').value = 'hello';
    fEnv.click('data-reply');
    assert.equal(fEnv.sent[0].payload.anon, true);
    assert.equal(fEnv.sent[0].payload.anonHandle, 'shade');

    // --- SHOP ---
    assert.equal(KITS.canTransitionOrderStatus('placed', 'delivered'), true);
    assert.equal(KITS.canTransitionOrderStatus('placed', 'cancelled'), true);
    assert.equal(KITS.canTransitionOrderStatus('delivered', 'placed'), false);
    assert.equal(KITS.canTransitionOrderStatus('cancelled', 'preparing'), false);
    assert.equal(KITS.canTransitionOrderStatus('preparing', 'placed'), false);

    let imgCalls = 0;
    let payResolver;
    let capMode = 'allow';
    let balCalls = 0;
    const sKit = KITS.kitCode('shop', { currency: '$' });
    assert.ok(sKit.css.includes('#2563eb') && sKit.css.includes('.dice{') && sKit.css.includes('color:var(--phx-ink,#eef2f7)'));
    const sEnv = makeKitEnv({
        data: {
            catalog: [
                { id: 'i0', name: 'Tea', price: 5, img: TINY_PNG_DATA_URL },
                { id: 'i1', name: 'Free', price: -99, img: 'img_busy' },
                { id: 'i2', name: 'Bad', price: NaN },
            ],
            orders: [{ id: 'o1', by: 'alice', status: 'placed', total: 5, items: [null, { name: 'Tea', n: 1 }] }],
        },
        capabilities: async () => ({ permissions: { wallet: capMode }, registered: [{ namespace: 'wallet' }] }),
        wallet: {
            balance: async () => { balCalls++; return { balance: 20 }; },
            pay: () => new Promise(r => { payResolver = r; }),
        },
        images: {
            get: async () => { imgCalls++; return imgCalls === 1 ? { ok: false, code: 'busy' } : TINY_PNG_DATA_URL; },
        },
    });
    vm.runInContext(sKit.js, sEnv.ctx);
    assert.ok(sEnv.app.innerHTML.includes(TINY_PNG_DATA_URL), 'inline data: image rendered on first draw');
    assert.ok(!sEnv.app.innerHTML.includes('-99') && !sEnv.app.innerHTML.includes('NaN'));
    const qEl = sEnv.getEl('q');
    qEl.selectionStart = 2;
    sEnv.document.activeElement = qEl;
    await tick();
    assert.equal(balCalls, 1);
    assert.ok(imgCalls >= 2, 'transient busy image is retried rather than cached empty');
    assert.ok(qEl.focused > 0 && qEl.sel[0] === 2, 'drawKeepFocus restores #q focus and caret');
    sEnv.document.activeElement = null;
    sEnv.click('data-add', { add: 'toString' });
    sEnv.click('data-add', { add: '0' });
    sEnv.click('data-tab', { tab: 'cart' });
    sEnv.getEl('note').value = 'Leave at door';
    sEnv.click('data-buy');
    // Cart edit blocked while buying.
    sEnv.click('data-add', { add: '0' });
    await tick();
    payResolver(false);
    await tick();
    assert.ok(sEnv.app.innerHTML.includes('Payment declined.'));
    assert.ok(sEnv.app.innerHTML.includes('Leave at door'), 'note preserved on failure');
    assert.ok(sEnv.app.innerHTML.includes('Total $5.00'), 'cart edit blocked while buying');
    // Non-finite balance fallback & permission_denied unlinked fallback.
    sEnv.click('data-buy');
    await tick();
    payResolver({ ok: true, balance: Infinity });
    await tick();
    assert.equal(sEnv.sent.at(-1).payload.paidVia, 'wallet');
    assert.ok(sEnv.app.innerHTML.includes('$15.00'));
    // Forward-only data-adv.
    sEnv.click('data-adv', { adv: 'o1', next: 'delivered' });
    sEnv.click('data-adv', { adv: 'o1', next: 'placed' });
    assert.equal(sEnv.sent.filter(x => x.payload.op === 'status').length, 1);
    // wallet permission_denied -> unlinked fallback; capMode 'off' skips pay.
    sEnv.click('data-add', { add: '0' });
    sEnv.click('data-buy');
    await tick();
    payResolver({ ok: false, code: 'permission_denied' });
    await tick();
    assert.equal(sEnv.sent.at(-1).payload.paidVia, 'unlinked');
    capMode = 'off';
    const beforeOff = sEnv.sent.length;
    sEnv.click('data-add', { add: '0' });
    sEnv.click('data-buy');
    await tick();
    assert.equal(sEnv.sent.length, beforeOff + 1);
    assert.equal(sEnv.sent.at(-1).payload.paidVia, 'unlinked');

    // --- GAME ---
    const gKit = KITS.kitCode('game', { seconds: 12.6, difficulty: 'easy', variant: 'dice' });
    const gEnv = makeKitEnv({
        data: {
            scores: [
                null,
                { by: 'bob', score: NaN, game: 'dice' },
                { by: 'bob', score: Infinity, game: 'dice' },
                { by: 'bob', score: 42, game: 'dice' },
                { by: 'carol', score: null, game: 'dice' },
            ],
        },
    });
    vm.runInContext(gKit.js, gEnv.ctx);
    assert.ok(gEnv.app.innerHTML.includes('<h1>Dice Duel</h1>'));
    gEnv.click('data-droll');
    assert.ok(gEnv.app.innerHTML.includes('Reroll (2)'), 'easy Dice Duel grants 2 rerolls');
    gEnv.click('data-dhold', { dhold: 'toString' });
    gEnv.click('data-tab', { tab: 'top' });
    assert.ok(gEnv.app.innerHTML.includes('42') && !gEnv.app.innerHTML.includes('NaN') && !gEnv.app.innerHTML.includes('carol'));
    gEnv.click('data-var', { var: 'tap' });
    gEnv.click('data-tab', { tab: 'play' });
    assert.ok(gEnv.app.innerHTML.includes('13s'), 'seconds rounded to 13');
    gEnv.click('data-start');
    assert.equal(gEnv.timers.size, 1);
    gEnv.winListeners.get('pagehide')();
    assert.equal(gEnv.timers.size, 0, 'pagehide clears active interval');
    assert.ok(gEnv.cleared.length >= 1);
});

test('P6B.1B T1: blocked_by neutrality, group-only outreach, flushBatch/fireEvent short-circuit & block SSOT', async () => {
    const { m, s } = resetEnv();
    s.ai.replies = false;
    // Bob blocks Alice -> Alice sees neutral unavailable status (never "blocked you").
    IDX.setContactBlocked('bob', 'alice', true, { refresh: false });
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    posted.length = 0;
    assert.equal(await IDX.phoneSend('hey bob'), false);
    const stMsg = posted.find(x => x.phxStatus);
    assert.equal(stMsg.phxStatus, 'Unavailable');
    assert.equal(stMsg.blocked, false);
    assert.equal(stMsg.reason, 'unavailable');
    assert.ok(!/blocked/i.test(stMsg.error));

    posted.length = 0;
    assert.equal(await IDX.phoneCall('bob'), false);
    const cMsg = posted.find(x => x.phxCall);
    assert.equal(cMsg.blocked, false);
    assert.equal(cMsg.status, 'no_answer');
    assert.equal(cMsg.reason, 'unavailable');
    assert.ok(!/blocked/i.test(cMsg.error));

    // Dialing blocked contact by number is also neutral.
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0102' });
    const dMsg = posted.find(x => x.phxCall);
    assert.equal(dMsg.blocked, false);
    assert.equal(dMsg.status, 'no_answer');
    assert.equal(dMsg.reason, 'unavailable');

    // leaveVoicemail (including resolving number without cid), replyWithText, mail, share dm, viewStory.
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'leaveVoicemail', number: '555-0102', transcript: 'Hi Bob' });
    assert.equal(m.appState?.bob?.voicemails?.length || 0, 0);
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'replyWithText', cid: 'bob', text: 'Busy' });
    assert.equal(Object.keys(m.blocks).length, 0);
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'send', to: 'bob', subject: 'Hi', body: 'Test' });
    assert.equal(m.appState?.alice?.mail?.sent?.length || 0, 0);
    posted.length = 0;
    await sendPhx({ phx: 'share', owner: 'alice', target: 'dm', to: 'bob', item: { kind: 'news', title: 'News' } });
    const shMsg = posted.find(x => x.phxShare)?.phxShare;
    assert.equal(shMsg?.ok, false);
    assert.equal(shMsg?.reason, 'unavailable');
    assert.equal(shMsg?.blocked, false);

    m.socialStories = [PI.normalizeSocialStory({ id: 'st_bob', by: 'bob', text: 'Harbor', day: 3, time: '13:00', createdAt: Date.now() })];
    await sendPhx({ phx: 'social', owner: 'alice', op: 'viewStory', id: 'st_bob' });
    assert.equal(m.socialStories[0].viewedBy.includes('alice'), false);

    // onAppSchedule filters blocked `with` participants.
    const sched = IDX.onAppSchedule('alice', { op: 'create', id: 'mtg1', title: 'Sync', date: '2026-06-18', time: '10:00', with: ['bob', 'carol'] });
    assert.ok(sched && sched.ok);
    const booked = m.appSchedule.find(b => b.id === 'mtg1');
    assert.deepEqual(booked.with, ['carol']);

    // Group-only outreach is exempted from DM block filtering (unlike text outreach).
    let aiCalls = 0;
    stCtx.generateRaw = async () => {
        aiCalls++;
        return JSON.stringify({ summary: 'Group ping', phones: ['[[PHONE:ALICE:GROUP=Lab Crew]]\n[bob] 14:05** Afternoon team'] });
    };
    m.cast.bob.outreach = { enabled: true, channels: ['text'], target: 'picked', picked: ['alice'], mode: 'surprise' };
    assert.equal(await IDX.sendOutreach('bob', { manual: true }), false);
    assert.equal(aiCalls, 0);
    m.cast.bob.outreach = { enabled: true, channels: ['group'], target: 'picked', picked: ['alice'], mode: 'surprise' };
    assert.equal(await IDX.sendOutreach('bob', { manual: true }), true);
    assert.equal(aiCalls, 1);

    // filterBlockedEventApps filters batchOf outreachFrom and item-level senders.
    const filteredApps = PAA.filterBlockedEventApps(m, [
        { owner: 'alice', app: 'mail', items: [{ fromId: 'bob', subject: 'No' }, { fromId: 'carol', subject: 'Yes' }] },
        { owner: 'carol', app: 'mail', items: [{ fromId: 'bob', subject: 'Fine' }] },
    ], { id: 'batch:1', batchOf: [{ id: 'e1', outreachFrom: 'bob' }] });
    assert.equal(filteredApps.some(a => a.owner === 'alice' && a.items.some(i => i.subject === 'No')), false);
    assert.equal(filteredApps.some(a => a.owner === 'carol'), true);
    const itemFiltered = PAA.filterBlockedEventApps(m, [
        { owner: 'alice', app: 'mail', items: [{ from: 'bob', subject: 'Drop' }, { from: 'carol', subject: 'Keep' }] },
    ], { id: 'ev_mix' });
    assert.deepEqual(itemFiltered[0].items.map(i => i.subject), ['Keep']);

    // flushBatch drops fully blocked outreach events before calling AI.
    aiCalls = 0;
    IDX.state.batch = [{ ev: { id: 'outreach:bob', outreachFrom: 'bob', channels: ['text'], outputs: ['dm'], reach: 'private', targets: ['alice'], name: 'Bob DM', prompt: 'hi' }, quiet: true }];
    assert.equal(await IDX.flushBatch(), 0);
    assert.equal(aiCalls, 0);

    // fireEvent short-circuits when all returned scripts/apps are blocked (no eventLog/queue/flag).
    const logBefore = m.eventLog.length;
    const qBefore = m.queue.length;
    stCtx.generateRaw = async () => JSON.stringify({
        summary: 'Blocked DM',
        phones: ['[[PHONE:ALICE:WITH=bob]]\n[bob] 14:10** Blocked'],
        apps: [{ owner: 'alice', app: 'mail', items: [{ fromId: 'bob', subject: 'Blocked mail' }] }],
    });
    const evMix = EV.newEvent({ id: 'ev_blk', name: 'Mixed', reach: 'mixed', mode: 'surprise', prompt: 'Ping' });
    assert.equal(await IDX.fireEvent(evMix, { manual: true, quiet: true }), false);
    assert.equal(m.eventLog.length, logBefore);
    assert.equal(m.queue.length, qBefore);

    // Post-await block re-check on phoneSend and phoneCall.
    IDX.setContactBlocked('bob', 'alice', false, { refresh: false });
    s.ai.replies = true;
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    stCtx.generateRaw = async () => {
        IDX.setContactBlocked('bob', 'alice', true, { refresh: false });
        return JSON.stringify({ script: '[bob] 14:12** Should not land', summary: 'nope' });
    };
    assert.equal(await IDX.phoneSend('mid-flight'), false);
    assert.ok(!JSON.stringify(m.blocks).includes('Should not land'));

    IDX.setContactBlocked('bob', 'alice', false, { refresh: false });
    stCtx.generateRaw = async () => {
        IDX.setContactBlocked('bob', 'alice', true, { refresh: false });
        return JSON.stringify({ answered: true, transcript: 'Late pickup' });
    };
    assert.equal(await IDX.phoneCall('bob'), false);
    assert.ok(!JSON.stringify(m.blocks).includes('Late pickup'));
});

test('P6B.1B T2: unsend, msgop/delchat/openchat membership, compose library-group safety, forward, share group & attach', async () => {
    const { m, s } = resetEnv();
    s.ai.replies = false;
    m.blocks.b1 = { key: 'b1', kind: 'user', pov: 'alice', mesId: 0, order: 0.01, script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 14:01** My line [+👍]\n[bob] 14:02** Bob line' };
    m.blocks.b2 = { key: 'b2', kind: 'user', pov: 'bob', mesId: 0, order: 0.02, script: '[[PHONE:BOB:WITH=carol]]\n[bob] 14:03** Private BC' };
    IDX.rebuildEngine();

    // Unsend rejects Bob's line, empty ckey, and empty raw; preserves trailing [+...].
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'unsend', ckey: 'D:alice+bob', raw: 'Bob line' });
    assert.ok(m.blocks.b1.script.includes('Bob line'));
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'unsend', ckey: '', raw: 'My line' });
    assert.ok(m.blocks.b1.script.includes('My line'));
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'unsend', ckey: 'D:alice+bob', raw: '   ' });
    assert.ok(m.blocks.b1.script.includes('My line'));
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'unsend', ckey: 'D:alice+bob', raw: 'My line' });
    assert.ok(!m.blocks.b1.script.includes('My line'));
    assert.ok(m.blocks.b1.script.includes('[+👍]'), 'trailing reaction preserved');

    // Cross-chat msgop, delchat, and openchat rejected.
    await sendPhx({ phx: 'msgop', owner: 'alice', op: 'delete', ckey: 'D:bob+carol', who: 'bob', raw: 'Private BC' });
    assert.ok(m.blocks.b2.script.includes('Private BC'));
    await sendPhx({ phx: 'delchat', owner: 'alice', ckey: 'D:bob+carol', everyone: true });
    assert.ok(m.blocks.b2, 'cross-chat delchat must be rejected');
    IDX.state.pop.ckey = 'D:alice+bob';
    await sendPhx({ phx: 'openchat', owner: 'alice', target: 'D:bob+carol' });
    assert.equal(IDX.state.pop.ckey, 'D:alice+bob');

    // Library & secret group preservation on compose.
    s.customLibrary = JSON.parse(JSON.stringify(IDX.library()));
    s.library = 'custom';
    s.customLibrary.groups = [
        { name: 'Secret Circle', members: ['bob', 'carol'], vibe: 'secret', desc: 'Hidden', rules: 'No outsiders' },
        { name: 'Harbor Guild', members: ['alice', 'bob', 'carol'], vibe: 'work', desc: 'Official guild', rules: 'Be civil' },
    ];
    IDX.rebuildEngine();
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'compose', group: 'Secret Circle', members: ['alice', 'bob'] });
    assert.equal(m.groups.some(g => g.name.toLowerCase() === 'secret circle'), false);
    assert.notEqual(IDX.state.pop.ckey, 'G:SECRETCIRCLE');

    await sendPhx({ phx: 'chat', owner: 'alice', op: 'compose', group: 'Harbor Guild', members: ['alice', 'bob'] });
    const mergedGuild = IDX.buildStory().groups.find(g => g.name === 'Harbor Guild');
    assert.deepEqual(mergedGuild.members, ['alice', 'bob', 'carol'], 'existing library group members not truncated');
    assert.equal(mergedGuild.desc, 'Official guild');
    assert.equal(mergedGuild.rules, 'Be civil');
    assert.equal(mergedGuild.vibe, 'work');
    assert.ok(String(IDX.state.pop.ckey).startsWith('G:'));

    // mergeStoryGroups preserves library metadata when overlay omits it.
    const mg = PAA.mergeStoryGroups(
        [{ name: 'Guild', members: ['alice', 'bob', 'carol'], vibe: 'work', desc: 'D', rules: 'R' }],
        [{ name: 'Guild', members: ['alice', 'bob'] }],
    );
    assert.equal(mg[0].vibe, 'work');
    assert.equal(mg[0].desc, 'D');

    // compose strips DSL header chars and rejects blocked contacts on new groups.
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'compose', group: 'Team:A[1]\n]]', members: ['bob', 'carol'] });
    const created = m.groups.find(g => g.name.startsWith('Team'));
    assert.ok(created && !/[:\[\]\r\n]/.test(created.name));
    IDX.setContactBlocked('alice', 'bob', true, { refresh: false });
    const beforeCount = m.groups.length;
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'compose', group: 'Fresh Blocked', members: ['bob', 'carol'] });
    assert.equal(m.groups.length, beforeCount);

    // handleChat attach posts phxStatus on blocked DM and invalid image.
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    posted.length = 0;
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', ckey: 'D:alice+bob', kind: 'photo', img: 'missing' });
    assert.ok(posted.some(x => x.phxStatus === 'Blocked' && x.blocked === true));
    IDX.setContactBlocked('alice', 'bob', false, { refresh: false });
    posted.length = 0;
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'attach', ckey: 'D:alice+bob', kind: 'photo', img: 'javascript:alert(1)' });
    assert.ok(posted.some(x => x.phxStatus === 'Error' && x.error));

    // handleShare group uses d.group ahead of an earlier group matching d.ckey; forward supports toCkey.
    m.groups.push({ name: 'Second Crew', members: ['alice', 'carol'], vibe: 'casual' });
    IDX.rebuildEngine();
    const labCk = 'G:LABCREW';
    await sendPhx({ phx: 'share', owner: 'alice', target: 'group', group: 'Second Crew', ckey: labCk, item: { kind: 'news', title: 'OnlySecond' } });
    const lastBlk = Object.values(m.blocks).at(-1).script;
    assert.ok(lastBlk.includes('Second Crew') && lastBlk.includes('OnlySecond'));
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'forward', toCkey: 'G:SECONDCREW', text: 'FwdMsg' });
    assert.ok(Object.values(m.blocks).some(b => b.script.includes('Second Crew') && b.script.includes('FwdMsg')));

    // deleteChat normalizes ownerId and survives ST chat shrink.
    stCtx.chat = Array.from({ length: 5 }, (_, i) => ({ name: 'Alex', mes: 'm' + i, is_user: true, send_date: String(i) }));
    m.blocks.b3 = { key: 'b3', kind: 'user', pov: 'alice', mesId: 4, order: 4.5, script: '[[PHONE:ALICE:WITH=carol]]\n[alice] 15:00** Old' };
    IDX.deleteChat('ALICE', 'D:alice+carol', false);
    assert.ok(m.hiddenChats.alice && m.hiddenChats.alice['D:alice+carol'] >= 4.5);
    assert.equal(m.hiddenChats.ALICE, undefined);
    stCtx.chat = [{ name: 'Alex', mes: 'm0', is_user: true, send_date: '0' }];
    IDX.state.pop.ckey = 'D:alice+carol';
    IDX.state.pop.fresh = 'WITH=carol';
    assert.equal(await IDX.phoneSend('After shrink'), true);
    const vis = IDX.threadSummaries(Infinity, 'alice').find(x => x.ckey === 'D:alice+carol');
    assert.ok(vis && vis.lines.some(l => l.text.includes('After shrink')));
});

test('P6B.1B T3: anon forum/kit privacy, passphrase stripping (render, fillApp, preview, exportAppPackage)', async () => {
    const { m, s } = resetEnv();
    s.story.queue = true;
    s.story.countMinor = true;

    // Built-in forum anon thread: queue.by === null, m.acts omits target & tags status 'anon'.
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'newThread', community: 'docks', title: 'Lanterns', body: 'Saw lights.', anonHandle: 'NightOwl' });
    const fq = m.queue.at(-1);
    assert.equal(fq.by, null);
    assert.deepEqual(fq.chars, []);
    const fAct = m.acts.filter(a => a.what === 'forum').at(-1);
    assert.equal(fAct.target || '', '');
    assert.equal(fAct.status, 'anon');

    // Cast-colliding anonHandle rejected.
    const fCount = (m.publicFeeds.forum || []).length;
    await sendPhx({ phx: 'forum', owner: 'alice', op: 'newThread', community: 'docks', title: 'Fake', body: 'Hi', anonHandle: 'Bob' });
    assert.equal((m.publicFeeds.forum || []).length, fCount);

    // Forum comments[] scrubbed of realBy/authorId/ownerId in popout context.
    m.publicFeeds.forum[0].comments = [{ id: 'c1', by: 'Mask', anon: true, realBy: 'alice', authorId: 'alice', ownerId: 'alice', text: 'Quiet' }];
    const fCtx = IDX.getPopoutAppContext('bob');
    const c0 = fCtx.extraFeeds.forum[0].comments[0];
    assert.equal(c0.realBy, undefined);
    assert.equal(c0.authorId, undefined);
    assert.equal(c0.ownerId, undefined);

    // Kit forum anon posts & rejections (anon: true without handle, whitespace, cast collision, allowAnon: false).
    m.appProfiles['x-club'] = {
        id: 'x-club', label: 'Night Club', kit: 'forum', source: 'custom', installedOn: ['alice', 'bob'],
        feedsStory: 'story', levers: { allowAnon: true, passphrase: '' },
        data: { boards: [{ id: 'gen', name: 'General', threads: [] }] },
    };
    const sendKit = data => sendPhx({ phx: 'app', appId: 'x-club', kind: 'post', data });
    await sendKit({ board: 'gen', thread: 't1', title: 'Bad1', text: 'x', anon: true });
    await sendKit({ board: 'gen', thread: 't2', title: 'Bad2', text: 'x', anonHandle: '   ' });
    await sendKit({ board: 'gen', thread: 't3', title: 'Bad3', text: 'x', anonHandle: 'Carol' });
    assert.equal(m.appProfiles['x-club'].data.boards[0].threads.length, 0);

    const actsBefore = m.acts.length;
    await sendKit({ board: 'gen', thread: 't4', title: 'Real', text: 'Hello', newThread: true, anon: true, anonHandle: 'QuietFox' });
    assert.equal(m.appProfiles['x-club'].data.boards[0].threads.length, 1);
    assert.equal(m.appProfiles['x-club'].data.boards[0].threads[0].by, 'QuietFox');
    assert.equal(m.queue.at(-1).by, null);
    assert.equal(m.acts.length, actsBefore, 'anon kit post does not log pov-linked app act');

    m.appProfiles['x-club'].levers.allowAnon = false;
    await sendKit({ board: 'gen', thread: 't5', title: 'NoAnon', text: 'x', anon: true, anonHandle: 'QuietFox' });
    assert.equal(m.appProfiles['x-club'].data.boards[0].threads.length, 1);

    // sanitizeKitAppsForRender: whitespace-only passphrase stripped without passHash; trimmed non-empty sets passHash.
    const san = PAA.sanitizeKitAppsForRender({
        customApps: [
            { id: 'x-ws', kit: 'forum', levers: { passphrase: '   ' }, data: { boards: [{ id: 'b1', passphrase: '  ' }, { id: 'b2', passphrase: '  OpenSesame ' }] } },
            { id: 'x-ok', kit: 'forum', levers: { passphrase: '  TopKey ' }, data: { boards: [] } },
        ],
    });
    assert.equal('passphrase' in san.customApps[0].levers, false);
    assert.equal(san.customApps[0].levers.passHash, undefined);
    assert.equal('passphrase' in san.customApps[0].data.boards[0], false);
    assert.equal(san.customApps[0].data.boards[0].passHash, undefined);
    assert.equal(san.customApps[0].data.boards[1].gated, true);
    assert.match(san.customApps[0].data.boards[1].passHash, /^[0-9a-f]{8}$/);
    assert.equal('passphrase' in san.customApps[1].levers, false);
    assert.match(san.customApps[1].levers.passHash, /^[0-9a-f]{8}$/);

    // fillApp strips levers.passphrase, board.passphrase, and anon author fields from prompt while preserving stored data.
    m.appProfiles['x-club'].levers.passphrase = 'APP_SECRET_PASS_77';
    m.appProfiles['x-club'].data.boards[0].passphrase = 'BOARD_SECRET_PASS_88';
    m.appProfiles['x-club'].data.boards[0].threads[0].realBy = 'alice_hidden_real';
    let capturedPrompt = '';
    stCtx.generateRaw = async arg => {
        capturedPrompt = typeof arg === 'string' ? arg : JSON.stringify(arg);
        return JSON.stringify({ boards: [] });
    };
    assert.equal(await IDX.fillApp('x-club', 'more', { manual: true }), true);
    assert.ok(!capturedPrompt.includes('APP_SECRET_PASS_77'));
    assert.ok(!capturedPrompt.includes('BOARD_SECRET_PASS_88'));
    assert.ok(!capturedPrompt.includes('alice_hidden_real'));
    assert.equal(m.appProfiles['x-club'].levers.passphrase, 'APP_SECRET_PASS_77');
    assert.equal(m.appProfiles['x-club'].data.boards[0].passphrase, 'BOARD_SECRET_PASS_88');

    // buildCustomAppPreview strips plaintext passphrases.
    const prev = IDX.buildCustomAppPreview({ appId: 'x-club', ownerId: 'alice' });
    const prevStr = JSON.stringify(prev);
    assert.ok(!prevStr.includes('APP_SECRET_PASS_77'));
    assert.ok(!prevStr.includes('BOARD_SECRET_PASS_88'));

    // exportAppPackage strips levers.passphrase and board.passphrase (includeData true and false).
    for (const includeData of [false, true]) {
        const pkg = AP.exportAppPackage(m.appProfiles['x-club'], { includeData });
        const pkgStr = JSON.stringify(pkg);
        assert.ok(!pkgStr.includes('APP_SECRET_PASS_77'), `includeData=${includeData} levers`);
        assert.ok(!pkgStr.includes('BOARD_SECRET_PASS_88'), `includeData=${includeData} board`);
        assert.equal('passphrase' in pkg.data.boards[0], false);
        assert.equal('passphrase' in pkg.levers, false);
        if (includeData) assert.equal(pkg.data.boards[0].gated, true);
    }
});

test('P6B.1B T4: locked notes PIN rules, snooping, legacy bare note, custom notes app & transient clearing', async () => {
    const { m, s } = resetEnv({ openPop: true });
    // Empty PIN lock rejected.
    posted.length = 0;
    await sendPhx({ phx: 'note', owner: 'alice', op: 'save', title: 'NoPin', body: 'Secret', locked: true, pin: '   ' });
    assert.equal(posted.find(x => x.phxNote)?.phxNote?.ok, false);
    assert.equal(m.appState?.alice?.notes?.items?.length || 0, 0);

    // Untitled locked note defaults to 'Locked note' (never slices body).
    await sendPhx({ phx: 'note', owner: 'alice', op: 'save', title: '', body: 'FIRST_LINE_SECRET', locked: true, pin: '1234', refresh: false });
    const n1 = m.appState.alice.notes.items[0];
    assert.equal(n1.title, 'Locked note');

    // All mutations rejected without PIN while locked.
    for (const msg of [
        { op: 'pin', id: n1.id, on: true },
        { op: 'toggleCheck', id: n1.id, checkId: 'c1' },
        { op: 'save', id: n1.id, body: 'Overwrite' },
        { op: 'save', id: n1.id, locked: false },
        { op: 'lock', id: n1.id, pin: '9999' },
        { op: 'delete', id: n1.id },
    ]) {
        posted.length = 0;
        await sendPhx(Object.assign({ phx: 'note', owner: 'alice', refresh: false }, msg));
        assert.equal(posted.find(x => x.phxNote)?.phxNote?.ok, false, `expected reject on ${msg.op}`);
    }
    assert.equal(m.appState.alice.notes.items[0].body, 'FIRST_LINE_SECRET');

    // Legacy locked note with empty pin fails closed.
    m.appState.alice.notes.items.push(PI.normalizeNote({ id: 'leg1', title: 'Old', body: 'HIDDEN', locked: true, pin: '' }));
    posted.length = 0;
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: 'leg1', pin: '', refresh: false });
    assert.equal(posted.find(x => x.phxNote)?.phxNote?.ok, false);
    assert.ok(/no PIN/i.test(posted.find(x => x.phxNote)?.phxNote?.error || ''));

    // unlock returns publicNoteFor (no pin), and works on deleted locked notes too.
    posted.length = 0;
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: n1.id, pin: '1234', refresh: false });
    const unMsg = posted.find(x => x.phxNote)?.phxNote;
    assert.equal(unMsg.ok, true);
    assert.equal(unMsg.note.body, 'FIRST_LINE_SECRET');
    assert.equal(unMsg.note.pin, undefined);

    await sendPhx({ phx: 'note', owner: 'alice', op: 'delete', id: n1.id, refresh: false });
    posted.length = 0;
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: n1.id, pin: '1234', refresh: false });
    assert.equal(posted.find(x => x.phxNote)?.phxNote?.isDeleted, true);
    await sendPhx({ phx: 'note', owner: 'alice', op: 'restore', id: n1.id, refresh: false });

    // Snooping blocks unlock and hides locked note body / deleted locked note.
    IDX.state.pop.snooping = true;
    posted.length = 0;
    await sendPhx({ phx: 'note', owner: 'alice', op: 'unlock', id: n1.id, pin: '1234', refresh: false });
    assert.equal(posted.find(x => x.phxNote)?.phxNote?.ok, false);
    assert.equal(posted.find(x => x.phxNote)?.phxNote?.note, undefined);
    IDX.state.pop.snooping = false;

    // isLegacyBareNote strict allowlist rejects { img: undefined } and { owner: undefined }.
    assert.equal(PAA.isLegacyBareNote({ phx: 'note', frameId: 'popout', title: 'A', body: 'B' }), true);
    assert.equal(PAA.isLegacyBareNote({ phx: 'note', frameId: 'popout', title: 'A', body: 'B', img: undefined }), false);
    assert.equal(PAA.isLegacyBareNote({ phx: 'note', frameId: 'popout', title: 'A', body: 'B', owner: undefined }), false);

    // Custom-ID notes app works when library renames notes app id.
    s.customLibrary = JSON.parse(JSON.stringify(IDX.library()));
    s.library = 'custom';
    const nApp = s.customLibrary.apps.find(a => a.type === 'notes');
    if (nApp) nApp.id = 'journal';
    IDX.rebuildEngine();
    await sendPhx({ phx: 'note', owner: 'alice', app: 'journal', op: 'save', title: 'Daybook', body: 'Entry', refresh: false });
    assert.ok(m.phones.alice.feeds.journal.some(x => x.title === 'Daybook'));

    // Transient clearing (unlockedNotes, unlockedHidden, liveCalls incl. cid) across every lifecycle path.
    const prime = () => {
        IDX.state.unlockedNotes = Object.assign(Object.create(null), { alice: new Set([n1.id]) });
        IDX.state.unlockedHidden = Object.assign(Object.create(null), { alice: true });
        IDX.state.liveCalls = Object.assign(Object.create(null), { alice: { id: 'c1', cid: 'bob' }, carol: { id: 'c2', cid: 'alice' } });
    };
    const isCleared = () => !IDX.state.unlockedNotes?.alice && !PAA.isHiddenUnlocked(IDX.state, 'alice') && !IDX.state.liveCalls?.alice && !IDX.state.liveCalls?.carol;

    IDX.state.pop.pov = 'alice';
    prime(); IDX.openPopout({ pov: 'bob' }); assert.ok(isCleared(), 'openPopout');
    IDX.state.pop.pov = 'alice';
    prime(); IDX.state.memory.onResetChar('alice', 'apps'); assert.ok(isCleared(), 'onResetChar');
    prime(); IDX.state.memory.onDeleteChar('alice'); assert.ok(isCleared(), 'onDeleteChar');
    IDX.state.pop.pov = 'alice';
    prime(); IDX.resetChatTransientState(); assert.ok(isCleared(), 'resetChatTransientState');
    IDX.state.pop.pov = 'alice';
    prime(); IDX.migrateImportedMemory(JSON.parse(JSON.stringify(m)), m); assert.ok(isCleared(), 'migrateImportedMemory');

    // Lock without passcode via setDeviceState, syncDeviceFx, and devicestate forces popout refresh.
    IDX.state.pop.pov = 'alice';
    prime();
    const seq1 = IDX.state.popRenderSeq || 0;
    IDX.setDeviceState('alice', { locked: true }, { refresh: false });
    assert.ok(isCleared(), 'setDeviceState lock');
    assert.ok((IDX.state.popRenderSeq || 0) > seq1, 'setDeviceState forced refresh when secrets unlocked');

    IDX.setDeviceState('alice', { locked: false }, { refresh: false });
    IDX.state.unlockedHidden = Object.assign(Object.create(null), { alice: true });
    const seq2 = IDX.state.popRenderSeq || 0;
    IDX.syncDeviceFx('alice', ['LOCK'], { refresh: false });
    assert.equal(PAA.isHiddenUnlocked(IDX.state, 'alice'), false, 'syncDeviceFx lock');
    assert.ok((IDX.state.popRenderSeq || 0) > seq2, 'syncDeviceFx forced refresh for unlockedHidden');

    IDX.setDeviceState('alice', { locked: false }, { refresh: false });
    prime();
    const seq3 = IDX.state.popRenderSeq || 0;
    await sendPhx({ phx: 'devicestate', owner: 'alice', patch: { locked: true } });
    assert.ok(isCleared(), 'devicestate lock');
    assert.ok((IDX.state.popRenderSeq || 0) > seq3, 'devicestate forced refresh');

    // undoLast clears transient state.
    IDX.setDeviceState('alice', { locked: false }, { refresh: false });
    IDX.state.undo = [{ label: 'test', at: Date.now(), chatId: m.chatId, data: JSON.parse(JSON.stringify(m)) }];
    prime();
    IDX.undoLast();
    assert.ok(isCleared(), 'undoLast');

    // renameCharacterId clears transient state for old & new ID.
    const env2 = resetEnv();
    env2.m.cast.dan = { id: 'dan', name: 'Dan', hasPhone: true };
    IDX.state.unlockedNotes = Object.assign(Object.create(null), { dan: new Set(['x']) });
    IDX.state.unlockedHidden = Object.assign(Object.create(null), { dan: true });
    IDX.state.liveCalls = Object.assign(Object.create(null), { alice: { id: 'c9', cid: 'dan' } });
    await IDX.renameCharacterId('dan', 'danny');
    assert.equal(PAA.isHiddenUnlocked(IDX.state, 'dan'), false);
    assert.equal(IDX.state.unlockedNotes?.dan, undefined);
    assert.equal(IDX.state.liveCalls?.alice, undefined);
});

test('P6B.1B T5: postMessage targetOrigin, stale-POV/seq suppression, phxBusy + busyId/op & aiRead phxReader', async () => {
    const { m, s } = resetEnv();
    s.ai.replies = false;
    IDX.state.pop.fresh = 'WITH=bob';

    // Normal postMessage uses exact ORIGIN; syncPopBadges routes through postToPop (never '*').
    postedOrigins.length = 0;
    await IDX.phoneSend('hi');
    IDX.markAllRead('alice');
    assert.ok(postedOrigins.length >= 2);
    assert.ok(postedOrigins.every(x => x.targetOrigin === ORIGIN));

    // Refuses to post when location.origin is 'null' or '*'.
    const origLoc = globalThis.location.origin;
    try {
        for (const bad of ['null', '*', '']) {
            globalThis.location.origin = bad;
            postedOrigins.length = 0;
            await IDX.phoneSend('blocked-origin');
            IDX.markAllRead('alice');
            assert.equal(postedOrigins.length, 0, `origin=${bad} must not postMessage`);
        }
    } finally {
        globalThis.location.origin = origLoc;
    }

    // ev.source / ev.origin mismatch ignored.
    const blkCount = Object.keys(m.blocks).length;
    await sendPhx({ phx: 'send', owner: 'alice', text: 'spoof1' }, { source: {} });
    await sendPhx({ phx: 'send', owner: 'alice', text: 'spoof2' }, { origin: 'https://evil.example' });
    assert.equal(Object.keys(m.blocks).length, blkCount);

    // Stale-POV and popRenderSeq mid-await suppress outbound phxCall/phxBusy.
    let rel1;
    stCtx.generateRaw = () => new Promise(r => { rel1 = r; });
    posted.length = 0;
    const pCall = IDX.phoneCall('bob');
    await flush();
    IDX.state.pop.pov = 'carol';
    rel1(JSON.stringify({ answered: true, transcript: 'Hello' }));
    await pCall;
    assert.equal(posted.length, 0, 'stale POV must suppress phxCall and phxBusy');

    IDX.state.pop.pov = 'alice';
    let rel2;
    stCtx.generateRaw = () => new Promise(r => { rel2 = r; });
    posted.length = 0;
    const pCall2 = IDX.phoneCall('bob');
    await flush();
    IDX.state.popRenderSeq = (IDX.state.popRenderSeq || 0) + 1;
    rel2(JSON.stringify({ answered: true, transcript: 'Hello 2' }));
    await pCall2;
    assert.equal(posted.length, 0, 'stale popRenderSeq must suppress phxCall and phxBusy');

    // phxBusy: false with busyId + op on news early returns (missing id, missing article, private aiFollowup), quote, phoneSend & phoneCall.
    m.phones.alice = { feeds: { news: [{ id: 'priv_n', title: 'Private Memo', body: 'Only Alice' }] }, apps: [], appState: {} };
    for (const [label, payload] of [
        ['missing-id', { phx: 'news', owner: 'alice', op: 'aiComment', busyId: 'b-1' }],
        ['missing-art', { phx: 'news', owner: 'alice', op: 'aiComment', id: 'nope', busyId: 'b-2' }],
        ['priv-followup', { phx: 'news', owner: 'alice', op: 'aiFollowup', id: 'priv_n', busyId: 'b-3' }],
    ]) {
        posted.length = 0;
        await sendPhx(payload);
        const b = posted.find(x => x.phxBusy === false);
        assert.ok(b && b.ok === false && b.id === payload.busyId && b.op === payload.op, label);
    }

    posted.length = 0;
    await sendPhx({ phx: 'chat', owner: 'alice', op: 'quote', ckey: 'D:alice+bob', quote: 'hi', text: '', busyId: 'bq-1' });
    assert.ok(posted.some(x => x.phxBusy === false && x.id === 'bq-1' && x.op === 'quote' && x.ok === false));

    posted.length = 0;
    await sendPhx({ phx: 'send', owner: 'alice', text: '   ', busyId: 'bs-1' });
    assert.ok(posted.some(x => x.phxBusy === false && x.id === 'bs-1' && x.op === 'send' && x.ok === false));

    posted.length = 0;
    await sendPhx({ phx: 'call', owner: 'alice', cid: 'ghost', busyId: 'bc-1' });
    assert.ok(posted.some(x => x.phxBusy === false && x.id === 'bc-1' && x.op === 'call' && x.ok === false));

    // aiRead posts phxReader: { ok: false, error } when AI search is off or output fails.
    s.ai.search = false;
    posted.length = 0;
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'aiRead', url: 'https://harbor.com/a', title: 'A', busyId: 'br-1' });
    const rd = posted.find(x => x.phxReader)?.phxReader;
    assert.ok(rd && rd.ok === false && rd.error);
    assert.ok(posted.some(x => x.phxBusy === false && x.id === 'br-1' && x.ok === false));
});

test('P6B.1B T6: media gating, setWallpaper/setAvatar, unlockHidden/lockHidden, socialPostPhoto, uploadPhoto, purge & takePhoto', async () => {
    const { m, s } = resetEnv();
    seedMediaItem({ id: 'pub1', owner: 'alice', share: 'public', desc: 'Public pier' });
    seedMediaItem({ id: 'apriv', owner: 'alice', share: 'private', desc: 'Alice private' });
    seedMediaItem({ id: 'bpriv', owner: 'bob', share: 'private', desc: 'Bob private' });
    seedMediaItem({ id: 'svg1', owner: 'alice', share: 'public', key: '/user/images/PhoneSim_chat_x/svg1.svg', url: '/user/images/PhoneSim_chat_x/svg1.svg' });
    IDX.state.media.store.redirects = { 'redir-priv': 'bpriv' };

    const h = {
        state: IDX.state, mem: () => m, S: () => s, E: () => IDX.api.E(),
        pictureGate: IDX.pictureGate, pictureVisible: IDX.pictureVisible, photoNeverMap: IDX.photoNeverMap,
        origin: () => ORIGIN,
    };
    assert.equal(PAA.canViewerSeeImg(h, 'unindexed-id', 'alice'), false);
    assert.equal(PAA.canViewerSeeImg(h, 'javascript:alert(1)', 'alice'), false);
    assert.equal(PAA.canViewerSeeImg(h, 'data:image/svg+xml;base64,PHN2Zz4=', 'alice'), false);
    assert.equal(PAA.canViewerSeeImg(h, 'svg1', 'alice'), false);
    assert.equal(PAA.canViewerSeeImg(h, 'bpriv?v=1', 'alice', { asSender: true }), false);
    assert.equal(PAA.canViewerSeeImg(h, 'bpriv#x', 'alice', { asSender: true }), false);
    assert.equal(PAA.canViewerSeeImg(h, 'redir-priv', 'alice', { asSender: true }), false);
    assert.equal(PAA.canViewerSeeImg(h, '/user/images/PhoneSim_chat_other/x.png', 'alice'), false);
    assert.equal(PAA.canViewerSeeImg(h, 'apriv', 'alice', { asSender: true }), true);
    assert.equal(PAA.canViewerSeeImg(h, 'apriv', 'alice', { asSender: true, isPublic: true }), false);
    assert.equal(PAA.canViewerSeeImg(h, 'pub1', 'alice', { asSender: true, isPublic: true }), true);

    // setWallpaper / setAvatar validation, cc.locked, and phxPhoto responses.
    for (const [op, id] of [['setWallpaper', 'javascript:x'], ['setWallpaper', 'svg1'], ['setAvatar', 'apriv'], ['setWallpaper', 'bpriv']]) {
        posted.length = 0;
        await sendPhx({ phx: 'photo', owner: 'alice', op, id });
        const pp = posted.find(x => x.phxPhoto)?.phxPhoto;
        assert.ok(pp && pp.ok === false && pp.op === op, `${op} ${id}`);
    }
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'setAvatar', id: 'pub1' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.ok, true);
    assert.equal(m.cast.alice.locked, true);

    // Hidden album gating + unlockHidden / lockHidden / refresh + snooping + passcode.
    IDX.setDeviceState('alice', { passcode: '4455', locked: false }, { refresh: false });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'editCaption', id: 'apriv', caption: 'SECRET_CAP_9' });
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'hide', id: 'apriv' });
    assert.equal(PAA.canViewerSeeImg(h, 'apriv', 'alice'), false);
    const lockedCtx = IDX.getPopoutAppContext('alice');
    assert.deepEqual(lockedCtx.photoAlbums.hidden, []);
    assert.equal(lockedCtx.photoAlbums.hiddenLocked, true);
    assert.equal(lockedCtx.photoAlbums.hiddenUnlocked, false);
    assert.equal(lockedCtx.photoAlbums.hiddenHasPasscode, true);
    assert.equal(lockedCtx.photoAlbums.counts.hidden, 1);
    assert.ok(!JSON.stringify(lockedCtx.interactions.photos).includes('apriv'));
    assert.ok(!JSON.stringify(lockedCtx.interactions.photos).includes('SECRET_CAP_9'));

    // Cannot delete/unhide hidden photo while passcode-locked.
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'delete', id: 'apriv' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.ok, false);
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unhide', id: 'apriv' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.ok, false);

    // Snooping sees count 0 and cannot unlockHidden.
    IDX.state.pop.snooping = true;
    const snoopCtx = IDX.getPopoutAppContext('alice');
    assert.equal(snoopCtx.photoAlbums.counts.hidden, 0);
    assert.equal(snoopCtx.photoAlbums.hiddenHasPasscode, false);
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unlockHidden', code: '4455' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.ok, false);
    IDX.state.pop.snooping = false;

    // Wrong code fails; right code unlocks without refreshing unless refresh: true.
    popHost.classList.add('is-open');
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unlockHidden', code: '0000' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.ok, false);
    const seqBefore = IDX.state.popRenderSeq || 0;
    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'unlockHidden', code: '4455' });
    const uh = posted.find(x => x.phxPhoto)?.phxPhoto;
    assert.equal(uh.ok, true);
    assert.equal(uh.unlocked, true);
    assert.equal(uh.items.length, 1);
    assert.ok(uh.items[0].src && uh.items[0].url);
    assert.equal(IDX.state.popRenderSeq || 0, seqBefore, 'unlockHidden skips refresh unless d.refresh === true');
    assert.equal(IDX.getPopoutAppContext('alice').photoAlbums.hidden.length, 1);

    posted.length = 0;
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'lockHidden' });
    assert.equal(posted.find(x => x.phxPhoto)?.phxPhoto?.unlocked, false);
    assert.ok((IDX.state.popRenderSeq || 0) > seqBefore);
    const seqR = IDX.state.popRenderSeq || 0;
    await sendPhx({ phx: 'camera', owner: 'alice', op: 'refresh' });
    assert.ok((IDX.state.popRenderSeq || 0) > seqR);
    popHost.classList.remove('is-open');

    // socialPostPhoto rejects private/spoiler/SVG-file; valid public photo on closed popout doesn't set screen.
    IDX.state.pop.screen = null;
    assert.equal(await IDX.socialPostPhoto('alice', 'social', 'hi', { imgId: 'apriv' }), null);
    assert.equal(await IDX.socialPostPhoto('alice', 'social', 'OBSIDIAN_ARC_PREMISE_999', { imgId: 'pub1' }), null);
    const svgFile = { name: 'x.svg', type: 'image/svg+xml', size: 10, arrayBuffer: async () => Buffer.from('<svg></svg>') };
    assert.equal(await IDX.socialPostPhoto('alice', 'social', 'hi', { file: svgFile }), null);
    const postedIt = await IDX.socialPostPhoto('alice', 'social', 'Nice day', { imgId: 'pub1' });
    assert.ok(postedIt && postedIt.img === 'pub1');
    assert.equal(IDX.state.pop.screen, null);

    // uploadPhotoWith: strips __ role prefix, passes ignoreDropIn & skipRefresh on stayOnCamera, caption spoiler, arrayBuffer throw, abort no-toast.
    let capUp = null; let upRefreshes = 0;
    const mkUpHost = uploadPicture => ({
        state: IDX.state, mem: () => m, S: () => s, E: () => IDX.api.E(), nameOf: id => id,
        postToPop: msg => posted.push(msg), redactSecrets: x => x, isPopoutOpen: () => true,
        saveMemory: () => {}, rebuildEngine: () => {}, refreshPopout: () => { upRefreshes++; },
        uploadPicture,
    });
    const upOk = await PAA.uploadPhotoWith(mkUpHost(async (file, opts) => { capUp = { file, opts }; return 'k-up'; }), 'alice', {
        name: 'profile__avatar__evt-1.png', dataUrl: TINY_PNG_DATA_URL, caption: 'Dock', stayOnCamera: true,
    });
    assert.equal(upOk.ok, true);
    assert.equal(capUp.opts.ignoreDropIn, true);
    assert.equal(capUp.opts.skipRefresh, true);
    assert.ok(!/^profile__/i.test(capUp.opts.name));
    assert.equal(upRefreshes, 0);
    assert.ok(m.acts.some(a => a.what === 'photo' && a.op === 'upload'));

    const upSp = await PAA.uploadPhotoWith(mkUpHost(async () => 'k2'), 'alice', { name: 'a.png', dataUrl: TINY_PNG_DATA_URL, caption: 'OBSIDIAN_ARC_PREMISE_999' });
    assert.equal(upSp.ok, false);
    const upBadFile = await PAA.uploadPhotoWith(mkUpHost(async () => 'k3'), 'alice', { file: { name: 'a.png', type: 'image/png', size: 10, arrayBuffer: async () => { throw new Error('disk fail'); } } });
    assert.equal(upBadFile.ok, false);
    const errsBefore = toastOpts.filter(t => t.level === 'error').length;
    await PAA.uploadPhotoWith(mkUpHost(async () => { throw Object.assign(new Error('Chat changed'), { aborted: true, chatChanged: true }); }), 'alice', { name: 'a.png', dataUrl: TINY_PNG_DATA_URL });
    assert.equal(toastOpts.filter(t => t.level === 'error').length, errsBefore);

    // Purged extraFeeds.gallery & camera (incl. legacy [img, cap] & alias), nested img scrubbing, inline scrubInlineFeeds.
    seedMediaItem({ id: 'pdel', assetId: 'img_pdel1', owner: 'alice', share: 'public' });
    const ph = IDX.state.memory.phone('alice');
    ph.feeds.gallery = [['pdel', 'legacy'], { img: 'img_pdel1', caption: 'alias' }, { img: 'javascript:bad' }];
    ph.feeds.camera = [{ img: 'pdel', caption: 'cam' }, { img: 'pub1', caption: 'ok' }];
    seedMediaItem({ id: 'bnever', owner: 'bob', share: 'private', never: ['alice'] });
    ph.feeds.social = [{ id: 's1', by: 'alice', text: 'hi', shared: { img: 'bnever' }, comments: [{ by: 'bob', text: 'c', img: 'javascript:x' }], attachments: [{ kind: 'image', img: 'pdel', name: 'pdel' }] }];
    await sendPhx({ phx: 'photo', owner: 'alice', op: 'purge', id: 'img_pdel1' });
    const pCtx = IDX.getPopoutAppContext('alice');
    assert.equal(pCtx.extraFeeds.gallery.length, 0);
    assert.deepEqual(pCtx.extraFeeds.camera.map(x => x.img), ['pub1']);
    const sRow = pCtx.extraFeeds.social.find(x => x.id === 's1');
    assert.equal(sRow.shared.img, '');
    assert.equal(sRow.comments[0].img, undefined);
    assert.equal(sRow.attachments.length, 0);
    const inl = PAA.scrubInlineFeeds(Object.assign({}, h, { builtinApps: () => IDX.buildStory().apps }), 'alice', {
        notes: [{ id: 'ln', title: 'T', body: 'NO_LEAK', locked: true, pin: '9999' }],
        gallery: [{ img: 'pdel' }, { img: 'pub1' }],
    }, IDX.photoRoll('alice'));
    assert.ok(!JSON.stringify(inl).includes('NO_LEAK') && !JSON.stringify(inl).includes('9999'));
    assert.equal(inl.gallery.length, 0);

    // Fired hideFromMe event omitted in enrichPhotoRoll.
    m.events.push(EV.newEvent({ id: 'ev_sec', name: 'SECRET_EV_NAME', hideFromMe: true }));
    m.eventLog.push({ id: 'el1', eventId: 'ev_sec', name: 'SECRET_EV_NAME', hideFromMe: true, knowers: ['public'] });
    seedMediaItem({ id: 'pe1', owner: 'alice', share: 'public', eventIds: ['ev_sec'] });
    assert.ok(!JSON.stringify(IDX.photoRoll('alice')).includes('SECRET_EV_NAME'));

    // takePhotoWith: approval 'manual', s.images.enabled flip after askImage, skipRefresh, op: 'snap', hidden sections.current.
    s.images.enabled = true; s.images.backend = 'sd'; s.images.approval = 'manual';
    let asked = 0; let createdOpts = null; let locOpts = null;
    const mkCamHost = askImage => ({
        state: IDX.state, mem: () => m, S: () => s, E: () => IDX.api.E(), nameOf: id => id,
        postToPop: msg => posted.push(msg), redactSecrets: x => x, isPopoutOpen: () => true,
        currentLocation: o => { locOpts = o; return 'Pier 4'; },
        askImage,
        createMedia: async o => { createdOpts = o; const row = seedMediaItem({ id: 'snap1', owner: 'alice', share: 'private' }); return row.key; },
        queueStory: () => {}, saveMemory: () => {}, rebuildEngine: () => {}, refreshPopout: () => {},
    });
    IDX.state.media.setOverride = async () => {};
    const flipRes = await PAA.takePhotoWith(mkCamHost(async () => { asked++; s.images.enabled = false; return { go: true }; }), 'alice', 'dock');
    assert.equal(flipRes, null);
    assert.equal(asked, 1);
    assert.equal(locOpts?.includeHidden, false);
    s.images.enabled = true;
    const snapRes = await PAA.takePhotoWith(mkCamHost(async () => ({ go: true })), 'alice', 'dock', { stayOnCamera: true });
    assert.ok(snapRes);
    assert.equal(createdOpts.skipRefresh, true);
    assert.equal(createdOpts.manual, true);
    assert.ok(m.acts.some(a => a.what === 'photo' && a.op === 'snap' && a.target === 'snap1'));
});

test('P6B.1B T7: d.app abuse, refreshfeed routing, locked devicestate block, DSL injection & malformed appState', async () => {
    const { m, s } = resetEnv();
    s.ai.replies = false;

    // d.app abuse rejected across handlers.
    for (const badApp of ['__proto__', 'constructor', 'weather', 'mail']) {
        await sendPhx({ phx: 'note', owner: 'alice', app: badApp, op: 'save', title: 'X', body: 'Y' });
        await sendPhx({ phx: 'forum', owner: 'alice', app: badApp, op: 'newThread', community: 'c', title: 'X', body: 'Y' });
        await sendPhx({ phx: 'social', owner: 'alice', app: badApp, op: 'post', text: 'X' });
    }
    assert.equal(m.publicFeeds.weather, undefined);
    assert.equal(m.publicFeeds.mail, undefined);
    assert.equal(m.phones?.alice?.feeds?.mail, undefined);
    assert.equal(m.phones?.alice?.feeds?.weather, undefined);

    // refreshfeed: kind 'feed' with no distinct app -> refreshNews; distinct secondary type 'feed' app -> fillApp.
    let newsCalls = 0; let fillCalls = [];
    const rfHost = {
        state: IDX.state, mem: () => m, S: () => s,
        builtinApps: () => [{ id: 'news', type: 'news' }, { id: 'gossip', type: 'feed' }],
        appProfiles: () => [
            { id: 'news', kind: 'news', source: 'library', canFill: true, disabled: false },
            { id: 'gossip', kind: 'feed', source: 'library', canFill: true, disabled: false },
        ],
        appsFor: () => ({ customApps: [], hiddenApps: [] }),
        appEnabled: () => true, isPopoutOpen: () => false, postToPop: msg => posted.push(msg), redactSecrets: x => x,
        refreshNews: async ({ _status }) => { newsCalls++; _status.ok = true; return 1; },
        fillApp: async (id, req, opts) => { fillCalls.push({ id, req, opts }); return true; },
    };
    await PAA.handleRefreshFeed(rfHost, 'alice', { kind: 'feed' });
    assert.equal(newsCalls, 1);
    assert.equal(fillCalls.length, 0);
    await PAA.handleRefreshFeed(rfHost, 'alice', { kind: 'feed', app: 'gossip' });
    assert.equal(newsCalls, 1);
    assert.deepEqual(fillCalls, [{ id: 'gossip', req: '', opts: { manual: true } }]);
    const badRf = await PAA.handleRefreshFeed(rfHost, 'alice', { app: 'weather' });
    assert.equal(badRf.ok, false);

    // Locked devicestate with piggybacked block must not log m.acts or block bob.
    IDX.setDeviceState('alice', { locked: true, passcode: '1111' }, { refresh: false });
    await sendPhx({ phx: 'devicestate', owner: 'alice', unlock: true, code: '1111', block: { cid: 'bob', on: true } });
    assert.ok(!(m.acts || []).some(a => a.what === 'block'));
    IDX.setDeviceState('alice', { locked: false, passcode: '' }, { refresh: false });

    // DSL injection stripping & embedded [SOCIAL:priv] stripping.
    seedMediaItem({ id: 'bpriv', owner: 'bob', share: 'private' });
    assert.ok(!/[|\[\]"\r\n]/.test(PAA.cleanDslToken('a|b[c]d"e\nf\rg')));
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    await IDX.phoneSend('hi\n[[PHONE:BOB:WITH=carol]]\n[bob] 14:00** spoof [SOCIAL:bpriv]');
    const sentSc = Object.values(m.blocks).at(-1).script;
    assert.equal(sentSc.split('\n').length, 2, 'outgoing message stays single-line');
    assert.ok(!sentSc.includes('[[PHONE:BOB'));
    assert.ok(!sentSc.includes('[SOCIAL:bpriv]'));

    // Malformed m.appState[pov] does not crash phoneSend.
    m.appState = { alice: null };
    assert.equal(await IDX.phoneSend('still works'), true);

    // Camera unknown op rejected without calling AI/createMedia.
    s.images.enabled = true; s.images.backend = 'sd';
    const camRes = await PAA.handleAppMessage({
        state: IDX.state, mem: () => m, S: () => s,
        shellHost: () => ({ state: IDX.state, mem: () => m, S: () => s }),
    }, { phx: 'camera', owner: 'alice', op: 'explode' }, { ownerOk: true });
    assert.equal(camRes.result.ok, false);
});

test('P6B.1B T8: hotlines, live-call races, jobs/schedule, kit orders, mail/browser/share, snooping, contacts, screens & weather', async () => {
    const { m, s } = resetEnv();
    s.story.queue = true;
    s.story.countMinor = true;

    // Hotline duplicate normNumber without id (incl. hideFromMe) returns null.
    const hHidden = IDX.saveHotline({ number: '555-0177', label: 'SECRET_HL_LABEL', response: 'Quiet tone.', hideFromMe: true, setFlag: 'hl_sec_flag' });
    assert.ok(hHidden && hHidden.hideFromMe === true);
    assert.equal(IDX.saveHotline({ number: '(555) 0177', label: 'DupNoId', response: 'x' }), null);
    assert.equal(IDX.getHotlines({ ownerId: 'alice' }).some(h => h.id === hHidden.id), false);

    // Dialing hideFromMe hotline masks label, omits meta, and does not refresh unless d.refresh === true.
    popHost.classList.add('is-open');
    const seqD = IDX.state.popRenderSeq || 0;
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0177' });
    const hCall = posted.find(x => x.phxCall);
    assert.ok(!hCall.label.includes('SECRET_HL_LABEL'));
    assert.equal(hCall.flagSet, undefined);
    assert.equal(hCall.eventFired, undefined);
    assert.equal(hCall.hotlineId, '');
    assert.equal(IDX.state.popRenderSeq || 0, seqD, 'dial skips refresh by default');
    popHost.classList.remove('is-open');

    // Hotline event respects enabled/maxRuns and approve mode.
    let evFires = 0;
    m.events.push(EV.newEvent({ id: 'ev_off', name: 'Off', enabled: false, mode: 'surprise', prompt: 'x' }));
    m.events.push(EV.newEvent({ id: 'ev_cap', name: 'Cap', enabled: true, maxRuns: 1, runs: 1, mode: 'surprise', prompt: 'x' }));
    m.events.push(EV.newEvent({ id: 'ev_app', name: 'App', enabled: true, mode: 'approve', prompt: 'Approve me' }));
    IDX.saveHotline({ number: '555-0181', label: 'OffL', response: 'ok', eventId: 'ev_off' });
    IDX.saveHotline({ number: '555-0182', label: 'CapL', response: 'ok', eventId: 'ev_cap' });
    IDX.saveHotline({ number: '555-0183', label: 'AppL', response: 'ok', eventId: 'ev_app' });
    stCtx.generateRaw = async () => { evFires++; return JSON.stringify({ summary: 'Fired', phones: [] }); };
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0181' });
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0182' });
    assert.equal(evFires, 0);
    const stubApproveBox = (box, promptVal = 'Approve me', turnsVal = '2') => {
        if (box && typeof box === 'object') {
            box.querySelector = sel => (sel === '[data-ap="prompt"]' ? { value: promptVal } : sel === '[data-ap="turns"]' ? { value: turnsVal } : null);
        }
    };
    stCtx.callGenericPopup = async box => { stubApproveBox(box); return false; }; // skip
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0183' });
    assert.equal(evFires, 0);
    assert.equal(m.events.find(e => e.id === 'ev_app').enabled, false);
    assert.equal(posted.find(x => x.phxCall)?.eventFired, false);
    m.events.push(EV.newEvent({ id: 'ev_app2', name: 'App2', enabled: true, mode: 'approve', prompt: 'Approve 2' }));
    IDX.saveHotline({ number: '555-0184', label: 'AppL2', response: 'ok', eventId: 'ev_app2' });
    stCtx.callGenericPopup = async box => { stubApproveBox(box, 'Edited approve'); return true; }; // allow
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'dial', number: '555-0184' });
    assert.equal(evFires, 1);
    assert.equal(posted.find(x => x.phxCall)?.eventFired, true);

    // Live-call: callEnd during pending callStart cancels without resurrection; concurrent callTurn & failed-turn rollback.
    let relStart;
    stCtx.generateRaw = () => new Promise(r => { relStart = r; });
    windowObj.dispatch('message', { source: popWin, origin: ORIGIN, data: { frameId: 'popout', phx: 'phone', owner: 'alice', op: 'callStart', cid: 'bob' } });
    await flush();
    assert.ok(IDX.state.liveCalls?.alice);
    // Mismatched callId does not cancel; omitted callId with matching cid cancels.
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callEnd', callId: 'wrong-id' });
    assert.ok(IDX.state.liveCalls?.alice);
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callEnd', cid: 'bob' });
    assert.equal(IDX.state.liveCalls?.alice, undefined);
    posted.length = 0;
    relStart(JSON.stringify({ answered: true, line: 'Should not resurrect' }));
    await flush();
    assert.equal(IDX.state.liveCalls?.alice, undefined);
    assert.ok(!posted.some(x => x.phxCall && JSON.stringify(x).includes('Should not resurrect')));

    stCtx.generateRaw = async () => JSON.stringify({ answered: true, line: 'Hey Alice' });
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callStart', cid: 'bob' });
    const sess = IDX.state.liveCalls.alice;
    assert.ok(sess.callId);
    const turnsBefore = sess.turns.length;
    let relTurn;
    stCtx.generateRaw = () => new Promise((_, rej) => { relTurn = rej; });
    windowObj.dispatch('message', { source: popWin, origin: ORIGIN, data: { frameId: 'popout', phx: 'phone', owner: 'alice', op: 'callTurn', callId: sess.callId, text: 'First' } });
    await flush();
    posted.length = 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callTurn', callId: sess.callId, text: 'Concurrent' });
    assert.ok(posted.some(x => x.phxBusy === false && x.ok === false), 'concurrent callTurn rejected');
    relTurn(new Error('network blip'));
    await flush();
    assert.equal(IDX.state.liveCalls.alice.turns.length, turnsBefore, 'failed callTurn rolled back user turn');
    popHost.classList.add('is-open');
    const seqE = IDX.state.popRenderSeq || 0;
    await sendPhx({ phx: 'phone', owner: 'alice', op: 'callEnd', callId: sess.callId });
    assert.equal(IDX.state.liveCalls.alice, undefined);
    assert.equal(IDX.state.popRenderSeq || 0, seqE, 'callEnd skips refresh by default');
    popHost.classList.remove('is-open');

    // Jobs: paid -> remove -> paid (no replay), rollback on failed payout, in-flight remove guard, feed payout, cross-phone job-j1, saved cancels calId.
    m.publicFeeds.jobs = [{ id: 'j1', title: 'Haul Crate', reward: '$120', deadline: '2026-06-25' }];
    let payouts = []; let failPay = true; let payGate = null;
    PI.registerWalletPayoutHook(async info => {
        if (payGate) await payGate;
        if (failPay) return { ok: false, error: 'insufficient' };
        payouts.push(info);
        return { ok: true };
    });
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'accepted', deadline: '2026-06-25' });
    assert.ok(m.appSchedule.some(b => b.id === 'job-alice-j1'));
    IDX.state.pop.pov = 'bob';
    await sendPhx({ phx: 'job', owner: 'bob', op: 'status', id: 'j1', status: 'accepted', deadline: '2026-06-25' });
    assert.ok(m.appSchedule.some(b => b.id === 'job-bob-j1'));
    IDX.state.pop.pov = 'alice';
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'saved' });
    assert.equal(m.appSchedule.find(b => b.id === 'job-alice-j1')?.status, 'cancelled', 'saved cancels calId');
    assert.equal(m.appState.alice.jobs.j1.calId, '');
    assert.notEqual(m.appSchedule.find(b => b.id === 'job-bob-j1')?.status, 'cancelled', 'bob schedule untouched');

    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'done' });
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'paid' });
    assert.equal(m.appState.alice.jobs.j1.status, 'done', 'failed payout rolls back status');

    failPay = false;
    let relPay; payGate = new Promise(r => { relPay = r; });
    windowObj.dispatch('message', { source: popWin, origin: ORIGIN, data: { frameId: 'popout', phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'paid', payout: '$9999' } });
    await flush();
    await sendPhx({ phx: 'job', owner: 'alice', op: 'remove', id: 'j1' });
    assert.ok(m.appState.alice.jobs.j1, 'cannot remove job while payout in flight');
    relPay(); payGate = null;
    await flush();
    assert.equal(payouts.length, 1);
    assert.equal(payouts[0].amount, 120, 'payout validated against feed reward');
    await sendPhx({ phx: 'job', owner: 'alice', op: 'remove', id: 'j1' });
    assert.equal(m.appState.alice.jobs.j1, undefined);
    await sendPhx({ phx: 'job', owner: 'alice', op: 'status', id: 'j1', status: 'paid' });
    assert.equal(payouts.length, 1, 'paid -> remove -> paid must not replay payout');
    PI.registerWalletPayoutHook(null);

    // onAppSchedule: >64-char id distinct, HH:MM validation, update preserves kind/with/remind, buildCalendarItems.remind, 200 cap.
    const longA = 'x'.repeat(60) + '_alpha';
    const longB = 'x'.repeat(60) + '_beta';
    assert.equal(IDX.onAppSchedule('alice', { op: 'create', id: 'badtime', title: 'BT', date: '2026-06-20', time: '25:99' }).ok, true);
    assert.equal(m.appSchedule.find(b => b.id === 'badtime')?.time, '', 'invalid HH:MM cleared');
    assert.equal(IDX.onAppSchedule('alice', { op: 'create', id: longA, title: 'A', date: '2026-06-20', time: '09:15', kind: 'work', with: ['carol'], remind: true }).ok, true);
    assert.equal(IDX.onAppSchedule('alice', { op: 'create', id: longB, title: 'B', date: '2026-06-20', time: '10:15', remind: false }).ok, true);
    assert.equal(IDX.onAppSchedule('alice', { op: 'update', id: longA, title: 'A2', date: '2026-06-21', time: '11:00' }).ok, true);
    const upd = m.appSchedule.find(b => b.id === longA);
    assert.equal(upd.kind, 'work');
    assert.deepEqual(upd.with, ['carol']);
    assert.equal(upd.remind, true);
    const calRows = IDX.getPopoutAppContext('alice').calendarItems;
    assert.equal(calRows.find(r => r.title === 'A2')?.remind, true);
    assert.equal(calRows.find(r => r.title === 'B')?.remind, false);
    const bA = m.appSchedule.find(b => b.id === longA);
    const bB = m.appSchedule.find(b => b.id === longB);
    assert.notEqual(bA.evId, bB.evId);

    // onKitAction: dup order.id, invalid initial status, backward/terminal transitions, paidVia, score: null, disabled, gated board.
    m.appProfiles['x-shop'] = { id: 'x-shop', label: 'Shop', kit: 'shop', source: 'custom', installedOn: ['alice'], data: { catalog: [], orders: [] } };
    m.appProfiles['x-game'] = { id: 'x-game', label: 'Game', kit: 'game', source: 'custom', installedOn: ['alice'], data: { scores: [] } };
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { id: 'o-bad', status: 'delivered', items: [{ name: 'Tea', n: 1, price: 3 }] } });
    assert.equal(m.appProfiles['x-shop'].data.orders.length, 0);
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { id: 'o1', paidVia: 'wallet', items: [{ name: 'Tea', n: 1, price: 3 }] } });
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { id: 'o1', items: [{ name: 'Tea', n: 1, price: 3 }] } });
    assert.equal(m.appProfiles['x-shop'].data.orders.length, 1);
    assert.equal(m.appProfiles['x-shop'].data.orders[0].paidVia, undefined, 'unregistered wallet cap ignored');
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { op: 'status', orderId: 'o1', status: 'delivered' } });
    assert.equal(m.appProfiles['x-shop'].data.orders[0].status, 'delivered');
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { op: 'status', orderId: 'o1', status: 'placed' } });
    assert.equal(m.appProfiles['x-shop'].data.orders[0].status, 'delivered');
    await sendPhx({ phx: 'app', appId: 'x-shop', kind: 'order', data: { op: 'status', orderId: 'o1', status: 'cancelled' } });
    assert.equal(m.appProfiles['x-shop'].data.orders[0].status, 'delivered');
    await sendPhx({ phx: 'app', appId: 'x-game', kind: 'score', data: { score: null } });
    assert.equal(m.appProfiles['x-game'].data.scores.length, 0);
    m.appProfiles['x-game'].disabled = true;
    await sendPhx({ phx: 'app', appId: 'x-game', kind: 'score', data: { score: 10 } });
    assert.equal(m.appProfiles['x-game'].data.scores.length, 0);

    // Gated kit forum board blocks locked poster and scopes knowers when unlocked.
    m.appProfiles['x-gate'] = {
        id: 'x-gate', label: 'Gate', kit: 'forum', source: 'custom', installedOn: ['alice', 'bob'], feedsStory: 'story',
        levers: {}, data: { boards: [{ id: 'vip', name: 'VIP', passphrase: 'rose', threads: [] }] },
    };
    await sendPhx({ phx: 'app', appId: 'x-gate', kind: 'post', data: { board: 'vip', thread: 'gt1', title: 'Hi', text: 'In' } });
    assert.equal(m.appProfiles['x-gate'].data.boards[0].threads.length, 0);
    const vipHash = PAA.sanitizeKitAppsForRender({ customApps: [m.appProfiles['x-gate']] }).customApps[0].data.boards[0].passHash;
    IDX.state.memory.phone('alice').appState['x-gate'] = { unlockedBoards: [`b:vip:${vipHash}`] };
    await sendPhx({ phx: 'app', appId: 'x-gate', kind: 'post', data: { board: 'vip', thread: 'gt1', title: 'Hi', text: 'In', newThread: true } });
    assert.equal(m.appProfiles['x-gate'].data.boards[0].threads.length, 1);
    assert.deepEqual(m.queue.at(-1).knowers, ['alice']);

    // Mail unsubscribe shared subId & pause.
    const unsubCalls = [];
    const mailHost = {
        state: IDX.state, mem: () => m, S: () => s,
        shellHost: () => ({ state: IDX.state, mem: () => m, S: () => s }),
        builtinApps: () => [{ id: 'mail', type: 'mail' }],
        listAppSubscriptions: () => [
            { id: 'cad_bob', subId: 'digest', target: 'bob', owner: 'bob' },
            { id: 'cad_alice', subId: 'digest', target: 'alice', owner: 'alice' },
        ],
        unsubscribeApp: (id, opts) => { unsubCalls.push({ id, opts }); return true; },
        isPopoutOpen: () => false, postToPop: msg => posted.push(msg), redactSecrets: x => x,
        saveMemory: () => {}, rebuildEngine: () => {}, refreshPopout: () => {},
    };
    await PAA.handleAppMessage(mailHost, { phx: 'mail', owner: 'alice', op: 'unsubscribe', subId: 'digest', pause: true }, { ownerOk: true });
    assert.deepEqual(unsubCalls, [{ id: 'cad_alice', opts: { pause: true } }]);
    assert.equal(m.appState.alice.mail.unsubscribed.includes('digest'), false);

    // Incognito browser leaves no m.acts, queueStory, or persisted tabs; phoneSearch filters spoilers.
    const actsB = m.acts.length; const qB = m.queue.length;
    stCtx.generateRaw = async () => JSON.stringify({
        answer: 'Contains OBSIDIAN_ARC_PREMISE_999',
        results: [{ title: 'Bad', snippet: 'OBSIDIAN_ARC_PREMISE_999', url: 'https://bad.com' }, { title: 'Good', snippet: 'Ferry', url: 'javascript:alert(1)' }],
    });
    posted.length = 0;
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'search', q: 'ferry', useAi: true, incognito: true });
    assert.equal(m.acts.length, actsB);
    assert.equal(m.queue.length, qB);
    const sr = posted.find(x => x.phxSearch);
    assert.equal(sr.answer, '');
    assert.equal(sr.results.some(r => r.title === 'Bad'), false);
    const goodRes = sr.results.find(r => r.title === 'Good');
    assert.ok(goodRes && goodRes.url === '');
    await sendPhx({ phx: 'browser', owner: 'alice', op: 'tabOpen', url: 'https://secret.com', title: 'S', incognito: true });
    assert.ok(!(m.appState.alice.browser.tabs || []).some(t => t.url === 'https://secret.com'));

    // Hidden-char recipient rejected in mail; share url/clue spoilers & empty share rejected.
    const sentB = m.appState.alice.mail.sent.length;
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'send', to: 'hiddenone', subject: 'Hi', body: 'Hello' });
    assert.equal(m.appState.alice.mail.sent.length, sentB);
    for (const badShare of [
        { target: 'copy', item: {}, note: '   ' },
        { target: 'social', item: { kind: 'news', title: 'Ok', url: 'https://x.com/OBSIDIAN_ARC_PREMISE_999' } },
        { target: 'clue', arcId: 'arc1', item: { kind: 'news', title: 'OBSIDIAN_ARC_PREMISE_999' } },
    ]) {
        posted.length = 0;
        await sendPhx(Object.assign({ phx: 'share', owner: 'alice' }, badShare));
        assert.equal(posted.find(x => x.phxShare)?.phxShare?.ok, false);
    }

    // Snooping leave-no-trace on mail:markRead, work:markRead, and photoview.
    seedMediaItem({ id: 'pub_s', owner: 'carol', share: 'public' });
    IDX.state.pop.pov = 'carol';
    IDX.state.pop.snooping = true;
    let saves = 0;
    IDX.state.memory.save = () => { saves++; };
    const actsS = m.acts.length;
    await sendPhx({ phx: 'mail', owner: 'carol', op: 'markRead', id: 'm1', on: true });
    await sendPhx({ phx: 'work', owner: 'carol', op: 'markRead', id: 'w1', on: true });
    await sendPhx({ phx: 'photoview', owner: 'carol', id: 'pub_s' });
    assert.equal(saves, 0);
    assert.equal(m.acts.length, actsS);
    assert.equal(m.appState.carol, undefined);
    IDX.state.pop.snooping = false;
    IDX.state.memory.save = () => {};

    // Custom contact fav/update & compose/new screen return (contact-new -> contacts, mail-compose -> mail).
    IDX.state.pop.pov = 'alice';
    popHost.classList.add('is-open');
    IDX.state.pop.activeScreen = 'contact-new';
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'add', name: 'Dockmaster', number: '555-0155' });
    assert.equal(IDX.state.pop.activeScreen, 'contacts');
    const ccId = m.appState.alice.customContacts[0].id;
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'fav', id: ccId, on: true, refresh: false });
    await sendPhx({ phx: 'contact', owner: 'alice', op: 'update', id: ccId, patch: { role: 'Captain' }, refresh: false });
    assert.equal(m.appState.alice.customContacts[0].fav, true);
    assert.equal(m.appState.alice.customContacts[0].role, 'Captain');

    IDX.state.pop.activeScreen = 'mail-compose';
    await sendPhx({ phx: 'mail', owner: 'alice', op: 'send', to: 'carol', subject: 'Bread', body: 'Two loaves' });
    assert.equal(IDX.state.pop.activeScreen, 'mail');

    // Weather: setUnit skips refresh by default; primaryLocation; setWeatherDay preserves omitted hi/lo; setWeatherCustomConditions null on invalid; storyTimeline custom conds.
    const seqW = IDX.state.popRenderSeq || 0;
    posted.length = 0;
    await sendPhx({ phx: 'weather', owner: 'alice', op: 'setUnit', unit: 'F' });
    assert.equal(posted.find(x => x.phxWeather)?.phxWeather?.unit, 'F');
    assert.equal(IDX.state.popRenderSeq || 0, seqW);
    popHost.classList.remove('is-open');

    assert.equal(IDX.setWeatherCustomConditions('not-an-array'), null);
    const savedConds = IDX.setWeatherCustomConditions([{ id: 'ash_haze', label: 'Ash Haze', icon: '🌋' }]);
    assert.ok(Array.isArray(savedConds) && savedConds.some(c => c.id === 'ash_haze'));
    IDX.state.des = { location: 'North Docks' };
    const d1 = IDX.setWeatherDay('2026-06-15', { cond: 'ash_haze', hi: 77, lo: 55, area: 'North Docks' });
    assert.equal(d1.hi, 77);
    assert.equal(m.weather.areaDays?.['north docks'], undefined, 'primaryLocation stored in w.days');
    const d2 = IDX.setWeatherDay('2026-06-15', { note: 'Dusty', units: 'C' });
    assert.equal(d2.hi, 77, 'omitted hi preserved in °F');
    assert.equal(d2.lo, 55, 'omitted lo preserved in °F');
    const tl = IDX.storyTimeline();
    assert.ok(JSON.stringify(tl).includes('Ash Haze'));
    assert.equal(IDX.clearWeatherDay('2026-06-15', { area: 'North Docks' }), true);
    IDX.state.des = null;

    // Default tld is .com.
    const docs = IDX.searchLocalWeb('alice', 'Civic');
    const hitUrl = (Array.isArray(docs) ? docs : (docs?.results || []))[0]?.url || '';
    assert.ok(hitUrl.includes('.com'), `expected .com default tld, got ${hitUrl}`);
});

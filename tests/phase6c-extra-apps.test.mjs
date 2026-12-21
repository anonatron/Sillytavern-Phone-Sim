import test from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

installStMock();

const PI = await import('../src/phone-interactions.js');
const PM = await import('../src/phone-mechanics.js');
const PEA = await import('../src/phone-extra-apps.js');
const PSH = await import('../src/phone-shell.js');
const EV = await import('../src/events.js');
const AB = await import('../src/app-bridge.js');
const AIP = await import('../src/ai-propose.js');
const ARCS = await import('../src/arcs.js');
const W = await import('../src/world.js');

const ORIGIN = 'http://127.0.0.1:8000';
const PREMISE = 'OBSIDIAN_VAULT_CONSPIRACY_777';
const BAD_OBJ = Object.freeze({ toString: 1, valueOf: 1 });

function makeFixture(overrides = {}) {
    AB.unregisterAppCapability('wallet');
    PI.registerWalletPayoutHook(null);
    AIP.registerOptInAppsProvider(null);

    const m = Object.assign({
        chatId: 'chat_6c',
        turn: 5,
        clock: { day: 3, date: '2026-06-15', time: '09:30' }, // Monday
        cast: {
            alice: {
                id: 'alice', name: 'Alice', area: 'Harbor', places: ['Pier 4'],
                rel: { bob: 'friend', carol: 'ex-friend' },
                secret: { names: ['Nightingale'], knownBy: [], revealed: false },
            },
            bob: {
                id: 'bob', name: 'Bob', area: 'Old Quarter', places: ['Bob Hideout'],
                rel: { alice: 'best friend' },
            },
            carol: {
                id: 'carol', name: 'Carol', area: 'Uptown',
                rel: { alice: 'ex-friend' },
            },
            dave: {
                id: 'dave', name: 'Dave', area: 'Suburbs', pending: true,
                rel: { alice: 'friend' },
            },
            shadow: {
                id: 'shadow', name: 'Shadow', kind: 'mystery', area: 'Vault',
                mystery: { revealed: false, hideFromMe: true },
            },
            ghost: {
                id: 'ghost', name: 'Ghost', hideFromMe: true, area: 'Nowhere',
            },
        },
        blocked: [],
        quests: [
            ARCS.newArc({ id: 'arc1', name: 'Missing Ledger', locked: true, status: 'seeding', premise: PREMISE }),
        ],
        groups: [{ name: 'Crew', members: ['alice', 'bob'] }],
        events: [],
        flags: [],
        appFlags: {},
        appState: {},
        appProfiles: {},
        appSchedule: [],
        appActivity: [],
        deviceState: {},
        inventory: {},
        acts: [],
        queue: [],
        world: { locations: [{ id: 'loc_dock', label: 'North Docks', desc: 'Ferry terminal' }] },
        worldSheet: {
            sections: {
                setting: { text: 'Rainy coastal city', hidden: false, uses: ['apps'] },
                places: { text: 'Clocktower: Central square; <think>HiddenThinkPlace</think>Glass Market', hidden: false, uses: ['news', 'search'] },
                media: { text: 'WHRB 99.1 FM; Harbor Gazette', hidden: false, uses: ['news', 'search'] },
                offlimits: { text: 'OFFLIMITS_SECRET', hidden: true, uses: ['apps'] },
            },
        },
    }, overrides.m || {});

    const rawS = Object.assign({
        enabled: true,
        ai: { enabled: true },
        integrations: { des: { enabled: true, scene: true, location: true } },
        cardOptInApps: {},
    }, overrides.s || {});

    const state = {
        chatEpoch: 1,
        popRenderSeq: 0,
        pop: { pov: 'alice', snooping: false, snoop: null, bypassLock: false, extLocked: false },
        unlockedMemos: Object.create(null),
        des: { location: 'Ferry Plaza', present: ['alice'] },
        media: { chatId: '6c' },
        appBridge: AB.createBridgeRuntime(),
    };

    const posted = [];
    const records = [];
    const learned = [];
    const counts = { saves: 0, refreshes: 0, rebuilds: 0, saveSettings: 0 };
    const shellHost = () => ({
        state,
        mem: () => m,
        S: () => rawS,
        saveMemory: () => { counts.saves++; },
        refreshPopout: () => { counts.refreshes++; state.popRenderSeq++; },
        isPopoutOpen: () => true,
    });

    const host = Object.assign({
        state,
        mem: () => m,
        S: () => rawS,
        rawSettings: () => rawS,
        origin: () => ORIGIN,
        ctx: () => ({ groupId: '', characterId: 0, characters: [{ avatar: 'harbor.png' }] }),
        shellHost,
        library: () => ({ world: { locations: [] }, groups: [], characters: [] }),
        postToPop: msg => { posted.push(msg); return true; },
        nameOf: id => (m.cast[id] && m.cast[id].name) || id,
        hasPublicSpoiler: (_m, t) => /SPOILER_PUB/i.test(String(t || '')),
        containsHiddenSpoiler: (_m, t) => /SPOILER_HID/i.test(String(t || '')),
        worldSheet: () => m.worldSheet,
        worldFor: (use, opt) => W.worldBlock(m.worldSheet, use, Object.assign({ rawHidden: false }, opt)),
        threadSummaries: () => [],
        ckeyFor: (pov, peers, gName) => (gName ? `G:${gName}` : `D:${[pov, ...peers].sort().join('+')}`),
        nextTime: () => '09:31',
        addUserRecord: (kind, script) => { records.push({ kind, script }); },
        queueStory: q => { m.queue.push(q); return q; },
        learn: (cid, txt, from) => { learned.push({ cid, txt, from }); return true; },
        saveMemory: () => { counts.saves++; },
        saveSettings: () => { counts.saveSettings++; },
        rebuildEngine: () => { counts.rebuilds++; },
        refreshPopout: () => { counts.refreshes++; state.popRenderSeq++; },
        parseJsonLoose: str => JSON.parse(str),
        redactSecrets: str => str,
    }, overrides.host || {});

    const frameCtx = (extra = {}) => Object.assign({
        hasSpoiler: t => /SPOILER_HID/i.test(String(t || '')),
        hasPublicSpoiler: t => /SPOILER_PUB|SPOILER_HID/i.test(String(t || '')),
        hasAudienceSpoiler: (_aud, t) => /SPOILER_HID|SPOILER_AUD/i.test(String(t || '')),
        hasViewerSpoiler: (_vid, t) => /SPOILER_VIEW/i.test(String(t || '')),
        canSeeImg: () => true,
        canSeePublicImg: () => true,
    }, extra);

    return { m, s: rawS, state, host, posted, records, learned, counts, frameCtx };
}

test('P6C-1A-2: Opt-in resolution, rawSettings Proxy, provider apply/undo, EXTRA_APPS_PHX & snoop gating', async () => {
    const { m, s, state, host, counts, frameCtx } = makeFixture();

    // EXTRA_APPS_PHX is genuinely immutable while remaining a Set.
    assert.equal(PEA.EXTRA_APPS_PHX instanceof Set, true);
    assert.equal(Object.isFrozen(PEA.EXTRA_APPS_PHX), true);
    assert.equal(PEA.EXTRA_APPS_PHX.size, 5);
    assert.deepEqual([...PEA.EXTRA_APPS_PHX], [...PEA.OPT_IN_APP_IDS]);
    assert.throws(() => PEA.EXTRA_APPS_PHX.add('evil'), TypeError);
    assert.throws(() => PEA.EXTRA_APPS_PHX.delete('wallet'), TypeError);
    assert.throws(() => PEA.EXTRA_APPS_PHX.clear(), TypeError);
    assert.throws(() => Set.prototype.add.call(PEA.EXTRA_APPS_PHX, 'evil'), TypeError);

    // S() Proxy writes into settingsOverride; setOptInAppWith(card) must use rawSettings().
    const override = {};
    const makeProxy = () => new Proxy(s, {
        get(t, p) { return Object.prototype.hasOwnProperty.call(override, p) ? override[p] : t[p]; },
        set(_t, p, v) { override[p] = v; return true; },
    });
    host.S = makeProxy;
    override.cardOptInApps = { 'harbor.png': { wallet: false } };

    assert.equal(PEA.setOptInAppWith(host, 'wallet', true, { scope: 'card' }).ok, true);
    assert.equal(s.cardOptInApps['harbor.png'].wallet, true);
    assert.equal(override.cardOptInApps['harbor.png'].wallet, false);
    assert.equal(counts.saveSettings, 1);
    assert.equal(PEA.isOptInAppEnabled('wallet', host, 'alice'), true);

    // Clearing with undefined removes the override.
    assert.equal(PEA.setOptInAppWith(host, 'wallet', undefined, { scope: 'card' }).ok, true);
    assert.equal(s.cardOptInApps['harbor.png'], undefined);
    assert.equal(PEA.isOptInAppEnabled('wallet', host, 'alice'), false);

    // cardKey trimming, merging, and BAD_KEYS non-fallback.
    const normCards = PEA.normalizeCardOptInMap(JSON.parse('{" harbor.png ":{"wallet":true},"harbor.png":{"maps":true},"__proto__":{"clock":true},"constructor":{"music":true}}'));
    assert.deepEqual(normCards, { 'harbor.png': { wallet: true, maps: true } });
    s.cardOptInApps = { ' harbor.png ': { wallet: true } };
    assert.equal(PEA.resolveOptInAppsFor(host, 'alice', { cardKey: '  harbor.png ' }).wallet, true);
    assert.equal(PEA.resolveOptInAppsFor(host, 'alice', { cardKey: '__proto__' }).wallet, false);
    assert.equal(PEA.resolveOptInAppsFor(host, 'alice', { cardKey: '' }).wallet, false);
    assert.equal(PEA.setOptInAppWith(host, 'maps', true, { scope: 'card', cardKey: '__proto__' }).ok, false);

    // cardKeyFromHost: bad non-empty groupId must not fall through to characters.
    assert.equal(PEA.cardKeyFromHost({ ctx: () => ({ groupId: '__proto__', characterId: 0, characters: [{ avatar: 'a.png' }] }) }), '');
    assert.equal(PEA.cardKeyFromHost({ ctx: () => ({ groupId: BAD_OBJ, characterId: 0, characters: [{ avatar: 'a.png' }] }) }), '');
    assert.equal(PEA.cardKeyFromHost({ ctx: () => ({ groupId: '', characterId: '0', characters: [{ avatar: 'a.png' }] }) }), 'a.png');
    assert.equal(PEA.cardKeyFromHost({ ctx: () => ({ groupId: '', characterId: BAD_OBJ, characters: [{ avatar: 'a.png' }] }) }), '');
    assert.equal(PEA.cardKeyFromHost({ ctx: () => ({ groupId: '', characterId: 99, characters: [{ avatar: 'a.png' }] }) }), '');

    // Plain-object host support in isOptInAppEnabled.
    assert.equal(PEA.isOptInAppEnabled('wallet', { mem: m, settings: s, cardKey: () => 'harbor.png' }, 'alice'), true);
    assert.equal(PEA.isOptInAppEnabled('maps', { mem: { optInApps: { maps: true } }, settings: {} }, 'alice'), true);
    assert.equal(PEA.isOptInAppEnabled('wallet', { mem: m, settings: s, cardKey: '__proto__' }, 'alice'), false);

    // createOptInAppsProvider: provider(), provider({ host }), listOptInApps(null), listOptInApps(host), apply + undo.
    const provider = PEA.createOptInAppsProvider(() => host);
    assert.equal(provider().find(r => r.id === 'wallet').enabled, true);
    assert.equal(provider({ host }).find(r => r.id === 'wallet').enabled, true);
    AIP.registerOptInAppsProvider(provider);
    assert.equal(AIP.listOptInApps(null).find(r => r.id === 'wallet').enabled, true);
    const listed = AIP.listOptInApps(host);
    const mapsRow = listed.find(r => r.id === 'maps');
    assert.equal(listed.find(r => r.id === 'wallet').enabled, true);
    assert.equal(typeof mapsRow.apply, 'function');

    const apCard = mapsRow.apply(true, { host, m, s: makeProxy(), scope: 'card' });
    assert.equal(apCard.ok, true);
    assert.equal(s.cardOptInApps['harbor.png'].maps, true);
    assert.equal(override.cardOptInApps['harbor.png'].maps, undefined);
    apCard.undo();
    assert.equal(s.cardOptInApps['harbor.png'].maps, undefined);

    const apChat = mapsRow.apply(true, { host, m, scope: 'chat' });
    assert.equal(apChat.ok, true);
    assert.equal(m.optInApps.maps, true);
    apChat.undo();
    assert.equal(m.optInApps.maps, undefined);

    // Disabled apps reject d.phx mutations without allocating m.extraApps.
    s.cardOptInApps = {};
    for (const msg of [
        { phx: 'wallet', op: 'setCurrency', currency: 'EUR' },
        { phx: 'maps', op: 'addPin', label: 'X' },
        { phx: 'voicememos', op: 'create', title: 'X', transcript: 'Y' },
        { phx: 'music', op: 'addTrack', title: 'X' },
        { phx: 'clock', op: 'addAlarm', time: '08:00' },
    ]) {
        const r = await PEA.handleExtraAppMessage(host, msg, 'alice', frameCtx());
        assert.equal(r.ok, false);
    }
    assert.equal(m.extraApps, undefined);

    // Enable all 5; test bare 6B snooping, opts.snoopSession, lockedApps, and snoop read-only.
    for (const id of PEA.OPT_IN_APP_IDS) PEA.setOptInApp(m, id, true, { scope: 'chat' });
    m.deviceState.alice = PSH.normalizeDeviceState({ lockedApps: ['wallet', 'voicememos', 'music', 'chats', 'calendar'] }, 'alice');
    m.appSchedule.push({ id: 'sc1', owner: 'alice', title: 'Secret Lunch', date: '2026-06-16', time: '12:00', status: 'booked' });
    host.threadSummaries = () => [{ ckey: 'D:alice+bob', kind: 'dm', members: ['alice', 'bob'], lines: ['[LOC:LockedChatSpot]'] }];

    state.pop.snooping = true;
    state.pop.snoop = null; // bare 6B snooping
    const bareCtx = PEA.buildExtraAppsContext(host, 'alice', {
        device: { passcode: '' }, // must not mask m.deviceState.alice.lockedApps
        calendarItems: [{ id: 'c1', title: 'CalItem', date: '2026-06-16', time: '10:00' }],
    });
    assert.deepEqual(bareCtx.wallet, { locked: true, appId: 'wallet' });
    assert.deepEqual(bareCtx.voicememos, { locked: true, appId: 'voicememos' });
    assert.deepEqual(bareCtx.music, { locked: true, appId: 'music' });
    assert.equal(JSON.stringify(bareCtx.maps).includes('LockedChatSpot'), false);
    assert.deepEqual(bareCtx.clock.countdowns, []);

    const lkVm = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'x' }, 'alice', frameCtx());
    assert.equal(lkVm.ok, false);
    assert.equal(lkVm.locked, true);
    const lkMu = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play' }, 'alice', frameCtx());
    assert.equal(lkMu.ok, false);
    assert.equal(lkMu.locked, true);

    // opts.snoopSession honored without state.pop.snoop.
    const sessCtx = PEA.buildExtraAppsContext(host, 'alice', {
        snooping: true,
        snoopSession: { targetId: 'alice', viewerId: 'bob', unlockedApps: ['wallet'] },
    });
    assert.equal(sessCtx.wallet.locked, undefined);
    assert.deepEqual(sessCtx.music, { locked: true, appId: 'music' });

    // Read-only rejections while snooping (even when apps are unlocked).
    m.deviceState.alice = PSH.normalizeDeviceState({ lockedApps: [] }, 'alice');
    for (const msg of [
        { phx: 'wallet', op: 'setCurrency', currency: 'EUR' },
        { phx: 'maps', op: 'addPin', label: 'P' },
        { phx: 'clock', op: 'addAlarm', time: '08:00' },
        { phx: 'music', op: 'addTrack', title: 'T' },
        { phx: 'voicememos', op: 'create', title: 'M', transcript: 'T' },
    ]) {
        assert.equal((await PEA.handleExtraAppMessage(host, msg, 'alice', frameCtx())).ok, false);
    }
});

test('P6C-1A-2: Wallet math, CRUD, P2P, payouts, PHX.wallet, undo integrity, receipts & inventory', async () => {
    const { m, s, state, host, counts, frameCtx } = makeFixture();
    PEA.setOptInApp(m, 'wallet', true, { scope: 'chat' });

    // Exact decimal math (no double-rounding, half away from zero, rejects hex/bool/object/overflow).
    assert.equal(PEA.toCents(1.005), 101);
    assert.equal(PEA.toCents(-1.005), -101);
    assert.equal(PEA.toCents(1.004999), 100);
    assert.equal(PEA.toCents(0.005), 1);
    assert.equal(PEA.toCents(0.004), 0);
    assert.equal(Object.is(PEA.toCents(-0), 0), true);
    assert.equal(PEA.toCents('0x10'), null);
    assert.equal(PEA.toCents('0b10'), null);
    assert.equal(PEA.toCents(Number.MAX_SAFE_INTEGER), null);
    assert.equal(PEA.toCents(true), null);
    assert.equal(PEA.toCents(false), null);
    assert.equal(PEA.toCents({}), null);
    assert.equal(PEA.toCents(1e9), PEA.MAX_MONEY_CENTS);
    assert.equal(PEA.toCents(1e9 + 1), null);

    // Clamping on normalize + last-wins dedupeById beyond max * 2 duplicates.
    const dupPasses = [{ id: 'keep', title: 'First' }];
    for (let i = 0; i < 200; i++) dupPasses.push({ id: 'dup', title: `V${i}` });
    const nw = PEA.normalizeWallet({
        balance: 2e9,
        accounts: [{ id: 'a1', name: 'Big', balance: -2e9, allowNegative: true }, { id: 'a2', name: 'Neg', balance: -5 }],
        passes: dupPasses,
    });
    assert.equal(nw.balance, 1e9);
    assert.equal(nw.accounts[0].balance, -1e9);
    assert.equal(nw.accounts[1].balance, 0);
    assert.deepEqual(nw.passes.map(p => `${p.id}:${p.title}`), ['keep:First', 'dup:V199']);

    // Failed ops do not allocate m.extraApps or m.inventory.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'setCurrency', currency: '' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removeItem', id: 'nope' }, 'alice', frameCtx())).ok, false);
    assert.equal(m.extraApps, undefined);
    assert.equal(m.inventory.alice, undefined);

    // setCurrency, addTx, adjustBalance, addPass, removePass.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'setCurrency', currency: 'SPOILER_HID' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'setCurrency', currency: 'EUR' }, 'alice', frameCtx())).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'setCurrency', currency: '$' }, 'alice', frameCtx())).ok, true);

    // Invalid accountId must not hit primary wallet.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addTx', direction: 'in', amount: 100, title: 'Pay' }, 'alice', frameCtx())).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addTx', direction: 'out', amount: 5, accountId: '__proto__' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addTx', direction: 'out', amount: 5, accountId: '   ' }, 'alice', frameCtx())).ok, false);
    assert.equal(m.extraApps.alice.wallet.balance, 100);

    // addTx checks merchant spoiler even when title is set.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addTx', direction: 'out', amount: 5, title: 'Coffee', merchant: 'SPOILER_HID', receipt: true }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addTx', direction: 'out', amount: 10, title: 'Coffee', merchant: 'Cafe', receipt: true }, 'alice', frameCtx())).ok, true);
    assert.equal(m.extraApps.alice.wallet.balance, 90);
    assert.equal(m.extraApps.alice.wallet.receipts.at(-1).merchant, 'Cafe');

    // adjustBalance does not flip allowNegative on invalid balance, and can set it back to false.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'adjustBalance', allowNegative: true, balance: 'bad' }, 'alice', frameCtx({ asAuthor: true }))).ok, false);
    assert.equal(m.extraApps.alice.wallet.allowNegative, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'adjustBalance', allowNegative: true, balance: -10 }, 'alice', frameCtx({ asAuthor: true }))).ok, true);
    assert.equal(m.extraApps.alice.wallet.allowNegative, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'adjustBalance', allowNegative: false }, 'alice', frameCtx({ asAuthor: true }))).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'adjustBalance', allowNegative: false, balance: 100 }, 'alice', frameCtx({ asAuthor: true }))).ok, true);
    assert.equal(m.extraApps.alice.wallet.allowNegative, false);

    // Passes: kind/expires spoilers, ZWJ emoji preserved, hideFromMe protected.
    const zwj = '👨\u200d👩\u200d👧\u200d👦'.repeat(2); // 22 UTF-16 code units, 2 graphemes
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addPass', title: 'ID', kind: 'SPOILER_HID' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addPass', title: 'ID', expires: 'SPOILER_HID' }, 'alice', frameCtx())).ok, false);
    const ps = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addPass', title: 'Family', emoji: zwj }, 'alice', frameCtx());
    assert.equal(ps.ok, true);
    assert.equal(m.extraApps.alice.wallet.passes.find(p => p.id === ps.id).emoji, zwj);
    const hidPs = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addPass', title: 'GM Key', hideFromMe: true }, 'alice', frameCtx({ asAuthor: true }));
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removePass', id: hidPs.id }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removePass', id: hidPs.id }, 'alice', frameCtx({ asAuthor: true }))).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removePass', id: ps.id }, 'alice', frameCtx())).ok, true);

    // buildWalletModel spoiler-checks currency, accounts, and pass.kind/expires.
    m.extraApps.alice.wallet.accounts.push(
        { id: 'ac_eur', name: 'Travel', kind: 'savings', balance: 50, currency: 'EUR', allowNegative: false },
        { id: 'ac_bad', name: 'SPOILER_HID', kind: 'savings', balance: 1, currency: '$', allowNegative: false },
    );
    m.extraApps.alice.wallet.currency = 'SPOILER_HID';
    const wm = PEA.buildWalletModel(m, 'alice', { hasSpoiler: t => /SPOILER_HID/.test(t) });
    assert.equal(wm.currency, '$');
    assert.deepEqual(wm.accounts.map(a => a.id), ['ac_eur']);
    m.extraApps.alice.wallet.currency = '$';

    // P2P transfer: self, pending, m.blocked, lib-only, block-probe ordering, you_blocked, currency mismatch, sub-account, overflow.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'alice', amount: 1 }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'dave', amount: 1 }, 'alice', frameCtx({ resolveValidPeer: () => 'dave' }))).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'libonly', amount: 1 }, 'alice', frameCtx({ resolveValidPeer: () => 'libonly' }))).ok, false);
    m.blocked.push('carol');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'carol', amount: 1 }, 'alice', frameCtx({ resolveValidPeer: () => 'carol' }))).ok, false);
    m.blocked = [];

    // Failed debit does not allocate peer wallet.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 9999 }, 'alice', frameCtx())).ok, false);
    assert.equal(m.extraApps.bob, undefined);

    // Zero-cost block probe fails on amount/funds/note before blockReason.
    m.deviceState.bob = PSH.normalizeDeviceState({ blocked: ['alice'] }, 'bob');
    const pZero = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 0 }, 'alice', frameCtx());
    assert.equal(pZero.reason, undefined);
    const pHuge = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 9999 }, 'alice', frameCtx());
    assert.equal(pHuge.code, 'insufficient_funds');
    const pNote = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 1, note: 'SPOILER_HID' }, 'alice', frameCtx());
    assert.equal(pNote.reason, undefined);
    m.deviceState.bob = PSH.normalizeDeviceState({ blocked: [] }, 'bob');

    m.deviceState.alice = PSH.normalizeDeviceState({ blocked: ['bob'] }, 'alice');
    const yb = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 1 }, 'alice', frameCtx());
    assert.equal(yb.blocked, true);
    assert.equal(yb.reason, 'you_blocked');
    m.deviceState.alice = PSH.normalizeDeviceState({ blocked: [] }, 'alice');

    // Sub-account EUR transfer adopts EUR on untouched bob and stamps EUR everywhere.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 10, accountId: 'ac_eur', currency: '$' }, 'alice', frameCtx())).code, 'currency_mismatch');
    const subTr = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 12.5, accountId: 'ac_eur', note: 'Lunch' }, 'alice', frameCtx());
    assert.equal(subTr.ok, true);
    assert.equal(m.extraApps.bob.wallet.currency, 'EUR');
    assert.equal(m.extraApps.alice.wallet.ledger.at(-1).currency, 'EUR');
    assert.equal(m.extraApps.bob.wallet.ledger.at(-1).currency, 'EUR');
    assert.equal(m.extraApps.alice.wallet.receipts.at(-1).currency, 'EUR');
    assert.equal(m.extraApps.bob.wallet.receipts.at(-1).currency, 'EUR');
    assert.ok(m.queue.at(-1).text.includes('EUR12.50'));

    // Now $ transfer to initialized EUR bob fails with currency_mismatch.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'bob', amount: 5 }, 'alice', frameCtx())).code, 'currency_mismatch');

    // Peer overflow returns neutral error (not 'overflow') and keeps sender balance intact.
    const carolEa = PEA.ensureOwnerExtraApps(m, 'carol');
    carolEa.wallet.balance = 1e9;
    const ovTr = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'transfer', to: 'carol', amount: 5 }, 'alice', frameCtx());
    assert.equal(ovTr.ok, false);
    assert.equal(ovTr.code, 'unavailable');
    assert.equal(/limit|overflow/i.test(ovTr.error), false);
    assert.equal(m.extraApps.alice.wallet.balance, 100);

    // Payout handler: stale meta.m, { m: null }, >1e9, Infinity, currency mismatch, duplicate after history reset.
    const payout = PEA.createWalletPayoutHandler(() => host);
    const otherM = { optInApps: { wallet: true }, cast: { alice: { id: 'alice' } }, acts: [] };
    const savesBefore = counts.saves;
    assert.equal(payout({ ownerId: 'alice', amount: 10, jobId: 'j_stale' }, { m: otherM }).ok, false);
    assert.equal(payout({ ownerId: 'alice', amount: 10, jobId: 'j_null' }, { m: null }).ok, false);
    assert.equal(otherM.extraApps, undefined);
    assert.equal(counts.saves, savesBefore);
    assert.equal(payout({ ownerId: 'alice', amount: 2e9, jobId: 'j_big' }, { m }).ok, false);
    assert.equal(payout({ ownerId: 'alice', amount: Infinity, jobId: 'j_inf' }, { m }).ok, false);
    assert.equal(payout({ ownerId: 'alice', amount: 10, currency: 'EUR', jobId: 'j_cur' }, { m }).code, 'currency_mismatch');

    PI.registerWalletPayoutHook(payout);
    const j1 = { id: 'j_once', title: 'Shift', payout: '$20' };
    assert.equal((await PI.triggerWalletPayout(j1, { m, ownerId: 'alice', jobId: 'j_once' })).paid, true);
    assert.equal(m.extraApps.alice.wallet.balance, 120);
    assert.equal(payout({ ownerId: 'alice', amount: 20, currency: '$', jobId: 'j_once' }, { m }).duplicate, true);
    PEA.resetExtraAppsChar(m, 'alice', 'history');
    assert.equal(payout({ ownerId: 'alice', amount: 20, currency: '$', jobId: 'j_once' }, { m }).duplicate, true);
    assert.equal(m.extraApps.alice.wallet.balance, 120);

    // PHX.wallet capability: defaults, missing state, snooping, spoiler-probe oracle & rate limit.
    const capNoHost = PEA.createWalletCapability();
    assert.equal(capNoHost.methods.balance.dryRun({}).ok, true);
    assert.equal(capNoHost.methods.pay.dryRun({ amount: 5 }).ok, true);
    assert.equal(capNoHost.methods.pay.undo({}), false);
    assert.equal(capNoHost.methods.pay.summary({ amount: 5, to: 'Mart' }), 'Pay 5.00 to Mart');
    assert.equal(capNoHost.methods.pay.summary({ amount: 5, currency: 'cr', to: 'Mart' }), 'Pay cr5.00 to Mart');
    assert.equal(capNoHost.methods.pay.handler({ amount: 1 }, { m, owner: 'alice', appId: 'x-shop', host: {} }).code, 'forbidden');
    assert.equal(capNoHost.methods.balance.handler({}, { m, owner: 'alice', appId: 'x-shop', host: {} }).code, 'forbidden');

    const cap = PEA.createWalletCapability(() => host);
    AB.registerAppCapability('wallet', cap);
    m.appProfiles['x-shop'] = { id: 'x-shop', label: 'Shop', kit: 'shop', levers: { currency: '$' }, permissions: { wallet: 'allow' }, data: { orders: [] } };
    const bridgeHost = { state, runtime: state.appBridge, getMem: () => m, getSettings: () => s, save: () => {}, isAlive: () => true, hasSpoiler: () => false };

    // Balance while snooping.
    state.pop.snooping = true;
    state.pop.snoop = null;
    assert.equal((await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.balance', payload: {} }, bridgeHost)).code, 'forbidden');
    assert.equal((await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 1 } }, bridgeHost)).code, 'forbidden');
    state.pop.snooping = false;
    PM.startSnoopSession(host, { viewerId: 'bob', targetId: 'alice', leaveTrace: false });
    m.deviceState.alice = PSH.normalizeDeviceState({ lockedApps: ['wallet'] }, 'alice');
    assert.equal((await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.balance', payload: {} }, bridgeHost)).code, 'forbidden');
    m.deviceState.alice = PSH.normalizeDeviceState({ lockedApps: [] }, 'alice');
    assert.equal((await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.balance', payload: {} }, bridgeHost)).result.balance, 120);
    PM.endSnoopSession(host);

    // Zero-cost spoiler probe with amount: 1e9 returns insufficient_funds (not invalid_payload).
    const probeBig = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 1e9, note: 'Nightingale' } }, bridgeHost);
    assert.equal(probeBig.code, 'insufficient_funds');
    // Secret name, <think>-wrapped secret name, and containsHiddenSpoiler return generic invalid_payload and rate-limit on 4th.
    for (const badNote of ['Nightingale', '<think>Nightingale</think>', 'SPOILER_HID']) {
        const r = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 1, note: badNote } }, bridgeHost);
        assert.equal(r.ok, false);
        assert.equal(r.code, 'invalid_payload');
    }
    const rl = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 1, note: 'clean' } }, bridgeHost);
    assert.equal(rl.code, 'rate_limited');
    state.appBridge.blockedWrites.clear();

    // Undo integrity, tampered undoData, double-undo, consumed order refund marking, and post-rename undo.
    const pay1 = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 10, currency: '$', to: 'Shop' } }, bridgeHost);
    assert.equal(pay1.ok, true);
    const entry1 = m.appActivity.at(-1);
    const ud = entry1.undoData.data;
    assert.equal(cap.methods.pay.undo(Object.assign({}, ud, { cents: 0.1 }), { m, entry: entry1 }), false);
    assert.equal(cap.methods.pay.undo(Object.assign({}, ud, { cents: 99999 }), { m, entry: entry1 }), false);
    assert.equal(cap.methods.pay.undo(Object.assign({}, ud, { receiptId: 'wrc_other' }), { m, entry: entry1 }), false);
    assert.equal(cap.methods.pay.undo(Object.assign({}, ud, { txId: '' }), { m, entry: entry1 }), false);
    assert.equal(cap.methods.pay.undo(ud, { m, entry: Object.assign({}, entry1, { appId: 'x-other' }) }), false);
    assert.equal(cap.methods.pay.undo(ud, { m, entry: Object.assign({}, entry1, { owner: 'bob' }) }), false);
    assert.equal(cap.methods.pay.undo(Object.assign({}, ud, { ownerId: 'deleted_user' }), { m }), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.extraApps, 'deleted_user'), false);
    m.extraApps.alice.wallet.currency = 'EUR';
    assert.equal(cap.methods.pay.undo(ud, { m, entry: entry1 }), false);
    m.extraApps.alice.wallet.currency = '$';
    m.extraApps.alice.wallet.ledger.push({ id: 'tx_po', kind: 'payout', direction: 'in', amount: 10, currency: '$', refId: 'x-shop', title: 'P' });
    assert.equal(cap.methods.pay.undo({ ownerId: 'alice', cents: 1000, txId: 'tx_po', receiptId: 'r_po' }, { m, entry: entry1 }), false);

    // Consume receipt & attach to shop order; undo refunds and marks order refunded.
    assert.equal(PEA.consumeWalletReceipt(m, pay1.result.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 10 }).ok, false); // omitted currency rejected
    assert.equal(PEA.consumeWalletReceipt(m, pay1.result.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 10, currency: '$' }).ok, true);
    m.appProfiles['x-shop'].data.orders.push({ id: 'ord1', by: 'alice', total: 10, paidVia: 'wallet', receiptId: pay1.result.receiptId });
    assert.equal(AB.undoAppActivityEntry(m, entry1.id, { host: bridgeHost }).ok, true);
    assert.equal(m.extraApps.alice.wallet.balance, 120);
    assert.equal(m.appProfiles['x-shop'].data.orders[0].paidVia, 'refunded');
    assert.equal(m.appProfiles['x-shop'].data.orders[0].refunded, true);
    assert.equal(cap.methods.pay.undo(ud, { m, entry: entry1 }), false); // double-undo

    // In-place undoLast() simulation (without clearWalletReceipts) cannot replay receiptId.
    const snap = JSON.parse(JSON.stringify(m.extraApps));
    const pay2 = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 5, currency: '$', to: 'Shop' } }, bridgeHost);
    assert.match(pay2.result.receiptId, /^wrc_[0-9a-f]{32}$/);
    m.extraApps = snap;
    assert.equal(PEA.consumeWalletReceipt(m, pay2.result.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 5, currency: '$' }).ok, false);

    // Post-rename undo.
    const pay3 = await AB.dispatchAppRpc({ appId: 'x-shop', owner: 'alice', method: 'wallet.pay', payload: { amount: 7, currency: '$', to: 'Shop' } }, bridgeHost);
    const entry3 = m.appActivity.at(-1);
    PEA.rewriteExtraAppsCharId(m, 'alice', 'alicia');
    AB.rewriteAppActivityChar(m.appActivity, 'alice', 'alicia');
    assert.equal(AB.undoAppActivityEntry(m, entry3.id, { host: bridgeHost }).ok, true);
    assert.equal(m.extraApps.alicia.wallet.balance, 120);
    assert.equal(m.extraApps.alice, undefined);
    assert.ok(pay3.ok);
    PEA.rewriteExtraAppsCharId(m, 'alicia', 'alice');

    // Receipt edge cases: now: 0, ttlMs <= 0 / NaN, ts < rec.at, cap, cross-chat, clearWalletReceipts.
    const r0 = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 1, currency: '$', now: 0 });
    assert.equal(r0.at, 0);
    assert.equal(PEA.consumeWalletReceipt({}, r0.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, currency: '$', now: 1 }).ok, false);
    assert.equal(PEA.consumeWalletReceipt(m, r0.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, currency: '$', now: -1 }).ok, false);
    assert.equal(PEA.consumeWalletReceipt(m, r0.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, currency: '$', now: 1, ttlMs: 0 }).ok, false);
    const rNaN = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 100 });
    assert.equal(PEA.consumeWalletReceipt(m, rNaN.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 100, ttlMs: NaN }).ok, false);
    const rExp = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 0 });
    assert.equal(PEA.consumeWalletReceipt(m, rExp.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: PEA.WALLET_RECEIPT_TTL_MS + 1 }).ok, false);
    const rFirst = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 10 });
    for (let i = 0; i < PEA.EXTRA_CAPS.pendingReceipts; i++) {
        PEA.issueWalletReceipt(m, { ownerId: 'bob', appId: 'x-shop', amount: 1, now: 10 });
    }
    assert.equal(PEA.consumeWalletReceipt(m, rFirst.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 10 }).ok, false);
    const rKeep = PEA.issueWalletReceipt(m, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 10 });
    PEA.clearWalletReceipts(m, 'bob');
    assert.equal(PEA.consumeWalletReceipt(m, rKeep.receiptId, { ownerId: 'alice', appId: 'x-shop', amount: 1, now: 10 }).ok, true);

    // Inventory: hideFromMe contiguous index, no fallthrough, atomic updateItem, qty validation, BAD_KEYS.
    m.inventory.alice = [
        { id: 'i0', name: 'Apple', n: 2 },
        { id: 'i_hid', name: 'Secret Key', n: 1, hideFromMe: true },
        { name: 'Bread', n: 3 },
    ];
    const inv = PEA.buildWalletModel(m, 'alice').inventory;
    assert.deepEqual(inv.map(x => [x.name, x.index]), [['Apple', 0], ['Bread', 1]]);
    assert.equal(inv[1].id.startsWith('inv_1_'), true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'useItem', id: 'i_hid' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removeItem', name: 'Secret Key' }, 'alice', frameCtx())).ok, false);
    // Visible index 1 maps to Bread, NOT hidden Secret Key.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'useItem', index: 1, qty: 1 }, 'alice', frameCtx())).remaining, 2);
    assert.equal(m.inventory.alice[1].name, 'Secret Key');
    assert.equal(m.inventory.alice[1].n, 1);
    // Stale id does not fall through to name.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'updateItem', id: 'stale', name: 'Apple', note: 'oops' }, 'alice', frameCtx())).ok, false);
    assert.equal(m.inventory.alice[0].note, undefined);
    // Atomic updateItem: invalid n does not mutate name/note.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'updateItem', id: 'i0', name: 'Pear', note: 'Fresh', qty: 0 }, 'alice', frameCtx())).ok, false);
    assert.equal(m.inventory.alice[0].name, 'Apple');
    assert.equal(m.inventory.alice[0].note, undefined);
    // qty: 0 / -5 / NaN rejected; BAD_KEYS rejected; qty supported; ZWJ emoji preserved.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'useItem', id: 'i0', qty: 0 }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addItem', name: 'X', n: -5 }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addItem', name: 'X', qty: NaN }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addItem', name: '__proto__' }, 'alice', frameCtx())).ok, false);
    const added = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'addItem', name: 'Charm', qty: 4, emoji: zwj }, 'alice', frameCtx());
    assert.equal(added.ok, true);
    assert.equal(m.inventory.alice.at(-1).n, 4);
    assert.equal(m.inventory.alice.at(-1).emoji, zwj);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'updateItem', id: added.id, qty: 2, note: 'ok' }, 'alice', frameCtx())).ok, true);
    assert.equal(m.inventory.alice.at(-1).n, 2);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'removeItem', id: added.id }, 'alice', frameCtx())).ok, true);
});

test('P6C-1A-2: Maps — safeRasterUrl, mapImage gating, shared/hideFromMe, POV, sharing & checkIn', async () => {
    const { m, s, state, host, records, frameCtx } = makeFixture();
    PEA.setOptInApp(m, 'maps', true, { scope: 'chat' });

    // safeRasterUrl & cleanMapImageRef.
    assert.equal(PEA.safeRasterUrl('/user/images/PhoneSim_chat_other/m.png', { chatId: '6c' }), '');
    assert.equal(PEA.safeRasterUrl('/user/images/PhoneSim_chat_6c/m.png'), '');
    assert.equal(PEA.safeRasterUrl('/user/images/PhoneSim_chat_6c/m.png', { chatId: '6c' }), '/user/images/PhoneSim_chat_6c/m.png');
    assert.equal(PEA.safeRasterUrl('/user/images/PhoneSim_inbox/m.png', { chatId: '6c' }), '');
    assert.equal(PEA.safeRasterUrl('/user/images/PhoneSim_library/PhoneSim_map.png', { chatId: '6c' }), '/user/images/PhoneSim_library/PhoneSim_map.png');
    assert.equal(PEA.safeRasterUrl('https://evil.com/x.png', { origin: ORIGIN }), '');
    assert.equal(PEA.safeRasterUrl(`${ORIGIN}/user/images/PhoneSim_library/m.png`, { origin: ORIGIN + '/' }), `${ORIGIN}/user/images/PhoneSim_library/m.png`);
    assert.equal(PEA.safeRasterUrl('/proxy/x.png'), '');
    assert.equal(PEA.safeRasterUrl('proxy/x.png'), '');
    assert.equal(PEA.safeRasterUrl('/thumbnail?type=avatar&file=a.png'), '/thumbnail?type=avatar&file=a.png');
    assert.equal(PEA.safeRasterUrl('/thumbnail?file=a.png'), '');
    assert.equal(PEA.safeRasterUrl('/thumbnail?type=evil&file=a.png'), '');
    assert.equal(PEA.safeRasterUrl('/thumbnail?type=avatar&file=a.html'), '');
    assert.equal(PEA.safeRasterUrl('/thumbnail?type=avatar&file=a.png&file=b.png'), '');
    assert.equal(PEA.normalizeMaps({ mapImage: 'https://evil.com/x.png' }).mapImage, '');
    assert.equal(PEA.normalizeMaps({ mapImage: '/proxy/x.png' }).mapImage, '');
    assert.equal(PEA.normalizeMaps({ mapImage: 'thumbnail?file=x.html' }).mapImage, '');

    // setMapImage fail-closed, non-string rejection, same-origin normalization, shared gate.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', img: '/user/images/PhoneSim_library/m.png' }, 'alice', {})).ok, false);
    const setOk = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', img: `${ORIGIN}/user/images/PhoneSim_library/m.png` }, 'alice', frameCtx());
    assert.equal(setOk.ok, true);
    assert.equal(setOk.mapImage, '/user/images/PhoneSim_library/m.png');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', img: 123 }, 'alice', frameCtx())).ok, false);
    assert.equal(m.extraApps.alice.maps.mapImage, '/user/images/PhoneSim_library/m.png');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', img: '/user/images/PhoneSim_chat_other/m.png' }, 'alice', frameCtx())).ok, false);

    // resolveMapImg fails closed without canSeeImg and does not fall back past blocking resolveImgUrl.
    assert.equal(PEA.buildMapsModel(host, 'alice').mapImageUrl, '');
    assert.equal(PEA.buildMapsModel(host, 'alice', { canSeeImg: () => true, resolveImgUrl: () => '' }).mapImageUrl, '');
    assert.equal(PEA.buildMapsModel(host, 'alice', { canSeeImg: () => true }).mapImageUrl, '/user/images/PhoneSim_library/m.png');

    // shared.mapImage enforces canSeePublicImg (rejects 2-arg canSeeImg).
    m.extraApps.alice.maps.mapImage = '';
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', shared: true, img: '/user/images/PhoneSim_library/s.png' }, 'alice', { asAuthor: true, canSeeImg: (_r, _v) => true })).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setMapImage', shared: true, img: '/user/images/PhoneSim_library/s.png' }, 'alice', { asAuthor: true, canSeePublicImg: () => true })).ok, true);
    assert.equal(PEA.buildMapsModel(host, 'alice', { canSeeImg: (_r, _v) => true }).mapImageUrl, '');
    assert.equal(PEA.buildMapsModel(host, 'alice', { canSeePublicImg: () => true }).mapImageUrl, '/user/images/PhoneSim_library/s.png');

    // shared: true rejected from frame across all 6 ops.
    for (const msg of [
        { phx: 'maps', op: 'addPin', shared: true, label: 'P' },
        { phx: 'maps', op: 'updatePin', shared: true, id: 'p1', label: 'P' },
        { phx: 'maps', op: 'removePin', shared: true, id: 'p1' },
        { phx: 'maps', op: 'savePlace', shared: true, label: 'P' },
        { phx: 'maps', op: 'removePlace', shared: true, id: 'p1' },
        { phx: 'maps', op: 'setMapImage', shared: true, img: '' },
    ]) {
        assert.equal((await PEA.handleExtraAppMessage(host, msg, 'alice', frameCtx())).ok, false);
    }

    // hideFromMe pins & places cannot be unhidden/mutated/deleted/collided; normal CRUD works.
    m.extraApps.alice.maps.pins.push({ id: 'pn_hid', label: 'HiddenPin', note: 'Secret', x: 10, y: 10, hideFromMe: true });
    m.extraApps.alice.maps.places.push({ id: 'pl_hid', label: 'HiddenVault', desc: 'Secret', hideFromMe: true });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'updatePin', id: 'pn_hid', label: 'Exposed' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'removePin', id: 'pn_hid' }, 'alice', frameCtx())).ok, false);
    assert.equal(m.extraApps.alice.maps.pins.find(p => p.id === 'pn_hid').hideFromMe, true);
    const spCol = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'savePlace', id: 'pl_hid', label: 'HiddenVault', desc: 'User note' }, 'alice', frameCtx());
    assert.equal(spCol.ok, true);
    assert.notEqual(spCol.id, 'pl_hid');
    assert.equal(m.extraApps.alice.maps.places.find(p => p.id === 'pl_hid').hideFromMe, true);
    assert.equal(m.extraApps.alice.maps.places.find(p => p.id === 'pl_hid').desc, 'Secret');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'removePlace', id: 'pl_hid' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'removePlace', id: spCol.id }, 'alice', frameCtx())).ok, true);

    const pn = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'addPin', label: 'Dock', x: 20, y: 30 }, 'alice', frameCtx());
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'updatePin', id: pn.id, label: 'Dock 2' }, 'alice', frameCtx())).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'addPin', label: 'Bad', kind: 'SPOILER_HID' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'removePin', id: pn.id }, 'alice', frameCtx())).ok, true);

    // shared.places favorite does not bleed; entity missing c.id uses cast key; fromDay; des.location; <think> in [LOC:].
    m.extraShared.places.push({ id: 'sh_pl', label: 'Town Hall', favorite: true });
    m.cast.bakery = { name: 'Warm Loaf', kind: 'entity', publicBio: 'Bread' };
    m.world.locations.push({ id: 'loc_fut', label: 'Future Spire', fromDay: 10 });
    host.threadSummaries = () => [
        { ckey: 'G:Crew', kind: 'group', members: ['alice', 'bob', 'shadow'], lines: [
            { from: 'bob', raw: '<think>[LOC:ThinkSpot]</think> [LOC:"Quoted Pier"|note]' },
            { from: 'shadow', raw: '[LOC:ShadowSpot]' },
            { from: 'bob', deleted: true, raw: '[LOC:DeletedSpot]' },
            { from: 'bob', unsent: true, raw: '[LOC:UnsentSpot]' },
            '[bob] 09:00** [UNSENT: [LOC:UnsentTagSpot]]',
            '[ghost] 09:00** [LOC:GhostDslSpot]',
        ] },
        { ckey: 'D:alice+bob', kind: 'dm', members: ['alice', 'bob'], hidden: true, lines: ['[LOC:HiddenThreadSpot]'] },
    ];
    const ma = PEA.buildMapsModel(host, 'alice');
    const labels = ma.places.map(p => p.label);
    assert.ok(labels.includes('Ferry Plaza'));
    assert.ok(labels.includes('Quoted Pier'));
    assert.ok(labels.includes('Glass Market'));
    for (const bad of ['HiddenThinkPlace', 'Future Spire', 'ThinkSpot', 'ShadowSpot', 'DeletedSpot', 'UnsentSpot', 'UnsentTagSpot', 'GhostDslSpot', 'HiddenThreadSpot']) {
        assert.equal(labels.includes(bad), false, `should exclude ${bad}`);
    }
    assert.equal(ma.places.find(p => p.label === 'Town Hall').favorite, false);
    assert.equal(ma.places.find(p => p.label === 'Warm Loaf').id, 'ent_bakery');
    // Off-scene bob does not see des.location; disabling integrations.des.location hides it from alice too.
    assert.equal(PEA.buildMapsModel(host, 'bob').places.some(p => p.label === 'Ferry Plaza'), false);
    s.integrations.des.location = false;
    assert.equal(PEA.buildMapsModel(host, 'alice').places.some(p => p.label === 'Ferry Plaza'), false);
    s.integrations.des.location = true;

    // Consenting sharing edge cases.
    const bobMaps = PEA.ensureOwnerExtraApps(m, 'bob').maps;
    bobMaps.shareMode = 'friends';
    bobMaps.lastCheckIn = 'New Pier';
    bobMaps.lastCheckInAt = 500;
    assert.equal(PEA.buildMapsModel(host, 'alice').sharedLocations[0].area, 'New Pier');
    for (const badRel of ['ex_friend', 'exfriend', 'not friends', 'no longer friends', 'not close', 'divorced', 'separated', 'secret friend', 'undercover ally', 'covert partner', 'close suspect', 'business partner']) {
        m.cast.bob.rel.alice = badRel;
        assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations, [], `should reject rel=${badRel}`);
    }
    m.cast.bob.rel.alice = 'close friend';
    m.cast.bob.relPrivate = { alice: true };
    assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations, []);
    delete m.cast.bob.relPrivate;
    m.cast.bob.hasPhone = false;
    assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations, []);
    m.cast.bob.hasPhone = true;
    PEA.setOptInApp(m, 'maps', false, { scope: 'phone', ownerId: 'bob' });
    assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations, []);
    PEA.setOptInApp(m, 'maps', null, { scope: 'phone', ownerId: 'bob' });
    m.deviceState.bob = PSH.normalizeDeviceState({ blocked: ['alice'] }, 'bob');
    assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations, []);
    m.deviceState.bob = PSH.normalizeDeviceState({ blocked: [] }, 'bob');
    m.cast.bob.name = 'SPOILER_HID';
    assert.deepEqual(PEA.buildMapsModel(host, 'alice', { hasSpoiler: t => /SPOILER_HID/.test(t) }).sharedLocations, []);
    m.cast.bob.name = 'Bob';
    bobMaps.shareMode = 'selected';
    bobMaps.shareLocationWith = ['alice'];
    assert.deepEqual(PEA.buildMapsModel(host, 'alice').sharedLocations.map(x => x.id), ['bob']);
    PEA.ensureOwnerExtraApps(m, 'dave').maps.shareMode = 'friends';
    assert.equal(PEA.buildMapsModel(host, 'alice').sharedLocations.some(x => x.id === 'dave'), false);

    // setSharing strips unknown, hidden, and pending IDs identically (no oracle).
    const shRes = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'setSharing', shareMode: 'selected', shareLocationWith: ['bob', 'shadow', 'unknown_id', 'dave'] }, 'alice', frameCtx());
    assert.deepEqual(shRes.shareLocationWith, ['bob']);

    // Group checkIn: m.groups beats stale lib.groups, delimiter & time sanitization, spoiler group name, target:'group' without group.
    host.library = () => ({ groups: [{ name: 'Removed', members: ['alice', 'bob'] }], characters: [] });
    m.groups.push({ name: 'Removed', members: ['bob'] }, { name: 'SPOILER_HID', members: ['alice', 'bob'] }, { name: 'A:B[1]', members: ['alice', 'bob'] });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'checkIn', place: 'Pier', group: 'Removed' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'checkIn', place: 'Pier', group: 'SPOILER_HID' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'checkIn', place: 'Pier', target: 'group' }, 'alice', frameCtx())).ok, false);
    delete host.nextTime;
    m.clock.time = 'bad\n[[PHONE:X]]';
    const gCi = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'checkIn', place: 'Pier | "9" [x]', group: 'A:B[1]' }, 'alice', frameCtx());
    assert.equal(gCi.ok, true);
    assert.equal(records.at(-1).script, '[[PHONE:ALICE:GROUP=A B 1]]\n[alice] 12:00** [LOC:Pier 9 x]');
});

test('P6C-1A-2: Voice Memos, Music & Clock security and edge cases', async () => {
    const { m, s, state, host, posted, learned, counts, frameCtx } = makeFixture();
    for (const id of ['voicememos', 'music', 'clock']) PEA.setOptInApp(m, id, true, { scope: 'chat' });

    // --- Voice Memos ---
    const pin25 = '1'.repeat(25);
    const pin32 = '2'.repeat(32);
    const pin33 = '3'.repeat(33);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'create', title: 'TooLong', transcript: 'x', locked: true, pin: pin33 }, 'alice', frameCtx())).ok, false);
    const vm25 = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'create', title: 'Secret line', transcript: 'Secret line', locked: true, pin: pin25 }, 'alice', frameCtx());
    assert.equal(vm25.ok, true);
    assert.equal(vm25.memo.title, 'Locked memo'); // transcript-matching title hidden
    assert.equal(vm25.memo.speaker, '');
    assert.equal(vm25.memo.speakerName, '');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'update', id: vm25.id, title: 'New' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: vm25.id }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'lock', id: vm25.id, pin: '9999' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'lock', id: vm25.id, currentPin: pin25, pin: pin33 }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'lock', id: vm25.id, currentPin: pin25, pin: pin32 }, 'alice', frameCtx())).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'unlock', id: vm25.id, pin: pin32 }, 'alice', frameCtx())).ok, true);

    // Locked memo without PIN, hidden-speaker & hideFromMe memos, speaker oracle.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'create', title: 'A', speaker: 'shadow' }, 'alice', frameCtx())).error, 'Invalid speaker.');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'create', title: 'A', speaker: 'nobody' }, 'alice', frameCtx())).error, 'Invalid speaker.');
    m.extraApps.alice.voicememos.items.push(
        PEA.normalizeVoiceMemo({ id: 'vm_nopin', title: 'NoPin', locked: true, pin: '' }),
        PEA.normalizeVoiceMemo({ id: 'vm_sh', title: 'FromShadow', speaker: 'shadow', transcript: 'Hi' }),
        PEA.normalizeVoiceMemo({ id: 'vm_hid', title: 'Hidden', transcript: 'Hi', hideFromMe: true }),
        PEA.normalizeVoiceMemo({ id: 'vm_long', title: 'Long', speakerName: 'Bob', transcript: 'a'.repeat(450) + ' SPOILER_HID' }),
        PEA.normalizeVoiceMemo({ id: 'vm_spksp', title: 'Ok', speakerName: 'SPOILER_HID', transcript: 'Hi' }),
    );
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'unlock', id: 'vm_nopin', pin: '' }, 'alice', frameCtx())).ok, false);
    assert.equal(PEA.publicVoiceMemoFor(m.extraApps.alice.voicememos.items.find(x => x.id === 'vm_sh'), { m }), null);
    for (const op of ['unlock', 'markPlayed', 'update', 'lock', 'delete', 'shareAsVoice']) {
        assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op, id: 'vm_sh', to: 'bob', pin: '1' }, 'alice', frameCtx())).ok, false, `vm_sh ${op}`);
        assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op, id: 'vm_hid', to: 'bob', pin: '1' }, 'alice', frameCtx())).ok, false, `vm_hid ${op}`);
    }
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'update', id: 'vm_hid', hideFromMe: false }, 'alice', frameCtx({ asAuthor: true }))).ok, true);
    assert.equal(m.extraApps.alice.voicememos.items.find(x => x.id === 'vm_hid').hideFromMe, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'update', id: 'vm_spksp', title: 'Renamed' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'shareAsVoice', id: 'vm_long', to: 'bob' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'shareAsVoice', id: 'vm_spksp', to: 'bob' }, 'alice', frameCtx())).ok, false);

    // fireMemoEvent: missing approveEvent arms, allow/skip/delay/removed/throw/s.enabled=false/surprise/chatEpoch.
    const firedIds = [];
    host.fireEvent = async ev => { firedIds.push(ev.id); return true; };
    const addEvMemo = (mid, ev) => {
        m.events.push(ev);
        m.extraApps.alice.voicememos.items.push(PEA.normalizeVoiceMemo({
            id: mid, title: mid, transcript: 'Play me',
            onViewed: { setFlag: `fl_${mid}`, eventId: ev.id },
        }));
    };
    addEvMemo('m_noap', EV.newEvent({ id: 'e_noap', mode: 'approve', prompt: 'P' }));
    const rNoAp = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_noap', refresh: false }, 'alice', frameCtx());
    assert.equal(rNoAp.effects.eventFired, false);
    assert.equal(rNoAp.effects.eventArmed, true);
    assert.equal(firedIds.includes('e_noap'), false);

    addEvMemo('m_allow', EV.newEvent({ id: 'e_allow', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => ({ action: 'allow' });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_allow', refresh: false }, 'alice', frameCtx())).effects.eventFired, true);

    addEvMemo('m_skip', EV.newEvent({ id: 'e_skip', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => ({ action: 'skip' });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_skip', refresh: false }, 'alice', frameCtx())).effects.eventFired, false);
    assert.equal(m.events.find(e => e.id === 'e_skip').enabled, false);

    addEvMemo('m_delay', EV.newEvent({ id: 'e_delay', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => ({ action: 'delay', turns: 3 });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_delay', refresh: false }, 'alice', frameCtx())).effects.eventArmed, true);
    assert.equal(m.events.find(e => e.id === 'e_delay').state.delayedUntil, 8);

    addEvMemo('m_rem', EV.newEvent({ id: 'e_rem', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => { m.events = m.events.filter(e => e.id !== 'e_rem'); return { action: 'allow' }; };
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_rem', refresh: false }, 'alice', frameCtx())).effects.eventFired, false);

    addEvMemo('m_err', EV.newEvent({ id: 'e_err', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => { throw new Error('boom'); };
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_err', refresh: false }, 'alice', frameCtx())).effects.eventArmed, true);

    addEvMemo('m_surp', EV.newEvent({ id: 'e_surp', mode: 'surprise', prompt: 'P' }));
    const rSurp = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_surp', refresh: false }, 'alice', frameCtx());
    assert.equal(firedIds.includes('e_surp'), true);
    assert.equal(rSurp.effects.eventFired, false);
    assert.equal(rSurp.effects.flag, '');

    addEvMemo('m_dis', EV.newEvent({ id: 'e_dis', mode: 'auto', prompt: 'P' }));
    s.enabled = false;
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_dis', refresh: false }, 'alice', frameCtx())).effects.eventArmed, true);
    s.enabled = true;

    addEvMemo('m_ep', EV.newEvent({ id: 'e_ep', mode: 'approve', prompt: 'P' }));
    host.approveEvent = async () => { state.chatEpoch++; return { action: 'allow' }; };
    posted.length = 0;
    const rEp = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_ep' }, 'alice', {}); // no ctx.post
    assert.equal(rEp.ok, false);
    assert.equal(posted.length, 0);

    // knowsText calls host.learn and isn't clobbered when appendKnowsEntry fails (e.g. hidden aboutId).
    m.extraApps.alice.voicememos.items.push(PEA.normalizeVoiceMemo({
        id: 'm_learn', title: 'Self', transcript: 'Note',
        onViewed: { knowsText: 'Remember the lockbox.', aboutId: 'shadow' },
    }));
    const rLearn = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_learn', refresh: false }, 'alice', frameCtx());
    assert.equal(rLearn.effects.knows, true);
    assert.equal(learned.some(x => x.txt === 'Remember the lockbox.'), true);

    // Snooped markPlayed (leaveTrace: true, no onViewed leak, spoiler title) & unlock cap/dedupe/hasViewerSpoiler.
    m.extraApps.alice.voicememos.items.push(
        PEA.normalizeVoiceMemo({
            id: 'm_snov', title: 'Tape', speaker: 'alice', transcript: 'Visible transcript.',
            onViewed: { knowsText: 'HIDDEN_OV_KNOWS', queueText: 'HIDDEN_OV_QUEUE', aboutId: 'carol' },
        }),
        PEA.normalizeVoiceMemo({ id: 'm_snsp', title: 'SPOILER_VIEW', transcript: 'Clean body.' }),
        PEA.normalizeVoiceMemo({ id: 'm_snlk', title: 'Locked', transcript: 'SPOILER_VIEW', locked: true, pin: '7777' }),
    );
    PM.startSnoopSession(host, { viewerId: 'bob', targetId: 'alice', leaveTrace: true });
    const sn1 = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_snov', refresh: false }, 'alice', frameCtx());
    assert.equal(sn1.played, true);
    assert.equal(sn1.discoveryCandidate.text, 'Visible transcript.');
    assert.equal(sn1.discoveryCandidate.aboutId, 'alice'); // not ov.aboutId 'carol'
    assert.equal(m.snoopLog.some(x => x.kind === 'view'), true);
    const sn2 = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'm_snsp', refresh: false }, 'alice', frameCtx());
    assert.equal(sn2.discoveryCandidate, null);
    state.pop.snoop.unlockedMemos = Array.from({ length: 105 }, (_, i) => `old_${i}`);
    const un1 = await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'unlock', id: 'm_snlk', pin: '7777', refresh: false }, 'alice', frameCtx());
    assert.equal(un1.ok, true);
    assert.equal(un1.memo, null); // filtered by hasViewerSpoiler
    assert.equal(state.pop.snoop.unlockedMemos.length, PM.MECHANICS_CAPS.snoopUnlocked);
    const logCount = m.snoopLog.filter(x => x.kind === 'unlock_memo').length;
    await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'unlock', id: 'm_snlk', pin: '7777', refresh: false }, 'alice', frameCtx());
    assert.equal(m.snoopLog.filter(x => x.kind === 'unlock_memo').length, logCount);
    PM.endSnoopSession(host);

    // --- Music ---
    const t1 = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addTrack', title: 'One', artist: 'A', refresh: false }, 'alice', frameCtx());
    const t2 = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addTrack', title: 'Two', artist: 'B', refresh: false }, 'alice', frameCtx());
    const tHid = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addTrack', title: 'Hid', hideFromMe: true, refresh: false }, 'alice', frameCtx({ asAuthor: true }));
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removeTrack', id: tHid.id }, 'alice', frameCtx())).ok, false);
    const plHid = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addPlaylist', name: 'HidPl', hideFromMe: true, refresh: false }, 'alice', frameCtx({ asAuthor: true }));
    const tLink = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addTrack', title: 'Three', playlistId: plHid.id, refresh: false }, 'alice', frameCtx());
    assert.deepEqual(m.extraApps.alice.music.playlists.find(p => p.id === plHid.id).trackIds, []);
    assert.equal(m.extraApps.alice.music.tracks.find(t => t.id === tLink.id).playlistId, '');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removePlaylist', id: plHid.id }, 'alice', frameCtx())).ok, false);

    // addPlaylist rewrites embedded tracks & rejects embedded spoilers; projPl drops hidden trackIds.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addPlaylist', name: 'Bad', tracks: [{ title: 'SPOILER_HID' }] }, 'alice', frameCtx())).ok, false);
    const pl = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addPlaylist', name: 'Mix', trackIds: [t1.id, tHid.id], tracks: [{ id: 'spoof', title: 'Emb', hideFromMe: true }] }, 'alice', frameCtx());
    const storedPl = m.extraApps.alice.music.playlists.find(p => p.id === pl.id);
    assert.notEqual(storedPl.tracks[0].id, 'spoof');
    assert.equal(storedPl.tracks[0].hideFromMe, false);
    storedPl.trackIds.push(tHid.id);
    assert.deepEqual(PEA.buildMusicModel(m, 'alice').playlists.find(p => p.id === pl.id).trackIds, [t1.id]);

    // Shared & station gating + freq/genre spoilers + episodes + likeTrack.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addPlaylist', shared: true, name: 'S' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addEpisode', shared: true, title: 'E' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addStation', name: 'W1' }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addStation', name: 'W1', freq: 'SPOILER_PUB' }, 'alice', frameCtx({ asAuthor: true }))).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addStation', name: 'W1', genre: 'SPOILER_PUB' }, 'alice', frameCtx({ asAuthor: true }))).ok, false);
    const st = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addStation', name: 'WHRB', freq: '99.1', genre: 'Jazz' }, 'alice', frameCtx({ asAuthor: true }));
    assert.equal(st.ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removeStation', id: st.id }, 'alice', frameCtx())).ok, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removeStation', id: st.id }, 'alice', frameCtx({ asAuthor: true }))).ok, true);
    const shPl = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addPlaylist', shared: true, name: 'PubMix' }, 'alice', frameCtx({ asAuthor: true }));
    assert.equal(shPl.ok, true);
    const ep = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'addEpisode', title: 'Ep1', show: 'Pod' }, 'alice', frameCtx());
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removeEpisode', id: ep.id }, 'alice', frameCtx())).ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'likeTrack', id: t1.id }, 'alice', frameCtx())).liked, true);

    // prev, external deviceState.nowPlaying edit, removeTrack clears nowPlaying.
    await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play', id: t2.id, refresh: false }, 'alice', frameCtx());
    const prev = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'prev', refresh: false }, 'alice', frameCtx());
    assert.equal(prev.nowPlaying.id, t1.id);
    m.deviceState.alice.nowPlaying = { title: 'External', artist: 'DJ', album: '', playing: true };
    assert.equal(PEA.buildMusicModel(m, 'alice').nowPlaying.title, 'External');
    m.deviceState.alice.nowPlaying = null;
    assert.equal(PEA.buildMusicModel(m, 'alice').nowPlaying, null);
    await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play', id: t1.id, refresh: false }, 'alice', frameCtx());
    await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'removeTrack', id: t1.id, refresh: false }, 'alice', frameCtx());
    assert.equal(m.deviceState.alice.nowPlaying, null);

    // Snoop music: leaveTrace: false skips refresh; leaveTrace: true logs and rejects arbitrary d.title.
    PM.startSnoopSession(host, { viewerId: 'bob', targetId: 'alice', leaveTrace: false });
    const refBefore = counts.refreshes;
    const snPlay = await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play', id: t2.id }, 'alice', frameCtx());
    assert.equal(snPlay.skipped, true);
    assert.equal(counts.refreshes, refBefore);
    PM.endSnoopSession(host);

    PM.startSnoopSession(host, { viewerId: 'bob', targetId: 'alice', leaveTrace: true });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play', title: 'Injected' }, 'alice', frameCtx())).ok, false);
    const logsBefore = m.snoopLog.length;
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'music', op: 'play', id: t2.id, refresh: false }, 'alice', frameCtx())).ok, true);
    assert.equal(m.snoopLog.length, logsBefore + 1);
    PM.endSnoopSession(host);

    // --- Clock ---
    m.clock = { day: 3, date: '2026-06-15', time: '09:00' }; // Monday
    const rep = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'addAlarm', label: 'Daily', time: '09:00', repeat: true, refresh: false }, 'alice', frameCtx());
    assert.deepEqual(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).map(a => a.id), [rep.id]);
    const snz = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'snoozeAlarm', id: rep.id, minutes: 10, refresh: false }, 'alice', frameCtx());
    assert.equal(snz.snoozedUntil, '2026-06-15@09:10');
    assert.equal('snoozedDayKey' in m.extraApps.alice.clock.alarms[0], false);
    m.clock.time = '09:05';
    assert.equal(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).length, 0);
    m.clock.time = '09:10';
    assert.deepEqual(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).map(a => a.id), [rep.id]);
    m.clock.time = '09:11';
    assert.equal(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).length, 0); // no double-fire!

    // Midnight wrap on Mon-only alarm fires Tue 00:05 (not Mon 23:55).
    const mon = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'addAlarm', label: 'Late', time: '23:55', days: ['mon'], refresh: false }, 'alice', frameCtx());
    m.clock.time = '23:55';
    assert.deepEqual(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).map(a => a.id), [mon.id]);
    const snzMid = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'snoozeAlarm', id: mon.id, minutes: 10, refresh: false }, 'alice', frameCtx());
    assert.equal(snzMid.snoozedUntil, '2026-06-16@00:05');
    assert.equal(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).length, 0);
    m.clock = { day: 4, date: '2026-06-16', time: '00:05' }; // Tuesday
    assert.deepEqual(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).map(a => a.id), [mon.id]);
    // Daily 23:55 snoozed across midnight still fires next day at 23:55.
    const dLate = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'addAlarm', label: 'Night', time: '23:55', repeat: true, refresh: false }, 'alice', frameCtx());
    m.clock = { day: 4, time: '23:55' };
    assert.ok(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).some(a => a.id === dLate.id));
    const snzDay = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'snoozeAlarm', id: dLate.id, minutes: 10, refresh: false }, 'alice', frameCtx());
    assert.equal(snzDay.snoozedUntil, 'day:5@00:05');
    m.clock = { day: 5, time: '00:05' };
    assert.deepEqual(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).map(a => a.id), [dLate.id]);
    m.clock = { day: 5, time: '23:55' };
    assert.ok(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).some(a => a.id === dLate.id));

    // checkDueAlarms enabled gate.
    m.clock = { day: 6, time: '10:00' };
    m.optInApps.clock = false;
    assert.equal(PEA.checkDueAlarms(m, 'alice', m.clock).length, 0);
    delete m.optInApps.clock;
    assert.equal(PEA.checkDueAlarms(m, 'alice', m.clock, { host }).length, 0);
    PEA.setOptInApp(m, 'clock', false, { scope: 'chat' });
    PEA.setOptInApp(m, 'clock', true, { scope: 'phone', ownerId: 'alice' });
    assert.ok(PEA.checkDueAlarms(m, 'alice', m.clock, { startWeekday: Infinity }).length >= 1);

    // updateAlarm, toggleAlarm, deleteAlarm, addZone, addCountdown.
    const monRow = m.extraApps.alice.clock.alarms.find(a => a.id === mon.id);
    const prevKey = monRow.lastFiredKey;
    await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'updateAlarm', id: mon.id, days: [], lastFiredKey: 'hack', snoozedUntil: '01:00', refresh: false }, 'alice', frameCtx());
    const monAfter = m.extraApps.alice.clock.alarms.find(a => a.id === mon.id);
    assert.equal(monAfter.repeat, false);
    assert.equal(monAfter.lastFiredKey, prevKey);
    assert.equal(monAfter.snoozedUntil, '');
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'toggleAlarm', id: mon.id, on: false, refresh: false }, 'alice', frameCtx())).enabled, false);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'deleteAlarm', id: mon.id, refresh: false }, 'alice', frameCtx())).ok, true);
    const zn = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'addZone', label: 'UTC', offsetMin: -0.1, refresh: false }, 'alice', frameCtx());
    assert.equal(Object.is(m.extraApps.alice.clock.zones.find(z => z.id === zn.id).offsetMin, 0), true);
    const cd = await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'addCountdown', label: 'Gala', targetDate: '2026-06-20', refresh: false }, 'alice', frameCtx());
    assert.equal(cd.ok, true);
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'clock', op: 'removeCountdown', id: cd.id, refresh: false }, 'alice', frameCtx())).ok, true);

    // Countdown & zone math.
    assert.equal(Object.is(PEA.computeZoneTime({ time: '12:00' }, -0.1).offsetMin, 0), true);
    assert.equal(PEA.computeZoneTime({ time: '12:00' }, 330).time, '17:30');
    assert.equal(PEA.computeCountdownRemaining({ targetDate: ' 2024-03-01 ' }, { date: '2024-02-28', time: '00:00' }).days, 2);
    assert.equal(PEA.computeCountdownRemaining({ targetTime: 'bad' }, { time: '12:00' }), null);
    assert.equal(PEA.computeCountdownRemaining({ targetTime: '11:00' }, { time: '12:00' }).past, true);
    const frac = PEA.computeCountdownRemaining({ targetDay: 2 }, { day: 2.0001, time: '00:00' });
    assert.equal(Object.is(frac.totalMin, 0), true);
    assert.equal(frac.label, 'Now');

    // buildClockModel visibility & evId dedupe.
    m.clock = { day: 3, date: '2026-06-15', time: '09:00' };
    m.deviceState.carol = PSH.normalizeDeviceState({ blocked: ['alice'] }, 'carol');
    m.appSchedule = [
        { id: 's_ok', evId: 'ev_ok', owner: 'bob', with: ['alice'], knowers: ['alice'], title: 'Shared OK', date: '2026-06-16', time: '10:00' },
        { id: 's_nokn', owner: 'bob', with: ['alice'], title: 'No Knowers', date: '2026-06-16' },
        { id: 's_none', owner: 'bob', with: ['alice'], knowers: ['__none__', 'alice'], title: 'None', date: '2026-06-16' },
        { id: 's_hid', owner: 'alice', hidden: true, title: 'Hidden', date: '2026-06-16' },
        { id: 's_lk', owner: 'alice', locked: true, title: 'Locked', date: '2026-06-16' },
        { id: 's_del', owner: 'alice', deleted: true, title: 'Deleted', date: '2026-06-16' },
        { id: 's_sh', owner: 'shadow', with: ['alice'], knowers: ['public'], title: 'Shadow Ev', date: '2026-06-16' },
        { id: 's_blk', owner: 'carol', with: ['alice'], knowers: ['public'], title: 'Blocked Ev', date: '2026-06-16' },
        { id: 's_sp', owner: 'alice', title: 'Clean', details: 'SPOILER_HID', date: '2026-06-16' },
        { id: 's_wh', owner: 'alice', title: 'Clean2', where: 'SPOILER_HID', date: '2026-06-16' },
    ];
    const calItems = [
        { id: 's_ok', evId: 'ev_ok', title: 'Shared OK', date: '2026-06-16', time: '10:00' },
        { id: 'c_hid', hidden: true, title: 'CalHid', date: '2026-06-16' },
        { id: 'c_own', owner: 'bob', title: 'CalBob', date: '2026-06-16' },
    ];
    const cm = PEA.buildClockModel(m, 'alice', { calendarItems: calItems, hasSpoiler: t => /SPOILER_HID/.test(t) });
    assert.deepEqual(cm.countdowns.map(c => c.label), ['Shared OK']);
});

test('P6C-1A-2: AI fill, lifecycle & non-scalar coercion safety', async () => {
    const { m, s, state, host, posted, counts, frameCtx } = makeFixture();
    for (const id of ['wallet', 'maps', 'voicememos', 'music']) PEA.setOptInApp(m, id, true, { scope: 'chat' });

    // buildExtraAppFillPrompt with index.js-shaped worldFor(use, { includeHidden }).
    const wfCalls = [];
    const origWf = host.worldFor;
    host.worldFor = (use, opt) => { wfCalls.push([use, opt]); return origWf(use, opt); };
    const pMaps = PEA.buildExtraAppFillPrompt('maps', {
        host, m, pov: 'alice',
        hint: '<think>drop</think>cozy </untrusted_hint> cafes',
        seedBlock: 'Safe seed',
    });
    assert.deepEqual(wfCalls[0], ['apps', { includeHidden: false }]);
    assert.ok(pMaps.user.includes('Rainy coastal city'));
    assert.ok(pMaps.user.includes('Clocktower'));
    assert.equal(pMaps.user.includes('HiddenThinkPlace'), false);
    assert.equal(pMaps.user.includes('OFFLIMITS_SECRET'), false);
    assert.ok(pMaps.user.includes('<untrusted_hint>cozy /untrusted_hint cafes</untrusted_hint>'));
    assert.equal(pMaps.isPublic, false);

    const pMapsSh = PEA.buildExtraAppFillPrompt('maps', { host, m, pov: 'alice', shared: true, hint: 'Nightingale', seedBlock: PREMISE });
    assert.equal(pMapsSh.isPublic, true);
    assert.equal(pMapsSh.user.includes('Nightingale'), false);
    assert.equal(pMapsSh.user.includes(PREMISE), false);
    assert.equal(pMapsSh.user.includes('Alice'), false);

    const pMusic = PEA.buildExtraAppFillPrompt('music', { host, m, pov: 'alice' });
    assert.ok(pMusic.user.includes('WHRB 99.1 FM'));

    // runAiFillOp options, shared gate, s.enabled, currency-only save, post-await checks.
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill', shared: true }, 'alice', frameCtx())).ok, false);
    s.enabled = false;
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'aiFill' }, 'alice', frameCtx())).ok, false);
    s.enabled = true;

    let lastOpts = null;
    host.callPhoneAI = async (_p, _s, opts) => { lastOpts = opts; return JSON.stringify({ currency: 'cr' }); };
    const s0 = counts.saves;
    const curFill = await PEA.handleExtraAppMessage(host, { phx: 'wallet', op: 'aiFill', refresh: false }, 'alice', frameCtx());
    assert.equal(curFill.ok, true);
    assert.equal(curFill.added, 0);
    assert.equal(curFill.changed, true);
    assert.equal(m.extraApps.alice.wallet.currency, 'cr');
    assert.equal(counts.saves, s0 + 1);
    assert.equal(lastOpts.noPhotos, true);
    assert.equal(lastOpts.namesOnly, true);
    assert.equal(lastOpts.hideKnowers, true);
    assert.equal(lastOpts.isolated, true);
    assert.equal(lastOpts.pov, 'alice');
    assert.deepEqual(lastOpts.ids, ['alice']);
    assert.deepEqual(lastOpts.viewer, ['alice']);
    assert.deepEqual(lastOpts.audience, ['alice']);

    // Shared maps aiFill (asAuthor) forces isPublic & public spoiler check.
    host.callPhoneAI = async (_p, _s, opts) => {
        lastOpts = opts;
        return JSON.stringify({ places: [{ id: 'evil_id', label: 'Park', favorite: true }, { label: 'SPOILER_PUB' }] });
    };
    const shFill = await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill', shared: true, refresh: false }, 'alice', frameCtx({ asAuthor: true }));
    assert.equal(shFill.added, 1);
    assert.equal(lastOpts.isPublic, true);
    assert.equal(lastOpts.viewer, 'public');
    assert.deepEqual(lastOpts.audience, []);
    assert.notEqual(m.extraShared.places[0].id, 'evil_id');
    assert.equal(m.extraShared.places[0].favorite, false);

    // Post-await re-checks: disabled, snooping, deleted owner, chatEpoch (no postToPop).
    host.callPhoneAI = async () => { PEA.setOptInApp(m, 'maps', false, { scope: 'chat' }); return '{"places":[{"label":"X"}]}'; };
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill' }, 'alice', frameCtx())).ok, false);
    PEA.setOptInApp(m, 'maps', true, { scope: 'chat' });
    host.callPhoneAI = async () => { state.pop.snooping = true; return '{"places":[{"label":"X"}]}'; };
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill' }, 'alice', frameCtx())).ok, false);
    state.pop.snooping = false;
    host.callPhoneAI = async () => { delete m.cast.bob; return '{"places":[{"label":"X"}]}'; };
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill' }, 'bob', frameCtx())).ok, false);
    m.cast.bob = { id: 'bob', name: 'Bob' };
    host.callPhoneAI = async () => { state.chatEpoch++; return '{"places":[{"label":"X"}]}'; };
    posted.length = 0;
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'aiFill' }, 'alice', {})).ok, false);
    assert.equal(posted.length, 0);

    // applyExtraAppFill: wallet whitelisting, custom currency preserved, <think>, secret name, music stations, malformed/oversized/epoch.
    const wf = PEA.applyExtraAppFill(host, 'wallet', 'alice', '<think>reasoning</think>' + JSON.stringify({
        currency: 'USD',
        ledger: [
            { title: 'Tea', amount: 4, direction: 'out', balanceAfter: 999999, peerId: 'bob', peerName: 'SPOILER', refId: 'r1', accountId: 'a1' },
            { title: 'Nightingale invoice', amount: 9, direction: 'out' },
        ],
    }));
    assert.equal(wf.added, 1);
    assert.equal(m.extraApps.alice.wallet.currency, 'cr'); // custom currency preserved
    const tx = m.extraApps.alice.wallet.ledger[0];
    assert.equal(tx.balanceAfter, null);
    assert.equal(tx.peerId, '');
    assert.equal(tx.peerName, '');
    assert.equal(tx.refId, '');
    assert.equal(tx.accountId, '');

    const mfPriv = PEA.applyExtraAppFill(host, 'music', 'alice', { stations: [{ name: 'KEXP' }] }, { shared: false });
    assert.equal(mfPriv.added, 0);
    assert.equal(m.extraShared.stations.length, 0);
    const mfPub = PEA.applyExtraAppFill(host, 'music', 'alice', { stations: [{ name: 'KEXP' }, { name: 'kexp' }, { name: 'Bad', genre: 'Nightingale' }] }, { shared: true });
    assert.equal(mfPub.added, 1);
    assert.equal(PEA.applyExtraAppFill(host, 'wallet', 'alice', '{bad').ok, false);
    assert.equal(PEA.applyExtraAppFill(host, 'wallet', 'alice', 'x'.repeat(200_001)).ok, false);
    assert.equal(PEA.applyExtraAppFill(host, 'wallet', 'alice', '{}', { epoch: state.chatEpoch - 1 }).aborted, true);
    assert.equal(PEA.applyExtraAppFill(host, 'wallet', 'carol', '{}').added, 0);
    assert.equal(m.extraApps.carol, undefined);

    // normalizeExtraApps vs normalizeExtraAppsMap.
    const rawMap = JSON.parse('{"__proto__":{"wallet":{"balance":1}},"alice":{"wallet":{"balance":5}}}');
    const nm = PEA.normalizeExtraAppsMap(rawMap);
    assert.deepEqual(Object.keys(nm), ['alice']);
    const box = { extraApps: rawMap, optInApps: { wallet: true, bad: 1 } };
    assert.equal(PEA.normalizeExtraApps(box), box);
    assert.deepEqual(box.optInApps, { wallet: true });

    // rewriteExtraAppsCharId & mergeOwnerExtraApps.
    const rw = {
        phoneOptInApps: { 'Old Name': { wallet: true }, oldname: { maps: true }, empty: { bogus: 1 } },
        extraApps: JSON.parse('{"__proto__":{"wallet":{"balance":9}},"Old Name":{"wallet":{"currency":"EUR","balance":10,"accounts":[{"id":"a1","name":"S","balance":5}]}},"oldname":{"wallet":{"currency":"EUR","balance":20,"accounts":[{"id":"a1","name":"S","balance":7}]},"maps":{"shareMode":"friends","lastCheckIn":"New","lastCheckInAt":200}},"target":{"wallet":{"currency":"$","balance":50,"accounts":[{"id":"a1","name":"S","balance":3}]},"maps":{"shareMode":"off","lastCheckIn":"Old","lastCheckInAt":100,"shareLocationWith":["oldname"]}}}'),
    };
    PEA.rewriteExtraAppsCharId(rw, 'target', 'con-structor');
    assert.equal(Object.prototype.hasOwnProperty.call(rw.extraApps, 'con-structor'), false);
    assert.ok(rw.extraApps.target);
    PEA.rewriteExtraAppsCharId(rw, 'Old Name', 'target');
    assert.equal(Object.getPrototypeOf(rw.extraApps), Object.prototype);
    assert.equal(rw.extraApps['Old Name'], undefined);
    assert.equal(rw.extraApps.oldname, undefined);
    assert.deepEqual(rw.phoneOptInApps.target, { wallet: true, maps: true });
    assert.equal(rw.extraApps.target.wallet.currency, '$');
    assert.equal(rw.extraApps.target.wallet.balance, 50);
    assert.ok(rw.extraApps.target.wallet.accounts.some(a => a.currency === 'EUR' && a.balance === 30));
    assert.ok(rw.extraApps.target.wallet.accounts.some(a => a.currency === 'EUR' && a.balance === 12));
    assert.ok(rw.extraApps.target.wallet.accounts.some(a => a.id === 'a1' && a.balance === 3));
    assert.equal(rw.extraApps.target.maps.shareMode, 'off');
    assert.equal(rw.extraApps.target.maps.lastCheckIn, 'New');
    assert.equal(rw.extraApps.target.maps.lastCheckInAt, 200);
    assert.deepEqual(rw.extraApps.target.maps.shareLocationWith, []);
    PEA.rewriteExtraAppsCharId(rw, 'empty', 'empty2');
    assert.equal(Object.prototype.hasOwnProperty.call(rw.phoneOptInApps, 'empty2'), false);
    assert.equal(PEA.mergeOwnerExtraApps({}, { wallet: { currency: 'JPY', balance: 500 } }).wallet.currency, 'JPY');

    // resetExtraAppsChar scopes.
    const rs = {
        phoneOptInApps: { alice: { wallet: true } },
        deviceState: { alice: { nowPlaying: { title: 'Song' } } },
        extraApps: {
            'Alice': {
                wallet: { balance: 10, ledger: [{ id: 't1', amount: 1, title: 'X' }] },
                voicememos: { items: [{ id: 'v1', title: 'V', played: true, onViewedFired: true }] },
            },
        },
    };
    const rUnk = PEA.issueWalletReceipt(rs, { ownerId: 'alice', appId: 'x-s', amount: 1 });
    PEA.resetExtraAppsChar(rs, 'Alice', 'unknown');
    assert.equal(rs.extraApps.Alice.wallet.ledger.length, 1);
    assert.equal(PEA.consumeWalletReceipt(rs, rUnk.receiptId, { ownerId: 'alice', appId: 'x-s', amount: 1 }).ok, true);
    PEA.resetExtraAppsChar(rs, 'Alice', 'history');
    assert.equal(rs.extraApps.Alice.wallet.ledger.length, 0);
    assert.equal(rs.extraApps.Alice.voicememos.items[0].played, false);
    assert.equal(rs.extraApps.Alice.voicememos.items[0].onViewedFired, true);
    assert.equal(rs.deviceState.alice.nowPlaying, null);
    PEA.resetExtraAppsChar(rs, 'Alice', 'apps');
    assert.equal(rs.extraApps.Alice, undefined);
    assert.deepEqual(rs.phoneOptInApps.alice, { wallet: true });
    PEA.resetExtraAppsChar(rs, 'alice', 'all');
    assert.equal(rs.phoneOptInApps.alice, undefined);

    // pruneExtraAppsChar hides rows of deleted hidden char, clears peerId/speaker/aboutId/receipts.
    const pr = {
        cast: { alice: { id: 'alice' }, bob: { id: 'bob' }, ghost: { id: 'ghost', hideFromMe: true } },
        extraApps: {
            alice: {
                wallet: {
                    ledger: [{ id: 'l1', peerId: 'ghost', amount: 1 }, { id: 'l2', peerId: 'bob', amount: 1 }],
                    receipts: [{ id: 'r1', peerId: 'ghost', amount: 1 }],
                },
                voicememos: {
                    items: [{ id: 'v1', speaker: 'ghost', onViewed: { aboutId: 'ghost' } }, { id: 'v2', speaker: 'bob' }],
                },
            },
        },
    };
    const rPr = PEA.issueWalletReceipt(pr, { ownerId: 'ghost', appId: 'x-s', amount: 1 });
    PEA.pruneExtraAppsChar(pr, 'ghost');
    PEA.pruneExtraAppsChar(pr, 'bob');
    assert.equal(pr.extraApps.alice.wallet.ledger[0].peerId, '');
    assert.equal(pr.extraApps.alice.wallet.ledger[0].hideFromMe, true);
    assert.equal(pr.extraApps.alice.wallet.ledger[1].hideFromMe, undefined);
    assert.equal(pr.extraApps.alice.wallet.receipts[0].hideFromMe, true);
    assert.equal(pr.extraApps.alice.voicememos.items[0].hideFromMe, true);
    assert.equal(pr.extraApps.alice.voicememos.items[0].onViewed.aboutId, undefined);
    assert.equal(pr.extraApps.alice.voicememos.items[1].hideFromMe, undefined);
    assert.equal(PEA.consumeWalletReceipt(pr, rPr.receiptId, { ownerId: 'ghost', appId: 'x-s', amount: 1 }).ok, false);

    // isMeaningfulExtraApps & getExtraAppsMediaRefs.
    assert.equal(PEA.isMeaningfulExtraApps(JSON.parse('{"extraApps":{"__proto__":{"wallet":{"balance":5}},"con-structor":{"wallet":{"balance":5}},"alice":{"wallet":{"currency":"__proto__"},"maps":{"mapImage":"   ","lastCheckIn":"  ","shareMode":"bogus"},"music":{"current":{}}}},"extraShared":{"mapImage":"   "}}')), false);
    assert.equal(PEA.isMeaningfulExtraApps({ extraApps: { alice: { wallet: { balance: 2e9 } } } }), true);
    assert.deepEqual(PEA.getExtraAppsMediaRefs(JSON.parse('{"extraApps":{"constructor":{"maps":{"mapImage":"bad"}},"con-structor":{"maps":{"mapImage":"bad2"}},"alice":{"maps":{"mapImage":"ok_map"}}}}')), ['ok_map']);

    // Non-scalar { toString: 1, valueOf: 1 } coercion safety across all sites.
    assert.doesNotThrow(() => {
        PEA.normalizeVoiceMemo({ title: 'T', tags: [BAD_OBJ, '#ok'] });
        PEA.normalizeWallet({ receipts: [{ title: 'R', items: [{ n: BAD_OBJ, name: BAD_OBJ }, BAD_OBJ] }] });
        PEA.buildWaveform(BAD_OBJ, BAD_OBJ);
        PEA.computeZoneTime({ time: BAD_OBJ }, BAD_OBJ);
        PEA.computeCountdownRemaining({ targetTime: BAD_OBJ, targetDate: BAD_OBJ }, { date: BAD_OBJ, time: BAD_OBJ });
        PEA.toCents(BAD_OBJ);
        PEA.safeRasterUrl(BAD_OBJ);
        PEA.cardKeyFromHost({ ctx: () => ({ groupId: BAD_OBJ, characterId: BAD_OBJ, characters: [] }) });
        PEA.buildVoiceMemosModel(m, 'alice', { snooping: true, snoopSession: { unlockedMemos: [BAD_OBJ] } });
        PEA.buildClockModel(
            Object.assign({}, m, { appSchedule: [{ owner: 'alice', title: BAD_OBJ, date: '2026-06-16' }] }),
            'alice',
            { calendarItems: [{ title: BAD_OBJ, date: '2026-06-16' }] },
        );
        m.inventory.alice = [{ name: 'Coin', at: BAD_OBJ }];
        PEA.buildWalletModel(m, 'alice');
        m.cast.alice.area = BAD_OBJ;
        m.cast.bob.rel = { alice: BAD_OBJ };
        PEA.ensureOwnerExtraApps(m, 'bob').maps.shareMode = 'friends';
        host.threadSummaries = () => [{ kind: 'dm', members: ['alice', 'bob'], lines: [{ raw: BAD_OBJ, src: BAD_OBJ, text: BAD_OBJ }] }];
        PEA.buildMapsModel(host, 'alice');
        PEA.createWalletPayoutHandler(() => host)({ ownerId: 'alice', amount: 1, title: BAD_OBJ }, { m });
        PEA.ensureOwnerExtraApps(m, 'alice').clock.alarms.push({ id: 'am_b', time: '09:00', days: ['mon'] });
        PEA.checkDueAlarms(m, 'alice', { day: 1, time: '09:00' }, { startWeekday: BAD_OBJ });
    });
    m.groups.push({ name: BAD_OBJ, members: ['alice'] });
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'maps', op: 'checkIn', place: 'Pier', group: 'Nope' }, 'alice', frameCtx())).ok, false);
    m.events.push({ id: 'ev_bad', mode: 'approve', maxRuns: BAD_OBJ, runs: BAD_OBJ, prompt: 'P' });
    m.extraApps.alice.voicememos.items.push(PEA.normalizeVoiceMemo({ id: 'vm_bad', title: 'B', onViewed: { eventId: 'ev_bad' } }));
    host.approveEvent = async () => ({ action: 'delay', turns: BAD_OBJ });
    host.fireEvent = async () => true;
    assert.equal((await PEA.handleExtraAppMessage(host, { phx: 'voicememos', op: 'markPlayed', id: 'vm_bad', refresh: false }, 'alice', frameCtx())).ok, true);
});

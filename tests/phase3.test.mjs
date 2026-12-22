import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, prompts, toasts, readyCallbacks, events, makeEl, setFetch } = mock;

const ARCS = await import('../src/arcs.js');
const QU = await import('../src/quests.js');
const WEB = await import('../src/web.js');
const W = await import('../src/watcher.js');
const MEM = await import('../src/memory.js');
const UIA = await import('../src/ui-arcs.js');
const UIL = await import('../src/ui-lore.js');
const UIC = await import('../src/ui-copilot.js');
const UI = await import('../src/ui.js');
const IDX = await import('../index.js');

function resetSt() {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p3';
    stCtx.generateRaw = async () => '{}';
    stCtx.callGenericPopup = async () => true;
    delete stCtx.getTokenCountAsync;
    stCtx.ChatCompletionService.processRequest = async () => ({ choices: [{ message: { content: '{}' } }] });
    stCtx.ConnectionManagerRequestService.sendRequest = async () => ({ content: '{}' });
    stCtx.getWorldInfoNames = () => [];
    stCtx.loadWorldInfo = async () => null;
    stCtx.saveWorldInfo = async () => {};
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.sceneCache = null;
    IDX.state.batch = null;
    IDX.state.spend = null;
    IDX.state.promptLog = [];
    IDX.state.injectionBlocks = [];
    IDX.state.injection = null;
    IDX.state.injectionText = '';
    IDX.state._injKey = null;
    IDX.state.npcHint = null;
    IDX.state.pendingAfterReply = false;
    IDX.state.afterReplyBusy = false;
    IDX.state.drainingDeferred = false;
    IDX.state.genMode = 'normal';
    IDX.state.inflight = null;
    IDX.state.inflightType = null;
    IDX.state.inflightOffscreen = null;
    IDX.state.inflightHintQuests = null;
    IDX.state.inflightSeeds = new Set();
    IDX.state.hintQuests = [];
    IDX.state.forceHandoff = null;
    IDX.state.forceOffscreen = null;
    IDX.state.offscreenShown = [];
    IDX.state.copilotAi = [];
    IDX.state.copilotDismissed = [];
    IDX.state.pop = { pov: '', ckey: null, key: null, screen: null };
    IDX.state.des = null;
    IDX.state.newsBusy = false;
    IDX.state.forumBusy = false;
    IDX.state.watching = false;
    IDX.state.offscreenBusy = false;
    IDX.state.conflictBusy = false;
    IDX.state.backlogBusy = {};
    for (const k of Object.keys(IDX.state)) if (k.startsWith('feedBusy_')) IDX.state[k] = false;
    IDX.state.media.byKey = new Map();
    IDX.state.media.byId = new Map();
    IDX.state.media.items = [];
    IDX.state.media.store = { items: {}, files: {}, redirects: {} };
    IDX.state.store.refresh = async () => {};
    // Restore any custom-overridden built-in surfaces
    for (const sf of ARCS.listSeedSurfaces({ includeDisabled: true })) ARCS.unregisterSeedSurface(sf.key);

    const m = MEM.emptyMemory('chat-p3');
    m.chatId = 'chat-p3';
    m.clock = { day: 3, time: '14:00', date: '2026-05-10', updated: 1 };
    m.turn = 10;
    m.cast.alice = { id: 'alice', name: 'Alice', handle: 'alice', kind: 'character', hasPhone: true, area: 'Harbor' };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bob', kind: 'character', hasPhone: true, area: 'Uptown' };
    m.cast.carol = { id: 'carol', name: 'Carol', handle: 'carol', kind: 'character', hasPhone: true, area: 'Old Quarter' };
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = 'chat-p3';
    IDX.state.memory.save = () => {};
    IDX.state.memory.sharedFeeds = new Set(['news', 'forum', 'social', 'calendar', 'jobs']);
    const s = IDX.S();
    s.ai.enabled = true;
    s.ai.source = 'main';
    s.ai.pauseBackground = false;
    s.images.enabled = false;
    s.watcher.mode = 'off';
    s.events.enabled = false;
    s.outreach.enabled = false;
    s.rules.enabled = false;
    s.offscreenLife.enabled = false;
    IDX.rebuildEngine();
    return m;
}

function allPromptText() {
    return [...prompts.values()].map(p => p.text || '').join('\n');
}

test('1. normalizeArc idempotency, stable IDs, newStage uniqueness, and PhoneMemory.open migration', async () => {
    resetSt();
    const legacy = {
        id: 'qu_harbor',
        name: 'Harbor Ledger',
        enabled: true,
        premise: 'SECRET_PREMISE_1',
        stages: [
            { name: 'Rumours', brief: 'odd shipping crates', every: 6, obviousness: 'faint', advance: 'dock' },
            { name: 'Missing page', brief: 'torn manifest', every: 8, obviousness: 'noticeable', advance: '' },
        ],
        stage: 0,
        created: 12345,
    };
    const n1 = ARCS.normalizeArc(legacy);
    const n2 = ARCS.normalizeArc(n1);
    assert.deepEqual(n1, n2);
    assert.equal(n1.status, 'seeding');
    assert.equal(n1.locked, false);
    assert.equal(n1.stages[0].id, 'qu_harbor_s1');
    assert.equal(n1.stages[1].id, 'qu_harbor_s2');
    assert.equal(n1.stages[0].advanceMode, 'auto');

    const offLegacy = ARCS.normalizeArc({ id: 'qu_off', enabled: false, stages: [{ name: 'A' }] });
    assert.equal(offLegacy.status, 'dormant');
    assert.equal(ARCS.isArcLive(offLegacy), false);

    // Duplicate stage IDs get resolved uniquely; newStage produces unique IDs.
    const dup = ARCS.normalizeArc({ id: 'qu_dup', stages: [{ id: 'same' }, { id: 'same' }] });
    assert.notEqual(dup.stages[0].id, dup.stages[1].id);
    const sIds = new Set(Array.from({ length: 20 }, () => ARCS.newStage().id));
    assert.equal(sIds.size, 20);

    // quests.js facade compatibility
    assert.equal(QU.newQuest, ARCS.newArc);
    assert.equal(UIL.renderQuestsTab, UIA.renderQuestsTab);

    // PhoneMemory.open() migrates legacy quests & 2-party threads idempotently.
    const saved = {
        version: 2,
        relV: 3,
        chatId: 'chat-mig',
        cast: { alice: { id: 'alice', name: 'Alice' }, bob: { id: 'bob', name: 'Bob' } },
        quests: [legacy],
        threads: [{ id: 't1', a: 'alice', b: 'bob', text: 'unpaid debt', open: true }],
    };
    stCtx._chatId = 'chat-mig';
    setFetch(async url => {
        if (String(url).includes('phonesim-')) {
            return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(saved)), text: async () => JSON.stringify(saved) };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    });
    const pm = new MEM.PhoneMemory();
    pm.save = () => {};
    const opened = await pm.open();
    assert.equal(opened.quests[0].id, 'qu_harbor');
    assert.equal(opened.quests[0].stages[0].id, 'qu_harbor_s1');
    assert.equal(opened.quests[0].status, 'seeding');
    assert.deepEqual(opened.quests[0].clues, []);
    assert.deepEqual(opened.threads[0].parties, ['alice', 'bob']);
    assert.equal(opened.threads[0].locked, false);
    assert.equal(opened.threads[0].knowers, null);
});

test('2. lifecycle transitions, climax unlock gate, revealTo scoping, and premise safety', () => {
    const q = ARCS.newArc({
        id: 'arc1',
        name: 'Vault',
        lockLabel: 'the sealed vault',
        premise: 'ULTRA_SECRET_CULPRIT_IS_MAYOR',
        locked: true,
        status: 'dormant',
        revealTo: ['alice'],
        revealBrief: 'Alice spots the engraved seal inside the drawer',
        stages: [{ name: 'S1', brief: 'brass key scratches' }],
    });
    assert.equal(ARCS.isArcLive(q), false);
    for (const st of ['seeding', 'breadcrumbing', 'active']) {
        assert.equal(ARCS.setArcStatus(q, st).ok, true);
        assert.equal(ARCS.isArcLive(q), true);
    }
    // Climax blocked without author unlock
    const blocked = ARCS.setArcStatus(q, 'climax');
    assert.deepEqual(blocked, { ok: false, reason: 'locked' });
    assert.equal(q.status, 'active');

    // Unlocking allows climax
    assert.equal(ARCS.setArcStatus(q, 'climax', { unlock: true }).ok, true);
    assert.equal(q.revealUnlocked, true);

    const nm = id => id.toUpperCase();
    // Alice present & POV -> directive shown without premise
    const forAlice = ARCS.formatRevealDirective([q], { pov: 'alice', present: ['alice', 'bob'], isLimited: true, nameOf: nm });
    assert.match(forAlice, /only to ALICE/);
    assert.match(forAlice, /engraved seal/);
    assert.ok(!forAlice.includes('ULTRA_SECRET_CULPRIT_IS_MAYOR'));

    // Bob limited POV even with Alice present -> suppressed (no leak into Bob's head)
    assert.equal(ARCS.formatRevealDirective([q], { pov: 'bob', present: ['alice', 'bob'], isLimited: true, nameOf: nm }), '');
    // Omniscient with Alice present -> shown; with only Bob -> suppressed
    assert.match(ARCS.formatRevealDirective([q], { pov: '', present: ['alice', 'bob'], isLimited: false, nameOf: nm }), /only to ALICE/);
    assert.equal(ARCS.formatRevealDirective([q], { pov: '', present: ['bob'], isLimited: false, nameOf: nm }), '');
    // Impersonate -> always suppressed
    assert.equal(ARCS.formatRevealDirective([q], { pov: 'alice', present: ['alice'], isImpersonate: true, nameOf: nm }), '');

    // Lock directive during scoped climax: omitted when audience is strictly Alice, kept for Bob/public
    const m = { quests: [q] };
    assert.equal(ARCS.unifiedLockDirective(m, { audience: ['alice'], nameOf: nm }), '');
    assert.match(ARCS.unifiedLockDirective(m, { audience: ['alice', 'bob'], nameOf: nm }), /except ALICE/);
    assert.equal(ARCS.unifiedLockDirective(m, { isPublic: true, nameOf: nm }), 'the sealed vault');

    // Resolved drops live state, pendingAdvance, and lock protection
    q.pendingAdvance = { from: 0, to: 1 };
    assert.equal(ARCS.setArcStatus(q, 'resolved').ok, true);
    assert.equal(ARCS.isArcLive(q), false);
    assert.equal(q.pendingAdvance, null);
    assert.equal(ARCS.unifiedLockDirective(m, { nameOf: nm }), '');
});

test('3. unified lockLabel across narrator, phone AI, watcher; promote/toggle; compileArcLockLabel', async () => {
    const m = resetSt();
    const s = IDX.S();
    m.lockedThreads = [
        { label: 'the midnight bell', premise: 'BELL_SECRET_PREMISE', locked: true },
        { label: 'the old ferry', premise: 'FERRY_SECRET', locked: true },
    ];
    ARCS.setLockedThreadLock(m, 1, false);
    assert.equal(m.lockedThreads[1].locked, false);

    const promoted = ARCS.promoteLockedThreadToArc(m, 1, { status: 'dormant', turn: 10 });
    assert.equal(promoted.name, 'the old ferry');
    assert.equal(promoted.locked, false);
    assert.equal(promoted.premise, 'FERRY_SECRET');
    assert.equal(m.lockedThreads.length, 1);

    m.quests.push(ARCS.newArc({
        id: 'arc_alice',
        name: 'Alice Culprit Spoiler',
        lockLabel: 'the harbor ledger',
        premise: 'ARC_PREMISE_NEVER_SEND',
        locked: true,
        status: 'dormant',
        targets: ['alice'],
    }));
    m.quests.push(ARCS.newArc({
        id: 'arc_global',
        name: 'Global Arc',
        lockLabel: 'the vanished courier',
        premise: 'GLOBAL_PREMISE_NEVER_SEND',
        locked: true,
        status: 'seeding',
    }));
    m.threads = [
        ARCS.normalizeThread({ id: 't_priv', parties: ['alice', 'carol'], text: 'Alice hid Carol passport', locked: true, open: true }),
        ARCS.normalizeThread({ id: 't_lab', parties: ['alice', 'carol'], text: 'RAW_THREAD_TEXT', lockLabel: 'the missing keycard', locked: true, open: true }),
    ];

    // Even with rawSecrets: true, arc.premise is NEVER emitted
    const rawDir = ARCS.unifiedLockDirective(m, { rawSecrets: true });
    assert.ok(!rawDir.includes('ARC_PREMISE_NEVER_SEND'));
    assert.ok(!rawDir.includes('GLOBAL_PREMISE_NEVER_SEND'));

    // Narrator with style.inject = true
    stCtx.chat = [{ name: 'Narrator', mes: 'Alice and Bob stood on the pier.' }];
    m.currentPov = 'alice';
    s.style.inject = true;
    IDX.updateInjection();
    const injOn = allPromptText();
    assert.match(injOn, /the midnight bell/);
    assert.match(injOn, /the harbor ledger/);
    assert.match(injOn, /the vanished courier/);
    assert.match(injOn, /Alice hid Carol passport/);
    assert.match(injOn, /the missing keycard/);
    assert.ok(!injOn.includes('ARC_PREMISE_NEVER_SEND'));
    assert.ok(!injOn.includes('BELL_SECRET_PREMISE'));
    assert.ok(!injOn.includes('Alice Culprit Spoiler'));

    // Narrator with style.inject = false emits standalone 'locks' static block
    s.style.inject = false;
    IDX.updateInjection();
    const injOff = allPromptText();
    assert.match(injOff, /\[Locked plot lines.*the harbor ledger/);
    assert.ok((IDX.state.injection.locks || 0) > 0);
    assert.ok(IDX.contextDashboard().some(r => r.key === 'locks' && r.tier === 'static'));

    // Impersonate without activePov hides private unlabeled thread text
    m.currentPov = '';
    stCtx.name1 = 'Stranger';
    IDX.updateInjection({ mode: 'impersonate' });
    const injImp = allPromptText();
    assert.ok(!injImp.includes('Alice hid Carol passport'));
    assert.match(injImp, /the missing keycard/);

    // Phone AI: public call (refreshNews) omits private unlabeled thread, keeps explicit lockLabel & arc lockLabel
    const seen = [];
    stCtx.generateRaw = async req => { seen.push(req.prompt); return JSON.stringify({ items: [{ title: 'Sunny day', body: 'Nice' }] }); };
    await IDX.refreshNews({ quiet: true, manual: true });
    assert.match(seen[0], /LOCKED PLOT LINES/);
    assert.match(seen[0], /the vanished courier/);
    assert.match(seen[0], /the missing keycard/);
    assert.ok(!seen[0].includes('Alice hid Carol passport'));
    assert.ok(!seen[0].includes('ARC_PREMISE_NEVER_SEND'));

    // Phone AI: isolated call for Bob skips Alice-scoped arc and Alice/Carol thread, keeps global arc
    seen.length = 0;
    stCtx.generateRaw = async req => { seen.push(req.prompt); return JSON.stringify({ summary: 'ok', phones: [] }); };
    await IDX.fireEvent({
        id: 'ev_iso', name: 'Bob alone', type: 'social', reach: 'private', isolated: true,
        knowIds: ['bob'], targets: ['bob'], outputs: ['dm'], state: {}, conditions: {}, timing: {}, prompt: 'Bob checks messages.',
    }, { quiet: true, manual: true, noBatch: true });
    assert.match(seen[0], /the vanished courier/);
    assert.ok(!seen[0].includes('the harbor ledger'));
    assert.ok(!seen[0].includes('Alice hid Carol passport'));
    assert.ok(!seen[0].includes('the missing keycard'));

    // Watcher receives unified lock directive (no premise, no duplicate LOCKED PLOT LINES footer)
    seen.length = 0;
    stCtx.generateRaw = async req => { seen.push(req.prompt); return JSON.stringify({ changes: [] }); };
    await IDX.runWatcher({ quiet: true, manual: true });
    assert.match(seen[0], /the harbor ledger/);
    assert.match(seen[0], /the midnight bell/);
    assert.ok(!seen[0].includes('ARC_PREMISE_NEVER_SEND'));
    assert.ok(!seen[0].includes('LOCKED PLOT LINES (keep open'));

    // compileArcLockLabel: redaction, secret leak rejection, linked mystery leak rejection, premise copy rejection, and save
    m.cast.bob.secret = { names: ['Vespera'], knownBy: [] };
    m.cast.shade = { id: 'shade', name: 'Shade', kind: 'mystery', hasPhone: false, mystery: { linkedTo: 'carol', revealed: false, hideFromMe: true, arcId: 'arc_alice' } };
    const arc = m.quests.find(q => q.id === 'arc_alice');
    arc.lockLabel = '';
    arc.premise = 'Carol forged the secret harbor manifest at midnight';

    stCtx.generateRaw = async () => JSON.stringify({ label: 'Vespera shipping deal' });
    assert.equal(await IDX.compileArcLockLabel('arc_alice'), '');
    assert.equal(arc.lockLabel, '');
    assert.equal(IDX.promptLog()[0].redacted, true);
    assert.equal(IDX.promptLog()[0].user, '[redacted]');

    toasts.length = 0;
    stCtx.generateRaw = async () => JSON.stringify({ label: 'Carol and the dock' });
    assert.equal(await IDX.compileArcLockLabel('arc_alice'), '');
    // hideFromMe must suppress the leaked name from the warning toast
    assert.ok(toasts.length > 0, 'expected warning toast');
    assert.ok(!toasts.some(t => String(t.msg).includes('Carol')));

    // Unlinked hideFromMe mystery leak must also suppress match detail in toast
    const arcPlain = ARCS.newArc({ id: 'arc_plain', name: 'Quiet Vault', premise: 'Someone swapped the gilded bronze ledger inside the municipal cellar last winter' });
    m.quests.push(arcPlain);
    toasts.length = 0;
    stCtx.generateRaw = async () => JSON.stringify({ label: 'Carol is Shade' });
    assert.equal(await IDX.compileArcLockLabel('arc_plain'), '');
    assert.ok(toasts.length > 0, 'expected warning toast for unlinked hidden mystery');
    assert.ok(!toasts.some(t => String(t.msg).includes('Carol')));

    // Direct copiesPremise (no linked mystery) and verbatim 3+ content-token substring
    toasts.length = 0;
    stCtx.generateRaw = async () => JSON.stringify({ label: 'Someone swapped the gilded bronze ledger inside the municipal cellar last winter' });
    assert.equal(await IDX.compileArcLockLabel('arc_plain'), '');
    assert.ok(toasts.some(t => /repeated the hidden premise/.test(String(t.msg))));
    stCtx.generateRaw = async () => JSON.stringify({ label: 'the gilded bronze ledger' });
    assert.equal(await IDX.compileArcLockLabel('arc_plain'), '');

    stCtx.generateRaw = async () => JSON.stringify({ label: '"the missing harbor manifest."' });
    assert.equal(await IDX.compileArcLockLabel('arc_alice'), 'the missing harbor manifest');
    assert.equal(arc.lockLabel, 'the missing harbor manifest');
});

test('4. planned beats: window, maxSeeds, minTurns, advance modes, combine, climax gate, no cascade, rollback', async () => {
    const m = resetSt();
    const q = ARCS.newArc({
        id: 'arc_beats',
        name: 'Lanterns',
        status: 'seeding',
        stageTurn: 10,
        pace: 1,
        perDay: 0,
        seeds: ['news'],
        stages: [
            {
                id: 'b1', name: 'One', brief: 'amber glass', kind: 'phone',
                targetDay: 3, windowEnd: 5, enforceWindow: true, maxSeeds: 1, every: 1,
                minTurns: 2, advanceMode: 'auto', advance: 'lantern, pier', advanceMatch: 'all',
                advanceCombine: 'all', triggers: [{ type: 'storyDay', op: 'gte', n: 4 }],
            },
            {
                id: 'b2', name: 'Two', brief: 'harbor fog', kind: 'narrative', phase: 'active',
                advanceMode: 'ask', advance: 'bell',
            },
            {
                id: 'b3', name: 'Three', brief: 'quiet boat', phase: 'active',
                advanceMode: 'auto', advance: 'reveal',
            },
            {
                id: 'b4', name: 'Climax', brief: 'the signal fires', phase: 'climax',
                advanceMode: 'manual', advance: 'never',
            },
        ],
    });
    m.quests = [q];

    // Window & maxSeeds
    assert.equal(ARCS.eligibleSeeds([q], { turn: 10, day: 2, kind: 'news' }).length, 0);
    assert.equal(ARCS.eligibleSeeds([q], { turn: 10, day: 6, kind: 'news' }).length, 0);
    assert.equal(ARCS.eligibleSeeds([q], { turn: 10, day: 3, kind: 'news' }).length, 1);
    // phone-only beat skipped for narrator hints
    q.narratorHint = true;
    assert.equal(ARCS.pickNarratorHints([q], { turn: 10, day: 3 }).length, 0);

    assert.equal(ARCS.recordSeed(q, { where: 'news', text: 'Amber glass washed ashore near dock four' }, { turn: 10, day: 3, kind: 'news', mesId: 1 }), true);
    assert.equal(ARCS.eligibleSeeds([q], { turn: 12, day: 4, kind: 'news' }).length, 0); // maxSeeds = 1 reached

    // minTurns blocks at turn 11
    const envDay3 = { clock: { day: 3 }, turn: 12, cast: {}, flags: new Set() };
    const envDay4 = { clock: { day: 4 }, turn: 12, cast: {}, flags: new Set() };
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'lantern on the pier', env: envDay4, turn: 11, mesId: 2 }).action, 'none');
    // advanceMatch: all requires both keywords
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'only a lantern', env: envDay4, turn: 12, mesId: 2 }).action, 'none');
    // advanceCombine: all requires trigger too
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'lantern on the pier', env: envDay3, turn: 12, mesId: 2 }).action, 'none');

    // Advances to b2 (phase -> active) at turn 12, mesId 2
    const r1 = ARCS.stepArcAdvance(q, { storyText: 'lantern on the pier', env: envDay4, turn: 12, mesId: 2 });
    assert.equal(r1.action, 'advanced');
    assert.equal(q.stage, 1);
    assert.equal(q.status, 'active');
    assert.equal(q.lastAdvanceTurn, 12);
    // narrative-only beat skipped for phone seeds, eligible for narrator hints
    assert.equal(ARCS.eligibleSeeds([q], { turn: 15, day: 4, kind: 'news' }).length, 0);
    assert.equal(ARCS.pickNarratorHints([q], { turn: 15, day: 4 }).length, 1);

    // No silent same-turn cascade
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'the bell rang', turn: 12, mesId: 2 }).why, 'already advanced this turn');

    // Next turn: ask mode creates pendingAdvance, dismiss snoozes 3 turns
    const r2 = ARCS.stepArcAdvance(q, { storyText: 'the bell rang', turn: 13, mesId: 3 });
    assert.equal(r2.action, 'ask');
    assert.equal(r2.created, true);
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'the bell rang', turn: 13, mesId: 3 }).created, false);
    assert.equal(ARCS.dismissPendingAdvance(q, { turn: 13, snoozeTurns: 3 }), true);
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'the bell rang', turn: 15, mesId: 4 }).why, 'dismissed recently');
    assert.equal(ARCS.stepArcAdvance(q, { storyText: 'the bell rang', turn: 16, mesId: 5 }).created, true);
    assert.equal(ARCS.approvePendingAdvance(q, { turn: 16 }), true);
    assert.equal(q.stage, 2);

    // Climax stage gates even when advanceMode is 'auto'
    const r3 = ARCS.stepArcAdvance(q, { storyText: 'time to reveal', turn: 17, mesId: 6 });
    assert.equal(r3.action, 'ask');
    assert.equal(r3.pending.needsUnlock, true);
    assert.equal(ARCS.approvePendingAdvance(q, { turn: 17, unlock: false }), false);
    assert.equal(ARCS.approvePendingAdvance(q, { turn: 17, unlock: true }), true);
    assert.equal(q.stage, 3);
    assert.equal(q.status, 'climax');
    // Out-of-bounds applyAdvance on final stage returns false
    assert.equal(ARCS.applyAdvance(q, { turn: 18 }), false);

    // Manual mode never evaluates ready
    const qMan = ARCS.newArc({ stages: [{ name: 'A', advanceMode: 'manual', advance: 'go' }, { name: 'B' }] });
    assert.equal(ARCS.evaluateAdvance(qMan, { storyText: 'go', turn: 5 }).why, 'manual only');

    // Rollback via watcherRollback restores stage, stageTurn, lastAdvanceTurn, status, pendingAdvance, hints
    const qRb = ARCS.newArc({
        id: 'arc_rb', status: 'seeding', stageTurn: 4, narratorHint: true,
        stages: [
            { name: 'A', brief: 'first', advance: 'spark' },
            { name: 'B', brief: 'second', phase: 'active', advanceMode: 'ask', advance: 'smoke' },
            { name: 'C', brief: 'third' },
        ],
    });
    ARCS.markNarratorHintShown(qRb, { turn: 5, mesId: 1 });
    ARCS.stepArcAdvance(qRb, { storyText: 'a spark', turn: 8, mesId: 2 });
    ARCS.markNarratorHintShown(qRb, { turn: 9, mesId: 2 });
    ARCS.stepArcAdvance(qRb, { storyText: 'thick smoke', turn: 9, mesId: 2 });
    assert.equal(qRb.stage, 1);
    assert.equal(qRb.status, 'active');
    assert.ok(qRb.pendingAdvance);
    m.quests = [qRb];
    stCtx.chat = [{ name: 'A', mes: 'm0' }, { name: 'B', mes: 'm1' }];
    IDX.watcherRollback(2, 'delete');
    assert.equal(qRb.stage, 0);
    assert.equal(qRb.stageTurn, 4);
    assert.equal(qRb.lastAdvanceTurn, null);
    assert.equal(qRb.status, 'seeding');
    assert.equal(qRb.pendingAdvance, null);
    assert.equal(qRb.lastHintStage, 0);
    assert.equal(qRb.lastHintTurn, 5);
});

test('5. journal dedup, paced narratorHint obviousness, clues[] dedup, and draftQuestStages', async () => {
    const m = resetSt();
    const q = ARCS.newArc({
        id: 'arc_dedup',
        premise: 'HIDDEN_NO_LEAK',
        narratorHint: true,
        hintEvery: 0,
        stages: [{ name: 'S1', brief: 'blue courier vans', obviousness: 'faint' }],
    });
    assert.equal(ARCS.recordSeed(q, { where: 'news', text: 'Blue courier vans parked outside the harbor warehouse' }, { turn: 2, day: 1, kind: 'news' }), true);
    assert.equal(q.lastSeedTurn, 2);
    // Exact normalized duplicate rejected
    assert.equal(ARCS.recordSeed(q, { where: 'news', text: '  blue courier vans, parked outside the harbor warehouse! ' }, { turn: 9, day: 2, kind: 'news' }), false);
    assert.equal(q.lastSeedTurn, 2);
    // Near-duplicate Jaccard (6/7 = 0.857 >= 0.8; "at" is dropped as length < 3) rejected
    assert.equal(ARCS.recordSeed(q, { where: 'forum', text: 'Blue courier vans parked at the harbor warehouse' }, { turn: 9, day: 2, kind: 'forum' }), false);
    assert.equal(q.journal.length, 1);
    // Distinct clue accepted
    assert.equal(ARCS.recordSeed(q, { where: 'forum', text: 'Someone saw an unmarked barge leaving at dawn' }, { turn: 9, day: 2, kind: 'forum' }), true);
    assert.match(ARCS.seedBlock(q, 'news'), /Already planted/);
    assert.ok(!ARCS.seedBlock(q, 'news').includes('HIDDEN_NO_LEAK'));

    // Paced narratorHint: hintEvery = 0 (once per beat) vs hintEvery = 4
    assert.equal(ARCS.pickNarratorHints([q], { turn: 10 }).length, 1);
    ARCS.markNarratorHintShown(q, { turn: 10, mesId: 1 });
    assert.equal(ARCS.pickNarratorHints([q], { turn: 20 }).length, 0);
    q.hintEvery = 4;
    assert.equal(ARCS.pickNarratorHints([q], { turn: 13 }).length, 0);
    assert.equal(ARCS.pickNarratorHints([q], { turn: 14 }).length, 1);

    // Obviousness wording
    assert.match(ARCS.formatNarratorHint([q]), /faint, easily missed/);
    q.stages[0].obviousness = 'noticeable';
    assert.match(ARCS.formatNarratorHint([q]), /noticeable but ordinary-seeming/);
    q.stages[0].obviousness = 'pointed';
    assert.match(ARCS.formatNarratorHint([q]), /pointed, lingering/);
    assert.ok(!ARCS.formatNarratorHint([q]).includes('HIDDEN_NO_LEAK'));

    // clues[] add/dedup/remove without premise
    m.quests = [q];
    const c1 = IDX.pinArcClue('arc_dedup', { title: 'Receipt', text: 'Dock 9 parking slip', appId: 'mail', refId: 'r1' });
    assert.ok(c1 && c1.id);
    assert.equal(c1.stageId, q.stages[0].id);
    assert.equal('premise' in c1, false);
    assert.equal(IDX.pinArcClue('arc_dedup', { title: 'Dup ref', text: 'Different text', appId: 'mail', refId: 'r1' }), null);
    assert.equal(IDX.pinArcClue('arc_dedup', { title: 'Dup text', text: 'dock 9 parking slip!' }), null);
    assert.equal(IDX.removeArcClue('arc_dedup', c1.id), true);
    assert.equal(q.clues.length, 0);

    // draftQuestStages returns normalized stages with advanceMode: 'ask' and redacts log
    stCtx.generateRaw = async () => JSON.stringify({ stages: [{ name: 'Beat 1', brief: 'odd flyer', kind: 'phone', phase: 'seeding', every: 7 }] });
    const drafted = await IDX.draftQuestStages({ premise: 'SECRET_DRAFT_PREMISE' });
    assert.equal(drafted.length, 1);
    assert.ok(drafted[0].id);
    assert.equal(drafted[0].kind, 'phone');
    assert.equal(drafted[0].phase, 'seeding');
    assert.equal(drafted[0].advanceMode, 'ask');
    assert.equal(IDX.promptLog()[0].redacted, true);
});

test('6. surface registry, questSeed wired into feeds & fillApp, scoping, and isolated guard', async () => {
    const m = resetSt();
    // Prototype-key rejection & custom surface registration
    assert.equal(ARCS.registerSeedSurface('__proto__', { fits: ['news'] }), null);
    assert.equal(ARCS.registerSeedSurface('constructor', { fits: ['news'] }), null);
    assert.equal(ARCS.surfaceForApp({ kind: 'browser' }), 'search');
    assert.ok(ARCS.registerSeedSurface('browser', { label: 'Browser reader', fits: ['news'], isPublic: true, chance: 1 }));
    assert.equal(ARCS.surfaceForApp({ kind: 'browser' }), 'browser');
    assert.equal(ARCS.unregisterSeedSurface('browser'), true);
    assert.equal(ARCS.surfaceForApp({ kind: 'browser' }), 'search');
    assert.equal(ARCS.surfaceForApp({ kit: 'game' }), '');
    assert.equal(ARCS.surfaceForApp({ kit: 'forum' }), 'forum');
    assert.equal(ARCS.surfaceForApp({ kit: 'shop' }), 'apps');
    assert.equal(ARCS.surfaceForApp({ kit: 'unknownkit' }), 'apps');
    assert.equal(ARCS.surfaceForApp({ kind: 'weather' }), '');

    // Force chance = 1 on built-in surfaces for deterministic end-to-end checks
    for (const k of ['news', 'forum', 'social', 'calendar', 'jobs', 'apps', 'event']) {
        ARCS.registerSeedSurface(k, { chance: 1 });
    }
    const q = ARCS.newArc({
        id: 'arc_feed', name: 'Quiet Signal', premise: 'NEVER_IN_FEED',
        status: 'seeding', pace: 1, perDay: 0,
        seeds: ['news', 'stranger', 'ad', 'listing'],
        stages: [{ name: 'S1', brief: 'low-frequency radio hum', every: 1 }],
    });
    m.quests = [q];

    const promptsSeen = [];
    // Empty news result must NOT record seed
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ items: [], seed: { where: 'news', text: 'Phantom empty seed' } }); };
    await IDX.refreshNews({ quiet: true, manual: true });
    assert.match(promptsSeen.at(-1), /READER-ONLY SEED/);
    assert.ok(!promptsSeen.at(-1).includes('NEVER_IN_FEED'));
    assert.equal(q.journal.length, 0);

    // Non-empty news, forum, social, calendar, jobs
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ items: [{ title: 'Harbor brief', body: 'ok' }], seed: { where: 'news', text: 'News blurb on radio hum alpha' } }); };
    await IDX.refreshNews({ quiet: true, manual: true });
    assert.equal(q.journal.at(-1).surface, 'news');

    m.turn += 2;
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ items: [{ community: 'local', title: 'Static?', body: 'heard it' }], seed: { where: 'forum', text: 'Forum comment about buzzing speakers beta' } }); };
    await IDX.refreshForum('alice', { quiet: true, manual: true });
    assert.equal(q.journal.at(-1).surface, 'forum');

    // Enable built-in calendar feed (withBuiltinApps only adds calendar when schedule.calendar.mode !== 'off')
    IDX.S().feeds.schedule.calendar.mode = 'day';
    IDX.rebuildEngine();
    for (const [kind, payload, clue] of [
        ['social', { by: 'alice', text: 'Coffee time' }, 'Social post mentioning odd antenna gamma'],
        ['calendar', { date: '2026-05-12', title: 'Tower check', body: 'routine' }, 'Calendar maintenance tower inspection delta'],
        ['jobs', { title: 'Night tech', body: 'watch dials' }, 'Jobs listing seeking nocturnal signal clerk epsilon'],
    ]) {
        m.turn += 2;
        stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ items: [payload], seed: { where: kind, text: clue } }); };
        const n = await IDX.refreshSharedFeed(kind, { quiet: true, manual: true });
        assert.equal(n, 1, `expected 1 added for ${kind}`);
        assert.match(promptsSeen.at(-1), /"seed":/);
        assert.equal(q.journal.at(-1).surface, kind);
    }

    // fillApp: kit forum, kit shop, kit game (skipped), and library app (notes)
    m.appProfiles = {
        'x-kf': { id: 'x-kf', label: 'Town Board', source: 'custom', kit: 'forum', kind: 'kit:forum' },
        'x-ks': { id: 'x-ks', label: 'Corner Shop', source: 'custom', kit: 'shop', kind: 'kit:shop' },
        'x-kg': { id: 'x-kg', label: 'Arcade', source: 'custom', kit: 'game', kind: 'kit:game' },
    };
    m.turn += 2;
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ boards: [{ id: 'g', name: 'General', threads: [{ title: 'Hi', posts: [{ by: 'anon', text: 'yo' }] }] }], seed: { where: 'Town Board', text: 'Kit forum whisper about copper coils zeta' } }); };
    assert.equal(await IDX.fillApp('x-kf'), true);
    assert.equal(q.journal.at(-1).surface, 'forum');

    m.turn += 2;
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ catalog: [{ name: 'Old Tuner', price: 15 }], seed: { where: 'Corner Shop', text: 'Shop catalog vintage shortwave tuner eta' } }); };
    assert.equal(await IDX.fillApp('x-ks'), true);
    assert.equal(q.journal.at(-1).surface, 'apps');

    m.turn += 2;
    const beforeGame = q.journal.length;
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ scores: [{ by: 'bob', score: 99 }], seed: { where: 'Arcade', text: 'Should never record' } }); };
    assert.equal(await IDX.fillApp('x-kg'), true);
    assert.ok(!promptsSeen.at(-1).includes('READER-ONLY SEED'));
    assert.equal(q.journal.length, beforeGame);

    const libApp = IDX.appProfiles().find(a => a.source === 'library' && ARCS.surfaceForApp(a) === 'apps');
    assert.ok(libApp, 'expected a seedable library app');
    m.turn += 2;
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ apps: [{ owner: 'alice', app: libApp.id, items: [{ title: 'Memo', text: 'Check fuse' }] }], seed: { where: libApp.id, text: 'Library memo referencing static frequency theta' } }); };
    assert.equal(await IDX.fillApp(libApp.id), true);
    assert.equal(q.journal.at(-1).surface, 'apps');

    // Isolated calls never receive unscoped or unrelated arcs, only explicitly matching ones
    const qBob = ARCS.newArc({ id: 'arc_bob', status: 'active', pace: 1, perDay: 0, seeds: ['news'], targets: ['bob'], places: ['Uptown'], stages: [{ name: 'B', brief: 'uptown bakery flyer', every: 1 }] });
    const qAlice = ARCS.newArc({ id: 'arc_al', status: 'active', pace: 1, perDay: 0, seeds: ['news'], targets: ['alice'], stages: [{ name: 'A', brief: 'alice only', every: 1 }] });
    m.turn += 5;
    m.quests = [q, qAlice]; // unscoped + alice-only
    stCtx.generateRaw = async req => { promptsSeen.push(req.prompt); return JSON.stringify({ summary: 'ok', phones: [] }); };
    await IDX.fireEvent({ id: 'iso1', name: 'Bob', type: 'social', reach: 'private', isolated: true, knowIds: ['bob'], targets: ['bob'], outputs: ['dm'], state: {}, conditions: {}, timing: {}, prompt: 'hi' }, { quiet: true, manual: true, noBatch: true });
    assert.ok(!promptsSeen.at(-1).includes('READER-ONLY SEED'));

    m.quests = [q, qAlice, qBob];
    await IDX.fireEvent({ id: 'iso2', name: 'Bob2', type: 'social', reach: 'private', isolated: true, knowIds: ['bob'], targets: ['bob'], outputs: ['dm'], state: {}, conditions: {}, timing: {}, prompt: 'hi' }, { quiet: true, manual: true, noBatch: true });
    assert.match(promptsSeen.at(-1), /uptown bakery flyer/);
});

test('7. copilotIdeas deterministic stability, ui-copilot cached lastIdeas, and runIdea forceSeed', async () => {
    const m = resetSt();
    const q = ARCS.newArc({
        id: 'arc_cp', name: 'Signal', status: 'active', pace: 1, perDay: 0,
        seeds: ['notification'], stages: [{ name: 'S1', brief: 'delayed ping from dock', every: 1 }],
    });
    m.quests = [q];
    // Find a turn where seededRng triggers, and confirm 15 repeated calls match identically
    let hit = null;
    for (let t = 1; t <= 30; t++) {
        m.turn = t;
        const first = IDX.copilotIdeas();
        for (let k = 0; k < 10; k++) assert.deepEqual(IDX.copilotIdeas(), first);
        const qi = first.find(x => x.id === 'quest:arc_cp');
        if (qi && !hit) hit = qi;
    }
    assert.ok(hit, 'expected deterministic quest idea on at least one turn');
    assert.equal(hit.run.arcId, 'arc_cp');

    // runIdea forwards arcId + forceSeed (even when surface chance is 0!)
    ARCS.registerSeedSurface('director', { chance: 0 });
    let seenPrompt = '';
    stCtx.generateRaw = async req => { seenPrompt = req.prompt; return JSON.stringify({ phones: [], summary: 'quiet ping' }); };
    await IDX.runIdea(hit, { manual: true });
    assert.match(seenPrompt, /delayed ping from dock/);

    // ui-copilot caches lastIdeas so a click still executes even if copilotIdeas() changes to []
    const listeners = {};
    const host = Object.assign(makeEl('div'), {
        addEventListener(type, fn) { listeners[type] = fn; },
    });
    let calls = 0;
    const ran = [];
    const fakeIdea = { id: 'quest:cached', icon: '🧩', text: 'Cached clue', run: { kind: 'action', arcId: 'arc_cp' } };
    UIC.renderCopilotTab(host, {
        S: () => ({ copilot: { mode: 'ask', every: 5, quietMessages: 14, ai: false } }),
        turnEstimate: () => ({ inj: 100, maxCalls: 1, paused: false, worst: 500 }),
        copilotIdeas: () => (calls++ === 0 ? [fakeIdea] : []),
        integrationStatus: () => ({ bunnymo: { found: 0 }, tunnel: { installed: false, skipping: false }, des: { installed: false, tracker: null } }),
        estimateCall: () => null,
        dismissIdea: () => {},
        runIdea: async idea => { ran.push(idea); },
    });
    await listeners.click({
        stopPropagation() {},
        target: { closest: sel => (sel === '[data-di]' ? { dataset: { di: 'quest:cached' } } : null) },
    });
    assert.equal(ran.length, 1);
    assert.equal(ran[0].id, 'quest:cached');
});

test('8. multi-party threads: web, watcher, rekeyChar/mergeChar, and deleteChar fail-closed', () => {
    const m = resetSt();
    const M = IDX.state.memory;
    const nm = id => (m.cast[id] && m.cast[id].name) || id;

    m.threads = [
        ARCS.normalizeThread({ id: 't3', parties: ['alice', 'bob', 'carol'], knowers: ['alice', 'carol'], locked: true, text: 'secret pact', open: true }),
        ARCS.normalizeThread({ id: 't2', parties: ['alice', 'bob'], text: 'borrowed coat', open: true }),
    ];
    assert.equal(WEB.openThreads(m, 'bob', 'carol').length, 1);
    assert.equal(WEB.webEdges(m).length, 3); // (a,b), (a,c), (b,c)

    // dynamicsLines POV visibility: Alice sees t3 with "(also with Carol)" and "[keep open]"; Bob does NOT see t3
    const dlAlice = WEB.dynamicsLines(m, ['alice', 'bob', 'carol'], nm, { pov: 'alice' }).map(x => x.text).join('\n');
    assert.match(dlAlice, /open \(also with Carol\): secret pact \[keep open\]/);
    const dlBob = WEB.dynamicsLines(m, ['alice', 'bob', 'carol'], nm, { pov: 'bob' }).map(x => x.text).join('\n');
    assert.ok(!dlBob.includes('secret pact'));
    assert.match(dlBob, /borrowed coat/);

    // linksSheet shows t3 once even when only bob & carol are listed (neither is t.a)
    const ls = WEB.linksSheet(m, ['bob', 'carol'], nm);
    assert.equal((ls.match(/secret pact/g) || []).length, 1);
    assert.match(ls, /also with alice/);
    assert.match(ls, /known to: alice, carol/);
    assert.match(ls, /\[locked\]/);

    // Watcher: multi-party open & locked close protection
    const chs = W.normalizeChanges([
        { kind: 'thread', parties: ['alice', 'bob', 'carol'], knowers: ['alice', 'bob'], value: 'new trio vow', action: 'open', certainty: 'stated' },
        { kind: 'thread', a: 'bob', b: 'carol', value: 'secret pact', action: 'close', certainty: 'stated' },
    ], M, [0, 2]);
    assert.equal(chs.length, 2);
    assert.deepEqual(chs[0].parties, ['alice', 'bob', 'carol']);
    assert.equal(W.decide(M, chs[1], 'auto'), 'ask'); // locked thread cannot auto-close
    assert.equal(W.applyChange(M, chs[1], { user: false }), null);
    // Pin on 3rd party forces ask
    W.pin(m.cast.carol, W.pinKey(chs[0]));
    assert.equal(W.decide(M, chs[0], 'auto'), 'ask');
    W.applyChange(M, chs[0], { user: true });
    assert.deepEqual(m.threads.at(-1).parties, ['alice', 'bob', 'carol']);

    // rekeyChar & mergeChar on threads and quests
    m.quests = [ARCS.newArc({
        id: 'qa', status: 'climax', revealUnlocked: true, revealTo: ['carol'],
        targets: ['alice', 'carol'], pov: 'carol', linkedMysteries: ['carol'],
        clues: [{ id: 'c1', text: 'note', pinnedBy: 'carol', knowers: ['carol'] }],
        stages: [{ id: 's1', name: 'S1', targets: ['carol'], pov: 'carol' }],
    })];
    m.appSchedule = [{ id: 'bk1', owner: 'alice', with: ['bob', 'carol'], title: 'Lunch', day: 4 }];
    M.rekeyChar('carol', 'clara');
    assert.ok(m.threads[0].parties.includes('clara'));
    assert.ok(m.threads[0].knowers.includes('clara'));
    assert.deepEqual(m.quests[0].revealTo, ['clara']);
    assert.equal(m.quests[0].pov, 'clara');
    assert.equal(m.quests[0].clues[0].pinnedBy, 'clara');
    assert.deepEqual(m.quests[0].stages[0].targets, ['clara']);

    // deleteChar: 3->2 kept, 2->1 dropped, emptied knowers -> ['__none__'], sole revealTo fails closed
    m.threads[0].knowers = ['clara'];
    M.deleteChar('clara', false);
    assert.deepEqual(m.threads[0].parties, ['alice', 'bob']);
    assert.deepEqual(m.threads[0].knowers, ['__none__']);
    assert.deepEqual(m.quests[0].clues[0].knowers, ['__none__']);
    assert.equal(m.quests[0].revealUnlocked, false);
    assert.equal(m.quests[0].status, 'active');
    assert.deepEqual(m.appSchedule[0].with, ['bob']);

    M.deleteChar('bob', false);
    assert.equal(m.threads.length, 0);

    // mergeChar drops 2-party thread that collapses to 1 party
    m.cast.dan = { id: 'dan', name: 'Dan', kind: 'character', hasPhone: true };
    m.cast.eve = { id: 'eve', name: 'Eve', kind: 'character', hasPhone: true };
    m.threads = [
        ARCS.normalizeThread({ id: 'tm1', parties: ['alice', 'dan'], text: 'pair', open: true }),
        ARCS.normalizeThread({ id: 'tm2', parties: ['alice', 'dan', 'eve'], text: 'trio', open: true }),
    ];
    M.mergeChar('alice', 'dan');
    assert.equal(m.threads.length, 1);
    assert.deepEqual(m.threads[0].parties, ['alice', 'eve']);
});

test('9. mystery pacing: effectiveMysteryHints, sendOutreach nextHint guard, developMystery pace line', async () => {
    const m = resetSt();
    m.cast.ghost = {
        id: 'ghost', name: 'Ghost', kind: 'mystery', hasPhone: false,
        mystery: { hints: 'subtle', decide: 'me', truth: 'GHOST_TRUTH', nextHint: 'mentions brass compass', clues: '', arcId: 'a1' },
        outreach: { enabled: true, target: 'picked', picked: ['alice'], channels: ['text'], mode: 'surprise' },
    };
    const a1 = ARCS.newArc({ id: 'a1', name: 'Ghost Arc', lockLabel: 'the quiet caller', premise: 'MYST_ARC_PREMISE', status: 'dormant', syncMysteryPace: true, stages: [{ name: 'S1', brief: 'static on payphones' }] });
    const a2 = ARCS.newArc({ id: 'a2', name: 'Second Arc', status: 'active', syncMysteryPace: true, linkedMysteries: ['ghost'] });
    m.quests = [a1, a2];
    IDX.rebuildEngine();

    // Multiple synced arcs pick most conservative (dormant -> none vs active -> noticeable)
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'none');
    ARCS.setArcStatus(a1, 'seeding');
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'faint');
    ARCS.setArcStatus(a1, 'breadcrumbing');
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'subtle');
    ARCS.setArcStatus(a1, 'climax', { unlock: true });
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'noticeable'); // capped by a2
    ARCS.setArcStatus(a2, 'resolved');
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'closing');

    // Explicitly muted 'none' stays 'none'
    m.cast.ghost.mystery.hints = 'none';
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.ghost), 'none');

    // sendOutreach skips consuming nextHint when effective hint level is 'none'
    m.cast.ghost.mystery.hints = 'subtle';
    ARCS.setArcStatus(a1, 'dormant');
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'sent', phones: [] });
    await IDX.sendOutreach('ghost', { manual: true, noBatch: true });
    assert.equal(m.cast.ghost.mystery.nextHint, 'mentions brass compass');
    assert.equal(m.cast.ghost.mystery.clues, '');

    // When active, nextHint is consumed
    ARCS.setArcStatus(a1, 'active');
    await IDX.sendOutreach('ghost', { manual: true, noBatch: true });
    assert.equal(m.cast.ghost.mystery.nextHint, '');
    assert.match(m.cast.ghost.mystery.clues, /brass compass/);

    // developMystery includes LINKED ARC PACE without arc premise
    let seen = '';
    stCtx.generateRaw = async req => { seen = req.prompt; return JSON.stringify({ note: 'ok', nextHint: 'new clue' }); };
    await IDX.developMystery('ghost', { quiet: true, manual: true });
    assert.match(seen, /LINKED ARC PACE: effective hint level = noticeable/);
    assert.match(seen, /static on payphones/);
    assert.ok(!seen.includes('MYST_ARC_PREMISE'));
});

test('10. buildStoryTimeline / storyTimeline layers, dedup, overdue, beyond, unscheduled, UTC dates', () => {
    const m = resetSt();
    m.clock = { day: 5, time: '09:00', date: '2026-03-08' }; // US DST transition day to verify UTC math
    m.weather = {
        days: {
            '2026-03-09': { cond: 'storm', hi: 68, lo: 50, src: 'user' },
            '2026-03-10': { cond: 'clear', hi: 70, lo: 52, src: 'model' },
        },
    };
    m.appSchedule = [{ id: 's1', evId: 'app-cal-alice-s1', owner: 'alice', with: ['bob'], title: 'Dentist', day: 6, time: '10:00' }];
    m.events = [
        { id: 'app-cal-alice-s1', name: 'Dentist backing', enabled: true, timing: { kind: 'date', when: 'Day 6' }, triggers: [] },
        { id: 'ev_gala', name: 'Harbor Gala', enabled: true, timing: { kind: 'date', when: '2026-03-11' }, triggers: [{ type: 'storyDay', op: 'eq', n: 8 }] },
        { id: 'ev_far', name: 'Autumn Fair', enabled: true, timing: { kind: 'date', when: 'Day 40' }, triggers: [] },
        { id: 'ev_rec', name: 'Weekly Market', enabled: true, timing: { kind: 'every', everyN: 7 } },
    ];
    m.rules = [{ id: 'r1', name: 'Curfew rule', enabled: true, when: { triggers: [] }, triggers: [{ type: 'storyDay', op: 'gte', n: 7 }] }];
    m.appCadence = [{ id: 'cd1', space: 'social', enabled: true, triggers: [{ type: 'date', when: '2026-03-10' }] }];
    m.publicFeeds = { calendar: [{ _id: 'c1', date: '2026-03-09', title: 'Founders Day', kind: 'holiday' }] };
    m.quests = [ARCS.newArc({
        id: 'qa', name: 'Tide', status: 'active',
        stages: [
            { id: 's_over', name: 'Missed Beat', targetDay: 2, windowEnd: 3, triggers: [{ type: 'storyDay', op: 'eq', n: 9 }] },
            { id: 's_un', name: 'Floating Beat' },
        ],
        journal: [{ day: 4, turn: 6, where: 'news', text: 'Low tide note' }],
    })];
    m.eventLog = [{ id: 'el1', name: 'Pier Opened', day: 4, summary: 'Ribbon cut' }];
    m.images = { img1: { day: 4 } };
    IDX.state.media.byId.set('ph1', { id: 'ph1', desc: 'Sealed envelope', notBefore: 7, released: false });
    IDX.state.media.byId.set('ph_ign', { id: 'ph_ign', desc: 'Ignored', notBefore: 7, kind: 'ignore' });

    const tl = IDX.storyTimeline({ back: 4, ahead: 10 });
    assert.equal(tl.today, 5);
    assert.equal(tl.todayDate, '2026-03-08');
    const dayOf = d => tl.days.find(x => x.day === d);
    assert.equal(dayOf(6).date, '2026-03-09');
    assert.equal(dayOf(7).date, '2026-03-10');
    // Pinned weather in Celsius (68F -> 20C, 50F -> 10C) and model weather not added as layer item
    assert.equal(dayOf(6).weather.pinned, true);
    assert.equal(dayOf(6).weather.tempText, '20°C/10°C');
    assert.ok(dayOf(6).items.some(i => i.layer === 'weather'));
    assert.ok(!dayOf(7).items.some(i => i.layer === 'weather'));
    // Booking dedupes backing event
    assert.ok(dayOf(6).items.some(i => i.layer === 'booking' && i.title === 'Dentist'));
    assert.ok(!dayOf(6).items.some(i => i.layer === 'event' && i.title === 'Dentist backing'));
    // Public calendar
    assert.ok(dayOf(6).items.some(i => i.layer === 'calendar' && i.title === 'Founders Day'));
    // Rule trigger (with empty when.triggers fallback), cadence trigger, armed photo (ignoring kind=ignore)
    assert.ok(dayOf(7).items.some(i => i.layer === 'trigger' && i.ruleId === 'r1'));
    assert.ok(dayOf(7).items.some(i => i.layer === 'trigger' && i.cadenceId === 'cd1'));
    assert.ok(dayOf(7).items.some(i => i.layer === 'photo' && i.photoId === 'ph1'));
    assert.equal(tl.counts.photo, 1);
    // Dated event on Day 8 dedupes its own storyDay=8 trigger
    assert.ok(dayOf(8).items.some(i => i.layer === 'event' && i.eventId === 'ev_gala'));
    assert.ok(!dayOf(8).items.some(i => i.layer === 'trigger' && i.eventId === 'ev_gala'));
    // Beat trigger on Day 9
    assert.ok(dayOf(9).items.some(i => i.layer === 'trigger' && i.arcId === 'qa'));
    // Overdue beat, beyond, unscheduled, history, recurring, and k/t contract for engine.js
    const over = dayOf(2).items.find(i => i.layer === 'beat');
    assert.equal(over.status, 'overdue');
    assert.ok(over.k && over.t);
    assert.ok(tl.beyond.some(i => i.eventId === 'ev_far' && i.day === 40));
    assert.ok(tl.unscheduled.some(i => i.stageId === 's_un'));
    assert.equal(dayOf(4).items.filter(i => i.layer === 'history').length, 3);
    assert.deepEqual(tl.recurring, ['Weekly Market']);
});

test('11. off-screen life separation: offscreenDay guards, src tags, cap 20, automationRows', async () => {
    const m = resetSt();
    m.clock.day = 5;
    m.currentPov = 'alice';
    stCtx.chat = [{ name: 'Narrator', mes: 'Alice walked alone.' }];
    m.cast.bob.offLifeOff = true; // excluded
    m.cast.carol.offscreen = [{ day: 4, text: 'Already texted guild', src: 'phone' }]; // skipped, doesn't consume daily cap
    m.cast.linked = { id: 'linked', name: 'Linked', kind: 'character', hasPhone: true, mystery: { linkedTo: 'alice' } }; // excluded
    m.cast.dora = {
        id: 'dora', name: 'Dora', kind: 'character', hasPhone: true,
        offscreen: Array.from({ length: 20 }, (_, i) => ({ day: i + 100, text: `old ${i}`, src: 'daily' })),
    };
    IDX.api.npcSettings().offscreenMax = 1;
    IDX.rebuildEngine();

    stCtx.generateRaw = async () => JSON.stringify({ text: 'Dora audited the dock receipts.' });
    const n = await IDX.api.offscreenDay(5, { manual: true });
    assert.equal(n, 1);
    assert.equal(m.cast.bob.offscreen, undefined);
    assert.equal(m.cast.linked.offscreen, undefined);
    assert.equal(m.cast.carol.offscreen.length, 1);
    assert.equal(m.cast.dora.offscreen.length, 20); // cap 20, not 10
    assert.equal(m.cast.dora.offscreen.at(-1).src, 'daily');
    assert.equal(m.cast.dora.offscreen.at(-1).day, 4);

    // automationRows lists both offlife and offday; setAutomationOn toggles offday
    const rows = IDX.automationRows();
    assert.equal(rows.find(r => r.kind === 'offlife').name, 'Live off-screen phones');
    assert.equal(rows.find(r => r.kind === 'offday').name, 'Daily off-screen summary');
    IDX.setAutomationOn('offday|all', true);
    assert.equal(IDX.api.npcSettings().offscreen, 'on');
    IDX.setAutomationOn('offday|all', false);
    assert.equal(IDX.api.npcSettings().offscreen, 'off');
});

test('12. ui-arcs smoke/XSS/hideFromMe, ui-assist PRIVATE_FIELD, and GENERATION_STOPPED hint cleanup', async () => {
    const m = resetSt();
    const xss = '<img src=x onerror=alert(1)>" onmouseover="alert(1)';
    m.quests = [ARCS.newArc({
        id: 'qx', name: `Arc ${xss}`, lockLabel: `Lbl ${xss}`, premise: `Prem ${xss}`, locked: true,
        status: 'active', revealUnlocked: true, revealBrief: `Rev ${xss}`,
        pendingAdvance: { from: 0, to: 1, reason: `Why ${xss}`, needsUnlock: false },
        clues: [{ id: 'cl1', title: `Clue ${xss}`, text: `Body ${xss}`, source: xss }],
        journal: [{ turn: 1, day: 3, stage: 0, where: xss, text: `Seed ${xss}` }],
        stages: [
            { id: 's1', name: `B1 ${xss}`, brief: `Brief ${xss}`, note: `Note ${xss}`, targetDay: 3 },
            { id: 's2', name: `B2 ${xss}`, brief: 'next' },
        ],
    })];
    m.lockedThreads = [{ label: `LT ${xss}`, premise: `LTP ${xss}`, locked: true }];
    m.threads = [ARCS.normalizeThread({ id: 'tx', parties: ['alice', 'bob'], text: `Th ${xss}`, lockLabel: `ThL ${xss}`, locked: true })];
    m.cast.mask = {
        id: 'mask', name: `Mask ${xss}`, kind: 'mystery', hasPhone: false,
        mystery: {
            hideFromMe: true, linkedTo: 'carol', truth: 'SECRET_MASK_TRUTH',
            motive: 'SECRET_MASK_MOTIVE', log: [{ note: 'SECRET_MASK_LOG' }],
            hints: 'subtle', sent: 4, arcId: 'qx',
        },
    };
    IDX.rebuildEngine();

    for (const arcSub of ['arcs', 'timeline', 'threads', 'mysteries']) {
        const host = makeEl('div');
        UIA.renderQuestsTab(host, IDX.api, { arcSub, questSel: 'qx' });
        assert.ok(host.innerHTML.length > 100, `expected rendered HTML for ${arcSub}`);
        assert.ok(!host.innerHTML.includes('<img src=x'), `unescaped XSS in ${arcSub}`);
        assert.ok(!host.innerHTML.includes('onmouseover="'), `unescaped attribute quote XSS in ${arcSub}`);
        const stripped = host.innerHTML
            .replaceAll('&lt;img src=x onerror=alert(1)&gt;', '')
            .replaceAll('&quot; onmouseover=&quot;alert(1)', '');
        assert.ok(!/\son(click|change|error|load|input|submit|mouseover)\s*=/i.test(stripped), `inline handler in ${arcSub}`);
        if (arcSub === 'mysteries') {
            assert.ok(!host.innerHTML.includes('SECRET_MASK_TRUTH'));
            assert.ok(!host.innerHTML.includes('SECRET_MASK_MOTIVE'));
            assert.ok(!host.innerHTML.includes('SECRET_MASK_LOG'));
            assert.ok(!host.innerHTML.includes('Carol'));
            assert.ok(!host.innerHTML.includes('carol'));
        }
    }

    // ui-assist PRIVATE_FIELD covers all new spoiler fields
    const assistSrc = readFileSync(new URL('../src/ui-assist.js', import.meta.url), 'utf8');
    for (const sel of ['[data-qf="premise"]', '[data-ltpremise]', '[data-qs-note]', '[data-qf="revealBrief"]']) {
        assert.ok(assistSrc.includes(sel), `missing ${sel} in ui-assist.js PRIVATE_FIELD`);
    }

    // inflightHintQuests is captured on onBeforeGenerate, cleared on GENERATION_STOPPED, and not marked shown
    const qh = ARCS.newArc({ id: 'qh', status: 'seeding', narratorHint: true, stages: [{ name: 'A', brief: 'faint whistle' }] });
    m.quests = [qh];
    if (readyCallbacks.length && !events.has('generation_stopped')) {
        const prevChat = stCtx._chatId;
        const settingsHost = makeEl('div');
        mock.elements.set('#extensions_settings', settingsHost);
        stCtx._chatId = '';
        try {
            await readyCallbacks[0]();
        } finally {
            mock.elements.delete('#extensions_settings');
            stCtx._chatId = prevChat;
            IDX.state.memory.mem = m;
            IDX.state.memory.save = () => {};
        }
        const drawerHtml = settingsHost.children[0] ? settingsHost.children[0].innerHTML : '';
        assert.ok(drawerHtml.includes('data-ui="manage"'), 'expected Studio launcher in thin drawer');
        assert.ok(!drawerHtml.includes('data-ui="offdayrun"'), 'expected offdayrun moved out of thin drawer');
        const { automationsSettingsHtml } = await import('../src/ui-settings.js');
        assert.ok(automationsSettingsHtml(IDX.S(), IDX.api).includes('data-ui="offdayrun"'), 'expected offdayrun button in Studio Automations panel');
    }
    assert.ok(events.has('generation_stopped'), 'expected GENERATION_STOPPED listener registered');
    await IDX.onBeforeGenerate('normal');
    assert.deepEqual(IDX.state.inflightHintQuests, ['qh']);
    await stCtx.eventSource.emit('generation_stopped');
    assert.equal(IDX.state.inflightHintQuests, null);
    IDX.onReplyDone();
    assert.equal(qh.lastHintStage, null);

    // Completed generation marks hint shown
    await IDX.onBeforeGenerate('normal');
    stCtx.chat.push({ name: 'Narrator', mes: 'A faint whistle drifted by.' });
    IDX.onReplyDone();
    assert.equal(qh.lastHintStage, 0);
    assert.equal(IDX.state.inflightHintQuests, null);
});

test('13. onReceived arc advance, arcAdvanceAction climax gate, and dryRunAutomations', async () => {
    const m = resetSt();
    const s = IDX.S();
    s.feeds.schedule.news.mode = 'off';
    s.feeds.newsDaily = false;
    s.ai.auto = false;
    const qAsk = ARCS.newArc({
        id: 'q_ask', name: 'Harbor Key', status: 'active',
        stages: [
            { id: 'a1', name: 'Find key', brief: 'brass key', advance: 'brass key', advanceMode: 'ask' },
            { id: 'a2', name: 'Confront', brief: 'open vault', phase: 'climax' },
        ],
    });
    const qAuto = ARCS.newArc({
        id: 'q_auto', name: 'Lantern', status: 'seeding',
        stages: [
            { id: 'b1', name: 'Spot', brief: 'red lantern', advance: 'red lantern', advanceMode: 'auto' },
            { id: 'b2', name: 'Follow', brief: 'dock path', advance: 'dock path', advanceMode: 'auto' },
            { id: 'b3', name: 'End', brief: 'quiet pier' },
        ],
    });
    m.quests = [qAsk, qAuto];

    // Hidden <think> keyword must not trigger advance
    stCtx.chat.push({ name: 'Narrator', is_user: false, mes: '<think>brass key and red lantern</think>Quiet rain fell.' });
    await IDX.onReceived(0);
    assert.equal(qAsk.pendingAdvance, null);
    assert.equal(qAuto.stage, 0);

    // Visible keywords: qAsk queues pending (needsUnlock), qAuto advances once (no same-turn cascade)
    stCtx.chat.push({ name: 'Narrator', is_user: false, mes: 'She lifted the brass key beneath a red lantern on the dock path.' });
    const dryBefore = IDX.dryRunAutomations();
    const dryAsk = dryBefore.quests.find(x => x.id === 'q_ask');
    assert.equal(dryAsk.status, 'active');
    assert.equal(dryAsk.advanceMode, 'ask');
    assert.equal(dryAsk.ready, true);
    assert.match(dryAsk.why, /unlock/);

    await IDX.onReceived(1);
    assert.equal(qAuto.stage, 1);
    assert.equal(qAsk.stage, 0);
    assert.ok(qAsk.pendingAdvance && qAsk.pendingAdvance.needsUnlock);

    // Approving a climax beat without unlock fails closed; with unlock succeeds
    assert.equal(IDX.arcAdvanceAction('q_ask', 'approve', { unlock: false }), false);
    assert.equal(qAsk.stage, 0);
    assert.equal(IDX.arcAdvanceAction('q_ask', 'approve', { unlock: true }), true);
    assert.equal(qAsk.stage, 1);
    assert.equal(qAsk.revealUnlocked, true);
    assert.equal(qAsk.pendingAdvance, null);

    // Dismiss clears a pending advance and unknown action returns false
    const qDis = ARCS.newArc({
        id: 'q_dis', name: 'Dismiss', status: 'active',
        pendingAdvance: { from: 0, to: 1, reason: 'kw', needsUnlock: false },
        stages: [{ id: 'd1', name: 'One', brief: '1' }, { id: 'd2', name: 'Two', brief: '2' }],
    });
    m.quests.push(qDis);
    assert.equal(IDX.arcAdvanceAction('q_dis', 'bogus'), false);
    assert.equal(IDX.arcAdvanceAction('q_dis', 'dismiss'), true);
    assert.equal(qDis.pendingAdvance, null);
    assert.equal(qDis.stage, 0);
});

test('14. Phase 3 review fixes: lock scoping (H1/H2), zombie arcs (H3), strictPov (M2), assist (M3), forum (M4)', async () => {
    const m = resetSt();
    const s = IDX.S();
    m.threads = [
        ARCS.normalizeThread({ id: 'tp', parties: ['alice', 'carol'], text: 'SECRET_AC_THREAD', locked: true, open: true }),
        ARCS.normalizeThread({ id: 'tn', parties: ['alice', 'bob'], knowers: ['__none__', 'public'], text: 'NOBODY_KNOWS_THREAD', locked: true, open: true }),
    ];
    const qAlice = ARCS.newArc({ id: 'qa', name: 'A', lockLabel: 'alice-only lock', locked: true, status: 'active', targets: ['alice'] });
    const qRev = ARCS.newArc({ id: 'qr', name: 'R', lockLabel: 'bob-reveal lock', locked: true, status: 'climax', revealUnlocked: true, revealTo: ['bob'], revealBrief: 'BOB_REVEAL_CUE' });
    m.quests = [qAlice, qRev];

    // H1: empty audience and __none__ (even paired with public) fail closed; forPreview/forWatcher include them
    const emptyDir = ARCS.unifiedLockDirective(m, { audience: [] });
    assert.ok(!emptyDir.includes('SECRET_AC_THREAD'));
    assert.ok(!emptyDir.includes('NOBODY_KNOWS_THREAD'));
    assert.ok(!ARCS.unifiedLockDirective(m, { isPublic: true }).includes('NOBODY_KNOWS_THREAD'));
    const prevDir = ARCS.unifiedLockDirective(m, { forPreview: true });
    assert.ok(prevDir.includes('SECRET_AC_THREAD'));
    assert.ok(prevDir.includes('NOBODY_KNOWS_THREAD'));

    // H2: viewers vs audience split (isolated Bob responder when Alice texts Bob)
    const isoBob = ARCS.unifiedLockDirective(m, { isolated: true, viewers: ['bob'], audience: ['alice', 'bob'], requireAllViewers: true });
    assert.ok(!isoBob.includes('alice-only lock'));
    assert.ok(!isoBob.includes('SECRET_AC_THREAD'));
    assert.ok(isoBob.includes('bob-reveal lock')); // Alice is in audience, so lock stays!
    // Multi-owner requireAllViewers hides Alice+Carol thread when Bob is also a viewer
    assert.ok(!ARCS.unifiedLockDirective(m, { viewers: ['alice', 'bob'], audience: ['alice', 'bob'], requireAllViewers: true }).includes('SECRET_AC_THREAD'));
    // mayPublish keeps revealTo lock even when audience is solely Bob
    assert.ok(ARCS.unifiedLockDirective(m, { viewers: ['bob'], audience: ['bob'], mayPublish: true }).includes('bob-reveal lock'));
    assert.ok(!ARCS.unifiedLockDirective(m, { viewers: ['bob'], audience: ['bob'], mayPublish: false }).includes('bob-reveal lock'));

    // H2: off-scene sendOutreach from Bob to Alice retains revealTo: ['bob'] lock
    m.cast.bob.outreach = { enabled: true, target: 'picked', picked: ['alice'], channels: ['text'], mode: 'surprise' };
    stCtx.chat = [{ name: 'Narrator', mes: 'Alice walked alone on the pier.' }];
    m.currentPov = 'alice';
    let seenPrompt = '';
    stCtx.generateRaw = async req => { seenPrompt = req.prompt; return JSON.stringify({ summary: 'hi', phones: [] }); };
    await IDX.sendOutreach('bob', { manual: true, noBatch: true });
    assert.match(seenPrompt, /bob-reveal lock/);

    // H2 + M2: impersonate with non-knower present keeps lock; strictPov without activePov hides revealBrief & except-clause
    stCtx.chat = [{ name: 'Alice', mes: 'Alice and Bob talked.' }];
    m.scene.pins = ['alice', 'bob'];
    m.currentPov = 'bob';
    stCtx.name1 = 'Bob';
    IDX.updateInjection({ mode: 'impersonate' });
    assert.match(allPromptText(), /bob-reveal lock/);
    assert.equal(ARCS.formatRevealDirective([qRev], { pov: '', present: ['bob'], isLimited: true, strictPov: true }), '');
    const strictDir = ARCS.unifiedLockDirective(m, { viewer: '__strict__', audience: [], nameOf: id => id });
    assert.ok(strictDir.includes('bob-reveal lock'));
    assert.ok(!strictDir.includes('except'));

    // H3: applyAdvance & rollbackArcFrom sync enabled; normalizeArc reconciles status/enabled
    const qDorm = ARCS.newArc({
        id: 'qd', status: 'dormant', syncMysteryPace: true,
        stages: [{ id: 's1', name: 'One', brief: 'a' }, { id: 's2', name: 'Two', brief: 'b', phase: 'active' }],
    });
    assert.equal(qDorm.enabled, false);
    assert.equal(ARCS.applyAdvance(qDorm, { to: 1, turn: 10, mesId: 5, manual: true }), true);
    assert.equal(qDorm.status, 'active');
    assert.equal(qDorm.enabled, true);
    assert.equal(ARCS.isArcLive(qDorm), true);
    assert.equal(ARCS.rollbackArcFrom(qDorm, 5), true);
    assert.equal(qDorm.status, 'dormant');
    assert.equal(qDorm.enabled, false);
    const fixedZombie = ARCS.normalizeArc({ id: 'qz', status: 'active', enabled: false });
    assert.equal(fixedZombie.status, 'dormant');
    assert.equal(fixedZombie.enabled, false);
    m.cast.my = { id: 'my', name: 'My', kind: 'mystery', mystery: { hints: 'closing', arcId: 'qraw' } };
    m.quests.push({ id: 'qraw', status: 'active', enabled: false, syncMysteryPace: true, stages: [] });
    assert.equal(ARCS.effectiveMysteryHints(m, m.cast.my), 'none');

    // M3: ui-assist SKIP & assistField redactLog
    const assistSrc = readFileSync(new URL('../src/ui-assist.js', import.meta.url), 'utf8');
    assert.match(assistSrc, /SKIP = '[^']*\[data-qs-note\][^']*\[data-qf="premise"\]/);
    stCtx.generateRaw = async () => JSON.stringify({ value: 'drafted' });
    await IDX.assistField({ label: 'Reveal cue', value: 'TOP_SECRET_REVEAL', mode: 'generate', redactLog: true });
    assert.equal(IDX.promptLog()[0].redacted, true);

    // M4: refreshForum respects shared-feed surfaces opt-in regardless of refreshing pov
    ARCS.registerSeedSurface('forum', { chance: 1 });
    const qScoped = ARCS.newArc({ id: 'qf', status: 'seeding', pace: 1, perDay: 0, targets: ['alice'], seeds: ['stranger'], stages: [{ name: 'S', brief: 'ALICE_FORUM_CLUE', every: 1 }] });
    m.quests = [qScoped];
    stCtx.generateRaw = async req => { seenPrompt = req.prompt; return JSON.stringify({ items: [] }); };
    await IDX.refreshForum('alice', { quiet: true, manual: true });
    assert.ok(!seenPrompt.includes('ALICE_FORUM_CLUE'));
    qScoped.surfaces = ['forum'];
    await IDX.refreshForum('bob', { quiet: true, manual: true });
    assert.ok(seenPrompt.includes('ALICE_FORUM_CLUE'));
    assert.ok(s.enabled !== false);
});

test('15. Phase 3 review fixes: memory/watcher (M5/L4/L6), pending/UI (M6-M8/L7), seeds (M9), timeline (M10/L10), reroll/misc (L2/L3/L5/L11)', async () => {
    const m = resetSt();
    const M = IDX.state.memory;

    // M5 + L4 + L6
    m.threads = [ARCS.normalizeThread({ id: 't1', parties: ['alice', 'bob', 'carol'], text: 'trio', open: true })];
    assert.deepEqual(WEB.openThreads(m, 'alice', 'alice'), []);
    assert.equal(
        W.changeKey({ kind: 'thread', a: 'carol', b: 'alice', parties: ['carol', 'alice', 'bob'], value: 'x' }),
        W.changeKey({ kind: 'thread', a: 'alice', b: 'bob', parties: ['alice', 'bob', 'carol'], value: 'x' }),
    );
    m.cast.alice.userSet = { 'thread:alice+bob+carol': 1 };
    m.watcher = {
        log: [{ id: 'wl1', kind: 'thread', before: [{ field: 'thread', key: 't1' }] }],
        pending: [
            { id: 'wp1', kind: 'thread', a: 'alice', b: 'carol', parties: ['alice', 'carol'], value: 'drop' },
            { id: 'wp2', kind: 'thread', a: 'alice', b: 'carol', parties: ['alice', 'bob', 'carol'], knowers: ['carol'], value: 'keep' },
        ],
        rejected: [],
        flags: [],
    };
    m.threads[0].locked = true;
    W.undoEntry(M, 'wl1', false);
    assert.equal(m.threads.length, 1, 'auto-rollback must keep user-locked thread');
    const qSole = ARCS.newArc({ id: 'qsole', status: 'active', targets: ['carol'], stages: [{ name: 'S', brief: 'b' }] });
    m.quests = [qSole];
    m.appSchedule = [{ id: 'b1', owner: 'carol', with: ['alice', 'carol'], title: 'Tea', day: 4 }];
    M.deleteChar('carol', false);
    assert.equal(m.cast.alice.userSet['thread:alice+bob'], 1);
    assert.equal(m.cast.alice.userSet['thread:alice+bob+carol'], undefined);
    assert.equal(m.watcher.pending.length, 1);
    assert.deepEqual(m.watcher.pending[0].parties, ['alice', 'bob']);
    assert.deepEqual(m.watcher.pending[0].knowers, ['__none__']);
    assert.equal(m.appSchedule[0].owner, '');
    assert.equal(qSole.status, 'dormant');
    assert.equal(qSole.enabled, false);

    m.cast.dan = { id: 'dan', name: 'Dan', kind: 'character', hasPhone: true };
    m.cast.eve = { id: 'eve', name: 'Eve', kind: 'character', hasPhone: true };
    m.watcher.rejected = ['thread|alice|dan|alice+dan+eve|trio'];
    m.watcher.pending = [{ id: 'wp3', kind: 'thread', a: 'alice', b: 'dan', parties: ['alice', 'dan'], value: 'self' }];
    M.mergeChar('alice', 'dan');
    assert.deepEqual(m.watcher.rejected, ['thread|alice|eve||trio']);
    assert.equal(m.watcher.pending.length, 0);

    // M6 + M7: stale needsUnlock rendered live & refreshed; stale p.from saved; chatEpoch blocks draft after confirm
    const qStale = ARCS.newArc({
        id: 'qst', name: 'Stale', status: 'active', revealUnlocked: false, premise: 'OLD_PREMISE',
        pendingAdvance: { from: 0, to: 1, reason: 'kw', needsUnlock: false },
        stages: [{ id: 's1', name: 'B1', brief: 'b1', advance: 'go', advanceMode: 'ask' }, { id: 's2', name: 'B2', brief: 'b2', phase: 'climax' }],
    });
    m.quests = [qStale];
    const host = makeEl('div');
    UIA.renderQuestsTab(host, IDX.api, { arcSub: 'arcs', questSel: 'qst' });
    assert.match(host.innerHTML, /data-padv="unlock"/);
    const stepRes = ARCS.stepArcAdvance(qStale, { storyText: 'go now', turn: 10 });
    assert.equal(stepRes.updated, true);
    assert.equal(qStale.pendingAdvance.needsUnlock, true);
    let saves = 0; M.save = () => { saves++; };
    qStale.pendingAdvance.from = 9;
    assert.equal(IDX.arcAdvanceAction('qst', 'approve'), false);
    assert.equal(qStale.pendingAdvance, null);
    assert.equal(saves, 1);
    let aiCalled = false;
    stCtx.generateRaw = async () => { aiCalled = true; return '{}'; };
    stCtx.callGenericPopup = async () => { IDX.state.chatEpoch++; return true; };
    const draftBtn = { dataset: { q: 'draft' }, closest(sel) { return sel === '[data-q]' ? this : null; } };
    await host.onclick({ target: draftBtn, preventDefault() {} });
    assert.equal(aiCalled, false, 'draft must abort if chat switched during confirm');

    // M8: mergeLockedLines preserves unlocked, :: in untouched label, brief, and duplicates
    const prevLt = [
        { label: 'Case :: 04', premise: 'p1', brief: 'b1', locked: true },
        { label: 'Bell', premise: 'p2', brief: 'b2', locked: true },
        { label: 'Paused', premise: 'p3', brief: 'b3', locked: false },
    ];
    const merged = UI.mergeLockedLines(prevLt, 'Case :: 04 :: p1\nBell tower :: p2');
    assert.equal(merged[0].label, 'Case :: 04');
    assert.equal(merged[0].premise, 'p1');
    assert.equal(merged[1].label, 'Bell tower');
    assert.equal(merged[1].brief, 'b2');
    assert.equal(merged[2].label, 'Paused');
    assert.equal(merged[2].locked, false);

    // M9: addFeed return value, empty fireEvent skips seed.done, concurrent feeds share in-flight seed lock
    m.cast.npc1 = { id: 'npc1', name: 'NPC', kind: 'npc', hasPhone: false };
    assert.deepEqual(M.addFeed('npc1', 'notes', [{ title: 'x' }]), []);
    assert.equal(M.addFeed('alice', 'notes', [{ title: 'ok' }]).length, 1);
    ARCS.registerSeedSurface('news', { chance: 1 });
    ARCS.registerSeedSurface('forum', { chance: 1 });
    ARCS.registerSeedSurface('event', { chance: 1 });
    const qPar = ARCS.newArc({ id: 'qpar', status: 'seeding', pace: 6, perDay: 1, seeds: ['news', 'stranger'], stages: [{ name: 'S', brief: 'PARALLEL_SEED', every: 6 }] });
    m.quests = [qPar];
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'empty', phones: [], seed: { where: 'dm', text: 'phantom' } });
    await IDX.fireEvent({ id: 'e0', name: 'Empty', type: 'social', reach: 'private', targets: ['alice'], outputs: ['dm'], state: {}, conditions: {}, timing: {}, prompt: 'hi' }, { quiet: true, manual: true, noBatch: true });
    assert.equal(qPar.journal.length, 0);
    let seedPrompts = 0;
    stCtx.generateRaw = async req => {
        if (req.prompt.includes('PARALLEL_SEED')) seedPrompts++;
        await new Promise(r => setTimeout(r, 15));
        return JSON.stringify({ items: [{ title: 'T', community: 'c', body: 'b' }], seed: req.prompt.includes('PARALLEL_SEED') ? { where: 'feed', text: 'Parallel seed landed once' } : null });
    };
    await Promise.all([IDX.refreshNews({ quiet: true, manual: true }), IDX.refreshForum(null, { quiet: true, manual: true })]);
    assert.equal(seedPrompts, 1);
    assert.equal(qPar.journal.length, 1);
    assert.equal(IDX.state.inflightSeeds.size, 0);

    // M10 + L10: timeline overdue/active-window pin, MM-DD, "Nov 22, 2026", invalid ISO, prototype safety, stage IDs
    m.clock = { day: 15, date: '2026-05-10' };
    m.weather = { days: { '2026-05-10': { cond: 'toString', hi: '', lo: null, src: 'user' } } };
    m.events = [
        { id: 'ev_md', name: 'Holiday', enabled: true, timing: { kind: 'date', when: '02-14' } },
        { id: 'ev_nm', name: 'Gala', enabled: true, timing: { kind: 'date', when: 'Nov 22, 2026' } },
        { id: 'ev_bad', name: 'BadDate', enabled: true, timing: { kind: 'date', when: '2026-02-30' } },
    ];
    m.quests = [
        ARCS.newArc({ id: 'q_win', name: 'Span', status: 'active', stages: [{ id: 'w1', name: 'Active', targetDay: 5, windowEnd: 18 }] }),
        ARCS.newArc({ id: 'q_ov', name: 'Late', status: 'active', stages: [{ id: 'o1', name: 'Overdue', targetDay: 5, windowEnd: 7 }] }),
    ];
    const tl = ARCS.buildStoryTimeline(m, { back: 6, ahead: 14, weatherConds: {} });
    const todayItems = tl.days.find(d => d.today).items;
    assert.ok(todayItems.some(x => x.arcId === 'q_win' && x.pinnedFromPast && x.status === 'current'));
    assert.ok(todayItems.some(x => x.arcId === 'q_ov' && x.pinnedFromPast && x.status === 'overdue'));
    assert.ok(tl.beyond.some(x => x.eventId === 'ev_md' && x.date === '2027-02-14'));
    assert.ok(tl.beyond.some(x => x.eventId === 'ev_nm' && x.date === '2026-11-22'));
    assert.ok(!tl.beyond.some(x => x.eventId === 'ev_bad'));
    assert.equal(tl.days.find(d => d.today).weather.tempText, '');
    const normIds = ARCS.normalizeArc({ id: 'qu1', surfaces: ['news', 'feed:news'], stages: [{ id: '' }, { id: 'qu1_s1' }] });
    assert.equal(normIds.stages[1].id, 'qu1_s1');
    assert.notEqual(normIds.stages[0].id, 'qu1_s1');
    assert.deepEqual(normIds.surfaces, ['news']);
    assert.ok(!ARCS.seedBlock(ARCS.newArc({ seeds: ['toString'], stages: [{ brief: 'x' }] }), 'news').includes('function'));
    assert.equal(ARCS.eligibleSeeds([ARCS.newArc({ seeds: [], stages: [{ brief: 'x' }] })], { kind: 'custom_unreg' }).length, 0);
    assert.equal(typeof IDX.api.getSeedSurface, 'function');

    // L2 + L3 + L5 + L11
    const qComma = ARCS.newArc({ id: 'qc', status: 'active', stages: [{ name: 'A', brief: 'a', advance: ' , , ' }, { name: 'B', brief: 'b' }] });
    assert.equal(ARCS.evaluateAdvance(qComma, { storyText: 'anything', turn: 10 }).ready, false);
    const qDry = ARCS.newArc({ id: 'qdr', status: 'active', stages: [{ name: 'A', brief: 'a', advance: 'magicword' }, { name: 'B', brief: 'b' }] });
    m.quests = [qDry];
    stCtx.chat = [{ name: 'Narrator', is_user: false, mes: 'Plain reply.' }, { name: 'Alice', is_user: true, mes: 'I say magicword.' }];
    assert.equal(IDX.dryRunAutomations().quests[0].ready, false);

    const qSwipe = ARCS.newArc({ id: 'qsw', status: 'seeding', narratorHint: true, stages: [{ name: 'A', brief: 'SWIPE_HINT' }] });
    m.quests = [qSwipe];
    stCtx.chat = [{ name: 'Alice', is_user: true, mes: 'Hi' }, { name: 'Narrator', is_user: false, mes: 'Old reply' }];
    ARCS.markNarratorHintShown(qSwipe, { turn: 10, mesId: 1 });
    await IDX.onBeforeGenerate('swipe');
    assert.equal(qSwipe.lastHintStage, null);
    assert.match(allPromptText(), /SWIPE_HINT/);

    m.cast.gh = { id: 'gh', name: 'Gh', kind: 'mystery', hasPhone: false, mystery: { hints: 'subtle', nextHint: 'keep me', clues: '' }, outreach: { enabled: true, channels: ['forum'], mode: 'surprise' } };
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'pub', phones: [] });
    await IDX.sendOutreach('gh', { manual: true, noBatch: true });
    assert.equal(m.cast.gh.mystery.nextHint, 'keep me');

    m.cast.bob.offscreen = [];
    stCtx.generateRaw = async () => { throw new Error('upstream 503'); };
    const offSt = {};
    assert.equal(await IDX.api.offscreenDay(15, { ids: ['bob'], manual: true, _status: offSt }), 0);
    assert.match(offSt.error, /503/);
});

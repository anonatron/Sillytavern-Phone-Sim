import test from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, prompts, toasts, setFetch } = mock;

const BUD = await import('../src/budget.js');
const AI = await import('../src/ai.js');
const EV = await import('../src/events.js');
const RU = await import('../src/rules.js');
const PR = await import('../src/profiles.js');
const MEM = await import('../src/memory.js');
const UIB = await import('../src/ui-budget.js');
const IDX = await import('../index.js');

function resetSt() {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alex';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p2';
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
    IDX.state.npcHint = null;
    IDX.state.pendingAfterReply = false;
    IDX.state.afterReplyBusy = false;
    IDX.state.drainingDeferred = false;
    IDX.state.genMode = 'normal';
    IDX.state.inflight = null;
    IDX.state.inflightOffscreen = null;
    IDX.state.forceHandoff = null;
    IDX.state.forceOffscreen = null;
    IDX.state.offscreenShown = [];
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
    const m = MEM.emptyMemory('chat-p2');
    m.chatId = 'chat-p2';
    m.cast.alice = { id: 'alice', name: 'Alice', handle: 'alice', kind: 'character', hasPhone: true };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bob', kind: 'character', hasPhone: true };
    m.cast.carol = { id: 'carol', name: 'Carol', handle: 'carol', kind: 'character', hasPhone: true };
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = 'chat-p2';
    IDX.state.memory.save = () => {};
    IDX.S();
    IDX.rebuildEngine();
    return m;
}

test('budget.js: CALL_KINDS registry, assist->suggest migration, getKindCap/setKindCap, resolveAiRoute & secret blocking', () => {
    const m = resetSt();
    assert.equal(BUD.CALL_KIND_LIST.length, Object.keys(BUD.CALL_KINDS).length);
    assert.equal(BUD.normalizeKind('assist'), 'suggest');
    assert.equal(BUD.normalizeKind('cadence:c1'), 'cadence');
    assert.equal(BUD.normalizeKind('copilot:auto'), 'actions');
    assert.equal(BUD.normalizeKind('unknown-xyz'), 'other');
    assert.ok(BUD.BACKGROUND_KINDS.has('watcher'));
    assert.ok(!BUD.BACKGROUND_KINDS.has('expand'));

    // Prototype pollution guard in writePath
    const target = {};
    BUD.writePath(target, '__proto__.polluted', true);
    assert.equal(({}).polluted, undefined);

    // S() migrates legacy ai.tokensByKind.assist -> suggest
    stCtx.extensionSettings = { phone_sim: { ai: { tokensByKind: { assist: 1111 } } } };
    const s = IDX.S();
    assert.equal(s.ai.tokensByKind.suggest, 1111);
    assert.equal(s.ai.tokensByKind.assist, undefined);

    // Canonical settingsPath clears stale tokensByKind override (no snap-back)
    s.ai.tokensByKind.news = 999;
    const rNews = BUD.setKindCap(s, m, 'news', 1400);
    assert.equal(rNews.path, 'feeds.schedule.news.tokens');
    assert.equal(s.feeds.schedule.news.tokens, 1400);
    assert.equal(s.ai.tokensByKind.news, undefined);
    assert.equal(BUD.getKindCap(s, 'news', 0, { m }), 1400);
    // Reset to default with blank
    BUD.setKindCap(s, m, 'news', '');
    assert.equal(s.feeds.schedule.news.tokens, BUD.CALL_KINDS.news.defaultCap);

    // suggest clears stale assist too
    s.ai.tokensByKind.assist = 555;
    BUD.setKindCap(s, m, 'suggest', 1250);
    assert.equal(s.ai.tokensByKind.suggest, 1250);
    assert.equal(s.ai.tokensByKind.assist, undefined);

    // cadence:<id> writes c.tokens and clears global tk.cadence
    m.appCadence = [{ id: 'c1', space: 'social', enabled: true, every: 4, tokens: 900 }];
    s.ai.tokensByKind.cadence = 777;
    const rCad = BUD.setKindCap(s, m, 'cadence:c1', 1100);
    assert.equal(rCad.target, 'both');
    assert.equal(m.appCadence[0].tokens, 1100);
    assert.equal(s.ai.tokensByKind.cadence, undefined);
    assert.equal(BUD.getKindCap(s, 'cadence:c1', 0, { m }), 1100);

    // memories distributes across enabled memoryPeople and clears tk.memories
    m.cast.alice.memories = { on: true, tokens: 400 };
    m.cast.bob.memories = { on: true, tokens: 400 };
    s.ai.tokensByKind.memories = 2000;
    const rMem = BUD.setKindCap(s, m, 'memories', 750);
    assert.equal(rMem.target, 'both');
    assert.equal(m.cast.alice.memories.tokens, 300);
    assert.equal(m.cast.bob.memories.tokens, 300);
    assert.equal(s.ai.tokensByKind.memories, undefined);

    // resolveAiRoute + tier overrides + SECRET_KEY_RE blocking in settingsOverride
    s.ai.tiers.fast = { source: 'custom', customUrl: 'https://fast.example/v1', customModel: 'fast-1', customKey: 'sk-global', temperature: 0.2, profileId: '', usePreset: false };
    s.ai.tierByKind.watcher = 'fast';
    const rt = BUD.resolveAiRoute(s, 'watcher');
    assert.equal(rt.tier, 'fast');
    assert.equal(rt.inherited, false);
    assert.equal(rt.source, 'custom');
    assert.equal(rt.customModel, 'fast-1');
    assert.equal(rt.temperature, 0.2);
    assert.equal(rt.hasExplicitTemp, true);

    m.settingsOverride = { ai: { tiers: { fast: { customKey: 'sk-evil', customUrl: 'https://evil.example', customModel: 'safe-override' } } } };
    const s2 = IDX.S();
    assert.equal(s2.ai.tiers.fast.customKey, 'sk-global');
    assert.equal(s2.ai.tiers.fast.customUrl, 'https://fast.example/v1');
    assert.equal(s2.ai.tiers.fast.customModel, 'safe-override');
    IDX.ovSet(['ai', 'tiers', 'fast', 'customKey'], 'sk-nope');
    IDX.ovSet(['ai', 'tiers', 'fast', 'customUrl'], 'https://nope.example');
    assert.notEqual(m.settingsOverride.ai.tiers.fast.customKey, 'sk-nope');
    assert.notEqual(m.settingsOverride.ai.tiers.fast.customUrl, 'https://nope.example');
    assert.equal(IDX.S().ai.tiers.fast.customKey, 'sk-global');
    assert.equal(IDX.S().ai.tiers.fast.customUrl, 'https://fast.example/v1');
});

test('budget.js & ai.js: extractUsage, calcCost, concurrent per-call finishReason, parseJsonLoose flags', async () => {
    resetSt();
    // OpenAI
    assert.deepEqual(
        BUD.extractUsage({ usage: { prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 }, completion_tokens_details: { reasoning_tokens: 50 } } }),
        { inTok: 1000, outTok: 200, cachedTok: 400, reasoningTok: 50, totalTok: 1200, source: 'actual' },
    );
    // Anthropic (sums input + cache_read + cache_creation)
    assert.deepEqual(
        BUD.extractUsage({ usage: { input_tokens: 300, cache_read_input_tokens: 500, cache_creation_input_tokens: 100, output_tokens: 80 } }),
        { inTok: 900, outTok: 80, cachedTok: 500, reasoningTok: 0, totalTok: 980, source: 'actual' },
    );
    // Gemini (includes thoughtsTokenCount in outTok)
    assert.deepEqual(
        BUD.extractUsage({ usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 120, thoughtsTokenCount: 80, cachedContentTokenCount: 200 } }),
        { inTok: 600, outTok: 200, cachedTok: 200, reasoningTok: 80, totalTok: 800, source: 'actual' },
    );
    // Ollama & null
    assert.deepEqual(BUD.extractUsage({ prompt_eval_count: 42, eval_count: 18 }), { inTok: 42, outTok: 18, cachedTok: 0, reasoningTok: 0, totalTok: 60, source: 'actual' });
    assert.equal(BUD.extractUsage(null), null);
    assert.equal(BUD.extractUsage({ text: 'hi' }), null);

    // calcCost with cachedPrice and images
    const cost = BUD.calcCost({ inTok: 1_000_000, outTok: 500_000, cachedTok: 400_000, images: 2 }, { inPrice: 2, cachedPrice: 0.5, outPrice: 10, imagePrice: 0.04 });
    // 0.6*2 + 0.4*0.5 + 0.5*10 + 0.08 = 1.2 + 0.2 + 5 + 0.08 = 6.48
    assert.ok(Math.abs(cost - 6.48) < 1e-9);
    // cachedPrice 0 means no discount
    const costNoDisc = BUD.calcCost({ inTok: 1_000_000, cachedTok: 400_000 }, { inPrice: 2, cachedPrice: 0 });
    assert.ok(Math.abs(costNoDisc - 2) < 1e-9);

    // Concurrent calls do not collide on finishReason or usage
    let releaseA;
    const gateA = new Promise(r => { releaseA = r; });
    stCtx.ChatCompletionService.processRequest = async payload => {
        const msg = payload.messages[payload.messages.length - 1].content;
        if (msg === 'slow') {
            await gateA;
            return { choices: [{ message: { content: 'A' }, finish_reason: 'length' }], usage: { prompt_tokens: 11, completion_tokens: 22 } };
        }
        return { choices: [{ message: { content: 'B' }, finish_reason: 'stop' }], usage: { prompt_tokens: 33, completion_tokens: 44 } };
    };
    const cfg = { ai: { source: 'custom', customUrl: 'https://example.com/v1', customModel: 'm', customKey: 'k' } };
    const pA = AI.callPhoneAI({ system: 's', user: 'slow' }, cfg);
    const pB = AI.callPhoneAI({ system: 's', user: 'fast' }, cfg);
    const rB = await pB;
    releaseA();
    const rA = await pA;
    assert.equal(rA.text, 'A'); assert.equal(rA.finishReason, 'length'); assert.equal(rA.usage.outTok, 22);
    assert.equal(rB.text, 'B'); assert.equal(rB.finishReason, 'stop'); assert.equal(rB.usage.outTok, 44);

    // parseJsonLoose strict flags
    assert.throws(() => AI.parseJsonLoose('{"a": "hello"', { allowRepair: false }));
    assert.deepEqual(AI.parseJsonLoose('{"a": "hello"', { allowRepair: true }), { a: 'hello' });
    assert.throws(() => AI.parseJsonLoose('not json "summary": "hi"'));
});

test('index.js: visionDescribe, generateImages (usage when undefined + ask skips imagePrompts), and createMedia/paintMedia usage', async () => {
    const m = resetSt();
    const s = IDX.S();
    m.usage = undefined;
    s.vision = { enabled: true, source: 'custom', customUrl: 'https://vis.example/v1', customModel: 'v1', customKey: 'k' };
    stCtx.ChatCompletionService.processRequest = async () => ({
        choices: [{ message: { content: '{"owner":"alice","kind":"photo","desc":"sunny park"}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 500, completion_tokens: 40 },
    });
    const vd = await IDX.visionDescribe({ key: 'k1', file: 'p.png', src: 'folder', _b64: 'AAAA' });
    assert.equal(vd.desc, 'sunny park');
    assert.equal(m.usage.visionCalls, 1);
    assert.equal(m.usage.actualCalls, 1);
    assert.equal(m.usage.inTok, 500);

    // generateImages with ask:true and Skip must NOT call imagePrompts AI
    m.usage = undefined;
    s.images.enabled = true;
    s.images.backend = 'custom';
    s.images.customUrl = 'https://img.example/v1';
    s.images.promptMode = 'ai';
    let aiCalled = 0;
    stCtx.generateRaw = async () => { aiCalled++; return '{"prompts":[]}'; };
    let popupHtml = '';
    stCtx.callGenericPopup = async html => { popupHtml = String(html); return 0; }; // Skip
    const skipped = await IDX.generateImages([{ id: 'pic1', desc: 'coffee cup', use: 'photos', owner: 'alice' }], { ask: true });
    assert.deepEqual(skipped, []);
    assert.equal(aiCalled, 0);
    assert.ok(popupHtml.includes('phx-est'));

    // generateImages with template prompt logs image even when m.usage starts undefined
    setFetch(async url => {
        if (String(url).includes('img.example')) {
            return { ok: true, status: 200, json: async () => ({ data: [{ url: 'https://img.example/out.png' }] }), text: async () => '' };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    });
    m.usage = undefined;
    const done = await IDX.generateImages([{ id: 'pic2', desc: 'latte', use: 'photos', owner: 'alice', prompt: 'a latte' }], { ask: false, promptMode: 'template' });
    assert.deepEqual(done, ['pic2']);
    assert.equal(m.usage.images, 1);
    assert.equal(m.usage.calls, 0);
    assert.ok(m.callLog.some(l => l.image && l.kind === 'pictures'));

    // createMedia -> paintMedia also increments images with countCall:false
    m.usage = undefined;
    stCtx.generateRaw = async () => JSON.stringify({ prompt: 'a rainy street', desc: 'rainy street', type: 'photo', owner: 'alice' });
    await IDX.createMedia({ request: 'rainy street', owner: 'alice' });
    assert.equal(m.usage.images, 1);
    assert.equal(m.usage.calls, 1); // only the prompt call, not the image
});

test('budget.js & index.js: concurrent reserveBudget, bg vs user isolation, maxCallsPerTurn, chatId+turn, anti-starvation, retries & failures', async () => {
    const holder = {};
    const sp1 = BUD.getTurnSpend(holder, 'c1', 1);
    const r1 = BUD.reserveBudget(sp1, { perMessage: 1000, overflow: 'defer' }, { kind: 'watcher', estimate: 700 });
    assert.equal(r1.ok, true);
    assert.equal(sp1.bgReserved, 700);
    // Concurrent second bg call blocked by in-flight reservation
    const r2 = BUD.reserveBudget(sp1, { perMessage: 1000, overflow: 'defer' }, { kind: 'news', estimate: 400 });
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'tokens');
    assert.equal(r2.firstWait, true);
    // Manual/user call bypasses and doesn't pollute bgTokens
    const ru = BUD.reserveBudget(sp1, { perMessage: 1000, overflow: 'defer' }, { kind: 'news', estimate: 5000, manual: true });
    assert.equal(ru.ok, true);
    BUD.reconcileBudget(ru.token, { usedTokens: 5000, counted: true });
    assert.equal(sp1.userTokens, 5000);
    assert.equal(sp1.bgTokens, 0);
    // Reconcile r1 with smaller actual usage (idempotent)
    BUD.reconcileBudget(r1.token, { usedTokens: 300, counted: true });
    BUD.reconcileBudget(r1.token, { usedTokens: 999, counted: true });
    assert.equal(sp1.bgReserved, 0);
    assert.equal(sp1.bgTokens, 300);
    // Now r3 fits, unless maxCallsPerTurn blocks it
    const rMax = BUD.reserveBudget(sp1, { perMessage: 1000, maxCallsPerTurn: 1, overflow: 'defer' }, { kind: 'news', estimate: 400 });
    assert.equal(rMax.ok, false);
    assert.equal(rMax.reason, 'calls');
    const r3 = BUD.reserveBudget(sp1, { perMessage: 1000, overflow: 'defer' }, { kind: 'news', estimate: 400 });
    assert.equal(r3.ok, true);
    BUD.reconcileBudget(r3.token, { usedTokens: 0, counted: false });
    assert.equal(sp1.bgCalls, 1);

    // chatId + turn keying resets cleanly
    const sp2 = BUD.getTurnSpend(holder, 'c2', 1);
    assert.notEqual(sp2, sp1);
    assert.equal(sp2.bgTokens, 0);

    // Anti-starvation: oversize defers on first try, runs on deferredCount >= 1 when bg turn is empty
    const o1 = BUD.reserveBudget(sp2, { perMessage: 500, overflow: 'defer' }, { kind: 'events', estimate: 1200, deferredCount: 0 });
    assert.equal(o1.ok, false);
    const o2 = BUD.reserveBudget(sp2, { perMessage: 500, overflow: 'defer' }, { kind: 'events', estimate: 1200, deferredCount: 1 });
    assert.equal(o2.ok, true);
    assert.equal(o2.oversize, true);
    BUD.reconcileBudget(o2.token, { usedTokens: 1200, counted: true });
    // Not allowed once bg turn is non-empty
    const o3 = BUD.reserveBudget(sp2, { perMessage: 500, overflow: 'defer' }, { kind: 'events', estimate: 1200, deferredCount: 3 });
    assert.equal(o3.ok, false);

    // JSON retry & failed call counted in m.usage and turn spend
    const m = resetSt();
    let tries = 0;
    const origWarn = console.warn; console.warn = () => {};
    try {
        stCtx.generateRaw = async () => (++tries === 1 ? 'not json at all' : '{"items":[{"title":"Ok","body":"B"}]}');
        await IDX.refreshNews({ quiet: true, manual: true });
        assert.equal(m.usage.calls, 2);
        assert.equal(m.usage.retries, 1);
        assert.equal(m.usage.userCalls, 2);
        assert.equal(m.usage.bgCalls, 0);

        stCtx.generateRaw = async () => { throw new Error('boom 500'); };
        await IDX.refreshNews({ quiet: true });
        assert.equal(m.usage.failedCalls, 1);
        assert.equal(m.usage.bgCalls, 1);
        assert.equal(IDX.state.spend.bgReserved, 0);
        assert.ok(m.callLog.some(l => l.failed && l.error.includes('boom 500')));
    } finally { console.warn = origWarn; }
});

test('deferred queue, memory rewriteCharId/deleteChar, pauseBackground, afterReply, perDay, delay, fired:rule, feedsTick', async () => {
    const m = resetSt();
    const s = IDX.S();
    m.turn = 2;

    // Priority + dedupe + approvedPrompt
    BUD.enqueueDeferred(m, { type: 'feed', kind: 'news', dedupeKey: 'feed:news', label: 'News', est: 500, payload: { feedKind: 'news' } });
    BUD.enqueueDeferred(m, { type: 'event', kind: 'events', dedupeKey: 'event:e1', label: 'Big Event', est: 600, approvedPrompt: 'APPROVED_TEXT', payload: { evId: 'e1' } });
    BUD.enqueueDeferred(m, { type: 'event', kind: 'events', dedupeKey: 'event:e1', label: 'Big Event', est: 650 });
    assert.equal(m.deferred.length, 2);
    assert.equal(m.deferred[0].dedupeKey, 'event:e1');
    assert.equal(m.deferred[0].attempts, 2);
    assert.equal(m.deferred[0].approvedPrompt, 'APPROVED_TEXT');

    // drainDeferred skips items deferred on same turn, runs on next turn with approvedPrompt
    m.events.push(EV.newEvent({ id: 'e1', name: 'Big Event', prompt: 'ORIG', reach: 'public', outputs: ['news'] }));
    const seenPrompts = [];
    stCtx.generateRaw = async req => { seenPrompts.push(req.prompt); return '{"summary":"ok","phones":[],"items":[{"title":"T","body":"B"}]}'; };
    assert.equal(await IDX.drainDeferred(), 0);
    m.turn = 3;
    s.budget.maxCallsPerTurn = 1;
    const ran = await IDX.drainDeferred();
    assert.equal(ran, 1);
    assert.ok(seenPrompts[0].includes('APPROVED_TEXT'));
    assert.equal(m.deferred.length, 1);
    assert.equal(m.deferred[0].dedupeKey, 'feed:news');
    // runDeferredNow & dropDeferred
    const dropped = BUD.enqueueDeferred(m, { type: 'copilot', kind: 'copilot', dedupeKey: 'copilot:all', label: 'Co' });
    assert.equal(IDX.dropDeferred(dropped.id), true);
    await IDX.runDeferredNow(m.deferred[0].id);
    assert.equal(m.deferred.length, 0);
    s.budget.maxCallsPerTurn = 0;

    // memory.js rewriteCharId (via rekeyChar) & deleteChar on knowsSeen and deferred
    m.trigPrev = { knowsSeen: { bob: { alice: ['k1'] }, alice: { bob: ['k2'] } } };
    m.deferred = [
        { id: 'd1', type: 'outreach', kind: 'outreach', dedupeKey: 'outreach:bob', charId: 'bob', payload: { id: 'bob', ids: ['bob', 'alice'], knowers: ['bob'] } },
        { id: 'd2', type: 'offscreen', kind: 'offscreen', dedupeKey: 'offday:2', charId: '', payload: { day: 2, ids: ['bob', 'carol'] } },
    ];
    IDX.state.memory.rekeyChar('bob', 'robert');
    assert.deepEqual(m.trigPrev.knowsSeen.robert.alice, ['k1']);
    assert.deepEqual(m.trigPrev.knowsSeen.alice.robert, ['k2']);
    assert.equal(m.deferred[0].charId, 'robert');
    assert.equal(m.deferred[0].dedupeKey, 'outreach:robert');
    assert.equal(m.deferred[0].payload.id, 'robert');
    assert.deepEqual(m.deferred[1].payload.ids, ['robert', 'carol']);
    IDX.state.memory.deleteChar('robert');
    assert.ok(!m.deferred.some(x => x.id === 'd1'));
    m.deferred = [];

    // pauseBackground decoupled from ai.auto; no-AI flag & notify rules still run and set fired:rule:<id>
    s.ai.auto = true;
    s.ai.pauseBackground = true;
    s.rules.enabled = true;
    s.rules.perTurn = 5;
    s.events.enabled = true;
    const flagRule = RU.newRule({ id: 'rf1', name: 'Set flag', then: { action: 'flag', flag: 'met_mayor' }, often: { mode: 'once', n: 1 } });
    const noteRule = RU.newRule({ id: 'rn1', name: 'Ping', then: { action: 'notify', app: 'Mail', text: 'Hello' }, often: { mode: 'once', n: 1 } });
    const aiRule = RU.newRule({ id: 'ra1', name: 'AI post', then: { action: 'content', prompt: 'ad' }, often: { mode: 'once', n: 1 } });
    m.rules = [flagRule, noteRule, aiRule];
    m.events = [EV.newEvent({ id: 'ev_ai', name: 'AI Ev', enabled: true, mode: 'surprise', chance: 100, prompt: 'hi' })];
    let bgCalls = 0;
    stCtx.generateRaw = async () => { bgCalls++; return '{"summary":"ok","phones":[]}'; };
    await IDX.onBeforeGenerate('normal', {}, false);
    assert.equal(bgCalls, 0);
    assert.ok(m.flags.includes('met_mayor'));
    assert.ok(m.flags.includes('fired:rule:rf1'));
    assert.ok(m.flags.includes('fired:rule:rn1'));
    assert.ok(!m.flags.includes('fired:rule:ra1'));

    // afterReply scheduling defers shared feeds until runAfterReplyAutomations
    s.ai.pauseBackground = false;
    s.ai.auto = false; // proves background feeds are decoupled from ai.auto!
    s.rules.enabled = false;
    s.events.enabled = false;
    s.automations.afterReply = true;
    s.feeds.schedule.news = { mode: 'every', every: 1, tokens: 800, focus: '' };
    m.feedLast = { news: 0 };
    bgCalls = 0;
    stCtx.generateRaw = async () => { bgCalls++; return '{"items":[{"title":"Evening","body":"B"}]}'; };
    await IDX.onBeforeGenerate('normal', {}, false);
    assert.equal(bgCalls, 0);
    assert.equal(IDX.state.pendingAfterReply, true);
    await IDX.runAfterReplyAutomations();
    assert.equal(bgCalls, 1);

    // events.perDay excludes routine logs
    m.clock = { day: 4, time: '10:00', date: '2026-05-01' };
    m.eventLog = [
        { eventId: 'outreach:alice', day: 4 },
        { eventId: 'rule:r1', day: 4 },
        { eventId: 'cad:c1', day: 4 },
        { eventId: 'custom', day: 4, routine: true },
        { eventId: 'story_ev', day: 4 },
    ];
    assert.equal(IDX.api.eventEnv().firedToday, 1);

    // Delay N turns for outreach and rule
    m.turn = 10;
    m.cast.carol.outreach = Object.assign(PR.defaultOutreach(), { enabled: true, mode: 'approve', target: 'picked', picked: ['alice'] });
    stCtx.callGenericPopup = async box => {
        box.querySelector = sel => ({ value: sel.includes('turns') ? '4' : 'edited' });
        return 3; // Delay
    };
    const outOk = await IDX.sendOutreach('carol');
    assert.equal(outOk, false);
    assert.equal(m.cast.carol.outreach.state.delayedUntil, 14);
    assert.equal(PR.outreachDue(m.cast.carol, { turn: 12, clock: m.clock, flags: new Set(), activeQuests: new Set(), firedEvents: new Set() }, EV.matchKeywords).due, false);

    const delayRule = RU.newRule({ id: 'rd1', name: 'Delay me', mode: 'approve', then: { action: 'content', prompt: 'x' } });
    const rOk = await IDX.runRule(delayRule);
    assert.equal(rOk, false);
    assert.equal(delayRule.state.delayedUntil, 14);
    assert.equal(RU.ruleHolds(delayRule, { turn: 13, clock: m.clock, flags: new Set(), activeQuests: new Set(), firedEvents: new Set() }).why, 'delayed');

    // feedsTick per-feed feedsDoneDay retry
    s.feeds.schedule = {
        news: { mode: 'day', every: 5, tokens: 800 },
        forum: { mode: 'day', every: 5, tokens: 800 },
    };
    s.npcs = Object.assign({}, s.npcs, { offscreen: 'off' });
    m.feedsDay = 3;
    m.feedsDoneDay = {};
    m.clock.day = 4;
    let newsRuns = 0, forumRuns = 0, failForum = true;
    stCtx.generateRaw = async req => {
        if (String(req.prompt).includes('BOARDS SO FAR')) {
            forumRuns++;
            if (failForum) throw new Error('forum down');
            return '{"communities":[],"items":[{"community":"city","title":"Hi","body":"B"}]}';
        }
        newsRuns++;
        return '{"items":[{"title":"Morning","body":"B"}]}';
    };
    await IDX.feedsTick();
    assert.equal(newsRuns, 1);
    assert.equal(forumRuns, 1);
    assert.equal(m.feedsDoneDay.news, 4);
    assert.equal(m.feedsDoneDay.forum, undefined);
    assert.equal(m.feedsDay, 3);
    failForum = false;
    await IDX.feedsTick();
    assert.equal(newsRuns, 1); // did NOT re-run succeeded news
    assert.equal(forumRuns, 2); // retried failed forum
    assert.equal(m.feedsDoneDay.forum, 4);
    assert.equal(m.feedsDay, 4);
});

test('index.js: npcNarratorHint dryRun, ctxMsgs/maxContextChars/maxPromptChars, dryRunEvent/dryRunAutomations, promptLog redaction, inspectInjection', async () => {
    const m = resetSt();
    const s = IDX.S();
    m.turn = 3;
    m.currentPov = 'alice';
    m.cast.sam = { id: 'sam', name: 'Sam', kind: 'npc', role: 'barista', places: 'cafe, coffee shop' };
    IDX.rebuildEngine();
    s.npcs = { enabled: true, narrator: 'on', narratorMax: 1, phoneMax: 3, privacy: 'public', offscreen: 'off', offscreenMax: 3, promoteAfter: 5 };
    IDX.state.des = { location: 'coffee shop' };
    stCtx.chat = [{ name: 'Alice', mes: 'Alice sat in the coffee shop.' }];
    let saves = 0;
    IDX.state.memory.save = () => { saves++; };

    // inspectInjection runs updateInjection({ dryRun: true }) and uses getTokenCountAsync
    stCtx.getTokenCountAsync = async txt => txt.length; // deterministic exact count
    const insp = await IDX.inspectInjection({ refresh: true });
    assert.equal(insp.source, 'tokenizer');
    assert.ok(insp.blocks.some(b => b.key === 'npcs' && b.text.includes('Sam')));
    assert.equal(m.npcUsed, undefined);
    assert.equal(IDX.state.npcHint, null);
    assert.equal(saves, 0);

    // Non-dryRun commits npcUsed
    IDX.updateInjection({ dryRun: false });
    assert.equal(m.npcUsed.sam, 3);
    assert.ok(saves >= 1);

    // ctxMsgs respects 0 and low contextMessages (scanCast no longer forces Math.max(20, ...))
    stCtx.chat = [
        { name: 'Alice', mes: 'OLD_MSG_ZERO' },
        { name: 'Bob', mes: 'MID_MSG_ONE' },
        { name: 'Carol', mes: 'NEW_MSG_TWO' },
    ];
    let lastPrompt = '';
    stCtx.generateRaw = async req => { lastPrompt = req.prompt; return '{"cast":[],"relationships":[]}'; };
    s.ai.contextMessages = 0;
    await IDX.scanCast();
    assert.ok(!lastPrompt.includes('NEW_MSG_TWO'));
    s.ai.contextMessages = 1;
    await IDX.scanCast();
    assert.ok(lastPrompt.includes('NEW_MSG_TWO'));
    assert.ok(!lastPrompt.includes('MID_MSG_ONE'));

    // maxContextChars and maxPromptChars
    stCtx.chat = [{ name: 'Alice', mes: 'Z'.repeat(1500) }];
    s.ai.maxContextChars = 300;
    await IDX.scanCast();
    assert.ok(lastPrompt.includes('earlier messages trimmed'));
    s.ai.maxContextChars = 0;
    s.ai.maxPromptChars = 600;
    await IDX.scanCast();
    assert.ok(lastPrompt.includes('trimmed to maxPromptChars'));
    s.ai.maxPromptChars = 0;

    // dryRunEvent & dryRunAutomations spend zero tokens
    m.events = [EV.newEvent({ id: 'de1', name: 'Storm', enabled: true, prompt: 'Thunder hits.', triggers: [{ type: 'flag', flag: 'stormy' }] })];
    let called = false;
    stCtx.generateRaw = async () => { called = true; return '{}'; };
    const dr = await IDX.dryRunEvent('de1');
    assert.equal(called, false);
    assert.equal(dr.dryRun, true);
    assert.ok(dr.estIn > 0 && dr.user.includes('Thunder hits.'));
    const da = IDX.dryRunAutomations();
    assert.equal(da.events.length, 1);
    assert.equal(da.events[0].due, false);
    assert.equal(da.events[0].triggers.items[0].ok, false);

    // promptLog redacts mystery calls
    m.cast.crow = { id: 'crow', name: 'The Crow', kind: 'mystery', mystery: { truth: 'SECRET_IDENTITY_XYZ', decide: 'ai' } };
    stCtx.generateRaw = async () => '{"note":"SECRET_OUT_XYZ"}';
    await IDX.developMystery('crow', { quiet: true, manual: true });
    const latest = IDX.promptLog()[0];
    assert.equal(latest.kind, 'mystery');
    assert.equal(latest.redacted, true);
    assert.equal(latest.system, '[redacted]');
    assert.equal(latest.user, '[redacted]');
    assert.equal(latest.out, '[redacted]');
});

test('events.js & rules.js: trigger and matching fixes', () => {
    // matchKeywords: regex with comma, strips g/y, Unicode boundaries
    assert.equal(EV.matchKeywords('/a{2,3}/gi, foo', 'baa!', 'any'), true);
    assert.equal(EV.matchKeywords('café', 'We met at the café.', 'any'), true);
    assert.equal(EV.matchKeywords('café', 'We met at the cafés.', 'any'), false);

    // dateMatches: Day N boolean, invalid dates, leap year, Feb.
    assert.strictEqual(EV.dateMatches('Day 3', { day: 3 }, ''), true);
    assert.strictEqual(EV.dateMatches('Day 3', { day: 2 }, ''), false);
    assert.equal(EV.dateMatches('02-30', { date: '2026-02-30' }, ''), false);
    assert.equal(EV.dateMatches('02-29', { date: '2024-02-29' }, ''), true);
    assert.equal(EV.dateMatches('2025-02-29', { date: '2025-02-29' }, ''), false);
    assert.equal(EV.dateMatches('Feb 14', {}, 'On Feb. 14 it snowed.'), true);
    assert.equal(EV.dateMatches('Feb 14', {}, 'On Feb. 140 nothing happened.'), false);

    // isDue random honors perDay, conditions, triggers
    const baseEnv = { turn: 5, clock: { day: 1, date: '2026-07-15', time: '12:00' }, text: 'quiet room', sceneAll: ['alice'], sceneTop: ['alice'], flags: new Set(), perDay: 1, firedToday: 1, weatherTags: [] };
    const rev = EV.newEvent({ timing: { kind: 'random', randMin: 2, randMax: 4 }, state: { nextDue: 5 }, conditions: { keywords: 'rain' }, triggers: [{ type: 'flag', flag: 'go' }] });
    assert.equal(EV.isDue(rev, baseEnv).why, 'daily cap');
    assert.equal(EV.isDue(rev, Object.assign({}, baseEnv, { firedToday: 0 })).why, 'conditions not met');
    assert.equal(EV.isDue(rev, Object.assign({}, baseEnv, { firedToday: 0, text: 'heavy rain' })).why, 'triggers not met');
    assert.deepEqual(EV.isDue(rev, Object.assign({}, baseEnv, { firedToday: 0, text: 'heavy rain', flags: new Set(['go']) })), { due: true, sure: true });

    // roll keeps bonus on hit until afterFire
    const cev = EV.newEvent({ chance: 10, chanceStep: 20, state: { bonus: 0 } });
    assert.equal(EV.roll(cev, () => 0.9), false);
    assert.equal(cev.state.bonus, 20);
    assert.equal(EV.roll(cev, () => 0.05), true);
    assert.equal(cev.state.bonus, 20); // preserved until afterFire
    EV.afterFire(cev, baseEnv);
    assert.equal(cev.state.bonus, 0);

    // every with lastTurn == null does not fire immediately
    const eev = EV.newEvent({ timing: { kind: 'every', everyN: 3, everyUnit: 'turns' }, state: {} });
    assert.equal(EV.isDue(eev, Object.assign({}, baseEnv, { turn: 1, firedToday: 0 })).due, false);
    assert.equal(EV.isDue(eev, Object.assign({}, baseEnv, { turn: 3, firedToday: 0 })).due, true);
    assert.equal(EV.triggerHolds({ type: 'every', n: 3 }, { turn: 2 }, {}), false);
    assert.equal(EV.triggerHolds({ type: 'every', n: 3 }, { turn: 3 }, {}), true);

    // season south, temp now, location fallback
    assert.equal(EV.triggerHolds({ type: 'season', season: 'winter' }, { clock: { date: '2026-07-15' }, hemisphere: 'south' }), true);
    assert.equal(EV.triggerHolds({ type: 'season', season: 'summer' }, { clock: { date: '2026-07-15' }, hemisphere: 'north' }), true);
    assert.equal(EV.triggerHolds({ type: 'temp', op: 'below', deg: 50, unit: 'F' }, { weather: { now: 40, f: 75 } }), true);
    assert.equal(EV.triggerHolds({ type: 'temp', op: 'below', deg: 50, unit: 'F' }, { weather: {} }), false);
    assert.equal(EV.triggerHolds({ type: 'location', words: 'harbor' }, { location: '', text: 'Down by the harbor.' }), true);

    // rel initial unset & FEEL_DEFAULT sibling non-trigger
    const prev0 = EV.triggerSnapshot({ alice: { id: 'alice', rel: {}, feel: {}, networks: { club: false } } }, 'clear');
    assert.equal(prev0.nets.alice?.club, undefined); // falsy filtered
    const cast1 = { alice: { id: 'alice', rel: { bob: 'friend' }, feel: { bob: { trust: 50, warmth: 50, tension: 25 } }, networks: { club: true } } };
    assert.equal(EV.triggerHolds({ type: 'rel', a: 'alice', b: 'bob', field: 'type', op: 'changes' }, { cast: cast1, prev: prev0 }), true);
    assert.equal(EV.triggerHolds({ type: 'rel', a: 'alice', b: 'bob', field: 'type', op: 'changes' }, { cast: cast1, prev: null }), false);
    assert.equal(EV.triggerHolds({ type: 'rel', a: 'alice', b: 'bob', field: 'trust', op: 'changes' }, { cast: cast1, prev: prev0 }), false); // default 50
    assert.equal(EV.triggerHolds({ type: 'rel', a: 'alice', b: 'bob', field: 'tension', op: 'changes' }, { cast: cast1, prev: prev0 }), true);
    assert.equal(EV.triggerHolds({ type: 'rel', a: 'alice', b: 'bob', field: 'tension', op: 'crosses', value: 20 }, { cast: cast1, prev: prev0 }), true);
    assert.equal(EV.triggerHolds({ type: 'network', a: 'alice', net: 'club', change: 'joins' }, { cast: cast1, prev: prev0 }), true);

    // knows past 20-item cap and !t.b
    const k20 = Array.from({ length: 20 }, (_, i) => ({ text: `fact ${i}` }));
    const prevK = EV.triggerSnapshot({ alice: { id: 'alice', knows: { bob: k20, carol: [{ text: 'c0' }] } } }, 'clear');
    const k20Next = [...k20.slice(1), { text: 'brand new secret' }];
    const castK = { alice: { id: 'alice', knows: { bob: k20Next, carol: [{ text: 'c0' }] } } };
    assert.equal(EV.triggerHolds({ type: 'knows', a: 'alice', b: '', words: 'brand new' }, { cast: castK, prev: prevK }), true);
    assert.equal(EV.triggerHolds({ type: 'knows', a: 'alice', b: 'carol' }, { cast: castK, prev: prevK }), false);

    // explainTriggers
    const ex = EV.explainTriggers([{ type: 'flag', flag: 'a' }, { type: 'flag', flag: 'b' }], 'any', { flags: new Set(['b']) });
    assert.equal(ex.ok, true);
    assert.deepEqual(ex.items.map(x => x.ok), [false, true]);

    // rules.js: read-only ruleHolds, weekdays from clock.date, w.app empty string, ruleUsesAi
    assert.equal(RU.ruleUsesAi({ then: { action: 'flag' } }), false);
    assert.equal(RU.ruleUsesAi({ then: { action: 'notify' } }), false);
    assert.equal(RU.ruleUsesAi({ then: { action: 'photo', where: 'roll' } }), false);
    assert.equal(RU.ruleUsesAi({ then: { action: 'photo', where: 'dm' } }), true);
    assert.equal(RU.ruleUsesAi({ then: { action: 'event' } }), true);
    const r = RU.newRule({ often: { mode: 'perDay', n: 1 }, when: { weekdays: ['sun'], app: 'news' }, state: { day: 1, today: 1, runs: 1, lastTurn: 1 } });
    const snap = JSON.stringify(r.state);
    // 2026-12-20 is Sunday; day changed from 1 to 2, must NOT mutate r.state
    const hNoApp = RU.ruleHolds(r, { turn: 5, clock: { day: 2, date: '2026-12-20' }, app: '', flags: new Set(), activeQuests: new Set(), firedEvents: new Set() });
    assert.equal(hNoApp.ok, false);
    assert.equal(hNoApp.why, 'app not open');
    assert.equal(JSON.stringify(r.state), snap);
    const hOk = RU.ruleHolds(r, { turn: 5, clock: { day: 2, date: '2026-12-20' }, app: 'news', flags: new Set(), activeQuests: new Set(), firedEvents: new Set() });
    assert.equal(hOk.ok, true);
    assert.equal(JSON.stringify(r.state), snap);
});

test('budget.js: buildBudgetModel & planBudgetAdjust (phase-aware, no lcm, beyondHorizon, combined, memories, spacing)', () => {
    const m = resetSt();
    const s = IDX.S();
    s.ai.auto = false;
    s.watcher = { mode: 'auto', every: 5 };
    s.canon = { check: false };
    m.watcher = { since: 2 }; // due in 3 turns
    s.outreach.enabled = true; // 0 enabled profiles -> omitted
    s.rules.enabled = true;
    m.rules = [RU.newRule({ id: 'f', then: { action: 'flag', flag: 'x' } })]; // no-AI -> omitted
    s.copilot = { mode: 'off', ai: true, every: 3 };
    s.memories = { enabled: true, every: 6, perChar: true };
    m.cast.alice.memories = { on: true, tokens: 400 };
    m.cast.bob.memories = { on: true, tokens: 400 };
    m.memCursor = 10;
    s.feeds.schedule = { news: { mode: 'every', every: 20, tokens: 1000 } };
    s.budget = { perMessage: 0, horizon: 10, dayTurns: 10, overflow: 'defer' };
    s.usage = { inPrice: 1, outPrice: 2, cachedPrice: 0, imagePrice: 0 };

    const b = BUD.buildBudgetModel({ s, m, chatLen: 10, sharedFeeds: IDX.SHARED_FEEDS, ruleUsesAi: RU.ruleUsesAi });
    assert.equal(b.horizon, 10); // no lcm override to 60
    assert.ok(!b.rows.some(r => r.key === 'outreach'));
    assert.ok(!b.rows.some(r => r.key === 'rules'));
    assert.ok(!b.rows.some(r => r.key === 'copilot'));
    const wRow = b.rows.find(r => r.key === 'watcher');
    assert.equal(wRow.nextDueIn, 3);
    const memRow = b.rows.find(r => r.key === 'memories');
    assert.equal(memRow.period, 3); // 6 chat msgs -> 3 turns
    assert.equal(memRow.count, 2); // perChar
    assert.ok(b.beyondHorizon.some(r => r.key === 'news'));
    assert.equal(b.after1, 0);
    assert.ok(b.worst.total > 0 && b.worst.t === 3);
    assert.ok(b.totalCost > 0);

    // copilot auto adds copilot + copilot:auto; combined saves tokens
    s.copilot = { mode: 'auto', ai: true, every: 3 };
    s.events.enabled = true;
    m.events = [EV.newEvent({ id: 'e1', enabled: true, mode: 'surprise' })];
    m.rules.push(RU.newRule({ id: 'a', then: { action: 'content' } }));
    s.automations = { combine: true, combinedMax: 1500 };
    const b2 = BUD.buildBudgetModel({ s, m, chatLen: 10, sharedFeeds: [], ruleUsesAi: RU.ruleUsesAi });
    assert.ok(b2.rows.some(r => r.key === 'copilot:auto'));
    assert.equal(b2.perTurn[0].combined, true);
    assert.ok(b2.perTurn[0].combinedSaved > 0);

    // paused zeroes background projection
    s.ai.pauseBackground = true;
    const bPaused = BUD.buildBudgetModel({ s, m, chatLen: 10, sharedFeeds: [], ruleUsesAi: RU.ruleUsesAi });
    assert.equal(bPaused.paused, true);
    assert.equal(bPaused.worst.total, 0);

    // planBudgetAdjust: 200-floor fits check (no mutation)
    const fakeModel = {
        limit: 1100, horizon: 6, combine: false, combinedMax: 0, combinedIn: 0, pricing: {},
        rows: [
            { key: 'a', label: 'A', period: 2, nextDueIn: 2, count: 1, inTok: 400, outCap: 500, isBackground: true },
            { key: 'b', label: 'B', period: 2, nextDueIn: 2, count: 1, inTok: 400, outCap: 500, isBackground: true },
        ],
    };
    fakeModel.worst = BUD.simulateTurns(fakeModel.rows, { horizon: 6, combine: false }).worst;
    const pFloor = BUD.planBudgetAdjust(fakeModel, { allowSpacing: false });
    assert.equal(pFloor.fits, false); // 800 in + 200 + 200 = 1200 > 1100
    assert.equal(pFloor.afterWorst, 1200);
    assert.equal(fakeModel.rows[0].outCap, 500); // untouched

    // allowSpacing must not push an in-horizon row past horizon
    const edgeModel = {
        limit: 1000, horizon: 4, combine: false, combinedMax: 0, combinedIn: 0, pricing: {},
        rows: [
            { key: 'watcher', label: 'W', period: 4, nextDueIn: 4, count: 1, inTok: 800, outCap: 200, isBackground: true, periodPath: 'watcher.every' },
            { key: 'news', label: 'N', period: 4, nextDueIn: 4, count: 1, inTok: 800, outCap: 200, isBackground: true, periodPath: 'feeds.schedule.news.every' },
        ],
    };
    edgeModel.worst = BUD.simulateTurns(edgeModel.rows, { horizon: 4, combine: false }).worst;
    const pEdge = BUD.planBudgetAdjust(edgeModel, { allowSpacing: true });
    assert.equal(pEdge.spacingChanges.length, 0);

    // When room exists inside horizon, spacing separates colliding rows
    const spaceModel = {
        limit: 1100, horizon: 6, combine: false, combinedMax: 0, combinedIn: 0, pricing: {},
        rows: [
            { key: 'watcher', label: 'W', period: 3, nextDueIn: 3, count: 1, inTok: 800, outCap: 200, isBackground: true, periodPath: 'watcher.every' },
            { key: 'news', label: 'N', period: 3, nextDueIn: 3, count: 1, inTok: 800, outCap: 200, isBackground: true, periodPath: 'feeds.schedule.news.every' },
        ],
    };
    spaceModel.worst = BUD.simulateTurns(spaceModel.rows, { horizon: 6, combine: false }).worst;
    const pSpace = BUD.planBudgetAdjust(spaceModel, { allowSpacing: true });
    assert.equal(pSpace.fits, true);
    assert.equal(pSpace.spacingChanges.length, 1);
    assert.equal(pSpace.afterWorst, 1000);
});

test('ui-budget.js: renders strip & all 6 Cost Center sub-tabs and escapes XSS payloads', () => {
    const m = resetSt();
    const s = IDX.S();
    const xss1 = '<script>alert(1)</script>';
    const xss2 = '<img src=x onerror=alert(2)>';
    s.budget.perMessage = 2000;
    s.usage = { inPrice: 1, outPrice: 2, cachedPrice: 0.25, imagePrice: 0.05 };
    s.ai.tiers.fast = { source: 'custom', customUrl: xss2, customModel: xss1, customKey: 'k"onclick="alert(1)', temperature: 0.3 };
    m.appCadence = [{ id: 'cx', space: xss1, who: xss2, enabled: true, every: 2, tokens: 900 }];
    m.events = [EV.newEvent({ id: 'ex', name: xss1, prompt: xss2 })];
    m.callLog = [{ at: Date.now(), turn: 1, kind: 'news', label: xss1, in: 100, out: 50, cached: 20, reasoning: 10, src: 'actual', failed: true, error: xss2 }];
    BUD.enqueueDeferred(m, { type: 'event', kind: 'events', dedupeKey: 'event:ex', label: xss2, est: 5000, approvedPrompt: 'ok', payload: { evId: 'ex' } });
    IDX.state.injectionBlocks = [{ key: 'direction', tier: 'static', depth: 6, tokens: 42, source: 'tokenizer', text: xss1 + xss2 }];
    IDX.state.promptLog = [{ id: 'p1', at: Date.now(), turn: 1, kind: 'news', label: xss1, tier: 'fast', model: xss2, inTok: 10, outTok: 20, tokSource: 'actual', finishReason: xss1, error: xss2, system: xss1, user: xss2, out: xss1 }];
    stCtx.extensionSettings.connectionManager = { profiles: [{ id: 'pr1', name: xss1 }] };

    const strip = UIB.budgetStripHtml(IDX.api);
    assert.ok(strip.includes('Open Cost Center'));
    assert.ok(strip.includes('1 deferred'));
    assert.ok(!strip.includes('<script>') && !strip.includes('<img src=x'));

    const dry = IDX.dryRunAutomations();
    const plan = IDX.adjustBudget({ preview: true, allowSpacing: true });
    for (const sub of ['overview', 'caps', 'inject', 'inspect', 'queue', 'routing']) {
        const html = UIB.costCenterHtml(IDX.api, { sub, plan, dry, evPreview: { estIn: 100, outCap: 200, cost: 0.001, tier: 'standard', model: xss1, system: xss1, user: xss2 } });
        assert.ok(html.includes('phx-cost-tabs'), `missing tabs in ${sub}`);
        assert.ok(!html.includes('<script>'), `unescaped <script> in ${sub}`);
        assert.ok(!html.includes('<img src=x'), `unescaped <img> in ${sub}`);
        assert.ok(!html.includes('"onclick="'), `unescaped attr quote in ${sub}`);
    }
});

test('Phase 2 review fixes: chat-scope pause & caps, event cap override, combined=0, memories perChar, bgTotal & spacing, legacy usage, ai.js shapes', async () => {
    const m = resetSt();
    const s = IDX.S();

    // #1: mountBudgetStrip toggles pauseBackground in chat scope without mutating global
    IDX.state.settingsScope = 'chat';
    const fakeHost = { innerHTML: '', onclick: null, onchange: null };
    UIB.mountBudgetStrip(fakeHost, IDX.api);
    fakeHost.onchange({ target: { dataset: { budpause: '1' }, checked: true }, stopPropagation() {} });
    assert.equal(m.settingsOverride.ai.pauseBackground, true);
    assert.equal(IDX.rawSettings().ai.pauseBackground, false);
    assert.equal(IDX.S().ai.pauseBackground, true);

    // #10: paused + ai.auto=true does NOT trigger is-over on strip or scale expand
    IDX.S().ai.auto = true;
    IDX.S().budget.perMessage = 1000;
    const stripPaused = UIB.budgetStripHtml(IDX.api);
    assert.ok(!stripPaused.includes('is-over'));
    const adjPaused = IDX.adjustBudget({ preview: true });
    assert.equal(adjPaused.fits, true);
    assert.equal(adjPaused.changes.length, 0);

    // #8: setKindCap in chat scope masks global tokensByKind override (no snap-back)
    IDX.state.settingsScope = 'global';
    IDX.rawSettings().ai.tokensByKind.news = 999;
    IDX.state.settingsScope = 'chat';
    BUD.setKindCap(IDX.S(), m, 'news', 1400);
    assert.equal(BUD.getKindCap(IDX.S(), 'news', 0, { m }), 1400);
    assert.equal(IDX.rawSettings().ai.tokensByKind.news, 999);
    IDX.state.settingsScope = 'global';
    m.settingsOverride = {};

    // #8: cadence:<id> preserves sibling cadence override
    m.appCadence = [
        { id: 'c1', space: 'social', enabled: true, every: 4, tokens: 900 },
        { id: 'c2', space: 'forum', enabled: true, every: 5, tokens: 900 },
    ];
    s.ai.tokensByKind.cadence = 700;
    BUD.setKindCap(s, m, 'cadence:c1', 1100);
    assert.equal(m.appCadence[0].tokens, 1100);
    assert.equal(m.appCadence[1].tokens, 700);

    // #2: setKindCap('events', 400) caps existing events with ev.tokens=1200 (and dryRun reflects it)
    const ev = EV.newEvent({ id: 'evcap', name: 'Capped', tokens: 1200, prompt: 'Hi', reach: 'public' });
    m.events = [ev];
    BUD.setKindCap(s, m, 'events', 400);
    s.ai.source = 'main';
    s.ai.customModel = 'stale-custom-model';
    const dr = await IDX.dryRunEvent('evcap');
    assert.equal(dr.outCap, 400);
    assert.equal(dr.model, 'main'); // #17: no stale customModel on main source
    BUD.setKindCap(s, m, 'events', '');
    assert.equal(BUD.getKindCap(s, 'events', 1200, { m, preferFallback: true }), 1200);

    // #9: combined explicit 0 = no cap, blank/null = default 2400
    BUD.setKindCap(s, m, 'combined', '0');
    assert.equal(BUD.readCombinedMax(s), 0);
    let bm = BUD.buildBudgetModel({ s, m });
    const combRow = bm.allKindRows.find(r => r.key === 'combined');
    assert.equal(combRow.cap, 0);
    assert.equal(combRow.hasOverride, true);
    s.automations.combinedMax = '';
    assert.equal(BUD.readCombinedMax(s), BUD.CALL_KINDS.combined.defaultCap);
    // #10: buildBudgetModel handles null s
    assert.equal(BUD.buildBudgetModel({ s: null }).rows.length, 0);

    // #7: memories perChar consistency, hasOverride, estimateCall count, and minCap floor
    s.memories = { enabled: true, every: 6, perChar: true };
    m.cast.alice.memories = { on: true, tokens: 400 };
    m.cast.bob.memories = { on: true, tokens: 400 };
    bm = BUD.buildBudgetModel({ s, m, memoryTokensFn: () => 950 });
    assert.equal(bm.allKindRows.find(r => r.key === 'memories').cap, 550);
    assert.equal(bm.allKindRows.find(r => r.key === 'memories').hasOverride, false);
    const memEst = BUD.estimateCall('memories', s, m);
    assert.equal(memEst.count, 2);
    assert.equal(memEst.outCap, 1100);
    BUD.setKindCap(s, m, 'memories', 1000);
    bm = BUD.buildBudgetModel({ s, m, memoryTokensFn: () => 1850 });
    assert.equal(bm.allKindRows.find(r => r.key === 'memories').cap, 1000);
    assert.equal(bm.allKindRows.find(r => r.key === 'memories').hasOverride, true);

    // #10: copilot + copilot:auto stay paired and use dueFromModulo (turn=11: 3->4 stays nextDueIn=1)
    const cpModel = {
        limit: 1200, horizon: 6, turn: 11, combine: false, combinedMax: 0, combinedIn: 0, pricing: {},
        rows: [
            { key: 'copilot', label: 'CP', period: 3, nextDueIn: 1, count: 1, inTok: 600, outCap: 200, isBackground: true, periodPath: 'copilot.every', schedKind: 'modulo' },
            { key: 'copilot:auto', label: 'CPA', period: 3, nextDueIn: 1, count: 1, inTok: 600, outCap: 200, isBackground: true, schedKind: 'modulo' },
        ],
    };
    const cpPlan = BUD.planBudgetAdjust(cpModel, { allowSpacing: true });
    assert.equal(cpPlan.spacingChanges.length, 0); // cannot split paired copilot from copilot:auto
    assert.equal(cpPlan.fits, false);

    // #17: vision tier label & ai.js response shapes (res.data, Cohere v2, OpenAI Responses, Ollama done_reason)
    assert.equal(BUD.estimateCall('vision', s, m).tier, 'vision settings');
    assert.ok(UIB.costCenterHtml(IDX.api, { sub: 'caps' }).includes('vision settings'));
    const cfg = { ai: { source: 'custom', customUrl: 'https://example.com/v1', customModel: 'm', customKey: 'k' } };
    stCtx.ChatCompletionService.processRequest = async () => ({ data: { model: 'ol-1', response: 'wrapped', done_reason: 'stop', prompt_eval_count: 10, eval_count: 5 } });
    const rWrap = await AI.callPhoneAI({ system: 's', user: 'u' }, cfg);
    assert.equal(rWrap.text, 'wrapped'); assert.equal(rWrap.finishReason, 'stop'); assert.equal(rWrap.model, 'ol-1'); assert.equal(rWrap.usage.inTok, 10);
    stCtx.ChatCompletionService.processRequest = async () => ({ message: { content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'cohere' }] } });
    assert.equal((await AI.callPhoneAI({ system: 's', user: 'u' }, cfg)).text, 'cohere');
    stCtx.ChatCompletionService.processRequest = async () => ({ output: [{ type: 'reasoning', text: 'skip' }, { type: 'message', content: [{ type: 'output_text', text: 'resp-api' }] }] });
    assert.equal((await AI.callPhoneAI({ system: 's', user: 'u' }, cfg)).text, 'resp-api');

    // #22: legacy usage estCalls + assist->suggest merge + no-chat Cost Center render
    m.usage = { calls: 50, inTok: 1000, outTok: 500, byKind: { assist: { calls: 3, inTok: 300, outTok: 90 } } };
    const bmLeg = BUD.buildBudgetModel({ s, m });
    assert.equal(bmLeg.usage.estCalls, 50);
    assert.equal(bmLeg.allKindRows.find(r => r.key === 'suggest').runs, 3);
    assert.equal(bmLeg.allKindRows.find(r => r.key === 'suggest').estCalls, 3);
    assert.ok(UIB.costCenterHtml(IDX.api, { sub: 'overview' }).includes('0 actual / 50 est'));
    BUD.ensureUsage(m);
    assert.equal(m.usage.byKind.assist, undefined);
    assert.equal(m.usage.byKind.suggest.calls, 3);
    IDX.state.memory.mem = null;
    for (const sub of ['overview', 'caps', 'inject', 'inspect', 'queue', 'routing']) {
        assert.ok(UIB.costCenterHtml(IDX.api, { sub }).includes('phx-cost-tabs'));
    }
});

test('Phase 2 review fixes: perChar memories replay, hideFromMe redaction, deleteChar/merge deferred, busy/starved drain, retry repair, empty rule, stageTurn rollback', async () => {
    const m = resetSt();
    const s = IDX.S();

    // #3: perChar deferred runMemories replays only remaining IDs and original window
    s.memories = { enabled: true, every: 2, approve: true, maxMessages: 16, perChar: true };
    m.cast.alice.memories = { on: true, tokens: 400 };
    m.cast.bob.memories = { on: true, tokens: 400 };
    m.memCursor = 0;
    m.turn = 1;
    stCtx.chat = [
        { name: 'Alice', mes: 'Alice and Bob found the brass key.' },
        { name: 'Bob', mes: 'Bob nodded to Alice.' },
    ];
    s.budget.maxCallsPerTurn = 1;
    const memCalls = [];
    stCtx.generateRaw = async req => {
        const isAlice = req.prompt.split('OTHER PEOPLE WHO APPEAR')[0].includes('- alice: Alice');
        const who = isAlice ? 'alice' : 'bob';
        memCalls.push({ who, hasLater: req.prompt.includes('LATER_TURN_MSG') });
        return JSON.stringify({ memories: [{ who, summary: 'key', content: `${who} saw key` }] });
    };
    await IDX.runMemories({ force: true });
    assert.deepEqual(memCalls.map(x => x.who), ['alice']);
    assert.equal(m.memCursor, 0);
    assert.deepEqual(m.deferred[0].payload.ids, ['bob']);
    assert.equal(m.deferred[0].payload.upTo, 2);
    // Chat grows before replay on turn 2
    stCtx.chat.push({ name: 'Carol', mes: 'LATER_TURN_MSG' });
    m.turn = 2;
    await IDX.drainDeferred();
    assert.deepEqual(memCalls.map(x => x.who), ['alice', 'bob']);
    assert.equal(memCalls[1].hasLater, false);
    assert.equal(m.memCursor, 2);
    assert.equal(m.memoryInbox.length, 2);
    s.budget.maxCallsPerTurn = 0;

    // #4: hideFromMe mystery & quests redaction in dryRunEvent, promptLog, and inspectInjection
    m.cast.crow = { id: 'crow', name: 'The Crow', kind: 'mystery', mystery: { linkedTo: 'alice', truth: 'ALICE_IS_CROW', nextHint: 'SILVER_RING', hideFromMe: true, revealed: false, hints: 'subtle' } };
    m.currentPov = 'alice';
    s.web.secrets = true;
    s.web.rawSecrets = true;
    IDX.rebuildEngine();
    m.events = [EV.newEvent({ id: 'ev_m', name: 'Note', reach: 'private', targets: ['crow', 'bob'], prompt: 'A note arrives.' })];
    const drM = await IDX.dryRunEvent('ev_m');
    assert.equal(drM.redacted, true);
    assert.equal(drM.user, '[redacted]');
    stCtx.getTokenCountAsync = async txt => txt.length;
    const insp = await IDX.inspectInjection({ refresh: true });
    const secBlk = insp.blocks.find(b => b.key === 'secrets');
    assert.ok(secBlk && secBlk.redacted);
    assert.ok(!secBlk.text.includes('The Crow') && !secBlk.text.includes('secretly'));
    assert.ok(secBlk.tokens > 40); // counted against real injected text, not placeholder
    delete stCtx.getTokenCountAsync;
    stCtx.generateRaw = async () => '{"stages":[{"name":"S1","brief":"faint"}]}';
    await IDX.draftQuestStages({ premise: 'TOP_SECRET_PREMISE' });
    assert.equal(IDX.promptLog()[0].redacted, true);
    assert.equal(IDX.promptLog()[0].user, '[redacted]');

    // #5 & #19: deleteChar drops emptied private lore job; merge unions knowsSeen & dedupes deferred + rewrites lore:/ref/ev/entries
    m.deferred = [
        { id: 'dl1', type: 'lore', kind: 'lore', dedupeKey: 'lore:events:el1', charId: '', payload: { source: 'events', charId: null, knowers: ['carol'] } },
        { id: 'dl2', type: 'lore', kind: 'lore', dedupeKey: 'lore:characters:char:bob', charId: 'bob', payload: { source: 'characters', charId: 'bob', ref: 'char:bob', knowers: ['bob'] } },
        { id: 'do1', type: 'outreach', kind: 'outreach', dedupeKey: 'outreach:alice', charId: 'alice', attempts: 1, payload: { id: 'alice' } },
        { id: 'do2', type: 'outreach', kind: 'outreach', dedupeKey: 'outreach:bob', charId: 'bob', attempts: 3, approvedPrompt: 'KEEP_AP', payload: { id: 'bob' } },
    ];
    IDX.state.memory.deleteChar('carol');
    assert.ok(!m.deferred.some(x => x.id === 'dl1'));
    m.trigPrev = { knowsSeen: { alice: { crow: ['a1'] }, bob: { crow: ['b1'] } } };
    IDX.state.memory.mergeChar('alice', 'bob');
    assert.deepEqual(m.trigPrev.knowsSeen.alice.crow.sort(), ['a1', 'b1']);
    assert.equal(m.deferred.filter(x => x.dedupeKey === 'outreach:alice').length, 1);
    assert.equal(m.deferred.find(x => x.dedupeKey === 'outreach:alice').approvedPrompt, 'KEEP_AP');
    assert.ok(m.deferred.some(x => x.dedupeKey === 'lore:characters:char:alice' && x.payload.ref === 'char:alice'));

    // #6 & #13 & #14: busy deferred item kept (not dropped), enqueueDeferred preserves day, runDeferredNow keeps on throw/busy, starved post-reply drains
    m.deferred = [];
    m.turn = 5;
    BUD.enqueueDeferred(m, { type: 'feed', kind: 'news', dedupeKey: 'feed:news', label: 'News', est: 5000, payload: { feedKind: 'news', day: 4 } });
    BUD.enqueueDeferred(m, { type: 'feed', kind: 'news', dedupeKey: 'feed:news', label: 'News', est: 5000, payload: { feedKind: 'news', day: null } });
    assert.equal(m.deferred[0].payload.day, 4);
    assert.equal(m.deferred[0].attempts, 2);
    m.turn = 6;
    IDX.state.newsBusy = true;
    assert.equal(await IDX.drainDeferred(), 0);
    assert.equal(m.deferred.length, 1);
    assert.equal(await IDX.runDeferredNow(m.deferred[0].id), false);
    assert.equal(m.deferred.length, 1);
    IDX.state.newsBusy = false;
    s.budget.perMessage = 1000;
    stCtx.generateRaw = async () => '{"items":[{"title":"Starved","body":"ok"}]}';
    assert.equal(await IDX.drainDeferred({ excludePost: true, includeStarvedPost: false }), 0);
    assert.equal(await IDX.drainDeferred({ excludePost: true, includeStarvedPost: true }), 1);
    assert.equal(m.deferred.length, 0);
    s.budget.perMessage = 0;

    // #11: JSON retry blocked by BudgetWait falls back to repairable first reply
    m.turn = 7;
    s.budget.maxCallsPerTurn = 1;
    s.budget.retryInBudget = true;
    const origWarn = console.warn; console.warn = () => {};
    try {
        stCtx.generateRaw = async () => '{"items":[{"title":"Repaired","body":"ok"';
        const added = await IDX.refreshNews({ quiet: true });
        assert.equal(added, 1);
        assert.equal(m.deferred.length, 0);
    } finally { console.warn = origWarn; }
    s.budget.maxCallsPerTurn = 0;

    // #20: throwing toastr does not leak reservation
    const origInfo = globalThis.toastr.info;
    globalThis.toastr.info = () => { throw new Error('toast crash'); };
    try {
        m.turn = 8;
        s.budget.perMessage = 500;
        stCtx.generateRaw = async () => '{"items":[]}';
        await IDX.refreshNews({ quiet: true, deferredCount: 1 });
        assert.equal(IDX.state.spend.bgReserved, 0);
        assert.equal(IDX.state.spend.bgReservedCalls, 0);
    } finally { globalThis.toastr.info = origInfo; s.budget.perMessage = 0; }

    // #21: empty-action rule never calls AI; checkAdvance updates & rollback restores stageTurn; addEventFromTemplate sets armedTurn
    let emptyCalled = 0;
    stCtx.generateRaw = async () => { emptyCalled++; return '{}'; };
    assert.equal(await IDX.runRule({ id: 'rempty', name: 'Empty', then: { action: '' } }), false);
    assert.equal(emptyCalled, 0);
    m.turn = 12;
    const tplEv = IDX.addEventFromTemplate(0);
    if (tplEv) assert.equal(tplEv.state.armedTurn, 12);
    const QU = await import('../src/quests.js');
    const q = QU.newQuest({ id: 'q1', stageTurn: 3, stages: [{ name: 'A', advance: 'lantern' }, { name: 'B', advance: '' }] });
    m.quests = [q];
    assert.equal(QU.checkAdvance(q, 'She lit the lantern.', EV.matchKeywords, { mesId: 2, turn: 12 }), true);
    assert.equal(q.stage, 1); assert.equal(q.stageTurn, 12);
    stCtx.chat.pop();
    IDX.watcherRollback(2, 'delete');
    assert.equal(q.stage, 0); assert.equal(q.stageTurn, 3);
});

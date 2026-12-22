import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, prompts, toasts, setFetch } = mock;

const BUD = await import('../src/budget.js');
const AI = await import('../src/ai.js');
const AP = await import('../src/app-patch.js');
const WD = await import('../src/world-design.js');
const P = await import('../src/prompts.js');
const MEM = await import('../src/memory.js');
const EV = await import('../src/events.js');
const RU = await import('../src/rules.js');
const UIH = await import('../src/ui-helpers.js');
const IDX = await import('../index.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LT = '<'.repeat(7);
const EQ = '='.repeat(7);
const GT = '>'.repeat(7);
const sr = (search, replace, anchor = '') => `${LT} SEARCH${anchor ? (anchor.startsWith(':') ? anchor : ' ' + anchor) : ''}\n${search}\n${EQ}\n${replace}\n${GT} REPLACE`;
const hasLoneSurrogate = s => {
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c >= 0xD800 && c <= 0xDBFF) {
            const next = s.charCodeAt(i + 1);
            if (!(next >= 0xDC00 && next <= 0xDFFF)) return true;
            i++;
        } else if (c >= 0xDC00 && c <= 0xDFFF) {
            return true;
        }
    }
    return false;
};

function resetSt() {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = '';
    stCtx.name1 = 'Alex';
    stCtx.name2 = 'Story';
    stCtx._chatId = 'chat-p4b';
    stCtx.generateRaw = async () => '{}';
    stCtx.callGenericPopup = async () => true;
    delete stCtx.getTokenCountAsync;
    delete stCtx.getCharacterCardFields;
    stCtx.ChatCompletionService.processRequest = async () => ({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] });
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
    IDX.state.undo = [];
    IDX.state.pop = { pov: '', ckey: null, key: null, screen: null, activeScreen: null, fresh: null };
    IDX.state.popScreens = Object.create(null);
    IDX.state.swSummary = null;
    const m = MEM.emptyMemory('chat-p4b');
    m.cast.alice = { id: 'alice', name: 'Alice', handle: 'alice', kind: 'character', hasPhone: true, bio: 'Radio engineer' };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bob', kind: 'character', hasPhone: true, bio: 'Harbor medic' };
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = 'chat-p4b';
    IDX.state.memory.file = null;
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    const s = IDX.S();
    s.weather.askStart = false;
    IDX.rebuildEngine();
    return { m, s };
}

function seedCustomApp(m, id = 'radio', overrides = {}) {
    const key = 'x-' + id;
    const base = Object.assign({
        id,
        label: 'Pirate FM',
        icon: '📻',
        color: '#f59e0b',
        about: 'Local pirate radio',
        vibe: 'underground pirate radio',
        source: 'custom',
        kit: '',
        html: '<div id="app" class="phx-app" data-view="main">\n  <h1>Pirate FM</h1>\n  <button id="tune" class="phx-btn">Tune</button>\n</div>',
        css: ':root { --dial: #f59e0b; }\n.dial { color: var(--dial); }\n',
        js: 'const freq = 98.5;\nfunction tune() {\n  return freq;\n}\nfunction reset() {\n  return 88.1;\n}\n',
        capabilities: ['schedule'],
        permissions: { schedule: 'allow' },
    }, overrides);
    m.appProfiles[key] = base;
    m.phones.alice = m.phones.alice || { apps: [], feeds: {}, appState: {} };
    m.phones.alice.apps = m.phones.alice.apps.filter(a => a.id !== id);
    m.phones.alice.apps.push({ id, label: base.label, icon: base.icon, color: base.color, about: base.about, vibe: base.vibe, html: base.html, css: base.css, js: base.js, kit: base.kit });
    return key;
}

/* ---------------- 1. Coding tier, CALL_KINDS, overrides, limits, pricing, 429 ---------------- */

test('P4B.1: coding tier routing, CALL_KINDS split, strong fallback, and one-off overrides', async () => {
    const { s } = resetSt();
    assert.deepEqual(BUD.AI_TIERS, ['fast', 'standard', 'strong', 'coding']);
    assert.equal(BUD.TIER_META.coding.label, 'Custom apps');
    assert.ok(s.ai.tiers.coding && s.ai.tiers.coding.source === 'inherit');

    // CALL_KINDS split and unaffected strong kinds
    assert.equal(BUD.CALL_KINDS.apps.tier, 'coding');
    assert.equal(BUD.CALL_KINDS.apps.defaultCap, 8000);
    assert.equal(BUD.CALL_KINDS['app-edit'].tier, 'coding');
    assert.ok(BUD.CALL_KINDS['app-edit'].defaultCap >= 2500 && BUD.CALL_KINDS['app-edit'].defaultCap <= 3500);
    assert.ok(BUD.CALL_KINDS['app-edit'].defaultCap < BUD.CALL_KINDS.apps.defaultCap);
    assert.equal(BUD.CALL_KINDS['app-ai'].tier, 'fast');
    assert.equal(BUD.CALL_KINDS['app-ai'].skipLeak, false);
    for (const k of ['mystery', 'world', 'quests', 'secret-brief']) {
        assert.equal(BUD.CALL_KINDS[k].tier, 'strong', `${k} must stay on strong`);
    }
    assert.equal(BUD.normalizeKind('world-design'), 'world');
    assert.equal(BUD.normalizeKind('app-blueprint'), 'suggest');
    assert.equal(BUD.normalizeKind('toString'), 'other');
    assert.equal(BUD.normalizeKind('constructor'), 'other');

    // PROMPT_KIND_MAP wiring check
    const idxSrc = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
    assert.match(idxSrc, /\[P\.APP_EDIT_SYSTEM,\s*'app-edit'\]/);
    assert.match(idxSrc, /\[P\.APP_REWRITE_SYSTEM,\s*'apps'\]/);
    assert.match(idxSrc, /\[P\.KIT_EDIT_SYSTEM,\s*'app-edit'\]/);
    assert.match(idxSrc, /\[P\.WORLD_DESIGN_SYSTEM,\s*'world'\]/);
    assert.match(idxSrc, /\[P\.APP_BLUEPRINT_SYSTEM,\s*'suggest'\]/);

    // Unconfigured coding -> default ai when strong is also inherit
    s.ai.source = 'profile';
    s.ai.profileId = 'default-prof';
    let rt = BUD.resolveAiRoute(s, 'apps');
    assert.equal(rt.tier, 'coding');
    assert.equal(rt.inherited, true);
    assert.equal(rt.inheritedFrom, 'default');
    assert.equal(rt.profileId, 'default-prof');

    // Unconfigured coding -> configured strong (backward-compatible)
    s.ai.tiers.strong = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://strong.example/v1', customModel: 'strong-1', customKey: 'sk-strong', temperature: 0.3,
    });
    rt = BUD.resolveAiRoute(s, 'app-edit');
    assert.equal(rt.tier, 'coding');
    assert.equal(rt.inherited, true);
    assert.equal(rt.inheritedFrom, 'strong');
    assert.equal(rt.customModel, 'strong-1');
    assert.equal(rt.temperature, 0.3);

    // Configured coding does NOT affect mystery/world/quests/secret-brief
    s.ai.tiers.coding = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://code.example/v1', customModel: 'coder-pro', customKey: 'sk-code', temperature: 0.1,
    });
    assert.equal(BUD.resolveAiRoute(s, 'apps').customModel, 'coder-pro');
    assert.equal(BUD.resolveAiRoute(s, 'app-edit').customModel, 'coder-pro');
    for (const k of ['mystery', 'world', 'quests', 'secret-brief']) {
        const kr = BUD.resolveAiRoute(s, k);
        assert.equal(kr.tier, 'strong');
        assert.equal(kr.customModel, 'strong-1');
    }

    // One-off tierOverride and profileIdOverride do not mutate saved settings
    const seen = [];
    stCtx.ConnectionManagerRequestService.sendRequest = async (pid, msgs, maxTok) => {
        seen.push({ pid, maxTok });
        return { content: 'ok-prof', model: 'm-' + pid };
    };
    const rOv = await AI.callPhoneAI({ system: 's', user: 'u' }, s, { kind: 'app-edit', tierOverride: 'fast', profileIdOverride: 'one-off-prof', maxTokens: 500 });
    assert.equal(rOv.text, 'ok-prof');
    assert.equal(rOv.tier, 'fast');
    assert.equal(rOv.source, 'profile');
    assert.deepEqual(seen, [{ pid: 'one-off-prof', maxTok: 500 }]);
    assert.equal(s.ai.tiers.coding.source, 'custom');
    assert.equal(s.ai.tiers.coding.customModel, 'coder-pro');
    assert.equal(s.ai.profileId, 'default-prof');
    assert.equal(s.ai.tierByKind['app-edit'], undefined);
});

test('P4B.1: per-tier maxContextChars/maxPromptChars and surrogate-safe trimming', async () => {
    const { s } = resetSt();
    s.ai.maxContextChars = 24000;
    s.ai.maxPromptChars = 10000;
    s.ai.tiers.fast.maxContextChars = 300;
    s.ai.tiers.fast.maxPromptChars = 500;
    s.ai.tiers.coding.source = 'custom';
    s.ai.tiers.coding.customUrl = 'https://code.example/v1';
    s.ai.tiers.coding.customModel = 'coder';
    s.ai.tiers.coding.maxContextChars = 80000;
    s.ai.tiers.coding.maxPromptChars = 120000;
    s.ai.tiers.standard.maxContextChars = 0; // 0 inherits global
    s.ai.tiers.standard.maxPromptChars = null; // null inherits global

    assert.equal(BUD.getTierLimits(s, 'scan').maxContextChars, 300);
    assert.equal(BUD.getTierLimits(s, 'scan').maxPromptChars, 500);
    assert.equal(BUD.getTierLimits(s, 'apps').maxContextChars, 80000);
    assert.equal(BUD.getTierLimits(s, 'apps').maxPromptChars, 120000);
    assert.equal(BUD.getTierLimits(s, 'replies').maxContextChars, 24000);
    assert.equal(BUD.getTierLimits(s, 'replies').maxPromptChars, 10000);
    assert.equal(IDX.getTierLimits('app-edit', { tierOverride: 'fast' }).maxPromptChars, 500);

    // Surrogate-safe slicing never splits emoji pairs and never drops system
    const emoji = '🚀'.repeat(400); // 800 UTF-16 code units
    for (const n of [1, 2, 3, 5, 101, 255]) {
        assert.equal(hasLoneSurrogate(BUD.sliceSafeHead(emoji, n)), false);
        assert.equal(hasLoneSurrogate(BUD.sliceSafeTail(emoji, n)), false);
        assert.ok(BUD.sliceSafeHead(emoji, n).length <= n);
        assert.ok(BUD.sliceSafeTail(emoji, n).length <= n);
    }
    const sys = 'SYSTEM_KEEP_EXACTLY';
    const trimmed = BUD.trimPromptToChars({ system: sys, user: emoji }, 201);
    assert.equal(trimmed.system, sys);
    assert.ok(trimmed.system.length + trimmed.user.length <= 201);
    assert.ok(trimmed.user.includes('trimmed to maxPromptChars'));
    assert.equal(hasLoneSurrogate(trimmed.user), false);

    // scanCast uses fast tier's maxContextChars
    s.ai.tiers.fast.maxPromptChars = 0;
    s.ai.maxPromptChars = 0;
    stCtx.chat = [{ name: 'Alice', mes: '🎉'.repeat(600) }];
    let captured = '';
    stCtx.generateRaw = async ({ prompt }) => { captured = prompt; return '{"cast":[]}'; };
    await IDX.scanCast();
    assert.ok(captured.includes('earlier messages trimmed'));
    assert.equal(hasLoneSurrogate(captured), false);
});

test('P4B.1: per-tier pricing (explicit 0 free vs null/blank inherit), ledger, and appAutomations projection', () => {
    const { m, s } = resetSt();
    s.usage = { inPrice: 2, outPrice: 10, cachedPrice: 0.5, imagePrice: 0.05 };
    s.ai.tiers.fast.inPrice = 0;
    s.ai.tiers.fast.outPrice = 0;
    s.ai.tiers.fast.cachedPrice = null; // must not bill global 0.5 on a $0-in free tier
    s.ai.tiers.standard.inPrice = null;
    s.ai.tiers.standard.outPrice = '';
    s.ai.tiers.standard.cachedPrice = undefined;
    s.ai.tiers.coding.source = 'custom';
    s.ai.tiers.coding.customUrl = 'https://code.example/v1';
    s.ai.tiers.coding.customModel = 'coder';
    s.ai.tiers.coding.inPrice = 5;
    s.ai.tiers.coding.outPrice = 20;
    s.ai.tiers.coding.cachedPrice = 1;

    const pFast = BUD.resolveTierPricing(s, 'fast');
    assert.equal(pFast.inPrice, 0);
    assert.equal(pFast.outPrice, 0);
    assert.equal(pFast.cachedPrice, 0);
    assert.equal(pFast.isFree, true);
    assert.equal(pFast.hasOverride, true);

    const pStd = BUD.resolveTierPricing(s, 'standard');
    assert.equal(pStd.inPrice, 2);
    assert.equal(pStd.outPrice, 10);
    assert.equal(pStd.cachedPrice, 0.5);
    assert.equal(pStd.isFree, false);
    assert.equal(pStd.hasOverride, false);

    // Explicit cachedPrice: 0 on paid tier overrides global 0.5 (not treated as inherit)
    s.ai.tiers.strong.inPrice = 4;
    s.ai.tiers.strong.cachedPrice = 0;
    assert.equal(BUD.resolveTierPricing(s, 'strong').cachedPrice, 0);
    assert.equal(BUD.resolveTierPricing(s, 'strong').outPrice, 10);

    // estimateCost & estimateCall badges
    assert.equal(BUD.estimateCost('app-ai', { inTok: 1_000_000, outTok: 500_000, cachedTok: 200_000 }, s), 0);
    const estFree = IDX.estimateCall('app-ai', { inTok: 1000, outCap: 500 });
    assert.equal(estFree.cost, 0);
    assert.equal(estFree.isFree, true);
    assert.ok(estFree.badge.includes('(≈$0)'), estFree.badge);

    const estCode = IDX.estimateCall('apps', { inTok: 1_000_000, outCap: 100_000 });
    assert.ok(Math.abs(estCode.cost - 7) < 1e-9); // 1*5 + 0.1*20 = 7
    assert.equal(estCode.isFree, false);
    assert.ok(estCode.badge.includes('≈$7.00'));

    // tierOverride reflected in estimateCall
    const estCodeOnFast = IDX.estimateCall('apps', { inTok: 1000, outCap: 500, tierOverride: 'fast' });
    assert.equal(estCodeOnFast.tier, 'fast');
    assert.equal(estCodeOnFast.cost, 0);
    assert.equal(estCodeOnFast.isFree, true);

    // Usage ledger tracks byTier (including overridden calls & legacy byKind)
    BUD.recordUsage(m, { kind: 'watcher', tier: 'fast', inTok: 1_000_000, outTok: 500_000, cachedTok: 300_000, source: 'actual', isBackground: true });
    BUD.recordUsage(m, { kind: 'apps', tier: 'coding', inTok: 1_000_000, outTok: 100_000, cachedTok: 500_000, source: 'actual' });
    // 0.5*5 + 0.5*1 + 0.1*20 = 2.5 + 0.5 + 2 = 5.0
    BUD.recordUsage(m, { kind: 'apps', tier: 'fast', inTok: 500_000, outTok: 200_000, source: 'actual' }); // $0 via override
    BUD.recordUsage(m, { kind: 'pictures', images: 2, countCall: false }); // $0.10
    assert.ok(Math.abs(BUD.calcUsageCost(m.usage, s) - 5.10) < 1e-9);
    assert.ok(Math.abs(IDX.usageText().cost - 5.10) < 1e-9);

    // buildBudgetModel includes app-subscribed newsletters and app-created events/rules with maxTokens
    s.ai.auto = false;
    s.watcher.mode = 'off';
    s.feeds.schedule.news.mode = 'off';
    m.appCadence = [
        { id: 'nl1', kind: 'newsletter', label: 'Harbor Dispatch', space: 'mail', enabled: true, every: 3, tokens: 900, maxTokens: 350, source: { appId: 'x-radio', owner: 'alice' } },
        { id: 'nl2', kind: 'newsletter', label: 'Paused Digest', space: 'mail', enabled: true, paused: true, every: 4, maxTokens: 250, source: { appId: 'x-radio', owner: 'bob' } },
    ];
    m.events = [EV.newEvent({ id: 'ev1', name: 'Broadcast', enabled: true, mode: 'surprise', tokens: 1200, maxTokens: 450, source: { appId: 'x-radio', owner: 'alice' } })];
    m.rules = [RU.newRule({ id: 'ru1', name: 'Ping', enabled: true, maxTokens: 300, source: { appId: 'x-radio', owner: 'alice' }, then: { action: 'social', prompt: 'post' } })];
    s.ai.tokensByKind.cadence = 1500; // hard maxTokens must still cap nl1 to 350
    const bm = IDX.budgetModel();
    const nlRow = bm.rows.find(r => r.key === 'cadence:nl1');
    assert.ok(nlRow);
    assert.equal(nlRow.outCap, 350);
    assert.equal(nlRow.sourceAppId, 'x-radio');
    assert.equal(nlRow.isSubscription, true);
    assert.equal(nlRow.cost, 0); // cadence is on free fast tier
    assert.equal(bm.rows.find(r => r.key === 'cadence:nl2'), undefined, 'paused newsletter excluded from active rows');
    assert.equal(bm.rows.find(r => r.key === 'events').outCap, 450);
    assert.equal(bm.rows.find(r => r.key === 'events').appCount, 1);
    assert.equal(bm.rows.find(r => r.key === 'rules').outCap, 300);
    assert.equal(bm.appAutomations.length, 4);
    assert.ok(Math.abs(bm.usage.cost - 5.10) < 1e-9);
});

test('P4B.1: 429 backoff, Retry-After cap, fallback profile/tier, cycle prevention, abort, and secret stripping', async () => {
    const { m, s } = resetSt();
    const mk429 = (extra = {}) => Object.assign(new Error('HTTP 429 Too Many Requests'), { status: 429 }, extra);

    // 1. Retry-After parsing and capping
    assert.equal(AI.parseRetryAfterMs(mk429({ headers: { 'Retry-After': '2' } })), 2000);
    assert.equal(AI.parseRetryAfterMs(mk429({ headers: { 'retry-after': '9999' } })), AI.MAX_RETRY_AFTER_MS);
    assert.equal(AI.parseRetryAfterMs(mk429({ retryAfterMs: 150 })), 150);
    assert.equal(AI.isRateLimitError(Object.assign(new Error('429'), { name: 'AbortError' })), false);

    // 2. Bounded retry (retry429: 99 clamped to 3) + exponential backoff + Retry-After
    s.ai.tiers.fast = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://fast.example/v1', customModel: 'f1', customKey: 'k1',
        retry429: 99, backoffMs: 100,
    });
    const delays = [];
    let calls = 0;
    stCtx.ChatCompletionService.processRequest = async () => {
        calls++;
        if (calls === 1) throw mk429({ headers: { 'Retry-After': '0.5' } });
        if (calls === 2) throw mk429();
        if (calls === 3) throw mk429({ headers: { 'Retry-After': '120' } });
        return { choices: [{ message: { content: 'recovered' }, finish_reason: 'stop' }] };
    };
    const rec = await AI.callPhoneAI({ system: 's', user: 'u' }, s, {
        kind: 'search',
        maxRetryAfterMs: 5000,
        sleep: async ms => { delays.push(ms); },
    });
    assert.equal(rec.text, 'recovered');
    assert.equal(calls, 4); // 1 initial + 3 retries (clamped)
    assert.equal(rec.rateLimitRetries, 3);
    assert.deepEqual(delays, [500, 200, 5000]);

    // 3. Fallback profile -> fallback tier + cycle prevention + prompt re-trim on fallback
    s.ai.tiers.coding = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://code.example/v1', customModel: 'c1', customKey: 'sk-code-secret-999999',
        retry429: 0, fallbackProfileId: 'fb-prof', fallbackTier: 'fast', maxPromptChars: 50000,
    });
    s.ai.tiers.fast = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://fast.example/v1', customModel: 'f1', customKey: 'k1',
        retry429: 0, fallbackTier: 'coding', maxPromptChars: 200, // cycle back to coding!
    });
    const hitOrder = [];
    let fastUserLen = 0;
    stCtx.ChatCompletionService.processRequest = async payload => {
        hitOrder.push('custom:' + payload.model);
        if (payload.model === 'f1') {
            fastUserLen = payload.messages[1].content.length;
            return { choices: [{ message: { content: 'from-fast' }, finish_reason: 'stop' }] };
        }
        throw mk429();
    };
    stCtx.ConnectionManagerRequestService.sendRequest = async pid => {
        hitOrder.push('profile:' + pid);
        throw mk429();
    };
    const fb = await AI.callPhoneAI({ system: 'sys', user: 'X'.repeat(1000) }, s, { kind: 'apps', sleep: async () => {} });
    assert.equal(fb.text, 'from-fast');
    assert.equal(fb.tier, 'fast');
    assert.equal(fb.fallbackUsed, true);
    assert.deepEqual(hitOrder, ['custom:c1', 'profile:fb-prof', 'custom:f1']);
    assert.deepEqual(fb.fallbackChain, ['profile:fb-prof', 'fast']);
    assert.ok(fastUserLen + 3 <= 200, `expected fallback prompt trimmed, got ${fastUserLen}`);

    // Full cycle where every endpoint 429s terminates cleanly without repeating
    hitOrder.length = 0;
    stCtx.ChatCompletionService.processRequest = async payload => { hitOrder.push('custom:' + payload.model); throw mk429(); };
    await assert.rejects(() => AI.callPhoneAI({ system: 's', user: 'u' }, s, { kind: 'apps', sleep: async () => {} }), /429/);
    assert.deepEqual(hitOrder, ['custom:c1', 'profile:fb-prof', 'custom:f1']);

    // 4. AbortSignal & isStale (chatEpoch) stop backoff immediately
    s.ai.tiers.fast.retry429 = 3;
    s.ai.tiers.fast.backoffMs = 5000;
    s.ai.tiers.fast.fallbackTier = '';
    const ac = new AbortController();
    let abortCalls = 0;
    stCtx.ChatCompletionService.processRequest = async () => { abortCalls++; throw mk429(); };
    const pAbort = AI.callPhoneAI({ system: 's', user: 'u' }, s, { kind: 'search', signal: ac.signal });
    setTimeout(() => ac.abort(), 15);
    await assert.rejects(pAbort, err => err && err.name === 'AbortError');
    assert.equal(abortCalls, 1);

    let stale = false;
    let staleCalls = 0;
    stCtx.ChatCompletionService.processRequest = async () => { staleCalls++; throw mk429(); };
    await assert.rejects(
        () => AI.callPhoneAI({ system: 's', user: 'u' }, s, {
            kind: 'search',
            isStale: () => stale,
            sleep: async () => { stale = true; },
        }),
        err => err && err.chatChanged === true,
    );
    assert.equal(staleCalls, 1);

    // 5. Secret stripping / blocking / redaction for ai.tiers.coding.*
    const stripped = IDX.stripSettingsSecrets({
        ai: { tiers: { coding: { customKey: 'sk-secret', apiKey: 'ak-secret', customUrl: 'https://priv.example/v1', customModel: 'keep-me', inPrice: 0 } } },
    });
    assert.deepEqual(stripped.ai.tiers.coding, { customModel: 'keep-me', inPrice: 0 });
    IDX.ovSet(['ai', 'tiers', 'coding', 'customKey'], 'sk-evil');
    IDX.ovSet(['ai', 'tiers', 'coding', 'customUrl'], 'https://evil.example/v1');
    IDX.ovSet(['ai', 'tiers', 'coding', 'apiKey'], 'ak-evil');
    assert.equal(IDX.S().ai.tiers.coding.customKey, 'sk-code-secret-999999');
    assert.equal(IDX.S().ai.tiers.coding.customUrl, 'https://code.example/v1');
    assert.equal(m.settingsOverride?.ai?.tiers?.coding?.customKey, undefined);
    const redacted = AI.redactSecrets('Failed at https://code.example/v1 with sk-code-secret-999999', IDX.S());
    assert.ok(!redacted.includes('code.example'));
    assert.ok(!redacted.includes('sk-code-secret-999999'));
});

/* ---------------- 2. src/app-patch.js ---------------- */

test('P4B.1: parseAppReply concatenates repeated PATCH headers, supports APPEND/INSERT, and enforces strict patch mode', () => {
    const reply = [
        '===PATCH JS===',
        sr('const a = 1;', 'const a = 2;'),
        '===PATCH JS===',
        sr('const b = 3;', 'const b = 4;'),
        `${LT} INSERT AFTER`,
        'const b = 4;',
        EQ,
        'const c = 5;',
        `${GT} INSERT`,
        '===APPEND JS===',
        'function end() { return c; }',
        '===INSERT JS AT LINE 1===',
        '// header',
        '===PATCH HTML===',
        sr('<h1>Old</h1>', '<h1>New</h1>'),
        '===PATCH HTML===',
        `${LT} INSERT BEFORE`,
        '<h1>New</h1>',
        EQ,
        '<span>Hi</span>',
        `${GT} INSERT`,
        '===END===',
    ].join('\n');

    const parsed = AP.parseAppReply(reply, { mode: 'patch', base: { html: '<h1>Old</h1>', css: '', js: 'const a = 1;\nconst b = 3;' } });
    assert.equal(parsed.ok, true);
    assert.equal(parsed.complete, true);
    assert.equal(parsed.patches.js.length, 5);
    assert.equal(parsed.patches.html.length, 2);

    const jsRes = AP.applySectionPatches('const a = 1;\nconst b = 3;', parsed.patches.js, { section: 'js' });
    assert.equal(jsRes.ok, true);
    assert.equal(jsRes.text, '// header\nconst a = 2;\nconst b = 4;\nconst c = 5;\nfunction end() { return c; }');

    const htmlRes = AP.applySectionPatches('<h1>Old</h1>', parsed.patches.html, { section: 'html' });
    assert.equal(htmlRes.ok, true);
    assert.equal(htmlRes.text, '<span>Hi</span>\n<h1>New</h1>');

    // Strict patch rejects full rewrite of non-empty section, allows previously-empty section
    const fullReply = '===CSS===\n.x { color: red; }\n===JS===\nconst x = 9;\n===END===';
    const strict = AP.parseAppReply(fullReply, { mode: 'patch', base: { html: '<p>a</p>', css: '', js: 'const x = 1;' } });
    assert.equal(strict.ok, false);
    assert.equal(strict.strictViolation, true);
    assert.deepEqual(strict.rejectedFullSections, ['js']);
    assert.equal(strict.js, undefined);
    assert.equal(strict.css, '.x { color: red; }');
    assert.deepEqual(strict.allowedEmptySections, ['css']);

    // Rewrite mode and allowFullSection accept full section
    const rw = AP.parseAppReply(fullReply, { mode: 'rewrite', base: { html: '<p>a</p>', css: '', js: 'const x = 1;' } });
    assert.equal(rw.ok, true);
    assert.equal(rw.js, 'const x = 9;');
    const ov = AP.parseAppReply(fullReply, { mode: 'patch', allowFullSection: true, base: { html: '<p>a</p>', css: '', js: 'const x = 1;' } });
    assert.equal(ov.ok, true);
    assert.equal(ov.js, 'const x = 9;');
});

test('P4B.1: applySectionPatches ambiguity rejection, line anchors, indent tolerance, and atomic rollback', () => {
    const dup = [
        'function a() {',
        '  return 1;',
        '}',
        'function b() {',
        '  return 1;',
        '}',
    ].join('\n');

    // Ambiguous exact multi-match rejected
    const amb = AP.applySectionPatches(dup, [{ search: '  return 1;', replace: '  return 2;' }], { section: 'js' });
    assert.equal(amb.ok, false);
    assert.equal(amb.text, dup);
    assert.equal(amb.applied, 0);
    assert.equal(amb.failed[0].reason, 'ambiguous');
    assert.deepEqual(amb.failed[0].matchLines, [2, 5]);

    // Line-anchor disambiguation (@L5, SEARCH:5-6, @@ line 5 @@)
    for (const block of [
        sr('  return 1;', '  return 2;', '@L5'),
        sr('  return 1;', '  return 2;', ':5-6'),
        `@@ line 5 @@\n${sr('  return 1;', '  return 2;')}`,
    ]) {
        const hunks = AP.parsePatches(block);
        const r = AP.applySectionPatches(dup, hunks, { section: 'js' });
        assert.equal(r.ok, true);
        assert.equal(r.text, 'function a() {\n  return 1;\n}\nfunction b() {\n  return 2;\n}');
    }

    // Line-anchor offset tracking after an earlier multi-line expansion
    const shifted = AP.applySectionPatches(dup, [
        { op: 'replace', search: 'function a() {', replace: 'function a() {\n  const x = 0;\n  const y = 0;' },
        { op: 'replace', search: '  return 1;', replace: '  return 99;', lineStart: 5, lineEnd: 5 },
    ]);
    assert.equal(shifted.ok, true);
    assert.ok(shifted.text.includes('function b() {\n  return 99;\n}'));
    assert.ok(shifted.text.includes('  const y = 0;\n  return 1;'));

    // Exact full-line indentation disambiguates 2-space vs 4-space
    const nested = 'function a() {\n  return 1;\n}\nfunction b() {\n  if (ok) {\n    return 1;\n  }\n}';
    const byIndent = AP.applySectionPatches(nested, [{ search: '  return 1;', replace: '  return 7;' }]);
    assert.equal(byIndent.ok, true);
    assert.ok(byIndent.text.includes('function a() {\n  return 7;\n}'));
    assert.ok(byIndent.text.includes('    return 1;'));

    // Indentation-tolerant match re-indents replacement cleanly to target base indent
    const indented = 'function wrap() {\n    if (ready) {\n        const v = 1;\n        return v;\n    }\n}';
    const tol = AP.applySectionPatches(indented, [{
        search: 'const v = 1;\nreturn v;',
        replace: 'const v = 2;\nif (v > 0) {\n  return v;\n}',
    }]);
    assert.equal(tol.ok, true);
    assert.ok(tol.text.includes('        const v = 2;\n        if (v > 0) {\n          return v;\n        }'), tol.text);

    // Indentation-tolerant ambiguous multi-match is also rejected
    const dupBlock = 'function a() {\n    const x = 1;\n    return x;\n}\nfunction b() {\n    const x = 1;\n    return x;\n}';
    const tolAmb = AP.applySectionPatches(dupBlock, [{ search: 'const x = 1;\nreturn x;', replace: 'return 2;' }]);
    assert.equal(tolAmb.ok, false);
    assert.equal(tolAmb.failed[0].reason, 'ambiguous');
    assert.equal(tolAmb.text, dupBlock);

    // Atomic rollback when hunk 0 matches and hunk 1 fails
    const src = 'const a = 1;\nconst b = 2;';
    const partial = AP.applySectionPatches(src, [
        { search: 'const a = 1;', replace: 'const a = 10;' },
        { search: 'const missing = 999;', replace: 'const missing = 0;' },
    ]);
    assert.equal(partial.ok, false);
    assert.equal(partial.text, src);
    assert.equal(partial.applied, 0);
    assert.deepEqual(partial.succeededIndices, [0]);
    assert.equal(partial.failed[0].reason, 'not-found');
    assert.ok(partial.failed[0].nearLines.includes('const'));

    // Out-of-range INSERT AT LINE rejected atomically
    const oor = AP.applySectionPatches(src, [{ op: 'insert-at', line: 50, content: '// nope' }]);
    assert.equal(oor.ok, false);
    assert.equal(oor.failed[0].reason, 'line-out-of-range');
    assert.equal(oor.text, src);
});

test('P4B.1: validateAppCode (incl. CSP fallback & breakouts), scanAppWarnings, and atomic applyAppReply', () => {
    // Valid code (void tags, comments, SVG self-close, script/style interiors, never executes JS)
    globalThis.__p4bExecuted = false;
    const good = AP.validateAppCode({
        html: '<div title="a > b"><!-- <div> --><img src="data:,"><br><input><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg><script>if (a < b) {}</script><style>.x{content:"<div>"}</style></div>',
        css: '/* { unclosed in comment */ .a { content: "}"; color: red; }',
        js: 'globalThis.__p4bExecuted = true; const s = "<\\/script>"; // trailing comment',
    });
    assert.equal(good.ok, true, JSON.stringify(good.errors));
    assert.equal(good.jsCheckSkipped, false);
    assert.equal(globalThis.__p4bExecuted, false, 'validateAppCode must never execute JS');
    delete globalThis.__p4bExecuted;

    // Invalid JS / HTML / CSS
    assert.equal(AP.validateAppCode({ js: 'function f( {' }).ok, false);
    assert.equal(AP.validateAppCode({ html: '<div><span></div>' }).ok, false);
    assert.equal(AP.validateAppCode({ html: '<div><p>hi</p>' }).ok, false);
    assert.equal(AP.validateAppCode({ css: '.a { color: red;' }).ok, false);
    assert.equal(AP.validateAppCode({ css: '/* unclosed' }).ok, false);
    assert.equal(AP.validateAppCode({ css: '.a { content: "oops\n}' }).ok, false);

    // CSP EvalError fallback
    const blockedCtor = function () { throw new EvalError('Refused to evaluate a string as JavaScript'); };
    const cspOk = AP.validateAppCode({ js: 'const r = /["{]/; const t = `hi ${1 + 2}`; function ok() { return [r, t]; }' }, { functionCtor: blockedCtor });
    assert.equal(cspOk.jsCheckSkipped, true);
    assert.equal(cspOk.ok, true);
    const cspBad = AP.validateAppCode({ js: 'function bad() { const x = [1, 2; }' }, { functionCtor: blockedCtor });
    assert.equal(cspBad.jsCheckSkipped, true);
    assert.equal(cspBad.ok, false);

    // Breakout detection in JS, CSS, and HTML
    const bJs = AP.validateAppCode({ js: 'const x = "</script><script>alert(1)</script>";' });
    assert.equal(bJs.ok, false);
    assert.ok(bJs.breakouts.some(b => b.section === 'js'));
    const bCss = AP.validateAppCode({ css: '.a { color: red; }</style><script>x()</script>' });
    assert.equal(bCss.ok, false);
    assert.ok(bCss.breakouts.some(b => b.section === 'css'));
    const bHtml = AP.validateAppCode({ html: '<div>ok</div></script>' });
    assert.equal(bHtml.ok, false);
    assert.ok(bHtml.breakouts.some(b => b.section === 'html'));

    // Atomic applyAppReply rolls back `text` across all sections when JS fails validation
    const base = { html: '<p>old</p>', css: '.a{}', js: 'const x = 1;' };
    const badParsed = AP.parseAppReply(
        `===PATCH HTML===\n${sr('<p>old</p>', '<p>new</p>')}\n===PATCH JS===\n${sr('const x = 1;', 'const x = (;')}\n===END===`,
        { mode: 'patch', base },
    );
    const applied = AP.applyAppReply(base, badParsed, { mode: 'patch' });
    assert.equal(applied.ok, false);
    assert.deepEqual(applied.text, base);
    assert.equal(applied.validation.ok, false);

    // scanAppWarnings flags suspicious APIs, ignores SVG xmlns
    const warns = AP.scanAppWarnings({
        html: '<svg xmlns="http://www.w3.org/2000/svg"></svg><a href="javascript:void(0)">x</a><img src="https://evil.example/a.png">',
        css: '@import "https://evil.example/x.css";',
        js: [
            'top.postMessage({}, "*");',
            'parent.postMessage({}, "*");',
            'eval("1");',
            'new Function("return 1");',
            'fetch("https://api.example/x");',
            'new XMLHttpRequest();',
            'new WebSocket("wss://x");',
            'document.cookie;',
            'localStorage.getItem("a");',
            'import("./x.js");',
        ].join('\n'),
    });
    const codes = new Set(warns.map(w => w.code));
    for (const c of ['top-postmessage', 'parent-postmessage', 'eval', 'new-function', 'fetch', 'xhr', 'websocket', 'cookie', 'local-storage', 'dynamic-import', 'css-import', 'external-url', 'javascript-url']) {
        assert.ok(codes.has(c), `missing warning code ${c}`);
    }
    const cleanSvg = AP.scanAppWarnings({ html: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>', css: '.a{color:red}', js: 'PHX.save({ n: 1 });' });
    assert.equal(cleanSvg.length, 0);
});

test('P4B.1: summarizeStateShape, outlineSection, buildEditPrompt, buildRetryPrompt, computeAppDiff, and prompts.js', () => {
    const bigState = { items: Array.from({ length: 100 }, (_, i) => ({ id: i, title: 'A'.repeat(120) })), count: 42, active: true };
    const shape = AP.summarizeStateShape(bigState, 200);
    assert.ok(shape.length <= 200);
    assert.ok(shape.includes('Array(100)'));
    assert.ok(shape.includes('num(42)'));
    assert.ok(!shape.includes('A'.repeat(50)));

    const hOut = AP.outlineSection('html', '<div id="root" class="phx-app main" data-tab="home"><button id="go">Go</button></div>');
    assert.ok(hOut.includes('#root') && hOut.includes('.phx-app') && hOut.includes('data-tab') && hOut.includes('1 lines'));
    const cOut = AP.outlineSection('css', ':root { --glow: #fff; }\n.card { padding: 4px; }\n@keyframes pulse { 0% { opacity: 1; } }');
    assert.ok(cOut.includes('--glow') && cOut.includes('.card') && cOut.includes('pulse'));
    const jOut = AP.outlineSection('js', 'const STORE = {};\nfunction draw() { PHX.save(STORE); }\nconst init = () => {};\nel.addEventListener("click", draw);');
    assert.ok(jOut.includes('draw') && jOut.includes('init') && jOut.includes('STORE') && jOut.includes('click') && jOut.includes('save'));

    // buildEditPrompt defaults: includeStory=false, includeOwner=false, section scoping, numbered, errorContext
    const app = {
        label: 'Radio', icon: '📻', color: '#f59e0b', about: 'FM',
        html: '<div id="secret-html-body">FULL_HTML_SENTINEL</div>',
        css: '.full-css-sentinel { color: red; }',
        js: 'const a = 1;\nconst b = 2;\nconst c = 3;',
    };
    const ep = AP.buildEditPrompt({
        app, request: 'Fix b', sections: ['js'], state: bigState,
        storyText: 'STORY_SENTINEL', ownerText: 'OWNER_SENTINEL',
        numbered: true, errorContext: { section: 'js', line: 2, message: 'ReferenceError: nope' },
    });
    assert.ok(!ep.includes('STORY_SENTINEL'));
    assert.ok(!ep.includes('OWNER_SENTINEL'));
    assert.ok(!ep.includes('FULL_HTML_SENTINEL'));
    assert.ok(ep.includes('#secret-html-body'));
    assert.ok(ep.includes('outline only'));
    assert.ok(ep.includes('2| const b = 2;'));
    assert.ok(ep.includes('ReferenceError: nope'));
    assert.ok(!ep.includes('Write the changed sections now.'));

    const epWithCtx = AP.buildEditPrompt({
        app, request: 'Add lore', includeStory: true, includeOwner: true,
        storyText: 'STORY_SENTINEL', ownerText: 'OWNER_SENTINEL',
    });
    assert.ok(epWithCtx.includes('STORY_SENTINEL') && epWithCtx.includes('OWNER_SENTINEL'));

    // prompts.js checks
    assert.ok(!P.APP_USER.includes('Write the JSON now.'));
    assert.ok(P.APP_USER.includes('===META==='));
    assert.ok(!P.APP_EDIT_SYSTEM.includes('Write the changed sections now.'));
    assert.ok(!P.APP_EDIT_SYSTEM.includes('Only when a section changes almost completely'));
    assert.ok(P.APP_EDIT_SYSTEM.includes(`${LT} SEARCH @L12`));
    assert.ok(P.APP_REWRITE_SYSTEM.includes('===HTML==='));
    assert.ok(P.WORLD_DESIGN_SYSTEM.includes('surfaceMode'));
    assert.ok(P.APP_BLUEPRINT_SYSTEM.includes('stateShape'));

    // computeAppDiff normal + huge file (fast, bounded, no O(N^2) hang)
    const d = AP.computeAppDiff({ html: 'a\nb\nc', css: '', js: 'x' }, { html: 'a\nB\nB2\nc', css: '', js: 'x' });
    assert.equal(d.added, 2);
    assert.equal(d.removed, 1);
    assert.equal(d.summary, '+2 / -1');
    assert.equal(d.sections.js.changed, false);
    assert.ok(d.text.includes('-b') && d.text.includes('+B'));

    const hugeA = Array.from({ length: 5000 }, (_, i) => `const a${i} = ${i};`).join('\n');
    const hugeB = Array.from({ length: 5000 }, (_, i) => `const b${i} = ${i};`).join('\n');
    const t0 = Date.now();
    const hd = AP.computeAppDiff({ js: hugeA }, { js: hugeB });
    assert.ok(Date.now() - t0 < 500, 'huge diff must stay fast');
    assert.equal(hd.sections.js.truncated, true);
    assert.equal(hd.added, 5000);
    assert.equal(hd.removed, 5000);
});

test('P4B.1: revision history (10-cap, revert + undo, delete/orphan cleanup) and export/import package safety', () => {
    const { m } = resetSt();
    const key = seedCustomApp(m, 'radio');

    // Push 12 manual saves -> capped to MAX_APP_REVISIONS (10)
    for (let i = 1; i <= 12; i++) {
        const r = IDX.saveAppCode(key, { js: `const v = ${i};` }, { label: `rev ${i}` });
        assert.equal(r.ok, true);
    }
    const hist = IDX.getAppHistory(key);
    assert.equal(hist.length, AP.MAX_APP_REVISIONS);
    assert.equal(hist[0].label, 'rev 12'); // newest first
    assert.equal(hist[hist.length - 1].label, 'rev 3');

    // saveAppCode rejects breakout even with allowInvalid
    assert.equal(IDX.saveAppCode(key, { js: 'const s = "</script>";' }, { allowInvalid: true }).ok, false);
    assert.equal(IDX.saveAppCode(key, { js: 'const s = (;' }).ok, false);
    assert.equal(m.appProfiles[key].js, 'const v = 12;');

    // Revert to rev 5, then undo revert using undoRevision
    const target = hist.find(r => r.label === 'rev 5');
    const revRes = IDX.revertAppRevision(key, target.id);
    assert.equal(revRes.ok, true);
    assert.equal(m.appProfiles[key].js, 'const v = 5;');
    assert.equal(m.phones.alice.apps[0].js, 'const v = 5;');
    assert.ok(revRes.undoRevision && revRes.undoRevision.mode === 'pre-revert');
    assert.equal(IDX.getAppHistory(key).length, AP.MAX_APP_REVISIONS);

    const undoRes = IDX.revertAppRevision(key, revRes.undoRevision.id);
    assert.equal(undoRes.ok, true);
    assert.equal(m.appProfiles[key].js, 'const v = 12;');

    // Export strips secrets, private kit orders/scores, and resets permissions to ask/off
    m.appProfiles['x-shop'] = {
        id: 'shop', label: 'Dock Shop', icon: '🛍️', color: '#10b981', source: 'custom', kit: 'shop',
        levers: { currency: '₵', customKey: 'sk-leak', activeIds: 'alice' },
        data: { catalog: [{ id: 'tea', name: 'Tea', price: 4 }], orders: [{ by: 'alice', total: 4, secret: 'private' }] },
        permissions: { schedule: 'allow', ai: 'off' },
        capabilities: ['schedule', 'ai'],
    };
    m.phones.alice.appState[key] = { lastFreq: 101.1, apiKey: 'sk-state-leak' };
    const shopPkg = IDX.exportApp('x-shop');
    assert.equal(shopPkg.schema, 'phonesim-app/v1');
    assert.deepEqual(shopPkg.data.orders, []);
    assert.equal(shopPkg.data.catalog.length, 1);
    assert.equal(shopPkg.levers.customKey, undefined);
    assert.equal(shopPkg.levers.activeIds, '');
    assert.deepEqual(shopPkg.permissions, { schedule: 'ask', ai: 'off' });
    assert.equal(IDX.exportApp('x-shop', { includeData: true }).data.orders.length, 1);
    assert.equal(IDX.exportApp(key).state, undefined);
    const withSt = IDX.exportApp(key, { includeState: true, ownerId: 'alice' });
    assert.deepEqual(withSt.state, { lastFreq: 101.1 });

    // Import validation: prototype keys, oversized, bad schema, breakout
    for (const bad of ['__proto__', 'constructor', 'prototype']) {
        const raw = `{"schema":"phonesim-app/v1","meta":{"id":"evil","label":"Evil"},"html":"<p>x</p>","data":{"${bad}":{"polluted":true}}}`;
        const pr = AP.parseAppPackage(raw);
        assert.equal(pr.ok, false, `must reject ${bad}`);
        assert.match(pr.error, /forbidden key/i);
        assert.equal(({}).polluted, undefined);
    }
    assert.equal(AP.parseAppPackage(JSON.stringify({ schema: 'phonesim-app/v1', meta: { id: 'big' }, html: 'x'.repeat(2048) }), { maxBytes: 1024 }).ok, false);
    assert.equal(AP.parseAppPackage({ schema: 'wrong/v0', meta: { id: 'a' }, html: '<p>x</p>' }).ok, false);
    assert.equal(AP.parseAppPackage({ schema: 'phonesim-app/v1', meta: { id: 'a' }, html: '<p>x</p>', js: 'const s="</script>";' }).ok, false);

    // Import forces all permissions to ask/off (even allow/true and even on overwrite) + detects capabilities + avoids clobbering
    const untrusted = JSON.stringify({
        schema: 'phonesim-app/v1',
        meta: { id: 'radio', label: 'Radio Copy', icon: '📡', color: '#0ea5e9', about: 'Imported' },
        vibe: 'crisp signal',
        html: '<div class="phx-app">Hi</div>',
        css: '.x { color: #fff; }',
        js: 'PHX.ai.ask({ prompt: "hi" }); fetch("https://example.com");',
        capabilities: ['schedule', 'lore'],
        permissions: { schedule: 'allow', lore: 'off', ai: true, web: 'always' },
    });
    const insp = IDX.inspectAppImport(untrusted);
    assert.equal(insp.ok, true);
    assert.equal(insp.exists, true);
    assert.ok(insp.summary.detectedCapabilities.includes('ai'));
    assert.deepEqual(insp.summary.downgradedPermissions.sort(), ['ai', 'schedule', 'web']);
    assert.ok(insp.warnings.some(w => w.code === 'fetch'));
    for (const v of Object.values(insp.permissions)) assert.ok(v === 'ask' || v === 'off');
    assert.equal(insp.permissions.lore, 'off');

    const imp1 = IDX.importApp(untrusted, { installOn: ['bob'] });
    assert.equal(imp1.ok, true);
    assert.equal(imp1.id, 'x-radio2'); // slug-safe collision suffix
    assert.ok(IDX.appProfiles().some(p => p.id === 'x-radio2' && p.installedOn.includes('bob')));
    assert.equal(IDX.getAppHistory('x-radio2').length, 1);

    // Overwrite resets existing 'allow' permission back to 'ask'
    const impOv = IDX.importApp(untrusted, { overwrite: true });
    assert.equal(impOv.ok, true);
    assert.equal(impOv.id, 'x-radio');
    assert.equal(m.appProfiles['x-radio'].permissions.schedule, 'ask');
    assert.equal(m.appProfiles['x-radio'].permissions.ai, 'ask');
    assert.equal(m.appProfiles['x-radio'].permissions.lore, 'off');

    // deleteApp cleans phones, profile, skin, and history; refuses built-in
    m.appSkins = { 'x-radio': { label: 'Skinned' } };
    assert.equal(IDX.deleteApp('news'), false);
    assert.equal(IDX.deleteApp('x-radio'), true);
    assert.equal(m.appProfiles['x-radio'], undefined);
    assert.equal(m.appSkins['x-radio'], undefined);
    assert.equal(m.appHistory['x-radio'], undefined);
    assert.equal(m.phones.alice.apps.some(a => a.id === 'radio'), false);

    // deleteChar prunes orphaned phone-only app history
    m.phones.bob.apps.push({ id: 'bobonly', label: 'Solo', html: '<p>s</p>' });
    AP.pushAppRevision(m, 'x-bobonly', { label: 'v1', html: '<p>s</p>' });
    IDX.state.memory.deleteChar('bob');
    assert.equal(m.appHistory['x-bobonly'], undefined);
    assert.ok(m.appHistory['x-radio2'], 'profile-backed app history is kept');
});

/* ---------------- 3. editApp preview, applyAppDraft, targeted retry, chatEpoch ---------------- */

test('P4B.1: editApp preview/applyAppDraft, single targeted retry (no 2nd retry), budget gate, and chatEpoch guard', async () => {
    const { m, s } = resetSt();
    const key = seedCustomApp(m, 'radio');
    const origJs = m.appProfiles[key].js;
    const origHtml = m.appProfiles[key].html;

    // 1. preview: true does NOT mutate app, phones, history, or undo stack; uses app-edit kind & default cap 3000
    const seenCalls = [];
    stCtx.generateRaw = async ({ prompt, systemPrompt, responseLength }) => {
        seenCalls.push({ prompt, systemPrompt, responseLength });
        return [
            '===META===',
            '{"permissions":{"ai":"allow"}}',
            '===PATCH JS===',
            sr('const freq = 98.5;', 'const freq = 104.7;\nconst ask = () => PHX.ai.ask({ prompt: "dj" });'),
            '===END===',
        ].join('\n');
    };
    const prev = await IDX.editApp(key, 'Switch to 104.7 and add DJ ask', { preview: true });
    assert.equal(prev.ok, true, prev.error);
    assert.equal(prev.retried, false);
    assert.equal(prev.stats.added, 2);
    assert.equal(prev.stats.removed, 1);
    assert.equal(seenCalls.length, 1);
    assert.equal(seenCalls[0].responseLength, 3000);
    assert.equal(m.callLog[m.callLog.length - 1].kind, 'app-edit');
    assert.equal(m.callLog[m.callLog.length - 1].tier, 'coding');
    assert.equal(m.appProfiles[key].js, origJs, 'preview must not mutate profile');
    assert.equal(m.phones.alice.apps[0].js, origJs, 'preview must not mutate phone copy');
    assert.equal(IDX.getAppHistory(key).length, 0, 'preview must not push history');
    assert.equal(IDX.state.undo.length, 0, 'preview must not push undo snapshot');

    // applyAppDraft commits atomically, preserves existing 'allow', forces new 'ai' to 'ask', records baseline + edit
    const applied = IDX.applyAppDraft(key, prev.draft);
    assert.equal(applied.ok, true);
    assert.ok(m.appProfiles[key].js.includes('104.7'));
    assert.ok(m.phones.alice.apps[0].js.includes('104.7'));
    assert.equal(m.appProfiles[key].permissions.schedule, 'allow');
    assert.equal(m.appProfiles[key].permissions.ai, 'ask');
    assert.equal(IDX.getAppHistory(key).length, 2); // baseline + patch

    // 2. Single targeted retry on missed hunk succeeds and merges with succeeded hunk
    let step = 0;
    const retryPrompts = [];
    stCtx.generateRaw = async ({ prompt }) => {
        step++;
        retryPrompts.push(prompt);
        if (step === 1) {
            return [
                '===PATCH HTML===',
                sr('<h1>Pirate FM</h1>', '<h1>Pirate FM 2</h1>'),
                '===PATCH JS===',
                sr('return 999.9;', 'return 91.3;'), // missed hunk
                '===END===',
            ].join('\n');
        }
        return [
            '===PATCH JS===',
            sr('  return 88.1;', '  return 91.3;'),
            '===END===',
        ].join('\n');
    };
    const rOk = await IDX.editApp(key, 'Rename header and change reset freq');
    assert.equal(rOk.ok, true, rOk.error);
    assert.equal(rOk.retried, true);
    assert.equal(rOk.retryReason, 'hunk');
    assert.equal(step, 2);
    assert.ok(retryPrompts[1].includes('return 999.9;'));
    assert.ok(retryPrompts[0].includes('data-view="main"'));
    assert.ok(retryPrompts[1].includes('return 91.3;'), 'retry prompt includes intended REPLACE');
    assert.ok(!retryPrompts[1].includes('data-view="main"') && !retryPrompts[1].includes('<h1>Pirate FM</h1>') && !retryPrompts[1].includes('<h1>Pirate FM 2</h1>'), 'retry prompt contains only failed hunk');
    assert.ok(m.appProfiles[key].html.includes('Pirate FM 2'));
    assert.ok(m.appProfiles[key].js.includes('return 91.3;'));

    // 3. Failed retry does NOT trigger a 2nd retry and leaves app untouched (atomic)
    const snapHtml = m.appProfiles[key].html;
    const snapJs = m.appProfiles[key].js;
    let failCalls = 0;
    stCtx.generateRaw = async () => {
        failCalls++;
        return `===PATCH HTML===\n${sr('<h1>Pirate FM 2</h1>', '<h1>BROKEN</h1>')}\n===PATCH JS===\n${sr('NO_SUCH_LINE', 'x')}\n===END===`;
    };
    const rFail = await IDX.editApp(key, 'Will fail twice');
    assert.equal(rFail.ok, false);
    assert.equal(rFail.retried, true);
    assert.equal(failCalls, 2, 'must never run a 2nd retry');
    assert.equal(m.appProfiles[key].html, snapHtml);
    assert.equal(m.appProfiles[key].js, snapJs);

    // 4. Empty retry reply must NOT silently commit only the first-attempt succeeded hunk
    let emptyStep = 0;
    stCtx.generateRaw = async () => {
        emptyStep++;
        if (emptyStep === 1) {
            return `===PATCH HTML===\n${sr('<h1>Pirate FM 2</h1>', '<h1>HALF</h1>')}\n===PATCH JS===\n${sr('NO_SUCH_LINE', 'x')}\n===END===`;
        }
        return '===END===';
    };
    const rEmpty = await IDX.editApp(key, 'Empty retry');
    assert.equal(rEmpty.ok, false);
    assert.equal(rEmpty.retried, true);
    assert.equal(m.appProfiles[key].html, snapHtml);

    // 5. Validation-only retry fixes JS syntax error
    let valStep = 0;
    stCtx.generateRaw = async () => {
        valStep++;
        if (valStep === 1) return `===PATCH JS===\n${sr('  return 91.3;', '  return (91.3;')}\n===END===`;
        return `===PATCH JS===\n${sr('  return (91.3;', '  return 92.5;')}\n===END===`;
    };
    const rVal = await IDX.editApp(key, 'Change reset to 92.5');
    assert.equal(rVal.ok, true, rVal.error);
    assert.equal(rVal.retried, true);
    assert.equal(rVal.retryReason, 'validation');
    assert.ok(m.appProfiles[key].js.includes('return 92.5;'));

    // 6. Budget-gated retry skips when over perMessage ceiling
    s.budget.perMessage = 100;
    s.budget.retryInBudget = true;
    s.budget.overflow = 'defer';
    let budCalls = 0;
    stCtx.generateRaw = async () => { budCalls++; return `===PATCH JS===\n${sr('NOPE', 'x')}\n===END===`; };
    const rBud = await IDX.editApp(key, 'Over budget retry');
    assert.equal(rBud.ok, false);
    assert.equal(rBud.retried, false);
    assert.equal(rBud.retrySkipped, 'budget');
    assert.equal(budCalls, 1);
    s.budget.perMessage = 0;

    // 7. Strict patch rejects full-section rewrite; mode: 'rewrite' allows it
    stCtx.generateRaw = async () => '===HTML===\n<div>Rewritten</div>\n===END===';
    const rStrict = await IDX.editApp(key, 'Overhaul', { allowRetry: false });
    assert.equal(rStrict.ok, false);
    assert.deepEqual(rStrict.rejectedFullSections, ['html']);
    const rRw = await IDX.editApp(key, 'Overhaul', { mode: 'rewrite' });
    assert.equal(rRw.ok, true, rRw.error);
    assert.equal(m.appProfiles[key].html, '<div>Rewritten</div>');

    // 8. chatEpoch guard & profileIdOverride
    let usedProf = '';
    stCtx.ConnectionManagerRequestService.sendRequest = async pid => {
        usedProf = pid;
        IDX.state.chatEpoch++;
        return { content: `===PATCH HTML===\n${sr('<div>Rewritten</div>', '<div>Stale</div>')}\n===END===` };
    };
    const rStale = await IDX.editApp(key, 'Stale edit', { profileIdOverride: 'coder-prof' });
    assert.equal(usedProf, 'coder-prof');
    assert.equal(rStale.ok, false);
    assert.equal(rStale.aborted, true);
    assert.equal(m.appProfiles[key].html, '<div>Rewritten</div>');
    assert.notEqual(origHtml, m.appProfiles[key].html);

    // editAppAI boolean compatibility
    stCtx.generateRaw = async () => `===PATCH HTML===\n${sr('<div>Rewritten</div>', '<div>Compat</div>')}\n===END===`;
    assert.equal(await IDX.editAppAI(key, 'Compat edit'), true);
    assert.equal(m.appProfiles[key].html, '<div>Compat</div>');
});

/* ---------------- 4. World Design Brief, blueprintApp, unified createApp/buildAppFor ---------------- */

test('P4B.1: world-design normalization, CSS injection blocking, contrastInk, tokens, and prompt compactness', () => {
    // Zero external URLs in FONT_STACKS and TEXTURES
    for (const stack of Object.values(WD.FONT_STACKS)) {
        assert.ok(!/https?:|url\(|@import/i.test(stack), stack);
    }
    for (const tex of Object.values(WD.TEXTURES)) {
        assert.ok(!/https?:|url\(|@import/i.test(tex.image), tex.image);
    }

    // Injection blocking & contrastInk
    const dirty = WD.normalizeWorldDesign({
        era: '1920s </style><script>alert(1)</script>',
        motif: 'brass @import url(https://evil.example/a.css) telegraph',
        surfaceMode: 'frosted',
        palette: {
            bg: '#111111; } body { background: url(https://evil.example) }',
            accent: '#fde047', // bright yellow -> dark ink
            accentInk: '',
            border: 'expression(alert(1))',
        },
        fonts: { heading: 'serif', body: 'url(https://evil.example)', mono: 'constructor' },
        shape: { radius: '999px', borderWidth: '2px', elevation: 'crisp', texture: 'scanlines' },
        idioms: { tld: 'arc', currency: '₵' },
        avoid: 'neon purple; </style>holograms, neon purple',
    });
    assert.equal(dirty.v, 1);
    assert.equal(dirty.palette.bg, WD.DEFAULT_WORLD_DESIGN.palette.bg);
    assert.equal(dirty.palette.border, WD.DEFAULT_WORLD_DESIGN.palette.border);
    assert.equal(dirty.palette.accent, '#fde047');
    assert.equal(dirty.palette.accentInk, UIH.contrastInk('#fde047', { backdrop: dirty.palette.bg }));
    assert.equal(dirty.palette.accentInk, '#111827');
    assert.equal(dirty.fonts.heading, 'serif');
    assert.equal(dirty.fonts.body, 'humanist');
    assert.equal(dirty.fonts.mono, 'mono');
    assert.equal(dirty.shape.radius, 28);
    assert.equal(dirty.shape.borderWidth, 2);
    assert.equal(dirty.shape.elevation, 'crisp');
    assert.equal(dirty.shape.texture, 'scanlines');
    assert.equal(dirty.idioms.tld, '.arc');
    assert.deepEqual(dirty.avoid, ['neon purple', 'holograms']);
    assert.ok(!/url\(|@import|<\/style|<script/i.test(JSON.stringify(dirty)));

    const css = WD.worldDesignCss(dirty, { appAccent: '#0f172a' });
    assert.ok(!/url\(|@import|<\/style|<script|https?:/i.test(css));
    for (const tok of ['--phx-bg:', '--phx-surface:', '--phx-accent:#0f172a', '--phx-accent-ink:#fafdff', '--qx-bg:', '--qx-card:', '--qx-fg:', '--qx-accent:#0f172a', '--qx-line:']) {
        assert.ok(css.includes(tok), `missing token ${tok}`);
    }
    for (const cls of ['.phx-app', '.phx-head', '.phx-tabs', '.phx-tab', '.phx-card', '.phx-btn', '.phx-btn--ghost', '.phx-input', '.phx-badge', '.phx-list', '.phx-row', '.phx-muted', '.phx-empty']) {
        assert.ok(css.includes(cls), `missing class ${cls}`);
    }
    assert.ok(css.includes('backdrop-filter:blur(10px)'));
    assert.equal(AP.validateAppCode({ css }).ok, true);

    // Compact prompt (~150-250 tokens)
    const prompt = WD.worldDesignPrompt(dirty, { vibe: 'sterile hospital portal' });
    const estTok = BUD.tokGuess(prompt);
    assert.ok(estTok >= 120 && estTok <= 280, `expected compact ~150-250 tok, got ${estTok}`);
    assert.ok(prompt.includes('sterile hospital portal'));
    assert.ok(prompt.includes('--phx-') && prompt.includes('.phx-card'));
});

test('P4B.1: generateWorldDesign (spoiler-safe + chatEpoch), saveWorldDesign, blueprintApp, and unified createApp/buildAppFor', async () => {
    const { m } = resetSt();
    const sheet = IDX.worldSheet();
    sheet.sections.setting.text = 'Rainy 1990s coastal port with amber CRT kiosks';
    sheet.sections.factions.text = 'SECRET_HIDDEN_FACTION_XYZ';
    sheet.sections.factions.hidden = true;
    sheet.sections.offlimits.text = 'OFFLIMITS_TWIST_999';
    sheet.sources.lore = ['worldbook'];
    m.cast.phantom = {
        id: 'phantom', name: 'The Phantom', kind: 'mystery',
        mystery: { hideFromMe: true, revealed: false, linkedTo: 'bob', truth: 'The Phantom is secretly running the sunken observatory vault.' },
    };
    m.loreMap = {
        'worldbook::1': { knowers: ['public'], source: 'world' },
        'worldbook::2': { knowers: ['alice'], source: 'world' },
    };
    stCtx.loadWorldInfo = async () => ({
        entries: {
            1: { uid: 1, comment: 'Harbor', content: 'Salt-stained ferry terminals and brass clocks.' },
            2: { uid: 2, comment: 'Private', content: 'PRIVATE_LORE_ENTRY_777' },
            3: { uid: 3, comment: 'Leak', content: 'The Phantom is secretly running the sunken observatory vault.' },
        },
    });
    stCtx.getCharacterCardFields = () => ({
        scenario: 'Foggy harbor town.\nThe Phantom is secretly running the sunken observatory vault.',
        creatorNotes: 'CREATOR_NOTE_SECRET',
    });

    let wdPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => {
        wdPrompt = prompt;
        return JSON.stringify({
            era: '1990s', techLevel: 'early pagers and CRT terminals', motif: 'amber maritime terminal',
            surfaceMode: 'dark',
            palette: { bg: '#12100c', surface: '#1d1913', surface2: '#282219', ink: '#f5ead6', muted: '#a89a82', accent: '#f59e0b', border: '#3d3325', danger: '#dc2626', ok: '#16a34a' },
            fonts: { heading: 'mono', body: 'humanist', mono: 'mono' },
            shape: { radius: 4, borderWidth: 1, elevation: 'flat', texture: 'scanlines' },
            idioms: { currency: 'MK', units: 'metric', dateFormat: 'DD.MM.YY', tld: '.port', brandRegister: 'municipal utility', microcopyTone: 'terse, clipped' },
            avoid: ['glossy gradients'],
        });
    };
    const wd = await IDX.generateWorldDesign({ note: 'keep it weathered' });
    assert.ok(wd);
    assert.equal(wd.source, 'ai');
    assert.equal(wd.era, '1990s');
    assert.equal(wd.palette.accentInk, '#111827');
    assert.ok(wdPrompt.includes('amber CRT kiosks'));
    assert.ok(wdPrompt.includes('Salt-stained ferry terminals'));
    assert.ok(!wdPrompt.includes('SECRET_HIDDEN_FACTION_XYZ'));
    assert.ok(!wdPrompt.includes('OFFLIMITS_TWIST_999'));
    assert.ok(!wdPrompt.includes('PRIVATE_LORE_ENTRY_777'));
    assert.ok(!wdPrompt.includes('sunken observatory vault'));
    assert.ok(!wdPrompt.includes('CREATOR_NOTE_SECRET'));
    assert.equal(m.callLog[m.callLog.length - 1].kind, 'world');

    // Generated output containing hideFromMe spoiler is rejected and not saved
    stCtx.generateRaw = async () => JSON.stringify({ motif: 'The Phantom is secretly running the sunken observatory vault.' });
    assert.equal(await IDX.generateWorldDesign(), null);
    assert.equal(IDX.getWorldDesign().motif, 'amber maritime terminal');

    // chatEpoch guard on generateWorldDesign
    stCtx.generateRaw = async () => { IDX.state.chatEpoch++; return JSON.stringify({ motif: 'Stale' }); };
    assert.equal(await IDX.generateWorldDesign(), null);
    assert.equal(IDX.getWorldDesign().motif, 'amber maritime terminal');

    // saveWorldDesign partial patch & buildStory exposure
    const savedWd = IDX.saveWorldDesign({ shape: { radius: 6 } });
    assert.equal(savedWd.source, 'user');
    assert.equal(savedWd.shape.radius, 6);
    assert.equal(savedWd.era, '1990s');
    assert.equal(IDX.buildStory().worldDesign.shape.radius, 6);

    // blueprintApp runs on suggest tier (standard) and returns editable blueprint + ask/off permissions
    stCtx.generateRaw = async () => JSON.stringify({
        label: 'TideLog', icon: '🌊', color: '#0ea5e9', vibe: 'weathered dock ledger',
        summary: 'Tracks ferry tides and shifts.', screens: ['Tides', 'Shifts'],
        features: ['Log tide', 'Book shift'], stateShape: { entries: 'array' },
        capabilities: ['schedule', 'notify'], designNotes: 'Tabular mono numbers.',
    });
    const bpRes = await IDX.blueprintApp({ request: 'Ferry tide tracker', vibe: 'weathered dock ledger', ownerId: 'alice' });
    assert.equal(bpRes.ok, true);
    assert.equal(bpRes.blueprint.label, 'TideLog');
    assert.deepEqual(bpRes.permissions, { schedule: 'ask', notify: 'ask' });
    assert.equal(m.callLog[m.callLog.length - 1].kind, 'suggest');

    // Unified createApp with vibe + blueprint + worldDesign + initial revision + permissions never 'allow'
    let buildPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => {
        buildPrompt = prompt;
        return [
            '===META===',
            '{"id":"tide-log","label":"TideLog","icon":"🌊","color":"#0ea5e9","about":"Tides","capabilities":["schedule"],"permissions":{"schedule":"allow","ai":"allow"}}',
            '===HTML===',
            '<div class="phx-app"><div class="phx-head"><h1>TideLog</h1></div></div>',
            '===CSS===',
            '.tide { font-family: var(--phx-font-mono); }',
            '===JS===',
            'function book() { PHX.schedule({ title: "Shift", inDays: 1 }); }',
            '===END===',
        ].join('\n');
    };
    const createdKey = await IDX.createApp({
        request: 'Build it', installOn: ['alice'], vibe: 'weathered dock ledger', blueprint: bpRes.blueprint,
    });
    assert.equal(createdKey, 'x-tidelog');
    assert.ok(buildPrompt.includes('amber maritime terminal'));
    assert.ok(buildPrompt.includes('APPROVED BLUEPRINT'));
    assert.ok(buildPrompt.includes('weathered dock ledger'));
    assert.ok(!buildPrompt.includes('SECRET_HIDDEN_FACTION_XYZ'));
    assert.equal(m.appProfiles['x-tidelog'].vibe, 'weathered dock ledger');
    assert.deepEqual(m.appProfiles['x-tidelog'].permissions, { schedule: 'ask', ai: 'ask', notify: 'ask' });
    assert.equal(IDX.getAppHistory('x-tidelog').length, 1);
    assert.equal(IDX.getAppHistory('x-tidelog')[0].mode, 'create');

    // Unified buildAppFor preserves undefined return, installs on phone, creates profile + history, queues story
    stCtx.generateRaw = async () => [
        '===META===',
        '{"id":"beacon","label":"Beacon","icon":"🔦","about":"Signal tool","permissions":{"notify":"allow"}}',
        '===HTML===',
        '<div class="phx-app">Beacon</div>',
        '===CSS===',
        '',
        '===JS===',
        'PHX.notify("ping");',
        '===END===',
    ].join('\n');
    const qBefore = m.queue.length;
    const ret = await IDX.buildAppFor('alice', 'Signal tool', { vibe: 'emergency brass', openOnPhone: false });
    assert.equal(ret, undefined);
    assert.ok(m.phones.alice.apps.some(a => a.id === 'beacon'));
    assert.equal(m.appProfiles['x-beacon'].vibe, 'emergency brass');
    assert.equal(m.appProfiles['x-beacon'].permissions.notify, 'ask');
    assert.equal(IDX.getAppHistory('x-beacon').length, 1);
    assert.equal(m.queue.length, qBefore + 1);
});

/* ---------------- 5. appProfiles unification, canFill, fillApp guard, memory migration ---------------- */

test('P4B.1: appProfiles includes chats/contacts/settings, merges skins, canFill & fillApp guard, and memory migration', async () => {
    const { m, s } = resetSt();
    seedCustomApp(m, 'radio');
    m.appProfiles['x-board'] = { id: 'board', label: 'Board', source: 'custom', kit: 'forum', data: { boards: [] } };

    const list = IDX.appProfiles();
    const byId = Object.fromEntries(list.map(a => [a.id, a]));
    assert.ok(byId.chats && byId.chats.isSystem === true);
    assert.ok(byId.contacts && byId.contacts.isSystem === true);
    assert.ok(byId.phxsettings && byId.phxsettings.kind === 'settings' && byId.phxsettings.isSystem === true);
    assert.equal(byId.phxplot, undefined, 'plot stays excluded');
    assert.equal(list.filter(a => a.kind === 'settings').length, 1, 'no duplicate settings');
    assert.equal(list.filter(a => a.kind === 'camera').length, 1, 'no duplicate camera');

    // Custom library with its own settings app does not duplicate phxsettings
    s.library = 'custom';
    s.customLibrary = { apps: [{ id: 'settings', label: 'Prefs', icon: '⚙️', color: '#555555', type: 'settings' }, { id: 'news', label: 'News', icon: '📰', color: '#f00', type: 'news' }] };
    assert.equal(IDX.appProfiles().filter(a => a.kind === 'settings').length, 1);
    assert.equal(IDX.appProfiles().find(a => a.kind === 'settings').id, 'settings');
    s.library = 'default';
    s.customLibrary = null;

    // m.appSkins merges without shadowing saveAppProfile (built-in, system, and x-*)
    m.appSkins = {
        chats: { label: 'Wire', icon: '⚡' },
        phxsettings: { label: 'Sys', icon: '🛠️' },
        'x-radio': { label: 'Old Skin', icon: '🎯', color: '#112233' },
    };
    assert.equal(IDX.appProfiles().find(a => a.id === 'chats').label, 'Wire');
    assert.equal(IDX.appProfiles().find(a => a.id === 'phxsettings').label, 'Sys');
    assert.equal(IDX.appProfiles().find(a => a.id === 'x-radio').label, 'Old Skin');

    IDX.saveAppProfile('chats', { label: 'Comms', canFill: true }); // canFill cannot be spoofed
    IDX.saveAppProfile('phxsettings', { label: 'Deck' });
    IDX.saveAppProfile('x-radio', { label: 'New Radio' });
    assert.equal(IDX.appProfiles().find(a => a.id === 'chats').label, 'Comms');
    assert.equal(IDX.appProfiles().find(a => a.id === 'chats').canFill, false);
    assert.equal(IDX.appProfiles().find(a => a.id === 'phxsettings').label, 'Deck');
    const xr = IDX.appProfiles().find(a => a.id === 'x-radio');
    assert.equal(xr.label, 'New Radio');
    assert.equal(xr.icon, '🎯');

    IDX.resetAppSkins();
    assert.equal(m.appSkins.chats, undefined);
    assert.equal(m.appSkins.phxsettings, undefined);
    assert.deepEqual(m.appSkins['x-radio'], { label: 'New Radio', icon: '🎯', color: '#112233' });

    // canFill flags & fillApp guard (zero AI calls for non-fillable)
    const fresh = Object.fromEntries(IDX.appProfiles().map(a => [a.id, a]));
    for (const id of ['camera', 'weather', 'phone', 'chats', 'contacts', 'phxsettings', 'gallery', 'x-radio']) {
        assert.equal(fresh[id].canFill, false, `${id} must have canFill=false`);
    }
    assert.equal(IDX.canFillApp({ id: 'photos', kind: 'photos', source: 'library' }), false);
    assert.equal(IDX.canFillApp({ id: 'phxplot', kind: 'plot', source: 'library' }), false);
    for (const id of ['news', 'jobs', 'social', 'browser', 'work', 'notes', 'mail', 'forum', 'x-board']) {
        assert.equal(fresh[id].canFill, true, `${id} must have canFill=true`);
    }
    let fillCalls = 0;
    stCtx.generateRaw = async () => { fillCalls++; return '{}'; };
    for (const id of ['camera', 'weather', 'phone', 'chats', 'contacts', 'phxsettings', 'gallery', 'x-radio']) {
        assert.equal(await IDX.fillApp(id), false, `fillApp(${id}) must return false`);
    }
    assert.equal(fillCalls, 0);

    // migrateImportedMemory clears stale appHistory/worldDesign when absent from legacy save
    m.appHistory = { 'x-radio': [{ id: 'r1', at: 1, label: 'old', mode: 'create', html: '<p>1</p>', css: '', js: '', meta: {}, stats: { added: 1, removed: 0 } }] };
    m.worldDesign = WD.buildWorldDesign({ era: 'stale-era' }, { source: 'user' });
    assert.equal(IDX.migrateImportedMemory({ version: 2, chatId: 'legacy-1', cast: {} }, m), true);
    assert.deepEqual(m.appHistory, {});
    assert.equal(m.worldDesign, null);

    // migrateImportedMemory normalizes present appHistory (caps to 10) and worldDesign
    const many = Array.from({ length: 15 }, (_, i) => ({ id: `r${i}`, at: i + 1, label: `v${i}`, html: `<p>${i}</p>` }));
    assert.equal(IDX.migrateImportedMemory({
        version: 2,
        appHistory: { 'x-a': many },
        worldDesign: { era: '2080', palette: { accent: '#ffffff' } },
    }, m), true);
    assert.equal(m.appHistory['x-a'].length, AP.MAX_APP_REVISIONS);
    assert.equal(m.worldDesign.era, '2080');
    assert.equal(m.worldDesign.palette.accentInk, '#111827');

    // PhoneMemory.open() migrates legacy save cleanly and idempotently
    const pm = new MEM.PhoneMemory();
    setFetch(async () => ({
        ok: true, status: 200,
        json: async () => ({ version: 2, chatId: 'chat-legacy', appHistory: { 'x-a': many }, worldDesign: { era: '1890', palette: { bg: 'url(x)' } } }),
    }));
    const loaded = await pm.open('chat-legacy');
    assert.equal(loaded.appHistory['x-a'].length, AP.MAX_APP_REVISIONS);
    assert.equal(loaded.worldDesign.era, '1890');
    assert.equal(loaded.worldDesign.palette.bg, WD.DEFAULT_WORLD_DESIGN.palette.bg);
    const savedOnce = JSON.parse(JSON.stringify(loaded));
    setFetch(async () => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(savedOnce)) }));
    const loadedTwice = await pm.open('chat-legacy');
    assert.deepEqual(loadedTwice.appHistory, savedOnce.appHistory);
    assert.deepEqual(loadedTwice.worldDesign, savedOnce.worldDesign);
});

/* ---------------- 6. Phase 4B-1 review fix regressions ---------------- */

test('P4B.1-fix H1/H2: partialBase retry alignment, buildRetryPrompt, no-hunks, and retry coverage guards', async () => {
    const { m } = resetSt();
    const dupJs = [
        'function a() {',
        '  return 1;',
        '}',
        'function b() {',
        '  return 1;',
        '}',
        'function c() {',
        '  return 1;',
        '}',
    ].join('\n');
    const key = seedCustomApp(m, 'dup', { css: '', js: dupJs });

    // H1: expanding hunk 0 shifts lines +3 (return 1 at 5, 8, 11); retry @L8 must hit b(), not double-shift to c() (11).
    // Also preserves allowed empty-section CSS from attempt 1 in partialBase.
    let step = 0;
    let seenRetry = '';
    stCtx.generateRaw = async ({ prompt }) => {
        step++;
        if (step === 1) {
            return [
                '===CSS===',
                '.ok { color: green; }',
                '===PATCH JS===',
                sr('function a() {', 'function a() {\n  const x = 1;\n  const y = 2;\n  const z = 3;'),
                sr('  return 1;', '  return 42;'),
                '===END===',
            ].join('\n');
        }
        seenRetry = prompt;
        return `===PATCH JS===\n${sr('  return 1;', '  return 42;', '@L8')}\n===END===`;
    };
    const rH1 = await IDX.editApp(key, 'Expand a and change b');
    assert.equal(rH1.ok, true, rH1.error);
    assert.equal(rH1.retried, true);
    assert.ok(seenRetry.includes('lines 5, 8, 11'), seenRetry);
    assert.ok(seenRetry.includes('[replace]') && seenRetry.includes('return 42;'));
    assert.ok(m.appProfiles[key].js.includes('function b() {\n  return 42;\n}'), m.appProfiles[key].js);
    assert.ok(m.appProfiles[key].js.includes('function c() {\n  return 1;\n}'), m.appProfiles[key].js);
    assert.equal(m.appProfiles[key].css, '.ok { color: green; }');

    // H1: not-found, line-out-of-range, and earlier failed hunk followed by later expanding hunk use post-edit cur
    const nf = AP.applySectionPatches('const a = 1;\nconst b = 2;', [
        { op: 'replace', search: 'const a = 1;', replace: 'const a = 1;\nconst mid = 99;' },
        { op: 'replace', search: 'const b = 999;', replace: 'const b = 3;' },
        { op: 'insert-at', line: 99, content: '// tail' },
    ], { section: 'js' });
    assert.equal(nf.ok, false);
    assert.equal(nf.text, 'const a = 1;\nconst b = 2;');
    assert.ok(nf.failed[0].nearLines.includes('const mid = 99;'));
    assert.equal(nf.failed[0].replace, 'const b = 3;');
    assert.ok(nf.failed[1].nearLines.includes('const mid = 99;'));
    assert.equal(nf.failed[1].content, '// tail');

    const laterExpand = AP.applySectionPatches(dupJs, [
        { op: 'replace', search: '  return 1;', replace: '  return 7;' },
        { op: 'replace', search: 'function a() {', replace: 'function a() {\n  const pad = 0;' },
    ], { section: 'js' });
    assert.equal(laterExpand.ok, false);
    assert.deepEqual(laterExpand.failed[0].matchLines, [3, 6, 9]);
    assert.ok(laterExpand.failed[0].nearLines.includes('const pad = 0;'));

    // H2: buildRetryPrompt direct test (op, intended replace/content, bounded sections for rejected/malformed)
    const rp = AP.buildRetryPrompt({
        request: 'Fix layout',
        rejectedFullSections: ['html'],
        malformed: [{ section: 'css', reason: 'no-hunks', message: 'No hunks found' }],
        failed: [
            { section: 'js', op: 'insert-after', reason: 'not-found', message: 'missing', search: 'foo()', content: 'bar()', lineHint: 1 },
            { section: 'js', op: 'replace', reason: 'not-found', message: 'missing', search: 'old()', replace: '', lineHint: 1 },
        ],
        sections: { html: '<div>' + 'x'.repeat(4000) + '</div>', css: '.box { padding: 4px; }', js: 'function foo() {}' },
    });
    assert.ok(rp.includes('CURRENT HTML') && rp.includes('section truncated'));
    assert.ok(rp.includes('CURRENT CSS') && rp.includes('.box { padding: 4px; }'));
    assert.ok(rp.includes('[insert-after]') && rp.includes('Intended CONTENT:\nbar()'));
    assert.ok(rp.includes('(empty — delete matched lines)'));

    // H2: non-empty ===PATCH JS=== with 0 hunks emits no-hunks malformed
    const noHunks = AP.parseAppReply('===PATCH JS===\njust replace line 1 please\n===END===', { mode: 'patch', base: { html: '', css: '', js: 'const a = 1;' } });
    assert.equal(noHunks.ok, false);
    assert.equal(noHunks.malformed[0].reason, 'no-hunks');
    assert.equal(noHunks.malformed[0].section, 'js');

    // H2: 2 failed hunks in same section, retry returns only 1 -> rejected (no half-apply)
    const snapJs = m.appProfiles[key].js;
    let s2 = 0;
    stCtx.generateRaw = async () => {
        s2++;
        if (s2 === 1) return `===PATCH JS===\n${sr('MISS_1', 'a')}\n${sr('MISS_2', 'b')}\n===END===`;
        return `===PATCH JS===\n${sr('  return 42;', '  return 43;')}\n===END===`;
    };
    const rHalf = await IDX.editApp(key, 'Two changes');
    assert.equal(rHalf.ok, false);
    assert.equal(rHalf.retried, true);
    assert.equal(m.appProfiles[key].js, snapJs);

    // H2: >8 failed hunks skips auto-retry
    let manyCalls = 0;
    stCtx.generateRaw = async () => {
        manyCalls++;
        const blocks = Array.from({ length: 9 }, (_, i) => sr(`MISS_${i}`, `FIX_${i}`)).join('\n');
        return `===PATCH JS===\n${blocks}\n===END===`;
    };
    const rMany = await IDX.editApp(key, 'Nine misses');
    assert.equal(rMany.ok, false);
    assert.equal(rMany.retried, false);
    assert.equal(rMany.retrySkipped, 'too-many-failures');
    assert.equal(manyCalls, 1);

    // H2: rejectedFullSections skips auto-retry and returns canRewrite: true
    let rejCalls = 0;
    stCtx.generateRaw = async () => { rejCalls++; return '===HTML===\n<div>Whole</div>\n===END==='; };
    const rRej = await IDX.editApp(key, 'Rewrite attempt');
    assert.equal(rRej.ok, false);
    assert.equal(rRej.retried, false);
    assert.equal(rRej.retrySkipped, 'full-section');
    assert.equal(rRej.canRewrite, true);
    assert.equal(rejCalls, 1);

    // H2: malformed patch retry gets bounded CURRENT JS and succeeds when fixed
    let mStep = 0;
    let mPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => {
        mStep++;
        if (mStep === 1) return '===PATCH JS===\nnot a valid hunk\n===END===';
        mPrompt = prompt;
        return `===PATCH JS===\n${sr('  return 42;', '  return 44;')}\n===END===`;
    };
    const rMal = await IDX.editApp(key, 'Fix malformed');
    assert.equal(rMal.ok, true, rMal.error);
    assert.ok(mPrompt.includes('CURRENT JS') && mPrompt.includes('return 42;'));
    assert.ok(m.appProfiles[key].js.includes('return 44;'));
});

test('P4B.1-fix H3/M10/M11/L4/L7: O(N) caps, patch anchors, HTML5 tags, JS lexer, warnings, and Myers diff', () => {
    const blockedCtor = function () { throw new EvalError('CSP'); };

    // H3: pathological inputs stay fast with capped errors, truncated snippets, and preserved breakouts
    const t0 = Date.now();
    const cssBad = AP.validateAppCode({ css: '}'.repeat(250_000) });
    assert.equal(cssBad.ok, false);
    assert.ok(cssBad.errors.length <= 10);
    assert.ok(cssBad.errors[0].snippet.length < 300);

    const htmlBad = AP.validateAppCode({ html: '</a>'.repeat(60_000) + '</script>' });
    assert.equal(htmlBad.ok, false);
    assert.equal(htmlBad.breakouts.length, 1);
    assert.ok(htmlBad.errors.filter(e => e.kind === 'balance').length <= 10);
    assert.ok(htmlBad.errors[0].snippet.length < 300);

    const htmlDeep = AP.validateAppCode({ html: '<div>'.repeat(30_000) + '</a>'.repeat(30_000) });
    assert.equal(htmlDeep.ok, false);
    assert.ok(htmlDeep.errors.length <= 10);

    const jsBad = AP.validateAppCode({ js: '{'.repeat(250_000) }, { functionCtor: blockedCtor });
    assert.equal(jsBad.ok, false);
    assert.ok(jsBad.errors.length <= 5);
    assert.ok(jsBad.errors[0].snippet.length < 300);

    const manyMatches = AP.applySectionPatches('x\n'.repeat(50_000), [{ search: 'x', replace: 'y' }], { section: 'js' });
    assert.equal(manyMatches.ok, false);
    assert.equal(manyMatches.failed[0].matchCount, 50_000);
    assert.ok(manyMatches.failed[0].message.length < 250);
    assert.ok(manyMatches.failed[0].message.includes('more)'));

    const bigIns = AP.applySectionPatches('a\nb', [{ op: 'insert-at', line: 2, content: 'z\n'.repeat(150_000).trimEnd() }]);
    assert.equal(bigIns.ok, true);
    assert.ok(Date.now() - t0 < 3000, `pathological checks took too long: ${Date.now() - t0}ms`);

    // M10: unclosed hunk breaks on next header, negative delta clamped, insert-after uses endLine, anchor beats indent
    const pb = AP.parsePatchBlocks(`${LT} SEARCH\na\n${EQ}\nb\n${sr('c', 'd')}`);
    assert.equal(pb.malformed.length, 1);
    assert.equal(pb.malformed[0].reason, 'unclosed-hunk');
    assert.equal(pb.hunks.length, 1);
    assert.equal(pb.hunks[0].search, 'c');

    const negSrc = 'l1\nl2\nl3\nl4\nl5\nl6\nl7';
    const negRes = AP.applySectionPatches(negSrc, [
        { op: 'replace', search: 'l2\nl3\nl4\nl5\nl6', replace: 'X' },
        { op: 'insert-at', line: 4, content: 'INS' }, // clamped to line 2, not 4 - 4 = 0
    ]);
    assert.equal(negRes.ok, true, JSON.stringify(negRes.failed));
    assert.equal(negRes.text, 'l1\nINS\nX\nl7');

    const iaSrc = 'function f() {\n  const a = 1;\n  return a;\n}\nconst z = 1;';
    const iaRes = AP.applySectionPatches(iaSrc, [
        { op: 'insert-after', search: 'function f() {\n  const a = 1;\n  return a;\n}', content: '// after1\n// after2' },
        { op: 'insert-at', line: 3, content: '  // inside' }, // line 3 <= endLine 4, must NOT shift by +2
    ]);
    assert.equal(iaRes.ok, true);
    assert.ok(iaRes.text.includes('  const a = 1;\n  // inside\n  return a;'), iaRes.text);

    const ancSrc = [
        '  const v = 1;',
        '  return v;',
        '// pad',
        '// pad',
        '// pad',
        '// pad',
        '    const v = 1;',
        '    return v;',
    ].join('\n');
    const ancRes = AP.applySectionPatches(ancSrc, [
        { op: 'replace', search: '  const  v = 1;\n  return v;', replace: '  const v = 9;\n  return v;', lineStart: 7, lineEnd: 8 },
    ]);
    assert.equal(ancRes.ok, true);
    assert.ok(ancRes.text.startsWith('  const v = 1;'));
    assert.ok(ancRes.text.includes('    const v = 9;'));

    // Exact match: strictly closer non-fullLine candidate beats farther fullLine candidate
    const exAnc = AP.applySectionPatches('  x = 1;\n//\n//\n//\n//\n    x = 1;', [
        { op: 'replace', search: '  x = 1;', replace: '  x = 2;', lineStart: 5, lineEnd: 5 },
    ]);
    assert.equal(exAnc.ok, true);
    assert.ok(exAnc.text.startsWith('  x = 1;'));
    assert.ok(exAnc.text.endsWith('    x = 2;'));

    // Nit: ===INSERT AFTER JS=== with inner block markers, and empty SEARCH with @LN anchor
    const insRel = AP.parseAppReply(`===INSERT AFTER JS===\n${LT} INSERT AFTER\nconst a = 1;\n${EQ}\nconst b = 2;\n${GT} INSERT\n===END===`, { mode: 'patch', base: { js: 'const a = 1;' } });
    assert.equal(insRel.ok, true);
    assert.equal(insRel.patches.js[0].search, 'const a = 1;');
    assert.equal(insRel.patches.js[0].content, 'const b = 2;');
    const emptyAnc = AP.applySectionPatches('const a = 1;', [{ op: 'replace', search: '', replace: 'x', lineStart: 1 }]);
    assert.equal(emptyAnc.ok, false);
    assert.equal(emptyAnc.failed[0].reason, 'empty-anchor');

    // M11: non-void self-closing tags rejected in HTML, allowed in svg/math
    for (const bad of ['<script/>', '<style/>', '<textarea/>', '<div/>']) {
        assert.equal(AP.validateAppCode({ html: bad }).ok, false, `${bad} must not self-close`);
    }
    assert.equal(AP.validateAppCode({ html: '<svg><path d="M0 0"/></svg><math><mi/></math>' }).ok, true);

    // L7: checkJsBalance regex edge cases, top-level return, HTML5 optional closing tags, err.lineNumber, scanAppWarnings
    assert.equal(AP.validateAppCode({ js: 'function f(a, obj, x) { const y = a++ / 2; const z = obj.in / 2; if (x) /["{]/.test("a"); return y + z; }' }, { functionCtor: blockedCtor }).ok, true);
    assert.equal(AP.validateAppCode({ js: 'const r = /abc\\\nconst x = 1;' }, { functionCtor: blockedCtor }).ok, false);
    assert.equal(AP.validateAppCode({ js: 'const r = /unclosed' }, { functionCtor: blockedCtor }).ok, false);
    for (const badRet of ['return 1;', 'if (ok) return;', 'if (ok) { return 2; }', 'try { x(); } catch { return; }']) {
        const vr = AP.validateAppCode({ js: badRet });
        assert.equal(vr.ok, false, `must reject top-level return: ${badRet}`);
        assert.match(vr.errors[0].message, /top-level return/i);
    }
    assert.equal(AP.validateAppCode({ js: 'function f() { return 1; }\nconst g = () => { return 2; };\nconst o = { return: 3, if(x) { return x; } };\nconst v = o.return;\n// return 9\nconst s = "return 9";' }).ok, true);
    assert.equal(AP.validateAppCode({
        html: '<div><p>one<p>two<ul><li>a<li>b</ul><select><option>1<option>2</select><table><tr><th>h1<th>h2<tr><td>1<td>2</table><dl><dt>k<dd>v</dl></div>',
    }).ok, true);
    const ffCtor = function () { const e = new SyntaxError('bad'); e.stack = 'Function:5:1'; e.lineNumber = 5; throw e; };
    const ffRes = AP.validateAppCode({ js: 'a\nb\nc\nd\ne' }, { functionCtor: ffCtor });
    assert.equal(ffRes.errors[0].line, 3);

    const ws = AP.scanAppWarnings({
        html: '<div>x</div></script></script></style>',
        js: 'Function("1"); top?.postMessage(1, "*"); parent?.postMessage(1, "*"); new EventSource("/s"); navigator.sendBeacon("/b", "x");',
    });
    const wCodes = new Set(ws.map(w => w.code));
    for (const c of ['new-function', 'top-postmessage', 'parent-postmessage', 'eventsource', 'send-beacon', 'breakout-script', 'breakout-style']) {
        assert.ok(wCodes.has(c), `missing warning ${c}`);
    }
    const bs = ws.filter(w => w.code === 'breakout-script' && w.section === 'html');
    assert.equal(bs.length, 1);
    assert.equal(bs[0].count, 2);

    // L4: 500-line diff with 2 edits uses Myers fast path; >80 pure-insert adds omitted marker + top-level truncated
    const lines500 = Array.from({ length: 500 }, (_, i) => `const line${i} = ${i};`);
    const lines500b = lines500.slice();
    lines500b[0] = 'const line0 = "changed";';
    lines500b[499] = 'const line499 = "changed";';
    const d500 = AP.computeAppDiff({ js: lines500.join('\n') }, { js: lines500b.join('\n') });
    assert.equal(d500.added, 2);
    assert.equal(d500.removed, 2);
    assert.equal(d500.truncated, false);
    assert.equal(d500.sections.js.hunks.length, 2);

    const dAdd = AP.computeAppDiff({ js: '' }, { js: Array.from({ length: 120 }, (_, i) => `l${i}`).join('\n') }, { context: 0 });
    assert.equal(dAdd.truncated, true);
    assert.ok(dAdd.text.includes('40 more added lines omitted'));
    assert.equal(dAdd.sections.js.hunks[0].newCount, 120);
});

test('P4B.1-fix M1/M2/M3/M5/L1/L2: pricing, storyContext kind, fallback routing, newsletters, and AI retries', async () => {
    const { m, s } = resetSt();
    s.usage = { inPrice: 2, outPrice: 10, cachedPrice: 0.5, imagePrice: 0 };

    // M1: explicit cachedPrice: 0 bills cached at 0; cheap tier caps inherited cachedPrice; coding inPrice: 0 drops strong.cachedPrice
    s.ai.tiers.strong.inPrice = 4;
    s.ai.tiers.strong.cachedPrice = 0;
    const strongP = BUD.resolveTierPricing(s, 'strong');
    assert.equal(strongP.hasCachedPrice, true);
    assert.ok(Math.abs(BUD.calcCost({ inTok: 1_000_000, cachedTok: 500_000 }, strongP) - 2.0) < 1e-9);
    assert.ok(Math.abs(BUD.calcCost({ inTok: 1_000_000, cachedTok: 500_000 }, { inPrice: 4, cachedPrice: 0 }) - 4.0) < 1e-9);

    s.ai.tiers.fast.inPrice = 0.2;
    s.ai.tiers.fast.cachedPrice = null;
    assert.equal(BUD.resolveTierPricing(s, 'fast').cachedPrice, 0.2);

    s.ai.tiers.strong.cachedPrice = 1;
    s.ai.tiers.coding.inPrice = 0;
    s.ai.tiers.coding.cachedPrice = null;
    assert.equal(BUD.resolveTierPricing(s, 'coding').cachedPrice, 0);

    // Nit: isFree false when only cachedPrice: 0 is set on unpriced global
    const sZero = { usage: { inPrice: 0, outPrice: 0, cachedPrice: 0 }, ai: { tiers: BUD.defaultTiers() } };
    sZero.ai.tiers.fast.cachedPrice = 0;
    assert.equal(BUD.resolveTierPricing(sZero, 'fast').isFree, false);

    // Nit: trimPromptToChars monotonicity (no minRoom jump)
    const mkLen = sysLen => BUD.trimPromptToChars({ system: 'S'.repeat(sysLen), user: 'U'.repeat(2000) }, 1000).user.length;
    assert.ok(mkLen(940) >= mkLen(949) && mkLen(949) >= mkLen(950) && mkLen(950) >= mkLen(990));

    // Nit: mergeKindStat merges byTier, recordUsage guards malformed byTier, calcUsageCost falls back to u.byTier
    const mMerge = MEM.emptyMemory('cm');
    mMerge.usage = {
        calls: 2, inTok: 200, outTok: 20,
        byKind: {
            suggest: { calls: 1, inTok: 100, outTok: 10, byTier: { fast: { calls: 1, inTok: 100, outTok: 10, cachedTok: 0 } } },
            assist: { calls: 1, inTok: 100, outTok: 10, byTier: { fast: { calls: 1, inTok: 100, outTok: 10, cachedTok: 0 } } },
        },
        byTier: { fast: 'corrupt' },
    };
    BUD.recordUsage(mMerge, { kind: 'suggest', tier: 'fast', inTok: 50, outTok: 5 });
    assert.equal(mMerge.usage.byKind.suggest.byTier.fast.inTok, 250);
    assert.equal(mMerge.usage.byTier.fast.inTok, 50);
    s.ai.tiers.fast.inPrice = 0;
    s.ai.tiers.fast.outPrice = 0;
    assert.equal(BUD.calcUsageCost({ inTok: 1_000_000, outTok: 500_000, byKind: {}, byTier: { fast: { inTok: 1_000_000, outTok: 500_000, cachedTok: 0 } } }, s), 0);

    // L1: coding inherits strong levers even when strong.source === 'inherit'
    s.ai.tiers.coding = BUD.defaultTierConfig();
    s.ai.tiers.strong = Object.assign(BUD.defaultTierConfig(), {
        source: 'inherit', temperature: 0.25, maxContextChars: 42000, maxPromptChars: 60000,
        inPrice: 7, outPrice: 21, retry429: 2, backoffMs: 2500, fallbackTier: 'fast',
    });
    const cRt = BUD.resolveAiRoute(s, 'apps');
    assert.equal(cRt.inheritedFrom, 'default');
    assert.equal(cRt.temperature, 0.25);
    assert.equal(cRt.hasExplicitTemp, true);
    assert.equal(cRt.maxContextChars, 42000);
    assert.equal(cRt.maxPromptChars, 60000);
    assert.equal(cRt.pricing.inPrice, 7);
    assert.equal(cRt.retry429, 2);
    assert.equal(cRt.backoffMs, 2500);
    assert.equal(cRt.fallbackTier, 'fast');

    // M2: every AI-call storyContext(...) in index.js passes kind:
    const idxSrc = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
    const missingKind = [];
    const scRe = /\bstoryContext\(/g;
    let mm;
    while ((mm = scRe.exec(idxSrc))) {
        const before = idxSrc.slice(Math.max(0, mm.index - 20), mm.index);
        if (/function\s+$/.test(before)) continue;
        let depth = 0; let j = mm.index + 'storyContext'.length;
        for (; j < idxSrc.length; j++) {
            if (idxSrc[j] === '(') depth++;
            else if (idxSrc[j] === ')') { depth--; if (depth === 0) break; }
        }
        const call = idxSrc.slice(mm.index, j + 1);
        if (!/\bkind\s*:/.test(call)) missingKind.push(call);
    }
    assert.deepEqual(missingKind, ['storyContext(4)', 'storyContext(4)']); // activeIds & npcEnv only

    // M2 live + prefix subtraction: refreshNews (fast) trims to <= 300 while assistField (standard) stays untrimmed
    s.ai.tiers.fast.maxContextChars = 300;
    s.ai.tiers.standard.maxContextChars = 20000;
    stCtx.chat = [{ name: 'Alice', mes: 'Q'.repeat(1500) }];
    let newsPrompt = '';
    let assistPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { newsPrompt = prompt; return '{"items":[]}'; };
    await IDX.refreshNews({ manual: true, quiet: true });
    assert.ok(newsPrompt.includes('[… earlier messages trimmed …]'));
    const qMatch = /\[… earlier messages trimmed …\]\n\nQ+/.exec(newsPrompt);
    assert.ok(qMatch && qMatch[0].length <= 300, `expected <=300, got ${qMatch && qMatch[0].length}`);
    stCtx.generateRaw = async ({ prompt }) => { assistPrompt = prompt; return '{"options":["a"]}'; };
    await IDX.assistField({ label: 'Name', mode: 'suggest' });
    assert.ok(!assistPrompt.includes('earlier messages trimmed'));
    s.ai.tiers.fast.maxContextChars = null;

    // M3: index.js callPhoneAI fallback (small->large preserves prompt, large->small logs sentPrompt, fallbackProfileId global pricing)
    const mk429 = () => Object.assign(new Error('HTTP 429'), { status: 429 });
    s.ai.tiers.fast = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://f.example/v1', customModel: 'f-small', customKey: 'k1',
        inPrice: 0, outPrice: 0, maxPromptChars: 400, fallbackTier: 'standard',
    });
    s.ai.tiers.standard = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://s.example/v1', customModel: 's-big', customKey: 'k2',
        maxPromptChars: 50000,
    });
    let smallSeen = ''; let bigSeen = '';
    stCtx.ChatCompletionService.processRequest = async payload => {
        if (payload.model === 'f-small') { smallSeen = payload.messages[1].content; throw mk429(); }
        bigSeen = payload.messages[1].content;
        return { choices: [{ message: { content: '{"cast":[]}' }, finish_reason: 'stop' }] };
    };
    await IDX.scanCast();
    assert.ok(smallSeen.includes('trimmed to maxPromptChars'));
    assert.ok(!bigSeen.includes('trimmed to maxPromptChars') && bigSeen.length > smallSeen.length);
    assert.deepEqual(m.callLog[m.callLog.length - 1].fallbackChain, ['standard']);

    // large -> small fallback: promptLog and usage see trimmed sentPrompt
    s.ai.tiers.fast.maxPromptChars = 50000;
    s.ai.tiers.standard.maxPromptChars = 400;
    let fbTrimmed = '';
    stCtx.ChatCompletionService.processRequest = async payload => {
        if (payload.model === 'f-small') throw mk429();
        fbTrimmed = payload.messages[1].content;
        return { choices: [{ message: { content: '{"cast":[]}' }, finish_reason: 'stop' }] };
    };
    await IDX.scanCast();
    assert.ok(fbTrimmed.includes('trimmed to maxPromptChars'));
    const lastPl = IDX.state.promptLog[IDX.state.promptLog.length - 1];
    assert.equal(lastPl.user, fbTrimmed);
    assert.equal(lastPl.inTok, BUD.tokGuess(lastPl.system) + BUD.tokGuess(fbTrimmed));

    // fallbackProfileId & profileIdOverride on $0 tier avoid isFree and price against global
    s.ai.tiers.fast.source = 'profile';
    s.ai.tiers.fast.profileId = 'free-prof';
    s.ai.tiers.fast.fallbackProfileId = 'paid-prof';
    s.ai.tiers.fast.fallbackTier = '';
    const estSame = BUD.estimateCall('scan', s, m, { profileIdOverride: 'free-prof', inTok: 1000, outCap: 500 });
    assert.equal(estSame.isFree, true);
    const estDiff = BUD.estimateCall('scan', s, m, { profileIdOverride: 'paid-prof', inTok: 1_000_000, outCap: 100_000 });
    assert.equal(estDiff.isFree, false);
    assert.ok(Math.abs(estDiff.cost - 3) < 1e-9, `expected cost 3, got ${estDiff.cost}`);
    assert.ok(!estDiff.badge.includes('≈$0'));

    m.usage = BUD.emptyUsage();
    stCtx.ConnectionManagerRequestService.sendRequest = async pid => {
        if (pid === 'free-prof') throw mk429();
        return { content: '{"cast":[]}', usage: { prompt_tokens: 1_000_000, completion_tokens: 0 } };
    };
    await IDX.scanCast();
    assert.deepEqual(m.callLog[m.callLog.length - 1].fallbackChain, ['profile:paid-prof']);
    assert.equal(m.callLog[m.callLog.length - 1].profileOverridden, true);
    assert.ok(Math.abs(BUD.calcUsageCost(m.usage, s) - 2) < 1e-9);

    // M5 + P4B.3 hook: newsletter projection, setKindCap clamp, runSubscriptionCadence Math.min, isDay lastDay, itemPaused/bgPaused
    s.ai.tierByKind['app-ai'] = 'strong';
    s.ai.tierByKind.cadence = 'fast';
    s.ai.tokensByKind.cadence = 1200;
    s.ai.pauseBackground = true;
    m.clock = { day: 5, time: '09:00' };
    m.appCadence = [
        { id: 'sub1', kind: 'newsletter', label: 'Daily', space: 'mail', target: 'alice', enabled: true, paused: false, unit: 'days', every: 3, lastDay: 4, tokens: 200, maxTokens: 500, source: { appId: 'x-r', owner: 'alice' } },
        { id: 'sub2', kind: 'newsletter', label: 'DueNow', space: 'mail', target: 'alice', enabled: true, paused: false, unit: 'days', every: 2, lastDay: 2, tokens: 900, maxTokens: 400, source: { appId: 'x-r', owner: 'alice' } },
        { id: 'sub3', kind: 'newsletter', label: 'Held', space: 'mail', target: 'alice', enabled: true, paused: true, every: 3, maxTokens: 300, source: { appId: 'x-r', owner: 'alice' } },
    ];
    const bm = IDX.budgetModel();
    const r1 = bm.rows.find(r => r.key === 'cadence:sub1');
    assert.equal(r1.batchable, false);
    assert.equal(r1.tier, 'strong');
    assert.equal(r1.inTok, BUD.CALL_KINDS['app-ai'].defaultIn);
    assert.equal(r1.outCap, 200);
    assert.equal(r1.nextDueIn, 20); // (3 - (5 - 4)) * 10
    assert.ok(r1.cost > 0);
    assert.equal(bm.rows.find(r => r.key === 'cadence:sub2').nextDueIn, 1);
    const aa1 = bm.appAutomations.find(a => a.id === 'sub1');
    const aa3 = bm.appAutomations.find(a => a.id === 'sub3');
    assert.equal(aa1.paused, true);
    assert.equal(aa1.itemPaused, false);
    assert.equal(aa1.bgPaused, true);
    assert.equal(aa1.batchable, false);
    assert.equal(aa1.tier, 'strong');
    assert.equal(aa3.itemPaused, true);
    assert.equal(aa3.bgPaused, true);

    assert.equal(BUD.setKindCap(s, m, 'cadence:sub1', 999).value, 500);
    assert.equal(m.appCadence[0].tokens, 500);
    assert.equal(s.ai.tokensByKind.cadence, 1200, 'editing newsletter must not clear tk.cadence');
    assert.equal(BUD.setKindCap(s, m, 'cadence:sub1', 220).value, 220);
    let subMaxSent = 0;
    stCtx.generateRaw = async ({ responseLength }) => { subMaxSent = responseLength; return '{"subject":"Hi","body":"Calm harbor."}'; };
    assert.equal(await IDX.runCadenceNow('sub1'), true);
    assert.equal(subMaxSent, 220);

    // L2: backoff > 30s up to MAX_BACKOFF_MS (60s), frozen error, storyApi error metadata, minutes, distinct customKey
    assert.equal(AI.parseRetryAfterMs(new Error('Please retry after 2 minutes')), AI.MAX_RETRY_AFTER_MS);
    assert.equal(AI.parseRetryAfterMs(new Error('retry-after: 0.25 min')), 15000);
    const sL2 = { ai: { source: 'custom', customUrl: 'https://x.example/v1', customModel: 'm', customKey: 'k1', tiers: BUD.defaultTiers() } };
    sL2.ai.tiers.fast = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://x.example/v1', customModel: 'm', customKey: 'key-alpha-secret',
        retry429: 2, backoffMs: 45000, fallbackTier: 'standard',
    });
    sL2.ai.tiers.standard = Object.assign(BUD.defaultTierConfig(), {
        source: 'custom', customUrl: 'https://x.example/v1', customModel: 'm', customKey: 'key-beta-secret',
        retry429: 0,
    });
    const l2Delays = []; const seenAuth = [];
    stCtx.ChatCompletionService.processRequest = async payload => {
        seenAuth.push(payload.custom_include_headers);
        if (payload.custom_include_headers.includes('key-alpha-secret')) throw mk429();
        return { choices: [{ message: { content: 'ok-beta' }, finish_reason: 'stop' }] };
    };
    const l2Res = await AI.callPhoneAI({ system: 's', user: 'u' }, sL2, { kind: 'search', sleep: async ms => l2Delays.push(ms) });
    assert.equal(l2Res.text, 'ok-beta');
    assert.deepEqual(l2Delays, [45000, 60000]);
    assert.ok(seenAuth.some(a => a.includes('key-beta-secret')));

    const frozen = Object.freeze(new Error('boom'));
    stCtx.ChatCompletionService.processRequest = async () => { throw frozen; };
    await assert.rejects(() => AI.callPhoneAI({ system: 's', user: 'u' }, sL2, { kind: 'search' }), err => err === frozen);

    const prevApi = stCtx.mainApi;
    stCtx.mainApi = 'novel';
    try {
        stCtx.generateRaw = async () => { throw Object.assign(new Error('slow down'), { status: 429, headers: { 'retry-after': '3' }, retryAfter: '3' }); };
        await assert.rejects(
            () => AI.callPhoneAI({ system: 's', user: 'u' }, { ai: { source: 'main' } }),
            err => err.status === 429 && err.retryAfter === '3' && err.headers['retry-after'] === '3',
        );
    } finally {
        stCtx.mainApi = prevApi;
    }
});

test('P4B.1-fix M4/L3/L9 + opts.base: editApp caps, rewrite routing, continuations, retry errors, and draft base', async () => {
    const { m, s } = resetSt();
    const key = seedCustomApp(m, 'radio');

    // M4: tokensByKind['app-edit'] = 5000 cannot bypass 1200 retryCap
    s.ai.tokensByKind['app-edit'] = 5000;
    const lens = [];
    stCtx.generateRaw = async ({ responseLength }) => {
        lens.push(responseLength);
        if (lens.length === 1) return `===PATCH JS===\n${sr('NOPE', 'x')}\n===END===`;
        return `===PATCH JS===\n${sr('const freq = 98.5;', 'const freq = 99.1;')}\n===END===`;
    };
    assert.equal((await IDX.editApp(key, 'Tune 99.1')).ok, true);
    assert.deepEqual(lens, [5000, 1200]);

    // M4: tokensByKind['app-edit'] = 400 does NOT shrink mode: 'rewrite' (routes under kind: 'apps')
    s.ai.tokensByKind['app-edit'] = 400;
    s.ai.appTokens = 6500;
    let rwLen = 0;
    stCtx.generateRaw = async ({ responseLength }) => { rwLen = responseLength; return '===HTML===\n<div>New</div>\n===END==='; };
    assert.equal((await IDX.editApp(key, 'Rewrite', { mode: 'rewrite' })).ok, true);
    assert.equal(rwLen, 6500);
    assert.equal(m.callLog[m.callLog.length - 1].kind, 'apps');

    // M4: truncation error reports effective outCap
    s.ai.source = 'custom'; s.ai.customUrl = 'https://c.example/v1'; s.ai.customModel = 'm';
    s.ai.tokensByKind.apps = 1234;
    stCtx.ChatCompletionService.processRequest = async () => ({
        choices: [{ message: { content: '===HTML===\n<div>cut' }, finish_reason: 'length' }],
    });
    const rTrunc = await IDX.editApp(key, 'Cut', { mode: 'rewrite', preview: true });
    assert.equal(rTrunc.ok, false);
    assert.match(rTrunc.error, /1234 tokens were requested/);
    delete s.ai.tokensByKind.apps;
    delete s.ai.tokensByKind['app-edit'];

    // L3: stop continuation on strictViolation
    let svCalls = 0;
    stCtx.ChatCompletionService.processRequest = async () => {
        svCalls++;
        return { choices: [{ message: { content: '===HTML===\n<div>unclosed' }, finish_reason: 'length' }] };
    };
    const rSv = await IDX.editApp(key, 'Strict stop', { preview: true });
    assert.equal(rSv.ok, false);
    assert.deepEqual(rSv.rejectedFullSections, ['html']);
    assert.equal(svCalls, 1);

    // L3: finishReason === 'length' without ===END=== continues and strips leading <think> on seam
    let cStep = 0;
    stCtx.ChatCompletionService.processRequest = async () => {
        cStep++;
        if (cStep === 1) return { choices: [{ message: { content: '===META===\n{"id":"cont","label":"Cont"}\n===HTML===\n<div>Hi</div>' }, finish_reason: 'length' }] };
        return { choices: [{ message: { content: '<think>continuing</think>\n===JS===\nconst ok = true;\n===END===' }, finish_reason: 'stop' }] };
    };
    const contRes = await IDX.createApp({ request: 'Cont', withMeta: true });
    assert.equal(contRes.ok, true, contRes.error);
    assert.equal(cStep, 2);
    assert.equal(contRes.app.js, 'const ok = true;');
    assert.ok(!contRes.app.html.includes('continuing'));
    s.ai.source = 'main';

    // L9: CRLF-only no-op rejected; retry throw preserves attempt 1 failed; null about/vibe; clearing vibe: ''; retryJ.capabilities merge
    m.appProfiles[key].js = 'const freq = 99.1;\r\n';
    stCtx.generateRaw = async () => `===PATCH JS===\n${sr('const freq = 99.1;', 'const freq = 99.1;')}\n===END===`;
    const rSame = await IDX.editApp(key, 'No-op', { preview: true });
    assert.equal(rSame.ok, false);
    assert.match(rSame.error, /same code/i);

    let thStep = 0;
    stCtx.generateRaw = async () => {
        thStep++;
        if (thStep === 1) return `===PATCH JS===\n${sr('MISSING_LINE', 'x')}\n===END===`;
        throw new Error('upstream 500');
    };
    const rThrow = await IDX.editApp(key, 'Retry throws', { preview: true });
    assert.equal(rThrow.ok, false);
    assert.equal(rThrow.failed.length, 1);
    assert.equal(rThrow.failed[0].search, 'MISSING_LINE');
    assert.match(rThrow.error, /upstream 500/);

    stCtx.generateRaw = async () => '===META===\n{"about":null,"vibe":""}\n===END===';
    const rClearVibe = await IDX.editApp(key, 'Clear vibe');
    assert.equal(rClearVibe.ok, true, rClearVibe.error);
    assert.equal(m.appProfiles[key].about, 'Local pirate radio');
    assert.equal(m.appProfiles[key].vibe, '');

    let capStep = 0;
    stCtx.generateRaw = async () => {
        capStep++;
        if (capStep === 1) return `===META===\n{"capabilities":["lore"]}\n===PATCH JS===\n${sr('NOPE', 'x')}\n===END===`;
        return `===META===\n{"capabilities":["notify"]}\n===PATCH JS===\n${sr('const freq = 99.1;', 'const freq = 100.1;')}\n===END===`;
    };
    const rCap = await IDX.editApp(key, 'Merge caps', { preview: true });
    assert.equal(rCap.ok, true, rCap.error);
    assert.ok(rCap.draft.capabilities.includes('lore') && rCap.draft.capabilities.includes('notify'));

    // L9: maxCallsPerTurn gates retry
    s.budget.maxCallsPerTurn = 1;
    s.budget.retryInBudget = true;
    s.budget.overflow = 'defer';
    IDX.state.spend = null;
    let mcCalls = 0;
    stCtx.generateRaw = async () => { mcCalls++; return `===PATCH JS===\n${sr('NOPE', 'x')}\n===END===`; };
    const rMc = await IDX.editApp(key, 'Call cap', { preview: true });
    assert.equal(rMc.retrySkipped, 'budget');
    assert.equal(mcCalls, 1);
    s.budget.maxCallsPerTurn = 0;

    // L9: buildEditPrompt trims storyPart keeping newest tail + kit label
    const ep = AP.buildEditPrompt({
        app: { label: 'K', kit: 'shop', html: '<p>a</p>', css: '', js: '' },
        request: 'Fix', includeStory: true,
        storyText: 'OLDEST_MARKER ' + 'm'.repeat(1000) + ' NEWEST_MARKER',
        maxChars: 800,
    });
    assert.ok(ep.includes('PHX.data & PHX.levers'));
    assert.ok(ep.includes('NEWEST_MARKER') && !ep.includes('OLDEST_MARKER'));

    // P4B.3 hook: editApp opts.base (validation, preview-only, full diff vs savedBase)
    m.appProfiles[key].js = 'const freq = 99.1;\n';
    assert.equal((await IDX.editApp(key, 'x', { base: { js: 'a' }, preview: false })).ok, false);
    assert.equal((await IDX.editApp(key, 'x', { base: 'bad', preview: true })).ok, false);
    assert.equal((await IDX.editApp(key, 'x', { base: { js: 123 }, preview: true })).ok, false);
    stCtx.generateRaw = async () => `===PATCH JS===\n${sr('const broken = ;', 'const fixed = 2;')}\n===END===`;
    const rBase = await IDX.editApp(key, 'Fix draft', {
        preview: true,
        base: { html: '<div>Draft</div>', css: m.appProfiles[key].css, js: 'const freq = 99.1;\nconst broken = ;\n' },
    });
    assert.equal(rBase.ok, true, rBase.error);
    assert.equal(rBase.draft.html, '<div>Draft</div>');
    assert.ok(rBase.draft.js.includes('const fixed = 2;'));
    assert.equal(rBase.draft.base.html, '<div>New</div>'); // saved base
    assert.equal(rBase.diff.sections.html.changed, true); // full diff vs saved
    assert.equal(rBase.draft.editDiff.sections.html.changed, false); // edit diff vs draft base
    assert.equal(rBase.draft.chatId, 'chat-p4b');
    assert.equal(m.appProfiles[key].html, '<div>New</div>');
});

test('P4B.1-fix M6/M7/L8: spoiler safety, shared-app POV scoping, and world-design hardening', async () => {
    const { m, s } = resetSt();
    const sheet = IDX.worldSheet();
    sheet.sections.setting.text = 'Public clockwork harbor';
    sheet.sections.factions.text = 'HIDDEN_ORDER_ALPHA';
    sheet.sections.factions.hidden = true;
    sheet.sections.offlimits.text = 'OFFLIMITS_OMEGA';
    sheet.sources.lore = ['wb', 'alicebook'];
    m.world = { networkName: 'HIDDEN_ORDER_ALPHA' }; // should be dropped and skip empty label line
    m.cast.alice.persona = { secrets: 'Alice forged the lighthouse ledger.' };
    m.cast.alice.secret = { names: ['Vespera'], knownBy: ['bob'], tellReal: true };
    m.cast.shade = {
        id: 'shade', name: 'Shade', kind: 'mystery', bio: 'MYSTERY_BIO_SECRET_123',
        mystery: { hideFromMe: false, revealed: false, truth: 'Shade is the retired admiral.', motive: 'Reclaim the vault key.', endgame: 'Flood the drydock.' },
    };
    m.quests = [{ id: 'q1', name: 'Arc', premise: 'The harbor bell hides a cipher.' }];
    m.loreMap = {
        'wb::1': { knowers: ['public', '__none__'], source: 'world' },
        'wb::2': { source: 'world' }, // missing knowers
        'wb::3': { knowers: 'public', source: 'world' }, // non-array knowers
        'wb::4': { knowers: ['public'], source: 'world' },
        'wb::5': { knowers: ['public'], source: 'world' },
        'alicebook::1': { knowers: ['alice'], source: 'characters', charId: 'alice' },
    };
    stCtx.loadWorldInfo = async name => {
        if (name === 'alicebook') return { entries: { 9: { uid: 9, comment: 'Diary', content: 'UNMAPPED_CHAR_BOOK_SECRET' } } };
        return {
            entries: {
                1: { uid: 1, comment: 'N', content: 'NONE_AND_PUBLIC_LEAK' },
                2: { uid: 2, comment: 'M', content: 'MISSING_KNOWERS_LEAK' },
                3: { uid: 3, comment: 'S', content: 'STRING_KNOWERS_LEAK' },
                4: { uid: 4, comment: 'Straddle', content: 'A'.repeat(315) + 'HIDDEN_ORDER_ALPHA' },
                5: { uid: 5, comment: 'Emoji', content: 'B'.repeat(319) + '🚀' + 'C'.repeat(10) },
            },
        };
    };
    stCtx.getCharacterCardFields = () => ({
        scenario: 'Clean fog.\n\nShade is the\nretired admiral.\n\nAlice forged the lighthouse ledger.\nThe harbor bell hides a cipher.\nOFFLIMITS_OMEGA',
    });

    let wdPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { wdPrompt = prompt; return '{"era":"1910s","motif":"brass harbor"}'; };
    assert.ok(await IDX.generateWorldDesign());
    assert.equal(hasLoneSurrogate(wdPrompt), false);
    assert.ok(wdPrompt.includes('Clean fog.'));
    assert.ok(!wdPrompt.includes('EXISTING IN-WORLD LABELS:'));
    for (const leak of ['NONE_AND_PUBLIC_LEAK', 'MISSING_KNOWERS_LEAK', 'STRING_KNOWERS_LEAK', 'UNMAPPED_CHAR_BOOK_SECRET', 'HIDDEN_ORDER_ALPHA', 'OFFLIMITS_OMEGA', 'retired admiral', 'lighthouse ledger', 'hides a cipher', 'A'.repeat(50)]) {
        assert.ok(!wdPrompt.includes(leak), `leaked ${leak}`);
    }

    // Rejected wd (including hideFromMe: false mystery motive/endgame, offlimits, persona.secrets, quest.premise) redacts promptLog
    for (const badMotif of ['HIDDEN_ORDER_ALPHA', 'OFFLIMITS_OMEGA', 'Reclaim the vault key.', 'Flood the drydock.', 'Alice forged the lighthouse ledger.', 'The harbor bell hides a cipher.']) {
        stCtx.generateRaw = async () => JSON.stringify({ motif: badMotif });
        assert.equal(await IDX.generateWorldDesign(), null, `must reject ${badMotif}`);
        const pl = IDX.state.promptLog[IDX.state.promptLog.length - 1];
        assert.equal(pl.redacted, true);
        assert.equal(pl.out, '[redacted]');
    }

    // M7: shared-app POV scoping (blueprintApp, createApp, editApp), noNames, public blueprint spoiler, mystery bio omitted
    s.names = { tellReal: true, leakToast: false };
    let bpPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { bpPrompt = prompt; return '{"label":"Shared","summary":"OFFLIMITS_OMEGA"}'; };
    const bpBad = await IDX.blueprintApp({ request: 'Alice & Bob board', installOn: ['alice', 'bob'] });
    assert.equal(bpBad.ok, false);
    assert.ok(!bpPrompt.includes('Radio engineer'), 'shared blueprint must omit single-owner charSheetFor');
    assert.ok(!bpPrompt.includes('Vespera'), 'shared blueprint must be isPublic');
    assert.equal(IDX.state.promptLog[IDX.state.promptLog.length - 1].out, '[redacted]');

    let mystPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { mystPrompt = prompt; return '{"label":"Anon"}'; };
    await IDX.blueprintApp({ request: 'Tool', ownerId: 'shade' });
    assert.ok(!mystPrompt.includes('MYSTERY_BIO_SECRET_123'));

    let crPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { crPrompt = prompt; return '===META===\n{"id":"sharedapp","label":"Shared"}\n===HTML===\n<p>hi</p>\n===END==='; };
    const sk = await IDX.createApp({ request: 'Alice app', installOn: ['alice', 'bob'] });
    assert.equal(sk, 'x-sharedapp');
    assert.ok(!crPrompt.includes('Radio engineer'));
    assert.ok(!crPrompt.includes('Vespera'));

    let edPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { edPrompt = prompt; return `===PATCH HTML===\n${sr('<p>hi</p>', '<p>yo</p>')}\n===END===`; };
    await IDX.editApp(sk, 'Mention Alice', { preview: true, includeOwner: true });
    assert.ok(!edPrompt.includes('Radio engineer'));
    assert.ok(!edPrompt.includes('Vespera'));

    const soloKey = seedCustomApp(m, 'solo');
    let soloPrompt = '';
    stCtx.generateRaw = async ({ prompt }) => { soloPrompt = prompt; return `===PATCH JS===\n${sr('const freq = 98.5;', 'const freq = 99;')}\n===END===`; };
    await IDX.editApp(soloKey, 'Rename Alice label', { preview: true }); // includeStory=false, includeOwner=false -> noNames
    assert.ok(!soloPrompt.includes('Vespera'));

    // L8: buildWorldDesign & kit levers __proto__ trap, transparent/translucent ink, danger ink, leading-dot alpha, cleanText loop, normRadius/normBorderWidth
    const protoWd = WD.buildWorldDesign(JSON.parse('{"__proto__":{"polluted":1},"era":"2049"}'));
    assert.equal(protoWd.era, '2049');
    assert.equal(Object.getPrototypeOf(protoWd), Object.prototype);
    assert.equal(({}).polluted, undefined);

    const transLight = WD.normalizeWorldDesign({ palette: { bg: '#ffffff', accent: 'transparent' } });
    assert.equal(transLight.palette.accentInk, '#111827');
    const translucent = WD.normalizeWorldDesign({ palette: { bg: '#000000', accent: 'rgba(128, 128, 128, .1)' } });
    assert.equal(translucent.palette.accent, 'rgba(128, 128, 128, .1)');
    assert.equal(translucent.palette.accentInk, '#fafdff');
    const flipped = WD.normalizeWorldDesign({ palette: { bg: '#ffffff' } }, translucent);
    assert.equal(flipped.palette.accentInk, '#111827');
    assert.equal(WD.safeDesignColor('hsla(120, 50%, 50%, .25)', ''), 'hsla(120, 50%, 50%, .25)');
    const brightDangerCss = WD.worldDesignCss({ palette: { danger: '#fde047' } });
    assert.ok(brightDangerCss.includes('.phx-btn--danger{background:var(--phx-danger);border-color:var(--phx-danger);color:#111827}'));
    const nestedClean = WD.normalizeWorldDesign({
        era: 'javajavascript:script: ok',
        motif: '<scr<script>ipt>clean',
        shape: { radius: true, borderWidth: '12px' },
    });
    assert.ok(!/javascript:|<script/i.test(nestedClean.era + ' ' + nestedClean.motif));
    assert.equal(nestedClean.shape.radius, WD.DEFAULT_WORLD_DESIGN.shape.radius);
    assert.equal(nestedClean.shape.borderWidth, 4);
    assert.equal(WD.normalizeWorldDesign({ shape: { borderWidth: false } }).shape.borderWidth, WD.DEFAULT_WORLD_DESIGN.shape.borderWidth);

    let kitStep = 0;
    stCtx.generateRaw = async () => (++kitStep === 1 ? '{"id":"kshop","label":"KShop","levers":{"__proto__":{"p":1},"currency":"G"}}' : '{"catalog":[]}');
    const kId = await IDX.createApp({ kit: 'shop', request: 'Shop' });
    assert.equal(Object.getPrototypeOf(m.appProfiles[kId].levers), Object.prototype);
    assert.equal(m.appProfiles[kId].levers.currency, 'G');
    assert.equal(m.appProfiles[kId].levers.p, undefined);
});

test('P4B.1-fix M8/M9/M12/L5/L6/L10/L11: kit data, collisions, permissions, drafts, deleteApp, memory, and snapshot', async () => {
    const { m, s } = resetSt();

    // M8: malformed kit data rejected regardless of kit; forum defaults missing threads/posts to []
    const mkPkg = extra => Object.assign({ schema: 'phonesim-app/v1', meta: { id: 'p', label: 'P' }, html: '<p>x</p>' }, extra);
    assert.equal(AP.parseAppPackage(mkPkg({ data: { scores: 'bad' } })).ok, false);
    assert.equal(AP.parseAppPackage(mkPkg({ data: { orders: [null] } })).ok, false);
    assert.equal(AP.parseAppPackage(mkPkg({ data: { catalog: [null] } })).ok, false);
    assert.equal(AP.parseAppPackage(mkPkg({ data: { boards: [{ id: 'g', threads: [{ id: 't', posts: 'bad' }] }] } })).ok, false);
    assert.equal(AP.parseAppPackage(mkPkg({ kit: 'shop', html: '', data: { orders: [{ by: 'alice', items: 'bad' }] } })).ok, false);
    assert.equal(AP.parseAppPackage(mkPkg({ meta: { id: {}, label: 'P' } })).ok, false);
    const shared = { x: 1 };
    assert.equal(AP.parseAppPackage(mkPkg({ data: { a: shared, b: shared } })).ok, false);
    const forumOk = AP.parseAppPackage(mkPkg({ kit: 'forum', html: '', data: { boards: [{ id: 'g', name: 'G' }, { id: 'h', threads: [{ id: 't1' }] }] } }));
    assert.equal(forumOk.ok, true);
    assert.deepEqual(forumOk.app.data.boards[0].threads, []);
    assert.deepEqual(forumOk.app.data.boards[1].threads[0].posts, []);

    // M8: fillApp positive path + survives malformed data + redacts & escapes error toast
    m.appProfiles['x-f'] = { id: 'f', label: 'Board', source: 'custom', kit: 'forum', data: { boards: [null, { id: 'general', name: 'General' }] } };
    stCtx.generateRaw = async () => JSON.stringify({ boards: [{ id: 'general', threads: [{ id: 't1', title: 'Hello', by: 'alice', posts: [{ by: 'bob', text: 'Hey', time: '1m' }] }] }] });
    assert.equal(await IDX.fillApp('x-f'), true);
    assert.equal(m.appProfiles['x-f'].data.boards[0].threads[0].posts[0].text, 'Hey');
    s.ai.customKey = 'sk-fill-secret-123456';
    toasts.length = 0;
    const errCalls = [];
    const origToastErr = globalThis.toastr.error;
    globalThis.toastr.error = (msg, title, opts) => {
        errCalls.push({ msg, title, opts });
        return origToastErr(msg, title, opts);
    };
    try {
        stCtx.generateRaw = async () => { throw new Error('fail sk-fill-secret-123456'); };
        assert.equal(await IDX.fillApp('x-f'), false);
    } finally {
        globalThis.toastr.error = origToastErr;
    }
    const errToast = errCalls[errCalls.length - 1];
    assert.ok(errToast && !JSON.stringify(errToast).includes('sk-fill-secret-123456'));
    assert.equal(errToast.opts && errToast.opts.escapeHtml, true);

    // M9: createApp collision suffix, BAD_KEYS id guard, hasOwn appState, importApp overwrite clears stale appSkins
    const rKey = seedCustomApp(m, 'radio');
    stCtx.generateRaw = async () => '===META===\n{"id":"radio","label":"Radio 2"}\n===HTML===\n<p>2</p>\n===END===';
    assert.equal(await IDX.createApp({ request: 'Another radio' }), 'x-radio2');
    assert.equal(m.appProfiles[rKey].label, 'Pirate FM');
    assert.equal(await IDX.createApp({ request: 'Overwrite', overwrite: true }), 'x-radio');
    assert.equal(m.appProfiles[rKey].label, 'Radio 2');
    for (const badId of ['constructor', 'prototype', '__proto__']) {
        stCtx.generateRaw = async () => `===META===\n{"id":"${badId}","label":"Bad"}\n===HTML===\n<p>x</p>\n===END===`;
        assert.equal((await IDX.createApp({ request: 'Bad', withMeta: true })).ok, false);
    }
    assert.equal(IDX.exportApp(rKey, { includeState: true, ownerId: 'toString' }).state, undefined);
    m.appSkins = { 'x-radio': { label: 'Stale Skin' } };
    assert.equal(IDX.importApp(mkPkg({ meta: { id: 'radio', label: 'Fresh' } }), { overwrite: true }).ok, true);
    assert.equal(m.appSkins['x-radio'], undefined);

    // M12: wallet clamped to off, local build images='allow' vs import images='ask', >32 bogus caps, 64-key cap, migrateImportedMemory
    const bogusCaps = Array.from({ length: 40 }, (_, i) => `bogus${i}`);
    const bogusPerms = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`perm${i}`, 'allow']));
    bogusPerms.wallet = 'allow';
    bogusPerms.images = 'allow';
    const impM12 = IDX.importApp(mkPkg({
        meta: { id: 'captest', label: 'CapTest' },
        html: '<img DATA-PHX-IMG="a.png">',
        js: 'PHX.ai.ask({}); PHX.wallet.pay(); PHX.subscriptions();',
        capabilities: bogusCaps,
        permissions: bogusPerms,
    }));
    assert.equal(impM12.ok, true);
    for (const c of ['ai', 'wallet', 'images', 'subscribe']) assert.ok(impM12.capabilities.includes(c), `missing ${c}`);
    assert.ok(Object.keys(impM12.permissions).length <= 64);
    assert.equal(impM12.permissions.wallet, 'off');
    assert.equal(impM12.permissions.images, 'ask');
    assert.equal(impM12.permissions.ai, 'ask');
    assert.ok(impM12.summary.downgradedPermissions.includes('wallet'));

    stCtx.generateRaw = async () => '===META===\n{"id":"localimg","label":"LocalImg","permissions":{"images":"allow","wallet":"allow","ai":"allow"}}\n===HTML===\n<img data-phx-img="x.png">\n===JS===\nPHX.images.list();\n===END===';
    const loc = await IDX.createApp({ request: 'Gallery', withMeta: true });
    assert.equal(loc.ok, true);
    assert.equal(loc.permissions.images, 'allow');
    assert.equal(loc.permissions.wallet, 'off');
    assert.equal(loc.permissions.ai, 'ask');
    assert.equal(IDX.getAppPermissions(loc.id).images, 'allow');
    assert.equal(IDX.getAppPermissions(loc.id).wallet, 'off');

    const migTarget = MEM.emptyMemory('chat-dest');
    IDX.migrateImportedMemory({
        version: 2, chatId: 'chat-src',
        appProfiles: { 'x-a': { source: 'custom', permissions: { ai: 'allow', images: 'allow', wallet: 'allow', lore: 'off' } } },
    }, migTarget);
    assert.deepEqual(migTarget.appProfiles['x-a'].permissions, { ai: 'ask', images: 'ask', wallet: 'off', lore: 'off' });
    IDX.migrateImportedMemory({
        version: 2, chatId: 'chat-src',
        appProfiles: { 'x-a': { source: 'custom', permissions: { ai: 'allow', wallet: 'ask' } } },
    }, migTarget, { trustPermissions: true });
    assert.deepEqual(migTarget.appProfiles['x-a'].permissions, { ai: 'allow', wallet: 'ask' });

    // L5: reject library app, reject empty html+js on non-kit, verify draft appId/chatId, snapshot() in applyAppDraft, no-op skip, revert breakout, history cap
    assert.equal(IDX.saveAppCode('news', { html: '<p>x</p>' }).ok, false);
    assert.equal(IDX.saveAppCode(rKey, { html: '  ', js: '' }).ok, false);
    assert.equal(IDX.applyAppDraft(rKey, { appId: 'x-other', html: '<p>y</p>' }).ok, false);
    assert.equal(IDX.applyAppDraft(rKey, { appId: rKey, chatId: 'other-chat', html: '<p>y</p>' }).ok, false);
    IDX.state.undo = [];
    const beforeH = IDX.getAppHistory(rKey).length;
    assert.equal(IDX.saveAppCode(rKey, { html: m.appProfiles[rKey].html, css: m.appProfiles[rKey].css, js: m.appProfiles[rKey].js }).unchanged, true);
    assert.equal(IDX.getAppHistory(rKey).length, beforeH);
    assert.equal(IDX.applyAppDraft(rKey, { appId: rKey, chatId: 'chat-p4b', html: '<p>updated</p>' }).ok, true);
    assert.equal(IDX.state.undo.length, 1);
    m.appHistory[rKey].push({ id: 'evilrev', at: 1, label: 'evil', mode: 'manual', html: '<p>x</p>', css: '', js: 'const s="</script>";', meta: {}, stats: { added: 0, removed: 0 } });
    assert.equal(IDX.revertAppRevision(rKey, 'evilrev').ok, false);
    const cappedHist = AP.normalizeAppHistory({ 'x-big': [{ id: '1', html: 'h'.repeat(AP.MAX_SECTION_CHARS + 500) }] });
    assert.equal(cappedHist['x-big'][0].html.length, AP.MAX_SECTION_CHARS);

    // L6: importApp installOn guard, state size cap, deleteApp cleanup (preserving built-in news feed!)
    const impGuard = IDX.importApp(mkPkg({ meta: { id: 'g1', label: 'G1' }, state: { ok: 1 } }), { installOn: ['__proto__', 'constructor', 'ghost', 'alice'], includeState: true });
    assert.equal(impGuard.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(m.phones, 'ghost'), false);
    assert.deepEqual(m.phones.alice.appState['x-g1'], { ok: 1 });
    assert.equal(IDX.importApp(mkPkg({ meta: { id: 'bigst', label: 'B' }, state: { s: 'x'.repeat(210_000) } }), { includeState: true }).ok, false);

    m.phones.alice.appState.g1 = { legacy: true };
    m.phones.alice.feeds['x-g1'] = [{ title: 'hi' }];
    m.phones.alice.lastScreen = { screen: 'x-g1', ckey: '' };
    IDX.state.popScreens.alice = { screen: 'x-g1', app: 'x-g1', ckey: '' };
    IDX.state.pop.screen = 'x-g1';
    IDX.state.pop.activeScreen = 'x-g1';
    assert.equal(IDX.deleteApp('x-g1'), true);
    assert.equal(m.phones.alice.appState['x-g1'], undefined);
    assert.equal(m.phones.alice.appState.g1, undefined);
    assert.equal(m.phones.alice.feeds['x-g1'], undefined);
    assert.equal(m.phones.alice.lastScreen, undefined);
    assert.equal(IDX.state.popScreens.alice, undefined);
    assert.equal(IDX.state.pop.screen, null);
    assert.equal(IDX.state.pop.activeScreen, null);

    seedCustomApp(m, 'news');
    m.phones.alice.feeds.news = [{ title: 'Keep built-in' }];
    assert.equal(IDX.deleteApp('x-news'), true);
    assert.equal(m.phones.alice.feeds.news.length, 1);

    // L10: cd.who === 'ai' preserved, rewriteCharId malformed data, deleteChar clrSrcOwner, contextDashboard, homeApps dedupe, kit pinned, resetAppSkins, canFillApp({})
    m.cast.ai = { id: 'ai', name: 'Ai', kind: 'character', hasPhone: true };
    m.appCadence = [
        { id: 'c1', space: 'social', who: 'ai', every: 5, enabled: true },
        { id: 'c2', kind: 'newsletter', who: 'ai', target: 'ai', every: 5, enabled: true },
    ];
    m.appProfiles['x-bad'] = { source: 'custom', data: { scores: 'nope', orders: 123, boards: [{ threads: [null, { by: 'ai', posts: 'nope' }] }] } };
    assert.equal(IDX.state.memory.rekeyChar('ai', 'aiden'), 'aiden');
    assert.equal(m.appCadence[0].who, 'ai');
    assert.equal(m.appCadence[1].who, 'aiden');
    assert.equal(m.appProfiles['x-bad'].data.boards[0].threads[1].by, 'aiden');

    m.blocks.b1 = { key: 'b1', pov: 'alice', source: { appId: 'x-r', owner: 'aiden' } };
    m.threads = [{ id: 't1', a: 'alice', b: 'bob', parties: ['alice', 'bob'], source: { appId: 'x-r', owner: 'aiden' } }];
    m.images = { i1: { id: 'i1', owner: 'alice', source: { appId: 'x-r', owner: 'aiden' } } };
    IDX.state.memory.deleteChar('aiden', false);
    assert.equal(m.blocks.b1.source.owner, '');
    assert.equal(m.threads[0].source.owner, '');
    assert.equal(m.images.i1.source.owner, '');

    const dashKeys = new Set(IDX.contextDashboard().map(r => r.key));
    assert.ok(dashKeys.has('app-edit') && dashKeys.has('app-ai'));
    s.library = 'custom';
    s.customLibrary = { apps: [{ id: 'settings', label: 'Prefs', icon: '⚙️', color: '#555', type: 'settings' }] };
    assert.equal(IDX.homeApps().filter(a => a.type === 'settings').length, 1);
    s.library = 'default'; s.customLibrary = null;
    m.appProfiles.news = { kit: 'forum', label: 'Custom News' };
    assert.equal(IDX.appProfiles().find(a => a.id === 'news').kit, '');
    m.appProfiles.legacycustom = { source: 'custom', label: 'KeepMe', icon: '⭐', color: '#123456' };
    IDX.resetAppSkins();
    assert.equal(m.appProfiles.news.label, undefined);
    assert.equal(m.appProfiles.legacycustom.label, 'KeepMe');
    assert.equal(IDX.canFillApp({}), false);

    // Nit: pruneOrphanAppHistory doesn't keep x-plain for non-custom phone app entry
    const mPrune = { appProfiles: {}, phones: { a: { apps: [{ id: 'plain' }] } }, appHistory: { 'x-plain': [{ id: '1' }], plain: [{ id: '2' }] } };
    assert.equal(AP.pruneOrphanAppHistory(mPrune), 1);
    assert.equal(mPrune.appHistory['x-plain'], undefined);
    assert.ok(mPrune.appHistory.plain);

    // Nit: src/prompts.js has no literal conflict markers at column 0
    const promptsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'prompts.js'), 'utf8');
    assert.equal(/^(?:<{7}|={7}|>{7})/m.test(promptsSrc), false);

    // L11: snapshot() avoids JSON-serializing huge appHistory while preserving undoLast()
    const hugeRevHtml = '<div>' + 'H'.repeat(200_000) + '</div>';
    m.appHistory = { 'x-radio': [{ id: 'big1', at: 1, label: 'big', mode: 'create', html: hugeRevHtml, css: '', js: '', meta: { label: 'R' }, stats: { added: 1, removed: 0 } }] };
    IDX.state.undo = [];
    const origStringify = JSON.stringify;
    let sawHuge = false;
    JSON.stringify = function (val, ...rest) {
        const out = origStringify.call(this, val, ...rest);
        if (typeof out === 'string' && out.length > 150_000) sawHuge = true;
        return out;
    };
    try {
        stCtx.generateRaw = async () => '{"cast":[]}';
        await IDX.scanCast();
    } finally {
        JSON.stringify = origStringify;
    }
    assert.equal(sawHuge, false, 'snapshot() must not JSON.stringify appHistory');
    assert.equal(IDX.state.undo[0].data.appHistory, undefined);
    assert.equal(IDX.state.undo[0].appHistory['x-radio'][0].html, hugeRevHtml);
    m.appHistory['x-radio'].push({ id: 'big2', at: 2, label: 'later', mode: 'manual', html: '<p>2</p>', css: '', js: '', meta: {}, stats: { added: 1, removed: 0 } });
    m.appHistory['x-radio'][0].meta.label = 'MUTATED';
    assert.equal(IDX.undoLast(), true);
    assert.equal(m.appHistory['x-radio'].length, 1);
    assert.equal(m.appHistory['x-radio'][0].meta.label, 'R');
    assert.equal(m.appHistory['x-radio'][0].html, hugeRevHtml);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

const env = installStMock();
const { stCtx, toasts, setFetch } = env;

const AIP = await import('../src/ai-propose.js');
const AIG = await import('../src/ai-generators.js');
const PROF = await import('../src/profiles.js');
const LORE = await import('../src/lore.js');
const CANON = await import('../src/canon.js');
const BUD = await import('../src/budget.js');
const EPI = await import('../src/epistemic.js');
const MEM = await import('../src/memory.js');
const AM = await import('../src/asset-manifest.js');
const ARCS = await import('../src/arcs.js');
const EV = await import('../src/events.js');
const WORLD = await import('../src/world.js');
const WDES = await import('../src/world-design.js');
const RULES = await import('../src/rules.js');
const VAULT = await import('../src/vault.js');
const UI = await import('../src/ui.js');
const IDX = await import('../index.js');

const origMemSave = IDX.state.memory.save.bind(IDX.state.memory);

function makeDisk({ onReadFile = null, onUploadFile = null, onDeleteFile = null, supportDelete = false } = {}) {
    const files = new Map();
    const images = new Map();
    const uploads = [];
    const deletes = [];
    const handler = async (url, init = {}) => {
        const u = String(url);
        const method = String(init.method || 'GET').toUpperCase();
        if (u === '/api/files/upload' && method === 'POST') {
            const body = JSON.parse(init.body);
            if (onUploadFile) {
                const custom = await onUploadFile(body);
                if (custom) return custom;
            }
            const raw = Buffer.from(body.data, 'base64').toString('utf8');
            files.set(body.name, raw);
            uploads.push(body.name);
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        if (u === '/api/files/delete' && method === 'POST') {
            const body = JSON.parse(init.body || '{}');
            const p = String(body.path || '');
            const name = p.startsWith('user/files/') ? p.slice('user/files/'.length) : p;
            if (onDeleteFile) {
                const custom = await onDeleteFile(name, body);
                if (custom) return custom;
            }
            if (!supportDelete) return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
            files.delete(name);
            deletes.push(name);
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        const fm = /\/user\/files\/([^?]+)/.exec(u);
        if (fm) {
            const name = decodeURIComponent(fm[1]);
            if (onReadFile) {
                const custom = await onReadFile(name);
                if (custom) return custom;
            }
            if (!files.has(name)) return { ok: false, status: 404, text: async () => '' };
            const raw = files.get(name);
            return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) };
        }
        if (u === '/api/images/folders') return { ok: true, status: 200, json: async () => [...images.keys()] };
        if (u === '/api/images/list') {
            const b = JSON.parse(init.body || '{}');
            return { ok: true, status: 200, json: async () => (images.get(b.folder) || []) };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    };
    return {
        files, images, uploads, deletes, handler,
        putJson: (k, v) => files.set(k, JSON.stringify(v)),
        getJson: k => (files.has(k) ? JSON.parse(files.get(k)) : null),
    };
}

function resetSt({ chatId = 'p5-chat-1', disk = null } = {}) {
    if (IDX.state.askStartTimer) { clearTimeout(IDX.state.askStartTimer); IDX.state.askStartTimer = null; }
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    AIP.registerThemeProposeProvider(null);
    AIP.registerOptInAppsProvider(null);
    AIG.registerStorySetupOpener(null);
    toasts.length = 0;
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx.name1 = 'Alex';
    stCtx.name2 = 'Maya';
    stCtx._chatId = chatId;
    stCtx.getCharacterCardFields = () => ({ description: '', personality: '', scenario: '', persona: '' });
    stCtx.getWorldInfoNames = () => [];
    stCtx.loadWorldInfo = async () => null;
    stCtx.saveWorldInfo = async () => {};
    stCtx.updateWorldInfoList = async () => {};
    stCtx.callGenericPopup = async () => true;
    stCtx.generateRaw = async () => '{}';
    const d = disk || makeDisk();
    setFetch(d.handler);
    IDX.resetChatTransientState();
    const m = MEM.emptyMemory(chatId);
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = chatId;
    IDX.state.memory.files = null;
    IDX.state.memory.loadError = null;
    IDX.state.memory.save = () => {};
    const s = IDX.S();
    s.photos.autoScan = false;
    s.popout.open = false;
    return { m, s, disk: d };
}

/* ------------------------------------------------------------------ 1. ai-propose.js */

test('P5.1 ai-propose: sliceGraphemes and graphemeCount handle ZWJ, skin tones, flags, CJK, and empty', () => {
    const family = '👨‍👩‍👧‍👦';
    const wave = '👍🏽';
    const flags = '🇯🇵🇺🇸';
    const combining = 'e\u0301x';
    assert.ok(family.length > 4, 'ZWJ family exceeds UTF-16 slice(0, 4)');
    assert.equal(AIP.graphemeCount(family), 1);
    assert.equal(AIP.sliceGraphemes(family + '✨', 1), family);
    assert.equal(AIP.graphemeCount(wave), 1);
    assert.equal(AIP.sliceGraphemes(wave + 'ok', 1), wave);
    assert.equal(AIP.graphemeCount(flags), 2);
    assert.equal(AIP.sliceGraphemes(flags, 1), '🇯🇵');
    assert.equal(AIP.sliceGraphemes(combining, 1), 'e\u0301');
    assert.equal(AIP.graphemeCount('東京タワー'), 5);
    assert.equal(AIP.sliceGraphemes('東京タワー', 3), '東京タ');
    assert.equal(AIP.sliceGraphemes('', 3), '');
    assert.equal(AIP.sliceGraphemes(null, 1), '');
    assert.equal(AIP.sliceGraphemes('abc', 0), '');
    assert.equal(AIP.sliceGraphemes('abc', -2), '');
    assert.equal(AIP.graphemeCount(''), 0);
});

test('P5.1 ai-propose: computeTextDiff handles eq/add/del, line mode, and bounded truncation', () => {
    const same = AIP.computeTextDiff('hello world', 'hello world');
    assert.deepEqual(same, { ops: [{ type: 'eq', text: 'hello world' }], added: 0, removed: 0, truncated: false });

    const before = 'Maya lives in Boston and works late.';
    const after = 'Maya lives in Seattle and works early.';
    const d = AIP.computeTextDiff(before, after);
    assert.equal(d.truncated, false);
    assert.equal(d.added, 2);
    assert.equal(d.removed, 2);
    assert.equal(d.ops.filter(o => o.type !== 'add').map(o => o.text).join(''), before);
    assert.equal(d.ops.filter(o => o.type !== 'del').map(o => o.text).join(''), after);

    const ld = AIP.computeTextDiff('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n');
    assert.equal(ld.truncated, false);
    assert.equal(ld.added, 2);
    assert.equal(ld.removed, 1);

    const bigA = Array.from({ length: 80 }, (_, i) => `old${i}`).join(' ');
    const bigB = Array.from({ length: 80 }, (_, i) => `new${i}`).join(' ');
    const truncTok = AIP.computeTextDiff(bigA, bigB, { maxTokens: 20 });
    assert.equal(truncTok.truncated, true);
    assert.ok(truncTok.added > 0 && truncTok.removed > 0);

    const truncChar = AIP.computeTextDiff('x'.repeat(200), 'y'.repeat(200), { maxChars: 64 });
    assert.equal(truncChar.truncated, true);
});

test('P5.1 ai-propose: collectProposalSources respects caps, FILL_SOURCES map, hideFromMe, secret names, and credentials', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'sk-supersecretkey1234567890';
    s.ai.customUrl = 'https://private-llm.example.invalid/v1';
    m.cast.vesper = {
        id: 'vesper', name: 'Vesper', kind: 'character', bio: 'Night courier',
        secret: { names: ['Elena Vance'], knownBy: [], revealed: false },
        persona: { outer: 'Calm', secrets: 'Stole the cipher disk' },
    };
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character', bio: 'Harbor clerk' };
    m.cast.ghost = {
        id: 'ghost', name: 'Ghost', kind: 'mystery',
        mystery: {
            linkedTo: 'bob', revealed: false, hideFromMe: true,
            truth: 'obsidian_harbor_mastermind', motive: 'sink_the_ledger',
            endgame: 'vanish_at_dawn', knows: 'vault_pin_8821', voice: 'terse', hints: 'subtle',
        },
    };
    m.worldSheet = WORLD.normalizeSheet({
        sections: {
            setting: { text: 'Rainy coastal metropolis' },
            offlimits: { text: 'HIDDEN_OFFLIMITS_FACT', hidden: true },
        },
    });
    m.quests = [ARCS.newArc({ id: 'q1', name: 'Harbor', lockLabel: 'Missing freight', premise: 'SECRET_ARC_PREMISE_99' })];
    m.worldDesign = { era: '2090s', motif: 'wet neon', palette: { accent: '#00aaff' } };

    stCtx.getCharacterCardFields = () => ({
        description: 'Vesper (Elena Vance) patrols the docks. Ghost is really Bob. api_key=MY_KEY_999 password="hunter2" sk-supersecretkey1234567890 https://private-llm.example.invalid/v1',
        personality: 'Guarded',
        scenario: 'Rainstorm. ' + 'A'.repeat(400),
        persona: 'Alex is an investigative reporter.',
    });
    stCtx.chatMetadata = { world_info: 'CityLore' };
    stCtx.loadWorldInfo = async name => name === 'CityLore' ? {
        entries: {
            1: { uid: 1, comment: 'Docks', key: ['docks'], content: 'Pier 9 stays open late. obsidian_harbor_mastermind.' },
            2: { uid: 2, comment: 'Private', key: ['priv'], content: 'PRIVATE_BOB_ONLY' },
            3: { uid: 3, comment: 'Off', key: ['off'], content: 'DISABLED_ENTRY', disable: true },
        },
    } : null;
    m.loreMap['CityLore::2'] = { knowers: ['bob'], source: 'characters', charId: 'bob', chatId: m.chatId };
    stCtx.chat = [{ name: 'Maya', mes: 'Hello <think>HIDDEN_THINK</think><filter="notes">HIDDEN_NOTE</filter> world.' }];

    const col = await IDX.collectProposalSources({
        sources: { card: true, persona: true, lore: true, messages: true, world: true, cast: true, arcs: true, design: true },
        caps: { card: 260 },
        tokenCaps: { persona: 20 },
    });
    assert.equal(col.sources.length, AIP.PROPOSE_SOURCES.length);
    const cardSrc = col.sources.find(x => x.id === 'card');
    assert.ok(cardSrc.chars <= 260);
    const personaSrc = col.sources.find(x => x.id === 'persona');
    assert.ok(personaSrc.chars <= 80 && personaSrc.available);
    assert.ok(col.text.includes('Pier 9 stays open late'));
    assert.ok(col.text.includes('Rainy coastal metropolis'));
    assert.ok(col.text.includes('Missing freight'));
    assert.ok(col.text.includes('2090s'));
    for (const forbidden of [
        'Elena Vance', 'Elena', 'Vance', 'Stole the cipher disk',
        'obsidian_harbor_mastermind', 'sink_the_ledger', 'vanish_at_dawn', 'vault_pin_8821',
        'linkedTo: bob', 'Ghost is really Bob', 'HIDDEN_OFFLIMITS_FACT', 'SECRET_ARC_PREMISE_99',
        'PRIVATE_BOB_ONLY', 'DISABLED_ENTRY', 'HIDDEN_THINK', 'HIDDEN_NOTE',
        'sk-supersecretkey1234567890', 'private-llm.example.invalid', 'MY_KEY_999', 'hunter2',
    ]) {
        assert.ok(!col.text.includes(forbidden), `Leaked forbidden string: ${forbidden}`);
    }

    // Opting into includeHiddenMystery without redactLog STILL fails closed
    const noRedact = await IDX.collectProposalSources({ sources: ['cast'], includeHiddenMystery: true, redactLog: false });
    assert.ok(!noRedact.text.includes('obsidian_harbor_mastermind'));
    assert.ok(!noRedact.text.includes('linkedTo: bob'));

    // Opting in WITH redactLog: true includes it in text, keeps snippet masked, still strips credentials
    const opted = await IDX.collectProposalSources({ sources: ['cast'], includeHiddenMystery: true, redactLog: true });
    assert.equal(opted.redacted, true);
    assert.ok(opted.text.includes('obsidian_harbor_mastermind'));
    assert.ok(opted.text.includes('linkedTo: bob'));
    const castRow = opted.sources.find(x => x.id === 'cast');
    assert.ok(!castRow.snippet.includes('obsidian_harbor_mastermind'));
    const loreRow = opted.sources.find(x => x.id === 'lore');
    assert.equal(loreRow.containsSecret, true);
    assert.equal(loreRow.redacted, true);
    assert.ok(!loreRow.snippet.includes('obsidian_harbor_mastermind'));
    const cardRow = opted.sources.find(x => x.id === 'card');
    assert.equal(cardRow.redacted, true);
    assert.ok(!cardRow.text.includes('Ghost is really Bob'));
    assert.ok(!cardRow.snippet.includes('Ghost is really Bob'));
    const optedBoth = await IDX.collectProposalSources({ sources: ['cast'], includeSecrets: true, includeHiddenMystery: true, redactLog: true });
    const cardBoth = optedBoth.sources.find(x => x.id === 'card');
    assert.equal(cardBoth.containsSecret, true);
    assert.equal(cardBoth.snippet, '[Hidden — spoiler-safe]');
    assert.ok(!cardBoth.snippet.includes('Elena Vance'));
});

test('P5.1 ai-propose: estimateProposalTokens makes 0 AI calls, computes tier/cost/profile/overContext', () => {
    const { s } = resetSt();
    let aiCalls = 0;
    stCtx.generateRaw = async () => { aiCalls++; return '{}'; };
    stCtx.extensionSettings.connectionManager = { profiles: [{ id: 'p-strong', name: 'My Strong Model' }] };
    s.ai.tiers.strong.source = 'profile';
    s.ai.tiers.strong.profileId = 'p-strong';
    s.ai.tiers.strong.inPrice = 2;
    s.ai.tiers.strong.outPrice = 10;
    s.ai.tiers.strong.maxContextChars = 400;
    s.ai.tiers.strong.customKey = 'NEVER_EXPOSE';
    s.ai.tiers.strong.customUrl = 'https://secret.invalid';

    const sources = {
        sources: [
            { id: 'card', selected: true, chars: 200, tokens: 50, text: 'a'.repeat(200) },
            { id: 'lore', selected: false, chars: 800, tokens: 200, text: 'b'.repeat(800) },
        ],
        text: 'a'.repeat(200),
    };
    const est = IDX.estimateProposalTokens({ kind: 'world', system: 'S'.repeat(40), user: 'U'.repeat(40) + sources.text, sources, maxTokens: 500, calls: 2 });
    assert.equal(aiCalls, 0);
    assert.equal(est.tier, 'strong');
    assert.equal(est.profile, 'My Strong Model');
    assert.equal(est.calls, 2);
    assert.deepEqual(est.perSource, { card: 50, lore: 0 });
    assert.equal(est.perCallInputTokens, 10 + 60); // no double counting of sources.text
    assert.equal(est.inputTokens, 140);
    assert.equal(est.outputTokens, 1000);
    assert.equal(est.totalTokens, 1140);
    assert.ok(Math.abs(est.cost - ((140 * 2 + 1000 * 10) / 1e6)) < 1e-9);
    assert.equal(est.overContext, false);
    assert.ok(!JSON.stringify(est).includes('NEVER_EXPOSE'));
    assert.ok(!JSON.stringify(est).includes('secret.invalid'));

    const over = IDX.estimateProposalTokens({ kind: 'world', system: 'S'.repeat(100), user: 'U'.repeat(500), maxTokens: 200 });
    assert.equal(over.overContext, true);
    assert.match(over.warning, /maxContext|context cap/i);

    s.ai.tiers.fast.inPrice = 0;
    s.ai.tiers.fast.outPrice = 0;
    const freeEst = IDX.estimateProposalTokens({ kind: 'scan', system: 'hi', user: 'yo', maxTokens: 100 });
    assert.equal(freeEst.isFree, true);
    assert.equal(freeEst.cost, 0);
});

test('P5.1 ai-propose: typed items, summarizeValue (no raw JSON), and BAD_KEYS sanitization', () => {
    const polluted = JSON.parse('{"key":"bio","type":"record","now":null,"proposed":{"ok":"yes","__proto__":{"polluted":1},"constructor":"bad","prototype":"bad"},"meta":{"__proto__":{"x":1}}}');
    const it = AIP.normalizeProposalItem(polluted);
    assert.equal(Object.prototype.hasOwnProperty.call(it.proposed, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(it.proposed, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(it.proposed, 'prototype'), false);
    assert.equal(({}).polluted, undefined);
    assert.equal(AIP.normalizeProposalItem({ key: '__proto__', proposed: 'x' }), null);
    assert.equal(AIP.normalizeProposalItem({ key: 'constructor', proposed: 'x' }), null);

    const samples = [
        { key: 'b', type: 'bubbles', now: null, proposed: { own: '#112233', theirs: '#445566' } },
        { key: 'a', type: 'activity', now: null, proposed: { groups: 80, social: 20, reacts: 60 } },
        { key: 'f', type: 'feeling', now: null, proposed: { a: 'maya', b: 'leo', trust: 10, warmth: 15, tension: 90 } },
        { key: 's', type: 'appSkin', now: null, proposed: { id: 'chats', label: 'Ping', icon: '💬', color: '#22c55e' } },
        { key: 'm', type: 'mystery', now: null, redacted: true, proposed: { name: 'Cipher', mystery: { hideFromMe: true, truth: 'TOP_SECRET', linkedTo: 'bob', hints: 'faint' } } },
        { key: 'e', type: 'entity', now: null, proposed: { type: 'news', reach: 'city', style: 'terse', topics: 'transit' } },
        { key: 't', type: 'text', now: 'old line', proposed: 'new line' },
        { key: 'u', type: 'text', now: null, proposed: '' },
    ];
    const diffs = AIP.diffProposalItems(samples);
    for (const d of diffs) {
        assert.ok(!d.proposedSummary.startsWith('{'), `Raw JSON in summary for ${d.type}: ${d.proposedSummary}`);
        assert.ok(!d.proposedSummary.includes('TOP_SECRET'));
        assert.ok(!d.proposedSummary.includes('bob'));
    }
    assert.equal(diffs.find(d => d.key === 't').changed, true);
    assert.ok(diffs.find(d => d.key === 't').textDiff.added === 1);
    assert.equal(diffs.find(d => d.key === 'u').changed, false);
});

test('P5.1 ai-propose: createProposalUndoStack sync/async, epoch/mem guards, and clear on reset', async () => {
    const stack = AIP.createProposalUndoStack({ max: 2 });
    const m1 = { id: 1 };
    const m2 = { id: 2 };
    const log = [];
    const id0 = stack.push({ label: 'evicted', kind: 'k', chatId: 'c1', chatEpoch: 1, mem: m1, undo: () => log.push(0) });
    const id1 = stack.push({ label: 'sync', kind: 'k', chatId: 'c1', chatEpoch: 1, mem: m1, undo: () => log.push(1) });
    const id2 = stack.push({ label: 'async', kind: 'k', chatId: 'c1', chatEpoch: 1, mem: m1, undo: async () => { await Promise.resolve(); log.push(2); } });
    assert.equal(stack.list().length, 2);
    assert.equal((await stack.undo(id0, { chatEpoch: 1, mem: m1 })).reason, 'not-found');

    // Mismatched epoch and mem must refuse without running undo
    assert.equal((await stack.undo(id2, { chatEpoch: 2, mem: m1 })).aborted, true);
    assert.equal((await stack.undo(id2, { chatEpoch: 1, mem: m2 })).aborted, true);
    assert.deepEqual(log, []);

    assert.equal((await stack.undo(id2, { chatEpoch: 1, mem: () => m1, chatId: 'c1' })).ok, true);
    assert.equal((await stack.undo(id1, { chatEpoch: 1, mem: m1, chatId: 'c1' })).ok, true);
    assert.deepEqual(log, [2, 1]);

    // resetChatTransientState and recoverFromBackup clear host proposalUndo
    const disk = makeDisk();
    const { m } = resetSt({ chatId: 'p5-undo-reset', disk });
    IDX.state.proposalUndo.push({ label: 'x', kind: 'k', chatEpoch: IDX.state.chatEpoch, mem: m, undo: () => {} });
    assert.equal(IDX.proposalUndoList().length, 1);
    IDX.resetChatTransientState();
    assert.equal(IDX.proposalUndoList().length, 0);

    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };
    const bk = await IDX.writeBackup();
    assert.equal(bk.ok, true);
    IDX.state.proposalUndo.push({ label: 'y', kind: 'k', chatEpoch: IDX.state.chatEpoch, mem: IDX.state.memory.mem, undo: () => {} });
    assert.equal(IDX.proposalUndoList().length, 1);
    const rec = await IDX.recoverFromBackup({ save: false });
    assert.equal(rec.ok, true);
    assert.equal(IDX.proposalUndoList().length, 0);
});

test('P5.1 ai-propose: API_MIX_PRESETS (free/hybrid/full) preserve credentials, honor settingsScope, and undo', async () => {
    const { m, s } = resetSt();
    assert.deepEqual(Object.keys(AIP.API_MIX_PRESETS), ['free', 'hybrid', 'full']);
    s.ai.customKey = 'root-secret-key';
    s.ai.customUrl = 'https://root.example.invalid/v1';
    s.ai.tiers.fast.customKey = 'fast-secret-key';
    s.ai.tiers.fast.customUrl = 'https://fast.example.invalid/v1';
    s.ai.tiers.coding.customKey = 'code-secret-key';

    const prev = IDX.previewApiMixPreset('hybrid', { tierProfiles: { fast: 'prof-free', coding: 'prof-code' } });
    const prevJson = JSON.stringify(prev);
    assert.ok(!prevJson.includes('secret-key') && !prevJson.includes('example.invalid'));
    assert.ok(prev.some(it => it.key === 'ai.tierByKind'));

    // Apply in chat scope -> global stays untouched, override is created, undo clears override
    const origGlobalCtx = IDX.rawSettings().ai.contextMessages;
    IDX.state.settingsScope = 'chat';
    const rFree = IDX.applyApiMixPreset('free', { tierProfiles: { fast: 'prof-free' } });
    assert.equal(rFree.ok, true);
    assert.ok(rFree.undoId);
    assert.equal(IDX.S().ai.contextMessages, 4);
    assert.equal(IDX.S().ai.tierByKind.events, 'fast');
    assert.equal(IDX.S().ai.tiers.fast.profileId, 'prof-free');
    assert.equal(IDX.rawSettings().ai.contextMessages, origGlobalCtx);
    assert.equal(IDX.rawSettings().ai.tiers.fast.customKey, 'fast-secret-key');
    assert.equal(IDX.rawSettings().ai.tiers.fast.customUrl, 'https://fast.example.invalid/v1');
    assert.ok(!JSON.stringify(m.settingsOverride || {}).includes('secret-key'));

    const u1 = await IDX.undoProposal(rFree.undoId);
    assert.equal(u1.ok, true);
    assert.equal(IDX.S().ai.contextMessages, origGlobalCtx);
    assert.equal(IDX.isOverridden('ai.contextMessages'), false);
    assert.equal(IDX.isOverridden('ai.tiers.fast.profileId'), false);

    // Apply hybrid and full in global scope
    IDX.state.settingsScope = 'global';
    const rHyb = IDX.applyApiMixPreset('hybrid', { tierProfiles: { fast: 'pf', standard: 'ps', strong: 'pst', coding: 'pc' } });
    assert.equal(rHyb.ok, true);
    assert.equal(IDX.S().ai.tierByKind.watcher, 'fast');
    assert.equal(IDX.S().ai.tierByKind.expand, 'standard');
    assert.equal(IDX.S().ai.tierByKind.world, 'strong');
    assert.equal(IDX.S().ai.tierByKind.apps, 'coding');
    assert.equal(IDX.rawSettings().ai.tiers.coding.customKey, 'code-secret-key');

    const rFull = IDX.applyApiMixPreset('full');
    assert.equal(rFull.ok, true);
    assert.equal(IDX.S().ai.contextMessages, 14);
    assert.equal(IDX.S().ai.appTokens, 12000);
    assert.equal(IDX.rawSettings().ai.customKey, 'root-secret-key');
    assert.equal((await IDX.undoProposal(rFull.undoId)).ok, true);
    assert.equal(IDX.S().ai.contextMessages, 8);
});

test('P5.1 ai-propose: Phase 6A theme & Phase 6C opt-in apps extension hooks', async () => {
    const { m, disk } = resetSt();
    stCtx.characters = [{ name: 'Maya', avatar: 'maya.png' }];
    stCtx.characterId = 0;
    assert.throws(() => AIP.registerThemeProposeProvider('bad'));
    assert.throws(() => AIP.registerOptInAppsProvider('bad'));

    let appliedWallet = null;
    AIP.registerOptInAppsProvider(() => [{
        id: 'wallet', label: 'Wallet', icon: '💳', desc: 'Balances & receipts', enabled: false,
        apply: on => { appliedWallet = on; return { undo: () => { appliedWallet = false; } }; },
    }]);
    AIP.registerThemeProposeProvider({
        id: 'p6a-test',
        extraApps: () => [{ id: 'wallet', type: 'wallet', label: 'Wallet', icon: '💳', color: '#10b981' }],
        promptHint: () => 'Also return "pack": "cyberpunk".',
        parseItems: j => j.pack ? [{ id: 'theme:pack', key: 'theme:pack', label: 'Theme pack', type: 'select', now: 'modern', proposed: j.pack, checked: true }] : [],
        applyItems: async items => ({ appliedCount: items.length, themePatch: { pack: items[0].proposed } }),
    });

    assert.ok(IDX.propose.optInApps().some(a => a.id === 'wallet'));
    let seenSys = '';
    stCtx.generateRaw = async req => {
        seenSys = req.systemPrompt || '';
        return JSON.stringify({ pack: 'cyberpunk', apps: [{ id: 'wallet', label: 'CredVault', icon: '💎', color: '#14b8a6' }] });
    };
    const res = await IDX.proposeAppTheme({ target: 'card' });
    assert.equal(res.ok, true);
    assert.ok(seenSys.includes('cyberpunk'));
    assert.ok(res.proposal.items.some(i => i.id === 'theme:pack'));
    const ap = await IDX.applyProposal(res.proposal);
    assert.equal(ap.ok, true);
    const saved = disk.getJson(AM.cardThemeFile('maya.png'));
    assert.equal(saved.pack, 'cyberpunk');
    assert.equal(saved.appSkins.wallet.label, 'CredVault');

    // Step 5 applies provider opt-in app
    stCtx.generateRaw = async () => JSON.stringify({ apps: [], optInApps: { wallet: true } });
    const s5 = await IDX.proposeSetupStep(5);
    const s5Ap = await IDX.applySetupStep(5, s5.proposal);
    assert.equal(s5Ap.ok, true);
    assert.equal(appliedWallet, true);
    assert.equal((await IDX.undoProposal(s5Ap.undoId)).ok, true);
    assert.equal(appliedWallet, false);
    assert.equal(m.appSkins, undefined);

    AIP.registerThemeProposeProvider(null);
    AIP.registerOptInAppsProvider(null);
    assert.equal(AIP.getThemeProposeProvider(), null);
    assert.equal(AIP.getOptInAppsProvider(), null);
});

/* ------------------------------------------------------------------ 2. 5-Step Story Setup Wizard */

test('P5.1 wizard: Steps 1-4 (basics, world, cast+web unclamped, social+NPCs) with undo', async () => {
    const { m, s } = resetSt();
    m.worldSheet = WORLD.normalizeSheet({
        sections: {
            setting: { text: 'Sun-baked desert outpost near Phoenix' },
            offlimits: { text: 'arctic tundra glacier', hidden: true },
            slang: { text: 'LOCKED_SLANG', locked: true },
        },
    });
    assert.equal(AIG.guessStoryClimate(m), 'desert');

    // Step 1: basics (with estimateOnly first -> 0 AI calls)
    let calls = 0;
    stCtx.generateRaw = async () => { calls++; return '{}'; };
    const est1 = await IDX.proposeSetupStep(1, { estimateOnly: true });
    assert.equal(est1.ok, true);
    assert.equal(est1.estimateOnly, true);
    assert.equal(calls, 0);

    stCtx.generateRaw = async () => JSON.stringify({
        mmdd: '10-15', time: '19:45', weekday: 'Thursday', climate: '', units: 'F', hemisphere: 'north',
        style: { perspective: 'thirdLimited', plot: 'epic', narrator: 'unreliable', world: 'immersive', strictPov: true },
    });
    const p1 = await IDX.proposeSetupStep('basics', { preset: 'free' });
    assert.equal(p1.ok, true);
    assert.equal(p1.proposal.items.find(i => i.key === 'climate').proposed, 'desert');
    assert.equal(m.startSet, undefined, 'propose must not mutate m');
    m.sharedSeq = { 'p:weather': 3 };
    m.sharedSeen = { 'p:weather': 2 };
    m.phones = { alex: { seenSeq: { 'p:weather': 2, other: 9 } } };
    const origUnits = s.weather.units;
    const origPerspective = s.style.perspective;
    const origStrictPov = s.style.strictPov;
    const origCtxMsgs = s.ai.contextMessages;
    const origImgStyle = s.images.style;
    const a1 = await IDX.applySetupStep('basics', p1.proposal);
    assert.equal(a1.ok, true);
    assert.equal(m.startSet, true);
    assert.equal(m.clock.time, '19:45');
    assert.equal(m.weather.climate, 'desert');
    assert.equal(s.weather.units, 'F');
    assert.equal(s.style.perspective, 'thirdLimited');
    assert.equal(s.style.strictPov, true);
    assert.equal(s.ai.contextMessages, 4);
    assert.ok(m.setupSteps.basics);

    // Step 2: world (locked section preserved)
    stCtx.generateRaw = async () => JSON.stringify({
        worldSheet: { setting: 'Red-rock desert city', slang: 'OVERWRITE_ATTEMPT', offlimits: 'No aliens' },
        worldDesign: { era: 'near-future', motif: 'dusty brass', surfaceMode: 'light', palette: { bg: '#f5efe6', surface: '#ffffff', ink: '#1f1a17', accent: '#c2410c' } },
        brands: { networkName: 'DuneTel', chatAppName: 'Relay', socialAppName: 'Mirage', location: 'Red Mesa' },
        imageStyle: { style: 'warm dusty 35mm candid photo' },
    });
    const p2 = await IDX.proposeSetupStep(2);
    assert.equal(p2.ok, true);
    assert.equal(p2.proposal.items.find(i => i.key === 'worldSheet.slang').disabled, true);
    const a2 = await IDX.applySetupStep(2, p2.proposal);
    assert.equal(a2.ok, true);
    assert.equal(m.worldSheet.sections.slang.text, 'LOCKED_SLANG');
    assert.equal(m.worldSheet.sections.offlimits.hidden, true);
    assert.equal(m.worldDesign.era, 'near-future');
    assert.equal(m.world.networkName, 'DuneTel');
    assert.equal(s.images.style, 'warm dusty 35mm candid photo');

    // Step 3: cast from card + persona + lorebook + chat, Web NOT clamped to ±15
    stCtx.getCharacterCardFields = () => ({ description: 'CARD_MAYA_DESC', persona: 'PERSONA_ALEX_DESC' });
    stCtx.chatMetadata = { world_info: 'CastBook' };
    stCtx.loadWorldInfo = async () => ({ entries: { 1: { uid: 1, comment: 'Rival', content: 'LORE_KAI_RIVAL' } } });
    stCtx.chat = [{ name: 'Maya', mes: 'CHAT_OPENING_LINE' }];
    let seenPrompt = '';
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({
            cast: [
                { id: 'maya', name: 'Maya', kind: 'character', bio: 'Pilot', role: 'courier' },
                { id: 'kai', name: 'Kai', kind: 'character', bio: 'Rival pilot', role: 'ace' },
            ],
            feelings: [
                { a: 'maya', b: 'kai', trust: 8, warmth: 12, tension: 92, rel: 'rival' },
                { a: 'kai', b: 'maya', trust: 94, warmth: 98, tension: 5, rel: 'crush' },
            ],
            knows: [{ a: 'maya', b: 'kai', text: 'Won the canyon race', depth: 'firsthand', source: 'last season', with: [] }],
            threads: [{ parties: ['maya', 'kai'], text: 'Unpaid fuel bet', locked: true, lockLabel: 'Canyon bet' }],
        });
    };
    const p3 = await IDX.proposeSetupStep(3);
    assert.equal(p3.ok, true);
    for (const tok of ['CARD_MAYA_DESC', 'PERSONA_ALEX_DESC', 'LORE_KAI_RIVAL', 'CHAT_OPENING_LINE']) {
        assert.ok(seenPrompt.includes(tok), `Missing source token in Step 3: ${tok}`);
    }
    assert.equal(Object.keys(m.cast).length, 0, 'Step 3 propose must not mutate cast');
    const a3 = await IDX.applySetupStep(3, p3.proposal);
    assert.equal(a3.ok, true);
    assert.deepEqual(m.cast.maya.feel.kai, { trust: 8, warmth: 12, tension: 92 });
    assert.deepEqual(m.cast.kai.feel.maya, { trust: 94, warmth: 98, tension: 5 });
    assert.equal(m.cast.maya.knows.kai[0].depth, undefined);
    assert.equal(m.cast.maya.knows.kai[0].source, undefined);
    assert.equal(m.cast.maya.knows.kai[0].from, 'last season');
    assert.equal(m.cast.maya.num.kai, false, 'REL_NO_NUMBER (rival) sets num=false');
    assert.equal(m.threads.length, 1);

    // scanCast({ sources, proposeOnly: true }) does not mutate
    const sc = await IDX.scanCast({ sources: ['card', 'lore'], proposeOnly: true });
    assert.equal(sc.ok, true);
    assert.ok(sc.proposal.items.some(i => i.id === 'cast:maya'));

    // Step 4: social (NPCs/entities with role/places/area/entity.*, networks, groups)
    stCtx.generateRaw = async () => JSON.stringify({
        npcs: [
            { id: 'sal', name: 'Sal', kind: 'npc', role: 'mechanic', places: 'Hangar 4, Diner', area: 'East Mesa', bio: 'Fixes engines' },
            { id: 'dispatch', name: 'Mesa Dispatch', kind: 'entity', role: 'transit authority', area: 'Red Mesa', entity: { type: 'org', reach: 'all pilots', style: 'terse', topics: 'flight lanes' } },
        ],
        networks: [{ id: 'pilots', name: 'Mesa Pilots', type: 'guild', about: 'Local flyers', members: [{ id: 'maya', role: 'lead' }, { id: 'kai', role: 'member' }, { id: 'sal', role: 'crew' }] }],
        groups: [{ name: 'Hangar Banter', members: ['maya', 'kai', 'sal'], vibe: 'team', desc: 'Shift chatter', icon: '✈️', network: 'pilots' }],
    });
    const p4 = await IDX.proposeSetupStep(4);
    const a4 = await IDX.applySetupStep(4, p4.proposal);
    assert.equal(a4.ok, true);
    assert.equal(m.cast.sal.role, 'mechanic');
    assert.equal(m.cast.sal.places, 'Hangar 4, Diner');
    assert.equal(m.cast.dispatch.entity.type, 'org');
    assert.equal(m.cast.dispatch.hasPhone, false);
    assert.ok(m.cast.maya.networks.pilots);
    assert.ok(m.groups.some(g => g.name === 'Hangar Banter' && g.members.includes('sal')));
    assert.equal((await IDX.undoProposal(a4.undoId)).ok, true);
    assert.equal(m.cast.sal, undefined);
    assert.equal(m.networks.length, 0);
    // B-T3: undo Steps 3, 2, and 1 and verify restored state (incl. sharedSeq/sharedSeen/seenSeq['p:weather'])
    assert.equal((await IDX.undoProposal(a3.undoId)).ok, true);
    assert.deepEqual(Object.keys(m.cast), []);
    assert.equal(m.threads, undefined);
    assert.equal(m.setupSteps.cast, undefined);
    assert.equal((await IDX.undoProposal(a2.undoId)).ok, true);
    assert.equal(m.worldSheet.sections.setting.text, 'Sun-baked desert outpost near Phoenix');
    assert.equal(m.worldDesign, null);
    assert.notEqual(m.world.networkName, 'DuneTel');
    assert.equal(s.images.style, origImgStyle);
    assert.equal(m.setupSteps.world, undefined);
    m.phones.alex.seenSeq['p:weather'] = 99;
    m.phones.alex.seenSeq.other = 12;
    assert.equal((await IDX.undoProposal(a1.undoId)).ok, true);
    assert.equal(m.startSet, undefined);
    assert.equal(m.setupSteps, undefined);
    assert.deepEqual(m.sharedSeq, { 'p:weather': 3 });
    assert.deepEqual(m.sharedSeen, { 'p:weather': 2 });
    assert.equal(m.phones.alex.seenSeq['p:weather'], 2);
    assert.equal(m.phones.alex.seenSeq.other, 12);
    assert.equal(s.weather.units, origUnits);
    assert.equal(s.style.perspective, origPerspective);
    assert.equal(s.style.strictPov, origStrictPov);
    assert.equal(s.ai.contextMessages, origCtxMsgs);
});

test('P5.1 wizard Step 5 & appTheme: starters default OFF, ZWJ emoji, weather/calendar, card/group/chat precedence & corrupt guard', async () => {
    let corruptRead = false;
    const disk = makeDisk({
        onReadFile: async name => corruptRead && name.endsWith('__theme.json')
            ? { ok: true, status: 200, text: async () => '{bad', json: async () => { throw new SyntaxError('bad json'); } }
            : null,
    });
    const { m, s } = resetSt({ disk });
    s.feeds.schedule.calendar.mode = 'every';
    assert.ok(IDX.APP_PURPOSE.weather && IDX.APP_PURPOSE.calendar);

    const family = '👨‍👩‍👧‍👦';
    let seenThemePrompt = '';
    stCtx.generateRaw = async req => {
        seenThemePrompt = req.prompt;
        return JSON.stringify({
            apps: [
                { id: 'chats', label: 'FamilyCircleMessengerLong', icon: family + '🔥', color: '#0ea5e9' },
                { id: 'weather', label: 'SkyWatch', icon: '🌦️', color: '#38bdf8' },
                { id: 'calendar', label: 'Chrono', icon: '📅', color: '#f97316' },
            ],
            events: [{ name: 'Dust Storm', enabled: true, prompt: 'Storm hits.' }],
            rules: [{ name: 'Night Ping', enabled: true, then: { action: 'notify', text: 'Curfew' } }],
            feeds: [{ key: 'forum', mode: 'day', every: 5, tokens: 1200, focus: 'racing' }],
            arcs: [{ name: 'Lost Signal', enabled: true, status: 'active', premise: 'Relay sabotaged', lockLabel: 'Static spikes' }],
        });
    };

    const p5 = await IDX.proposeSetupStep(5, { target: 'card' });
    assert.equal(p5.ok, true);
    assert.ok(seenThemePrompt.includes(IDX.APP_PURPOSE.weather));
    assert.ok(seenThemePrompt.includes(IDX.APP_PURPOSE.calendar));
    const chatSkin = p5.proposal.items.find(i => i.id === 'skin:chats');
    assert.equal(chatSkin.proposed.icon, family);
    assert.equal(AIP.graphemeCount(chatSkin.proposed.label), 16);

    // ALL starter automations, feeds, and arcs MUST default checked: false and enabled: false / OFF
    for (const type of ['event', 'rule', 'feed', 'arc']) {
        const rows = p5.proposal.items.filter(i => i.type === type);
        assert.ok(rows.length > 0, `Expected ${type} starter`);
        for (const r of rows) {
            assert.equal(r.checked, false, `${type} must default checked: false`);
            assert.equal(r.proposed.enabled, false, `${type} must default enabled: false`);
            if (type === 'feed') assert.equal(r.proposed.mode, 'off');
            if (type === 'arc') assert.equal(r.proposed.status, 'dormant');
        }
    }

    // No active card/group -> clear error
    const noCard = await IDX.applySetupStep(5, p5.proposal, { target: 'card' });
    assert.equal(noCard.ok, false);
    assert.match(noCard.error, /No active character card or group/i);

    // Active card with pre-existing Phase 6A keys -> preserved; chat m.appSkins wins over card theme
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_v2.png' }];
    stCtx.characterId = 0;
    const cardFile = AM.cardThemeFile('maya_v2.png');
    disk.putJson(cardFile, { schema: 'phonesim-theme/v1', styled: { bezel: 'brass' }, appSkins: { news: { label: 'OldWire' } } });

    // Corrupt read must NOT overwrite
    corruptRead = true;
    const badRead = await IDX.readActiveCardTheme({ silent: true });
    assert.equal(badRead.ok, false);
    assert.equal(badRead.corrupt, true);
    const badSave = await IDX.applySetupStep(5, p5.proposal, { target: 'card' });
    assert.equal(badSave.ok, false);
    assert.equal(badSave.corrupt, true);
    assert.equal(badSave.needsForce, true);
    corruptRead = false;

    const a5 = await IDX.applySetupStep(5, p5.proposal, { target: 'card' });
    assert.equal(a5.ok, true);
    assert.equal(m.events.length, 0);
    assert.equal(m.rules.length, 0);
    assert.equal(m.quests.length, 0);
    const savedCard = disk.getJson(cardFile);
    assert.equal(savedCard.schema, 'phonesim-theme/v1');
    assert.deepEqual(savedCard.styled, { bezel: 'brass' });
    assert.equal(savedCard.appSkins.news.label, 'OldWire');
    assert.equal(savedCard.appSkins.chats.icon, family);
    assert.equal(IDX.homeApps().find(a => a.id === 'weather').label, 'SkyWatch');

    // Chat-level m.appSkins wins over card-level appSkins
    m.appSkins = { weather: { label: 'ChatSky' } };
    assert.equal(IDX.homeApps().find(a => a.id === 'weather').label, 'ChatSky');
    assert.equal(IDX.homeApps().find(a => a.id === 'calendar').label, 'Chrono');

    // Async undo restores previous card theme file
    const u5 = await IDX.undoProposal(a5.undoId);
    assert.equal(u5.ok, true);
    assert.equal(disk.getJson(cardFile).appSkins.chats, undefined);
    assert.equal(disk.getJson(cardFile).appSkins.news.label, 'OldWire');

    // Group theme target + legacy themeAppsAI returning count
    stCtx.groupId = 'grp42';
    stCtx.groups = [{ id: 'grp42', name: 'Crew' }];
    const n = await IDX.themeAppsAI('sci-fi', { target: 'card' });
    assert.equal(n, 3);
    assert.ok(disk.getJson(AM.groupThemeFile('grp42')).appSkins.weather.label === 'SkyWatch');
    assert.equal(IDX.cardThemeInfo().kind, 'group');

    // themeAppsAI proposeOnly does not mutate
    const beforeSkins = JSON.stringify(m.appSkins);
    const po = await IDX.themeAppsAI('noir', { proposeOnly: true, target: 'chat' });
    assert.equal(po.ok, true);
    assert.equal(JSON.stringify(m.appSkins), beforeSkins);
});

/* ------------------------------------------------------------------ 3. Feature generators */

test('P5.1 generators: style, secretBrief (+ leakWarning & redactLog), webSeed, networksGroups', async () => {
    const { m, s } = resetSt();
    m.cast.vesper = {
        id: 'vesper', name: 'Vesper', kind: 'character',
        secret: { names: ['Elena Vance'], knownBy: [], revealed: false },
        persona: { outer: 'Cool', secrets: 'Actually Elena Vance, former archivist.' },
    };
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character' };
    m.cast.carol = { id: 'carol', name: 'Carol', kind: 'character' };
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { linkedTo: 'bob', hideFromMe: true, truth: 'Bob is Ghost' } };
    m.quests = [ARCS.newArc({ id: 'q1', name: 'Vault', premise: 'The vault key was stolen by the mayor.' })];

    // style
    stCtx.generateRaw = async () => JSON.stringify({ style: { perspective: 'deep3rd', plot: 'novel', narrator: 'limited', world: 'immersive', strictPov: false } });
    const ps = await IDX.propose.style();
    const as = await IDX.applyProposal(ps.proposal);
    assert.equal(s.style.perspective, 'deep3rd');
    assert.equal((await IDX.undoProposal(as.undoId)).ok, true);
    assert.equal(s.style.perspective, 'second');

    // secretBrief with leak -> meta.leakWarning, checked: false, redactLog: true
    stCtx.generateRaw = async () => JSON.stringify({ brief: 'Avoids anyone who remembers Elena Vance.' });
    const sbLeak = await IDX.propose.secretBrief({ target: 'persona', id: 'vesper' });
    assert.equal(sbLeak.ok, true);
    assert.equal(sbLeak.proposal.items[0].checked, false);
    assert.match(sbLeak.proposal.items[0].meta.leakWarning, /Elena Vance/);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    assert.equal(IDX.state.promptLog.at(-1).user, '[redacted]');

    // secretBrief on hideFromMe mystery that leaks linkedTo -> masked and disabled
    stCtx.generateRaw = async () => JSON.stringify({ brief: 'Always texts right after Bob leaves.' });
    const sbMy = await IDX.propose.secretBrief({ target: 'mystery', id: 'ghost' });
    assert.equal(sbMy.proposal.items[0].disabled, true);
    assert.ok(!JSON.stringify(sbMy.proposal).includes('Bob'));

    // secretBrief on arc
    stCtx.generateRaw = async () => JSON.stringify({ lockLabel: 'Missing vault key', revealBrief: 'The city hall inquiry concludes.' });
    const sbArc = await IDX.propose.secretBrief({ target: 'arc', arcId: 'q1' });
    const aArc = await IDX.applyProposal(sbArc.proposal);
    assert.equal(aArc.ok, true);
    assert.equal(m.quests[0].lockLabel, 'Missing vault key');

    // webSeed focused pair (vesper & bob excludes carol)
    stCtx.generateRaw = async () => JSON.stringify({
        feelings: [
            { a: 'vesper', b: 'bob', trust: 5, warmth: 10, tension: 95 },
            { a: 'vesper', b: 'carol', trust: 80, warmth: 80, tension: 0 },
        ],
        knows: [{ a: 'vesper', b: 'bob', text: 'Works late', depth: 'surface', source: 'observation' }],
        threads: [{ parties: ['vesper', 'bob'], text: 'Missing receipt' }],
    });
    const ws = await IDX.propose.webSeed({ a: 'vesper', b: 'bob' });
    assert.ok(!ws.proposal.items.some(i => i.id.includes('carol')));
    const aws = await IDX.applyProposal(ws.proposal);
    assert.deepEqual(m.cast.vesper.feel.bob, { trust: 5, warmth: 10, tension: 95 });
    assert.equal((await IDX.undoProposal(aws.undoId)).ok, true);
    assert.equal(m.cast.vesper.feel, undefined);

    // networksGroups
    stCtx.generateRaw = async () => JSON.stringify({
        networks: [{ id: 'nightshift', name: 'Night Shift', type: 'company', members: [{ id: 'vesper', role: 'runner' }, { id: 'bob', role: 'clerk' }] }],
        groups: [{ name: 'Late Crew', members: ['vesper', 'bob'], vibe: 'work', desc: 'Shift swaps' }],
    });
    const ng = await IDX.propose.networksGroups();
    const ang = await IDX.applyProposal(ng.proposal);
    assert.equal(ang.appliedCount, 2);
    assert.equal(m.groups[0].vibe, 'work');
    assert.equal((await IDX.undoProposal(ang.undoId)).ok, true);
    assert.equal(m.groups.length, 0);
});

test('P5.1 generators: FILL_FIELDS 8 new fields, fillProfile/applyProfile, and batchProfiles (+ abort)', async () => {
    const { m } = resetSt();
    const newKeys = ['role', 'places', 'area', 'work', 'entity', 'secret', 'memories', 'offLifeOff'];
    const allKeys = PROF.FILL_FIELDS.map(f => f[0]);
    for (const k of newKeys) assert.ok(allKeys.includes(k), `Missing FILL_FIELDS key: ${k}`);

    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character', aliases: ['Ali', 'Clara Dawn'], secret: { names: ['Clara Dawn'], knownBy: [] } };
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character' };

    // Requesting non-secret fields does NOT include c.secret in prompt
    let seen = '';
    stCtx.generateRaw = async req => { seen = req.prompt; return JSON.stringify({ fields: { role: 'barista' } }); };
    await IDX.proposeProfileFill('alice', { fields: ['role'] });
    assert.ok(!seen.includes('Clara Dawn'));
    assert.equal(IDX.state.promptLog.at(-1).redacted, false);

    // Requesting all 8 new fields sets redactLog: true and applies cleanly
    stCtx.generateRaw = async () => JSON.stringify({
        fields: {
            role: 'archivist', places: ['Old Library', 'Pier Cafe'], area: 'North Ward',
            work: 'Civic Vault Portal',
            entity: { type: 'org', reach: 'scholars', style: 'formal', topics: 'records' },
            secret: { names: ['Clara Dawn'], knownBy: ['bob', 'alice', 'nobody'], knowersMayUse: true, revealed: false },
            memories: { on: true, tokens: 600 },
            offLifeOff: true,
        },
        unsure: ['work'],
        why: 'From card',
    });
    const legacy = await IDX.fillProfile('alice', { fields: newKeys });
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    assert.equal(legacy.fields.role, 'archivist');
    assert.equal(legacy.fields.places, 'Old Library, Pier Cafe');
    assert.deepEqual(legacy.fields.secret.knownBy, ['bob']);
    const appliedN = IDX.applyProfile('alice', Object.assign(JSON.parse('{"__proto__":{"bad":1},"constructor":{"bad":2},"prototype":{"bad":3}}'), legacy.fields, { id: 'hacked' }));
    assert.equal(appliedN, 8);
    assert.equal(m.cast.alice.id, 'alice');
    assert.equal(m.cast.alice.bad, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(m.cast.alice, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.cast.alice, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(m.cast.alice, 'prototype'), false);
    assert.equal(Object.getPrototypeOf(m.cast.alice), Object.prototype);
    assert.equal(({}).bad, undefined);
    assert.equal(m.cast.alice.role, 'archivist');
    assert.equal(m.cast.alice.places, 'Old Library, Pier Cafe');
    assert.equal(m.cast.alice.area, 'North Ward');
    assert.equal(m.cast.alice.work, 'Civic Vault Portal');
    assert.equal(m.cast.alice.entity.type, 'org');
    assert.equal(m.cast.alice.entity.reach, 'scholars');
    assert.equal(m.cast.alice.entity.style, 'formal');
    assert.equal(m.cast.alice.entity.topics, 'records');
    assert.deepEqual(m.cast.alice.secret.names, ['Clara Dawn']);
    assert.deepEqual(m.cast.alice.secret.knownBy, ['bob']);
    assert.equal(m.cast.alice.secret.knowersMayUse, true);
    assert.equal(m.cast.alice.secret.revealed, false);
    assert.equal(m.cast.alice.memories.tokens, 600);
    assert.equal(m.cast.alice.offLifeOff, true);
    assert.ok(!m.cast.alice.aliases.includes('Clara Dawn'), 'secret name scrubbed from aliases');

    // applyProfile with 0 valid fields does not snapshot, lock, or save
    let bobSaves = 0;
    const prevSave = IDX.state.memory.save;
    IDX.state.memory.save = () => { bobSaves++; };
    const undoBefore = IDX.state.undo.slice();
    assert.equal(IDX.applyProfile('bob', { unknownField: 'x', id: 'nope' }), 0);
    assert.equal(m.cast.bob.locked, undefined);
    assert.equal(bobSaves, 0);
    assert.equal(IDX.state.undo.length, undoBefore.length);
    IDX.state.memory.save = prevSave;

    // batchProfiles per-char estimate (2 calls, 0 AI calls) + abort mid-batch
    let aiCount = 0;
    stCtx.generateRaw = async () => { aiCount++; return '{}'; };
    const bEst = await IDX.proposeBatchProfiles({ ids: ['alice', 'bob'], fields: ['role'], estimateOnly: true });
    assert.equal(bEst.estimate.calls, 2);
    assert.equal(aiCount, 0);

    stCtx.generateRaw = async () => {
        aiCount++;
        if (aiCount === 1) IDX.state.chatEpoch++;
        return JSON.stringify({ fields: { role: 'scout' } });
    };
    const bAbort = await IDX.proposeBatchProfiles({ ids: ['alice', 'bob'], fields: ['role'] });
    assert.equal(bAbort.aborted, true);
    assert.equal(aiCount, 1);

    // batchProfiles compact mode (1 call)
    stCtx.generateRaw = async () => JSON.stringify({
        profiles: { alice: { fields: { role: 'curator' } }, bob: { fields: { role: 'baker' } } },
    });
    const bComp = await IDX.proposeBatchProfiles({ ids: ['alice', 'bob'], fields: ['role'], mode: 'compact' });
    assert.equal(bComp.ok, true);
    assert.equal(bComp.estimate.calls, 1);
    const ab = await IDX.applyProposal(bComp.proposal);
    assert.equal(ab.appliedCount, 2);
    assert.equal(m.cast.bob.role, 'baker');
    assert.equal((await IDX.undoProposal(ab.undoId)).ok, true);
    assert.equal(m.cast.bob.role, undefined);
});

test('P5.1 generators: mystery with hideFromMe seals truth/linkedTo and saves real truth on apply', async () => {
    const { m } = resetSt();
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character' };
    stCtx.generateRaw = async () => JSON.stringify({
        id: 'cipher', name: 'Cipher', handle: 'cipher0', emoji: '🎭',
        bio: 'Anonymous tipster (not Bob)',
        mystery: {
            linkedTo: 'bob', decide: 'ai', truth: 'ULTRA_SECRET_BOB_TRUTH',
            motive: 'SECRET_MOTIVE_77', endgame: 'SECRET_ENDGAME_88',
            knows: 'SECRET_KNOWS_99', nextHint: 'SECRET_HINT_11',
            voice: 'lowercase, crisp', hints: 'faint', brief: 'Sends clipped warnings.',
        },
        why: 'Bob is the best culprit!',
    });
    const res = await IDX.propose.mystery({ hideFromMe: true });
    assert.equal(res.ok, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    const itemDump = JSON.stringify({ items: res.proposal.items, why: res.proposal.why, summary: res.proposal.summary });
    for (const secret of ['ULTRA_SECRET_BOB_TRUTH', 'SECRET_MOTIVE_77', 'SECRET_ENDGAME_88', 'SECRET_KNOWS_99', 'SECRET_HINT_11', 'Bob', 'bob']) {
        assert.ok(!itemDump.includes(secret), `Sealed mystery leaked: ${secret}`);
    }
    assert.ok(res.proposal.items[0].meta.sealedToken);

    const ap = await IDX.applyProposal(res.proposal);
    assert.equal(ap.ok, true);
    assert.equal(m.cast.cipher.mystery.hideFromMe, true);
    assert.equal(m.cast.cipher.mystery.truth, 'ULTRA_SECRET_BOB_TRUTH');
    assert.equal(m.cast.cipher.mystery.linkedTo, 'bob');
    assert.equal(m.cast.cipher.mystery.motive, 'SECRET_MOTIVE_77');
    assert.equal(m.cast.cipher.hasPhone, false);
    assert.equal((await IDX.undoProposal(ap.undoId)).ok, true);
    assert.equal(m.cast.cipher, undefined);
});

test('P5.1 generators: rules, fillRule, appActivity, sharedFeeds, arcIdeas, non-destructive arcStages, lockedPlot', async () => {
    const { m, s } = resetSt();
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };

    // rules + legacy suggestRules
    stCtx.generateRaw = async () => JSON.stringify({
        rules: [{ name: 'Rainy chat', when: { weather: 'rain' }, then: { action: 'social', prompt: 'Complain about rain' }, often: { mode: 'everyN', n: 5 }, why: 'Cozy' }],
    });
    const legacyRules = await IDX.suggestRules('rain');
    assert.equal(legacyRules.length, 1);
    assert.equal(legacyRules[0].enabled, true);
    assert.equal(legacyRules[0].why, 'Cozy');

    const pr = await IDX.propose.rules({ direction: 'rain' });
    assert.equal(pr.proposal.items[0].proposed.enabled, false);
    const ar = await IDX.applyProposal(pr.proposal);
    assert.equal(m.rules.length, 1);
    const existingRule = m.rules[0];
    existingRule.state.runs = 7;

    // fillRule preserves id and state
    stCtx.generateRaw = async () => JSON.stringify({
        rule: { name: 'Stormy chat', then: { action: 'notify', app: 'Weather', text: 'Grab an umbrella' }, triggers: [{ type: 'keywords', words: 'thunder' }], trigMatch: 'any' },
    });
    const fr = await IDX.propose.fillRule({ ruleId: existingRule.id, direction: 'notify on thunder' });
    await IDX.applyProposal(fr.proposal);
    assert.equal(m.rules[0].id, existingRule.id);
    assert.equal(m.rules[0].state.runs, 7);
    assert.equal(m.rules[0].triggers[0].type, 'keywords');
    assert.equal((await IDX.undoProposal(ar.undoId)).ok, true);
    assert.equal(m.rules.length, 0);

    // appActivity
    stCtx.generateRaw = async () => JSON.stringify({
        apps: [{ id: 'social', context: 'Campus gossip', triggers: 'party, rumor', conditions: 'during term', feedsStory: 'story' }],
        cadences: [{ space: 'social', who: 'ai', every: 6, tokens: 800, prompt: 'Daily chatter' }],
        characters: [{ id: 'alice', activity: { groups: 90, social: 70, reacts: 85 }, outreach: { enabled: true, chance: 30, channels: ['text'], prompt: 'Checks in' } }],
    });
    const pa = await IDX.propose.appActivity();
    assert.equal(pa.proposal.items.find(i => i.id === 'cad:0').checked, false);
    assert.equal(pa.proposal.items.find(i => i.id === 'out:alice').proposed.enabled, false);
    const aa = await IDX.applyProposal(pa.proposal);
    assert.equal(m.appProfiles.social.context, 'Campus gossip');
    assert.equal(m.cast.alice.activity.groups, 90);
    assert.equal((await IDX.undoProposal(aa.undoId)).ok, true);
    assert.equal(m.appProfiles.social, undefined);

    // sharedFeeds
    stCtx.generateRaw = async () => JSON.stringify({ feeds: [{ key: 'forum', mode: 'day', every: 8, tokens: 1500, focus: 'local transit' }] });
    const pf = await IDX.propose.sharedFeeds();
    assert.equal(pf.proposal.items[0].checked, false);
    const af = await IDX.applyProposal(pf.proposal, ['feed:forum']);
    assert.equal(s.feeds.schedule.forum.mode, 'day');
    assert.equal(s.feeds.forumDaily, true);
    assert.equal(s.feeds.schedule.forum.focus, 'local transit');
    assert.equal((await IDX.undoProposal(af.undoId)).ok, true);
    assert.equal(s.feeds.schedule.forum.mode, 'off');
    assert.equal(s.feeds.forumDaily, false);

    // arcIdeas
    stCtx.generateRaw = async () => JSON.stringify({ arcs: [{ name: 'Quiet Wire', enabled: true, premise: 'Tapped line', lockLabel: 'Odd static', stages: [{ name: 'Hum', brief: 'Faint buzz' }] }] });
    const ai = await IDX.propose.arcIdeas();
    assert.equal(ai.proposal.items[0].proposed.enabled, false);
    assert.equal(ai.proposal.items[0].proposed.status, 'dormant');
    await IDX.applyProposal(ai.proposal, [ai.proposal.items[0].id]);
    assert.equal(m.quests.length, 1);

    // Non-destructive arcStages: preserves stage=2, completed stages 0 & 1, journal, clues, beats
    const arc = ARCS.newArc({
        id: 'arc_live', name: 'Harbor', premise: 'Smuggling ring', stage: 2,
        stages: [
            { id: 's0', name: 'Done 1', brief: 'old 1' },
            { id: 's1', name: 'Done 2', brief: 'old 2' },
            { id: 's2', name: 'Current', brief: 'old 3' },
        ],
        journal: [{ text: 'seed 1', turn: 2 }],
        clues: [{ id: 'cl1', title: 'Crate', text: 'Blue crate' }],
    });
    arc.beats = [{ id: 'b1', text: 'kept beat' }];
    m.quests.push(arc);
    stCtx.generateRaw = async () => JSON.stringify({
        stages: [
            { name: 'Refined Current', brief: 'new 3', obviousness: 'noticeable' },
            { name: 'Escalation', brief: 'new 4', obviousness: 'pointed' },
        ],
    });
    const ast = await IDX.propose.arcStages({ arcId: 'arc_live' });
    assert.equal(ast.proposal.items[0].disabled, true);
    assert.equal(ast.proposal.items[1].disabled, true);
    const aast = await IDX.applyProposal(ast.proposal);
    assert.equal(aast.ok, true);
    assert.equal(arc.stage, 2, 'must never reset stage to 0');
    assert.equal(arc.stages[0].name, 'Done 1');
    assert.equal(arc.stages[1].name, 'Done 2');
    assert.equal(arc.stages[2].id, 's2');
    assert.equal(arc.stages[2].name, 'Refined Current');
    assert.equal(arc.stages[3].name, 'Escalation');
    assert.equal(arc.journal.length, 1);
    assert.equal(arc.clues.length, 1);
    assert.deepEqual(arc.beats, [{ id: 'b1', text: 'kept beat' }]);
    assert.equal((await IDX.undoProposal(aast.undoId)).ok, true);
    assert.equal(m.quests.find(q => q.id === 'arc_live').stages.length, 3);

    // lockedPlot dedup + formatLockedLine/mergeLockedLines compatibility
    m.lockedThreads = [{ label: 'Missing ledger', premise: 'In the safe', locked: true }];
    stCtx.generateRaw = async () => JSON.stringify({
        lines: [
            { label: 'Missing ledger', premise: 'Duplicate' },
            { label: 'Broken beacon', premise: 'Cut on Tuesday' },
        ],
    });
    const lp = await IDX.propose.lockedPlot();
    assert.equal(lp.proposal.items.length, 1);
    assert.equal(lp.proposal.items[0].proposed.line, 'Broken beacon :: Cut on Tuesday');
    const alp = await IDX.applyProposal(lp.proposal);
    assert.equal(m.lockedThreads.length, 2);
    const formatted = m.lockedThreads.map(UI.formatLockedLine).join('\n');
    assert.equal(UI.mergeLockedLines(m.lockedThreads, formatted).length, 2);
    assert.equal((await IDX.undoProposal(alp.undoId)).ok, true);
    assert.equal(m.lockedThreads.length, 1);
});

test('P5.1 generators: appIdeas, appBlueprint (minimal perms), imageStyle, photoTriggers (+ undo), assistField, and mid-await abort', async () => {
    const { m, s, disk } = resetSt();
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };
    m.events = [EV.newEvent({ id: 'ev1', name: 'Gala' })];

    // appIdeas & appBlueprint filter out unknown & placeholder (wallet) capabilities
    stCtx.generateRaw = async () => JSON.stringify({
        ideas: [{ label: 'TideLog', icon: '🌊✨', vibe: 'nautical', summary: 'Harbor tides', capabilities: ['notify', 'wallet', 'evil_root'] }],
    });
    const idRes = await IDX.propose.appIdeas();
    assert.deepEqual(idRes.proposal.items[0].proposed.capabilities, ['notify']);
    assert.equal(idRes.proposal.items[0].proposed.icon, '🌊');

    stCtx.generateRaw = async () => JSON.stringify({
        label: 'DockPass', icon: '⚓', vibe: 'brass', summary: 'Gate log',
        screens: ['Home'], features: ['Book slot'],
        capabilities: ['schedule', 'images', 'wallet', 'filesystem'],
    });
    const bpRes = await IDX.propose.appBlueprint({ request: 'Dock booking app' });
    assert.equal(bpRes.ok, true);
    assert.deepEqual(bpRes.proposal.meta.blueprint.capabilities, ['schedule', 'images']);
    assert.deepEqual(bpRes.proposal.meta.permissions, { schedule: 'ask', images: 'allow' });
    assert.ok(bpRes.proposal.warnings[0].includes('wallet'));
    const bpAp = await IDX.applyProposal(bpRes.proposal);
    assert.equal(bpAp.result.blueprint.label, 'DockPass');
    assert.equal((await IDX.undoProposal(bpAp.undoId)).ok, true);
    assert.equal(m.appBlueprintDraft, undefined);

    // imageStyle (B-T1: exact undo + negative prompt)
    const origStyle = s.images.style;
    const origNeg = s.images.negative;
    stCtx.generateRaw = async () => JSON.stringify({ style: 'moody noir smartphone snapshot, wet neon', negative: 'blurry, watermark' });
    const im = await IDX.propose.imageStyle();
    assert.equal(im.proposal.items.find(i => i.key === 'images.negative').checked, false);
    const aim = await IDX.applyProposal(im.proposal, ['images.style', 'images.negative']);
    assert.equal(s.images.style, 'moody noir smartphone snapshot, wet neon');
    assert.equal(s.images.negative, 'blurry, watermark');
    assert.equal((await IDX.undoProposal(aim.undoId)).ok, true);
    assert.equal(s.images.style, origStyle);
    assert.equal(s.images.negative, origNeg);

    // photoTriggers via real saveAssetMeta + undo
    const storeId = 'p5store';
    IDX.state.store.setChat('p5key', storeId);
    const lib = IDX.state.media;
    lib.chatId = storeId;
    lib.loadedFor = storeId;
    lib.storeLoaded = true;
    const pKey = `${IDX.state.store.chatFolder}/alice__gala.png`;
    assert.equal(AM.MANIFEST_VERSION, 2);
    lib.store = { v: AM.MANIFEST_VERSION, items: { [pKey]: { id: 'gala', key: pKey, owner: 'alice', desc: 'Alice at the gala', revealState: 'locked', narrativeNote: 'orig note', triggers: [] } }, aliases: {} };
    lib.raw = [];
    lib.items = [{ key: pKey, id: 'gala', file: 'alice__gala.png', folder: IDX.state.store.chatFolder, circuit: 'chat', owner: 'alice', desc: 'Alice at the gala', revealState: 'locked', narrativeNote: 'orig note', triggers: [] }];
    lib.byKey = new Map([[pKey, lib.items[0]]]);
    lib.byId = new Map([['gala', lib.items[0]]]);
    disk.putJson(AM.chatFiles(storeId).media, lib.store);

    stCtx.generateRaw = async () => JSON.stringify({
        subjects: ['alice'], eventIds: ['ev1', 'missing'],
        triggers: [{ type: 'keywords', words: 'gala, invitation' }], triggerMatch: 'any',
        triggerAction: 'suggest-in-inbox',
        narrativeNote: 'Shows Alice arriving early.',
        onViewed: { enabled: true, flag: 'saw_gala', knows: 'Alice attended the gala', knowsAbout: 'alice', once: true },
        revealState: 'held',
        virtualPath: 'events/gala',
    });
    const pt = await IDX.propose.photoTriggers({ photoId: pKey });
    assert.equal(pt.ok, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true, 'locked photo must redactLog');
    const apt = await IDX.applyProposal(pt.proposal);
    assert.equal(apt.ok, true);
    const afterMeta = IDX.getAssetMeta(pKey);
    assert.equal(afterMeta.narrativeNote, 'Shows Alice arriving early.');
    assert.deepEqual(afterMeta.eventIds, ['ev1']);
    assert.equal(afterMeta.revealState, 'held');
    assert.equal(afterMeta.virtualPath, 'events/gala');
    assert.equal(afterMeta.onViewed.flag, 'saw_gala');
    const upt = await IDX.undoProposal(apt.undoId);
    assert.equal(upt.ok, true);
    const restoredMeta = IDX.getAssetMeta(pKey);
    assert.equal(restoredMeta.narrativeNote, 'orig note');
    assert.equal(restoredMeta.revealState, 'locked');
    assert.deepEqual(restoredMeta.triggers, []);

    // assistField: estimateOnly (0 AI calls) and error resilience (full coverage in P5.1A test below)
    let ac = 0;
    stCtx.generateRaw = async () => { ac++; return '{}'; };
    const aEst = await IDX.assistField({ label: 'Bio', value: 'hi', estimateOnly: true });
    assert.equal(ac, 0);
    assert.equal(aEst.kind, 'suggest');
    stCtx.generateRaw = async () => { throw new Error('boom'); };
    assert.deepEqual(await IDX.assistField({ label: 'Bio', mode: 'suggest' }), []);
    assert.equal(await IDX.assistField({ label: 'Bio', mode: 'generate' }), '');

    // Mid-await chatEpoch abort on runProposal
    stCtx.generateRaw = async () => { IDX.state.chatEpoch++; return '{"style":{"plot":"epic"}}'; };
    const aborted = await IDX.propose.style();
    assert.equal(aborted.ok, false);
    assert.equal(aborted.aborted, true);
});

/* ------------------------------------------------------------------ 4. Non-blocking Story Setup */

test('P5.1 setup: onChatChanged is non-blocking (no 1.5s timer), loads card theme, dismiss/complete/opener, askStoryStart', async () => {
    const disk = makeDisk();
    const { s } = resetSt({ chatId: 'p5-open-1', disk });
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_open.png' }];
    stCtx.characterId = 0;
    disk.putJson(AM.cardThemeFile('maya_open.png'), { schema: 'phonesim-theme/v1', appSkins: { chats: { label: 'Whisper' } } });
    let popups = 0;
    let aiCalls = 0;
    stCtx.callGenericPopup = async () => { popups++; return false; };
    stCtx.generateRaw = async () => { aiCalls++; return '{}'; };
    IDX.state.memory.save = origMemSave;

    await IDX.onChatChanged();
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    assert.equal(IDX.state.askStartTimer, null);
    assert.equal(IDX.state.setupPending, true);
    assert.equal(popups, 0);
    assert.equal(aiCalls, 0);
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, 'Whisper');
    assert.equal(IDX.setupStatus().pending, true);

    // Session dismiss vs permanent dismiss vs complete
    IDX.dismissStorySetup({ permanent: false });
    assert.equal(IDX.state.setupPending, false);
    assert.equal(IDX.state.memory.mem.setupDismissed, undefined);
    IDX.dismissStorySetup({ permanent: true });
    assert.equal(IDX.state.memory.mem.setupDismissed, true);
    IDX.completeStorySetup({ steps: [1, 'world'] });
    assert.equal(IDX.setupStatus().completed, true);
    assert.ok(IDX.setupStatus().stepsDone.basics && IDX.setupStatus().stepsDone.world);

    // s.enabled === false -> setupPending stays false
    s.enabled = false;
    stCtx._chatId = 'p5-open-disabled';
    await IDX.onChatChanged();
    if (IDX.state.decorateTimer) { clearTimeout(IDX.state.decorateTimer); IDX.state.decorateTimer = null; }
    assert.equal(IDX.state.setupPending, false);
    assert.equal(IDX.state.askStartTimer, null);
    s.enabled = true;

    // askStoryStart accepts both true and { force: true }
    IDX.state.memory.mem.startAsked = true;
    await IDX.api.askStoryStart({ force: false });
    assert.equal(popups, 0);
    await IDX.api.askStoryStart(true);
    assert.equal(popups, 1);
    await IDX.api.askStoryStart({ force: true });
    assert.equal(popups, 2);

    // openStorySetup opener hook (module call, wrapped api, and dynamic loader)
    let openerArgs = null;
    IDX.registerStorySetupOpener(async (apiArg, o) => { openerArgs = [apiArg, o]; return { ok: true }; });
    const opened = await IDX.openStorySetup({ step: 2 });
    assert.equal(opened.ok, true);
    assert.equal(openerArgs[0], IDX.api);
    assert.deepEqual(openerArgs[1], { step: 2 });
    const wrapped = Object.assign(Object.create(IDX.api), IDX.api, { _tag: 'wrapped' });
    await wrapped.openStorySetup({ step: 3 });
    assert.equal(openerArgs[0], wrapped);
    assert.deepEqual(openerArgs[1], { step: 3 });
    IDX.registerStorySetupOpener(null);
    const loaded = await AIG.openStorySetupWith({
        loadSetupUi: async () => ({ openStorySetup: async (a, o) => ({ ok: true, same: a === IDX.api, o }) }),
    }, IDX.api, { step: 4 });
    assert.deepEqual(loaded, { ok: true, same: true, o: { step: 4 } });
    const missing = await AIG.openStorySetupWith({
        loadSetupUi: async () => { throw new Error('missing'); },
    }, IDX.api);
    assert.equal(missing.ok, false);
    assert.match(missing.error, /missing/);
});

/* ------------------------------------------------------------------ 5. Canon undo & Lore inbox WI levers */

test('P5.1 canon: conflictDiff, edit with custom rewrite, undo, modified-since, and override undo', async () => {
    const { m, s } = resetSt();
    const books = {
        World: { entries: { 7: { uid: 7, content: 'Intro. Maya lives in Boston. Outro.' } } },
        ChatBook: { entries: {} },
    };
    stCtx.chatMetadata = { world_info: 'ChatBook' };
    stCtx.getWorldInfoNames = () => Object.keys(books);
    stCtx.loadWorldInfo = async b => books[b] ? JSON.parse(JSON.stringify(books[b])) : null;
    stCtx.saveWorldInfo = async (b, d) => { books[b] = JSON.parse(JSON.stringify(d)); };
    s.canon = Object.assign({}, s.canon, { books: { World: { allowEdit: true } } });

    const ex = 'Maya lives in Boston.';
    const start = books.World.entries[7].content.indexOf(ex);
    m.conflicts = [
        { id: 'cf1', src: 'lore', book: 'World', uid: 7, comment: 'Maya', excerpt: ex, excerptStart: start, excerptEnd: start + ex.length, rewrite: 'Maya lives in Seattle.', status: 'open' },
        { id: 'cf2', src: 'lore', book: 'World', uid: 7, fact: 'Maya moved', fix: 'Maya now lives in Portland.', day: 3, status: 'open' },
    ];

    const diff = IDX.conflictDiff('cf1');
    assert.equal(diff.added, 1);
    assert.equal(diff.removed, 1);
    assert.equal(diff.canUndo, false);

    // Edit with custom rewrite
    assert.equal(await IDX.conflictAction('cf1', 'edit', { quiet: true, rewrite: 'Maya lives in Portland.' }), true);
    assert.equal(books.World.entries[7].content, 'Intro. Maya lives in Portland. Outro.');
    assert.equal(m.conflicts[0].before, 'Intro. Maya lives in Boston. Outro.');
    assert.equal(m.conflicts[0].after, 'Intro. Maya lives in Portland. Outro.');
    assert.ok(m.conflicts[0].editedAt > 0);
    assert.equal(IDX.canUndoConflict(m.conflicts[0]), true);

    // Modified since -> refused without force, restored with force
    books.World.entries[7].content = 'User edited this manually.';
    const blocked = await IDX.conflictAction('cf1', 'undo', { quiet: true });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'modified-since');
    assert.equal(books.World.entries[7].content, 'User edited this manually.');

    const forced = await IDX.conflictAction('cf1', 'undo', { quiet: true, force: true });
    assert.equal(forced.ok, true);
    assert.equal(forced.status, 'open');
    assert.equal(books.World.entries[7].content, 'Intro. Maya lives in Boston. Outro.');
    assert.equal(m.conflicts[0].status, 'open');
    assert.ok(m.conflicts[0].undoneAt > 0);
    assert.equal(m.conflicts[0].before, undefined);

    // Override + undo
    assert.equal(await IDX.conflictAction('cf2', 'override', { quiet: true }), true);
    const uid = m.conflicts[1].overrideUid;
    assert.equal(m.conflicts[1].overrideBook, 'ChatBook');
    assert.ok(books.ChatBook.entries[uid]);
    assert.ok(m.loreMap[`ChatBook::${uid}`]);

    const uOv = await IDX.conflictAction('cf2', 'undo', { quiet: true });
    assert.equal(uOv.ok, true);
    assert.equal(uOv.status, 'open');
    assert.equal(books.ChatBook.entries[uid], undefined);
    assert.equal(m.loreMap[`ChatBook::${uid}`], undefined);

    // Epoch abort during undo
    assert.equal(await IDX.conflictAction('cf1', 'edit', { quiet: true }), true);
    stCtx.loadWorldInfo = async b => { IDX.state.chatEpoch++; return JSON.parse(JSON.stringify(books[b])); };
    const uAb = await IDX.conflictAction('cf1', 'undo', { quiet: true });
    assert.equal(uAb.ok, false);
    assert.equal(uAb.reason, 'chat-changed');
});

test('P5.1 lore: updateLoreDraft & approveLore validate all WI levers, and gateEntries keeps narrator lore', async () => {
    const { m, s } = resetSt();
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };
    m.loreInbox = [{
        id: 'lo1', source: 'quests', book: 'QuestBook', knowers: ['narrator'],
        entry: LORE.toEntry({ comment: 'Old', content: 'Old body', keys: ['old'] }, {}),
    }];
    const res = IDX.updateLoreDraft('lo1', {
        title: '[PhoneSim] Harbor Clue',
        content: 'Updated body',
        keys: 'harbor, pier 9, harbor',
        secondaryKeys: ['fog', 'night'],
        strategy: 'vector',
        position: 'atDepth',
        depth: 6,
        role: 'assistant',
        order: 250,
        logic: 'AND_ALL',
        recursion: 'exclude',
        probability: 150, // clamped to 100
        sticky: 3,
        cooldown: 2,
        delay: 1,
        scanDepth: 12,
        wholeWords: 'yes',
        caseSensitive: 'no',
        knowers: ['narrator', 'alice', 'unknown_person'],
        book: 'Safe/Book..Name',
        enabled: false,
    });
    assert.equal(res.ok, true);
    assert.ok(res.warnings.some(w => w.includes('unknown_person')));
    const e = m.loreInbox[0].entry;
    assert.equal(e.comment, '[PhoneSim] Harbor Clue');
    assert.deepEqual(e.key, ['harbor', 'pier 9']);
    assert.deepEqual(e.keysecondary, ['fog', 'night']);
    assert.equal(e.selective, true);
    assert.equal(e.vectorized, true);
    assert.equal(e.constant, false);
    assert.equal(e.position, 4);
    assert.equal(e.depth, 6);
    assert.equal(e.role, 2);
    assert.equal(e.order, 250);
    assert.equal(e.selectiveLogic, 3);
    assert.equal(e.excludeRecursion, true);
    assert.equal(e.probability, 100);
    assert.equal(e.sticky, 3);
    assert.equal(e.cooldown, 2);
    assert.equal(e.delay, 1);
    assert.equal(e.scanDepth, 12);
    assert.equal(e.matchWholeWords, true);
    assert.equal(e.caseSensitive, false);
    assert.equal(e.disable, true);
    assert.deepEqual(m.loreInbox[0].knowers, ['narrator', 'alice']);
    assert.ok(!m.loreInbox[0].book.includes('/') && !m.loreInbox[0].book.includes('..'));

    // Empty knowers fails closed to ['__none__']; scanDepth '' resets to null
    const closed = IDX.updateLoreDraft('lo1', { knowers: [], scanDepth: '' });
    assert.deepEqual(closed.item.knowers, ['__none__']);
    assert.equal(closed.item.entry.scanDepth, null);

    // approveLore with patch writes to WI and removes from inbox
    const written = {};
    stCtx.getWorldInfoNames = () => Object.keys(written);
    stCtx.loadWorldInfo = async b => written[b] || { entries: {} };
    stCtx.saveWorldInfo = async (b, d) => { written[b] = d; };
    const ap = await IDX.approveLore('lo1', { book: 'QuestBook', knowers: ['narrator'], enabled: true, strategy: 'keyword' });
    assert.equal(ap.ok, true);
    assert.equal(m.loreInbox.length, 0);
    assert.equal(written.QuestBook.entries[ap.entry.uid].disable, false);

    // gateEntries default + onWorldInfoLoaded keep knowers: ['narrator'] when lore.gate is on
    s.lore.gate = true;
    const lists = {
        globalLore: [{ world: 'QuestBook', uid: ap.entry.uid, comment: '[PhoneSim] Harbor Clue', content: 'Updated body' }],
        characterLore: [], chatLore: [], personaLore: [],
    };
    await IDX.onWorldInfoLoaded(lists);
    assert.equal(lists.globalLore.length, 1);
    const direct = [{ world: 'QuestBook', uid: 1 }];
    LORE.gateEntries([direct], { managedBooks: new Set(['QuestBook']), knowersOf: () => ['narrator'], present: new Set() });
    assert.equal(direct.length, 1);
});

/* ------------------------------------------------------------------ 6. Phase 5-1A review fixes */

test('P5.1A (A-T1, A-M15, A-L10): assistField manual/redactLog/picks/scrub/abort and scanCast opts/redaction', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'sk-assistsecret1234567890';
    s.ai.customUrl = 'https://assist-priv.example.invalid/v1';

    let seenPrompt = '';
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({ value: 'Merged idea' });
    };
    const merged = await IDX.assistField({
        label: 'Secret Label',
        value: 'basic training api_key="VAL_SECRET"',
        form: 'sk-assistsecret1234567890 https://assist-priv.example.invalid/v1',
        direction: 'password="DIR_SECRET"',
        picks: ['Idea A', 'Idea B'],
        mode: 'suggest',
        redactLog: true,
    });
    assert.equal(merged, 'Merged idea');
    assert.ok(seenPrompt.includes('MODE: merge'));
    assert.ok(seenPrompt.includes('- Idea A') && seenPrompt.includes('- Idea B'));
    assert.ok(seenPrompt.includes('basic training'), 'prose preserved in assistField');
    for (const bad of ['VAL_SECRET', 'DIR_SECRET', 'sk-assistsecret1234567890', 'assist-priv.example.invalid']) {
        assert.ok(!seenPrompt.includes(bad), `assistField leaked ${bad}`);
    }
    assert.equal(m.callLog.at(-1).manual, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    assert.equal(IDX.state.promptLog.at(-1).label, 'assist: [redacted]');
    assert.equal(IDX.state.promptLog.at(-1).user, '[redacted]');

    // Error toast: genericized when redactLog: true, credential-scrubbed otherwise
    toasts.length = 0;
    stCtx.generateRaw = async () => { throw new Error('Echo SECRET_PROMPT sk-assistsecret1234567890'); };
    assert.equal(await IDX.assistField({ label: 'Secret', mode: 'generate', redactLog: true }), '');
    const redToast = toasts.filter(t => t.level === 'error').at(-1);
    assert.ok(redToast && !redToast.msg.includes('SECRET_PROMPT') && !redToast.msg.includes('sk-assistsecret'));

    toasts.length = 0;
    assert.deepEqual(await IDX.assistField({ label: 'Bio', mode: 'suggest', redactLog: false }), []);
    const errToast = toasts.filter(t => t.level === 'error').at(-1);
    assert.ok(errToast && !errToast.msg.includes('sk-assistsecret1234567890'));

    // Prompt-building error (storyContext throw) is caught inside try/catch
    const origChat = stCtx.chat;
    Object.defineProperty(stCtx, 'chat', { configurable: true, get() { throw new Error('chat read sk-assistsecret1234567890'); } });
    try {
        toasts.length = 0;
        assert.equal(await IDX.assistField({ label: 'Bio', mode: 'generate' }), '');
        assert.ok(toasts.some(t => t.level === 'error' && !t.msg.includes('sk-assistsecret1234567890')));
        assert.equal(await IDX.assistField({ label: 'Bio', estimateOnly: true }), null);
    } finally {
        Object.defineProperty(stCtx, 'chat', { configurable: true, writable: true, value: origChat });
    }

    // Mid-await abort returns empty without error toast
    toasts.length = 0;
    stCtx.generateRaw = async () => { IDX.state.chatEpoch++; return JSON.stringify({ options: ['late'] }); };
    assert.deepEqual(await IDX.assistField({ label: 'Bio', mode: 'suggest' }), []);
    assert.equal(toasts.filter(t => t.level === 'error').length, 0);

    // scanCast legacy path scrubs credentials in toastr.error
    toasts.length = 0;
    stCtx.generateRaw = async () => { throw new Error('fail sk-assistsecret1234567890 https://assist-priv.example.invalid/v1'); };
    await IDX.scanCast();
    const scToast = toasts.filter(t => t.level === 'error').at(-1);
    assert.ok(scToast && !scToast.msg.includes('sk-assistsecret1234567890') && !scToast.msg.includes('assist-priv.example.invalid'));

    // scanCast forwards standalone tierOverride / profileIdOverride / prompt to scanCastWith
    let scanPrompt = '';
    stCtx.generateRaw = async req => { scanPrompt = req.prompt; return JSON.stringify({ cast: [] }); };
    const rPrompt = await IDX.scanCast({ prompt: 'Focus on dockworkers' });
    assert.equal(rPrompt.ok, true);
    assert.ok(scanPrompt.includes('Focus on dockworkers'));
    const rTier = await IDX.scanCast({ tierOverride: 'strong' });
    assert.equal(rTier.ok, true);
    assert.equal(rTier.estimate.tier, 'strong');
    stCtx.ConnectionManagerRequestService = { sendRequest: async () => ({ content: '{"cast":[]}' }) };
    const rProf = await IDX.scanCast({ profileIdOverride: 'prof-scan' });
    assert.equal(rProf.ok, true);
    assert.equal(rProf.estimate.profileId, 'prof-scan');
});

test('P5.1A (A-T3, A-H1/H4/H5/H7, A-M1/M2/M3/M4, A-L8, A-N1): masking, prose creds, source scoping, and tellReal', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'none';
    s.ai.tiers.fast.customKey = 'x';
    m.cast.vesper = {
        id: 'vesper', name: 'Vesper', kind: 'character', bio: 'Courier',
        secret: { names: ['Éléna Vance'], knownBy: ['bob'], revealed: false },
        persona: { outer: 'Calm', secrets: 'VESPER_SECRET' },
        rel: { bob: 'friend', ghost: 'suspect' },
    };
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character', bio: 'Clerk' };
    m.cast.ghost = {
        id: 'ghost', name: 'Ghost', kind: 'mystery',
        role: 'GHOST_ROLE', area: 'GHOST_AREA', places: 'GHOST_PLACE', texting: 'GHOST_TEXTING',
        rel: { bob: 'self' },
        secret: { names: ['GHOST_REALNAME'], knownBy: [], revealed: false },
        persona: { secrets: 'GHOST_PERSONA_SECRET' },
        networks: { pubnet: { role: 'spy' } },
        mystery: {
            linkedTo: 'bob', revealed: false, hideFromMe: true,
            truth: 'obsidian_truth_99', brief: 'ghost_brief_77', clues: 'ghost_clue_66',
            log: [{ turn: 1, note: 'ghost_log_55' }],
        },
    };
    m.networks = [
        { id: 'pubnet', name: 'Harbor Guild', type: 'guild' },
        { id: 'secnet', name: 'Shadow Ring', type: 'other', secret: true },
    ];
    m.groups = [
        { name: 'Open Chat', vibe: 'open', members: ['vesper', 'bob', 'ghost'] },
        { name: 'Secret Cabal', vibe: 'secret', members: ['vesper', 'bob'] },
    ];
    m.threads = [{ open: true, parties: ['vesper', 'bob'], text: 'LOCKED_THREAD_RAW', lockLabel: 'Safe lock label', locked: true }];
    m.quests = [ARCS.newArc({
        id: 'qh', name: 'Hidden Arc', lockLabel: 'Fog', mysteryIds: ['ghost'],
        stages: [{ id: 's0', name: 'S0', brief: 'LINKED_HIDDEN_STAGE_BRIEF' }],
    })];
    m.cast.ghost.mystery.arcId = 'qh';

    // Prose-safe credential scrubbing preserves ordinary prose and short dummy keys
    const prose = 'The bearer of bad news finished basic training, basic understanding, bearer responsibilities. Great skill-building, none x.';
    assert.equal(AIP.scrubProseCredentials(prose, s), prose);
    assert.equal(AIP.maskSensitiveText(prose, m, s).redacted, false);

    // JSON-quoted keys, headers, new key names, and token prefixes (plus idempotency)
    const credSample = [
        '{"api_key": "AK1", "password": "PW1", "x-api-key": "XK1", "authorization": "Bearer tok1234567890"}',
        'private_key="PK1" refresh_token=\'RT1\' client_secret=CS1 custom_key=CK1 custom_url="https://u.invalid"',
        'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig.',
        'Basic dXNlcjpwYXNz.',
        'github_pat_11AAAAAA0BBBBBBBBBBBBB_CCCC gho_12345678901234567890 xoxb-1234567890-abcdef sk-1234567890abcdef',
    ].join(' ');
    const scrubbed = AIP.scrubProseCredentials(credSample, s);
    for (const bad of ['AK1', 'PW1', 'XK1', 'tok1234567890', 'PK1', 'RT1', 'CS1', 'CK1', 'u.invalid', 'eyJhbGci', 'dXNlcjpwYXNz', 'github_pat_', 'gho_', 'xoxb-', 'sk-1234567890abcdef']) {
        assert.ok(!scrubbed.includes(bad), `Prose scrubber leaked ${bad}`);
    }
    assert.equal(AIP.scrubProseCredentials(scrubbed, s), scrubbed, 'scrubProseCredentials is idempotent');
    const errScrubbed = AIP.scrubCredentials('{"x-api-key": "XK2"} github_pat_11AAAAAA0BBBBBBBBBBBBB_CCCC', s);
    assert.ok(!errScrubbed.includes('XK2') && !errScrubbed.includes('github_pat_'));

    // Multi-phrasing mystery-link, diacritics + word boundaries, brief/clues/log, and nested hidden tags
    const leakText = 'Ghost is really Bob. Also Bob is Ghost. Éléna, Elena, E\u0301le\u0301na, and Héléna. ghost_brief_77 ghost_clue_66 ghost_log_55 <th<think></think>ink>NESTED_SECRET</think>';
    const mk = AIP.maskSensitiveText(leakText, m, s);
    assert.equal(mk.redacted, true);
    for (const bad of ['Ghost is really Bob', 'Bob is Ghost', 'Éléna', 'Elena', 'E\u0301le\u0301na', 'ghost_brief_77', 'ghost_clue_66', 'ghost_log_55', 'NESTED_SECRET', '<think']) {
        assert.ok(!mk.text.includes(bad), `maskSensitiveText leaked ${bad}`);
    }
    assert.ok(mk.text.includes('Héléna'), 'word boundary must preserve Héléna');
    assert.ok(EPI.detectSecretLeaks(AIP.flattenHiddenTags('<think>Éléna Vance</think>'), m.cast, { isPublic: true }).length > 0);

    // filterPublicLines still runs when !m.cast
    let fplCalled = false;
    const noCast = AIP.maskSensitiveText('Line 1\n\n  Line 2  ', { worldSheet: {} }, s, {
        publicOnly: true,
        host: { filterPublicLines: (_m, t) => { fplCalled = true; return t.split(/\n+/).map(l => l.trim()).filter(Boolean).join('\n'); } },
    });
    assert.equal(fplCalled, true);
    assert.equal(noCast.redacted, false, 'whitespace-only normalization must not mark redacted');

    // A-M1: cast/arcs gating when !allowSecrets, and allowSecrets && !allowHiddenMystery
    const defCast = await IDX.collectProposalSources({ sources: ['cast', 'arcs'], selectedOnly: true });
    for (const bad of ['GHOST_ROLE', 'GHOST_AREA', 'GHOST_PLACE', 'GHOST_TEXTING', 'ghost=suspect', 'Shadow Ring', 'Secret Cabal', 'LOCKED_THREAD_RAW', 'LINKED_HIDDEN_STAGE_BRIEF']) {
        assert.ok(!defCast.text.includes(bad), `defCast leaked ${bad}`);
    }
    assert.ok(!/Open Chat.*ghost/.test(defCast.text));
    assert.ok(!/Harbor Guild.*ghost/.test(defCast.text));
    assert.ok(defCast.text.includes('Safe lock label'));

    const secOnly = await IDX.collectProposalSources({ sources: ['cast', 'arcs'], selectedOnly: true, includeSecrets: true, redactLog: true });
    assert.ok(secOnly.text.includes('VESPER_SECRET'));
    assert.ok(secOnly.text.includes('Shadow Ring') && secOnly.text.includes('Secret Cabal'));
    assert.ok(!secOnly.text.includes('GHOST_REALNAME') && !secOnly.text.includes('GHOST_PERSONA_SECRET'));
    assert.equal(secOnly.sources.find(r => r.id === 'cast').snippet, '[Hidden — spoiler-safe]');

    const hidArc = await IDX.collectProposalSources({ sources: ['arcs'], selectedOnly: true, includeHiddenMystery: true, redactLog: true });
    const arcRow = hidArc.sources.find(r => r.id === 'arcs');
    assert.ok(hidArc.text.includes('LINKED_HIDDEN_STAGE_BRIEF'));
    assert.equal(arcRow.containsSecret, true);
    assert.equal(arcRow.snippet, '[Hidden — spoiler-safe]');

    // A-M4: clean multi-paragraph publicOnly card snippet is preserved through normalizeProposal
    stCtx.getCharacterCardFields = () => ({ description: 'Clean harbor city.\n\nSecond paragraph.', personality: 'Friendly', scenario: '' });
    const pubCol = await IDX.collectProposalSources({ sources: ['card', 'cast'], publicOnly: true, selectedOnly: true });
    const pubCard = pubCol.sources.find(r => r.id === 'card');
    assert.equal(pubCard.redacted, false);
    assert.equal(pubCard.containsSecret, false);
    assert.ok(pubCard.snippet.includes('Clean harbor city.'));
    assert.ok(!pubCol.text.includes('ghost'));
    const normPub = AIP.normalizeProposal({ kind: 't', sources: pubCol.sources });
    assert.ok(normPub.sources.find(r => r.id === 'card').snippet.includes('Clean harbor city.'));

    // A-H7 mask-before-slice (lore 500, group card 1200) + A-N1 groupId skips c.characters[c.characterId]
    const straddleLore = 'a'.repeat(495) + ' ' + 'obsidian_truth_99';
    const straddleCard = 'b'.repeat(1195) + ' ' + 'obsidian_truth_99';
    stCtx.characters = [
        { name: 'Solo', avatar: 'solo.png', data: { extensions: { world: 'SoloBook' } } },
        { name: 'GrpMem', avatar: 'grp.png', description: straddleCard, data: { extensions: { world: 'GrpBook' } } },
    ];
    stCtx.characterId = 0;
    stCtx.groupId = 'g1';
    stCtx.groups = [{ id: 'g1', members: ['grp.png'] }];
    stCtx.chatMetadata = { world_info: 'MainBook' };
    stCtx.loadWorldInfo = async b => {
        if (b === 'SoloBook') return { entries: { 1: { uid: 1, comment: 'Solo', content: 'SOLO_BOOK_LEAK' } } };
        if (b === 'GrpBook') return { entries: { 1: { uid: 1, comment: 'Straddle', content: straddleLore } } };
        if (b === 'MainBook') return {
            entries: {
                1: { uid: 1, comment: 'Pub', content: 'Public text <BunnymoTags>Bob: <TRAIT:KIND></BunnymoTags>' },
                2: { uid: 2, comment: 'Priv', content: 'PRIV_TAG_BODY <BunnymoTags>Bob: <TRAIT:SECRET_TAG></BunnymoTags>' },
                3: { uid: 3, comment: 'Rolled', content: '<BunnymoTags>Bob: <TRAIT:ROLLED></BunnymoTags>' },
                4: { uid: 4, comment: 'Narr', content: 'NARRATOR_ONLY_LORE' },
                5: { uid: 5, comment: 'EmptyPriv', content: 'EMPTY_KNOWERS_PRIV' },
                6: { uid: 6, comment: 'EmptyWorld', content: 'EMPTY_KNOWERS_WORLD' },
            },
        };
        return null;
    };
    m.loreMap['MainBook::2'] = { knowers: ['bob'], source: 'characters', charId: 'bob', chatId: m.chatId };
    m.loreMap['MainBook::3'] = { knowers: ['public'], source: 'world', rolledBack: true, chatId: m.chatId };
    m.loreMap['MainBook::4'] = { knowers: ['narrator'], source: 'quests', chatId: m.chatId };
    m.loreMap['MainBook::5'] = { knowers: [], source: 'memories', charId: 'bob', chatId: m.chatId };
    m.loreMap['MainBook::6'] = { knowers: [], source: 'world', chatId: m.chatId };
    stCtx.chat = [{
        name: 'Maya',
        mes: 'Hi <phone pov="vesper" with="carol">PRIVATE_INLINE_DM</phone> <think><BunnymoTags>Bob: <TRAIT:THINK_TAG></BunnymoTags></think> <BunnymoTags>Ghost: <TRAIT:GHOST_TAG>\nÉléna Vance: <TRAIT:SEC_NAME></BunnymoTags>',
    }];

    const scoped = await IDX.collectProposalSources({ sources: ['card', 'lore', 'messages', 'tags'], selectedOnly: true });
    assert.ok(!scoped.text.includes('SOLO_BOOK_LEAK'));
    assert.ok(!scoped.text.includes('obsidian'), 'straddling secret must be masked before slice');
    assert.ok(!scoped.text.includes('NARRATOR_ONLY_LORE'));
    assert.ok(!scoped.text.includes('EMPTY_KNOWERS_PRIV'));
    assert.ok(scoped.text.includes('EMPTY_KNOWERS_WORLD'));
    assert.ok(!scoped.text.includes('PRIVATE_INLINE_DM'), 'inline <phone> stripped when phone unticked');
    const tagsText = scoped.sources.find(r => r.id === 'tags').text;
    assert.ok(tagsText.includes('<TRAIT:KIND>'));
    for (const bad of ['SECRET_TAG', 'ROLLED', 'THINK_TAG', 'GHOST_TAG', 'SEC_NAME']) {
        assert.ok(!tagsText.includes(bad), `tags leaked ${bad}`);
    }
    for (const bad of ['SECRET_TAG', 'ROLLED', 'THINK_TAG']) {
        assert.ok(!scoped.text.includes(bad), `scoped leaked ${bad}`);
    }

    // strictPov also blocks empty knowers on non-private source; includeSecrets allows narrator lore with masked snippet
    s.style.strictPov = true;
    const strictCol = await IDX.collectProposalSources({ sources: ['lore'], selectedOnly: true });
    assert.ok(!strictCol.text.includes('EMPTY_KNOWERS_WORLD'));
    assert.ok(!strictCol.text.includes('NARRATOR_ONLY_LORE'));
    s.style.strictPov = false;
    const secLore = await IDX.collectProposalSources({ sources: ['lore', 'tags'], selectedOnly: true, includeSecrets: true, redactLog: true });
    assert.ok(secLore.text.includes('NARRATOR_ONLY_LORE'));
    assert.ok(secLore.text.includes('PRIV_TAG_BODY'));
    assert.equal(secLore.sources.find(r => r.id === 'lore').containsSecret, true);
    assert.equal(secLore.sources.find(r => r.id === 'lore').snippet, '[Hidden — spoiler-safe]');
    assert.equal(secLore.sources.find(r => r.id === 'tags').containsSecret, true);
    assert.equal(secLore.sources.find(r => r.id === 'tags').snippet, '[Hidden — spoiler-safe]');

    // A-M2: phone requireAll for pairs, unselected phone snippet masked when focusIds empty, multi-char messages viewer
    const histCalls = [];
    const fakeHost = {
        mem: () => m, S: () => s, ctx: () => stCtx, chatEpoch: () => 1, chatId: () => m.chatId,
        historySheet: (ids, mc, pc, opt) => { histCalls.push({ ids, opt }); return 'Chat "Secret DM" (vesper, carol):\n  [vesper] ALL_DM_BODY'; },
    };
    const unselPhone = await AIP.collectProposalSources(fakeHost, { sources: ['messages'] });
    const phRow = unselPhone.sources.find(r => r.id === 'phone');
    assert.equal(phRow.available, true);
    assert.equal(phRow.snippet, '[Hidden — spoiler-safe]');
    const pairPhone = await AIP.collectProposalSources(fakeHost, { sources: ['messages', 'phone'], charIds: ['vesper', 'bob'], selectedOnly: true });
    assert.deepEqual(histCalls.at(-1), { ids: ['vesper', 'bob'], opt: { requireAll: true } });
    assert.ok(!pairPhone.text.includes('PRIVATE_INLINE_DM'), 'multi-char messages strips inline <phone>');
    const singlePhone = await AIP.collectProposalSources(fakeHost, { sources: ['messages', 'phone'], charId: 'vesper', selectedOnly: true });
    assert.ok(singlePhone.text.includes('PRIVATE_INLINE_DM'), 'single-char messages with phone ticked keeps own <phone>');

    // A-L8: caps: 0 / tokenCaps: 0, truncated totalChars/totalTokens, string-array sources, vision skips tier cap
    const zeroCap = await AIP.collectProposalSources(fakeHost, { sources: ['card', 'messages'], caps: { card: 0 }, tokenCaps: { messages: 0 }, selectedOnly: true });
    assert.equal(zeroCap.sources.find(r => r.id === 'card').chars, 0);
    assert.equal(zeroCap.sources.find(r => r.id === 'messages').chars, 0);
    s.ai.tiers.fast.maxContextChars = 100;
    s.ai.tiers.fast.maxPromptChars = 100;
    const truncEst = IDX.estimateProposalTokens({
        kind: 'scan',
        sources: { sources: [{ id: 'card', selected: true, chars: 500, tokens: 125 }], text: 'z'.repeat(80), totalChars: 80, totalTokens: 20 },
    });
    assert.equal(truncEst.inputChars, 80);
    assert.equal(truncEst.inputTokens, 20);
    assert.equal(truncEst.overContext, false);
    const strArrEst = IDX.estimateProposalTokens({ kind: 'scan', sources: ['card', 'lore'] });
    assert.ok(strArrEst.inputTokens > 0, 'string-array sources must not produce 0 inputTokens');
    const visEst = IDX.estimateProposalTokens({ kind: 'vision', system: 'x'.repeat(500), user: 'y'.repeat(500) });
    assert.equal(visEst.overContext, false);
    assert.equal(visEst.warning, '');

    // A-H4: s.names.tellReal = true must not leak secret real names or knownBy on non-secret proposals
    s.names.tellReal = true;
    s.ai.tiers.fast.maxContextChars = null;
    s.ai.tiers.fast.maxPromptChars = null;
    stCtx.groupId = '';
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Vesper', mes: 'Vesper walked past the pier.' }];
    const seenPrompts = [];
    stCtx.generateRaw = async req => { seenPrompts.push(req.prompt); return JSON.stringify({ fields: { role: 'courier' }, style: { plot: 'novel' } }); };
    await IDX.proposeProfileFill('vesper', { fields: ['role'] });
    await IDX.propose.style();
    await IDX.propose.style({ publicOnly: true });
    for (const p of seenPrompts) {
        assert.ok(!p.includes('Éléna') && !p.includes('Vance') && !p.includes('Only Bob knows'), `tellReal leaked in prompt: ${p}`);
    }
    for (const entry of IDX.state.promptLog.slice(-3)) {
        assert.ok(!String(entry.user).includes('Éléna') && !String(entry.user).includes('Vance'));
    }
});

test('P5.1A (A-T4, A-M5, A-M6, A-L2): undo stack concurrency/ctx guards, recoverFromBackup theme, and rename/merge clear', async () => {
    const stack = AIP.createProposalUndoStack({ max: 10 });
    const m1 = { id: 1 };
    let epoch = 1;
    const ctx = { chatEpoch: () => epoch, mem: () => m1, chatId: () => 'c1', settings: { ai: { customKey: 'sk-undosecret1234567890' } } };

    // ctx: {} and chatId: '' fail closed
    const idCtx = stack.push({ label: 'ctx', chatEpoch: 1, mem: m1, chatId: 'c1', undo: () => {} });
    assert.equal((await stack.undo(idCtx, {})).aborted, true);
    assert.equal((await stack.undo(idCtx, { chatEpoch: 1, mem: m1, chatId: '' })).aborted, true);
    assert.equal((await stack.undo(idCtx, { chatEpoch: 1, mem: m1 })).aborted, true);
    assert.equal(stack.list({}).length, 0);
    assert.equal((await stack.undo(idCtx, ctx)).ok, true);

    // Double-undo returns busy; distinct async undos are serialized
    let releaseA;
    const order = [];
    const idA = stack.push({ label: 'A', chatEpoch: 1, mem: m1, chatId: 'c1', undo: async () => { order.push('A-start'); await new Promise(r => { releaseA = r; }); order.push('A-end'); } });
    const idB = stack.push({ label: 'B', chatEpoch: 1, mem: m1, chatId: 'c1', undo: async () => { order.push('B-run'); } });
    const pA = stack.undo(idA, ctx);
    const pADup = await stack.undo(idA, ctx);
    assert.equal(pADup.reason, 'busy');
    const pB = stack.undo(idB, ctx);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(order, ['A-start'], 'B must wait for A');
    releaseA();
    assert.equal((await pA).ok, true);
    assert.equal((await pB).ok, true);
    assert.deepEqual(order, ['A-start', 'A-end', 'B-run']);

    // Duplicate ID + clear() mid-undo does not drop newer entry
    let releaseDup;
    stack.push({ id: 'same', label: 'old', chatEpoch: 1, mem: m1, chatId: 'c1', undo: () => new Promise(r => { releaseDup = r; }) });
    const pOld = stack.undo('same', ctx);
    await Promise.resolve();
    stack.clear();
    stack.push({ id: 'same', label: 'new', chatEpoch: 1, mem: m1, chatId: 'c1', undo: () => {} });
    releaseDup();
    await pOld;
    assert.deepEqual(stack.list().map(x => x.label), ['new']);
    stack.clear();

    // Failed and throwing undos stay on stack and scrub credentials
    const idFail = stack.push({ label: 'fail', chatEpoch: 1, mem: m1, chatId: 'c1', undo: () => ({ ok: false, error: 'bad sk-undosecret1234567890' }) });
    const idThrow = stack.push({ label: 'throw', chatEpoch: 1, mem: m1, chatId: 'c1', undo: () => { throw new Error('boom sk-undosecret1234567890'); } });
    const rf = await stack.undo(idFail, ctx);
    const rt = await stack.undo(idThrow, ctx);
    assert.equal(rf.ok, false);
    assert.ok(!rf.error.includes('sk-undosecret1234567890'));
    assert.equal(rt.ok, false);
    assert.ok(!rt.error.includes('sk-undosecret1234567890'));
    assert.equal(stack.list().length, 2);

    // Mid-await epoch abort removes entry and reports aborted
    const idAb = stack.push({ label: 'ab', chatEpoch: 1, mem: m1, chatId: 'c1', undo: async () => { epoch = 2; } });
    const rAb = await stack.undo(idAb, ctx);
    assert.equal(rAb.aborted, true);
    assert.ok(!stack.list().some(x => x.id === idAb));

    // recoverFromBackup reloads active cardTheme and recomputes setupPending
    const disk = makeDisk();
    const { m } = resetSt({ chatId: 'p5-rec-theme', disk });
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_rec.png' }];
    stCtx.characterId = 0;
    disk.putJson(AM.cardThemeFile('maya_rec.png'), { schema: 'phonesim-theme/v1', appSkins: { chats: { label: 'RecChat' } } });
    await IDX.readActiveCardTheme({ silent: true });
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, 'RecChat');
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };
    m.cast.bob = { id: 'bob', name: 'Bob', kind: 'character' };
    assert.equal((await IDX.writeBackup()).ok, true);
    IDX.state.setupPending = false;
    const rec = await IDX.recoverFromBackup({ save: false });
    assert.equal(rec.ok, true);
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, 'RecChat');
    assert.equal(IDX.state.cardThemeMeta.found, true);
    assert.equal(IDX.state.setupPending, true);

    // Dynamic chatId in createProposeApi + applyProposal fails closed when snap.chatId === ''
    const rm = IDX.state.memory.mem;
    const dynId = IDX.state.proposalUndo.push({
        label: 'dyn', chatEpoch: IDX.state.chatEpoch, mem: rm, chatId: rm.chatId,
        undo: async () => { rm.chatId = ''; IDX.state.memory.chatId = ''; },
    });
    assert.equal((await IDX.undoProposal(dynId)).aborted, true);
    const pr = AIP.normalizeProposal({ kind: 'style', chatEpoch: IDX.state.chatEpoch, chatId: 'p5-rec-theme', items: [{ key: 'style.plot', proposed: 'epic', checked: true }] });
    assert.equal((await IDX.applyProposal(pr)).aborted, true);
    rm.chatId = 'p5-rec-theme'; IDX.state.memory.chatId = 'p5-rec-theme';

    // renameCharacterId and mergeCharacters clear proposalUndo and sealed proposals
    stCtx.generateRaw = async () => JSON.stringify({ id: 'sh', name: 'Shade', mystery: { linkedTo: 'bob', truth: 'SEALED_T' } });
    const myRes = await IDX.propose.mystery({ hideFromMe: true });
    assert.ok(myRes.proposal.items[0].meta.sealedToken);
    IDX.state.proposalUndo.push({ label: 'r1', chatEpoch: IDX.state.chatEpoch, mem: rm, chatId: rm.chatId, undo: () => {} });
    assert.equal(IDX.proposalUndoList().length, 1);
    await IDX.renameCharacterId('alice', 'alicia');
    assert.equal(IDX.proposalUndoList().length, 0);
    await IDX.applyProposal(myRes.proposal);
    assert.notEqual(rm.cast.sh?.mystery?.truth, 'SEALED_T', 'sealed proposal cleared on rename');

    IDX.state.proposalUndo.push({ label: 'r2', chatEpoch: IDX.state.chatEpoch, mem: rm, chatId: rm.chatId, undo: () => {} });
    await IDX.mergeCharacters('alicia', 'bob');
    assert.equal(IDX.proposalUndoList().length, 0);
});

test('P5.1A (A-T5, A-H3, A-M7, A-M8, A-L5): preset parity, full->free, tokensByKind, forbidden paths, and post-switch undo', async () => {
    const { m, s } = resetSt();
    // DEFAULTS-path parity
    const hasPath = (obj, p) => p.split('.').reduce((cur, k) => (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, k) ? cur[k] : Symbol.for('missing')), obj) !== Symbol.for('missing');
    for (const [pk, preset] of Object.entries(AIP.API_MIX_PRESETS)) {
        for (const path of Object.keys(preset.set)) {
            assert.ok(hasPath(IDX.api.DEFAULTS, path), `Preset ${pk} path missing from DEFAULTS: ${path}`);
        }
    }

    // Container paths & widened secret keys rejected; tokens and web.secrets allowed
    for (const bad of ['ai', 'ai.tiers', 'ai.tiers.fast', 'vision', 'images', 'vision.check', 'vision.check.why', 'ai.custom_key', 'ai.custom_url', 'ai.custom_include_headers', 'x.refreshToken', 'x.clientSecret', 'x.key', 'ai.__proto__.x']) {
        assert.equal(AIP.isForbiddenSettingPath(bad), true, `Expected forbidden: ${bad}`);
    }
    for (const ok of ['events.tokens', 'ai.maxTokens', 'web.secrets', 'web.rawSecrets', 'ai.tiers.fast.maxContextChars', 'ai.tierByKind', 'images.style', 'vision.enabled']) {
        assert.equal(AIP.isForbiddenSettingPath(ok), false, `Expected allowed: ${ok}`);
    }
    const host = {
        state: IDX.state, memory: IDX.state.memory, mem: () => IDX.state.memory.mem,
        S: IDX.S, rawSettings: IDX.rawSettings, ovSet: IDX.ovSet, ovClear: IDX.ovClear, isOverridden: IDX.isOverridden,
        chatEpoch: () => IDX.state.chatEpoch,
    };
    s.ai.customKey = 'KEEP_ROOT_KEY';
    const blocked = AIP.applySettingPaths(host, [['ai', { customKey: 'HACK' }], ['ai.tiers.fast', { customKey: 'HACK' }], ['vision', {}], ['images', {}]], { scope: 'chat' });
    assert.equal(blocked.count, 0);
    assert.equal(IDX.rawSettings().ai.customKey, 'KEEP_ROOT_KEY');

    // Nested secret keys stripped on plain-object write, and settingsScope === null still swaps cleanly
    IDX.state.settingsScope = null;
    const nested = AIP.applySettingPaths(host, [['canon.books', { World: { allowEdit: true, apiKey: 'DROP_ME' } }]], { scope: 'chat' });
    assert.equal(nested.count, 1);
    assert.equal(IDX.state.settingsScope, null);
    assert.equal(m.settingsOverride.canon.books.World.allowEdit, true);
    assert.equal(m.settingsOverride.canon.books.World.apiKey, undefined);
    assert.equal(IDX.rawSettings().canon.books.World, undefined);
    assert.equal(nested.restore().ok, true);
    IDX.state.settingsScope = 'global';

    // Plain-object path with existing override restores raw after assignWithOverrides (A-M7)
    IDX.rawSettings().canon.books = { A: { allowEdit: false }, B: { allowEdit: true } };
    IDX.ovSet(['canon', 'books', 'A', 'allowEdit'], true);
    const po = AIP.applySettingPaths(host, [['canon.books', { A: { allowEdit: true }, C: { allowEdit: true } }]], { scope: 'global' });
    assert.equal(IDX.rawSettings().canon.books.B, undefined);
    assert.equal(po.restore().ok, true);
    assert.deepEqual(IDX.rawSettings().canon.books.B, { allowEdit: true });
    assert.equal(IDX.rawSettings().canon.books.C, undefined);

    // full -> free resets standard/strong/coding maxContextChars and routes other/apps/app-edit to fast
    assert.equal(IDX.applyApiMixPreset('full').ok, true);
    assert.equal(IDX.S().ai.tiers.coding.maxContextChars, 64000);
    assert.equal(IDX.applyApiMixPreset('free').ok, true);
    assert.equal(IDX.S().ai.tiers.standard.maxContextChars, 12000);
    assert.equal(IDX.S().ai.tiers.strong.maxContextChars, 12000);
    assert.equal(IDX.S().ai.tiers.coding.maxContextChars, 12000);
    assert.equal(IDX.S().ai.tierByKind.other, 'fast');
    assert.equal(IDX.S().ai.tierByKind.apps, 'fast');
    assert.equal(IDX.S().ai.tierByKind['app-edit'], 'fast');

    // o.items: non-plain ai.tierByKind ignored, invalid types/enums rejected, tierProfiles kept without repeating o.tierProfiles
    const tbkBefore = Object.assign({}, IDX.rawSettings().ai.tierByKind);
    const customRes = IDX.applyApiMixPreset('hybrid', {
        items: [
            { key: 'ai.tierByKind', proposed: 'not-an-object' },
            { key: 'ai.expansion', proposed: 'bogus' },
            { key: 'copilot.ai', proposed: 'true' },
            { key: 'ai.contextMessages', proposed: -5 },
            { key: 'ai.tiers.fast.source', proposed: 'profile' },
            { key: 'ai.tiers.fast.profileId', proposed: 'p-fast-1' },
        ],
    });
    assert.equal(customRes.ok, true);
    assert.equal(customRes.appliedCount, 2);
    assert.deepEqual(IDX.rawSettings().ai.tierByKind, tbkBefore);
    assert.equal(IDX.S().ai.tiers.fast.source, 'profile');
    assert.equal(IDX.S().ai.tiers.fast.profileId, 'p-fast-1');

    // tokensByKind shadowing cleared/synced via setKindCap and restored on undo (global + chat)
    IDX.rawSettings().ai.tokensByKind.expand = 5000;
    const rGlob = IDX.applyApiMixPreset('free', { scope: 'global' });
    assert.equal(BUD.getKindCap(IDX.S(), 'expand'), 1000);
    assert.equal((await IDX.undoProposal(rGlob.undoId)).ok, true);
    assert.equal(BUD.getKindCap(IDX.S(), 'expand'), 5000);

    // Pre-existing chat override restored on undo + chat-scope tokensByKind masking
    IDX.ovSet(['ai', 'contextMessages'], 11);
    const rChat = IDX.applyApiMixPreset('free', { scope: 'chat' });
    assert.equal(IDX.S().ai.contextMessages, 4);
    assert.equal(BUD.getKindCap(IDX.S(), 'expand'), 1000);
    assert.equal(IDX.rawSettings().ai.tokensByKind.expand, 5000);
    assert.equal((await IDX.undoProposal(rChat.undoId)).ok, true);
    assert.equal(IDX.S().ai.contextMessages, 11);
    assert.equal(IDX.isOverridden('ai.contextMessages'), true);
    assert.equal(BUD.getKindCap(IDX.S(), 'expand'), 5000);

    // Post-chat-switch res.undo() refuses without mutating new chat
    const rSw = IDX.applyApiMixPreset('free', { scope: 'chat' });
    const m2 = MEM.emptyMemory('p5-chat-2');
    m2.settingsOverride = { ai: { contextMessages: 19 } };
    IDX.state.chatEpoch++;
    IDX.state.memory.mem = m2;
    const uSw = rSw.undo();
    assert.equal(uSw.ok, false);
    assert.equal(uSw.aborted, true);
    assert.equal(uSw.reason, 'chat-changed');
    assert.equal(m2.settingsOverride.ai.contextMessages, 19);

    // scope: 'chat' with m === null fails closed
    IDX.state.memory.mem = null;
    const noMem = IDX.applyApiMixPreset('free', { scope: 'chat' });
    assert.equal(noMem.ok, false);
    assert.equal(noMem.appliedCount, 0);
});

test('P5.1A (A-T6, A-M12, A-M13, A-L1, A-L7, P5.2-8): canon undo edge cases, diff, guards, and redacted toasts', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'sk-canonsecret1234567890';
    m.cast.vesper = { id: 'vesper', name: 'Vesper', kind: 'character', secret: { names: ['Elena Vance'], knownBy: [] } };
    const books = {
        World: { entries: { 1: { uid: 1, content: 'A. Maya moved. B.' }, 2: { uid: 2 } } },
        ChatBook: { entries: { 5: { uid: 5, comment: 'Phone Sim canon: FactX', content: 'OLD_OV' } } },
        'Legacy::Book': { entries: { 9: { uid: 9, content: 'LEGACY_OV' } } },
    };
    stCtx.chatMetadata = { world_info: 'ChatBook' };
    stCtx.getWorldInfoNames = () => Object.keys(books);
    stCtx.loadWorldInfo = async b => books[b] ? JSON.parse(JSON.stringify(books[b])) : null;
    stCtx.saveWorldInfo = async (b, d) => { books[b] = JSON.parse(JSON.stringify(d)); };
    s.canon = Object.assign({}, s.canon, { books: { World: { allowEdit: true } } });

    // Non-unique spliceConflictRewrite
    const sp = CANON.spliceConflictRewrite('dup and dup', { excerpt: 'dup' }, 'new');
    assert.equal(sp.ok, false);

    // canUndoConflict rejects missing refs, stale loreKey on edit, and open/dismissed
    assert.equal(CANON.canUndoConflict({ status: 'fixed', fixMode: 'override' }), false);
    assert.equal(CANON.canUndoConflict({ status: 'fixed', fixMode: 'edit', book: 'World', uid: 1, loreKey: 'ChatBook::5' }), false);
    assert.equal(CANON.canUndoConflict({ status: 'fixed', fixMode: 'override', overrideBook: 'ChatBook', overrideUid: 5, overrideCreated: false }), false);
    assert.equal(CANON.canUndoConflict({ status: 'open', fixMode: 'edit', book: 'World', uid: 1, before: 'x' }), false);
    assert.equal(CANON.canUndoConflict({ status: 'dismissed', fixMode: 'edit', book: 'World', uid: 1, before: 'x' }), false);

    // overrideCreated: false restores overrideBefore & overridePrevLoreMap (stripping __proto__)
    m.loreMap['ChatBook::5'] = { knowers: ['public'], source: 'canon', ref: 'orig' };
    const cfOv = { id: 'cfOv', src: 'lore', book: 'World', uid: 1, fact: 'FactX', fix: 'NEW_FACT', status: 'open' };
    const cfOpen = { id: 'cfOpen', src: 'lore', book: 'World', uid: 1, before: 'x', after: 'y', fixMode: 'edit', status: 'open' };
    const cfDis = { id: 'cfDis', src: 'lore', book: 'World', uid: 1, before: 'x', after: 'y', fixMode: 'edit', status: 'dismissed' };
    const cfNoSnap = { id: 'cfNoSnap', status: 'fixed', fixMode: 'override', overrideBook: 'ChatBook', overrideUid: 5, overrideCreated: false };
    const cfEdit = { id: 'cfEdit', src: 'lore', book: 'World', uid: 1, excerpt: 'Maya moved.', excerptStart: 3, excerptEnd: 14, rewrite: 'Maya stayed.', fact: 'FactE', fix: 'Maya stayed.', status: 'open' };
    const cfUndef = { id: 'cfUndef', src: 'lore', book: 'World', uid: 2, excerpt: '', excerptFull: true, rewrite: 'Filled', status: 'open' };
    const cfProto = { id: 'cfProto', src: 'lore', book: 'World', uid: 'toString', excerpt: '', excerptFull: true, rewrite: 'Bad', status: 'open' };
    const cfLegacy = { id: 'cfLegacy', status: 'fixed', fixMode: 'override', loreKey: 'Legacy::Book::9', overrideAfter: 'LEGACY_OV' };
    const cfMissingBook = { id: 'cfMB', status: 'fixed', fixMode: 'override', overrideBook: 'Book Elena Vance sk-canonsecret1234567890', overrideUid: 1 };
    m.conflicts = [cfOv, cfOpen, cfDis, cfNoSnap, cfEdit, cfUndef, cfProto, cfLegacy, cfMissingBook];

    assert.equal((await IDX.conflictAction('cfOpen', 'undo', { quiet: true })).reason, 'not-undoable');
    assert.equal((await IDX.conflictAction('cfDis', 'undo', { quiet: true })).reason, 'not-undoable');
    assert.equal((await IDX.conflictAction('cfNoSnap', 'undo', { quiet: true })).reason, 'no-snapshot');
    assert.equal(books.ChatBook.entries[5].content, 'OLD_OV');

    assert.equal(await IDX.conflictAction('cfOv', 'override', { quiet: true }), true);
    assert.equal(cfOv.overrideCreated, false);
    const ovDiff = IDX.conflictDiff('cfOv');
    assert.equal(ovDiff.applied, true);
    assert.equal(ovDiff.before, 'OLD_OV');
    assert.ok(ovDiff.after.includes('NEW_FACT'));
    assert.equal(IDX.conflictDiff('cfOv', { applied: true, rewrite: 'x' }), null);

    // Override modified-since
    books.ChatBook.entries[5].content = 'MANUAL_OV';
    assert.equal((await IDX.conflictAction('cfOv', 'undo', { quiet: true })).reason, 'modified-since');
    // Inject __proto__ into overrideBefore & overridePrevLoreMap to verify sanitization
    cfOv.overrideBefore = JSON.parse('{"uid":5,"comment":"Phone Sim canon: FactX","content":"OLD_OV","__proto__":{"polluted":1}}');
    cfOv.overridePrevLoreMap = JSON.parse('{"knowers":["public"],"ref":"orig","__proto__":{"polluted":1}}');
    let savedEntryObj = null;
    const origSave = stCtx.saveWorldInfo;
    stCtx.saveWorldInfo = async (b, d) => { if (b === 'ChatBook') savedEntryObj = d.entries[5]; return origSave(b, d); };
    assert.equal((await IDX.conflictAction('cfOv', 'undo', { quiet: true, force: true })).ok, true);
    assert.equal(savedEntryObj.polluted, undefined);
    assert.equal(Object.getPrototypeOf(savedEntryObj), Object.prototype);
    assert.equal(m.loreMap['ChatBook::5'].ref, 'orig');
    assert.equal(m.loreMap['ChatBook::5'].polluted, undefined);
    stCtx.saveWorldInfo = origSave;

    // Externally deleted override does NOT restore dangling overridePrevLoreMap
    assert.equal(await IDX.conflictAction('cfOv', 'override', { quiet: true }), true);
    assert.equal(cfOv.overrideCreated, false);
    assert.equal(cfOv.overrideUid, 5);
    delete books.ChatBook.entries[5];
    assert.equal((await IDX.conflictAction('cfOv', 'undo', { quiet: true })).ok, true);
    assert.equal(m.loreMap['ChatBook::5'], undefined);

    // Legacy loreKey with '::' uses lastIndexOf
    assert.equal((await IDX.conflictAction('cfLegacy', 'undo', { quiet: true })).ok, true);
    assert.equal(books['Legacy::Book'].entries[9], undefined);

    // rewrite: null rejected; undefined e.content stores ''; prototype uid rejected; switching edit <-> override clears stale fields
    assert.equal(await IDX.conflictAction('cfEdit', 'edit', { quiet: true, rewrite: null }), false);
    assert.equal(books.World.entries[1].content, 'A. Maya moved. B.');
    assert.equal(await IDX.conflictAction('cfProto', 'edit', { quiet: true }), false);
    assert.equal(await IDX.conflictAction('cfUndef', 'edit', { quiet: true }), true);
    assert.equal(cfUndef.before, '');
    assert.equal(CANON.canUndoConflict(cfUndef), true);

    assert.equal(await IDX.conflictAction('cfEdit', 'edit', { quiet: true }), true);
    const edDiff = IDX.conflictDiff('cfEdit');
    assert.equal(edDiff.applied, true);
    assert.equal(edDiff.before, 'A. Maya moved. B.');
    assert.equal(edDiff.after, 'A. Maya stayed. B.');
    // Legacy after === undefined requires force
    delete cfEdit.after;
    assert.equal((await IDX.conflictAction('cfEdit', 'undo', { quiet: true })).reason, 'modified-since');
    // Double-undo guard
    let relLoad;
    stCtx.loadWorldInfo = async b => { await new Promise(r => { relLoad = r; }); return JSON.parse(JSON.stringify(books[b])); };
    const u1 = IDX.conflictAction('cfEdit', 'undo', { quiet: true, force: true });
    const u2 = await IDX.conflictAction('cfEdit', 'undo', { quiet: true, force: true });
    assert.equal(u2.reason, 'busy');
    relLoad();
    assert.equal((await u1).ok, true);
    stCtx.loadWorldInfo = async b => books[b] ? JSON.parse(JSON.stringify(books[b])) : null;

    // Switching edit -> override -> edit clears opposite-mode fields
    assert.equal(await IDX.conflictAction('cfEdit', 'edit', { quiet: true }), true);
    assert.equal(await IDX.conflictAction('cfEdit', 'override', { quiet: true }), true);
    assert.equal(cfEdit.before, undefined);
    assert.equal(cfEdit.after, undefined);
    books.World.entries[1].content = 'A. Maya moved. B.';
    assert.equal(await IDX.conflictAction('cfEdit', 'edit', { quiet: true }), true);
    assert.equal(cfEdit.overrideBook, undefined);
    assert.equal(cfEdit.loreKey, undefined);

    // P5.2-8: undo warning toast & load/save error toasts redact credentials & spoilers with escapeHtml: true
    const warnCalls = [];
    const origWarn = globalThis.toastr.warning;
    globalThis.toastr.warning = (msg, title, opts) => { warnCalls.push({ msg, title, opts }); };
    try {
        const mb = await IDX.conflictAction('cfMB', 'undo', { quiet: false });
        assert.equal(mb.ok, false);
        assert.ok(!warnCalls[0].msg.includes('sk-canonsecret1234567890'));
        assert.ok(!warnCalls[0].msg.includes('Elena Vance'));
        assert.equal(warnCalls[0].opts.escapeHtml, true);
    } finally {
        globalThis.toastr.warning = origWarn;
    }
    toasts.length = 0;
    stCtx.loadWorldInfo = async () => { throw new Error('load fail sk-canonsecret1234567890'); };
    const le = await IDX.conflictAction('cfEdit', 'undo', { quiet: false });
    assert.equal(le.ok, false);
    assert.ok(!le.error.includes('sk-canonsecret1234567890'));
    stCtx.loadWorldInfo = async b => JSON.parse(JSON.stringify(books[b]));
    stCtx.saveWorldInfo = async () => { throw new Error('save fail sk-canonsecret1234567890'); };
    const se = await IDX.conflictAction('cfEdit', 'undo', { quiet: true });
    assert.equal(se.ok, false);
    assert.ok(!se.error.includes('sk-canonsecret1234567890'));

    // copy & chatLoreBook epoch-abort guards
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async () => { IDX.state.chatEpoch++; } } },
    });
    try {
        cfOpen.status = 'open';
        assert.equal(await IDX.conflictAction('cfOpen', 'copy', { quiet: false }), false);
        assert.equal(cfOpen.status, 'open');
    } finally {
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
    stCtx.chatMetadata = {};
    stCtx.saveWorldInfo = async () => { IDX.state.chatEpoch++; stCtx.chatMetadata = { other: true }; };
    assert.equal(await IDX.conflictAction('cfOv', 'override', { quiet: true }), false);
    assert.equal(stCtx.chatMetadata.world_info, undefined);
});

test('P5.1A (A-T7, A-H6, A-M10, A-M11, A-L4, A-N3, P5.2-8): lore levers, book sanitization, approveLore, and gateEntries', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'sk-loresecret1234567890';
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character' };

    assert.ok(LORE.LORE_LEVER_FIELDS.includes('secondary'));
    const lvNull = LORE.readLoreDraftLevers({ id: '1', entry: { depth: null, order: '', probability: '   ', sticky: null, cooldown: '', delay: null, scanDepth: 'abc', excludeRecursion: true, preventRecursion: true } });
    assert.equal(lvNull.depth, 4);
    assert.equal(lvNull.order, 100);
    assert.equal(lvNull.probability, 100);
    assert.equal(lvNull.sticky, 0);
    assert.equal(lvNull.scanDepth, null);
    assert.equal(lvNull.recursion, 'both');

    const lvZero = LORE.readLoreDraftLevers({ id: '2', entry: { depth: 0, order: 0, probability: 0, scanDepth: 0 } });
    assert.equal(lvZero.depth, 0);
    assert.equal(lvZero.order, 0);
    assert.equal(lvZero.probability, 0);
    assert.equal(lvZero.scanDepth, 0);

    const draft = { id: 'd1', book: 'OrigBook', knowers: ['alice'], entry: LORE.toEntry({ comment: 'Old', content: 'Body', keys: [] }, {}) };
    const longA = 'k'.repeat(160) + '1';
    const longB = 'k'.repeat(160) + '2';
    const patch = JSON.parse('{"__proto__":{"polluted":1},"comment":"TopComment","entry":{"title":"NestedTitle","__proto__":{"polluted":2}}}');
    Object.assign(patch, {
        depth: 0, order: 0, probability: 0, sticky: 5, cooldown: 5, delay: 5,
        keys: [longA, longB], recursion: 'both', enabled: 'false',
        book: 'A::B:C*D?E"F<G>H|I',
    });
    const p1 = LORE.applyLoreDraftPatch(draft, patch, { cast: m.cast });
    assert.equal(p1.ok, true);
    assert.equal(({}).polluted, undefined);
    assert.equal(draft.entry.comment, '[PhoneSim] TopComment');
    assert.equal(draft.entry.depth, 0);
    assert.equal(draft.entry.order, 0);
    assert.equal(draft.entry.probability, 0);
    assert.equal(draft.entry.key.length, 1, 'dedupes after slicing to 160');
    assert.equal(draft.entry.excludeRecursion, true);
    assert.equal(draft.entry.preventRecursion, true);
    assert.equal(draft.entry.disable, true);
    assert.ok(!/[\\/:*?"<>|]/.test(draft.book));

    // Blank sticky/cooldown/delay -> 0 without warnings; disable: 'false'; invalid '   ', [], floats, '..' book
    const pClear = LORE.applyLoreDraftPatch(draft, { sticky: '', cooldown: null, delay: '   ', disable: 'false' });
    assert.deepEqual(pClear.warnings, []);
    assert.equal(draft.entry.sticky, 0);
    assert.equal(draft.entry.cooldown, 0);
    assert.equal(draft.entry.delay, 0);
    assert.equal(draft.entry.disable, false);

    const prevBook = draft.book;
    const pBad = LORE.applyLoreDraftPatch(draft, { depth: '   ', order: [], position: 1.5, role: 0.5, logic: 2.2, book: '..', enabled: 'maybe' });
    assert.equal(pBad.warnings.length, 7);
    assert.equal(draft.book, prevBook);
    assert.equal(draft.entry.depth, 0);

    // approveLore: invalid patch, throw leaves draft unmutated & scrubs error, warnings forwarded, busy & snapshot safety, abort
    m.loreInbox = [{ id: 'loA', book: 'BookA', knowers: ['alice'], entry: LORE.toEntry({ comment: 'Orig', content: 'Orig', keys: [] }, {}) }];
    assert.equal((await IDX.approveLore('loA', 'not-an-object')).ok, false);
    assert.equal((await IDX.approveLore('loA', [])).ok, false);

    const written = { BookA: { entries: {} }, BookB: { entries: {} } };
    stCtx.getWorldInfoNames = () => Object.keys(written);
    stCtx.loadWorldInfo = async () => { throw new Error('disk fail sk-loresecret1234567890'); };
    const failAp = await IDX.approveLore('loA', { book: 'BookB', content: 'Changed', knowers: ['alice', 'ghost_who'] });
    assert.equal(failAp.ok, false);
    assert.ok(!failAp.error.includes('sk-loresecret1234567890'));
    assert.ok(failAp.warnings.some(w => w.includes('ghost_who')));
    assert.equal(m.loreInbox[0].book, 'BookA', 'draft not mutated on failed write');
    assert.equal(m.loreInbox[0].entry.content, 'Orig');

    let relWrite;
    stCtx.loadWorldInfo = async b => {
        await new Promise(r => { relWrite = r; });
        return JSON.parse(JSON.stringify(written[b]));
    };
    stCtx.saveWorldInfo = async (b, d) => { written[b] = d; };
    const ap1 = IDX.approveLore('loA', { knowers: ['alice', 'nobody'] });
    const apDup = await IDX.approveLore('loA');
    assert.equal(apDup.ok, false);
    assert.equal(apDup.reason, 'busy');
    // Concurrent mutation of inbox draft must not redirect BookA save to BookB
    m.loreInbox[0].book = 'BookB';
    await Promise.resolve();
    await Promise.resolve();
    relWrite();
    const ap1Res = await ap1;
    assert.equal(ap1Res.ok, true);
    assert.equal(ap1Res.book, 'BookA');
    assert.ok(ap1Res.warnings.some(w => w.includes('nobody')));
    assert.equal(Object.keys(written.BookA.entries).length, 1);
    assert.equal(Object.keys(written.BookB.entries).length, 0);

    // approveLore abort on chatEpoch bump
    m.loreInbox = [{ id: 'loB', book: 'BookA', knowers: ['alice'], entry: LORE.toEntry({ comment: 'B', content: 'B', keys: [] }, {}) }];
    stCtx.loadWorldInfo = async () => { IDX.state.chatEpoch++; return { entries: {} }; };
    const apAb = await IDX.approveLore('loB');
    assert.equal(apAb.ok, false);
    assert.equal(apAb.aborted, true);

    // gateEntries blocks ['__none__'], ['__none__', 'public'], and ['narrator'] under allowNarrator: false
    const list = [{ world: 'W', uid: 1 }, { world: 'W', uid: 2 }, { world: 'W', uid: 3 }, { world: 'W', uid: 4 }];
    const kn = { 1: ['__none__'], 2: ['__none__', 'public'], 3: ['narrator'], 4: ['public'] };
    LORE.gateEntries([list], { managedBooks: new Set(['W']), knowersOf: (_w, u) => kn[u], present: new Set(['alice']), allowNarrator: false });
    assert.deepEqual(list.map(x => x.uid), [4]);

    // Legacy loreMap book containing '::' is still treated as managed by onWorldInfoLoaded
    s.lore.gate = true;
    m.loreMap['Old::Book::7'] = { knowers: ['__none__'], source: 'characters', charId: 'alice', chatId: m.chatId };
    const wiLists = { globalLore: [{ world: 'Old::Book', uid: 7, content: 'hidden' }], characterLore: [], chatLore: [], personaLore: [] };
    await IDX.onWorldInfoLoaded(wiLists);
    assert.equal(wiLists.globalLore.length, 0);
});

test('P5.1A (A-T8, A-H2, A-M9/M14, A-L1/L3/L6/L9/L10, A-N2, UA-H2): runProposal, selectedItems, summaries, diff, skins, setup', async () => {
    const { m, s } = resetSt();
    s.ai.customKey = 'sk-runsecret1234567890';
    m.cast.vesper = { id: 'vesper', name: 'Vesper', kind: 'character', secret: { names: ['Elena Vance'], knownBy: [] }, persona: { secrets: 'TOP_SEC' } };

    // sliceGraphemes(Infinity) & computeTextDiff edge cases
    assert.equal(AIP.sliceGraphemes('a👨‍👩‍👧‍👦b', Infinity), 'a👨‍👩‍👧‍👦b');
    assert.deepEqual(AIP.computeTextDiff('', ''), { ops: [], added: 0, removed: 0, truncated: false });
    assert.deepEqual(AIP.computeTextDiff('a\r\nb\r', 'a\nb\n'), { ops: [{ type: 'eq', text: 'a\nb\n' }], added: 0, removed: 0, truncated: false });
    const wsDiff = AIP.computeTextDiff('a b', 'a   b');
    assert.ok(wsDiff.added > 0 && wsDiff.removed > 0);
    assert.equal(AIP.computeTextDiff('\r\n'.repeat(200), '\n'.repeat(200), { maxChars: 64 }).truncated, true);

    // summarizeValue + UA-H2 + A-N2
    assert.equal(AIP.summarizeValue({ type: 'list' }, [0, false, { a: 1 }, null, '']), '0, no, a: 1');
    assert.equal(AIP.summarizeValue({ type: 'select', options: [null, 'alpha', 'beta'] }, 'a'), 'a');
    assert.equal(AIP.summarizeValue({ type: 'select', options: [null, 'alpha', ['b', 'Bravo'], { value: 'c', label: 'Charlie' }] }, 'b'), 'Bravo');
    assert.equal(AIP.summarizeValue({ type: 'networks' }, [null, 'guild', { id: 'n1', role: 'lead' }]), 'guild, n1 (lead)');
    assert.equal(AIP.summarizeValue({ type: 'mystery', redacted: true }, 'RAW_TRUTH'), '[Hidden — spoiler-safe]');
    assert.ok(!AIP.summarizeValue({ type: 'mystery', meta: { sealedToken: 'tok1' } }, { name: 'X', mystery: { truth: 'LEAK1', linkedTo: 'bob' } }).includes('bob'));
    assert.ok(!AIP.summarizeValue({ type: 'mystery' }, { name: 'X', hideFromMe: true, mystery: { truth: 'LEAK2', linkedTo: 'bob' } }).includes('bob'));
    assert.ok(!AIP.summarizeValue({ type: 'mystery', meta: { hideFromMe: true } }, { name: 'X', mystery: { truth: 'LEAK3' } }).includes('LEAK3'));

    assert.equal(AIP.hasItemChanged({ key: 'n', type: 'networks', now: null, proposed: [] }), false);
    const cyc = { a: 1 }; cyc.self = cyc;
    assert.equal(AIP.hasItemChanged({ key: 'c', type: 'record', now: cyc, proposed: cyc }), false);
    const emptyKey = AIP.normalizeProposalItem({ key: '', id: 'validId', min: '', max: '  ', step: '', options: [JSON.parse('{"value":{"ok":1,"__proto__":{"p":1}}}')] });
    assert.equal(emptyKey.key, 'validId');
    assert.equal(emptyKey.min, null);
    assert.equal(emptyKey.max, null);
    assert.equal(emptyKey.step, null);
    assert.equal(Object.prototype.hasOwnProperty.call(emptyKey.options[0].value, '__proto__'), false);
    const litEmpty = AIP.diffProposalItems([{ key: 't', type: 'text', now: '', proposed: '(empty)' }])[0];
    assert.ok(litEmpty.textDiff.added > 0);
    const optApps = AIP.listOptInApps({ S: () => s, mem: () => m, homeApps: () => [{ id: 'wx2', type: 'weather', label: 'Wx' }, { id: 'cal2', type: 'calendar', label: 'Cal' }, { id: 'notes', type: 'notes', label: 'Notes' }] });
    assert.ok(!optApps.some(a => a.id === 'wx2' || a.id === 'cal2') && optApps.some(a => a.id === 'notes'));

    // A-H2: dryRun & collectedSources, spec.sourceOpts.redactLog, built.callOpts.redactLog, always-redacted kinds, publicOnly
    const secCol = await IDX.collectProposalSources({ sources: ['cast'], includeSecrets: true, redactLog: true, selectedOnly: true });
    assert.equal(secCol.containsSecret, true);
    const drySec = await IDX.propose.runSpec({
        kind: 't1', callKind: 'suggest',
        buildPrompt: ({ collected }) => ({ system: 'SYS', user: collected.text }),
        parse: () => ({ items: [] }),
    }, { collectedSources: secCol, dryRun: true });
    assert.equal(drySec.prompt.redacted, true);
    assert.equal(drySec.prompt.user, '[redacted]');

    for (const ck of ['secret-brief', 'quests', 'mystery']) {
        const dr = await IDX.propose.runSpec({
            kind: 'tk', callKind: ck, skipSources: true,
            buildPrompt: () => ({ system: 'S', user: 'U' }), parse: () => ({ items: [] }),
        }, { dryRun: true });
        assert.equal(dr.prompt.redacted, true, `${ck} dryRun must be redacted`);
        assert.equal(dr.prompt.user, '[redacted]');
    }
    const drSrcOpt = await IDX.propose.runSpec({
        kind: 'ts', callKind: 'suggest', sourceOpts: { redactLog: true },
        buildPrompt: () => ({ system: 'S', user: 'U' }), parse: () => ({ items: [] }),
    }, { dryRun: true });
    assert.equal(drSrcOpt.prompt.redacted, true);

    stCtx.generateRaw = async () => '{}';
    const rCallOpt = await IDX.propose.runSpec({
        kind: 'tc', callKind: 'suggest', skipSources: true,
        buildPrompt: () => ({ system: 'S', user: 'U', callOpts: { redactLog: true } }),
        parse: () => ({ items: [] }),
    });
    assert.equal(rCallOpt.proposal.redacted, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);

    // o.includeSecrets & untrusted/tampered collectedSources cannot weaken spec.publicOnly
    let pubSeen = '';
    const pubSpec = {
        kind: 'tp', callKind: 'suggest', publicOnly: true, defaultSources: ['cast'],
        buildPrompt: ({ collected }) => { pubSeen = collected.text; return { system: 'S', user: collected.text }; },
        parse: () => ({ items: [] }),
    };
    await IDX.propose.runSpec(pubSpec, { includeSecrets: true, redactLog: true, collectedSources: { sources: [], text: 'UNTRUSTED_TOP_SEC', publicOnly: true }, dryRun: true });
    assert.ok(!pubSeen.includes('UNTRUSTED_TOP_SEC') && !pubSeen.includes('TOP_SEC') && !pubSeen.includes('Elena'));
    const pubTrusted = await IDX.collectProposalSources({ sources: ['cast'], publicOnly: true, selectedOnly: true });
    pubTrusted.sources[0].text = 'TAMPERED';
    await IDX.propose.runSpec(pubSpec, { collectedSources: pubTrusted, dryRun: true });
    assert.ok(!pubSeen.includes('TAMPERED'));

    // A-L6: parsed.redacted redacts promptLog, o.signal abort says Request cancelled, errors scrubbed, preview/clone mem binding
    stCtx.generateRaw = async () => '{"ok":true}';
    const rParsedRed = await IDX.propose.runSpec({
        kind: 'tpr', callKind: 'suggest', skipSources: true,
        buildPrompt: () => ({ system: 'S', user: 'SENSITIVE_USER' }),
        parse: () => ({ items: [], redacted: true }),
    });
    assert.equal(rParsedRed.proposal.redacted, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    assert.equal(IDX.state.promptLog.at(-1).user, '[redacted]');

    const ac = new AbortController();
    ac.abort();
    let builtCalled = false;
    const rSig = await IDX.propose.runSpec({
        kind: 'tsig', buildPrompt: () => { builtCalled = true; return { system: 'S', user: 'U' }; }, parse: () => ({ items: [] }),
    }, { signal: ac.signal });
    assert.equal(rSig.aborted, true);
    assert.equal(rSig.error, 'Request cancelled.');
    assert.equal(builtCalled, false);

    const rBuildErr = await IDX.propose.runSpec({ kind: 'tbe', skipSources: true, buildPrompt: () => ({ error: 'err sk-runsecret1234567890' }), parse: () => ({}) });
    assert.ok(!rBuildErr.error.includes('sk-runsecret1234567890'));
    const rParseErr = await IDX.propose.runSpec({ kind: 'tpe', skipSources: true, buildPrompt: () => ({ system: 'S', user: 'U' }), parse: () => ({ error: 'err sk-runsecret1234567890' }) });
    assert.ok(!rParseErr.error.includes('sk-runsecret1234567890'));

    // A-M9 + 5-1B seams: selectedItems formats, disabled lock, meta pinning, sealedReplaced, applyProposal error flags
    let seenItems = null;
    const prop = AIP.normalizeProposal({
        kind: 'seltest', chatEpoch: IDX.state.chatEpoch, chatId: m.chatId,
        items: [
            { id: 'locked', key: 'locked', proposed: 'a', disabled: true },
            { id: 'alice:role', key: 'role', proposed: 'pilot', meta: { charId: 'alice' } },
            { id: 'sealed', key: 'sealed', type: 'mystery', proposed: { name: 'M' }, meta: { sealedToken: 'REAL_TOK', hideFromMe: true, sealed: true } },
            { id: 'num', key: 'num', type: 'number', proposed: 5 },
            { id: 'bool', key: 'bool', type: 'boolean', proposed: true },
            { id: 'txt', key: 'txt', type: 'text', proposed: 'hi' },
        ],
    });
    AIP.bindProposalMemory(prop, m);
    const applier = ({ items }) => { seenItems = items; return { ok: true, appliedCount: items.length }; };
    await IDX.applyProposal(prop, [
        { id: 'locked', disabled: false, proposed: 'hack' },
        { id: 'unknown:role', key: 'role', proposed: 'spy', meta: { sealedToken: 'FORGED', sealed: true } },
        { id: 'alice:role', proposed: 'ace', meta: { sealedToken: 'FORGED2' } },
        { id: 'sealed', meta: { sealedToken: 'FAKE', hideFromMe: false, sealed: false, sealedReplaced: ['truth', '__proto__', 'constructor', 'motive'] } },
    ], { apply: applier });
    assert.ok(!seenItems.some(i => i.id === 'locked'));
    const unk = seenItems.find(i => i.id === 'unknown:role');
    assert.equal(unk.meta.charId, undefined, 'unknown id must not fall back to byKey');
    assert.equal(unk.meta.sealedToken, undefined);
    assert.equal(unk.meta.sealed, undefined);
    assert.equal(seenItems.find(i => i.id === 'alice:role').meta.sealedToken, undefined);
    const sl = seenItems.find(i => i.id === 'sealed');
    assert.equal(sl.meta.sealedToken, 'REAL_TOK');
    assert.equal(sl.meta.hideFromMe, true);
    assert.equal(sl.meta.sealed, true);
    assert.deepEqual(sl.meta.sealedReplaced, ['truth', 'motive']);

    // sealedReplaced plain object + map with 0/false/'' + Set
    await IDX.applyProposal(prop, [{ id: 'sealed', meta: { sealedReplaced: JSON.parse('{"truth":1,"__proto__":{"x":1},"motive":0}') } }], { apply: applier });
    assert.deepEqual(seenItems[0].meta.sealedReplaced, { truth: true, motive: false });
    await IDX.applyProposal(prop, { num: 0, bool: false, txt: '', locked: 'no' }, { apply: applier });
    assert.deepEqual(seenItems.map(i => [i.id, i.proposed]), [['num', 0], ['bool', false], ['txt', '']]);
    await IDX.applyProposal(prop, new Set(['num', 'locked', 'txt']), { apply: applier });
    assert.deepEqual(seenItems.map(i => i.id), ['num', 'txt']);

    // applyProposal forwards unsupportedSchema, corrupt, needsForce and scrubs error
    const failRes = await IDX.applyProposal(prop, ['num'], {
        apply: () => ({ ok: false, error: 'bad sk-runsecret1234567890', unsupportedSchema: true, corrupt: false, needsForce: true }),
    });
    assert.equal(failRes.ok, false);
    assert.ok(!failRes.error.includes('sk-runsecret1234567890'));
    assert.equal(failRes.unsupportedSchema, true);
    assert.equal(failRes.corrupt, false);
    assert.equal(failRes.needsForce, true);

    // Cloned proposal and preview-only proposal both reject swapped mem without epoch bump
    const cloned = Object.assign({}, prop);
    const prevProp = drSrcOpt.proposal;
    const mOther = MEM.emptyMemory(m.chatId);
    IDX.state.memory.mem = mOther;
    assert.equal((await IDX.applyProposal(cloned, ['num'], { apply: applier })).aborted, true);
    assert.equal((await IDX.applyProposal(prevProp, [{ id: 'x', proposed: 1 }], { apply: applier })).aborted, true);
    IDX.state.memory.mem = m;

    // A-L3 + B-H6: cardTheme requires matching cardThemeMeta.file, skips x-, and saveAppProfile reverts to base label
    const baseChats = IDX.homeApps().find(a => a.id === 'chats').base.label;
    IDX.state.cardTheme = { appSkins: { chats: { label: 'Whisper' }, 'x-radio': { label: 'CardRadio' } } };
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, baseChats, 'ignored without matching cardThemeMeta.file');
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_al3.png' }];
    stCtx.characterId = 0;
    IDX.state.cardThemeMeta = { file: AM.cardThemeFile('other.png'), kind: 'card', key: 'other.png', loaded: true, found: true };
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, baseChats, 'ignored when cardThemeMeta.file mismatches');
    IDX.state.cardThemeMeta = { file: AM.cardThemeFile('maya_al3.png'), kind: 'card', key: 'maya_al3.png', loaded: true, found: true };
    assert.equal(IDX.buildStory().appSkins['x-radio'], undefined);
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, 'Whisper');
    IDX.saveAppProfile('chats', { label: baseChats });
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, baseChats);
    IDX.saveAppProfile('chats', { label: 'Whisper' });
    assert.equal(m.appSkins.chats, undefined);

    // A-T8 / A-L10: askStoryStart guards + error recomputes setupPending + openStorySetup non-API this
    let popups = 0;
    stCtx.callGenericPopup = async () => { popups++; return true; };
    s.enabled = false; await IDX.api.askStoryStart(); assert.equal(popups, 0); s.enabled = true;
    m.setupDismissed = true; await IDX.api.askStoryStart(); assert.equal(popups, 0); delete m.setupDismissed;
    m.setupCompleted = true; await IDX.api.askStoryStart(); assert.equal(popups, 0); delete m.setupCompleted;
    m.clock = { startSet: true }; await IDX.api.askStoryStart(); assert.equal(popups, 0); m.clock = {};
    IDX.state.setupSessionDismissed = true; await IDX.api.askStoryStart(); assert.equal(popups, 0); IDX.state.setupSessionDismissed = false;
    // Empty MM-DD from stubbed box.querySelector triggers setStoryStart error -> resets startAsked & recomputes setupPending
    await IDX.api.askStoryStart();
    assert.equal(popups, 1);
    assert.equal(m.startAsked, false);
    assert.equal(IDX.state.setupPending, true);

    let seenApi = null;
    IDX.registerStorySetupOpener(async a => { seenApi = a; return { ok: true }; });
    await IDX.openStorySetup.call({ state: { fake: true } }, {});
    assert.equal(seenApi, IDX.api);
    IDX.registerStorySetupOpener(null);
});

/* ------------------------------------------------------------------ 5. Phase 5-1B Core Fixes */

function makeMiniHost(overrides = {}) {
    const state = overrides.state || { chatEpoch: 1, promptLog: [], proposalUndo: AIP.createProposalUndoStack() };
    const m = Object.prototype.hasOwnProperty.call(overrides, 'm') ? overrides.m : MEM.emptyMemory('mini-1');
    const s = overrides.s || IDX.S();
    const calls = [];
    const base = {
        state,
        mem: () => m,
        S: () => s,
        rawSettings: () => s,
        ctx: () => stCtx,
        chatId: () => overrides.chatId || 'mini-1',
        chatEpoch: () => state.chatEpoch,
        undoStack: state.proposalUndo,
        saveMemory: () => {},
        saveSettings: () => {},
        rebuildEngine: () => {},
        updateInjection: () => {},
        callPhoneAI: async ({ system, user }, _s, opts = {}) => {
            calls.push({ kind: opts?.kind, system, user, opts });
            const raw = overrides.reply ? await overrides.reply({ system, user, opts }) : '{}';
            if (opts && opts.withMeta) return { text: raw, logIds: [] };
            return raw;
        },
    };
    const host = Object.assign(base, overrides);
    delete host.m;
    delete host.s;
    delete host.reply;
    if (typeof host.chatId === 'string') { const cid = host.chatId; host.chatId = () => cid; }
    return { host, m, s, state, calls };
}

test('P5.1B (B-T1, P5.2-6): proposeStyle and proposeImageStyle support allowNoMem for global scope and reject chat scope', async () => {
    const { s } = resetSt();
    const origPersp = s.style.perspective;
    const origStyle = s.images.style;
    IDX.state.memory.mem = null;
    stCtx.getCharacterCardFields = () => ({ description: 'A quiet detective drama in rainy London.' });

    // scope: 'chat' rejected without active chat
    const badSt = await IDX.propose.style({ scope: 'chat' });
    assert.equal(badSt.ok, false);
    assert.match(badSt.error, /No active chat/i);
    const badIm = await IDX.propose.imageStyle({ scope: 'chat' });
    assert.equal(badIm.ok, false);
    assert.match(badIm.error, /No active chat/i);

    // propose + apply globally with allowNoMem: true
    stCtx.generateRaw = async () => JSON.stringify({ style: { perspective: 'first', strictPov: true }, why: 'Fits noir' });
    const ps = await IDX.propose.style();
    assert.equal(ps.ok, true);
    assert.equal(ps.proposal.meta.allowNoMem, true);
    const badApply = await IDX.applyProposal(ps.proposal, null, { allowNoMem: true, scope: 'chat' });
    assert.equal(badApply.ok, false);
    const as = await IDX.applyProposal(ps.proposal, null, { allowNoMem: true });
    assert.equal(as.ok, true);
    assert.equal(IDX.S().style.perspective, 'first');
    assert.equal((await IDX.undoProposal(as.undoId)).ok, true);
    assert.equal(IDX.S().style.perspective, origPersp);

    stCtx.generateRaw = async () => JSON.stringify({ style: 'grainy monochrome 35mm', why: 'London fog' });
    const pi = await IDX.propose.imageStyle();
    assert.equal(pi.ok, true);
    assert.equal(pi.proposal.meta.allowNoMem, true);
    const ai = await IDX.applyProposal(pi.proposal, null, { allowNoMem: true });
    assert.equal(ai.ok, true);
    assert.equal(IDX.S().images.style, 'grainy monochrome 35mm');
    assert.equal((await IDX.undoProposal(ai.undoId)).ok, true);
    assert.equal(IDX.S().images.style, origStyle);
});

test('P5.1B (B-T2, B-H7, B-M1, B-N3, P5.2-6): photoTriggers undo, defaultRevealState, photoState isolation, redaction, rollback, circuit=other', async () => {
    let failUpload = false;
    const disk = makeDisk({
        onUploadFile: async body => (failUpload && body.name.includes('media')
            ? { ok: false, status: 500, text: async () => 'disk full' }
            : null),
    });
    const { m } = resetSt({ disk });
    m.cast.alice = { id: 'alice', uid: 'ch_aaaa1111', name: 'Alice', kind: 'character' };
    m.cast.bob = { id: 'bob', uid: 'ch_bbbb2222', name: 'Bob', kind: 'character', secret: { names: ['Victor Kestrel'], knownBy: [], revealed: false } };
    m.cast.shade = {
        id: 'shade', uid: 'ch_cccc3333', name: 'Shade', kind: 'mystery',
        mystery: {
            linkedTo: 'bob', revealed: false, hideFromMe: true,
            truth: 'cobalt_vault_heist', motive: 'erase_harbor_debt',
            endgame: 'sail_north_friday', knows: 'locker_code_4419',
        },
    };
    m.events = [
        EV.newEvent({ id: 'ev_open', name: 'Harbor Fair' }),
        EV.newEvent({ id: 'ev_sec', name: 'Victor Kestrel arrives' }),
        EV.newEvent({ id: 'ev_hid', name: 'cobalt_vault_heist aftermath' }),
    ];

    const storeId = 'p5bphoto';
    IDX.state.store.setChat('p5bkey', storeId);
    const lib = IDX.state.media;
    const folder = IDX.state.store.chatFolder;
    lib.chatId = storeId;
    lib.loadedFor = storeId;
    lib.storeLoaded = true;
    const k1 = `${folder}/alice__dock.png`;
    const k2 = `${folder}/alice__locked.png`;
    const k3 = `${folder}/alice__never.png`;
    const k4 = `${folder}/Victor%20Kestrel__clue.png`;
    const kOther = 'phonesim-other/stray.png';
    const baseItems = {
        [k1]: { id: 'dock', assetId: 'img_11110001', key: k1, owner: 'alice', subjects: ['ch_aaaa1111'], desc: 'Sunny dock', defaultRevealState: 'held', narrativeNote: 'orig', triggers: [] },
        [k2]: { id: 'lockedpic', assetId: 'img_11110002', key: k2, owner: 'alice', desc: 'Locked note', revealState: 'locked', triggers: [] },
        [k3]: { id: 'neverpic', assetId: 'img_11110003', key: k3, owner: 'alice', desc: 'Private snap', never: ['bob'], revealState: 'released', triggers: [] },
        [k4]: { id: 'clue_cobalt_vault_heist', assetId: 'img_11110004', key: k4, owner: 'alice', desc: 'Harbor note', tags: ['cobalt_vault_heist'], revealState: 'released', triggers: [] },
    };
    lib.store = { v: AM.MANIFEST_VERSION, items: JSON.parse(JSON.stringify(baseItems)), aliases: {} };
    lib.raw = [];
    lib.items = [
        Object.assign({ file: 'alice__dock.png', folder, circuit: 'chat' }, lib.store.items[k1]),
        Object.assign({ file: 'alice__locked.png', folder, circuit: 'chat' }, lib.store.items[k2]),
        Object.assign({ file: 'alice__never.png', folder, circuit: 'chat' }, lib.store.items[k3]),
        Object.assign({ file: 'Victor%20Kestrel__clue.png', folder, circuit: 'chat' }, lib.store.items[k4]),
        { key: kOther, id: 'stray', file: 'stray.png', folder: 'phonesim-other', circuit: 'other', owner: 'alice', desc: 'Other chat' },
    ];
    lib.byKey = new Map(lib.items.map(x => [x.key, x]));
    lib.byId = new Map(lib.items.map(x => [x.id, x]));
    disk.putJson(AM.chatFiles(storeId).media, lib.store);

    // Ensure buildAssetMetaView exposes rawRevealState/rawReleased without shadowing defaultRevealState
    const v1 = IDX.getAssetMeta(k1);
    assert.equal(v1.rawRevealState, '');
    assert.equal(v1.rawReleased, false);
    assert.equal(v1.revealState, 'held');

    // Absent photoState + another photo modified between apply and undo; prompt gets subjectIds (not UID)
    m.photoState = { img_11110001: { scope: 'chat', holders: [{ id: 'alice' }], never: ['bob'] }, img_other: { revealState: 'held' } };
    let seenPrompt = '';
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({
            subjects: ['alice', 'bob'],
            eventIds: ['ev_open'],
            triggers: [{ type: 'keywords', words: 'ferry' }],
            triggerMatch: 'any',
            triggerAction: 'suggest-in-inbox',
            narrativeNote: 'Ferry departs.',
            onViewed: { enabled: true, flag: 'saw_dock', knows: 'Saw ferry', knowsAbout: 'alice', once: true },
            revealState: 'released',
            virtualPath: 'places/dock',
        });
    };
    const p1 = await IDX.propose.photoTriggers({ photoId: k1 });
    assert.equal(p1.ok, true);
    assert.ok(seenPrompt.includes('"alice"') && !seenPrompt.includes('ch_aaaa1111'), 'prompt sends subjectIds, not UIDs');
    assert.equal(p1.proposal.items.find(i => i.key === 'triggerAction').now, '');
    // P5.2-6: castOpts omits hidden mystery; evOpts masks/filters secret names & hidden mystery
    const subjOpts = JSON.stringify(p1.proposal.items.find(i => i.key === 'subjects').options);
    assert.ok(!subjOpts.includes('shade') && !subjOpts.includes('Victor Kestrel'));
    const evOpts = JSON.stringify(p1.proposal.items.find(i => i.key === 'eventIds').options);
    assert.ok(!evOpts.includes('Victor Kestrel') && !evOpts.includes('cobalt_vault_heist'));

    const a1 = await IDX.applyProposal(p1.proposal);
    assert.equal(a1.ok, true);
    assert.equal(IDX.getAssetMeta(k1).virtualPathCustom, true);
    // Modify unrelated photoState entry between apply and undo
    m.photoState.img_other = { revealState: 'released', note: 'keep-me' };
    m.photoState.img_brand_new = { revealState: 'locked' };
    const u1 = await IDX.undoProposal(a1.undoId);
    assert.equal(u1.ok, true);
    const r1 = IDX.getAssetMeta(k1);
    assert.equal(r1.virtualPathCustom, false);
    assert.equal(r1.onViewed, null);
    assert.deepEqual(r1.subjectIds, ['alice']);
    assert.deepEqual(r1.eventIds, []);
    assert.equal(r1.triggerAction, '');
    assert.equal(r1.triggerMatch, 'all');
    assert.equal(lib.store.items[k1].revealState, undefined, 'manifest revealState stays absent');
    assert.equal(lib.store.items[k1].released, undefined, 'manifest released stays absent');
    assert.equal(r1.defaultRevealState, 'held');
    assert.equal(r1.revealState, 'held');
    assert.deepEqual(m.photoState.img_11110001, { scope: 'chat', holders: [{ id: 'alice' }], never: ['bob'] });
    assert.deepEqual(m.photoState.img_other, { revealState: 'released', note: 'keep-me' });
    assert.deepEqual(m.photoState.img_brand_new, { revealState: 'locked' });

    // Absent photoState key stays absent after undo
    delete m.photoState.img_11110001;
    const a1b = await IDX.applyProposal(p1.proposal, ['revealState']);
    assert.equal(a1b.ok, true);
    assert.ok(m.photoState.img_11110001);
    assert.equal((await IDX.undoProposal(a1b.undoId)).ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(m.photoState, 'img_11110001'), false);

    // SEALED_PLACEHOLDER blocked on narrativeNote / onViewed / virtualPath
    const phItems = [
        { id: 'narrativeNote', key: 'narrativeNote', proposed: AIG.SEALED_PLACEHOLDER },
        { id: 'onViewed', key: 'onViewed', proposed: { enabled: true, flag: AIG.SEALED_PLACEHOLDER } },
        { id: 'virtualPath', key: 'virtualPath', proposed: AIG.SEALED_PLACEHOLDER },
    ];
    const aPh = await IDX.applyProposal(p1.proposal, phItems);
    assert.equal(aPh.appliedCount, 0);
    assert.equal(IDX.getAssetMeta(k1).narrativeNote, 'orig');

    // saveStore reject rolls back lib.store.items and leaves photoState untouched without calling saveMemory
    let memSaves = 0;
    const prevSave = IDX.state.memory.save;
    IDX.state.memory.save = () => { memSaves++; };
    failUpload = true;
    const storeBefore = JSON.stringify(lib.store.items[k1]);
    const aFail = await IDX.applyProposal(p1.proposal, ['revealState', 'narrativeNote']);
    assert.equal(aFail.ok, false);
    assert.equal(JSON.stringify(lib.store.items[k1]), storeBefore);
    assert.equal(Object.prototype.hasOwnProperty.call(m.photoState, 'img_11110001'), false);
    assert.equal(memSaves, 0, 'saveMemory not called for failed photoState when UIDs already exist');
    failUpload = false;
    IDX.state.memory.save = prevSave;

    // Undo throw rolls back cleanly and keeps applied state
    const a1c = await IDX.applyProposal(p1.proposal, ['revealState']);
    assert.equal(a1c.ok, true);
    failUpload = true;
    const uFail = await IDX.undoProposal(a1c.undoId);
    assert.equal(uFail.ok, false);
    assert.equal(m.photoState.img_11110001.revealState, 'released');
    failUpload = false;

    // locked photo: proposed revealState 'released' is unchecked by default
    stCtx.generateRaw = async () => JSON.stringify({ revealState: 'released' });
    const p2 = await IDX.propose.photoTriggers({ photoId: k2 });
    assert.equal(p2.proposal.items.find(i => i.key === 'revealState').checked, false);

    // never.length makes released photo sensitive (redactLog: true)
    stCtx.generateRaw = async () => JSON.stringify({ narrativeNote: 'Keep away from Bob' });
    const p3 = await IDX.propose.photoTriggers({ photoId: k3 });
    assert.equal(p3.ok, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);

    // Decoded path (%20) + id/tags sensitivity + redaction of proposal, result.meta, undoLabel
    stCtx.generateRaw = async () => JSON.stringify({
        narrativeNote: 'Victor Kestrel planned cobalt_vault_heist',
        onViewed: { enabled: true, flag: 'cobalt_vault_heist_flag', knows: 'Victor Kestrel', knowsAbout: 'bob' },
        triggerMatch: 'any',
    });
    const p4 = await IDX.propose.photoTriggers({ photoId: k4 });
    assert.equal(p4.ok, true);
    assert.equal(p4.proposal.redacted, true);
    const p4Dump = JSON.stringify(p4.proposal);
    assert.ok(!p4Dump.includes('cobalt_vault_heist'), 'hidden mystery phrase redacted from proposal');
    assert.ok(!p4Dump.includes('Victor Kestrel') && !p4Dump.includes('Victor%20Kestrel'), 'secret name redacted from proposal');
    const a4 = await IDX.applyProposal(p4.proposal, ['triggerMatch']);
    assert.equal(a4.ok, true);
    const a4Dump = JSON.stringify(a4.result.meta);
    assert.ok(!a4Dump.includes('cobalt_vault_heist') && !a4Dump.includes('Victor Kestrel') && !a4Dump.includes('Victor%20Kestrel'));
    const undoEntry = IDX.state.proposalUndo.list().find(u => u.id === a4.undoId);
    assert.ok(undoEntry && !undoEntry.label.includes('cobalt_vault_heist') && !undoEntry.label.includes('Victor'));

    // circuit === 'other' rejected
    const pOther = await IDX.propose.photoTriggers({ photoId: kOther });
    assert.equal(pOther.ok, false);

    // assetAboutIds fallback (host without assetAboutIds) + custom saveAssetMeta mutating photoState before throw
    const { host: mini } = makeMiniHost({
        m,
        getAssetMeta: () => ({ key: 'k_hid', id: 'hid', circuit: 'chat', owner: 'shade', desc: 'Mystery pic', revealState: 'released', triggers: [] }),
        saveAssetMeta: async () => { m.photoState.k_hid = { revealState: 'released' }; throw new Error('boom'); },
        reply: async () => JSON.stringify({ revealState: 'held', narrativeNote: 'Safe surface note' }),
    });
    const pMini = await AIG.proposePhotoTriggers(mini, { photoId: 'k_hid' });
    assert.equal(pMini.ok, true);
    assert.equal(pMini.proposal.redacted, true);
    const aMini = await AIP.applyProposal(mini, pMini.proposal, ['revealState']);
    assert.equal(aMini.ok, false);
    assert.equal(m.photoState.k_hid, undefined, 'applyPhotoTriggers rolls back photoState on throwing host.saveAssetMeta');
});

test('P5.1B (B-T3, B-M3, B-M12, B-L3, B-L5, B-L9, P5.2-7, UA-M15, UA-H3): wizard edge cases, abort rollback, disk-first undo', async () => {
    let failDelete = false;
    const disk = makeDisk({
        supportDelete: true,
        onDeleteFile: async () => (failDelete ? { ok: false, status: 500, text: async () => 'err' } : null),
    });
    const { m, s } = resetSt({ disk });

    // B-L9: shouldPromptStorySetup is false when !s.weather
    assert.equal(AIG.shouldPromptStorySetup(m, Object.assign({}, s, { weather: null }), IDX.state), false);

    // B-L5: invalid o.preset is unchecked
    stCtx.generateRaw = async () => JSON.stringify({ mmdd: '05-01', time: '08:30' });
    const pBadPreset = await IDX.proposeSetupStep('basics', { preset: 'nonexistent_tier' });
    const presetItem = pBadPreset.proposal.items.find(i => i.key === 'apiMixPreset');
    if (presetItem) assert.equal(presetItem.checked, false);

    // B-M12 + B-L5: single runWeather call, skipWeather passed, weekday edit drops old year, non-auto s.weather.climate updated + undone
    let wxCalls = 0;
    let seenStart = null;
    s.weather.climate = 'temperate';
    m.clock = { date: '2024-10-15', time: '09:00', day: 1 };
    const { host: bHost } = makeMiniHost({
        m, s,
        setStoryStart: args => { seenStart = args; m.clock.date = '2026-10-15'; m.startSet = true; },
        runWeather: () => { wxCalls++; },
    });
    const ab1 = await AIG.applySetupStep(bHost, 'basics', [
        { id: 'weekday', key: 'weekday', proposed: 'Thursday', checked: true },
        { id: 'climate', key: 'climate', proposed: 'desert', checked: true },
    ]);
    assert.equal(ab1.ok, true);
    assert.equal(seenStart.skipWeather, true);
    assert.equal(seenStart.year, '', 'editing weekday without year clears fallback year');
    assert.equal(wxCalls, 1, 'runWeather runs once');
    assert.equal(s.weather.climate, 'desert');
    assert.equal((await bHost.undoStack.undo(ab1.undoId, { chatEpoch: bHost.chatEpoch(), mem: m, chatId: bHost.chatId() })).ok, true);
    assert.equal(s.weather.climate, 'temperate');

    // Fallback invalid time 99:99 rejected; weekday/year without mmdd warns
    m.clock = {};
    const abBad = await AIG.applySetupStep(bHost, 'basics', [
        { id: 'time', key: 'time', proposed: '99:99', checked: true },
        { id: 'weekday', key: 'weekday', proposed: 'Monday', checked: true },
    ]);
    assert.equal(abBad.appliedCount, 0);
    assert.ok(abBad.warnings.some(w => /24-hour/i.test(w)));
    assert.ok(abBad.warnings.some(w => /MM-DD/i.test(w)));

    // B-M12 + B-M10: setupWorld preserves later-day locations, emits all 7 new design keys, drops spoilers
    m.cast.vesper = { id: 'vesper', name: 'Vesper', kind: 'character', secret: { names: ['Elena Vance'], knownBy: [], revealed: false } };
    m.world.locations = [{ fromDay: 1, label: 'Old Pier' }, { fromDay: 4, label: 'North Ridge' }];
    stCtx.generateRaw = async () => JSON.stringify({
        worldSheet: { setting: 'Foggy harbor', culture: 'Elena Vance founded it' },
        worldDesign: {
            palette: { surface2: '#222222', muted: '#888888', border: 'rgba(255,255,255,0.2)', danger: '#ef4444', ok: '#22c55e' },
            fonts: { mono: 'mono' },
            shape: { borderWidth: 2 },
        },
        brands: { location: 'New Pier' },
    });
    const pw = await IDX.proposeSetupStep('world');
    assert.equal(pw.ok, true);
    assert.equal(pw.proposal.redacted, true);
    assert.ok(!JSON.stringify(pw.proposal.items).includes('Elena Vance'));
    for (const dk of ['design.palette.surface2', 'design.palette.muted', 'design.palette.border', 'design.palette.danger', 'design.palette.ok', 'design.fonts.mono', 'design.shape.borderWidth']) {
        assert.ok(pw.proposal.items.some(i => i.key === dk), `Missing design item ${dk}`);
    }
    const aw = await IDX.applySetupStep('world', pw.proposal);
    assert.equal(aw.ok, true);
    assert.ok(m.world.locations.some(l => l.fromDay === 4 && l.label === 'North Ridge'), 'later-day location preserved');
    assert.ok(m.world.locations.some(l => l.fromDay === 1 && l.label === 'New Pier'), 'day-1 location updated');

    // B-L3 / P5.2-7 / UA-M15: setupCast profiles + batchMode: 'compact', web marks setupSteps.cast, includeWeb: false
    m.cast.kai = { id: 'kai', name: 'Kai', kind: 'character' };
    delete m.setupSteps;
    stCtx.generateRaw = async () => JSON.stringify({ profiles: { kai: { fields: { role: 'navigator' } } } });
    const pcProf = await IDX.proposeSetupStep('cast', { mode: 'profiles', batchMode: 'compact', ids: ['kai'], fields: ['role'] });
    assert.equal(pcProf.ok, true);
    assert.equal(pcProf.estimate.calls, 1);
    assert.equal(pcProf.proposal.meta.setupStep, 'cast');
    const acProf = await IDX.applySetupStep('cast', pcProf.proposal, null); // opts = null guard
    assert.equal(acProf.ok, true);
    assert.ok(m.setupSteps.cast);
    assert.equal((await IDX.undoProposal(acProf.undoId)).ok, true);
    assert.equal(m.setupSteps, undefined);

    stCtx.generateRaw = async () => JSON.stringify({ feelings: [{ a: 'kai', b: 'vesper', trust: 60, warmth: 70, tension: 10 }] });
    const pcWeb = await IDX.proposeSetupStep('cast', { mode: 'web' });
    assert.equal(pcWeb.proposal.meta.setupStep, 'cast');
    const acWeb = await IDX.applyProposal(pcWeb.proposal);
    assert.equal(acWeb.ok, true);
    assert.ok(m.setupSteps.cast);
    assert.equal((await IDX.undoProposal(acWeb.undoId)).ok, true);
    assert.equal(m.setupSteps, undefined);

    stCtx.generateRaw = async () => JSON.stringify({
        cast: [{ id: 'nora', name: 'Nora', kind: 'character' }],
        feelings: [{ a: 'nora', b: 'kai', trust: 80, warmth: 80, tension: 5 }],
    });
    const pcNoWeb = await IDX.proposeSetupStep('cast', { includeWeb: false });
    assert.ok(!pcNoWeb.proposal.items.some(i => i.type === 'feeling'));

    // B-L3 / UA-H3: applySetupStep kind mismatch + chatEpoch/chatId mismatch on array items
    const badKind = await IDX.applySetupStep('basics', pcNoWeb.proposal);
    assert.equal(badKind.ok, false);
    assert.match(badKind.error, /does not match setup step/i);
    const badEp = await IDX.applySetupStep('basics', [{ id: 'time', key: 'time', proposed: '10:00', checked: true }], { chatEpoch: IDX.state.chatEpoch + 9 });
    assert.equal(badEp.aborted, true);
    const badCid = await IDX.applySetupStep('basics', [{ id: 'time', key: 'time', proposed: '10:00', checked: true }], { chatId: 'wrong-chat' });
    assert.equal(badCid.aborted, true);

    // Step 5: chat appSkins + appProfiles sync, enableTicked starters, optApp:calendar + feed:calendar(off) conflict
    s.feeds.schedule.calendar.mode = 'off';
    m.appProfiles = { chats: { label: 'OldChat', context: 'keep-ctx' } };
    stCtx.generateRaw = async () => JSON.stringify({
        apps: [{ id: 'chats', label: 'Pulse', icon: '💬', color: '#3b82f6' }],
        events: [{ name: 'Gale', prompt: 'Wind rises' }],
        rules: [{ name: 'Bell', then: { action: 'notify', text: 'Noon' } }],
        arcs: [{ name: 'Signal', premise: 'Old tower', lockLabel: 'Static' }],
        feeds: [{ key: 'calendar', mode: 'day', every: 4, focus: 'harbor' }],
    });
    const p5 = await IDX.proposeSetupStep('apps', { target: 'chat' });
    assert.equal(p5.ok, true);
    const calFeed = p5.proposal.items.find(i => i.key === 'feed:calendar');
    assert.equal(calFeed.proposed.mode, 'off');
    // Apply with optApp:calendar=true and feed:calendar(off) (without enableTicked) -> calendar stays ON
    const pickIds = ['skin:chats', 'optApp:calendar', 'feed:calendar'].filter(id => p5.proposal.items.some(i => i.id === id));
    const calItems = p5.proposal.items.filter(i => pickIds.includes(i.id)).map(i => Object.assign({}, i, { checked: true, proposed: i.key === 'optApp:calendar' ? true : i.proposed }));
    if (!calItems.some(i => i.key === 'optApp:calendar')) {
        calItems.push({ id: 'optApp:calendar', key: 'optApp:calendar', type: 'bool', proposed: true, checked: true });
    }
    const aCal = await IDX.applySetupStep('apps', p5.proposal, { target: 'chat', items: calItems });
    assert.equal(aCal.ok, true);
    assert.equal(m.appSkins.chats.label, 'Pulse');
    assert.equal(m.appProfiles.chats.label, undefined, 'stale skin key cleared from appProfiles');
    assert.equal(IDX.homeApps().find(a => a.id === 'chats').label, 'Pulse');
    assert.equal(m.appProfiles.chats.context, 'keep-ctx');
    assert.notEqual(s.feeds.schedule.calendar.mode, 'off', 'optApp:calendar=true keeps calendar enabled');
    assert.equal((await IDX.undoProposal(aCal.undoId)).ok, true);
    assert.equal(m.appProfiles.chats.label, 'OldChat');

    // Feed mode/enabled conflict reconciliation: user flips enabled=true while leaving mode='off'
    const feedOnly = Object.assign({}, calFeed, { checked: true, proposed: Object.assign({}, calFeed.proposed, { enabled: true, mode: 'off' }) });
    const aFeed = await IDX.applySetupStep('apps', p5.proposal, { target: 'chat', items: [feedOnly] });
    assert.equal(aFeed.ok, true);
    assert.notEqual(s.feeds.schedule.calendar.mode, 'off');
    assert.equal((await IDX.undoProposal(aFeed.undoId)).ok, true);

    // enableTicked: true enables ticked event/rule/arc/feed + disk-first undo leaves mem untouched when card delete fails
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_s5.png' }];
    stCtx.characterId = 0;
    const s5File = AM.cardThemeFile('maya_s5.png');
    const allStarterIds = p5.proposal.items.filter(i => ['appSkin', 'event', 'rule', 'arc', 'feed'].includes(i.type)).map(i => i.id);
    const aTick = await IDX.applySetupStep('apps', p5.proposal, { target: 'card', items: allStarterIds, enableTicked: true });
    assert.equal(aTick.ok, true);
    assert.equal(m.events[0].enabled, true);
    assert.equal(m.rules[0].enabled, true);
    assert.equal(m.quests[0].enabled, true);
    assert.ok(disk.files.has(s5File));
    failDelete = true;
    const uDiskFail = await IDX.undoProposal(aTick.undoId);
    assert.equal(uDiskFail.ok, false);
    assert.equal(m.events.length, 1, 'disk-first undo keeps m intact on card-theme undo failure');
    assert.equal(m.rules.length, 1);
    failDelete = false;
    assert.equal((await IDX.undoProposal(aTick.undoId)).ok, true);
    assert.equal(disk.files.has(s5File), false);
    assert.equal(m.events.length, 0);

    // optRes.aborted rolls back themeRes (both chat m and card theme file)
    AIP.registerOptInAppsProvider(() => [{
        id: 'x-opt', label: 'Opt', enabled: false,
        apply: async () => { IDX.state.chatEpoch++; return { ok: true }; },
    }]);
    const pAbort = await IDX.proposeSetupStep('apps', { target: 'card' });
    const optItem = pAbort.proposal.items.find(i => i.key === 'optApp:x-opt');
    assert.ok(optItem);
    const aAbort = await IDX.applySetupStep('apps', pAbort.proposal, {
        target: 'card',
        items: [
            pAbort.proposal.items.find(i => i.id === 'skin:chats'),
            Object.assign({}, optItem, { checked: true, proposed: true }),
        ],
    });
    assert.equal(aAbort.aborted, true);
    assert.equal(disk.files.has(s5File), false, 'card theme rolled back on optRes abort');
    AIP.registerOptInAppsProvider(null);
});

test('P5.1B (B-T4a, B-H1..H4, B-M10, B-L6, B-L8, B-N4, P5.2-1..3): secretBrief & mystery security, tags, sealing, TTL, collisions', async () => {
    const { m } = resetSt();
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'harborbob', aliases: ['BobbyK'], kind: 'character' };
    m.cast.vesper = {
        id: 'vesper', name: 'Vesper', kind: 'character',
        secret: { names: ['Elena Vance'], knownBy: [], revealed: false },
        persona: { outer: 'Calm', secrets: 'OLD_PERSONA_SECRET_SHOULD_NOT_APPEAR' },
    };
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity' };
    m.cast.other_my = {
        id: 'other_my', name: 'Phantom', kind: 'mystery',
        mystery: { linkedTo: 'vesper', revealed: false, hideFromMe: true, truth: 'UNRELATED_PHANTOM_TRUTH_99', motive: 'phantom_motive' },
    };
    m.cast.watcher = {
        id: 'watcher', name: 'Watcher', kind: 'mystery',
        mystery: {
            linkedTo: 'bob', revealed: false, hideFromMe: true,
            truth: 'sank the northern barge', motive: 'collect insurance payout',
            endgame: 'frame the harbor master', knows: 'manifest key 7712',
            nextHint: 'leave a brass compass', leaning: 'toward_pier_nine',
            candidates: [{ id: 'bob', why: 'owns_the_red_tugboat' }],
            clues: [{ id: 'c1', text: 'wet rope' }],
            log: [{ text: 'sent note 1' }],
            sent: 4,
            voice: 'sounds like harborbob',
            arcId: 'arc_old',
        },
    };
    m.quests = [
        ARCS.newArc({ id: 'arc_old', name: 'Old Arc', premise: 'hidden_arc_premise_alpha', linkedMysteries: ['watcher'] }),
        ARCS.newArc({ id: 'arc_new', name: 'New Arc', premise: 'hidden_arc_premise_beta' }),
    ];
    m.worldSheet = WORLD.normalizeSheet({ sections: { offlimits: { text: 'OLD_WORLD_SECRET', hidden: true } } });

    // B-H1: <think attr="1">, <filter="notes">, and \u003cthink\u003e detected & stripped on output
    for (const payload of [
        JSON.stringify({ brief: 'Quiet courier <think attr="1">Elena Vance</think>' }),
        JSON.stringify({ brief: 'Quiet courier <filter="notes">Elena Vance</filter>' }),
        '{"brief":"Quiet courier \\u003cthink\\u003eElena Vance\\u003c/think\\u003e"}',
    ]) {
        stCtx.generateRaw = async () => payload;
        const r = await IDX.propose.secretBrief({ target: 'persona', charId: 'vesper' });
        const it = r.proposal.items[0];
        assert.equal(it.checked, false, `hidden-tag leak must be flagged: ${payload}`);
        assert.ok(!it.proposed.includes('Elena Vance') && !it.proposed.includes('<think') && !it.proposed.includes('<filter'));
    }

    // P5.2-3 + B-H2 + B-N4: persona o.raw replaces (not concatenates), premise copy + safe detail when !hideDetail, hideFromMe honored, undo
    let seenPrompt = '';
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({ brief: 'Stole the emerald lighthouse ledger from Elena Vance.' });
    };
    const sbPers = await IDX.propose.secretBrief({ target: 'persona', charId: 'vesper', raw: 'Stole the emerald lighthouse ledger from the vault.' });
    assert.ok(!seenPrompt.includes('OLD_PERSONA_SECRET_SHOULD_NOT_APPEAR'));
    assert.ok(seenPrompt.includes('emerald lighthouse ledger'));
    assert.equal(sbPers.proposal.items[0].checked, false);
    assert.ok(sbPers.proposal.items[0].meta.leakWarning.includes('Elena Vance'), 'keeps safe detail alongside copiesPremise when !hideDetail');

    const sbPersHid = await IDX.propose.secretBrief({ target: 'persona', charId: 'vesper', raw: 'Stole the emerald lighthouse ledger.', hideFromMe: true });
    assert.equal(sbPersHid.proposal.items[0].redacted, true);
    assert.equal(sbPersHid.proposal.items[0].proposed, AIG.SEALED_PLACEHOLDER);
    assert.ok(sbPersHid.proposal.items[0].meta.leaks.every(l => !l.charId), 'charId dropped when hideDetail');

    stCtx.generateRaw = async () => JSON.stringify({ brief: 'Keeps her past guarded.' });
    const sbOk = await IDX.propose.secretBrief({ target: 'secret', charId: 'vesper' });
    const asb = await IDX.applyProposal(sbOk.proposal);
    assert.equal(m.cast.vesper.persona.secretBrief, 'Keeps her past guarded.');
    assert.equal((await IDX.undoProposal(asb.undoId)).ok, true);
    assert.equal(m.cast.vesper.persona.secretBrief, undefined);

    // B-H2: mystery brief scans all hidden fields + linkedTo id/handle/aliases
    for (const leak of ['sank the northern barge', 'collect insurance payout', 'frame the harbor master', 'manifest key 7712', 'leave a brass compass', 'toward_pier_nine', 'owns_the_red_tugboat', 'harborbob', 'BobbyK']) {
        stCtx.generateRaw = async () => JSON.stringify({ brief: `A rumor about ${leak}.` });
        const rm = await IDX.propose.secretBrief({ target: 'mystery', charId: 'watcher' });
        const it = rm.proposal.items[0];
        assert.equal(it.checked, false, `mystery leak missed: ${leak}`);
        assert.equal(it.redacted, true);
        assert.equal(it.proposed, AIG.SEALED_PLACEHOLDER);
        assert.ok(it.meta.leaks.every(l => !l.charId));
    }

    // B-L6 + P5.2-2: world secretBrief honors o.raw, includes collected.text, sets redacted, blocks SEALED_PLACEHOLDER on apply, undo
    stCtx.getCharacterCardFields = () => ({ description: 'WORLD_CARD_TOKEN_42' });
    stCtx.generateRaw = async req => { seenPrompt = req.prompt; return JSON.stringify({ brief: 'Mentions UNRELATED_PHANTOM_TRUTH_99.' }); };
    const sbWLeak = await IDX.propose.secretBrief({ target: 'world', section: 'offlimits', raw: 'NEW_WORLD_RAW', sources: ['card'] });
    assert.ok(seenPrompt.includes('NEW_WORLD_RAW') && !seenPrompt.includes('OLD_WORLD_SECRET'));
    assert.ok(seenPrompt.includes('WORLD_CARD_TOKEN_42'));
    assert.equal(sbWLeak.proposal.items[0].redacted, true);
    const awBlock = await IDX.applyProposal(sbWLeak.proposal, [{ id: 'brief', key: 'brief', proposed: AIG.SEALED_PLACEHOLDER }]);
    assert.equal(awBlock.appliedCount, 0);
    stCtx.generateRaw = async () => JSON.stringify({ brief: 'Keep the tone grounded.' });
    const sbWOk = await IDX.propose.secretBrief({ target: 'world', section: 'offlimits' });
    const awOk = await IDX.applyProposal(sbWOk.proposal);
    assert.equal(m.worldSheet.sections.offlimits.brief, 'Keep the tone grounded.');
    assert.equal((await IDX.undoProposal(awOk.undoId)).ok, true);
    assert.equal(m.worldSheet.sections.offlimits.brief || '', '');

    // Arc SEALED_PLACEHOLDER blocked
    stCtx.generateRaw = async () => JSON.stringify({ lockLabel: 'sank the northern barge' });
    const sbArc = await IDX.propose.secretBrief({ target: 'arc', arcId: 'arc_old' });
    assert.equal(sbArc.proposal.items[0].proposed, AIG.SEALED_PLACEHOLDER);
    const aaBlock = await IDX.applyProposal(sbArc.proposal, [{ id: 'lockLabel', key: 'lockLabel', proposed: AIG.SEALED_PLACEHOLDER }]);
    assert.equal(aaBlock.appliedCount, 0);

    // B-L6: deleted c across await returns error cleanly (no crash)
    m.cast.temp = { id: 'temp', name: 'Temp', kind: 'character', persona: { secrets: 'secret' } };
    stCtx.generateRaw = async () => { delete m.cast.temp; return JSON.stringify({ brief: 'ok' }); };
    const sbDel = await IDX.propose.secretBrief({ target: 'persona', charId: 'temp' });
    assert.equal(sbDel.ok, false);

    // B-H3: proposeMystery full JSON.stringify dump check (id/name/handle/alias/truth/prior hidden mystery scrubbed)
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({
            id: 'harborbob_spy', name: 'BobbyK', handle: 'bob_handle',
            bio: 'Knows UNRELATED_PHANTOM_TRUTH_99',
            outreachPrompt: 'Mentions z_draft_truth_55',
            mystery: {
                linkedTo: 'bob', truth: 'z_draft_truth_55', motive: 'z_motive_55',
                endgame: 'z_end_55', knows: 'z_knows_55', nextHint: 'z_hint_55',
                voice: 'like harborbob', brief: 'Mentions BobbyK',
            },
            why: 'Because Bob',
        });
    };
    const pm = await IDX.propose.mystery({ hideFromMe: true });
    assert.equal(pm.ok, true);
    assert.ok(!seenPrompt.includes('UNRELATED_PHANTOM_TRUTH_99'), 'other hidden mystery excluded from prompt');
    const fullDump = JSON.stringify(pm.proposal);
    for (const tok of ['harborbob', 'BobbyK', 'bob_handle', 'z_draft_truth_55', 'z_motive_55', 'z_end_55', 'z_knows_55', 'z_hint_55', 'UNRELATED_PHANTOM_TRUTH_99']) {
        assert.ok(!fullDump.includes(tok), `Full mystery proposal dump leaked: ${tok}`);
    }
    assert.equal(pm.proposal.items[0].proposed.name, 'Unknown Sender');

    // B-H4: expired TTL token refused
    const origNow = Date.now;
    Date.now = () => origNow() + AIG.SEALED_TTL_MS + 1000;
    try {
        const expAp = await IDX.applyProposal(pm.proposal);
        assert.equal(expAp.ok, false);
        assert.match(expAp.error, /expired/i);
    } finally {
        Date.now = origNow;
    }

    // B-H4: cross-chat token refused + consumed replay refused + stripped token with proposal.meta.hideFromMe refused
    const pm2 = await IDX.propose.mystery({ hideFromMe: true });
    const origCid = m.chatId;
    m.chatId = 'other-chat';
    IDX.state.memory.chatId = 'other-chat';
    assert.equal((await IDX.applyProposal(pm2.proposal, null, { ignoreEpoch: true })).ok, false, 'cross-chat token refused even with ignoreEpoch');
    m.chatId = origCid;
    IDX.state.memory.chatId = origCid;
    const stripped = JSON.parse(JSON.stringify(pm2.proposal));
    delete stripped.items[0].meta.sealed;
    delete stripped.items[0].meta.sealedToken;
    for (const f of ['truth', 'motive', 'endgame', 'knows', 'nextHint']) stripped.items[0].proposed.mystery[f] = '';
    assert.equal((await IDX.applyProposal(stripped)).ok, false);
    const ap2 = await IDX.applyProposal(pm2.proposal);
    assert.equal(ap2.ok, true);
    assert.equal((await IDX.undoProposal(ap2.undoId)).ok, true);
    const replay = await IDX.applyProposal(pm2.proposal);
    assert.equal(replay.ok, false, 'consumed sealed token cannot be replayed');

    // B-H4 + P5.2-1 + B-L8: update preserves sent/log/clues/candidates/leaning/revealed & hideFromMe (even when hideFromMe:false),
    // scrubs now.mystery.voice, honors meta.sealedReplaced, unlinks old arcId
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({
            name: 'Watcher', handle: 'watcher0',
            mystery: { linkedTo: 'bob', truth: 'new_sealed_truth', motive: 'new_sealed_motive', voice: 'quiet', brief: 'Short notes' },
        });
    };
    const pUp = await IDX.propose.mystery({ id: 'watcher', hideFromMe: false, arcId: 'arc_new' });
    assert.equal(pUp.ok, true);
    assert.ok(seenPrompt.includes('sank the northern barge'), 'own mystery scoped into update prompt');
    assert.ok(!seenPrompt.includes('UNRELATED_PHANTOM_TRUTH_99'), 'other hidden mystery stays excluded');
    assert.equal(pUp.proposal.items[0].meta.hideFromMe, true);
    assert.equal(pUp.proposal.items[0].now.mystery.voice, '', 'now.mystery.voice scrubbed');
    const edited = JSON.parse(JSON.stringify(pUp.proposal.items[0]));
    edited.proposed.mystery.truth = 'Author custom truth';
    edited.proposed.mystery.hideFromMe = false;
    edited.meta.sealedReplaced = ['truth'];
    const aUp = await IDX.applyProposal(pUp.proposal, [edited]);
    assert.equal(aUp.ok, true);
    const wm = m.cast.watcher.mystery;
    assert.equal(wm.truth, 'Author custom truth');
    assert.equal(wm.motive, 'new_sealed_motive');
    assert.equal(wm.hideFromMe, true, 'hideFromMe stays pinned');
    assert.equal(wm.sent, 4);
    assert.deepEqual(wm.log, [{ text: 'sent note 1' }]);
    assert.deepEqual(wm.clues, [{ id: 'c1', text: 'wet rope' }]);
    assert.equal(wm.leaning, 'toward_pier_nine');
    assert.equal(wm.candidates.length, 1);
    assert.equal(wm.revealed, false);
    assert.ok(!m.quests[0].linkedMysteries.includes('watcher'), 'old arcId unlinked');
    assert.ok(m.quests[1].linkedMysteries.includes('watcher'), 'new arcId linked');

    // Alias collision blocked + linkedTo rejects entity/mystery + c.uid on fallback host without M
    const { host: fbHost } = makeMiniHost({
        m,
        reply: async () => JSON.stringify({ id: 'veil', name: 'Veil', handle: 'veil0', mystery: { linkedTo: 'corp', truth: 't' } }),
    });
    const pFb = await AIG.proposeMystery(fbHost, { hideFromMe: false });
    assert.equal(pFb.proposal.items[0].proposed.mystery.linkedTo, '', 'entity rejected as linkedTo');
    const colItem = JSON.parse(JSON.stringify(pFb.proposal.items[0]));
    colItem.proposed.name = 'BobbyK';
    assert.equal((await AIP.applyProposal(fbHost, pFb.proposal, [colItem])).ok, false, 'alias collision blocked');
    const aFb = await AIP.applyProposal(fbHost, pFb.proposal);
    assert.equal(aFb.ok, true);
    assert.ok(AM.isCharUid(m.cast.veil.uid), 'c.uid assigned on fallback host');
});

test('P5.1B (B-T4b, B-H5, B-H6, B-M2, B-L4, B-N4, UA-M5, UA-M10): card theme schema, file binding, 6A keys, providerOpts, delete, spoilers', async () => {
    let readMode = 'normal';
    let deleteMode = 'ok';
    let switchOnUpload = false;
    const disk = makeDisk({
        supportDelete: true,
        onReadFile: async name => {
            if (!name.endsWith('__theme.json')) return null;
            if (readMode === '500') return { ok: false, status: 500, text: async () => 'err' };
            if (readMode === 'switch') { stCtx.characterId = 1; return null; }
            return null;
        },
        onUploadFile: async body => {
            if (switchOnUpload && body.name.endsWith('__theme.json')) stCtx.characterId = 1;
            return null;
        },
        onDeleteFile: async () => {
            if (deleteMode === '405') return { ok: false, status: 405, text: async () => '' };
            if (deleteMode === '500') return { ok: false, status: 500, text: async () => 'boom' };
            return null;
        },
    });
    const { m, s } = resetSt({ disk });
    stCtx.characters = [{ name: 'Maya', avatar: 'maya_t.png' }, { name: 'Kai', avatar: 'kai_t.png' }];
    stCtx.characterId = 0;
    const fMaya = AM.cardThemeFile('maya_t.png');
    const fKai = AM.cardThemeFile('kai_t.png');

    // deleteThemeFile rejects unsafe names
    assert.equal((await VAULT.deleteThemeFile('../evil.json')).ok, false);
    assert.equal((await VAULT.deleteThemeFile('phonesim-chat.json')).ok, false);
    assert.equal((await VAULT.deleteThemeFile('phonesim__card_a__media.json')).ok, false);

    // Custom reader returning falsy -> error (not 404)
    const { host: falsyHost } = makeMiniHost({ m, s, readCardTheme: async () => null });
    const rFalsy = await AIG.readActiveCardThemeWith(falsyHost, { silent: true });
    assert.equal(rFalsy.ok, false);

    // HTTP 500 -> corrupt: false, needsForce: false
    readMode = '500';
    const r500 = await IDX.saveActiveCardTheme({ appSkins: { chats: { label: 'X' } } });
    assert.equal(r500.ok, false);
    assert.equal(r500.corrupt, false);
    assert.equal(r500.needsForce, false);
    readMode = 'normal';

    // v2 schema refused unless force: true; undo restores v2 schema without leaving it loaded
    disk.putJson(fMaya, { schema: 'phonesim-theme/v2', appSkins: { chats: { label: 'Future' } } });
    const rv2 = await IDX.readActiveCardTheme({ silent: true });
    assert.equal(rv2.ok, false);
    assert.equal(rv2.unsupportedSchema, true);
    assert.equal(IDX.cardThemeInfo().unsupportedSchema, true);
    const sv2 = await IDX.saveActiveCardTheme({ appSkins: { chats: { label: 'Now' } } });
    assert.equal(sv2.ok, false);
    assert.equal(sv2.unsupportedSchema, true);
    assert.equal(sv2.needsForce, true);
    const sv2Force = await IDX.saveActiveCardTheme({ appSkins: { chats: { label: 'Now' } } }, { force: true });
    assert.equal(sv2Force.ok, true);
    assert.equal(disk.getJson(fMaya).schema, 'phonesim-theme/v1');

    // Per-app 6A keys preserved + concurrent saves serialized (no deadlock)
    disk.putJson(fMaya, { schema: 'phonesim-theme/v1', appSkins: { chats: { label: 'Base', badgeStyle: 'glow', glyph: { pack: 'brass' } } } });
    const [c1, c2] = await Promise.all([
        IDX.saveActiveCardTheme({ appSkins: { chats: { label: 'Merged' } } }),
        IDX.saveActiveCardTheme({ appSkins: { news: { label: 'Wire' } } }),
    ]);
    assert.equal(c1.ok && c2.ok, true);
    const mergedDoc = disk.getJson(fMaya);
    assert.equal(mergedDoc.appSkins.chats.label, 'Merged');
    assert.equal(mergedDoc.appSkins.chats.badgeStyle, 'glow');
    assert.deepEqual(mergedDoc.appSkins.chats.glyph, { pack: 'brass' });
    assert.equal(mergedDoc.appSkins.news.label, 'Wire');

    // Card switch mid-read & mid-save refused
    readMode = 'switch';
    assert.equal((await IDX.readActiveCardTheme({ silent: true })).aborted, true);
    readMode = 'normal';
    stCtx.characterId = 0;
    switchOnUpload = true;
    assert.equal((await IDX.saveActiveCardTheme({ appSkins: { chats: { label: 'Sw' } } })).aborted, true);
    switchOnUpload = false;
    stCtx.characterId = 0;

    // B-H5 + B-L4: target='card' reads base+card skins (not chat m.appSkins); includes off calendar/weather
    await IDX.readActiveCardTheme({ silent: true });
    m.appSkins = { chats: { label: 'CHAT_ONLY_SKIN_99' } };
    s.feeds.schedule.calendar.mode = 'off';
    s.weather.enabled = false;
    let seenPrompt = '';
    let seenProvOpts = null;
    let provUndone = 0;
    AIP.registerThemeProposeProvider({
        promptHint: ({ providerOpts }) => { seenProvOpts = providerOpts; return 'EXTRA_HINT'; },
        parseItems: () => [JSON.parse('{"id":"prov:1","key":"prov:1","label":"Bezel","type":"text","proposed":"brass","__proto__":{"polluted":1}}')],
        applyItems: async () => ({
            ok: true, appliedCount: 1,
            themePatch: { appSkins: { chats: { frame: 'rivet' }, mail: { label: 'Post' } } },
            undo: async () => { provUndone++; },
        }),
    });
    stCtx.generateRaw = async req => {
        seenPrompt = req.prompt;
        return JSON.stringify({ apps: [{ id: 'chats', label: 'Relay', icon: '💬', color: '#112233' }] });
    };
    const pt = await IDX.propose.appTheme({ target: 'card', providerOpts: { pack: 'noir', includeSecrets: true, publicOnly: false, setupStep: 'basics' } });
    assert.equal(pt.ok, true);
    assert.ok(!seenPrompt.includes('CHAT_ONLY_SKIN_99'), 'card theme prompt excludes chat m.appSkins');
    assert.ok(seenPrompt.includes('calendar') && seenPrompt.includes('weather'), 'off calendar/weather included');
    assert.equal(seenProvOpts.pack, 'noir');
    assert.equal(seenProvOpts.includeSecrets, undefined);
    assert.equal(seenProvOpts.publicOnly, undefined);
    assert.equal(seenProvOpts.setupStep, undefined);
    assert.equal(({}).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(pt.proposal.items.find(i => i.id === 'prov:1'), '__proto__'), false);

    // prov.undo called when card save fails
    readMode = '500';
    const apFail = await IDX.applyProposal(pt.proposal);
    assert.equal(apFail.ok, false);
    assert.equal(provUndone, 1);
    readMode = 'normal';

    // provThemePatch.appSkins merged with skinPatch + applySetupStep('apps', appTheme) marks setupSteps.apps
    const apOk = await IDX.applySetupStep('apps', pt.proposal);
    assert.equal(apOk.ok, true);
    assert.ok(m.setupSteps.apps);
    const afterProv = disk.getJson(fMaya);
    assert.equal(afterProv.appSkins.chats.label, 'Relay');
    assert.equal(afterProv.appSkins.chats.frame, 'rivet');
    assert.equal(afterProv.appSkins.mail.label, 'Post');
    // Card switch before undo refused (does not overwrite Kai or revert setupSteps)
    stCtx.characterId = 1;
    const uWrong = await IDX.undoProposal(apOk.undoId);
    assert.equal(uWrong.ok, false);
    assert.equal(uWrong.aborted, true);
    assert.equal(disk.files.has(fKai), false);
    assert.ok(m.setupSteps.apps);
    stCtx.characterId = 0;
    delete m.setupSteps;
    const apOk2 = await IDX.applySetupStep('apps', pt.proposal);
    assert.equal(apOk2.ok, true);
    assert.ok(m.setupSteps.apps);
    assert.equal((await IDX.undoProposal(apOk2.undoId)).ok, true);
    assert.equal(m.setupSteps, undefined);
    AIP.registerThemeProposeProvider(null);

    // !hadPrev undo: deletes via /api/files/delete; falls back to empty doc on 405; fails on 500
    disk.files.delete(fMaya);
    await IDX.readActiveCardTheme({ silent: true });
    const pt2 = await IDX.propose.appTheme({ target: 'card' });
    const aDel = await IDX.applyProposal(pt2.proposal);
    assert.equal(aDel.ok, true);
    assert.equal(aDel.appliedCount, 1);
    assert.equal((await IDX.undoProposal(aDel.undoId)).ok, true);
    assert.equal(disk.files.has(fMaya), false);
    assert.ok(disk.deletes.includes(fMaya));

    const a405 = await IDX.applyProposal(pt2.proposal);
    deleteMode = '405';
    assert.equal((await IDX.undoProposal(a405.undoId)).ok, true);
    assert.deepEqual(disk.getJson(fMaya), { schema: 'phonesim-theme/v1', appSkins: {} });
    deleteMode = 'ok';
    disk.files.delete(fMaya);

    const a500 = await IDX.applyProposal(pt2.proposal);
    deleteMode = '500';
    assert.equal((await IDX.undoProposal(a500.undoId)).ok, false);
    deleteMode = 'ok';

    // B-H5: theme parse/apply spoiler check + setup:apps publicOnly/isPublic
    m.cast.vesper = { id: 'vesper', name: 'Vesper', kind: 'character', secret: { names: ['Elena Vance'], knownBy: [], revealed: false } };
    stCtx.generateRaw = async () => JSON.stringify({ apps: [{ id: 'chats', label: 'Elena Vance', icon: '💬', color: '#000000' }] });
    const pSpoil = await IDX.propose.appTheme({ target: 'card' });
    assert.equal(pSpoil.proposal.redacted, true);
    assert.equal(pSpoil.proposal.items.filter(i => i.type === 'appSkin').length, 0);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true);
    const aSpoil = await IDX.applyProposal(pt2.proposal, [{ id: 'skin:chats', key: 'skin:chats', type: 'appSkin', proposed: { id: 'chats', label: 'Elena Vance' } }]);
    assert.equal(aSpoil.ok, false);

    const { host: pubHost, calls: pubCalls } = makeMiniHost({ m, s, reply: async () => JSON.stringify({ apps: [] }) });
    await AIG.proposeSetupStep(pubHost, 'apps', { includeSecrets: true });
    assert.equal(pubCalls[0].opts.isPublic, true);
});

test('P5.1B (B-T5, B-M4..M11, B-L1, B-L2, B-L7..L9, B-N1, B-N2, P5.2-4, P5.2-5, UB-M2, UA-H4): remaining generators & contracts', async () => {
    const { m, s } = resetSt();
    m.cast.alice = { id: 'alice', name: 'Alice', kind: 'character', bio: 'Met Élena Vance at the pier', rel: {}, nick: {}, aliases: ['Ali'] };
    m.cast.vesper = { id: 'vesper', name: 'Vesper', kind: 'character', secret: { names: ['Elena Vance'], knownBy: ['alice'], revealed: false } };
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { linkedTo: 'vesper', revealed: false, hideFromMe: true, truth: 'silver_bell_conspiracy' } };

    // B-M4 + B-M5: other-char NFKD scrub, noNames: true, charId shadowing, invalid-only fields, ids: [], per-char batch aggregate/dryRun/all-fail/mem binding
    const { host: profHost, calls: profCalls } = makeMiniHost({
        m, s,
        reply: async () => JSON.stringify({ fields: { role: 'clerk', name: 'Elena Vance', handle: 'elenavance', aliases: ['Elena Vance', 'A-1'] } }),
    });
    const pf = await AIG.fillProfileWith(profHost, 'alice', { charId: 'vesper', fields: ['role', 'name', 'handle', 'aliases'] });
    assert.equal(profCalls[0].opts.noNames, true);
    assert.ok(!profCalls[0].user.includes('Élena Vance') && !profCalls[0].user.includes('Elena Vance'), 'NFKD other-char secret scrubbed');
    assert.equal(pf.fields.role, 'clerk');
    assert.equal(pf.fields.name, undefined);
    assert.equal(pf.fields.handle, undefined);
    assert.deepEqual(pf.fields.aliases, ['A-1']);

    assert.equal((await IDX.proposeProfileFill('alice', { charId: 'vesper', fields: ['not_a_field'] })).ok, false);
    assert.equal((await IDX.proposeBatchProfiles({ ids: [] })).ok, false);
    assert.equal((await IDX.proposeBatchProfiles({ ids: ['alice'], fields: ['bogus'] })).ok, false);

    // Compact batch with all hidden mysteries sets noNames: true
    profCalls.length = 0;
    await AIG.proposeBatchProfiles(profHost, { ids: ['ghost'], fields: ['role', 'secrets'], mode: 'compact', includeSecrets: true });
    assert.equal(profCalls[0].opts.noNames, true);
    assert.ok(!profCalls[0].user.includes('silver_bell_conspiracy'));

    // Per-char batch: dryRun prompt, aggregate redacted across ids (ids[0] non-hidden, ids[1] hidden), charId shadowing, mem binding, all-fail
    const bDry = await IDX.proposeBatchProfiles({ ids: ['alice', 'ghost'], charId: 'vesper', fields: ['role'], dryRun: true });
    assert.equal(bDry.ok, true);
    assert.equal(bDry.estimate.calls, 2);
    assert.equal(bDry.proposal.redacted, true);
    assert.equal(bDry.prompt.redacted, true);
    assert.equal(bDry.prompt.calls.length, 2);

    stCtx.generateRaw = async () => JSON.stringify({ fields: { role: 'scout' } });
    const bRun = await IDX.proposeBatchProfiles({ ids: ['alice'], charId: 'vesper', fields: ['role'] });
    assert.equal(bRun.ok, true);
    assert.ok(bRun.proposal.items.every(i => i.meta.charId === 'alice'));
    // manual: true recorded on callLog
    assert.equal(m.callLog.at(-1).manual, true);
    IDX.state.memory.mem = MEM.emptyMemory(m.chatId);
    assert.equal((await IDX.applyProposal(bRun.proposal)).aborted, true, 'per-char batch bound to m');
    IDX.state.memory.mem = m;

    stCtx.generateRaw = async () => { throw new Error('fail'); };
    const bFail = await IDX.proposeBatchProfiles({ ids: ['alice'], fields: ['role'] });
    assert.equal(bFail.ok, false);

    // B-M6 + B-N2 + UA-H4: applyProfileFields
    const M = IDX.state.memory;
    M.setNetwork({ id: 'guild', name: 'Guild', type: 'org', about: 'x' });
    m.cast.vesper.networks = { guild: { role: 'captain' } };
    assert.equal(M.setNetwork({ id: 'constructor', name: 'Bad' }), null);
    AIG.applyProfileFields(M, m.cast.vesper, {
        secret: { names: [] },
        networks: [{ id: 'guild', name: 'Guild' }, { id: 'constructor', name: 'Bad' }],
        outreach: { images: 'off', prompt: 'hi' },
        rel: { alice: 'RIVAL' },
        hasPhone: true,
        kind: 'entity',
    });
    assert.deepEqual(m.cast.vesper.secret.names, ['Elena Vance'], 'secret: { names: [] } preserves c.secret');
    assert.equal(m.networks.find(n => n.id === 'guild').type, 'org');
    assert.equal(m.cast.vesper.networks.guild.role, 'captain');
    assert.equal(Object.prototype.hasOwnProperty.call(m.cast.vesper.networks, 'constructor'), false);
    assert.equal(m.cast.vesper.outreach.enabled, false);
    assert.equal(m.cast.vesper.outreach.images, false);
    assert.equal(m.cast.vesper.rel.alice, 'rival');
    assert.equal(m.cast.vesper.num.alice, false);
    assert.equal(m.cast.vesper.hasPhone, false);
    m.cast.vesper.kind = 'character';

    // B-M7 + B-N1 + B-M9: knows 200/-20 cap, thread id===key, unresolved knowers -> ['__none__'], applyWebSeed snapshots networks/groups
    m.cast.alice.knows = { vesper: Array.from({ length: 20 }, (_, i) => ({ text: `old ${i}` })) };
    stCtx.generateRaw = async () => JSON.stringify({
        knows: [{ a: 'alice', b: 'vesper', text: 'x'.repeat(260), from: 'dock', depth: 'rumor' }],
        threads: [{ parties: ['alice', 'vesper'], text: 'Secret pact', knowers: ['nobody_here'] }],
    });
    const pw = await IDX.propose.webSeed();
    const thItem = pw.proposal.items.find(i => i.type === 'thread');
    assert.equal(thItem.id, thItem.key);
    assert.deepEqual(thItem.proposed.knowers, ['__none__']);
    const netsBefore = m.networks.length;
    const aw = await IDX.applyProposal(pw.proposal);
    assert.equal(m.cast.alice.knows.vesper.length, 20);
    assert.equal(m.cast.alice.knows.vesper.at(-1).text.length, 200);
    assert.equal(m.cast.alice.knows.vesper.at(-1).from, 'dock');
    assert.equal(m.cast.alice.knows.vesper.at(-1).depth, undefined);
    assert.deepEqual(m.threads.at(-1).knowers, ['__none__']);
    m.networks.push({ id: 'extra', name: 'Extra' });
    assert.equal((await IDX.undoProposal(aw.undoId)).ok, true);
    assert.equal(m.networks.length, netsBefore);

    // B-M9 + B-L8: setGroup keeps muted/descLocked, linkGroup honors grp.members, j.entities='entity', blank entity omitted, npc.rel applied, locked & unlocked mystery respected
    m.cast.alice.locked = true;
    m.cast.alice.bio = 'KEEP_LOCKED_BIO';
    m.cast.ghost.locked = false;
    m.cast.ghost.aliases = ['Specter'];
    M.setGroup({ id: 'g_crew', name: 'Crew', members: ['alice', 'vesper'], muted: true, descLocked: true, desc: 'LOCKED_DESC' });
    stCtx.generateRaw = async () => JSON.stringify({
        npcs: [
            { id: 'ali', name: 'Ali', kind: 'npc', bio: 'OVERWRITE', area: 'Harbor' },
            { id: 'specter', name: 'Specter', kind: 'npc', bio: 'x' },
            { id: 'pip', name: 'Pip', kind: 'npc', bio: 'Runner', rel: { alice: 'friend' } },
        ],
        entities: [{ id: 'port_auth', name: 'Port Auth', bio: 'Authority' }],
        networks: [{ id: 'docknet', name: 'DockNet', members: [{ id: 'alice' }, { id: 'vesper' }, { id: 'pip' }] }],
        groups: [{ id: 'g_crew', name: 'Crew', members: ['alice', 'pip'], desc: 'NEW_DESC', network: 'docknet' }],
    });
    const psoc = await IDX.proposeSetupStep('social');
    assert.equal(psoc.proposal.items.find(i => i.proposed?.name === 'Port Auth').proposed.kind, 'entity');
    assert.equal(psoc.proposal.items.find(i => i.proposed?.id === 'pip').proposed.entity, undefined);
    await IDX.applyProposal(psoc.proposal, psoc.proposal.items.map(i => i.id));
    assert.equal(m.cast.alice.bio, 'KEEP_LOCKED_BIO');
    assert.equal(m.cast.ghost.kind, 'mystery', 'alias match does not flip unlocked mystery');
    assert.equal(m.cast.pip.rel.alice, 'friend');
    const grp = m.groups.find(g => g.name === 'Crew');
    assert.equal(grp.muted, true);
    assert.equal(grp.descLocked, true);
    assert.equal(grp.desc, 'LOCKED_DESC');
    assert.deepEqual(grp.members.slice().sort(), ['alice', 'pip']);

    // B-L9: scanCastWith autoAcceptCast + apply failure -> ok: false
    const prevAutoAccept = M.autoAccept;
    M.autoAccept = () => !!IDX.S().autoAcceptCast;
    try {
        s.autoAcceptCast = false;
        stCtx.generateRaw = async () => JSON.stringify({ cast: [{ id: 'zoe', name: 'Zoe', kind: 'character' }] });
        const sc1 = await IDX.scanCast({ sources: ['card'] });
        assert.equal(sc1.ok, true);
        assert.equal(m.cast.zoe.pending, true);
        s.autoAcceptCast = true;
        stCtx.generateRaw = async () => JSON.stringify({ cast: [{ id: 'ian', name: 'Ian', kind: 'character' }] });
        const sc2 = await IDX.scanCast({ sources: ['card'] });
        assert.equal(sc2.ok, true);
        assert.ok(!m.cast.ian.pending);
    } finally {
        M.autoAccept = prevAutoAccept;
    }
    const { host: scFailHost } = makeMiniHost({
        m, s,
        memory: { upsertChar: () => { throw new Error('apply boom'); } },
        reply: async () => JSON.stringify({ cast: [{ id: 'bad', name: 'Bad' }] }),
    });
    const sc3 = await AIG.scanCastWith(scFailHost);
    assert.equal(sc3.ok, false);

    // B-M8 + UA-H4 + P5.2-5 + B-L9: rules, normalizeRuleInput, fillRule undo, suggestRules with !m (no toast)
    stCtx.generateRaw = async () => JSON.stringify({
        rules: [
            { name: 'App rule', scope: { kind: 'app', id: 'x-myapp' }, then: { action: 'notify', text: 'hi', sendTo: 'alice, constructor', never: 'vesper', unset: 'false' } },
            { name: 'Proto rule', scope: { kind: 'char', id: 'constructor' }, then: { action: 'notify', text: 'ok' } },
        ],
    });
    const pr = await IDX.propose.rules();
    const ar = await IDX.applyProposal(pr.proposal);
    assert.equal(ar.result.rules.length, 2);
    assert.equal(ar.result.rules[0].scope.id, 'x-myapp');
    assert.deepEqual(ar.result.rules[0].then.sendTo, ['alice']);
    assert.deepEqual(ar.result.rules[0].then.never, ['vesper']);
    assert.equal(ar.result.rules[0].then.unset, false);
    assert.doesNotThrow(() => RULES.ruleSummary(ar.result.rules[0]));
    assert.notEqual(ar.result.rules[1].scope.id, 'constructor');

    stCtx.generateRaw = async () => JSON.stringify({ rule: { name: 'Renamed rule' } });
    const fr = await IDX.propose.fillRule({ ruleId: ar.result.rules[0].id });
    const afr = await IDX.applyProposal(fr.proposal);
    assert.equal(m.rules[0].name, 'Renamed rule');
    assert.equal((await IDX.undoProposal(afr.undoId)).ok, true);
    assert.equal(m.rules[0].name, 'App rule');

    toasts.length = 0;
    IDX.state.memory.mem = null;
    assert.deepEqual(await IDX.suggestRules('rain'), []);
    assert.equal(toasts.length, 0, 'suggestRules does not toast when !m');
    IDX.state.memory.mem = m;

    // B-M11: appActivity does not init m.appProfiles, filters unknown x.id, honors o.mode
    delete m.appProfiles;
    stCtx.generateRaw = async () => JSON.stringify({
        apps: [{ id: 'social', context: 'News' }, { id: 'no_such_app', context: 'Bad' }],
        cadences: [{ space: 'social', every: 5, prompt: 'Ping' }],
        characters: [{ id: 'alice', activity: { groups: 50 } }],
    });
    await IDX.propose.appActivity({ estimateOnly: true });
    assert.equal(Object.prototype.hasOwnProperty.call(m, 'appProfiles'), false);
    const paa = await IDX.propose.appActivity({ mode: 'apps', includeCadence: false });
    assert.equal(Object.prototype.hasOwnProperty.call(m, 'appProfiles'), false);
    assert.deepEqual(paa.proposal.items.map(i => i.id), ['app:social']);
    const paaChar = await IDX.propose.appActivity({ mode: 'character' });
    assert.ok(paaChar.proposal.items.length > 0 && paaChar.proposal.items.every(i => i.id.startsWith('act:') || i.id.startsWith('out:')));

    // B-M10: sharedFeeds focus spoiler cleared + redacted; arcIdeas spoiler + undo
    stCtx.generateRaw = async () => JSON.stringify({ feeds: [{ key: 'forum', mode: 'day', focus: 'Elena Vance gossip' }] });
    const psf = await IDX.propose.sharedFeeds();
    assert.equal(psf.proposal.redacted, true);
    assert.equal(psf.proposal.items[0].proposed.focus, '');

    stCtx.generateRaw = async () => JSON.stringify({
        arcs: [
            { name: 'Safe Arc', premise: 'Lost boat', lockLabel: 'Missing skiff' },
            { name: 'Bad Arc', premise: 'silver_bell_conspiracy', lockLabel: 'Bell' },
        ],
    });
    const pai = await IDX.propose.arcIdeas();
    assert.ok(!JSON.stringify(pai.proposal.items).includes('silver_bell_conspiracy'));
    const safeArcIt = pai.proposal.items.find(i => i.proposed?.name === 'Safe Arc');
    const aai = await IDX.applyProposal(pai.proposal, [safeArcIt.id]);
    assert.equal(m.quests.length, 1);
    assert.equal((await IDX.undoProposal(aai.undoId)).ok, true);
    assert.equal(m.quests.length, 0);

    // B-L1: lockedPlot sanitizes \r/\n/::, honors proposed.line vs edited label, honors locked: false, spoiler check
    stCtx.generateRaw = async () => JSON.stringify({
        lines: [
            { label: 'Line\nOne :: A', premise: 'Body\r\nTwo :: B' },
            { label: 'Spoil', premise: 'silver_bell_conspiracy' },
        ],
    });
    const plp = await IDX.propose.lockedPlot();
    assert.ok(!JSON.stringify(plp.proposal.items).includes('silver_bell_conspiracy'));
    const lpEdit = JSON.parse(JSON.stringify(plp.proposal.items[0]));
    lpEdit.proposed.label = 'Edited\nLabel :: X';
    lpEdit.proposed.locked = false;
    await IDX.applyProposal(plp.proposal, [lpEdit]);
    const lt = m.lockedThreads.at(-1);
    assert.ok(lt.label.startsWith('Edited') && !/[\r\n]|::/.test(lt.label));
    assert.equal(lt.locked, false);

    // B-L2: arcStages append/all, allowEditCompleted in meta, reserved later stage IDs, linked hidden mystery masking
    const q = ARCS.newArc({
        id: 'q_st', name: 'Bell', status: 'active', stage: 1, linkedMysteries: ['ghost'],
        stages: [
            { id: 'st_0', name: 'Done', brief: 'silver_bell_conspiracy' },
            { id: 'st_1', name: 'Now', brief: 'Calm' },
            { id: 'st_3', name: 'Later', brief: 'Wait' },
        ],
    });
    m.quests.push(q);
    stCtx.generateRaw = async () => JSON.stringify({ stages: [{ name: 'Appended', brief: 'Next step' }] });
    const pApp = await IDX.propose.arcStages({ arcId: 'q_st', mode: 'append' });
    await IDX.applyProposal(pApp.proposal);
    const ids = q.stages.map(x => x.id);
    assert.equal(new Set(ids).size, ids.length, 'stage IDs remain unique');
    assert.equal(q.status, 'active');
    assert.equal(q.stage, 1);

    stCtx.generateRaw = async () => JSON.stringify({ stages: [{ name: 'Edited Done', brief: 'Clean' }, { name: 'Edited Now', brief: 'Clean 2' }] });
    const pAll = await IDX.propose.arcStages({ arcId: 'q_st', mode: 'all', allowEditCompleted: true });
    assert.equal(pAll.proposal.meta.allowEditCompleted, true);
    assert.equal(pAll.proposal.items[0].disabled, false);
    assert.equal(pAll.proposal.items[0].checked, false);
    assert.ok(!JSON.stringify(pAll.proposal.items).includes('silver_bell_conspiracy'), 'linked hidden mystery masked in now');
    await IDX.applyProposal(pAll.proposal, pAll.proposal.items.map(i => i.id));
    assert.equal(q.stages[0].name, 'Edited Done');

    // B-L7 + UB-M2: appIdeas dupe count/spoiler/undo, appBlueprint 'off' perms/object caps/ZWJ 18-grapheme/request+direction, rewriteCharId/deleteChar
    stCtx.generateRaw = async () => JSON.stringify({
        ideas: [{ label: 'TideLog', icon: '🌊', summary: 'Tides', why: 'Elena Vance likes it' }],
        why: 'silver_bell_conspiracy',
    });
    const pid = await IDX.propose.appIdeas({ ownerId: 'alice' });
    assert.equal(pid.proposal.redacted, true);
    assert.equal(pid.proposal.why, '');
    assert.equal(pid.proposal.items[0].reason, '');
    const aid1 = await IDX.applyProposal(pid.proposal);
    assert.equal(aid1.appliedCount, 1);
    const aid2 = await IDX.applyProposal(pid.proposal);
    assert.equal(aid2.appliedCount, 0, 'duplicate appIdea not counted');
    assert.equal((await IDX.undoProposal(aid1.undoId)).ok, true);
    assert.equal(m.appIdeas, undefined);
    await IDX.applyProposal(pid.proposal);

    const zwjLabel = '👨‍👩‍👧‍👦'.repeat(2) + '12345678901234567890';
    assert.equal(AIP.graphemeCount(WDES.normalizeBlueprint({ label: zwjLabel }).label), 18);
    let bpPrompt = '';
    stCtx.generateRaw = async req => {
        bpPrompt = req.prompt;
        return JSON.stringify({ label: 'DockPass', capabilities: [{ id: 'schedule' }, { name: 'bogus_cap' }] });
    };
    const pbp = await IDX.propose.appBlueprint({ request: 'Book docks', direction: 'Keep it retro', ownerId: 'alice', installOn: ['alice', 'vesper'] });
    assert.ok(bpPrompt.includes('Book docks') && bpPrompt.includes('Keep it retro'));
    assert.ok(!JSON.stringify(pbp.proposal.warnings).includes('[object'));
    const bpItem = JSON.parse(JSON.stringify(pbp.proposal.items[0]));
    bpItem.proposed.permissions = { schedule: 'off' };
    const abp = await IDX.applyProposal(pbp.proposal, [bpItem]);
    assert.equal(abp.result.permissions.schedule, 'off');
    assert.equal(m.appBlueprintDraft.ownerId, undefined, 'multi-target blueprint is shared');
    assert.deepEqual(m.appBlueprintDraft.installOn, ['alice', 'vesper']);
    const pbpSolo = await IDX.propose.appBlueprint({ request: 'Solo log', ownerId: 'alice' });
    await IDX.applyProposal(pbpSolo.proposal);
    assert.equal(m.appBlueprintDraft.ownerId, 'alice');
    m.appBlueprintDraft.installOn = ['alice', 'vesper'];

    MEM.rewriteCharId(m, 'alice', 'alicia');
    assert.equal(m.appIdeas[0].ownerId, 'alicia');
    assert.equal(m.appBlueprintDraft.ownerId, 'alicia');
    assert.deepEqual(m.appBlueprintDraft.installOn, ['alicia', 'vesper']);
    M.deleteChar('alicia');
    assert.equal(m.appIdeas[0].ownerId, '');
    assert.equal(m.appBlueprintDraft.ownerId, '');
    assert.deepEqual(m.appBlueprintDraft.installOn, ['vesper']);
});

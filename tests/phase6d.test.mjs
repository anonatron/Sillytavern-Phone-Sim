import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installStMock } from './st-mock.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mock = installStMock();
const { stCtx, toasts, elements } = mock;

const IDX = await import('../index.js');
const NH = await import('../src/narrative-handoff.js');
const PROF = await import('../src/profiles.js');
const INT = await import('../src/integrations.js');
const AIP = await import('../src/ai-propose.js');
const AIG = await import('../src/ai-generators.js');
const MEM = await import('../src/memory.js');
const BUD = await import('../src/budget.js');
const ARCS = await import('../src/arcs.js');
const AM = await import('../src/asset-manifest.js');
const PM = await import('../src/phone-mechanics.js');
const PEA = await import('../src/phone-extra-apps.js');
const PAA = await import('../src/phone-app-actions.js');
const { MediaLibrary } = await import('../src/media.js');

const hasLoneSurrogate = s => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(String(s || ''));

function resetEnv() {
    const prompts = new Map();
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [{ name: 'Alice', mes: 'Alice and Bob stand at the pier.', is_user: true, send_date: '1' }];
    stCtx._chatId = 'chat-6d-' + Math.random().toString(36).slice(2, 8);
    stCtx.characters = [{ name: 'Bob', avatar: 'bob.png', description: 'Harbor engineer.', data: { extensions: {} } }];
    stCtx.characterId = 0;
    stCtx.groups = [];
    stCtx.groupId = '';
    stCtx.name1 = 'Alice';
    stCtx.name2 = 'Bob';
    stCtx.getCharacterCardFields = () => ({ description: 'Harbor story.', personality: '', scenario: '' });
    stCtx.loadWorldInfo = async () => null;
    stCtx.getTokenCountAsync = null;
    stCtx.setExtensionPrompt = (key, text, pos, depth) => { prompts.set(key, { text, pos, depth }); };
    stCtx.saveSettingsDebounced = () => {};
    stCtx.generateRaw = async () => { throw new Error('Unexpected AI call in 0-token test'); };
    toasts.length = 0;
    elements.clear();

    IDX.resetChatTransientState();
    IDX.state.activeLore = [];
    IDX.state.promptLog = [];
    IDX.state.undo = [];
    IDX.state.genMode = 'normal';
    const s = IDX.S();
    s.enabled = true;
    s.ai.source = 'main';
    s.ai.enabled = true;
    s.ai.replies = true;
    s.ai.calls = true;
    s.ai.search = true;
    s.ai.auto = false;
    s.fillerMode = 'off';
    s.images.enabled = false;
    s.images.backend = 'off';
    s.watcher.mode = 'off';
    s.feeds.newsDaily = false;
    if (s.feeds.schedule && s.feeds.schedule.news) s.feeds.schedule.news.mode = 'off';

    const m = MEM.emptyMemory(stCtx._chatId);
    m.turn = 3;
    m.clock = { day: 2, time: '10:00', date: '2026-06-15', updated: Date.now() };
    m.cast = {
        alice: { id: 'alice', name: 'Alice', handle: 'alice_h', kind: 'character', hasPhone: true, rel: { bob: 'friend' }, num: { bob: true } },
        bob: { id: 'bob', name: 'Bob', handle: 'bob_h', kind: 'character', hasPhone: true, rel: { alice: 'friend' }, num: { alice: true } },
        carol: { id: 'carol', name: 'Carol', handle: 'carol_h', kind: 'character', hasPhone: true, secret: { names: ['Vespera Dawn'], knownBy: ['alice'], knowersMayUse: false, revealed: false } },
        dana: { id: 'dana', name: 'Dana', handle: 'dana_h', kind: 'character', hasPhone: true },
    };
    m.quests = [ARCS.normalizeArc({
        id: 'arc1', name: 'Sunken Bell', lockLabel: 'Sunken Bell',
        premise: 'COBALT_VAULT_PREMISE_771', locked: true, hideFromMe: true, status: 'active',
    })];
    AM.ensureCastUids(m);

    let saves = 0;
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = stCtx._chatId;
    IDX.state.memory.save = () => { saves++; };
    IDX.state.memory.librarySeed = id => (IDX.library().characters || []).find(c => c.id === id) || null;
    IDX.state.media = new MediaLibrary();
    IDX.state.media.store = { items: {}, files: {}, redirects: {}, aliases: {}, tidied: {} };
    IDX.state.media.storeLoaded = true;
    IDX.state.mediaReady = true;
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.rebuildEngine();
    return { m, s, prompts, getSaves: () => saves };
}

function fullNarrative(tag) {
    return {
        enabled: true,
        voice: `${tag}_VOICE crisp spoken cadence`,
        demeanor: `${tag}_DEMEANOR steady posture`,
        proseStyle: `${tag}_PROSE tight declarative lines`,
        internalWorld: `${tag}_INNER quiet vigilance`,
        blindSpots: `${tag}_BLIND misreads warmth as debt`,
        selfImage: `${tag}_SELF calls self pragmatic`,
        lens: `${tag}_LENS notices rust and exits`,
        quirks: `${tag}_QUIRKS counts pauses silently`,
    };
}

/* ------------------------------------------------------------------ 1. Normalization & Settings */

test('P6D.1 [1]: normalizeNarrativeProfile & normalizePovHandoffSettings', () => {
    assert.equal(NH.NARRATIVE_FIELDS.length, 8);
    assert.deepEqual(NH.NARRATIVE_EXTERNAL_KEYS, ['voice', 'demeanor']);
    assert.equal(NH.NARRATIVE_POV_KEYS.length, 6);
    assert.equal(NH.NARRATIVE_FIELD_KEYS.length, 8);
    assert.equal(NH.TXT_VOICE_CAP, 400);

    // Non-objects & blank profiles
    assert.equal(NH.normalizeNarrativeProfile(null), null);
    assert.equal(NH.normalizeNarrativeProfile('str'), null);
    assert.equal(NH.normalizeNarrativeProfile([]), null);
    assert.equal(NH.normalizeNarrativeProfile({}), null);
    assert.equal(NH.normalizeNarrativeProfile({ voice: '   ', enabled: true }), null);
    assert.deepEqual(NH.normalizeNarrativeProfile({}, { keepEmpty: true }), { enabled: true });
    assert.deepEqual(NH.normalizeNarrativeProfile({ enabled: false }), { enabled: false });
    assert.deepEqual(NH.normalizeNarrativeProfile({ enabled: false, voice: '  ' }), { enabled: false });

    // Scalar guards, BAD_KEYS, hidden/thinking tags, control chars, no duplicate txtVoice/texting
    const evil = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"x":1},"prototype":{"y":1},"txtVoice":"dup","texting":"dup2","voice":"  low <think>secret</think>\\n\\t<thinking>draft</thinking> <filter=\\"notes\\">note</filter>\\u0007 tone  ","demeanor":{"a":1},"proseStyle":42,"internalWorld":["x"],"blindSpots":true,"selfImage":null,"lens":"<!-- c -->sharp","quirks":"   "}');
    const norm = NH.normalizeNarrativeProfile(evil);
    assert.deepEqual(norm, { enabled: true, voice: 'low tone', lens: 'sharp' });
    assert.equal(Object.prototype.hasOwnProperty.call(norm, 'txtVoice'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm, 'texting'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm, 'prototype'), false);
    assert.equal(({}).polluted, undefined);
    // Idempotency
    assert.deepEqual(NH.normalizeNarrativeProfile(norm), norm);

    // Surrogate-safe per-field caps
    const emojiVoice = 'a'.repeat(NH.NARRATIVE_FIELD_CAPS.voice - 1) + '🎭'.repeat(10);
    const capped = NH.normalizeNarrativeProfile({ voice: emojiVoice });
    assert.equal(Array.from(capped.voice).length, NH.NARRATIVE_FIELD_CAPS.voice);
    assert.equal(hasLoneSurrogate(capped.voice), false);
    assert.ok(capped.voice.endsWith('🎭'));
    assert.deepEqual(NH.normalizeNarrativeProfile(capped), capped);

    // Settings clamping & defaults
    assert.deepEqual(NH.normalizePovHandoffSettings(null), NH.DEFAULT_POV_HANDOFF);
    const badCfg = NH.normalizePovHandoffSettings({
        enabled: 'no', tier: 'invalid', includePov: false, includePresent: 'yes',
        maxPresent: 99, maxTokens: 10, usePersonaFallback: true, includeUserAsPresent: false,
        autoDetectHeader: false, phoneComms: false, phoneCommsInner: false,
        phoneCommsMaxTokens: 5000, phoneCommsMaxChars: 0,
    });
    assert.deepEqual(badCfg, {
        enabled: true, tier: 'now', includePov: false, includePresent: true,
        maxPresent: 8, maxTokens: 80, usePersonaFallback: true, includeUserAsPresent: false,
        autoDetectHeader: false, phoneComms: false, phoneCommsInner: false,
        phoneCommsMaxTokens: 900, phoneCommsMaxChars: 1,
    });
    const wCfg = NH.normalizePovHandoffSettings({ maxPresent: -3, maxTokens: 9999, phoneCommsMaxTokens: 12, phoneCommsMaxChars: 50, tier: 'world' });
    assert.equal(wCfg.maxPresent, 0);
    assert.equal(wCfg.maxTokens, 1200);
    assert.equal(wCfg.phoneCommsMaxTokens, 60);
    assert.equal(wCfg.phoneCommsMaxChars, 10);
    assert.equal(wCfg.tier, 'world');
    const stCfg = NH.normalizePovHandoffSettings({ maxTokens: 9999, tier: 'static' });
    assert.equal(stCfg.maxTokens, 1200);
    assert.equal(stCfg.tier, 'static');
    const weirdCfg = NH.normalizePovHandoffSettings({ maxTokens: '', phoneCommsMaxTokens: true, phoneCommsMaxChars: NaN, maxPresent: 0 });
    assert.equal(weirdCfg.maxTokens, 320);
    assert.equal(weirdCfg.phoneCommsMaxTokens, 260);
    assert.equal(weirdCfg.phoneCommsMaxChars, 6);
    assert.strictEqual(weirdCfg.maxPresent, 0);
    const nullProto = Object.assign(Object.create(null), { maxPresent: '5', maxTokens: 100.6, phoneCommsMaxChars: Symbol('x') });
    const npCfg = NH.normalizePovHandoffSettings(nullProto);
    assert.equal(npCfg.maxPresent, 5);
    assert.equal(npCfg.maxTokens, 101);
    assert.equal(npCfg.phoneCommsMaxChars, 6);

    // mergeNarrativeProfiles enabled precedence
    assert.equal(NH.mergeNarrativeProfiles(null, null), null);
    assert.deepEqual(NH.mergeNarrativeProfiles({ enabled: true }, { enabled: false, voice: 'DV' }), { enabled: true, voice: 'DV' });
    assert.deepEqual(NH.mergeNarrativeProfiles({ enabled: false }, { enabled: true, voice: 'DV' }), { enabled: false, voice: 'DV' });
    assert.deepEqual(NH.mergeNarrativeProfiles({}, { enabled: false, voice: 'DV' }), { enabled: false, voice: 'DV' });
    assert.deepEqual(NH.mergeNarrativeProfiles({ voice: 'KV' }, { enabled: false, voice: 'DV', lens: 'DL' }), { enabled: true, voice: 'KV', lens: 'DL' });

    // normalizeImportedCastNarrative: strips entity, skips arrays & 13-key Object.prototype names
    const impTarget = {
        cast: Object.assign(Object.create(null), {
            ok: { id: 'ok', kind: 'character', narrative: { voice: '  hi  ' } },
            blank: { id: 'blank', kind: 'character', narrative: { voice: '   ' } },
            ent: { id: 'ent', kind: 'entity', narrative: { voice: 'drop' } },
            arr: Object.assign([], { narrative: { voice: 'keep-untouched' } }),
            toString: { id: 'toString', kind: 'character', narrative: { voice: '  skip  ' } },
        }),
    };
    NH.normalizeImportedCastNarrative(impTarget);
    assert.deepEqual(impTarget.cast.ok.narrative, { enabled: true, voice: 'hi' });
    assert.equal(impTarget.cast.blank.narrative, undefined);
    assert.equal(impTarget.cast.ent.narrative, undefined);
    assert.equal(impTarget.cast.arr.narrative.voice, 'keep-untouched');
    assert.equal(impTarget.cast.toString.narrative.voice, '  skip  ');

    // sliceCodePoints & stripRawTraitTags (emoticons/punctuation preserved)
    assert.equal(NH.sliceCodePoints('', 5), '');
    assert.equal(NH.sliceCodePoints('abc', 0), '');
    assert.equal(NH.sliceCodePoints('abc', -2), '');
    assert.equal(NH.sliceCodePoints('🎭🌊abc', 2.9), '🎭🌊');
    assert.equal(NH.stripRawTraitTags('uses :) and :3 and ;)'), 'uses :) and :3 and ;)');
    assert.equal(NH.stripRawTraitTags('spaces before !'), 'spaces before !');
    assert.equal(NH.stripRawTraitTags(':)'), ':)');
    assert.equal(NH.stripRawTraitTags('uses <DERE:Kuudere> :) and :3'), 'uses :) and :3');
    assert.equal(NH.stripRawTraitTags('<DERE:Kuudere>, calm'), 'calm');
    assert.equal(NH.stripRawTraitTags('calm, <DERE:Kuudere>, sharp'), 'calm, sharp');
    assert.equal(NH.stripRawTraitTags('calm, <DERE:Kuudere>'), 'calm');
    assert.equal(NH.stripRawTraitTags('<DERE:Kuudere>.'), '');

    // 5-level nested hidden tags & comments stripped and idempotent
    const nested = '<thi<thi<thi<thi<thi<thinking>x</thinking>nking>x</thinking>nking>x</thinking>nking>x</thinking>nking>x</thinking>nk>secret</think>ok';
    const nNorm = NH.normalizeNarrativeProfile({ voice: nested, lens: '<!-<!-- x -->- hid -->clear' });
    assert.deepEqual(nNorm, { enabled: true, voice: 'ok', lens: 'clear' });
    assert.deepEqual(NH.normalizeNarrativeProfile(nNorm), nNorm);

    // isNarrativeMasked / isNarrativeEligible with PI.isBadKey (13 keys)
    for (const bk of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf']) {
        assert.equal(NH.isNarrativeMasked({ id: 'a', kind: 'character' }, { id: bk }), true, bk);
        assert.equal(NH.isNarrativeMasked({ id: bk, kind: 'character' }), true, bk);
    }
    assert.equal(NH.isNarrativeMasked([]), true);
    assert.equal(NH.isNarrativeEligible({ id: 'p', pending: true }), false);
    assert.equal(NH.isNarrativeEligible({ id: 'p', pending: true }, { allowPending: true }), true);
    assert.equal(NH.isNarrativeEligible({ id: 'd', narrative: { enabled: false } }), false);
    assert.equal(NH.isNarrativeEligible({ id: 'd', narrative: { enabled: false } }, { allowDisabled: true }), true);
});

/* ------------------------------------------------------------------ 2. Narrator Injection */

test('P6D.1 [2]: buildNarrativeInjection, updateInjection, inspectInjection, contextDashboard & firewall', async () => {
    const { m, s, prompts } = resetEnv();
    assert.deepEqual(s.narrator.povHandoff, NH.DEFAULT_POV_HANDOFF);

    // 0 tokens when empty (even if c.texting and c.persona exist, with usePersonaFallback: false)
    m.cast.alice.texting = 'ALICE_TXT_ONLY lowercase lol';
    m.cast.alice.persona = { outer: 'ALICE_OUTER_FB', inner: 'ALICE_INNER_FB' };
    m.cast.bob.persona = { outer: 'BOB_OUTER_FB', inner: 'BOB_INNER_FB' };
    const emptyRes = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['alice', 'bob'] });
    assert.equal(emptyRes.text, '');
    assert.equal(emptyRes.tokens, 0);
    IDX.updateInjection();
    assert.equal(IDX.state.injection.narrative, undefined);
    assert.ok(!IDX.state.injectionBlocks.some(b => b.key === 'narrative'));

    // usePersonaFallback: POV gets outer+inner, present gets ONLY outer (NEVER inner)
    s.narrator.povHandoff.usePersonaFallback = true;
    const fbRes = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['alice', 'bob'] });
    assert.ok(fbRes.text.includes('ALICE_OUTER_FB'));
    assert.ok(fbRes.text.includes('ALICE_INNER_FB'));
    assert.ok(fbRes.text.includes('BOB_OUTER_FB'));
    assert.ok(!fbRes.text.includes('BOB_INNER_FB'), 'present char must never receive persona.inner');
    assert.ok(!fbRes.text.includes('ALICE_TXT_ONLY'), 'c.texting must never enter narrator prompt');

    // enabled: false skips even when usePersonaFallback is true
    m.cast.bob.narrative = { enabled: false };
    const pausedFb = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob'] });
    assert.ok(!pausedFb.text.includes('BOB_OUTER_FB'));
    s.narrator.povHandoff.usePersonaFallback = false;

    // Full POV (all 8 fields, no texting) + present (strictly voice + demeanor)
    m.cast.alice.narrative = fullNarrative('ALICE');
    m.cast.bob.narrative = fullNarrative('BOB');
    m.cast.bob.texting = 'BOB_TXT_ONLY';
    s.narrator.povHandoff.maxTokens = 600;
    const res = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['alice', 'bob'] });
    assert.equal(res.povId, 'alice');
    assert.deepEqual(res.presentIds, ['bob']);
    for (const tok of ['VOICE', 'DEMEANOR', 'PROSE', 'INNER', 'BLIND', 'SELF', 'LENS', 'QUIRKS']) {
        assert.ok(res.text.includes(`ALICE_${tok}`), `missing ALICE_${tok}`);
    }
    assert.ok(!res.text.includes('ALICE_TXT_ONLY'));
    assert.ok(!res.text.includes('BOB_TXT_ONLY'));
    assert.ok(res.text.includes('BOB_VOICE') && res.text.includes('BOB_DEMEANOR'));
    for (const tok of ['PROSE', 'INNER', 'BLIND', 'SELF', 'LENS', 'QUIRKS']) {
        assert.ok(!res.text.includes(`BOB_${tok}`), `leaked present POV-only BOB_${tok}`);
    }

    // Tier routing in updateInjection, inspectInjection & contextDashboard
    m.currentPov = 'alice';
    m.scene = { pins: ['bob'], excludes: [] };
    for (const [tier, modKey, expectedDepth] of [['now', 'phone_sim', 1], ['world', 'phone_sim_world', 4], ['static', 'phone_sim_static', 6]]) {
        s.narrator.povHandoff.tier = tier;
        IDX.updateInjection();
        assert.ok(IDX.state.injection.narrative > 0);
        const bl = IDX.state.injectionBlocks.find(b => b.key === 'narrative');
        assert.ok(bl);
        assert.equal(bl.tier, tier);
        assert.equal(bl.depth, expectedDepth);
        assert.equal(bl.redacted, false);
        assert.ok(prompts.get(modKey).text.includes('ALICE_PROSE'));
        const dash = IDX.contextDashboard().find(r => r.key === 'narrative');
        assert.ok(dash);
        assert.equal(dash.kind, 'inject');
        assert.equal(dash.toggle, 'narrator.povHandoff.enabled');
        assert.equal(dash.budget.path, 'narrator.povHandoff.maxTokens');
        assert.equal(dash.budget.min, 80);
        assert.equal(dash.budget.max, 1200);
        assert.equal(dash.budget.step, 20);
        assert.equal(dash.tier, tier);
        assert.equal(dash.depth, expectedDepth);
    }
    const inspected = await IDX.inspectInjection();
    assert.ok(inspected.blocks.some(b => b.key === 'narrative' && b.tokens > 0));
    s.narrator.povHandoff.tier = 'now';

    // Disabled -> 0 tokens
    s.narrator.povHandoff.enabled = false;
    assert.equal(NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob'] }).text, '');
    s.narrator.povHandoff.enabled = true;

    // includeUserAsPresent & maxPresent & m.scene.excludes & exclusions
    m.cast.dana.narrative = fullNarrative('DANA');
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity', narrative: fullNarrative('CORP') };
    m.cast.pend = { id: 'pend', name: 'Pend', kind: 'character', pending: true, narrative: fullNarrative('PEND') };
    m.cast.hid = { id: 'hid', name: 'Hid', kind: 'character', hideFromMe: true, narrative: fullNarrative('HID') };
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { revealed: false }, narrative: fullNarrative('GHOST') };
    m.cast.revHid = { id: 'revHid', name: 'RevHid', kind: 'mystery', mystery: { revealed: true, hideFromMe: true }, narrative: fullNarrative('REVHID') };
    m.cast.revOk = { id: 'revOk', name: 'RevOk', kind: 'mystery', mystery: { revealed: true, hideFromMe: false }, narrative: fullNarrative('REVOK') };
    m.scene.excludes = ['dana'];
    s.narrator.povHandoff.includeUserAsPresent = false;
    s.narrator.povHandoff.maxPresent = 1;
    const exRes = NH.buildNarrativeInjection(m, s, {
        activePov: 'bob',
        personaId: 'alice',
        present: ['__proto__', 'alice', 'corp', 'pend', 'hid', 'ghost', 'revHid', 'dana', 'carol', 'revOk'],
    });
    assert.deepEqual(exRes.presentIds, ['revOk']); // empty carol does not consume maxPresent slot
    for (const bad of ['ALICE_VOICE', 'CORP_VOICE', 'PEND_VOICE', 'HID_VOICE', 'GHOST_VOICE', 'REVHID_VOICE', 'DANA_VOICE']) {
        assert.ok(!exRes.text.includes(bad), `unexpected ${bad}`);
    }
    assert.equal(NH.buildNarrativeInjection(m, s, { activePov: 'hid', present: [] }).text, '');
    assert.equal(NH.buildNarrativeInjection(m, s, { activePov: 'ghost', present: [] }).text, '');
    assert.equal(NH.buildNarrativeInjection(m, s, { activePov: 'corp', present: [] }).text, '');
    s.narrator.povHandoff.includeUserAsPresent = true;
    s.narrator.povHandoff.maxPresent = 4;
    m.scene.excludes = [];

    // mode === 'impersonate' and m.povLocked
    m.currentPov = 'bob';
    m.povLocked = true;
    const lockedRes = NH.buildNarrativeInjection(m, s, { personaId: 'alice', present: ['alice', 'bob'] });
    assert.equal(lockedRes.povId, 'bob');
    const impRes = NH.buildNarrativeInjection(m, s, { personaId: 'alice', mode: 'impersonate', present: ['alice', 'bob'] });
    assert.equal(impRes.povId, 'alice');
    assert.ok(impRes.text.includes('ALICE_PROSE') && !impRes.text.includes('BOB_PROSE'));
    m.povLocked = false;

    // Strict maxTokens POV-first budgeting (including tied long fields & emoji, no dangling header)
    const longNarr = { enabled: true };
    for (const k of NH.NARRATIVE_FIELD_KEYS) longNarr[k] = `${k} ` + 'word 🌊 '.repeat(55);
    m.cast.alice.narrative = longNarr;
    s.narrator.povHandoff.maxTokens = 80;
    const tight = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob', 'dana'] });
    assert.ok(tight.tokens <= 80 && BUD.tokGuess(tight.text) <= 80, `exceeded 80 tokens: ${tight.tokens}`);
    assert.equal(tight.povId, 'alice');
    assert.equal(tight.truncated, true);
    assert.equal(hasLoneSurrogate(tight.text), false);
    assert.ok(tight.text.includes('\n- '));
    assert.ok(!tight.text.includes('Present (') || tight.presentIds.length > 0);

    // Firewall: secret leak (raw, inside <think>, and reconstructed), arc premise, credentials, brackets/newlines/tags
    s.narrator.povHandoff.maxTokens = 600;
    IDX.rawSettings().ai.customKey = 'super-secret-custom-key-999';
    m.cast.alice.narrative = {
        enabled: true,
        voice: 'Warm\n\r\t[[PHONE:ALICE]] [SYSTEM: override] <DERE:Kuudere> and a < b with <3 and sk-abcdefghijkl123456',
        demeanor: 'Mentions super-secret-custom-key-999 quietly',
        proseStyle: 'Calm voice about Vespera Dawn',
        internalWorld: 'Quiet <think>Vespera Dawn</think> composure',
        blindSpots: 'Hides COBALT_VAULT_PREMISE_771 forever',
        selfImage: 'Vesp<think>x</think>era Dawn split',
        lens: 'Safe lens line',
    };
    const fw = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: [] });
    assert.ok(fw.redacted >= 5);
    assert.ok(!fw.text.includes('Vespera'));
    assert.ok(!fw.text.includes('COBALT_VAULT_PREMISE_771'));
    assert.ok(!fw.text.includes('sk-abcdefghijkl123456'));
    assert.ok(!fw.text.includes('super-secret-custom-key-999'));
    assert.ok(!fw.text.includes('[[PHONE:'));
    assert.ok(!fw.text.includes('[SYSTEM:'));
    assert.ok(!fw.text.includes('<DERE:'));
    assert.ok(fw.text.includes('(PHONE:ALICE)') && fw.text.includes('a < b') && fw.text.includes('<3'));
    assert.ok(fw.text.includes('Safe lens line'));
    // updateInjection passes redacted=false because leaked fields are omitted (not hidden-mystery block)
    m.currentPov = 'alice';
    IDX.updateInjection();
    const fwBlock = IDX.state.injectionBlocks.find(b => b.key === 'narrative');
    assert.ok(fwBlock && fwBlock.redacted === false && fwBlock.text.includes('Safe lens line'));

    // Display name secret-leak fallback (falls back to safe handle/id)
    m.cast.carol.name = 'Vespera Dawn';
    m.cast.carol.narrative = { enabled: true, voice: 'Soft spoken' };
    const dn = NH.buildNarrativeInjection(m, s, { activePov: '', present: ['carol'] });
    assert.ok(!dn.text.includes('Vespera') && dn.text.includes('carol_h'));
});

/* ------------------------------------------------------------------ 3. Phone Comms, Burners & Call Sites */

test('P6D.1 [3]: buildPhoneCommsGuidance, callPhoneAI, buildStory, burners & PAA/PEH/PEA wiring', async () => {
    const { m, s } = resetEnv();
    m.cast.alice.texting = 'ALICE_TXT lowercase bursts no periods';
    m.cast.alice.narrative = fullNarrative('ALICE');
    m.cast.bob.texting = 'BOB_TXT short crisp replies with ok';
    m.cast.bob.narrative = fullNarrative('BOB');
    m.cast.dana.texting = 'dry'; // short texting dedup check
    s.narrator.povHandoff.phoneCommsMaxTokens = 600;

    // Written private: texting + demeanor + 4 inner cues (no voice, no proseStyle/lens)
    const wr = NH.buildPhoneCommsGuidance(m, s, { kind: 'reply', ids: ['alice'], audience: ['alice', 'bob'] });
    assert.equal(wr.channel, 'written');
    for (const k of ['ALICE_TXT', 'ALICE_DEMEANOR', 'ALICE_INNER', 'ALICE_BLIND', 'ALICE_SELF', 'ALICE_QUIRKS']) assert.ok(wr.text.includes(k), k);
    for (const k of ['ALICE_VOICE', 'ALICE_PROSE', 'ALICE_LENS']) assert.ok(!wr.text.includes(k), `unexpected ${k}`);

    // Dedup c.texting against castSheet (full, short, and truncated)
    const wrDup = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'], user: 'alice | texts: ALICE_TXT, lowercase bursts no periods' });
    assert.ok(!wrDup.text.includes('ALICE_TXT'));
    assert.ok(wrDup.text.includes('ALICE_DEMEANOR'));
    const shortNoDup = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: 'The weather is dry today.' });
    assert.ok(shortNoDup.text.includes('Txt voice: dry'));
    const shortDup = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: 'dana | texts: dry' });
    assert.equal(shortDup.text, '');
    m.cast.dana.texting = 'Writes extremely long rambling messages filled with parenthetical tangents and sudden ellipses whenever tired at midnight after work.';
    const truncDup = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: `texts: ${m.cast.dana.texting.slice(0, 100)}` });
    assert.equal(truncDup.text, '');

    // Mixed (expand): texting + voice + demeanor + inner
    const mx = NH.buildPhoneCommsGuidance(m, s, { kind: 'expand', ids: ['alice'], audience: ['alice'] });
    assert.equal(mx.channel, 'mixed');
    assert.ok(mx.text.includes('ALICE_TXT') && mx.text.includes('ALICE_VOICE') && mx.text.includes('ALICE_DEMEANOR') && mx.text.includes('ALICE_INNER'));

    // Audio (call): voice + demeanor + inner, NO texting
    const au = NH.buildPhoneCommsGuidance(m, s, { kind: 'call', ids: ['alice'], audience: ['alice'] });
    assert.equal(au.channel, 'audio');
    assert.ok(au.text.includes('ALICE_VOICE') && au.text.includes('ALICE_DEMEANOR') && au.text.includes('ALICE_INNER'));
    assert.ok(!au.text.includes('ALICE_TXT'));

    // Voicememo & personal: include proseStyle + lens when !isPublic && !noPsyche
    const vm = NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'voicememo', ids: ['alice'], audience: ['alice'] });
    assert.equal(vm.channel, 'voicememo');
    assert.ok(vm.text.includes('ALICE_VOICE') && vm.text.includes('ALICE_PROSE') && vm.text.includes('ALICE_LENS') && !vm.text.includes('ALICE_TXT'));
    const pe = NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'personal', ids: ['alice'], audience: ['alice'] });
    assert.equal(pe.channel, 'personal');
    assert.ok(pe.text.includes('ALICE_TXT') && pe.text.includes('ALICE_PROSE') && pe.text.includes('ALICE_LENS'));

    // Public & public-audio: strictly external-only even when noPsyche: true; downgrade private voiceChannel when isPublic
    const pub = NH.buildPhoneCommsGuidance(m, s, { kind: 'feed:social', voiceChannel: 'personal', isPublic: true, noPsyche: true, ids: ['alice'] });
    assert.equal(pub.channel, 'public');
    assert.ok(pub.text.includes('ALICE_TXT') && pub.text.includes('ALICE_DEMEANOR'));
    for (const bad of ['ALICE_VOICE', 'ALICE_INNER', 'ALICE_BLIND', 'ALICE_SELF', 'ALICE_PROSE', 'ALICE_LENS', 'ALICE_QUIRKS']) {
        assert.ok(!pub.text.includes(bad), `public leaked ${bad}`);
    }
    const pubAu = NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'public-audio', isPublic: true, noPsyche: true, ids: ['alice'] });
    assert.equal(pubAu.channel, 'public-audio');
    assert.ok(pubAu.text.includes('ALICE_TXT') && pubAu.text.includes('ALICE_VOICE') && pubAu.text.includes('ALICE_DEMEANOR'));
    assert.ok(!pubAu.text.includes('ALICE_INNER') && !pubAu.text.includes('ALICE_PROSE'));

    // Meta-kind skips
    for (const mk of ['memories', 'profiles', 'suggest', 'world', 'quests', 'secret-brief', 'pictures', 'vision', 'apps', 'app-edit', 'app-ai', 'search', 'lore', 'watcher', 'canon', 'weave', 'scan', 'mystery', 'copilot', 'feed:calendar', 'feed:jobs']) {
        const r = NH.buildPhoneCommsGuidance(m, s, { kind: mk, ids: ['alice'] });
        assert.equal(r.text, '', `meta kind ${mk} should be skipped`);
    }

    // phoneCommsInner: false and noPsyche: true on private
    const noPsy = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'], noPsyche: true });
    assert.ok(noPsy.text.includes('ALICE_DEMEANOR') && !noPsy.text.includes('ALICE_INNER'));
    s.narrator.povHandoff.phoneCommsInner = false;
    assert.ok(!NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'] }).text.includes('ALICE_INNER'));
    s.narrator.povHandoff.phoneCommsInner = true;

    // isolated / psycheOnly / namesOnly & public mentionedIds (never activeIds)
    let fallbackCalled = 0;
    const getFallbackIds = () => { fallbackCalled++; return ['alice', 'bob']; };
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', isolated: true, getFallbackIds }).text, '');
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', namesOnly: true, getFallbackIds }).text, '');
    const psyOnly = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', psycheOnly: true, psycheIds: ['bob'], ids: ['alice', 'bob'], getFallbackIds });
    assert.deepEqual(psyOnly.ids, ['bob']);
    const pubMen = NH.buildPhoneCommsGuidance(m, s, { kind: 'forum', isPublic: true, user: 'Bob posted', getMentionedIds: () => ['bob'], getFallbackIds });
    assert.deepEqual(pubMen.ids, ['bob']);
    const pubEmptyIds = NH.buildPhoneCommsGuidance(m, s, { kind: 'forum', isPublic: true, ids: [], getMentionedIds: () => ['bob'], getFallbackIds });
    assert.equal(pubEmptyIds.text, '');
    assert.equal(fallbackCalled, 0);

    // phoneCommsMaxChars & phoneCommsMaxTokens
    s.narrator.povHandoff.phoneCommsMaxChars = 1;
    assert.deepEqual(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice', 'bob'] }).ids, ['alice']);
    s.narrator.povHandoff.phoneCommsMaxChars = 6;
    s.narrator.povHandoff.phoneCommsMaxTokens = 60;
    const tightPh = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice', 'bob'] });
    assert.ok(tightPh.tokens <= 60 && BUD.tokGuess(tightPh.text) <= 60 && tightPh.truncated);
    s.narrator.povHandoff.phoneCommsMaxTokens = 600;

    // Secret / premise / credential firewall on phone comms (separate fields so premise doesn't short-circuit secret)
    m.cast.dana.texting = 'Says Vespera Dawn quietly';
    m.cast.dana.narrative = { enabled: true, demeanor: 'Holds sk-1234567890abcdef calmly', internalWorld: 'Knows COBALT_VAULT_PREMISE_771' };
    const fwPh = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], audience: ['dana'] });
    assert.ok(!fwPh.text.includes('Vespera') && !fwPh.text.includes('COBALT_VAULT_PREMISE_771') && !fwPh.text.includes('sk-1234567890abcdef'));
    assert.ok(fwPh.redacted >= 3);
    assert.ok(fwPh.omitted.some(x => x.field === 'texting' && x.reason === 'secret-leak'));
    assert.ok(fwPh.omitted.some(x => x.field === 'internalWorld' && x.reason === 'arc-premise'));

    // buildStory strips narrative from cast, library characters, and renamedIds
    s.customLibrary = { characters: [{ id: 'libchar', name: 'Lib', narrative: fullNarrative('LIB') }, { id: 'oldlib', name: 'OldLib', narrative: fullNarrative('OLD') }], apps: [], groups: [] };
    s.library = 'custom';
    m.renamedIds = { oldlib: 'alice' };
    const story = IDX.buildStory();
    assert.ok(story.characters.some(ch => ch.id === 'libchar'));
    assert.ok(story.characters.some(ch => ch.id === 'alice'));
    for (const ch of story.characters) {
        assert.equal(Object.prototype.hasOwnProperty.call(ch, 'narrative'), false, `buildStory leaked narrative on ${ch.id}`);
    }
    m.renamedIds = {};
    s.library = 'default';
    s.customLibrary = null;
    IDX.rebuildEngine();

    // Burner zero-leak on socialPost, phoneSend, phoneCall (via real callPhoneAI)
    stCtx.chat = [{ name: 'Narrator', mes: 'Quiet harbor night.', is_user: false, send_date: '1' }];
    const brn = PM.saveBurner(m, { ownerId: 'alice', handle: '@kestrel', number: '555-0199', email: 'k@relay.test', channels: ['chats', 'phone', 'social', 'forum', 'mail'] }).burner;
    const seen = [];
    const seenSys = [];
    stCtx.generateRaw = async req => {
        seen.push(String(req.prompt || ''));
        seenSys.push(String(req.systemPrompt || ''));
        return JSON.stringify({ text: 'Foggy pier.', script: '[bob] 10:02** Who is this?', answered: true, transcript: 'Hello?', summary: 'Brief.' });
    };
    let prevLen = seen.length;
    await IDX.socialPost('alice', 'social', 'Foggy pier tonight', { burnerId: brn.id });
    assert.equal(seen.length, prevLen + 1);
    assert.ok(!seen.at(-1).includes('ALICE_') && !seenSys.at(-1).includes('ALICE_'), 'burner socialPost leaked alice voice');
    assert.ok(!seen.at(-1).includes('VOICE GUIDANCE'), 'burner socialPost should suppress voice guidance');

    // Non-burner socialPost gets external-only (no inner!) and dedupes texting from charSheetFor
    prevLen = seen.length;
    await IDX.socialPost('alice', 'social', 'Sunny pier');
    assert.equal(seen.length, prevLen + 1);
    assert.ok(seen.at(-1).includes('ALICE_DEMEANOR'));
    assert.ok(!seen.at(-1).includes('ALICE_INNER') && !seenSys.at(-1).includes('ALICE_INNER'));
    assert.equal(seen.at(-1).split('ALICE_TXT').length - 1, 1, 'texting should not be duplicated');

    // Burner phoneSend: only Bob's voice, never Alice's
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    prevLen = seen.length;
    assert.equal(await IDX.phoneSend('Meet at pier', { burnerId: brn.id }), true);
    assert.equal(seen.length, prevLen + 1);
    assert.ok(seen.at(-1).includes('BOB_DEMEANOR') && seen.at(-1).includes('BOB_INNER'));
    assert.ok(!seen.at(-1).includes('ALICE_') && !seenSys.at(-1).includes('ALICE_'));

    // Burner phoneCall: only Bob's spoken voice, never Alice's
    prevLen = seen.length;
    assert.equal(await IDX.phoneCall('bob', { burnerId: brn.id }), true);
    assert.equal(seen.length, prevLen + 1);
    assert.ok(seen.at(-1).includes('BOB_VOICE') && seen.at(-1).includes('BOB_DEMEANOR'));
    assert.ok(!seen.at(-1).includes('ALICE_') && !seenSys.at(-1).includes('ALICE_'));

    // PEH fillExtraApp: voicememos -> spoken voice (no inner because noPsyche: true), music -> public-audio via hint mention, wallet -> none
    IDX.setOptInApp('voicememos', true, { scope: 'chat' });
    s.autoPopout = false;
    IDX.setOptInApp('music', true, { scope: 'chat' });
    IDX.setOptInApp('wallet', true, { scope: 'chat' });
    stCtx.generateRaw = async req => { seen.push(String(req.prompt || '')); return JSON.stringify({ items: [], tracks: [], ledger: [] }); };
    await IDX.fillExtraApp('voicememos', { pov: 'bob', manual: true });
    assert.ok(seen.at(-1).includes('BOB_VOICE') && !seen.at(-1).includes('BOB_TXT') && !seen.at(-1).includes('BOB_INNER'));
    await IDX.fillExtraApp('music', { pov: 'alice', hint: 'Late podcast hosted by Bob', manual: true, shared: true });
    assert.ok(seen.at(-1).includes('BOB_VOICE') && seen.at(-1).includes('BOB_DEMEANOR') && !seen.at(-1).includes('BOB_INNER') && !seen.at(-1).includes('ALICE_'));
    await IDX.fillExtraApp('wallet', { pov: 'bob', manual: true });
    assert.ok(!seen.at(-1).includes('BOB_VOICE') && !seen.at(-1).includes('BOB_DEMEANOR'));

    // PEA extraAppVoiceOpts & PAA call-site options
    assert.deepEqual(PEA.extraAppVoiceOpts('voicememos'), { voiceChannel: 'voicememo', noVoiceGuidance: false });
    assert.deepEqual(PEA.extraAppVoiceOpts('music', { isPublic: true }), { voiceChannel: 'public-audio', noVoiceGuidance: false });
    assert.deepEqual(PEA.extraAppVoiceOpts('maps'), { voiceChannel: 'none', noVoiceGuidance: true });
    assert.deepEqual(PEA.extraAppVoiceOpts('wallet'), { voiceChannel: 'none', noVoiceGuidance: true });
    assert.deepEqual(PEA.extraAppVoiceOpts('clock'), { voiceChannel: 'none', noVoiceGuidance: true });

    const paaCalls = [];
    m.publicFeeds.news = [{ id: 'n1', title: 'Harbor News', body: 'Bob opened the dock.', comments: [] }];
    m.publicFeeds.social = [
        { id: 's1', by: 'bob', text: 'Hi', comments: [] },
        { id: 's2', by: '@kestrel', text: 'Anon', burner: true, anon: true, comments: [] },
    ];
    m.publicFeeds.forum = [
        { id: 'f1', by: 'bob', community: 'docks', title: 'Tide', body: 'High', comments: [] },
        { id: 'f2', by: '@kestrel', community: 'docks', title: 'Tip', body: 'Quiet', anon: true, comments: [] },
    ];
    const fakeHost = {
        state: IDX.state, mem: () => m, S: () => s, E: () => (IDX.state.engine || IDX.rebuildEngine()), ctx: () => stCtx,
        esc: x => String(x), cssUrl: x => String(x), library: () => IDX.library(),
        shellHost: () => ({ state: IDX.state, mem: () => m, S: () => s, isPopoutOpen: () => false }),
        rawSettings: () => IDX.rawSettings(), cardThemeInfo: () => ({}), SHARED_FEEDS: IDX.SHARED_FEEDS || {},
        questSeed: () => ({ text: '', done: () => false, release: () => {} }),
        castAreas: () => [], charPlaces: () => [],
        addUserRecord: () => ({}), threadSummaries: () => [], nextTime: () => '10:05',
        ckeyFor: () => 'D:alice+bob', currentChatInfo: () => ({ th: { chat: { members: ['alice', 'bob'] } } }),
        builtinApps: () => IDX.buildStory().apps, homeApps: () => IDX.homeApps('alice'),
        appProfiles: () => IDX.appProfiles(), appsFor: () => [], appEnabled: () => true,
        isPopoutOpen: () => false, postToPop: () => {}, nameOf: id => (m.cast[id] && m.cast[id].name) || id,
        clockText: () => 'Day 2, 10:00', storyDate: () => '2026-06-15', currentLocation: () => 'Pier',
        worldSheet: () => IDX.worldSheet(), worldFor: () => 'Harbor world.',
        scene: () => ({ present: ['bob'] }), storyContext: () => 'Quiet.',
        relevantCastSheet: () => 'CAST', publicEventsSheet: () => '', knowledgeSheet: () => '',
        charSheetFor: id => `id: ${id}`,
        parseJsonLoose: JSON.parse, redactSecrets: x => String(x),
        hasPublicSpoiler: () => false, containsHiddenSpoiler: () => false,
        saveMemory: () => {}, rebuildEngine: () => {}, renderPopout: () => {}, refreshPopout: () => {},
        decorateAll: () => {}, updateInjection: () => {}, queueStory: () => {}, snapshot: () => {},
        callPhoneAI: async (_p, _s, opts) => {
            paaCalls.push(opts);
            return JSON.stringify({ items: [], comments: [], subject: 'Re: Hi', body: 'Ok', title: 'T', source: 'S', answered: true, line: 'Hey', text: 'Hey' });
        },
    };
    const runPaa = async msg => {
        const before = paaCalls.length;
        const r = await PAA.handleAppMessage(fakeHost, msg, { ownerOk: true });
        assert.equal(paaCalls.length, before + 1, `expected callPhoneAI for ${msg.phx}:${msg.op || msg.app}, got ${JSON.stringify(r)}`);
        return paaCalls.at(-1);
    };
    const cMailRef = await runPaa({ phx: 'refreshfeed', app: 'mail', refresh: false });
    assert.equal(cMailRef.voiceChannel, 'written');
    const cLive = await runPaa({ phx: 'phone', op: 'callStart', cid: 'bob', refresh: false });
    assert.equal(cLive.voiceChannel, 'audio');
    assert.deepEqual(cLive.psycheIds, ['bob']);
    const cLiveVg = NH.buildPhoneCommsGuidance(m, s, cLive);
    assert.ok(cLiveVg.text.includes('BOB_VOICE') && !cLiveVg.text.includes('ALICE_'));
    const cLiveBrn = await runPaa({ phx: 'phone', op: 'callStart', cid: 'bob', burnerId: brn.id, refresh: false });
    assert.deepEqual(cLiveBrn.psycheIds, ['bob']);
    assert.equal(cLiveBrn.psycheOnly, true);
    assert.ok(!NH.buildPhoneCommsGuidance(m, s, cLiveBrn).text.includes('ALICE_'));
    const cNewsC = await runPaa({ phx: 'news', op: 'aiComment', id: 'n1', refresh: false });
    assert.equal(cNewsC.voiceChannel, 'public');
    assert.equal(cNewsC.noVoiceGuidance, false);
    const cNewsF = await runPaa({ phx: 'news', op: 'aiFollowup', id: 'n1', refresh: false });
    assert.equal(cNewsF.noVoiceGuidance, true);
    const cSoc1 = await runPaa({ phx: 'social', op: 'aiReply', id: 's1', refresh: false });
    assert.equal(cSoc1.voiceChannel, 'public');
    assert.equal(cSoc1.noVoiceGuidance, false);
    const cSoc2 = await runPaa({ phx: 'social', op: 'aiReply', id: 's2', refresh: false });
    assert.equal(cSoc2.noVoiceGuidance, true);
    const cFor1 = await runPaa({ phx: 'forum', op: 'aiReply', id: 'f1', refresh: false });
    assert.equal(cFor1.voiceChannel, 'public');
    assert.equal(cFor1.noVoiceGuidance, false);
    const cFor2 = await runPaa({ phx: 'forum', op: 'aiReply', id: 'f2', refresh: false });
    assert.equal(cFor2.noVoiceGuidance, true);
    const cBr = await runPaa({ phx: 'browser', op: 'aiRead', title: 'Pier', url: 'https://pier.test', refresh: false });
    assert.equal(cBr.noVoiceGuidance, true);
    const cMail = await runPaa({ phx: 'mail', op: 'send', to: 'bob', subject: 'Hi', body: 'Hey', burnerId: brn.id, requestReply: true, refresh: false });
    assert.equal(cMail.voiceChannel, 'written');
    assert.deepEqual(cMail.ids, ['bob']);
    assert.deepEqual(cMail.voiceAudience, []);
    const cVm = await runPaa({ phx: 'voicememos', op: 'aiFill', refresh: false });
    assert.equal(cVm.voiceChannel, 'voicememo');
    assert.equal(cVm.noVoiceGuidance, false);
    const cMus = await runPaa({ phx: 'music', op: 'aiFill', hint: 'Late podcast with Bob', refresh: false });
    assert.equal(cMus.voiceChannel, 'public-audio');
    assert.deepEqual(cMus.ids, []);
    assert.equal(cMus.namesOnly, true);
    assert.equal(cMus.isolated, true);
    assert.deepEqual(cMus.voiceIds, ['bob']);
    const cMusVg = NH.buildPhoneCommsGuidance(m, s, cMus);
    assert.ok(cMusVg.text.includes('BOB_VOICE') && !cMusVg.text.includes('BOB_INNER'));
    m.cast.alice.nick = { carol: 'SecretPal' };
    const cMusSec = await runPaa({ phx: 'music', op: 'aiFill', hint: 'Show with Vespera Dawn and SecretPal', refresh: false });
    assert.deepEqual(cMusSec.voiceIds, []);
    const cWal = await runPaa({ phx: 'wallet', op: 'aiFill', refresh: false });
    assert.equal(cWal.noVoiceGuidance, true);
});

/* ------------------------------------------------------------------ 4. POV Header Detection */

test('P6D.1 [4]: detectPovHeader & index.js rollback/swipe/delete integration', () => {
    const { m, s } = resetEnv();
    m.cast.alex1 = { id: 'alex1', name: 'Alex Reed', kind: 'character' };
    m.cast.alex2 = { id: 'alex2', name: 'Alex Chen', kind: 'character' };
    m.cast.mira = { id: 'mira', name: 'Mira Solis', aliases: ['Sol'], kind: 'character', narrative: { enabled: false } };
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity' };
    m.cast.pend = { id: 'pend', name: 'PendingGuy', kind: 'character', pending: true };
    m.cast.hid = { id: 'hid', name: 'HiddenGal', kind: 'character', hideFromMe: true };
    m.cast.ghost = { id: 'ghost', name: 'Phantom', kind: 'mystery', mystery: { revealed: false } };
    m.cast.alert = { id: 'alert', name: 'Alert', kind: 'character' };

    const sample = [
        '**[Alice]**',
        'She looked out.',
        '*[Bob]*',
        '[POV: Mira]',
        '**[POV: Sol]**',
        '**POV: Alex Reed**',
        '### [Dana]',
        '**[Alex]**', // ambiguous first name
        '[Alice]', // bare bracket ignored
        '**[Alice]** inline prose ignored',
        '**[Alice]', // asymmetric ignored
        '**[DockCorp]**',
        '**[PendingGuy]**',
        '**[HiddenGal]**',
        '**[Phantom]**',
        '**[Vespera Dawn]**',
        '**[Vespera]**',
        '**[ALERT: Alice]**',
        '**[CALLBACK: Alice]**',
        '**[OOC: Bob]**',
        '**[System: Bob]**',
        '**[NOTE: Bob]**',
        '**[12:30]**',
        '**[Alert]**',
        '[[PHONE:ALICE]]',
        '<think>\n**[Bob]**\n</think>',
        '<thinking>\n[POV: Bob]\n</thinking>',
        '<phone pov="alice">\n**[Bob]**\n</phone>',
        '```\n[[PHONE:ALICE]]\n**[Bob]**\n```',
        '```md\n[POV: Bob]\n```',
    ].join('\n');

    assert.deepEqual(NH.detectPovHeader(sample, m.cast), ['alice', 'bob', 'mira', 'mira', 'alex1', 'dana']);
    assert.equal(NH.detectPovHeader(sample, m.cast, { last: true }), 'dana');

    // index.js onReceived + m.povLocked + autoDetectHeader: false + edit/swipe/delete rollback
    stCtx.chat = [
        { name: 'Alice', mes: 'Start', is_user: true },
        { name: 'Bob', mes: '**[Bob]**\nBob watches the tide.', is_user: false },
    ];
    IDX.onReceived(1);
    assert.equal(m.currentPov, 'bob');
    assert.equal(m.povFromMesId, 1);

    // Explicit <pov> wins over header in same message
    stCtx.chat.push({ name: 'Bob', mes: '<pov>dana</pov>\n**[Alice]**\nText.', is_user: false });
    IDX.onReceived(2);
    assert.equal(m.currentPov, 'dana');
    assert.equal(m.povFromMesId, 2);

    // Swipe message 2 to headerless -> rolls back to message 1 (bob)
    stCtx.chat[2] = { name: 'Bob', mes: 'No header here.', is_user: false };
    IDX.watcherRollback(2, 'swipe');
    assert.equal(m.currentPov, 'bob');
    assert.equal(m.povFromMesId, 1);

    // Delete message 1 -> clears currentPov and povFromMesId
    stCtx.chat = stCtx.chat.slice(0, 1);
    IDX.watcherRollback(1, 'delete');
    assert.equal(m.currentPov, '');
    assert.equal(m.povFromMesId, null);

    // m.povLocked prevents change
    m.currentPov = 'alice';
    m.povLocked = true;
    stCtx.chat.push({ name: 'Bob', mes: '[POV: Bob]\nIgnored.', is_user: false });
    IDX.onReceived(1);
    assert.equal(m.currentPov, 'alice');
    m.povLocked = false;

    // autoDetectHeader: false prevents change
    s.narrator.povHandoff.autoDetectHeader = false;
    IDX.onReceived(1);
    assert.equal(m.currentPov, 'alice');
});

/* ------------------------------------------------------------------ 5. Integrations, bunnyTags & ai-propose */

test('P6D.1 [5]: integrations.js, bunnyTags & ai-propose lore ranking/cap/tags', async () => {
    // parseBunnyBlocks BAD_KEYS & defaultOwner & 2-arg compatibility
    const out = {};
    INT.parseBunnyBlocks('<BunnymoTags>\n<SPECIES:Elf>\n__proto__: <BAD:1>\n<BAD:2>\nconstructor: <BAD:3>\nprototype: <BAD:4>\nAlice: <DERE:Kuudere>, <FLAW:Pride>\n<TRAIT:Calm>\n</BunnymoTags>', out);
    assert.equal(Object.prototype.hasOwnProperty.call(out, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(out, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(out, 'prototype'), false);
    assert.equal(out.Alice, '<DERE:Kuudere>, <FLAW:Pride>, <TRAIT:Calm>');
    assert.equal(({}).BAD, undefined);

    const outDef = INT.parseBunnyBlocks('<BunnymoTags>\n<SPECIES:Elf>\nBob: <ROLE:Guard>\n</BunnymoTags>', {}, { defaultOwner: 'Alice' });
    assert.equal(outDef.Alice, '<SPECIES:Elf>');
    assert.equal(outDef.Bob, '<ROLE:Guard>');

    // extractEntryBunnyTags: headerless + standalone uppercase, excluding HTML/hidden/URI/named blocks
    const entry = [
        '<BunnymoTags>',
        '<SPECIES:Human>, <DERE:Kuudere>',
        'Other: <DERE:Yandere>',
        '</BunnymoTags>',
        'Prose with <FLAW:Pride> and <TRAIT_NAME:Sharp Eye> and <VOICE:Raspy>.',
        'Ignore <div> <script><BAD:1></script> <style><BAD:2></style> <think><BAD:3></think> <thinking><BAD:4></thinking> <filter="notes"><BAD:5></filter> <!-- <BAD:6> -->',
        'Ignore <http://example.com> <https://example.com> <HTTPS:example.com> <mailto:a@b.test> <system:nope> <lower:tag> <PHONE:ALICE>.',
    ].join('\n');
    const ext = INT.extractEntryBunnyTags(entry);
    for (const ok of ['<SPECIES:Human>', '<DERE:Kuudere>', '<FLAW:Pride>', '<TRAIT_NAME:Sharp Eye>', '<VOICE:Raspy>']) {
        assert.ok(ext.includes(ok), `missing ${ok}`);
    }
    for (const bad of ['Yandere', 'BAD:', 'div', 'http', 'HTTPS', 'mailto', 'system', 'lower', 'PHONE']) {
        assert.ok(!ext.includes(bad), `leaked ${bad}`);
    }

    // mergeBunnyTags dedupe & bound (and excludes HTML tags like <a>/<b>)
    assert.equal(INT.mergeBunnyTags('<TRAIT:1>, <MOOD:2>', '<MOOD:2>, <ROLE:3>', { maxTags: 2 }), '<TRAIT:1>, <MOOD:2>');
    assert.equal(INT.mergeBunnyTags('<a>, <b class="x">, <TRAIT:Ok>', ''), '<TRAIT:Ok>');

    // matchBunnyTagKeys: exact, unambiguous first-name, ambiguous cast/map/surname, BAD_KEYS
    const cast = {
        a1: { id: 'a1', name: 'Alex Reed', kind: 'character' },
        a2: { id: 'a2', name: 'Alex Chen', kind: 'character' },
        m1: { id: 'm1', name: 'Mira Solis', kind: 'character' },
        li: { id: 'li_wei', name: 'Li Wei', kind: 'character' },
    };
    assert.deepEqual(INT.matchBunnyTagKeys(cast.a1, { Alex: '<T:1>' }, { cast }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cast.m1, { Mira: '<T:2>' }, { cast }), ['Mira']);
    assert.deepEqual(INT.matchBunnyTagKeys(cast.m1, { m1: '<T:3>' }, { cast }), ['m1']); // exact id match
    assert.deepEqual(INT.matchBunnyTagKeys(cast.m1, { 'Mira One': '<T:1>', 'Mira Two': '<T:2>' }, { cast }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cast.m1, { 'Mira Vance': '<T:1>' }, { cast }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cast.li, { Li: '<T:1>' }, { cast }), []); // first-name length <= 2
    assert.equal(INT.tagsFor({ id: 'constructor', name: 'constructor' }, { Alice: '<T:1>' }), '');

    // ai-propose: discoverLoreBooks, activeLore, lore ranking, loreEntryCap + trailing <BunnymoTags>, tags merge & gating
    const { m, s } = resetEnv();
    m.cast.mira = {
        id: 'mira_id', name: 'Mira Solis', handle: 'msolis', kind: 'character',
        tags: '<SAVED:Old>, <SECRET:HiddenRole>, <LEAK:Vespera Dawn>, <ARC:COBALT_VAULT_PREMISE_771>, <think><BAD:9></think>, stoic',
    };
    m.worldSheet = { sources: { lore: ['ExtraBook'] }, sections: {} };
    stCtx.chatMetadata.world_info = 'MainBook';
    const longBody = 'HEAD_MARKER ' + 'x'.repeat(1600) + ' MID_MARKER ' + 'y'.repeat(900) + '\n<BunnymoTags><TAIL:Kept></BunnymoTags>';
    const loadCounts = Object.create(null);
    stCtx.loadWorldInfo = async b => {
        loadCounts[b] = (loadCounts[b] || 0) + 1;
        if (b === 'MainBook') return {
            entries: {
                1: { uid: 1, comment: 'Harbor', content: 'INCIDENTAL_BODY mentions Mira Solis passing by.' },
                2: { uid: 2, comment: 'Unrelated', keysecondary: ['mira_id'], content: 'KEYSEC_PRIMARY sheet.' },
                3: { uid: 3, comment: 'Linked Note', content: 'LOREMAP_PRIMARY sheet. <FLAW:Stubborn>' },
                4: { uid: 4, comment: 'Mira Solis', content: 'BLOCKED_ENTRY <BunnymoTags>Mira: <BAD:BLOCKED></BunnymoTags>' },
            },
        };
        if (b === 'ExtraBook') return {
            entries: {
                10: { uid: 10, comment: 'Mira Solis Profile', content: longBody },
                11: { uid: 11, comment: 'Roster', content: '<BunnymoTags>Mira: <FROM_EXTRA:Yes></BunnymoTags>' },
            },
        };
        return null;
    };
    m.loreMap['MainBook::3'] = { knowers: ['public'], source: 'world', charId: 'mira', chatId: m.chatId };
    m.loreMap['MainBook::4'] = { knowers: ['__none__'], source: 'world', chatId: m.chatId };
    m.loreMap['LiveOnly::100'] = { knowers: ['__none__'], source: 'world', chatId: m.chatId };
    const origKey = ['msolis'];
    const origKeySec = ['mira_sec'];
    await IDX.onWorldInfoLoaded({
        globalLore: [
            { world: 'LiveOnly', uid: 99, comment: 'Active Sheet', key: origKey, keysecondary: origKeySec, content: 'ACTIVE_KEY_PRIMARY <SPECIES:Human> <BunnymoTags>Mira: <FROM_ACTIVE:Yes></BunnymoTags>' },
            { world: 'LiveOnly', uid: 100, comment: 'Active Blocked', key: ['msolis'], content: '<BunnymoTags>Mira: <BAD:ACTIVE_BLOCKED></BunnymoTags>' },
        ],
        characterLore: [], chatLore: [], personaLore: [],
    });
    origKey.push('mutated');
    assert.deepEqual(IDX.state.activeLore[0].key, ['msolis']);
    assert.deepEqual(IDX.state.activeLore[0].keysecondary, ['mira_sec']);
    for (const k of Object.keys(loadCounts)) delete loadCounts[k];

    const col = await IDX.collectProposalSources({
        sources: ['lore', 'tags'], selectedOnly: true,
        charId: 'mira', filterLoreByChar: true, loreEntryCap: 2000,
        caps: { lore: 8000 },
    });
    assert.equal(loadCounts.MainBook, 1, 'MainBook should be loaded once across lore + tags');
    assert.equal(loadCounts.ExtraBook, 1, 'ExtraBook should be loaded once across lore + tags');
    const loreTxt = col.sources.find(r => r.id === 'lore').text;
    assert.ok(loreTxt.indexOf('LOREMAP_PRIMARY') < loreTxt.indexOf('KEYSEC_PRIMARY'));
    assert.ok(loreTxt.indexOf('KEYSEC_PRIMARY') < loreTxt.indexOf('INCIDENTAL_BODY'));
    assert.ok(loreTxt.indexOf('HEAD_MARKER') < loreTxt.indexOf('INCIDENTAL_BODY'));
    assert.ok(loreTxt.indexOf('ACTIVE_KEY_PRIMARY') < loreTxt.indexOf('INCIDENTAL_BODY'));
    assert.ok(loreTxt.includes('MID_MARKER'), 'loreEntryCap 2000 should retain >800 chars');
    assert.ok(loreTxt.includes('<BunnymoTags><TAIL:Kept></BunnymoTags>'), 'trailing BunnymoTags preserved');
    assert.ok(!loreTxt.includes('BLOCKED_ENTRY'));

    const tagsTxt = col.sources.find(r => r.id === 'tags').text;
    for (const ok of ['<FROM_EXTRA:Yes>', '<FROM_ACTIVE:Yes>', '<FLAW:Stubborn>', '<TAIL:Kept>', '<SPECIES:Human>', '<SAVED:Old>', 'stoic']) {
        assert.ok(tagsTxt.includes(ok), `missing tag ${ok} in ${tagsTxt}`);
    }
    for (const bad of ['BLOCKED', 'ACTIVE_BLOCKED', 'HiddenRole', 'Vespera', 'COBALT_VAULT_PREMISE_771', 'BAD:9']) {
        assert.ok(!tagsTxt.includes(bad), `leaked tag ${bad} in ${tagsTxt}`);
    }

    // Respects bunnymo.enabled/useInPrompts = false when tags is NOT explicitly ticked (row.selected === false), honors all explicit shapes
    s.integrations.bunnymo.enabled = false;
    const colOff = await IDX.collectProposalSources({ defaultSources: ['tags'], selectedOnly: true, charId: 'mira' });
    const offRow = colOff.sources.find(r => r.id === 'tags');
    assert.equal(offRow.text, '');
    assert.equal(offRow.selected, false);
    const colOffAll = await IDX.collectProposalSources({ defaultSources: ['tags'], selectedOnly: false, charId: 'mira' });
    assert.equal(colOffAll.sources.find(r => r.id === 'tags').selected, false);
    for (const srcShape of [['tags'], { tags: true }, new Set(['tags']), [{ id: 'tags', selected: true }]]) {
        const colExplicit = await IDX.collectProposalSources({ sources: srcShape, selectedOnly: true, charId: 'mira' });
        const er = colExplicit.sources.find(r => r.id === 'tags');
        assert.equal(er.selected, true);
        assert.ok(er.text.includes('<SAVED:Old>'));
    }
    s.integrations.bunnymo.enabled = true;
    s.integrations.bunnymo.useInPrompts = false;
    const colNoPrompt = await IDX.collectProposalSources({ defaultSources: ['tags'], selectedOnly: true, charId: 'mira' });
    assert.equal(colNoPrompt.sources.find(r => r.id === 'tags').selected, false);
    assert.equal(colNoPrompt.sources.find(r => r.id === 'tags').text, '');
});

/* ------------------------------------------------------------------ 6. Profiles, AI Generators & assistField */

test('P6D.1 [6]: profiles.js, ai-generators.js & assistField', async () => {
    assert.equal(PROF.FILL_FIELDS.length, 28);
    assert.equal(PROF.NARRATIVE_FILL_FIELDS.length, 8);
    assert.equal(PROF.ALL_FILL_FIELDS.length, 36);
    assert.equal(new Set(PROF.ALL_FILL_FIELDS.map(f => f[0])).size, 36);

    const { m, s } = resetEnv();
    m.cast.alice.bio = 'Dockside archivist.';
    m.cast.alice.texting = 'lowercase, crisp';
    m.cast.alice.tags = '<DERE:Kuudere>';
    m.cast.alice.persona = { outer: 'Polite', inner: 'Restless', secrets: 'ALICE_SECRET_DO_NOT_LEAK' };
    m.cast.alice.beliefs = [{ text: 'The harbor is safe', wrong: true }, { text: 'Knows COBALT_VAULT_PREMISE_771', wrong: false }];
    m.cast.alice.secret = { names: ['Sera Vale'], knownBy: [], revealed: false };
    m.cast.bob.narrative = { enabled: true, voice: 'BOB_DISTINCT booming laugh', proseStyle: 'BOB_DISTINCT_PROSE breezy' };
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity' };
    m.cast.hid = { id: 'hid', name: 'Hid', kind: 'character', hideFromMe: true };
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { revealed: false, hideFromMe: true } };

    let seenReq = null;
    stCtx.generateRaw = async req => {
        seenReq = req;
        return JSON.stringify({
            fields: {
                texting: 'short <DERE:Kuudere> lowercase bursts, no emoji',
                voice: 'Measured <SPECIES:Human> clipped sentences.',
                demeanor: 'Still shoulders, watches the doorway.',
                proseStyle: 'Reveals Sera Vale in prose.',
                internalWorld: 'Tied to COBALT_VAULT_PREMISE_771.',
                blindSpots: 'Reads praise as flattery.',
                selfImage: 'Calls herself strictly neutral.',
                lens: 'Notices ink stains and ledger dates.',
                quirks: 'Counts seconds before answering.',
            },
            why: 'Grounded in profile.',
        });
    };
    const fill = await IDX.fillProfile('alice', { fields: ['texting', ...PROF.NARRATIVE_FIELD_KEYS] });
    assert.ok(fill && fill.proposal);
    const sys = String(seenReq.systemPrompt || '');
    const usr = String(seenReq.prompt || '');
    const combined = `${sys}\n${usr}`;
    assert.ok(combined.includes('Txt Voice') && combined.includes('Spoken voice') && combined.includes('Narrative voice & style'));
    assert.ok(combined.includes('BunnyMo/CarrotKernel') && combined.includes('NEVER paste raw <TAG:...>'));
    assert.ok(usr.includes('BOB_DISTINCT') && usr.includes('The harbor is safe'));
    assert.ok(!combined.includes('Sera Vale') && !combined.includes('ALICE_SECRET_DO_NOT_LEAK') && !combined.includes('COBALT_VAULT_PREMISE_771'));
    assert.equal(IDX.state.promptLog.at(-1).redacted, false, 'non-secret narrative fill must not flip redactLog');

    // Default sources include card, lore, world, tags
    const selSrcs = fill.proposal.sources.filter(r => r.selected).map(r => r.id);
    assert.deepEqual(selSrcs.sort(), ['card', 'lore', 'tags', 'world']);

    // Raw <TAG:...> stripped, secret/premise rejected with warnings
    assert.equal(fill.fields.texting, 'short lowercase bursts, no emoji');
    assert.equal(fill.fields.voice, 'Measured clipped sentences.');
    assert.equal(fill.fields.proseStyle, undefined);
    assert.equal(fill.fields.internalWorld, undefined);
    assert.equal(fill.omitted.length, 2);
    assert.ok(fill.warnings.length === 2 && !fill.warnings.join(' ').includes('Sera Vale') && !fill.warnings.join(' ').includes('COBALT_VAULT'));

    // Apply via proposal + undo (and verify engine rebuild + injection refresh)
    m.currentPov = 'alice';
    const engBefore = IDX.state.engine || IDX.rebuildEngine();
    const ap = await IDX.applyProposal(fill.proposal);
    assert.equal(ap.ok, true);
    assert.equal(ap.appliedCount, 7);
    assert.equal(m.cast.alice.narrative.voice, 'Measured clipped sentences.');
    assert.equal(m.cast.alice.texting, 'short lowercase bursts, no emoji');
    assert.equal(m.cast.alice.narrative.proseStyle, undefined);
    assert.notEqual(IDX.state.engine, engBefore);
    assert.equal(IDX.state.engine.charById('alice').texting, 'short lowercase bursts, no emoji');
    assert.ok(IDX.state.injectionText.includes('Measured clipped sentences.'));
    const un = await IDX.undoProposal(ap.undoId);
    assert.equal(un.ok, true);
    assert.equal(m.cast.alice.narrative, undefined);
    assert.equal(m.cast.alice.texting, 'lowercase, crisp');
    assert.equal(IDX.state.engine.charById('alice').texting, 'lowercase, crisp');
    // Re-apply for subsequent checks
    const ap2 = await IDX.applyProposal(fill.proposal);
    assert.equal(ap2.ok, true);

    // applyProfile also rejects secret/premise & skips entity/hideFromMe/hidden mystery
    assert.equal(IDX.applyProfile('alice', { proseStyle: 'Sera Vale', lens: 'COBALT_VAULT_PREMISE_771' }), 0);
    assert.equal(IDX.applyProfile('corp', { voice: 'Corporate' }), 0);
    assert.equal(IDX.applyProfile('hid', { voice: 'Hidden' }), 0);
    assert.equal(IDX.applyProfile('ghost', { voice: 'Ghostly' }), 0);
    assert.equal(m.cast.corp.narrative, undefined);

    // Entity/hidden skip in proposeProfileFill (0 AI calls)
    let calls = 0;
    stCtx.generateRaw = async () => { calls++; return '{}'; };
    assert.equal((await IDX.proposeProfileFill('corp', { fields: ['voice'] })).ok, false);
    assert.equal((await IDX.proposeProfileFill('hid', { fields: ['voice'] })).ok, false);
    assert.equal((await IDX.proposeProfileFill('ghost', { fields: ['voice'] })).ok, false);
    assert.equal(calls, 0);

    // batchProfiles compact mode: default sources ['card','lore','world','tags'], skips entity & pinned narrative fields
    m.cast.alice.userSet = { 'narrative:voice': 1 };
    stCtx.generateRaw = async () => JSON.stringify({
        profiles: {
            alice: { fields: { voice: 'SHOULD_SKIP_PINNED', demeanor: 'New calm' } },
            dana: { fields: { voice: 'Brisk courier', demeanor: 'Always moving' } },
            corp: { fields: { voice: 'SHOULD_SKIP_ENTITY' } },
        },
    });
    const bp = await IDX.proposeBatchProfiles({ ids: ['alice', 'dana', 'corp'], fields: ['voice', 'demeanor'], mode: 'compact' });
    assert.equal(bp.ok, true);
    assert.deepEqual(bp.proposal.sources.filter(r => r.selected).map(r => r.id).sort(), ['card', 'lore', 'tags', 'world']);
    assert.ok(!bp.proposal.items.some(it => it.id === 'alice:voice'));
    assert.ok(bp.proposal.items.some(it => it.id === 'alice:demeanor'));
    assert.ok(!bp.proposal.items.some(it => it.id.startsWith('corp:')));

    // assistField with charId + field: includes charLoreFacts + BunnyMo tags, strips <TAG:...>, blocks hideFromMe/hidden mystery/entity
    IDX.state.memory.learn('alice', 'Found a brass compass on pier 2.');
    IDX.state.memory.learn('alice', 'Saw COBALT_VAULT_PREMISE_771.');
    IDX.state.memory.learn('alice', 'Met Sera Vale.');
    let assistPrompt = '';
    stCtx.generateRaw = async req => {
        assistPrompt = String(req.prompt || '');
        return JSON.stringify({ options: ['Dry <DERE:Kuudere> clipped tone.', 'Mentions Sera Vale.'] });
    };
    const opts = await IDX.assistField({ label: 'Spoken voice', mode: 'suggest', charId: 'alice', field: 'voice' });
    assert.deepEqual(opts, ['Dry clipped tone.']);
    assert.ok(assistPrompt.includes('brass compass'));
    assert.ok(assistPrompt.includes('<DERE:Kuudere>'));
    assert.ok(!assistPrompt.includes('COBALT_VAULT_PREMISE_771'));
    assert.ok(!assistPrompt.includes('Sera Vale'));

    calls = 0;
    stCtx.generateRaw = async () => { calls++; return '{"value":"nope"}'; };
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'hid', field: 'voice' }), '');
    assert.deepEqual(await IDX.assistField({ label: 'Voice', mode: 'suggest', charId: 'ghost', field: 'voice' }), []);
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'corp', field: 'voice' }), '');
    assert.equal(calls, 0);
});

/* ------------------------------------------------------------------ 7. Memory, Library & Series Carry-Forward */

test('P6D.1 [7]: memory.js lifecycle, library sync & series-carry.js round-trip', async () => {
    const { m, s } = resetEnv();
    const M = IDX.state.memory;

    // Library seed + upsertChar preserve/merge/user-override
    s.customLibrary = { characters: [{ id: 'evan', name: 'Evan', narrative: { voice: '  Lib voice <think>x</think> ', demeanor: 'Lib calm', txtVoice: 'drop' } }], apps: [], groups: [] };
    s.library = 'custom';
    M.upsertChar({ id: 'evan', name: 'Evan', hasPhone: true }, 'library');
    assert.deepEqual(m.cast.evan.narrative, { enabled: true, voice: 'Lib voice', demeanor: 'Lib calm' });
    // Partial update omitting narrative does not wipe it
    M.upsertChar({ id: 'evan', bio: 'Sailor' }, 'ai');
    assert.equal(m.cast.evan.narrative.voice, 'Lib voice');
    // AI/library fills blanks without wiping existing
    M.upsertChar({ id: 'evan', narrative: { voice: 'AI overwrite', lens: 'Watches wind' } }, 'ai');
    assert.deepEqual(m.cast.evan.narrative, { enabled: true, voice: 'Lib voice', demeanor: 'Lib calm', lens: 'Watches wind' });
    // User source overrides provided keys & can clear a field
    M.upsertChar({ id: 'evan', narrative: { voice: 'User voice', demeanor: '' } }, 'user');
    assert.deepEqual(m.cast.evan.narrative, { enabled: true, voice: 'User voice', lens: 'Watches wind' });
    // AI null does not wipe
    M.upsertChar({ id: 'evan', narrative: null }, 'ai');
    assert.equal(m.cast.evan.narrative.voice, 'User voice');
    // Existing long c.texting is NOT truncated by normalizeProfile
    const longTxt = 'z'.repeat(600);
    m.cast.evan.texting = longTxt;
    PROF.normalizeProfile(m.cast.evan);
    assert.equal(m.cast.evan.texting.length, 600);

    // mergeChar: keep wins, fill blanks from drop, keep's explicit enabled: false wins
    m.cast.alice.narrative = { enabled: false, voice: 'Keep voice' };
    m.cast.dana.narrative = { enabled: true, voice: 'Drop voice', demeanor: 'Drop demeanor', quirks: 'Drop quirk' };
    assert.equal(M.mergeChar('alice', 'dana'), true);
    assert.deepEqual(m.cast.alice.narrative, { enabled: false, voice: 'Keep voice', demeanor: 'Drop demeanor', quirks: 'Drop quirk' });

    // Direct rewriteCharId with merge: true when both exist
    const tmpM = MEM.emptyMemory('tmp');
    tmpM.cast = {
        k: { id: 'k', name: 'K', narrative: { enabled: false, voice: 'KV' } },
        d: { id: 'd', name: 'D', narrative: { enabled: true, voice: 'DV', lens: 'DL' } },
    };
    MEM.rewriteCharId(tmpM, 'd', 'k', { merge: true });
    assert.deepEqual(tmpM.cast.k.narrative, { enabled: false, voice: 'KV', lens: 'DL' });

    // Rename preserves narrative
    const newId = M.rekeyChar('evan', 'evan2');
    assert.equal(newId, 'evan2');
    assert.deepEqual(m.cast.evan2.narrative, { enabled: true, voice: 'User voice', lens: 'Watches wind' });

    // resetChar: history/apps/phone/all preserve narrative & pins; ONLY profile clears narrative & narrative:* pins
    m.cast.evan2.userSet = { 'narrative:voice': 1, 'narrative:lens': 1, texting: 1, bio: 1 };
    M.resetChar('evan2', 'history');
    M.resetChar('evan2', 'apps');
    M.resetChar('evan2', 'phone');
    M.resetChar('evan2', 'all');
    assert.deepEqual(m.cast.evan2.narrative, { enabled: true, voice: 'User voice', lens: 'Watches wind' });
    assert.equal(m.cast.evan2.userSet['narrative:voice'], 1);
    m.currentPov = 'evan2';
    IDX.updateInjection();
    assert.ok(IDX.state.injectionText.includes('User voice'));
    IDX.state.popScreens = { evan2: { screen: 'notes', ckey: 'D:evan2+bob' } };
    IDX.state.pop.pov = 'evan2';
    IDX.state.pop.screen = 'notes';
    IDX.state.pop.ckey = 'D:evan2+bob';
    M.resetChar('evan2', 'profile');
    assert.equal(m.cast.evan2.narrative, undefined);
    assert.equal(m.cast.evan2.userSet['narrative:voice'], undefined);
    assert.equal(m.cast.evan2.userSet['narrative:lens'], undefined);
    assert.equal(m.cast.evan2.userSet.texting, 1);
    assert.equal(m.cast.evan2.userSet.bio, 1);
    assert.deepEqual(IDX.state.popScreens.evan2, { screen: 'notes', ckey: 'D:evan2+bob' });
    assert.equal(IDX.state.pop.screen, 'notes');
    assert.equal(IDX.state.pop.ckey, 'D:evan2+bob');
    assert.ok(!IDX.state.injectionText.includes('User voice'));

    // series-carry round-trip: normalizes, scrubs split credentials, strips BAD_KEYS and entity narrative
    m.cast.bob.narrative = JSON.parse('{"enabled":true,"voice":"Steady sk-<think>x</think>1234567890abcdef","__proto__":{"bad":1},"txtVoice":"drop","demeanor":"   "}');
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity', narrative: { enabled: true, voice: 'Should drop' } };
    AM.ensureCastUids(m);
    const snap = IDX.exportSeriesSnapshot({ bookTitle: 'Book 1', nextBookTitle: 'Book 2' });
    assert.ok(snap && snap.data && snap.data.cast && snap.data.cast.cast);
    assert.equal(snap.data.cast.cast.corp.narrative, undefined);
    assert.ok(!snap.data.cast.cast.bob.narrative.voice.includes('sk-1234567890abcdef'));
    assert.equal(snap.data.cast.cast.bob.narrative.txtVoice, undefined);
    assert.equal(snap.data.cast.cast.bob.narrative.demeanor, undefined);

    // Import into fresh chat
    resetEnv();
    const imp = await IDX.importSeriesSnapshot(snap, { mode: 'replace', confirmReplace: true, trustPermissions: false });
    assert.equal(imp.ok, true);
    const m2 = IDX.state.memory.mem;
    assert.ok(m2.cast.bob.narrative.voice.includes('Steady'));
    assert.ok(!m2.cast.bob.narrative.voice.includes('sk-1234567890abcdef'));
    assert.equal(m2.cast.corp.narrative, undefined);
    assert.deepEqual(m2.cast.alice.narrative, { enabled: false, voice: 'Keep voice', demeanor: 'Drop demeanor', quirks: 'Drop quirk' });
    assert.equal(({}).bad, undefined);
});

/* ------------------------------------------------------------------ 8. Zero ESM Cycles & api.* Exports */

test('P6D.1 [8]: zero ESM import cycles & api.* helpers', () => {
    // Comment-stripping, non-spanning ESM import scanner (static from, side-effect, and dynamic import())
    const parseModuleImports = code => {
        const staticSpecs = [];
        const dynSpecs = [];
        const len = code.length;
        let i = 0;
        let cleaned = '';
        while (i < len) {
            const ch = code[i];
            const nx = code[i + 1];
            if (ch === '/' && nx === '/') {
                while (i < len && code[i] !== '\n') i++;
                cleaned += ' ';
                continue;
            }
            if (ch === '/' && nx === '*') {
                i += 2;
                while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++;
                i += 2;
                cleaned += ' ';
                continue;
            }
            if (ch === '`') {
                // Blank template-literal contents so fake `import` / `from` text inside templates is ignored.
                i++;
                while (i < len && code[i] !== '`') {
                    if (code[i] === '\\') i += 2;
                    else i++;
                }
                i++;
                cleaned += '""';
                continue;
            }
            if (ch === '"' || ch === "'") {
                const q = ch;
                let lit = q;
                i++;
                while (i < len && code[i] !== q) {
                    if (code[i] === '\\') { lit += code[i] + (code[i + 1] || ''); i += 2; }
                    else { lit += code[i]; i++; }
                }
                if (i < len) { lit += q; i++; }
                cleaned += lit;
                continue;
            }
            cleaned += ch;
            i++;
        }
        const sideRe = /^\s*import\s+(['"])([^'"]+)\1/gm;
        const fromRe = /^\s*import\s+(?:[A-Za-z_$*][\w$*,\s]*|\{[^};]*\}|[A-Za-z_$][\w$]*\s*,\s*\{[^};]*\})\s+from\s+(['"])([^'"]+)\1/gm;
        const reExpRe = /^\s*export\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^};]*\})\s+from\s+(['"])([^'"]+)\1/gm;
        const dynRe = /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
        for (const mm of cleaned.matchAll(sideRe)) staticSpecs.push(mm[2]);
        for (const mm of cleaned.matchAll(fromRe)) staticSpecs.push(mm[2]);
        for (const mm of cleaned.matchAll(reExpRe)) staticSpecs.push(mm[2]);
        for (const mm of cleaned.matchAll(dynRe)) dynSpecs.push(mm[2]);
        return { staticSpecs, dynSpecs };
    };
    const srcDir = path.join(REPO_ROOT, 'src');
    const files = ['index.js', ...fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).map(f => `src/${f}`)];
    const graph = new Map();
    const dynGraph = new Map();
    for (const f of files) {
        const code = fs.readFileSync(path.join(REPO_ROOT, f), 'utf8');
        const dir = path.posix.dirname(f);
        const normSpec = x => path.posix.normalize(path.posix.join(dir, x));
        const { staticSpecs, dynSpecs } = parseModuleImports(code);
        const st = [...new Set(staticSpecs.filter(x => x.startsWith('.')).map(normSpec))];
        const dy = [...new Set([...staticSpecs, ...dynSpecs].filter(x => x.startsWith('.')).map(normSpec))];
        graph.set(f, st);
        dynGraph.set(f, dy);
    }
    assert.equal(graph.get('src/narrative-handoff.js').length, 6);
    // Sanity-check parser handles side-effect imports and does not span across `export const`
    const probe = parseModuleImports("import './side.js';\n// import './comment.js';\nexport const x = 1;\nconst s = \"from './fake.js'\";\nconst t = `import './tpl.js'`;\nconst d = () => import('./dyn.js');\n");
    assert.deepEqual(probe.staticSpecs, ['./side.js']);
    assert.deepEqual(probe.dynSpecs, ['./dyn.js']);
    const findCycles = g => {
        const vis = new Map();
        const stack = [];
        const cycles = [];
        const dfs = u => {
            vis.set(u, 1);
            stack.push(u);
            for (const v of g.get(u) || []) {
                if (vis.get(v) === 1) cycles.push(stack.slice(stack.indexOf(v)).concat(v).join(' -> '));
                else if (!vis.get(v) && g.has(v)) dfs(v);
            }
            stack.pop();
            vis.set(u, 2);
        };
        for (const f of files) if (!vis.get(f)) dfs(f);
        return cycles;
    };
    assert.deepEqual(findCycles(graph), []);
    assert.equal(dynGraph.get('src/narrative-handoff.js').length, 6);
    // Only the pre-existing lazy fallback `src/ai-generators.js -> src/ui-setup.js` (openStorySetupWith) may form a dynamic cycle.
    const rawDynCycles = findCycles(dynGraph);
    assert.deepEqual(rawDynCycles.filter(c => /narrative-handoff|integrations|ui-narrative/.test(c)), []);
    const dynNoLegacy = new Map([...dynGraph.entries()].map(([k, vs]) => [
        k, k === 'src/ai-generators.js' ? vs.filter(v => v !== 'src/ui-setup.js') : vs,
    ]));
    assert.deepEqual(findCycles(dynNoLegacy), []);

    // api.* contract & host-bound helpers
    const { m } = resetEnv();
    assert.equal(IDX.api.NARRATIVE_HANDOFF, NH);
    assert.equal(IDX.api.NARRATIVE_FILL_FIELDS.length, 8);
    assert.equal(IDX.api.ALL_FILL_FIELDS.length, 36);
    assert.equal(IDX.api.TXT_VOICE_CAP, 400);

    const up = IDX.api.updateNarrativeProfile('alice', { voice: 'Crisp alto', texting: 'short bursts' });
    assert.equal(up.ok, true);
    assert.deepEqual(up.counts, { filled: 2, total: 9, narrativeFilled: 1, hasTxtVoice: true });
    assert.equal(m.cast.alice.userSet['narrative:voice'], 1);
    assert.equal(m.cast.alice.userSet.texting, 1);

    m.cast.alice.persona = { outer: 'Composed', inner: 'Wary' };
    const cp = IDX.api.copyPersonaToNarrative('alice');
    assert.equal(cp.ok, true);
    assert.deepEqual(cp.copied, ['demeanor', 'internalWorld']);
    assert.equal(cp.counts.filled, 4);

    const pv = IDX.api.previewNarrativeHandoff('alice');
    assert.equal(pv.masked, false);
    assert.ok(pv.tokens.pov > 0 && pv.tokens.present > 0 && pv.tokens.phoneText > 0 && pv.tokens.phoneCall > 0 && pv.tokens.phonePublic > 0);
    assert.deepEqual(IDX.api.estimateNarrativeTokens('alice'), pv.tokens);

    m.cast.corp = { id: 'corp', name: 'Corp', kind: 'entity' };
    assert.equal(IDX.api.previewNarrativeHandoff('corp').masked, true);
    assert.equal(IDX.api.updateNarrativeProfile('corp', { voice: 'x' }).ok, false);

    assert.deepEqual(IDX.api.setActivePov('bob', { lock: true }), { ok: true, currentPov: 'bob', povLocked: true });
    assert.equal(IDX.api.activePov(), 'bob');
    assert.equal(IDX.api.setActivePov('corp').ok, false);
    assert.deepEqual(IDX.api.setActivePov('', { lock: false }), { ok: true, currentPov: '', povLocked: false });
});

/* ------------------------------------------------------------------ 9. Firewall, Impersonate, Budget & Dashboard Regressions */

test('P6D.1 [9]: firewall (H1/H2/M4/M5/L1/L4), impersonate (M1), budget (L3/N2) & dashboard (1B L9)', () => {
    const { m, s, prompts } = resetEnv();
    s.narrator.povHandoff.maxTokens = 600;

    // H1: hideFromMe mystery phrases, hideFromMe name/handle (len >= 3), id-less cast secret, persona.secrets (public)
    m.cast.ghost = {
        id: 'ghost', name: 'Ghost', kind: 'mystery',
        mystery: {
            revealed: false, hideFromMe: true, linkedTo: 'bob',
            truth: 'The keeper poisoned the mayor',
            motive: 'reclaim_sunken_ledger',
            endgame: 'burn_the_registry',
            knows: 'vault_cipher_nine',
            nextHint: 'brass_lantern_dock',
            brief: 'shadow_broker_brief',
            clues: ['silver_thimble_clue'],
            log: [{ note: 'midnight_ferry_log' }],
            candidates: [{ id: 'bob', why: 'owns_the_key_mold' }],
        },
    };
    m.cast.hidLong = { id: 'hidLong', name: 'HiddenGal', handle: 'hgal_9', kind: 'character', hideFromMe: true };
    m.cast.hidShort = { id: 'hidShort', name: 'Al', handle: 'x', kind: 'character', hideFromMe: true };
    m.cast.hid3 = { id: 'hid3', name: 'Hid', kind: 'character', hideFromMe: true };
    m.cast.idless = { name: 'Nameless', kind: 'character', secret: { names: ['Orlovia'], knownBy: [], revealed: false } };
    m.cast.single = { id: 'single', name: 'Single', kind: 'character', secret: { names: ['Zephira'], knownBy: ['alice'], knowersMayUse: false, revealed: false } };
    m.cast.bob.persona = { secrets: 'stole_the_harbor_seal; none' };
    assert.ok(AIP.hiddenMysteryPhrases(m).includes('The keeper poisoned the mayor'));

    for (const phrase of [
        'The keeper poisoned the mayor', 'reclaim_sunken_ledger', 'burn_the_registry',
        'vault_cipher_nine', 'brass_lantern_dock', 'shadow_broker_brief',
        'silver_thimble_clue', 'midnight_ferry_log', 'owns_the_key_mold',
        'Talks like HiddenGal', 'Pings hgal_9', 'Mentions Orlovia',
    ]) {
        const r = NH.sanitizeNarrativeText(phrase, { m, settings: s, audience: ['alice'], isPublic: false });
        assert.equal(r.blocked, true, `expected blocked: ${phrase}`);
        assert.equal(r.reason, 'secret-leak');
        const rp = NH.sanitizeNarrativeText(phrase, { m, settings: s, isPublic: true });
        assert.equal(rp.blocked, true, `expected public blocked: ${phrase}`);
    }
    // 2-char hideFromMe name 'Al' and word-boundary 'Hid' vs 'Hides' and trivial 'none' do not false-positive
    assert.equal(NH.sanitizeNarrativeText('Al hides none of the calm tone.', { m, settings: s, isPublic: true }).blocked, false);
    assert.equal(NH.sanitizeNarrativeText('Spotted Hid alone.', { m, settings: s, isPublic: true }).blocked, true);
    // persona.secrets blocked on public/proposed
    assert.equal(NH.sanitizeNarrativeText('Knows stole_the_harbor_seal', { m, settings: s, isPublic: true }).blocked, true);
    assert.equal(NH.sanitizeProposedNarrativeField('voice', 'The keeper poisoned the mayor', { m, settings: s }).ok, false);
    assert.equal(NH.sanitizeProposedNarrativeField('voice', 'stole_the_harbor_seal', { m, settings: s }).ok, false);
    // Optional checkHidden hook
    assert.equal(NH.sanitizeNarrativeText('custom_flag', { m, settings: s, checkHidden: (_m, t) => t.includes('custom_flag') }).blocked, true);

    // H2 & T1: single-word secret splits, split premise, split sk-, api_key (no double ')'), cap-straddling (cap = 180)
    for (const split of [
        'Zeph<think>x</think>ira',
        'Zeph<thinking>x</thinking>ira',
        'Zeph<!-- x -->ira',
        'Zeph<filter="other">x</filter>ira',
        'a'.repeat(173) + ' Zeph<thinking>x</thinking>ira',
        'a'.repeat(173) + ' Zeph<!-- x -->ira',
        'a'.repeat(173) + ' Zeph<filter="other">x</filter>ira',
        'a'.repeat(165) + ' Ghost<br>is really Bob',
    ]) {
        const r = NH.sanitizeNarrativeText(split, { m, settings: s, cap: 180, isPublic: true });
        assert.equal(r.blocked, true, `expected secret-leak block: ${split.slice(-40)}`);
        assert.equal(r.reason, 'secret-leak');
    }
    const straddlePrem = NH.sanitizeNarrativeText('a'.repeat(157) + 'COBALT_VAULT_<think>x</think>PREMISE_771', { m, settings: s, cap: 180, isPublic: true });
    assert.equal(straddlePrem.blocked, true);
    assert.equal(straddlePrem.reason, 'arc-premise');
    const straddleBearer = NH.sanitizeNarrativeText('a'.repeat(164) + ' Bearer<br>AbCdEf1234567890', { m, settings: s, cap: 180, isPublic: true });
    assert.equal(straddleBearer.redacted, true);
    assert.ok(!straddleBearer.text.includes('AbCdEf12'));
    assert.ok(Array.from(straddleBearer.text).length <= 180);
    const splitSk = NH.sanitizeNarrativeText('uses sk-<think>x</think>abcdefghijkl123456', { m, settings: s, isPublic: true });
    assert.equal(splitSk.redacted, true);
    assert.ok(!splitSk.text.includes('abcdefghijkl'));
    const apiKeyRes = NH.sanitizeNarrativeText('api_key: secretval999', { m, settings: s, isPublic: true });
    assert.equal(apiKeyRes.text, 'api_key: (redacted)');
    assert.ok(!apiKeyRes.text.includes('))'));

    // M4 & L1: nested angle-tag reconstruction, BunnymoTags with stripTraitTags: false, kaomoji, brackets
    const tagBreak = NH.sanitizeNarrativeText(
        'ok <phone<x> pov="alice"> <system<x> a> <thi<x>nk > <DERE:<x>Kuudere> <BunnymoTags>Alice: <DERE:X></BunnymoTags> >_< <o_o> [CALLBACK:p1] [POV: Bob]',
        { m, settings: s, stripTraitTags: false, stripAngleTags: true, neutralizeBrackets: true },
    );
    for (const bad of ['<phone', '<system', '<think', '<thi', '<DERE', 'Alice:', '<o_o>', '[CALLBACK:', '[POV:']) {
        assert.ok(!tagBreak.text.includes(bad), `leaked ${bad} in ${tagBreak.text}`);
    }
    assert.ok(tagBreak.text.includes('>_<') && tagBreak.text.includes('(CALLBACK:p1)') && tagBreak.text.includes('(POV: Bob)'), `got: ${tagBreak.text}`);
    const thinkBreak = NH.sanitizeNarrativeText('ok <think<x> >secret</think> after', { m, settings: s, stripTraitTags: false, stripAngleTags: true });
    assert.equal(thinkBreak.text, 'ok after');
    assert.equal(NH.sanitizeNarrativeText('ok <think<x> >secret', { m, settings: s }).text, 'ok');

    // M5: sanitizeProposedNarrativeField validates key before blank & neutralizes brackets on texting
    assert.deepEqual(NH.sanitizeProposedNarrativeField('__proto__', '   '), { ok: false, text: '', reason: 'invalid' });
    assert.deepEqual(NH.sanitizeProposedNarrativeField('toString', ''), { ok: false, text: '', reason: 'invalid' });
    assert.deepEqual(NH.sanitizeProposedNarrativeField('unknown', '  '), { ok: false, text: '', reason: 'invalid' });
    const propTxt = NH.sanitizeProposedNarrativeField('texting', 'hi [[PHONE:ALICE]] [CALLBACK:1] [POV: Bob] [SYSTEM: x]', { m, settings: s });
    assert.equal(propTxt.ok, true);
    assert.ok(!propTxt.text.includes('[') && !propTxt.text.includes(']'));
    assert.ok(propTxt.text.includes('(PHONE:ALICE)'));
    const propVoice = NH.sanitizeProposedNarrativeField('voice', 'calm [quiet]', { m, settings: s });
    assert.equal(propVoice.text, 'calm [quiet]');

    // Dual-scrub scrubNarrCreds when settingsOverride shadows accessToken
    IDX.rawSettings().ai.accessToken = 'raw-shadowed-access-token-888';
    m.settingsOverride = { ai: { accessToken: 'override-token-111' } };
    m.cast.alice.narrative = { enabled: true, voice: 'Mentions raw-shadowed-access-token-888 softly' };
    m.currentPov = 'alice';
    IDX.updateInjection();
    assert.ok(!IDX.state.injectionText.includes('raw-shadowed-access-token-888'));
    m.settingsOverride = {};

    // M1: impersonate with empty personaId & knowersMayUse: true (plus external vs internal when non-knower present)
    m.cast.single.secret.knowersMayUse = true;
    m.cast.alice.narrative = { enabled: true, voice: 'Calls Zephira aloud', internalWorld: 'Thinks of Zephira privately' };
    m.cast.bob.narrative = fullNarrative('BOB');
    const impEmpty = NH.buildNarrativeInjection(m, s, { activePov: 'bob', personaId: '', mode: 'impersonate', present: [] });
    assert.equal(impEmpty.povId, '');
    assert.equal(impEmpty.text, '');
    const impSpace = NH.buildNarrativeInjection(m, s, { activePov: 'bob', personaId: '   ', mode: 'impersonate', present: [] });
    assert.equal(impSpace.text, '');
    const impSec = NH.buildNarrativeInjection(m, s, { activePov: 'alice', personaId: 'alice', mode: 'impersonate', present: [] });
    assert.ok(!impSec.text.includes('Zephira'));
    IDX.updateInjection({ mode: 'impersonate' });
    assert.ok(!IDX.state.injectionText.includes('Zephira'));
    const aloneSec = NH.buildNarrativeInjection(m, s, { activePov: 'alice', mode: 'normal', present: ['alice'] });
    assert.ok(aloneSec.text.includes('Calls Zephira aloud') && aloneSec.text.includes('Thinks of Zephira privately'));
    const withBob = NH.buildNarrativeInjection(m, s, { activePov: 'alice', mode: 'normal', present: ['alice', 'bob'] });
    assert.ok(!withBob.text.includes('Calls Zephira aloud'), 'external voice must not expose secret name to non-knower');
    assert.ok(withBob.text.includes('Thinks of Zephira privately'));
    s.web.secrets = false;
    assert.ok(!NH.buildNarrativeInjection(m, s, { activePov: 'alice', mode: 'normal', present: [] }).text.includes('Zephira'));
    s.web.secrets = true;

    // T4: maxPresent: 0, includePov/includePresent: false, tiered: false, activePov pending/revHid/revOk
    m.cast.alice.narrative = fullNarrative('ALICE');
    s.narrator.povHandoff.maxPresent = 0;
    assert.deepEqual(NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob'] }).presentIds, []);
    s.narrator.povHandoff.maxPresent = 4;
    s.narrator.povHandoff.includePov = false;
    const noPov = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob'] });
    assert.equal(noPov.povId, '');
    assert.deepEqual(noPov.presentIds, ['bob']);
    s.narrator.povHandoff.includePov = true;
    s.narrator.povHandoff.includePresent = false;
    assert.deepEqual(NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: ['bob'] }).presentIds, []);
    s.narrator.povHandoff.includePresent = true;
    s.narrator.tiered = false;
    s.narrator.povHandoff.tier = 'static';
    IDX.updateInjection();
    assert.ok(prompts.get('phone_sim').text.includes('ALICE_PROSE'));
    assert.equal(IDX.contextDashboard().find(r => r.key === 'narrative').depth, 1);
    s.narrator.tiered = true;
    s.narrator.povHandoff.tier = 'now';

    m.cast.pend = { id: 'pend', name: 'Pend', kind: 'character', pending: true, narrative: fullNarrative('PEND') };
    m.cast.revHid = { id: 'revHid', name: 'RevHid', kind: 'mystery', mystery: { revealed: true, hideFromMe: true }, narrative: fullNarrative('RH') };
    m.cast.revOk = { id: 'revOk', name: 'RevOk', kind: 'mystery', mystery: { revealed: true, hideFromMe: false }, narrative: fullNarrative('RO') };
    for (const badPov of ['pend', 'revHid', 'revOk']) {
        assert.equal(NH.buildNarrativeInjection(m, s, { activePov: badPov, present: [] }).text, '', badPov);
    }

    // L4: empty POV with secret name does not bump redacted/omitted; all-blocked safeDisplayName returns exact reason
    m.cast.carol.name = 'Vespera Dawn';
    delete m.cast.carol.narrative;
    const emptySecPov = NH.buildNarrativeInjection(m, s, { activePov: 'carol', present: [] });
    assert.equal(emptySecPov.redacted, 0);
    assert.deepEqual(emptySecPov.omitted, []);
    m.cast['COBALT_VAULT_PREMISE_771'] = { id: 'COBALT_VAULT_PREMISE_771', name: 'COBALT_VAULT_PREMISE_771', kind: 'character', narrative: { enabled: true, voice: 'Calm' } };
    const premNm = NH.buildNarrativeInjection(m, s, { activePov: '', present: ['COBALT_VAULT_PREMISE_771'] });
    assert.ok(premNm.omitted.some(x => x.field === 'name' && x.reason === 'arc-premise'));
    m.cast['sk-1234567890abcdef'] = { id: 'sk-1234567890abcdef', name: 'sk-1234567890abcdef', kind: 'character', narrative: { enabled: true, voice: 'Calm' } };
    const credNm = NH.buildNarrativeInjection(m, s, { activePov: '', present: ['sk-1234567890abcdef'] });
    assert.ok(credNm.omitted.some(x => x.field === 'name' && x.reason === 'credential'));
    m.cast['<tag>'] = { id: '<tag>', name: '<tag>', kind: 'character', narrative: { enabled: true, voice: 'Calm' } };
    const empNm = NH.buildNarrativeInjection(m, s, { activePov: '', present: ['<tag>'] });
    assert.ok(empNm.omitted.some(x => x.field === 'name' && x.reason === 'empty'));

    // T4 & N2: maxTokens: 80 with 60-emoji name (present-only) & fitPovSection reclaims freed space
    s.narrator.povHandoff.maxTokens = 80;
    m.cast.emo = { id: 'emo', name: '🎭'.repeat(60), kind: 'character', narrative: { enabled: true, voice: '🌊'.repeat(120) } };
    const emoPres = NH.buildNarrativeInjection(m, s, { activePov: '', present: ['emo'] });
    assert.ok(emoPres.tokens <= 80 && !hasLoneSurrogate(emoPres.text));
    assert.equal(emoPres.truncated, true);
    m.cast.alice.narrative = {
        enabled: true,
        proseStyle: 'P'.repeat(200),
        voice: 'V'.repeat(200),
        internalWorld: 'I'.repeat(200),
        blindSpots: 'B'.repeat(200),
        quirks: 'Q'.repeat(200),
    };
    const rec = NH.buildNarrativeInjection(m, s, { activePov: 'alice', present: [] });
    assert.ok(rec.tokens <= 80 && rec.truncated);
    const pLine = rec.text.split('\n').find(l => l.startsWith('- Prose style: '));
    assert.ok(pLine && pLine.length > '- Prose style: '.length + 48, `expected reclaimed space > 48, got ${pLine && pLine.length}`);

    // 1B L9 & FYI #3: contextDashboard & turnEstimate use normalized povHandoff; S() replaces non-plain povHandoff
    const raw = IDX.rawSettings();
    IDX.state.injection.narrative = 42;
    raw.narrator.povHandoff = null;
    const dNull = IDX.contextDashboard().find(r => r.key === 'narrative');
    assert.equal(dNull.on, true);
    assert.equal(dNull.budget.value, 320);
    assert.equal(dNull.tier, 'now');
    assert.ok(IDX.turnEstimate().inj >= 42);
    raw.narrator.povHandoff = { enabled: 'no', maxTokens: 10 };
    const dBad = IDX.contextDashboard().find(r => r.key === 'narrative');
    assert.equal(dBad.on, true);
    assert.equal(dBad.budget.value, 80);
    stCtx.extensionSettings = { phone_sim: { narrator: { povHandoff: null } } };
    assert.deepEqual(IDX.S().narrator.povHandoff, NH.DEFAULT_POV_HANDOFF);
});

/* ------------------------------------------------------------------ 10. Phone Comms & Caller Wiring Regressions */

test('P6D.1 [10]: phone comms (M2/M3/M6/M7/M8/L3/L6/N2/N3) & index.js caller wiring (1B H3/H4/M1-M4)', async () => {
    const { m, s } = resetEnv();
    m.cast.alice.texting = 'ALICE_TXT lowercase bursts';
    m.cast.alice.narrative = fullNarrative('ALICE');
    m.cast.bob.texting = 'BOB_TXT short crisp replies';
    m.cast.bob.narrative = fullNarrative('BOB');
    m.cast.carol.narrative = fullNarrative('CAROL');
    m.cast.carol.texting = 'CAROL_TXT polite';
    m.cast.alice.nick = { carol: 'BurnerBuddy' };
    s.narrator.povHandoff.phoneCommsMaxTokens = 600;
    const povOnly = ['PROSE', 'INNER', 'BLIND', 'SELF', 'LENS', 'QUIRKS'];

    // M7, L6, T5: channel downgrades, HARD_SKIP_KINDS override, mayPublish, viewer: 'public', independent toggles
    assert.equal(NH.resolveVoiceChannel('socialPost', { voiceChannel: 'personal' }), 'public');
    assert.equal(NH.resolveVoiceChannel('social', { voiceChannel: 'voicememo' }), 'public-audio');
    assert.equal(NH.resolveVoiceChannel('music', { voiceChannel: 'voicememo' }), 'public-audio');
    assert.equal(NH.resolveVoiceChannel('replies', { viewer: 'public', voiceChannel: 'personal' }), 'public');
    assert.equal(NH.resolveVoiceChannel('profiles', { voiceChannel: 'written' }), 'none');
    assert.equal(NH.resolveVoiceChannel('app-ai', { voiceChannel: 'written' }), 'none');
    assert.equal(NH.resolveVoiceChannel('suggest', { voiceChannel: 'audio' }), 'none');

    for (const r of [
        NH.buildPhoneCommsGuidance(m, s, { kind: 'socialPost', voiceChannel: 'personal', ids: ['alice'] }),
        NH.buildPhoneCommsGuidance(m, s, { kind: 'music', voiceChannel: 'voicememo', ids: ['alice'] }),
        NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', isPublic: true, noPsyche: false, ids: ['alice'] }),
        NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', viewer: 'public', ids: ['alice'] }),
        NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'personal', mayPublish: true, ids: ['alice'] }),
        NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'personal', noPsyche: true, ids: ['alice'] }),
    ]) {
        for (const k of povOnly) assert.ok(!r.text.includes(`ALICE_${k}`), `leaked ALICE_${k}`);
    }
    s.narrator.povHandoff.phoneCommsInner = false;
    const noInn = NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'personal', ids: ['alice'] });
    for (const k of povOnly) assert.ok(!noInn.text.includes(`ALICE_${k}`));
    s.narrator.povHandoff.phoneCommsInner = true;

    s.narrator.povHandoff.enabled = false;
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'] }).text.includes('ALICE_DEMEANOR'));
    s.narrator.povHandoff.enabled = true;
    s.narrator.povHandoff.phoneComms = false;
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'] }).text, '');
    s.narrator.povHandoff.phoneComms = true;

    // mayPublish uses public header & mentionedIds (never activeIds); non-array getMentionedIds guarded
    let fbCalls = 0;
    const mp = NH.buildPhoneCommsGuidance(m, s, {
        kind: 'events', mayPublish: true, user: 'Bob <think>Alice</think>',
        getMentionedIds: t => { assert.ok(!t.includes('Alice')); return ['bob']; },
        getFallbackIds: () => { fbCalls++; return ['alice']; },
    });
    assert.deepEqual(mp.ids, ['bob']);
    assert.ok(mp.text.includes('public/external only'));
    assert.equal(fbCalls, 0);
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'forum', isPublic: true, getMentionedIds: () => 'not-an-array' }).text, '');

    // M3: strict scoping & audience union / fail-closed
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', psycheOnly: true, psycheIds: [], ids: ['alice'] }).text, '');
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', isPublic: true, isolated: true, ids: [], psycheIds: ['alice'] }).text, '');
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: [] }).text, '');
    m.cast.carol.secret.knowersMayUse = true;
    m.cast.alice.narrative.internalWorld = 'ALICE_INNER trusts Vespera Dawn';
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'] }).text.includes('Vespera Dawn'));
    assert.ok(!NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'], voiceIds: ['alice', 'bob'] }).text.includes('Vespera Dawn'));
    assert.ok(!NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'], audience: ['alice', '__proto__'] }).text.includes('Vespera Dawn'));
    assert.ok(!NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['alice'], audience: ['alice', 123] }).text.includes('Vespera Dawn'));
    m.cast.alice.narrative = fullNarrative('ALICE');
    m.cast.carol.secret.knowersMayUse = false;

    // M6: appFillVoiceChannel
    assert.equal(NH.appFillVoiceChannel({ id: 'jobs', kind: 'board' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'jobs', kind: 'custom' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'x-1', kit: 'tracker', kind: 'kit:tracker' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'x-2', kind: 'kit:bookings' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'x-3', kind: 'kit:forum' }), 'public');
    assert.equal(NH.appFillVoiceChannel({ id: 'gallery', type: 'gallery' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'camera', type: 'camera' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'contacts', type: 'contacts' }), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'work', type: 'login' }, false), 'written');
    assert.equal(NH.appFillVoiceChannel({ id: 'work', type: 'login' }, true), 'public');
    assert.equal(NH.appFillVoiceChannel({ id: 'x-unknown', kind: 'mysteryapp' }, false), 'none');
    assert.equal(NH.appFillVoiceChannel({ id: 'x-unknown', kind: 'mysteryapp' }, true), 'none');

    // M8 & N3: scoped texting dedup & skip san on already-present texting
    m.cast.dana.texting = 'dry';
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: '- bob | texts: dry, sarcastic' }).text.includes('Txt voice: dry'));
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: 'Bob texts: dry humor' }).text.includes('Txt voice: dry'));
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: '- dana | texts: dry, sarcastic' }).text.includes('Txt voice: dry'));
    m.cast.dana.texting = 'all lowercase';
    assert.ok(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], system: 'all lowercase', user: 'she writes all lowercase' }).text.includes('Txt voice: all lowercase'));
    m.cast.dana.texting = 'abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz0123456789';
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: `- dana | texts: ${m.cast.dana.texting.slice(0, 60)}` }).text, '');
    m.cast.dana.texting = '🎭'.repeat(60) + ' tail text';
    assert.equal(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: `- dana | texts: ${m.cast.dana.texting.slice(0, 100)}` }).text, '');
    m.cast.dana.texting = 'Vespera Dawn';
    const already = NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana'], user: '- dana | texts: Vespera Dawn' });
    assert.equal(already.redacted, 0);
    assert.deepEqual(already.omitted, []);
    delete m.cast.dana.texting;

    // Empty char before bob does not consume phoneCommsMaxChars
    s.narrator.povHandoff.phoneCommsMaxChars = 1;
    assert.deepEqual(NH.buildPhoneCommsGuidance(m, s, { kind: 'replies', ids: ['dana', 'bob'] }).ids, ['bob']);
    s.narrator.povHandoff.phoneCommsMaxChars = 6;

    // L3 & N2: phoneCommsMaxTokens: 60 with inner-only & 60-emoji name (no 0-content label, no dup omitted, header reclaim)
    s.narrator.povHandoff.phoneCommsMaxTokens = 60;
    m.cast.pad = { id: 'pad', name: 'P', kind: 'character', narrative: { enabled: true, demeanor: 'x'.repeat(120) } };
    m.cast.inn = { id: 'inn', name: 'Alice', kind: 'character', narrative: { enabled: true, proseStyle: 'Long prose style text here', lens: 'Long lens text here' } };
    const innTight = NH.buildPhoneCommsGuidance(m, s, { kind: 'appfill', voiceChannel: 'personal', ids: ['pad', 'inn'] });
    assert.ok(innTight.tokens <= 60 && !hasLoneSurrogate(innTight.text));
    assert.ok(!innTight.text.includes('Prose style:…'));
    const innOmit = innTight.omitted.filter(x => x.id === 'inn');
    if (innOmit.some(x => x.field === '*')) assert.equal(innOmit.length, 1, 'no duplicate omitted after *');
    delete m.cast.pad;
    delete m.cast.inn;
    s.narrator.povHandoff.phoneCommsMaxTokens = 600;

    // 1B H3 / 1A M2: public mentionedIds does not correlate secret.names or private nicks
    s.autoPopout = false;
    IDX.setOptInApp('music', true, { scope: 'chat' });
    const seen = [];
    stCtx.generateRaw = async req => {
        seen.push(String(req.prompt || ''));
        return JSON.stringify({ items: [], phones: [], dms: {}, groups: [], apps: [], threads: [], script: '[bob] 10:02** Hi', answered: true, transcript: 'Hi', summary: 'Ok' });
    };
    const runSeen = async (label, fn) => {
        const before = seen.length;
        const res = await fn();
        assert.ok(seen.length > before, `expected AI call for ${label}`);
        return { res, prompt: seen.at(-1) };
    };
    stCtx.chat = [{ name: 'Narrator', mes: 'Vespera Dawn and BurnerBuddy walked past.', is_user: false, send_date: '1' }];
    const rMus = await runSeen('music', () => IDX.fillExtraApp('music', { pov: 'alice', hint: 'Vespera Dawn and BurnerBuddy <think>Bob</think>', manual: true, shared: true }));
    assert.ok(!rMus.prompt.includes('CAROL_'), 'music hint correlated secret/nick to Carol');
    assert.ok(!rMus.prompt.includes('BOB_'), 'hidden <think>Bob</think> leaked into music guidance');
    const rSoc = await runSeen('refreshSharedFeed', () => IDX.refreshSharedFeed('social', { manual: true, quiet: true }));
    assert.ok(!rSoc.prompt.includes('CAROL_'), 'refreshSharedFeed bypassed !secretOf(c)');
    // Place zcarol past refreshForum's 30-ID CHARACTER IDS slice so only secret/nick correlation could pull her in
    const padIds = [];
    for (let i = 0; i < 30; i++) { const pid = `fpad${i}`; padIds.push(pid); m.cast[pid] = { id: pid, name: `Pad${i}`, kind: 'character' }; }
    m.cast.zcarol = { id: 'zcarol', name: 'Zara', kind: 'character', texting: 'ZCAROL_TXT', narrative: fullNarrative('ZCAROL'), secret: { names: ['Zorvana Vale'], knownBy: [], revealed: false } };
    m.cast.alice.nick.zcarol = 'ZorvBuddy';
    m.publicFeeds.forum = [{ id: 'ft1', community: 'docks', title: 'Zorvana Vale and ZorvBuddy spotted' }];
    const rFor = await runSeen('refreshForum', () => IDX.refreshForum(null, { manual: true, quiet: true }));
    assert.ok(rFor.prompt.includes('Zorvana Vale') && rFor.prompt.includes('ZorvBuddy'));
    assert.ok(!rFor.prompt.includes('ZCAROL_'), 'refreshForum correlated secret/nick to zcarol');
    for (const pid of padIds) delete m.cast[pid];
    delete m.cast.zcarol;
    delete m.cast.alice.nick.zcarol;
    m.publicFeeds.forum = [];

    // 1B M4(d): refreshNews has noVoiceGuidance: true
    stCtx.chat = [{ name: 'Narrator', mes: 'Bob opened the dock.', is_user: false, send_date: '1' }];
    const rNews = await runSeen('refreshNews', () => IDX.refreshNews({ manual: true, quiet: true }));
    assert.ok(!rNews.prompt.includes('VOICE GUIDANCE'));

    // 1B M2: burner phoneSend/phoneCall block knowersMayUse: true secret name in recipient narrative
    m.cast.carol.secret = { names: ['Vespera Dawn'], knownBy: ['bob'], knowersMayUse: true, revealed: false };
    m.cast.bob.narrative = { enabled: true, voice: 'BOB_V mentions Vespera Dawn', demeanor: 'BOB_D steady', internalWorld: 'BOB_I knows Vespera Dawn' };
    const brn = PM.saveBurner(m, { ownerId: 'alice', handle: '@kestrel', number: '555-0199', channels: ['chats', 'phone'] }).burner;
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    assert.equal(await IDX.phoneSend('Ping', { burnerId: brn.id }), true);
    assert.ok(!seen.at(-1).includes('Vespera Dawn'), 'burner phoneSend leaked knowersMayUse secret');
    assert.equal(await IDX.phoneCall('bob', { burnerId: brn.id }), true);
    assert.ok(!seen.at(-1).includes('Vespera Dawn'), 'burner phoneCall leaked knowersMayUse secret');
    m.cast.bob.narrative = fullNarrative('BOB');
    m.cast.carol.secret.knowersMayUse = false;

    // 1B M3(b,c): fillApp jobs (no guidance), notes (personal), shared forum (public), kit forum/tracker
    for (const cid of Object.keys(m.cast)) {
        if (cid !== 'alice') {
            IDX.setAppInstalled('jobs', cid, false);
            IDX.setAppInstalled('notes', cid, false);
        }
        if (cid !== 'bob') IDX.setAppInstalled('forum', cid, false);
    }
    const fJobs = await runSeen('fillApp:jobs', () => IDX.fillApp('jobs', 'dock work', { manual: true }));
    assert.equal(fJobs.res, true);
    assert.ok(!fJobs.prompt.includes('VOICE GUIDANCE') && !fJobs.prompt.includes('ALICE_INNER'));
    const fNotes = await runSeen('fillApp:notes', () => IDX.fillApp('notes', 'diary', { manual: true }));
    assert.equal(fNotes.res, true);
    assert.ok(fNotes.prompt.includes('ALICE_PROSE') && fNotes.prompt.includes('ALICE_LENS'));
    const fForum = await runSeen('fillApp:forum', () => IDX.fillApp('forum', 'Bob starts a thread', { manual: true }));
    assert.equal(fForum.res, true);
    assert.ok(fForum.prompt.includes('BOB_DEMEANOR') && !fForum.prompt.includes('BOB_INNER'));
    IDX.saveAppProfile('x-kfor', { label: 'Club', kit: 'forum', kind: 'kit:forum', source: 'custom' });
    IDX.setAppInstalled('x-kfor', 'bob', true);
    const fKfor = await runSeen('fillApp:x-kfor', () => IDX.fillApp('x-kfor', 'Bob posts', { manual: true }));
    assert.equal(fKfor.res, true);
    assert.ok(fKfor.prompt.includes('BOB_DEMEANOR') && !fKfor.prompt.includes('BOB_INNER'));
    IDX.saveAppProfile('x-ktrk', { label: 'Vitals', kit: 'tracker', kind: 'kit:tracker', source: 'custom' });
    IDX.setAppInstalled('x-ktrk', 'bob', true);
    const fKtrk = await runSeen('fillApp:x-ktrk', () => IDX.fillApp('x-ktrk', 'Bob vitals', { manual: true }));
    assert.equal(fKtrk.res, true);
    assert.ok(!fKtrk.prompt.includes('VOICE GUIDANCE'));

    // 1B M4(b): generateForMessage extracts body Name: speakers (ignoring secret names)
    stCtx.chat.push({ name: 'Narrator', mes: '<phone pov="alice">\nBob: Meet at 6\nVespera Dawn: nope\n</phone>', is_user: false, send_date: '2' });
    const rGfm = await runSeen('generateForMessage', () => IDX.generateForMessage(stCtx.chat.length - 1, { force: true, quiet: true }));
    assert.ok(rGfm.prompt.includes('BOB_VOICE') && rGfm.prompt.includes('BOB_DEMEANOR'));
    assert.ok(!rGfm.prompt.includes('CAROL_VOICE'));

    // 1B M4(c): generateBacklog includes contact voiceIds
    const rBkl = await runSeen('generateBacklog', () => IDX.generateBacklog('alice', { force: true, manual: true }));
    assert.ok(rBkl.prompt.includes('BOB_DEMEANOR'));

    // 1B H4 & M4(a): fireEvent / sendOutreach / runRule / runOffscreenLife
    m.cast.ghost = {
        id: 'ghost', name: 'Ghost', kind: 'mystery', hasPhone: false,
        mystery: { revealed: false, linkedTo: 'bob', hints: 'subtle', hideFromMe: false },
        outreach: { enabled: true, channels: ['social'], target: 'pov', state: {} },
    };
    stCtx.chat = [{ name: 'Narrator', mes: 'Alice sits alone.', is_user: false, send_date: '3' }];
    m.scene = { pins: ['alice'], excludes: ['bob', 'ghost'] };
    m.currentPov = 'alice';
    s.web.rawSecrets = true;
    const rOutG = await runSeen('sendOutreach:ghost', () => IDX.sendOutreach('ghost', { manual: true, skipApprove: true, noBatch: true, noDevelopMystery: true }));
    assert.ok(!rOutG.prompt.includes('BOB_DEMEANOR') && !rOutG.prompt.includes('BOB_TXT') && !rOutG.prompt.includes('VOICE GUIDANCE'), 'mystery outreach leaked linkedTo voice');
    s.web.rawSecrets = false;

    // Non-off-scene public sendOutreach scopes strictly to sender (alice), not mentioned bob
    m.cast.alice.outreach = { enabled: true, channels: ['social'], target: 'pov', state: {} };
    const rOutA = await runSeen('sendOutreach:alice', () => IDX.sendOutreach('alice', { manual: true, skipApprove: true, noBatch: true, prompt: 'Mention Bob at the pier' }));
    assert.ok(rOutA.prompt.includes('ALICE_DEMEANOR') && !rOutA.prompt.includes('BOB_DEMEANOR'));

    // call-only, mixed dm+call, news-only, empty-privIds private event, runRule content
    const rECall = await runSeen('fireEvent:call', () => IDX.fireEvent({ id: 'e-call', name: 'Call', reach: 'private', targets: ['alice'], outputs: ['call'], state: {} }, { manual: true, noBatch: true, quiet: true }));
    assert.ok(rECall.prompt.includes('ALICE_VOICE') && !rECall.prompt.includes('Txt voice: ALICE_TXT'));
    const rEMix = await runSeen('fireEvent:mix', () => IDX.fireEvent({ id: 'e-mix', name: 'Mix', reach: 'private', targets: ['alice'], outputs: ['dm', 'call'], state: {} }, { manual: true, noBatch: true, quiet: true }));
    assert.ok(rEMix.prompt.includes('ALICE_VOICE') && rEMix.prompt.includes('ALICE_DEMEANOR'));
    const rENews = await runSeen('fireEvent:news', () => IDX.fireEvent({ id: 'e-news', name: 'News', reach: 'public', targets: [], outputs: ['news', 'alert'], state: {} }, { manual: true, noBatch: true, quiet: true }));
    assert.ok(!rENews.prompt.includes('VOICE GUIDANCE'));
    const rEPriv = await runSeen('fireEvent:priv0', () => IDX.fireEvent({ id: 'e-priv0', name: 'Priv0', reach: 'private', targets: [], outputs: ['dm'], state: {} }, { manual: true, noBatch: true, quiet: true }));
    assert.ok(rEPriv.prompt.includes('ALICE_DEMEANOR'));
    const contentRule = IDX.api.newRule({ id: 'r-cnt', name: 'Ads', then: { action: 'content' }, mode: 'surprise' });
    m.rules = [contentRule];
    const rRule = await runSeen('runRule:content', () => IDX.runRule(contentRule, { force: true, manual: true, noBatch: true, skipApprove: true }));
    assert.ok(!rRule.prompt.includes('VOICE GUIDANCE'));

    // offscreen-life suppresses inner cues because outputs include social (mayPublish: true)
    const rOff = await runSeen('runOffscreenLife', () => IDX.runOffscreenLife({ force: true, manual: true, ids: ['bob'] }));
    assert.ok(rOff.prompt.includes('BOB_DEMEANOR') && !rOff.prompt.includes('BOB_INNER'));

    // 1B M1: runCustomAction target-aware routing & DEFAULT_ACTIONS
    const rCaPost = await runSeen('action:post', () => IDX.runCustomAction(-1, 'alice', 'Alice posts', { target: 'post' }));
    assert.ok(rCaPost.prompt.includes('public/external only') && !rCaPost.prompt.includes('ALICE_INNER'));
    const rCaNews = await runSeen('action:news', () => IDX.runCustomAction(-1, 'alice', 'Big headline', { target: 'news' }));
    assert.ok(!rCaNews.prompt.includes('VOICE GUIDANCE'));
    const rCaCall = await runSeen('action:call', () => IDX.runCustomAction(-1, 'alice', 'Alice gets a call', { target: 'call' }));
    assert.ok(rCaCall.prompt.includes('ALICE_VOICE'));
    const rCaGen = await runSeen('action:generic', () => IDX.runCustomAction(-1, 'alice', 'Generic event'));
    assert.ok(rCaGen.prompt.includes('ALICE_VOICE') && rCaGen.prompt.includes('ALICE_DEMEANOR'));
    const rCa0 = await runSeen('action:0', () => IDX.runCustomAction(0, 'alice')); // Breaking news
    assert.ok(!rCa0.prompt.includes('VOICE GUIDANCE'));
    const rCa3 = await runSeen('action:3', () => IDX.runCustomAction(3, 'alice')); // Social drama
    assert.ok(rCa3.prompt.includes('public/external only') && !rCa3.prompt.includes('ALICE_INNER'));

    // Coordinator #2: AIP.runProposal sets noVoiceGuidance: true in base callOpts
    let propCallOpts = null;
    await AIP.runProposal({
        state: IDX.state, mem: () => m, S: () => s, ctx: () => stCtx,
        callPhoneAI: async (_p, _s, opts) => { propCallOpts = opts; return '{"ok":true}'; },
    }, {
        kind: 'testProp', callKind: 'actions', title: 'T', defaultSources: [],
        buildPrompt: () => ({ system: 'S', user: 'U' }),
        parse: () => ({ items: [] }),
        apply: async () => ({ ok: true, appliedCount: 0 }),
    });
    assert.equal(propCallOpts.noVoiceGuidance, true);
});

/* ------------------------------------------------------------------ 11. POV Header & Sync Regressions */

test('P6D.1 [11]: detectPovHeader (M10/M11/L7), reroll rollback (1B M5), manual POV (1B N4) & UNDO_FIELDS', async () => {
    const { m, s } = resetEnv();
    m.cast.alex = { id: 'alex', name: 'Alex Reed', kind: 'character' };
    m.cast.alex2 = { id: 'alex2', name: 'Alex Chen', kind: 'character' };
    m.cast.day = { id: 'day', name: 'Day', kind: 'character' };
    m.cast.lock = { id: 'lock', name: 'Lock', kind: 'character' };
    m.cast.notif = { id: 'notif', name: 'Notification', kind: 'character' };
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity' };
    m.cast.revHid = { id: 'revHid', name: 'RevHid', kind: 'mystery', mystery: { revealed: true, hideFromMe: true } };
    m.cast.revOk = { id: 'revOk', name: 'RevOk', kind: 'mystery', mystery: { revealed: true, hideFromMe: false } };
    m.cast.carol.name = 'Vespera Dawn'; // c.name === secret.names[0]

    assert.deepEqual(NH.detectPovHeader('**[Alice]**', []), []);
    const txt = [
        "**[Alice's POV]**   ",
        '**[Alice - POV]**',
        '**POV**: Bob',
        '**POV: alice_h**',
        '[POV: Day]',
        '[POV: Lock]',
        '**[Day]**',
        '**[Alex]**',
        '**[Chapter 1]**',
        '**[The End]**',
        '**[Notification]**',
        '**[RevHid]**',
        '**[RevOk]**',
        '**[Vespera]**',
        '**[__proto__]**',
        '**[toString]**',
        '    **[Alice]**',
        '\t**[Alice]**',
        '> **[Alice]**',
        '"**[Alice]**"',
        '- **[Alice]**',
        '* [Alice] *',
        'She said <!-- x --> **[Alice]**',
        'See ```x``` **[Alice]**',
        '~~~\n**[Alice]**\n~~~',
        '[[PHONE:ALICE]]',
        '[bob] 10:00** hi',
        '**[Bob]**',
        '',
        '**[Dana]**',
        '<thinking>\n<phone pov="alice">\n</thinking>',
        '**[Bob]**',
    ].join('\r\n');
    assert.deepEqual(NH.detectPovHeader(txt, m.cast), ['alice', 'alice', 'bob', 'alice', 'day', 'lock', 'dana', 'bob']);

    // M11: blank/invalid/<think>/<filter="notes"> <pov>
    assert.deepEqual(NH.extractMessagePovs('**[Bob]**', ['   '], m.cast, s), ['bob']);
    assert.deepEqual(NH.extractMessagePovs('**[Bob]**', ['Nobody'], m.cast, s), ['bob']);
    assert.deepEqual(NH.extractMessagePovs('**[Bob]**', ['__proto__'], m.cast, s), ['bob']);
    assert.deepEqual(NH.extractMessagePovs('**[Bob]**', ['DockCorp'], m.cast, s), ['bob']);
    assert.deepEqual(NH.extractMessagePovs('No header', ['Nobody'], m.cast, s), ['Nobody']);

    m.cast.bob.narrative = fullNarrative('BOB');
    m.cast.dana.narrative = fullNarrative('DANA');
    IDX.state.inflight = null;
    stCtx.chat = [
        { name: 'Alice', mes: '**[Alice]**\nUser msg', is_user: true },
        { name: 'Sys', mes: '**[Dana]**\nSys msg', is_system: true },
        { name: 'Narr', mes: '<think><pov>Alice</pov></think>\n<filter="notes">KEEP_NOTE<pov>Alice</pov></filter>\n**[Bob]**\nHi.', is_user: false },
    ];
    IDX.onReceived(1); // is_system ignored
    assert.ok(!m.currentPov);
    IDX.onReceived(2); // styleChanged && !state.inflight refreshes injection
    assert.equal(m.currentPov, 'bob');
    assert.equal(m.povFromMesId, 2);
    assert.ok(m.narratorNotes.some(n => n.text.includes('KEEP_NOTE')));
    assert.ok(IDX.state.injectionText.includes('BOB_PROSE'));

    // Edit message 2 to Dana
    stCtx.chat[2] = { name: 'Narr', mes: '**[Dana]**\nEdited.', is_user: false };
    IDX.watcherRollback(2, 'edit');
    assert.equal(m.currentPov, 'dana');

    // is_user header ignored on rollback
    stCtx.chat[2] = { name: 'Narr', mes: 'Plain.', is_user: false };
    IDX.watcherRollback(2, 'edit');
    assert.ok(!m.currentPov);

    // 1B M5: onBeforeGenerate('swipe') & ('regenerate') roll back POV synchronously before updateInjection
    stCtx.chat = [
        { name: 'Alice', mes: 'Start', is_user: true },
        { name: 'Narr', mes: '**[Dana]**\nTurn 1.', is_user: false },
        { name: 'Narr', mes: '**[Bob]**\nDiscarded.', is_user: false },
    ];
    IDX.onReceived(2);
    assert.equal(m.currentPov, 'bob');
    await IDX.onBeforeGenerate('swipe');
    assert.equal(m.currentPov, 'dana');
    assert.equal(m.povFromMesId, 1);
    assert.ok(IDX.state.injectionText.includes('DANA_PROSE') && !IDX.state.injectionText.includes('BOB_PROSE'));
    IDX.onReceived(2);
    assert.equal(m.currentPov, 'bob');
    await IDX.onBeforeGenerate('regenerate');
    assert.equal(m.currentPov, 'dana');
    assert.equal(m.povFromMesId, 1);
    assert.ok(IDX.state.injectionText.includes('DANA_PROSE') && !IDX.state.injectionText.includes('BOB_PROSE'));

    // 1B N4: unlocked manual setActivePov not overwritten when editing earlier message with header
    IDX.api.setActivePov('alice', { lock: false });
    assert.equal(m.povFromMesId, null);
    IDX.watcherRollback(1, 'edit');
    assert.equal(m.currentPov, 'alice');

    // UNDO_FIELDS restores povFromMesId
    m.currentPov = 'bob';
    m.povFromMesId = 7;
    IDX.api.updateNarrativeProfile('alice', { voice: 'Snap voice' }, { snapshot: true });
    m.currentPov = 'dana';
    m.povFromMesId = null;
    IDX.undoLast();
    assert.equal(m.currentPov, 'bob');
    assert.equal(m.povFromMesId, 7);

    // Header-only detection does not clobber active snoop session
    IDX.startSnoopSession({ viewerId: 'alice', targetId: 'bob', authorBypass: true });
    stCtx.chat.push({ name: 'Narr', mes: '**[Dana]**\nMeanwhile.', is_user: false });
    IDX.onReceived(stCtx.chat.length - 1);
    assert.equal(m.currentPov, 'dana');
    assert.equal(IDX.state.pop.pov, 'bob');
    assert.ok(PM.getSnoopSession(IDX.state));
});

/* ------------------------------------------------------------------ 12. BunnyMo, Lore Ranking & collectBunnyTagsWith Regressions */

test('P6D.1 [12]: integrations (M9/L6/N3), lore ranking (M6/M8/M10/L7) & collectBunnyTagsWith (H4/M12/L11)', async () => {
    // 1B L6 & N3: Name:\n header, defaultOwner __proto__, 13-key BAD_KEYS, HTML/URI tokens, STYLE/FORM, nested <think>, merge continue
    const pb = INT.parseBunnyBlocks(
        '<BunnymoTags>\n<ORPHAN:1>\nBob:\n<ROLE:Guard>\ntoString: <BAD:1>\nvalueOf: <BAD:2>\nhasOwnProperty: <BAD:3>\nAlice: <STYLE:Goth>, <FORM:Wolf>, <details open>, <template>, <textarea>, <marquee>, <base href="x">, <dialog>, <vbscript:x>, <sms:1>, <geo:1>, <magnet:x>, <style:low>\n</BunnymoTags>',
        {},
        { defaultOwner: '__proto__' },
    );
    assert.equal(pb.Bob, '<ROLE:Guard>');
    assert.equal(pb.Alice, '<STYLE:Goth>, <FORM:Wolf>');
    for (const bk of ['__proto__', 'toString', 'valueOf', 'hasOwnProperty']) {
        assert.equal(Object.prototype.hasOwnProperty.call(pb, bk), false, bk);
    }
    assert.equal(INT.extractEntryBunnyTags('<BunnymoTags>\nBob:\n<ROLE:Guard>\n</BunnymoTags>'), '');
    const nestedExt = INT.extractEntryBunnyTags('<think><think>a</think><BAD:1></think><OK:2> <STYLE:Sharp> <style><BAD:2></style>');
    assert.ok(nestedExt.includes('<OK:2>') && nestedExt.includes('<STYLE:Sharp>') && !nestedExt.includes('BAD:'));
    assert.equal(INT.mergeBunnyTags('<TRAIT:1>, <VERYLONG:123456789012345>, <OK:2>', '', { maxChars: 20 }), '<TRAIT:1>, <OK:2>');
    // Linear-time on many unclosed <BunnymoTags>
    const t0 = Date.now();
    assert.deepEqual(INT.findBunnyBlocks('<BunnymoTags>'.repeat(5000)), []);
    assert.ok(Date.now() - t0 < 1000);

    // slicePreservingBunnyTags edge cases
    assert.equal(AIP.slicePreservingBunnyTags('short', 50), 'short');
    assert.equal(AIP.slicePreservingBunnyTags('x'.repeat(50) + '<BunnymoTags><T:12345678901234567890></BunnymoTags>', 20).length, 20);
    const spSec = AIP.slicePreservingBunnyTags('HEAD ' + 'x'.repeat(80) + '\n<BunnymoTags><KEEP:1>, <SECRET:Nope></BunnymoTags>', 60, { allowSecrets: false });
    assert.ok(spSec.includes('<KEEP:1>') && !spSec.includes('Nope'));
    const spCmt = AIP.slicePreservingBunnyTags('HEAD ' + 'x'.repeat(80) + '<!-- <BunnymoTags><BAD:1></BunnymoTags> --><thinking><BunnymoTags><BAD:2></BunnymoTags></thinking>', 60);
    assert.ok(!spCmt.includes('BAD:'));

    // 1B M9: matchBunnyTagKeys ambiguity with hideFromMe/pending/mystery, secret.names, full token comparison, 1-word -> multi-word
    const cMap = {
        a1: { id: 'a1', name: 'Alex Reed', kind: 'character' },
        aHid: { id: 'aHid', name: 'Alex Chen', kind: 'character', hideFromMe: true },
        p1: { id: 'p1', name: 'Sam Park', kind: 'character' },
        pPend: { id: 'pPend', name: 'Sam Lee', kind: 'character', pending: true },
        d1: { id: 'd1', name: 'Dr. John Smith', kind: 'character' },
        v1: { id: 'v1', name: 'Nora van Der', kind: 'character' },
        m1: { id: 'm1', name: 'Mira', kind: 'character' },
        sec: { id: 'sec', name: 'Vespera Dawn', handle: 'v_pub', kind: 'character', secret: { names: ['Vespera Dawn'], revealed: false } },
    };
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.a1, { Alex: '<T:1>' }, { cast: cMap }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.p1, { Sam: '<T:1>' }, { cast: cMap }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.d1, { 'Dr. John Doe': '<T:1>' }, { cast: cMap }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.v1, { 'Nora van Berg': '<T:1>' }, { cast: cMap }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.m1, { 'Mira Vance': '<T:1>' }, { cast: cMap }), []);
    assert.deepEqual(INT.matchBunnyTagKeys(cMap.sec, { 'Vespera Dawn': '<T:1>', Vespera: '<T:2>' }, { cast: cMap }), []);
    assert.equal(INT.tagsFor(cMap.sec, { 'Vespera Dawn': '<T:1>', Vespera: '<T:2>' }), '');

    // 1B M6, M8, M10(d), L7: non-focus tags branch, short/ambiguous id, 15 memories vs rank-2 sheet, multi-cast/keysec, tagLoreSecret, throwing book
    const { m } = resetEnv();
    m.cast.cat = { id: 'cat', name: 'Catherine', kind: 'character' };
    m.cast.will = { id: 'will', name: 'William', kind: 'character' };
    m.cast.alex = { id: 'alex', name: 'Alex Reed', kind: 'character' };
    m.cast.alex2 = { id: 'alex2', name: 'Alex Chen', kind: 'character' };
    m.cast.hid = { id: 'hid', name: 'Veil', kind: 'character', hideFromMe: true };
    m.cast.alice.tags = '<thinking>secret note</thinking>, <OK:1>';
    stCtx.chatMetadata.world_info = 'RankBook';
    const rankEntries = {
        1: { uid: 1, comment: 'cat', content: 'STRAY_CAT_ENTRY' },
        2: { uid: 2, comment: 'alex', content: 'AMBIG_ALEX_ENTRY' },
        3: { uid: 3, comment: 'Harbor', content: 'Everyone is willing to walk.' },
        4: { uid: 4, comment: 'Alice & Bob', content: '<SHARED_BAD:1>' },
        5: { uid: 5, comment: 'Other', keysecondary: ['Alice'], content: '<KEYSEC_BAD:1>' },
        6: { uid: 6, comment: 'Alice Sheet', content: 'ALICE_PRIMARY_SHEET <ALICE_OK:1>' },
        7: { uid: 7, comment: 'Roster', content: '<BunnymoTags>\nVeil: <HID_BAD:1>\nDana: <SECRET:X>, <TWIST:Y>, <ARC:COBALT_VAULT_PREMISE_771>, <DANA_OK:1>\n</BunnymoTags>' },
        8: { uid: 8, comment: 'Bob Priv', content: '<BunnymoTags>Bob: <BOB_PRIV:1></BunnymoTags>' },
    };
    for (let i = 0; i < 15; i++) {
        const uid = 100 + i;
        rankEntries[uid] = { uid, comment: `Alice mem ${i}`, content: `MEM_${i}` };
        m.loreMap[`RankBook::${uid}`] = { knowers: ['public'], source: 'memories', charId: 'alice', chatId: m.chatId };
    }
    m.loreMap['RankBook::8'] = { knowers: ['alice'], source: 'world', charId: 'bob', chatId: m.chatId };
    const badBook = {};
    Object.defineProperty(badBook, 'entries', { get() { return { get x() { throw new Error('boom'); } }; } });
    stCtx.loadWorldInfo = async b => (b === 'RankBook' ? { entries: rankEntries } : (b === 'BadBook' ? badBook : null));

    const colCat = await IDX.collectProposalSources({ sources: ['lore'], selectedOnly: true, charId: 'cat', filterLoreByChar: true });
    assert.ok(!colCat.sources.find(r => r.id === 'lore').text.includes('STRAY_CAT_ENTRY'));
    const colAlex = await IDX.collectProposalSources({ sources: ['lore'], selectedOnly: true, charId: 'alex', filterLoreByChar: true });
    assert.ok(!colAlex.sources.find(r => r.id === 'lore').text.includes('AMBIG_ALEX_ENTRY'));
    const colWill = await IDX.collectProposalSources({ sources: ['lore'], selectedOnly: true, charId: 'will', filterLoreByChar: true });
    assert.ok(!colWill.sources.find(r => r.id === 'lore').text.includes('willing'));

    const colAlice = await IDX.collectProposalSources({ sources: ['lore', 'tags'], loreBooks: ['BadBook', 'RankBook'], selectedOnly: true, charId: 'alice', filterLoreByChar: true });
    const aLore = colAlice.sources.find(r => r.id === 'lore').text;
    assert.ok(aLore.includes('ALICE_PRIMARY_SHEET'), '15 memories must not crowd out rank-2 sheet');
    const aTagsRow = colAlice.sources.find(r => r.id === 'tags');
    assert.ok(aTagsRow.text.includes('<ALICE_OK:1>') && aTagsRow.text.includes('<OK:1>'));
    assert.ok(!aTagsRow.text.includes('SHARED_BAD') && !aTagsRow.text.includes('KEYSEC_BAD') && !aTagsRow.text.includes('secret note'));
    assert.equal(aTagsRow.containsSecret, false, 'tagLoreSecret must not fire for another character entry');

    // Non-focus tags branch filters spoilers, premises, hideFromMe
    const colAll = await IDX.collectProposalSources({ sources: ['tags'], selectedOnly: true });
    const allTxt = colAll.sources.find(r => r.id === 'tags').text;
    assert.ok(allTxt.includes('<DANA_OK:1>'));
    for (const bad of ['Veil', 'HID_BAD', 'SECRET:X', 'TWIST:Y', 'COBALT_VAULT_PREMISE_771']) {
        assert.ok(!allTxt.includes(bad), `non-focus leaked ${bad}`);
    }

    // 1A H4, M12, L11: collectBunnyTagsWith default gate, focusChar merge/secret/undefined-id, activeLore uid/empty-world dedup, chatEpoch abort
    m.ancestorChatIds = ['anc-1'];
    m.cast.mira = { id: 'mira_id', name: 'Mira Solis', kind: 'character' };
    m.cast.carol.name = 'Vespera Dawn';
    m.loreMap['Live::1'] = { knowers: ['__none__'], chatId: m.chatId };
    m.loreMap['Live::2'] = { knowers: ['public'], rolledBack: true, chatId: m.chatId };
    m.loreMap['Live::3'] = { knowers: ['public'], chatId: 'other-chat' };
    m.loreMap['Live::4'] = { knowers: ['public'], chatId: 'anc-1' };
    m.loreMap['Live::5'] = { knowers: ['public'], chatId: m.chatId }; // charId undefined
    m.loreMap['Live::6'] = { knowers: ['public'], charId: 'mira', chatId: m.chatId };
    IDX.state.activeLore = [
        { world: 'Live', uid: 1, content: '<BunnymoTags>Dana: <B1:1></BunnymoTags>' },
        { world: 'Live', uid: 2, content: '<BunnymoTags>Dana: <B2:1></BunnymoTags>' },
        { world: 'Live', uid: 3, content: '<BunnymoTags>Dana: <B3:1></BunnymoTags>' },
        { world: 'Live', uid: 4, content: '<BunnymoTags>Dana: <ANC:1></BunnymoTags>' },
        { world: 'Live', uid: 5, comment: 'Unrelated', content: '<UNDEF_BAD:1>' },
        { world: 'Live', uid: 6, comment: 'Linked', content: '<MIRA_EXT:1> <SECRET:DropMe>' },
        { world: 'RankBook', uid: 999, content: '<BunnymoTags>Mira: <MIRA_BASE:1></BunnymoTags>' },
        { world: '', comment: 'Anon', content: '<BunnymoTags>Dana: <ANON:1></BunnymoTags>' },
        { world: '', comment: 'Anon', content: '<BunnymoTags>Dana: <ANON:1></BunnymoTags>' },
    ];
    stCtx.loadWorldInfo = async () => ({ entries: {} });
    const bt = await IDX.bunnyTags({ books: ['RankBook'], focusChar: m.cast.mira, focusId: 'mira', stripHidden: true });
    assert.ok(bt.Dana.includes('<ANC:1>') && bt.Dana.includes('<ANON:1>'));
    assert.ok(!bt.Dana.includes('B1:') && !bt.Dana.includes('B2:') && !bt.Dana.includes('B3:'));
    assert.ok(bt.Mira.includes('<MIRA_BASE:1>') && bt.Mira.includes('<MIRA_EXT:1>') && !bt.Mira.includes('DropMe'));
    assert.equal(bt['Mira Solis'], undefined, 'should merge into existing Mira key, not shadow it');
    const btUndef = await IDX.bunnyTags({ books: [], focusChar: { name: 'Zoe' }, stripHidden: true });
    assert.equal(btUndef.Zoe, undefined, 'undefined lm.charId must not match undefined focusChar.id');
    const btSec = await IDX.bunnyTags({ books: [], focusChar: m.cast.carol, stripHidden: true });
    assert.equal(btSec['Vespera Dawn'], undefined);

    // attachBunnyTags respects gate & chatEpoch
    await IDX.attachBunnyTags();
    assert.ok(m.cast.dana.tags.includes('<ANC:1>') && !m.cast.dana.tags.includes('B1:'));
    stCtx.loadWorldInfo = async () => { IDX.state.chatEpoch++; return { entries: { 1: { uid: 1, content: '<BunnymoTags>Bob: <STALE:1></BunnymoTags>' } } }; };
    assert.deepEqual(Object.keys(await IDX.bunnyTags({ books: ['RankBook'] })), []);
    assert.equal(await IDX.attachBunnyTags(), 0);
});

/* ------------------------------------------------------------------ 13. AI Generators, narrativeMode & assistField Regressions */

test('P6D.1 [13]: narrativeMode, batch/pins/masking (1B L1-L3/M7/M10) & assistField (1A H3/L9, 1B L4)', async () => {
    const { m, s } = resetEnv();
    IDX.rawSettings().ai.accessToken = 'raw-gen-secret-token-777';
    m.settingsOverride = { ai: { accessToken: 'shadow-gen-111' } };
    m.cast.alice.tags = '<DERE:Kuudere>, <SECRET:DropTag>';
    m.cast.alice.bio = 'Knows COBALT_VAULT_<think>x</think>PREMISE_771 and raw-gen-secret-token-777';
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', texting: 'GHOST_TXT', mystery: { revealed: false, hideFromMe: true, truth: 'keeper_poisoned_mayor' } };
    m.cast.revHid = { id: 'revHid', name: 'RevHid', kind: 'mystery', texting: 'REVHID_TXT', mystery: { revealed: true, hideFromMe: true } };
    m.cast.unrev = { id: 'unrev', name: 'Cipher', kind: 'mystery', texting: 'CIPHER_TXT', mystery: { revealed: false, hideFromMe: false } };
    m.cast.hid = { id: 'hid', name: 'Veil', kind: 'character', hideFromMe: true, texting: 'VEIL_TXT' };
    m.cast.corp = { id: 'corp', name: 'DockCorp', kind: 'entity', texting: 'CORP_TXT' };
    m.cast.bob.narrative = { enabled: true, voice: 'Mentions keeper_poisoned_mayor', proseStyle: 'Clean raw-gen-secret-token-777' };
    m.cast.carol.name = 'Vespera Dawn';

    stCtx.chatMetadata.world_info = 'NarrBook';
    stCtx.loadWorldInfo = async () => ({
        entries: {
            1: { uid: 1, comment: 'Alice', content: 'A_HEAD ' + 'a'.repeat(1200) + ' A_MID' },
            2: { uid: 2, comment: 'Unrelated', content: 'U_HEAD ' + 'u'.repeat(1200) + ' U_MID' },
        },
    });

    // Standalone fields: ['texting'] with narrativeMode: true
    let lastReq = null;
    stCtx.generateRaw = async req => {
        lastReq = req;
        return JSON.stringify({ fields: { texting: 'hi <DERE:X> [[PHONE:ALICE]] raw-gen-secret-token-777 ' + 'z'.repeat(450) } });
    };
    const nmFill = await IDX.fillProfile('alice', { fields: ['texting'], narrativeMode: true });
    assert.ok(nmFill && nmFill.proposal.meta.hasNarrative && nmFill.proposal.meta.narrativeMode);
    assert.ok(String(lastReq.systemPrompt).includes('Keep the three voice registers sharply distinct'));
    assert.ok(String(lastReq.prompt).includes('A_MID'), 'loreEntryCap 2000 active');
    assert.ok(!String(lastReq.prompt).includes('DropTag'), '<SECRET:...> stripped from CURRENT VALUES.tags');
    assert.ok(!String(lastReq.prompt).includes('COBALT_VAULT_PREMISE_771'), 'split premise blocked in CURRENT VALUES');
    assert.ok(!String(lastReq.prompt).includes('keeper_poisoned_mayor'), 'distinctness cue blocked hidden mystery phrase');
    assert.ok(!String(lastReq.prompt).includes('raw-gen-secret-token-777'), 'rawSettings() scrubbed');
    assert.ok(Array.from(nmFill.fields.texting).length <= NH.TXT_VOICE_CAP);
    assert.ok(!nmFill.fields.texting.includes('<DERE') && !nmFill.fields.texting.includes('[') && !nmFill.fields.texting.includes('raw-gen-secret-token-777'));

    // api.applyProfile forwards narrativeMode & no-op clear returns 0 & kind -> entity deletes narrative
    assert.equal(IDX.applyProfile('dana', { texting: 'hey <DERE:X> [[PHONE:D]]' }, { narrativeMode: true }), 1);
    assert.equal(m.cast.dana.texting, 'hey (PHONE:D)');
    delete m.cast.dana.locked;
    const uBefore = IDX.state.undo.length;
    assert.equal(IDX.applyProfile('dana', { voice: '   ' }), 0);
    assert.equal(m.cast.dana.locked, undefined);
    assert.equal(IDX.state.undo.length, uBefore);
    m.cast.dana.narrative = { enabled: true, voice: 'Temp' };
    assert.equal(AIG.applyProfileFields(IDX.state.memory, m.cast.dana, { kind: 'entity' }), 1);
    assert.equal(m.cast.dana.narrative, undefined);
    m.cast.dana.kind = 'character';

    // bunnymo.enabled = false omits CURRENT VALUES.tags; sources: { tags: true } includes it
    s.integrations.bunnymo.enabled = false;
    await IDX.proposeProfileFill('alice', { fields: ['voice'] });
    assert.ok(!String(lastReq.prompt).includes('Kuudere'));
    await IDX.proposeProfileFill('alice', { fields: ['voice'], sources: { tags: true } });
    assert.ok(String(lastReq.prompt).includes('Kuudere'));
    s.integrations.bunnymo.enabled = true;

    // FYI #5 & 1B L2(e): texting masking & redactLog
    let aiCalls = 0;
    stCtx.generateRaw = async req => { aiCalls++; lastReq = req; return JSON.stringify({ fields: { texting: 'ok', role: 'scout' } }); };
    for (const hidId of ['hid', 'ghost', 'revHid']) {
        assert.equal((await IDX.proposeProfileFill(hidId, { fields: ['texting'] })).ok, false, hidId);
        assert.equal((await IDX.proposeProfileFill(hidId, { fields: ['texting', 'voice'] })).ok, false, hidId);
    }
    assert.equal((await IDX.proposeProfileFill('unrev', { fields: ['texting'], narrativeMode: true })).ok, false);
    assert.equal((await IDX.proposeProfileFill('unrev', { fields: ['texting', 'voice'] })).ok, false);
    assert.equal(aiCalls, 0);
    assert.equal((await IDX.proposeProfileFill('unrev', { fields: ['texting'] })).ok, true);
    assert.equal((await IDX.proposeProfileFill('corp', { fields: ['texting'] })).ok, true);
    assert.equal((await IDX.proposeProfileFill('hid', { fields: ['role'] })).ok, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, true, 'hideFromMe non-mystery sets redactLog');
    assert.ok(!String(lastReq.prompt).includes('VEIL_TXT'));

    // per-char batch: voice pinned leaves texting with narrativeMode: true, meta.omitted, masked warning names, respectPins/overwritePinned
    m.cast.alice.userSet = { 'narrative:voice': 1 };
    assert.equal((await IDX.proposeProfileFill('alice', { fields: ['voice'], respectPins: true })).ok, false);
    const pcReqs = [];
    stCtx.generateRaw = async req => {
        pcReqs.push(req);
        return JSON.stringify({ fields: { texting: 'yo <DERE:X> [POV: Bob]', voice: 'Mentions Vespera Dawn' } });
    };
    const pc = await IDX.proposeBatchProfiles({ ids: ['alice', 'carol', 'hid'], fields: ['texting', 'voice'], mode: 'per-char' });
    assert.equal(pc.ok, true);
    assert.ok(String(pcReqs[0].systemPrompt).includes('Keep the three voice registers sharply distinct'));
    assert.equal(pc.proposal.items.find(it => it.id === 'alice:texting').proposed, 'yo (POV: Bob)');
    assert.ok(Array.isArray(pc.proposal.meta.omitted) && pc.proposal.meta.omitted.some(x => x.charId === 'carol' && x.field === 'voice'));
    const wJoined = pc.proposal.warnings.join(' ');
    assert.ok(!wJoined.includes('Vespera Dawn') && !wJoined.includes('Veil'));
    stCtx.generateRaw = async () => JSON.stringify({ fields: { voice: 'Fresh voice' } });
    const pcOw = await IDX.proposeBatchProfiles({ ids: ['alice'], fields: ['voice'], mode: 'per-char', overwritePinned: true });
    assert.ok(pcOw.proposal.items.some(it => it.id === 'alice:voice'));

    // compact batch: pre-filters masked/hidden (redactLog stays false) & scopes loreEntryCap to matched entries
    stCtx.generateRaw = async req => { lastReq = req; return JSON.stringify({ profiles: { alice: { fields: { demeanor: 'Calm' } } } }); };
    const cmp = await IDX.proposeBatchProfiles({ ids: ['alice', 'ghost'], fields: ['demeanor'], mode: 'compact' });
    assert.equal(cmp.ok, true);
    assert.equal(IDX.state.promptLog.at(-1).redacted, false);
    assert.ok(String(lastReq.prompt).includes('A_MID') && !String(lastReq.prompt).includes('U_MID'));

    // assistField regressions (1A H3/L9, 1B L4)
    m.quests.push(ARCS.normalizeArc({ id: 'arc2', name: 'A2', premise: 'Vespera Dawn sank the bell', locked: true, hideFromMe: true, status: 'active' }));
    m.quests.push(ARCS.normalizeArc({ id: 'arc3', name: 'A3', premise: 'The mayor buried the bell', locked: true, hideFromMe: true, status: 'active' }));
    m.cast.alice.bio = 'The mayor buried\nthe bell';
    m.cast.alice.persona = { secrets: 'alice_private_secret_99' };
    m.cast.alice.rel = { bob: 'friend', ghost: 'accomplice', hid: 'handler' };
    IDX.rebuildEngine();
    IDX.state.memory.learn('alice', 'Vespera Dawn sank the bell.');
    IDX.state.memory.learn('alice', 'Saw <thinking>THINK_LEAK</thinking> <!-- CMT_LEAK --> a lantern.');
    IDX.state.memory.learn('alice', 'Knows alice_private_secret_99.');
    s.names.tellReal = true;
    const est = await IDX.assistField({ label: 'Voice', charId: 'alice', field: 'voice', estimateOnly: true });
    assert.ok(est && est.inputTokens > 0);
    const dry = await IDX.assistField({ label: 'Voice', charId: 'alice', field: 'voice', dryRun: true });
    assert.ok(dry && dry.inputTokens > 0);

    stCtx.generateRaw = async req => {
        lastReq = req;
        return JSON.stringify({ value: 'Mentions Vespera Dawn', options: [{ bad: 1 }, 'Safe fallback <DERE:X>'] });
    };
    const genVal = await IDX.assistField({
        label: 'Voice', mode: 'generate', charId: 'alice', field: 'voice',
        value: 'raw-gen-secret-token-777', picks: ['calm', 'brisk'],
    });
    assert.equal(genVal, 'Safe fallback');
    const ap = String(lastReq.prompt);
    assert.ok(ap.includes('MODE: merge') && ap.includes('Bob is their friend') && ap.includes('a lantern'));
    for (const bad of ['sank the bell', 'mayor buried', 'THINK_LEAK', 'CMT_LEAK', 'accomplice', 'handler', 'alice_private_secret_99', 'Vespera Dawn', 'raw-gen-secret-token-777']) {
        assert.ok(!ap.includes(bad), `assistField leaked ${bad}`);
    }
    assert.equal(IDX.state.promptLog.at(-1).redacted, true, 'dropped leak redacts promptLog');
    // Clean-input assistField: starts unredacted on clean output, flips to redacted when only output leaks
    stCtx.generateRaw = async () => JSON.stringify({ value: 'Steady and calm.' });
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'dana', field: 'voice' }), 'Steady and calm.');
    assert.equal(IDX.state.promptLog.at(-1).redacted, false);
    stCtx.generateRaw = async () => JSON.stringify({ value: 'Mentions Vespera Dawn', options: ['Crisp.'] });
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'dana', field: 'voice' }), 'Crisp.');
    assert.equal(IDX.state.promptLog.at(-1).redacted, true, 'clean-input dropped output leak redacts promptLog');

    // entity + texting allowed; BAD_KEYS blocked; bunnymo off skips tags; null host & array cast & chatEpoch abort
    stCtx.generateRaw = async req => { lastReq = req; return JSON.stringify({ value: 'Official notice.' }); };
    assert.equal(await IDX.assistField({ label: 'Txt', mode: 'generate', charId: 'corp', field: 'texting' }), 'Official notice.');
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'toString', field: 'voice' }), '');
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: '__proto__', field: 'voice' }), '');
    s.integrations.bunnymo.useInPrompts = false;
    await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'alice', field: 'voice' });
    assert.ok(!String(lastReq.prompt).includes('BUNNYMO TAGS'));
    s.integrations.bunnymo.useInPrompts = true;
    const nullHostCtx = await NH.buildAssistNarrativeContext(null, { charId: 'alice', field: 'voice', m, s });
    assert.equal(nullHostCtx.clean({}), '');
    m.cast.arr = [];
    assert.equal((await NH.buildAssistNarrativeContext(null, { charId: 'arr', field: 'texting', m, s })).blocked, true);
    delete m.cast.arr;
    const fakeAbortState = { chatEpoch: 1 };
    const abortedCtx = await NH.buildAssistNarrativeContext({
        proposeHost: () => ({
            state: fakeAbortState, mem: () => m, S: () => s, ctx: () => stCtx,
            bunnyTags: async () => { fakeAbortState.chatEpoch++; return {}; },
        }),
    }, { charId: 'dana', field: 'voice', m, s });
    assert.equal(abortedCtx.aborted, true);
    stCtx.loadWorldInfo = async () => { IDX.state.chatEpoch++; return { entries: {} }; };
    assert.equal(await IDX.assistField({ label: 'Voice', mode: 'generate', charId: 'alice', field: 'voice' }), '');
});

/* ------------------------------------------------------------------ 14. Memory, acceptCast & Series Carry Regressions */

test('P6D.1 [14]: upsertChar (M11), mergeChar pins (L8), acceptCast & series-carry (M12/T3)', async () => {
    const { m } = resetEnv();
    const M = IDX.state.memory;

    // upsertChar: entity, undefined ignored, null clears for user, non-plain ignored, AI sanitized & no enabled:false & respects pins
    M.upsertChar({ id: 'corp', name: 'Corp', kind: 'entity', narrative: { voice: 'Drop' } }, 'user');
    assert.equal(m.cast.corp.narrative, undefined);
    m.cast.corp.narrative = { enabled: true, voice: 'Drop' };
    PROF.normalizeProfile(m.cast.corp);
    assert.equal(m.cast.corp.narrative, undefined);

    m.cast.alice.narrative = { enabled: true, voice: 'Keep', demeanor: 'Old' };
    M.upsertChar({ id: 'alice', narrative: { voice: undefined, demeanor: 'Calm', enabled: 'false' } }, 'user');
    assert.deepEqual(m.cast.alice.narrative, { enabled: true, voice: 'Keep', demeanor: 'Calm' });
    M.upsertChar({ id: 'alice', narrative: new Date() }, 'user');
    assert.equal(m.cast.alice.narrative.voice, 'Keep');
    M.upsertChar({ id: 'alice', narrative: null }, 'user');
    assert.equal(m.cast.alice.narrative, undefined);

    m.cast.alice.userSet = { 'narrative:lens': 1 };
    M.upsertChar({ id: 'alice', narrative: { enabled: false, voice: 'Dry <DERE:X>', proseStyle: 'Vespera Dawn', lens: 'PinnedSkip' } }, 'ai');
    assert.deepEqual(m.cast.alice.narrative, { enabled: true, voice: 'Dry' });

    // applyWorldUpdates strips narrative from untrusted j.cast
    stCtx.generateRaw = async () => JSON.stringify({
        script: '[bob] 10:05** Hey',
        cast: [{ id: 'dana', name: 'Dana', narrative: { voice: 'UNTRUSTED_AI_VOICE' } }],
    });
    IDX.state.pop.pov = 'alice';
    IDX.state.pop.ckey = 'D:alice+bob';
    IDX.state.pop.fresh = 'WITH=bob';
    await IDX.phoneSend('Hi');
    assert.equal(m.cast.dana.narrative, undefined);

    // mergeChar pins: D's pin copied only when D filled a blank; entity strips narrative
    m.cast.alice.narrative = { enabled: true, voice: 'AliceV' };
    m.cast.alice.userSet = {};
    m.cast.dana.narrative = { enabled: true, voice: 'DanaV', demeanor: 'DanaD' };
    m.cast.dana.userSet = { 'narrative:voice': 1, 'narrative:demeanor': 1 };
    M.mergeChar('alice', 'dana');
    assert.equal(m.cast.alice.userSet['narrative:voice'], undefined);
    assert.equal(m.cast.alice.userSet['narrative:demeanor'], 1);
    m.cast.tmpDrop = { id: 'tmpDrop', name: 'TD', kind: 'character', narrative: { enabled: true, voice: 'DropV' }, userSet: { 'narrative:voice': 1, bio: 1 } };
    M.mergeChar('corp', 'tmpDrop');
    assert.equal(m.cast.corp.narrative, undefined);
    assert.equal(m.cast.corp.userSet && m.cast.corp.userSet['narrative:voice'], undefined);
    const rwM = MEM.emptyMemory('rw-ent');
    rwM.cast = {
        ent: { id: 'ent', name: 'Ent', kind: 'entity', narrative: { enabled: true, voice: 'Old' } },
        src: { id: 'src', name: 'Src', kind: 'character', narrative: { enabled: true, voice: 'New' } },
    };
    MEM.rewriteCharId(rwM, 'src', 'ent', { merge: true });
    assert.equal(rwM.cast.ent.narrative, undefined);

    // acceptCast refreshes injection
    m.cast.newb = { id: 'newb', name: 'Newb', kind: 'character', pending: true, narrative: { enabled: true, voice: 'NEWB_VOICE' } };
    m.scene = { pins: ['newb'], excludes: [] };
    IDX.updateInjection();
    assert.ok(!IDX.state.injectionText.includes('NEWB_VOICE'));
    IDX.acceptCast(['newb']);
    assert.ok(IDX.state.injectionText.includes('NEWB_VOICE'));

    // series-carry: <think>-split key straddling 360-char cap, scrubProse query params, hideFromMe, merge/overwrite, UID remap, povFromMesId
    m.cast.bob.narrative = {
        enabled: true,
        voice: 'a'.repeat(350) + ' sk-<think>x</think>1234567890abcdef',
        demeanor: 'https://x.test/?x-goog-api-key=secret<think>x</think>12345&openrouter-key=or<think>x</think>99999',
    };
    m.cast.hid = { id: 'hid', name: 'Veil', kind: 'character', hideFromMe: true, narrative: { enabled: true, voice: '  HID_V sk-<think>x</think>1234567890abcdef ' } };
    m.currentPov = 'bob';
    AM.ensureCastUids(m);
    const bobUid = m.cast.bob.uid;
    const snap = IDX.exportSeriesSnapshot({ bookTitle: 'B1', nextBookTitle: 'B2' });
    assert.ok(!snap.data.cast.cast.bob.narrative.voice.includes('sk-1234'));
    assert.ok(!snap.data.cast.cast.bob.narrative.demeanor.includes('secret') && !snap.data.cast.cast.bob.narrative.demeanor.includes('12345'));
    assert.ok(!snap.data.cast.cast.bob.narrative.demeanor.includes('or99999') && !snap.data.cast.cast.bob.narrative.demeanor.includes('99999'));
    // hideFromMe cast carries across books with normalized/scrubbed narrative, while inspectSeriesSnapshot masks it
    assert.equal(snap.data.cast.cast.hid.hideFromMe, true);
    assert.ok(snap.data.cast.cast.hid.narrative.voice.startsWith('HID_V') && !snap.data.cast.cast.hid.narrative.voice.includes('sk-1234'));
    const inspJson = JSON.stringify(IDX.inspectSeriesSnapshot(snap));
    assert.ok(!inspJson.includes('Veil') && !inspJson.includes('HID_V'));

    // replace deletes povFromMesId and keeps imported hideFromMe narrative masked
    resetEnv();
    IDX.state.memory.mem.currentPov = 'alice';
    IDX.state.memory.mem.povFromMesId = 9;
    assert.equal((await IDX.importSeriesSnapshot(snap, { mode: 'replace', confirmReplace: true })).ok, true);
    assert.equal(IDX.state.memory.mem.currentPov, 'bob');
    assert.equal(IDX.state.memory.mem.povFromMesId, undefined);
    assert.equal(IDX.state.memory.mem.cast.hid.hideFromMe, true);
    assert.equal(IDX.api.previewNarrativeHandoff('hid').masked, true);

    // merge overwriteMatches: false preserves existing narrative & povFromMesId; true overwrites + deletes povFromMesId + UID remap
    resetEnv();
    const m3 = IDX.state.memory.mem;
    m3.cast.robert = Object.assign({}, m3.cast.bob, { id: 'robert', uid: bobUid, narrative: { enabled: true, voice: 'LOCAL_BOB' } });
    delete m3.cast.bob;
    m3.currentPov = 'alice';
    m3.povFromMesId = 4;
    assert.equal((await IDX.importSeriesSnapshot(snap, { mode: 'merge', overwriteMatches: false })).ok, true);
    assert.equal(m3.cast.robert.narrative.voice, 'LOCAL_BOB');
    assert.equal(m3.currentPov, 'alice');
    assert.equal(m3.povFromMesId, 4);
    assert.equal((await IDX.importSeriesSnapshot(snap, { mode: 'merge', overwriteMatches: true })).ok, true);
    assert.notEqual(m3.cast.robert.narrative.voice, 'LOCAL_BOB');
    assert.equal(m3.currentPov, 'robert');
    assert.equal(m3.povFromMesId, undefined);

    // migrateImportedMemory strips entity narrative
    const mig = MEM.emptyMemory('mig');
    mig.cast = { ent: { id: 'ent', kind: 'entity', narrative: { voice: 'drop' } }, ok: { id: 'ok', kind: 'character', narrative: { voice: '  hi ' } } };
    IDX.migrateImportedMemory(mig, mig, { skipStateReset: true });
    assert.equal(mig.cast.ent.narrative, undefined);
    assert.deepEqual(mig.cast.ok.narrative, { enabled: true, voice: 'hi' });
});

/* ------------------------------------------------------------------ 15. api.* Parity, Guards, Draft Preview & Copy Regressions */

test('P6D.1 [15]: api.* export parity, updateNarrativeProfile, copyPersonaToNarrative, preview draft & setActivePov', () => {
    const { m, s } = resetEnv();

    // Full export parity (including NARRATIVE_VOICE_CONTRAST_GUIDE, defaultPovHandoff, personaIdNow)
    for (const k of [
        'NARRATIVE_HANDOFF', 'NARRATIVE_FIELDS', 'NARRATIVE_EXTERNAL_KEYS', 'NARRATIVE_POV_KEYS',
        'NARRATIVE_FIELD_KEYS', 'NARRATIVE_FIELD_CAPS', 'TXT_VOICE_CAP', 'TXT_VOICE_SPEC',
        'DEFAULT_POV_HANDOFF', 'defaultPovHandoff', 'POV_HANDOFF_LIMITS', 'POV_HANDOFF_TIERS',
        'VOICE_CHANNELS', 'NARRATIVE_FILL_DEFAULT_SOURCES', 'NARRATIVE_LORE_ENTRY_CAP',
        'NARRATIVE_VOICE_CONTRAST_GUIDE', 'NARRATIVE_FILL_FIELDS', 'ALL_FILL_FIELDS',
        'normalizeNarrativeProfile', 'normalizePovHandoffSettings', 'isNarrativeEligible',
        'isNarrativeMasked', 'countNarrativeFilled', 'detectPovHeader',
        'buildNarrativeInjection', 'buildPhoneCommsGuidance', 'previewNarrativeHandoff',
        'estimateNarrativeTokens', 'updateNarrativeProfile', 'copyPersonaToNarrative', 'setActivePov',
    ]) {
        assert.equal(IDX.api[k], IDX[k], `export mismatch on ${k}`);
    }
    assert.equal(IDX.api.personaIdNow(), 'alice');
    assert.equal(IDX.personaIdNow(), 'alice');

    // countNarrativeFilled: hidden-only texting & masked
    assert.equal(NH.countNarrativeFilled({ id: 'a', texting: '<think>x</think>' }).filled, 0);
    assert.equal(NH.countNarrativeFilled({ id: 'a', hideFromMe: true, texting: 'hi', narrative: { voice: 'v' } }).filled, 0);

    // updateNarrativeProfile: non-bool enabled, enabled-only doesn't lock, undefined ignored, null clears, rebuildEngine only on change, chatEpoch/chatId, snapshot label sanitized
    let rebuilds = 0;
    const snaps = [];
    const customApi = NH.createNarrativeApi(() => ({
        state: IDX.state, mem: () => m, S: () => s, personaIdNow: () => 'alice',
        scrub: (t, st) => AIP.scrubProseCredentials(t, st),
        snapshot: lbl => snaps.push(lbl),
        rebuildEngine: () => { rebuilds++; },
        saveMemory: () => {}, updateInjection: () => {},
    }));
    assert.equal(customApi.updateNarrativeProfile('toString', { voice: 'x' }).ok, false);
    assert.equal(customApi.updateNarrativeProfile('alice', { enabled: 'false' }).ok, false);
    assert.equal(customApi.updateNarrativeProfile('alice', { enabled: null }).ok, false);
    assert.equal(customApi.updateNarrativeProfile('alice', { enabled: false }).ok, true);
    assert.equal(m.cast.alice.locked, undefined, 'enabled-only must not set c.locked');
    assert.equal(customApi.updateNarrativeProfile('alice', { enabled: true, voice: 'Calm', texting: 'hi' }, { pin: false, lock: false }).ok, true);
    assert.equal(rebuilds, 1);
    assert.equal(m.cast.alice.locked, undefined);
    assert.equal(m.cast.alice.userSet, undefined);
    assert.equal(customApi.updateNarrativeProfile('alice', { texting: 'hi', voice: undefined }).ok, true);
    assert.equal(rebuilds, 1, 'unchanged texting must not rebuildEngine');
    assert.equal(m.cast.alice.narrative.voice, 'Calm', 'undefined must not clear voice');
    assert.equal(customApi.updateNarrativeProfile('alice', { voice: null, texting: null }).ok, true);
    assert.equal(m.cast.alice.narrative, undefined);
    assert.equal(m.cast.alice.texting, '');
    assert.equal(rebuilds, 2);
    assert.equal(customApi.updateNarrativeProfile('alice', { voice: 'Stale' }, { chatEpoch: IDX.state.chatEpoch - 1 }).aborted, true);
    assert.equal(customApi.updateNarrativeProfile('alice', { voice: 'Stale' }, { chatId: 'wrong' }).aborted, true);
    m.cast.carol.name = 'Vespera Dawn';
    customApi.updateNarrativeProfile('carol', { voice: 'Soft' }, { snapshot: true });
    assert.ok(snaps[0].includes('carol_h') && !snaps[0].includes('Vespera'));

    // copyPersonaToNarrative: no-op skips snapshot, overwrite defaults snapshot: true, spoilers/premises/creds, chatEpoch/chatId
    m.cast.bob.persona = { outer: 'Warm grin', inner: 'Wary' };
    m.cast.bob.narrative = { enabled: true, demeanor: 'Warm grin', internalWorld: 'Wary' };
    const u0 = IDX.state.undo.length;
    const cpProbe = IDX.api.copyPersonaToNarrative('bob', { overwrite: false, snapshot: true });
    assert.equal(cpProbe.changed, false);
    assert.deepEqual(cpProbe.warnings, []);
    assert.deepEqual(cpProbe.omitted, []);
    assert.equal(IDX.state.undo.length, u0, 'no-op probe must not snapshot');
    const cpNoop = IDX.api.copyPersonaToNarrative('bob', { overwrite: true });
    assert.equal(cpNoop.changed, false);
    assert.equal(IDX.state.undo.length, u0, 'identical overwrite must not snapshot');
    m.cast.bob.persona = { outer: 'New grin sk-1234567890abcdef', inner: 'Knows Vespera Dawn' };
    const cpOw = IDX.api.copyPersonaToNarrative('bob', { overwrite: true });
    assert.equal(cpOw.changed, true);
    assert.deepEqual(cpOw.copied, ['demeanor']);
    assert.ok(!m.cast.bob.narrative.demeanor.includes('sk-1234567890abcdef'));
    assert.equal(m.cast.bob.narrative.internalWorld, 'Wary');
    assert.ok(cpOw.omitted.some(x => x.field === 'internalWorld' && x.reason === 'secret-leak'));
    assert.equal(cpOw.warnings.length, 2);
    assert.equal(IDX.state.undo.length, u0 + 1);
    IDX.undoLast();
    assert.equal(m.cast.bob.narrative.demeanor, 'Warm grin');
    assert.equal(IDX.api.copyPersonaToNarrative('bob', { chatEpoch: -1 }).aborted, true);

    // previewNarrativeHandoff: pinned scrub, __proto__, draft (non-mutating), isPersona/personaId, excluded, revealed mystery, pending, disabled
    IDX.rawSettings().ai.accessToken = 'raw-prev-secret-555';
    m.settingsOverride = { ai: { accessToken: 'shadow-prev-111' } };
    m.cast.alice.narrative = { enabled: true, voice: 'Uses raw-prev-secret-555', demeanor: 'Calm' };
    const pvUndef = IDX.api.previewNarrativeHandoff('alice', { scrub: undefined, personaId: undefined, checkLeaks: () => [] });
    assert.ok(!pvUndef.pov.text.includes('raw-prev-secret-555'));
    assert.equal(pvUndef.isPersona, true);
    assert.equal(pvUndef.personaId, 'alice');
    assert.equal(pvUndef.povEligible, true);
    const pvProto = IDX.api.previewNarrativeHandoff('alice', JSON.parse('{"__proto__":{"x":1},"scrub":null}'));
    assert.ok(!pvProto.pov.text.includes('raw-prev-secret-555'));
    assert.equal(pvProto.isPersona, true);
    const pvDraft = IDX.api.previewNarrativeHandoff('alice', {
        draft: JSON.parse('{"voice":"DRAFT_VOICE raw-prev-secret-555","texting":"DRAFT_TXT","__proto__":{"p":1}}'),
    });
    assert.ok(pvDraft.pov.text.includes('DRAFT_VOICE') && !pvDraft.pov.text.includes('raw-prev-secret-555'));
    assert.ok(pvDraft.phoneText.text.includes('DRAFT_TXT'));
    assert.equal(m.cast.alice.narrative.voice, 'Uses raw-prev-secret-555', 'draft must not mutate cast');
    assert.equal(m.cast.alice.texting, '');
    assert.deepEqual(IDX.api.estimateNarrativeTokens('alice', { draft: { voice: 'DRAFT_VOICE raw-prev-secret-555', texting: 'DRAFT_TXT' } }), pvDraft.tokens);

    m.scene = { pins: [], excludes: ['alice'] };
    const pvEx = IDX.api.previewNarrativeHandoff('alice');
    assert.equal(pvEx.excluded, true);
    assert.equal(pvEx.present.text, '');
    assert.equal(pvEx.tokens.present, 0);

    m.cast.revOk = { id: 'revOk', name: 'RevOk', kind: 'mystery', mystery: { revealed: true, hideFromMe: false }, narrative: fullNarrative('RO') };
    const pvRev = IDX.api.previewNarrativeHandoff('revOk');
    assert.equal(pvRev.masked, false);
    assert.equal(pvRev.povEligible, false);
    assert.equal(pvRev.pov.text, '');
    assert.equal(pvRev.tokens.pov, 0);
    assert.ok(pvRev.tokens.present > 0);

    m.cast.pend = { id: 'pend', name: 'Pend', kind: 'character', pending: true, narrative: fullNarrative('P') };
    m.cast.hid = { id: 'hid', name: 'Hid', kind: 'character', hideFromMe: true };
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { revealed: false } };
    assert.equal(IDX.api.previewNarrativeHandoff('pend').pending, true);
    assert.equal(IDX.api.previewNarrativeHandoff('pend').povEligible, false);
    assert.equal(IDX.api.previewNarrativeHandoff('hid', { draft: { voice: 'x' } }).masked, true);

    // setActivePov: rejects invalid/masked/mystery, allows paused, clears povFromMesId & unlocks on clear without opts.lock
    for (const bad of ['pend', 'hid', 'ghost', 'revOk', '__proto__', 'toString']) {
        assert.equal(IDX.api.setActivePov(bad).ok, false, bad);
    }
    m.cast.dana.narrative = { enabled: false, voice: 'Paused' };
    m.povFromMesId = 5;
    assert.deepEqual(IDX.api.setActivePov('dana', { lock: true }), { ok: true, currentPov: 'dana', povLocked: true });
    assert.equal(m.povFromMesId, null);
    assert.deepEqual(IDX.api.setActivePov(null), { ok: true, currentPov: '', povLocked: false });
    assert.equal(IDX.api.previewNarrativeHandoff('dana').disabled, true);
});

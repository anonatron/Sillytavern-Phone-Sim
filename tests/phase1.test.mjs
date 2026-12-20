import test from 'node:test';
import assert from 'node:assert/strict';
import { installStMock } from './st-mock.mjs';

const mock = installStMock();
const { stCtx, prompts, toasts } = mock;

const EPI = await import('../src/epistemic.js');
const NAMES = await import('../src/names.js');
const WORLD = await import('../src/world.js');
const STYLE = await import('../src/style.js');
const STORY = await import('../src/story.js');
const WEB = await import('../src/web.js');
const CANON = await import('../src/canon.js');
const QUESTS = await import('../src/quests.js');
const MEM = await import('../src/memory.js');
const ENG = await import('../src/engine.js');
const UIP = await import('../src/ui-profiles.js');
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
    stCtx._chatId = 'chat-p1';
    stCtx.generateRaw = async () => '{}';
    stCtx.getWorldInfoNames = () => [];
    stCtx.loadWorldInfo = async () => null;
    stCtx.saveWorldInfo = async () => {};
    prompts.clear();
    toasts.length = 0;
    IDX.state.chatEpoch++;
    IDX.state.settingsScope = 'global';
    IDX.state.sceneCache = null;
    IDX.state.batch = null;
    IDX.state.spend = null;
    IDX.state.genMode = 'normal';
    IDX.state.inflight = null;
    IDX.state.inflightOffscreen = null;
    IDX.state.forceHandoff = null;
    IDX.state.forceOffscreen = null;
    IDX.state.offscreenShown = [];
    IDX.state.pop.pov = '';
    IDX.state.des = null;
    IDX.state.newsBusy = false;
    IDX.state.forumBusy = false;
    IDX.state.media.byKey = new Map();
    IDX.state.media.byId = new Map();
    IDX.state.media.items = [];
    IDX.state.media.store = { items: {}, files: {}, redirects: {} };
    const m = MEM.emptyMemory('chat-p1');
    m.chatId = 'chat-p1';
    m.cast.alice = { id: 'alice', name: 'Alice', handle: 'alice', kind: 'character', hasPhone: true };
    m.cast.bob = { id: 'bob', name: 'Bob', handle: 'bob', kind: 'character', hasPhone: true };
    m.cast.carol = { id: 'carol', name: 'Carol', handle: 'carol', kind: 'character', hasPhone: true };
    IDX.state.memory.mem = m;
    IDX.state.memory.chatId = 'chat-p1';
    IDX.state.memory.save = () => {};
    IDX.S();
    IDX.rebuildEngine();
    return m;
}

test('epistemic.js: stripHiddenText, wordMatch, resolveActivePov, scenePresence, epistemicView', () => {
    const raw = 'Before <think>secret plan</think> mid <filter="notes">hidden note</filter> <filter="notes"/> <phone pov="Alice" with="Bob">Alice: hi</phone> <phone pov="Carol">Carol: private</phone> <think>unclosed';
    assert.equal(EPI.stripHiddenText(raw, { stripPhone: true }).replace(/\s+/g, ' ').trim(), 'Before mid');
    const forAlice = EPI.stripHiddenText(raw, { phoneMode: 'tag', viewer: 'alice' });
    assert.ok(forAlice.includes('[phone (Alice): Alice: hi]'));
    assert.ok(!forAlice.includes('Carol: private'));
    assert.ok(!forAlice.includes('secret plan'));
    assert.ok(!forAlice.includes('hidden note'));
    assert.ok(!forAlice.includes('unclosed'));
    const forPub = EPI.stripHiddenText(raw + '\n```\n[[PHONE:ALICE]]\n[alice] hi\n```', { phoneMode: 'tag', viewer: 'public' });
    assert.ok(!forPub.includes('Alice: hi'));
    assert.ok(!forPub.includes('[[PHONE'));
    const unclosedNotes = EPI.stripHiddenText('Visible <filter="notes">trailing secret');
    assert.equal(unclosedNotes.trim(), 'Visible');

    assert.equal(EPI.wordMatch('Sam waved.', 'sam'), true);
    assert.equal(EPI.wordMatch('Samantha waved.', 'sam'), false);
    assert.equal(EPI.wordMatch('Lady  Vane arrived', 'lady vane'), true);

    const mem = {
        currentPov: 'alice',
        povLocked: false,
        cast: {
            alice: { id: 'alice', kind: 'character' },
            bob: { id: 'bob', kind: 'character' },
            corp: { id: 'corp', kind: 'entity' },
            crow: { id: 'crow', kind: 'mystery' },
        },
    };
    assert.equal(EPI.resolveActivePov({ mem, style: { perspective: 'group' }, groupSpeakerId: 'bob', personaId: 'alice' }), 'bob');
    mem.povLocked = true;
    assert.equal(EPI.resolveActivePov({ mem, style: { perspective: 'group' }, groupSpeakerId: 'bob', personaId: 'bob' }), 'alice');
    assert.equal(EPI.resolveActivePov({ mem, style: {}, personaId: 'bob', mode: 'impersonate' }), 'bob');
    assert.equal(EPI.resolveActivePov({ mem: { currentPov: 'crow', cast: mem.cast }, personaId: 'corp' }), '');

    const pres = EPI.scenePresence({
        ranked: [{ id: 'alice', spoke: true, mentions: 1, score: 3 }, { id: 'bob', mentions: 1, score: 0.5 }, { id: 'carol', mentions: 3, score: 2 }],
        activePov: 'alice',
    });
    assert.deepEqual(pres.present, ['alice', 'carol']);
    assert.deepEqual(pres.mentioned, ['bob']);

    const strictDes = EPI.scenePresence({
        ranked: [{ id: 'alice', spoke: true }, { id: 'carol', spoke: true }],
        desIds: ['bob'], activePov: 'alice', desStrict: true,
    });
    assert.deepEqual(strictDes.present, ['alice', 'bob']);
    assert.deepEqual(strictDes.mentioned, ['carol']);

    const vLim = EPI.epistemicView({ style: { narrator: 'limited', strictPov: true }, activePov: 'alice', present: ['alice', 'bob'], rawSecrets: true });
    assert.equal(vLim.canSee(['alice']), true);
    assert.equal(vLim.canSee(['bob']), false);
    assert.equal(vLim.canSee(['public']), true);
    assert.equal(vLim.canSee(['__none__']), false);
    assert.equal(vLim.canSee(['narrator']), false);
    assert.equal(vLim.allowInnerFor('alice'), true);
    assert.equal(vLim.allowInnerFor('bob'), false);

    const vImp = EPI.epistemicView({ style: { narrator: 'omniscient' }, activePov: 'alice', present: ['alice', 'bob'], mode: 'impersonate', rawSecrets: true });
    assert.equal(vImp.allowSecrets, false);
    assert.equal(vImp.allowRawSecrets, false);
    assert.equal(vImp.allowNarrator, false);
    assert.equal(vImp.canSee(['bob']), false);
});

test('epistemic.js: directives, knowledgeLedger (.with), detectSecretLeaks', () => {
    const c = { id: 'alice', name: 'Alice', persona: { secrets: 'Stole the crown jewels', secretBrief: 'Avoids museum topics.' } };
    assert.ok(EPI.secretDirective(c, { rawSecrets: false }).includes('Avoids museum topics.'));
    assert.ok(!EPI.secretDirective(c, { rawSecrets: false }).includes('crown jewels'));
    assert.ok(EPI.secretDirective(c, { rawSecrets: true, isPov: true }).includes('crown jewels'));
    assert.ok(!EPI.secretDirective({ id: 'bob', name: 'Bob', persona: { secrets: 'Arsonist' } }, { rawSecrets: false }).includes('Arsonist'));

    const myst = { id: 'crow', name: 'The Crow', kind: 'mystery', mystery: { linkedTo: 'bob', truth: 'Bob', motive: 'Revenge', nextHint: 'silver ring', hints: 'none' } };
    const mNone = EPI.mysteryDirective(myst, { rawSecrets: true, nameOf: id => id === 'bob' ? 'Bob' : id });
    assert.ok(!mNone.includes('Bob') && !mNone.includes('Revenge') && !mNone.includes('silver ring'));
    assert.ok(mNone.includes('ZERO clues'));

    const lt = EPI.lockedThreadDirective(['Letters :: sent by Bob', { label: 'Vault', premise: 'empty', brief: 'keep sealed' }], { rawSecrets: false });
    assert.ok(lt.includes('Letters') && !lt.includes('sent by Bob'));
    assert.ok(lt.includes('keep sealed') && !lt.includes('empty'));

    const ledger = EPI.knowledgeLedger({
        cast: {
            alice: { id: 'alice', name: 'Alice', knows: { carol: [{ text: 'left town', with: ['bob'] }] }, beliefs: [{ text: 'sky is green', wrong: true }], secret: { names: 'Elena Vance', knownBy: ['bob'] } },
            bob: { id: 'bob', name: 'Bob' },
            carol: { id: 'carol', name: 'Carol' },
        },
        minds: { alice: { facts: [{ text: 'got a text', mesId: 2 }] } },
        loreMap: { 'bk::1': { knowers: ['carol', '__none__'], source: 'memories', charId: 'carol' } },
    }, id => id.toUpperCase());
    assert.equal(ledger.byChar.bob.knows.length, 1);
    assert.equal(ledger.byChar.bob.knows[0].text, 'left town');
    assert.equal(ledger.byChar.bob.secretNames.length, 1);
    assert.equal(ledger.byChar.alice.facts.length, 1);
    assert.equal(ledger.byChar.carol.lore.length, 1);

    const cast = {
        alice: { id: 'alice', name: 'Nyx', handle: 'nyx', secret: { names: ['Elena Vance'], knownBy: ['bob'], knowersMayUse: true } },
        bob: { id: 'bob', name: 'Sam' },
        crow: { id: 'crow', name: 'The Crow', kind: 'mystery', mystery: { linkedTo: 'bob' } },
        unk: { id: 'unk', name: 'Unknown', kind: 'mystery', mystery: { linkedTo: 'bob' } },
    };
    assert.equal(EPI.detectSecretLeaks('Hi Elena!', cast, { audience: ['alice', 'bob'], isPublic: false }).length, 0);
    assert.equal(EPI.detectSecretLeaks('Hi Elena!', cast, { audience: ['alice', 'bob'], isPublic: true }).length, 1);
    assert.equal(EPI.detectSecretLeaks('Hi Elena!', cast, { audience: ['alice', 'carol'], isPublic: false }).length, 1);
    assert.equal(EPI.detectSecretLeaks('<think>Elena Vance</think> Hello Nyx.', cast, { isPublic: true }).length, 0);
    assert.equal(EPI.detectSecretLeaks('Sam is The Crow.', cast).some(x => x.kind === 'mystery-link'), true);
    assert.equal(EPI.detectSecretLeaks('Sam is the crown bearer.', cast).length, 0);
    assert.equal(EPI.detectSecretLeaks('Sam is unknown to the guards.', cast).length, 0);
});

test('names.js, world.js, style.js, story.js, web.js, canon.js', () => {
    const c = { id: 'nyx', name: 'Nyx Vance', handle: 'nyx', aliases: ['Shadow', 'Elena   Vance', 'Elena', 'Lady Vance'], secret: { names: 'Lady Elena Vance' } };
    assert.equal(NAMES.containsSecretName(c, 'Lady   Elena\nVance'), 'Lady Elena Vance');
    assert.equal(NAMES.containsSecretName(c, 'Nyx Vance'), ''); // public token excluded
    assert.equal(NAMES.containsSecretName(c, 'Lady'), ''); // honorific excluded
    assert.equal(NAMES.containsSecretName(c, 'Ask Elena later'), 'elena');
    assert.equal(NAMES.scrubAliases(c), true);
    assert.deepEqual(c.aliases, ['Shadow', 'Lady Vance']);

    const ws = WORLD.normalizeSheet({ sections: { offlimits: { text: 'Raw twist', brief: 'Keep quiet', hidden: false }, setting: { text: 'Rainy port' } } });
    assert.equal(ws.sections.offlimits.hidden, true);
    const wbPub = WORLD.worldBlock(ws, 'news', { includeHidden: false, rawHidden: true });
    assert.ok(wbPub.includes('Rainy port') && !wbPub.includes('Raw twist') && !wbPub.includes('Keep quiet'));
    const wbSafe = WORLD.worldBlock(ws, 'texts', { includeHidden: true, rawHidden: false });
    assert.ok(wbSafe.includes('Keep quiet') && !wbSafe.includes('Raw twist'));

    assert.ok(STYLE.styleGuidance({ ...STYLE.STYLE_DEFAULTS, perspective: 'thirdLimited', strictPov: true }).join(' ').includes('third person limited'));
    assert.equal(STYLE.psychologyOn({ ...STYLE.STYLE_DEFAULTS, narrator: 'limited' }, { web: { psychology: 'auto' } }), true);
    assert.equal(STYLE.psychologyOn({ ...STYLE.STYLE_DEFAULTS, narrator: 'limited' }, { web: { psychology: 'off' } }), false);
    assert.equal(STYLE.psychologyOn({ ...STYLE.STYLE_DEFAULTS, narrator: 'objective', plot: 'casual', world: 'concentrated' }, { web: { psychology: 'on' } }), true);
    assert.equal(STYLE.styleTier({ perspective: 'deep3rd', plot: 'novel', narrator: 'limited', world: 'concentrated' }), 'balanced');
    assert.equal(STYLE.styleTier({ perspective: 'deep3rd', plot: 'epic', narrator: 'limited', world: 'concentrated' }), 'max');
    assert.equal(STYLE.styleTier({ perspective: 'thirdLimited', plot: 'roleplay', narrator: 'limited', world: 'whimsical' }), 'light');

    const ranked = STORY.rankScene({
        messages: [
            { name: 'Alice', mes: 'Alice spoke to Alice. <think>Marcus is here</think> <phone pov="Bob">Bob: secret</phone> Elena walked by. Elena smiled.' },
        ],
        characters: [
            { id: 'alice', name: 'Alice' },
            { id: 'bob', name: 'Bob' },
            { id: 'nyx', name: 'Nyx', secret: { names: ['Elena Vance'] } },
        ],
        window: 4, topK: 5,
    });
    assert.ok(!ranked.candidates.some(x => /elena|vance|marcus/i.test(x)));
    assert.ok(!ranked.present.includes('bob'));

    const ho = STORY.selectHandoff([
        { id: 'q1', status: 'new', checked: true, knowers: ['alice'], chars: ['alice'], text: 'for alice' },
        { id: 'q2', status: 'new', checked: true, knowers: ['bob'], chars: ['bob'], text: 'for bob' },
        { id: 'q3', status: 'retract', checked: true, knowers: ['bob'], chars: ['bob'], text: 'undo bob' },
    ], ['alice'], 5, { canSee: k => k.includes('alice'), present: ['alice'], holdOffScene: true });
    assert.deepEqual(ho.chosen.map(x => x.id).sort(), ['q1', 'q3']);
    assert.deepEqual(ho.deferred.map(x => x.id), ['q2']);

    const wm = {
        cast: {
            alice: { id: 'alice', name: 'Alice', rel: { bob: 'partner' }, feel: { bob: { trust: 80, warmth: 70, tension: 10 } } },
            bob: { id: 'bob', name: 'Bob', rel: { alice: 'target' }, feel: { alice: { trust: 5, warmth: 5, tension: 95 } }, persona: { outer: 'calm smile' }, knows: { alice: [{ text: 'hidden betrayal' }, { text: 'shared clue', with: ['alice'] }] } },
        },
        threads: [],
    };
    const dh = WEB.dynamicsHint(wm, ['alice', 'bob'], id => wm.cast[id].name, 400, { pov: 'alice' });
    assert.ok(dh.includes('partner'));
    assert.ok(dh.includes('calm smile'));
    assert.ok(dh.includes('shared clue'));
    assert.ok(!dh.includes('hidden betrayal'));
    assert.ok(!dh.includes('target'));

    const cb = CANON.canonBlock(
        { cast: { ...wm.cast, crow: { id: 'crow', name: 'Crow', kind: 'mystery', rel: { alice: 'watcher' } } } },
        ['alice', 'bob', 'crow'],
        id => id,
        400,
        { log: [{ kind: 'know', a: 'bob', b: 'alice', value: 'secret-bob-fact' }, { kind: 'know', a: 'alice', b: 'bob', value: 'alice-fact' }] },
        e => e.value,
        { pov: 'alice', canSee: k => k.includes('alice') },
    );
    assert.ok(!cb.includes('secret-bob-fact'));
    assert.ok(!cb.includes('watcher'));
});

test('engine.js: IMG_BLOCKED, canSee, photoNever, publicBio, mystery exclusion, shop orders, public secret-name', () => {
    const story = {
        name: 'Test',
        photoNever: { blockedpic: ['alice'] },
        characters: [
            { id: 'alice', name: 'Alice', handle: 'alice', bio: 'Alice private bio', publicBio: 'Alice public', rel: {}, num: { bob: true } },
            { id: 'bob', name: 'Bob', handle: 'bob', bio: 'SECRET_BOB_BIO', publicBio: 'Baker', rel: { alice: 'SECRET_ONE_SIDED_REL' }, secret: { names: 'Victor Kaine' } },
            { id: 'crow', name: 'The Crow', handle: 'crow', kind: 'mystery', bio: 'SECRET_CROW' },
        ],
        apps: [
            { id: 'chats', label: 'Chats', type: 'chats' },
            { id: 'contacts', label: 'Contacts', type: 'contacts' },
            { id: 'social', label: 'Social', type: 'social' },
            { id: 'forum', label: 'Forum', type: 'forum' },
        ],
    };
    const eng = ENG.createEngine(story, {
        baseImgPath: 'http://127.0.0.1:8000/user/images/',
        images: { gatedimg: 'PhoneSim/gated.png' },
        find: (owner, need, tokens, viewer) => {
            if (need[1] === 'held') return ENG.IMG_BLOCKED;
            if (need[1] === 'onlybob' && viewer === 'alice') return ENG.IMG_BLOCKED;
            return '';
        },
        canSee: (k, viewer) => !(String(k).includes('gated') && viewer === 'alice'),
    });
    assert.equal(eng.photoUrl('held', 'alice', 'alice'), '');
    assert.equal(eng.photoUrl('gatedimg', 'alice', 'alice'), '');
    assert.ok(eng.photoUrl('gatedimg', 'bob', 'bob').includes('gated.png'));
    assert.equal(eng.photoUrl('blockedpic', 'alice', 'alice'), '');

    const th = eng.parseThread('[[PHONE:ALICE:WITH=bob]]\n[bob] 10:00** hi');
    const html = eng.renderPhone(th, {
        extraFeeds: {
            social: [{ by: 'Victor Kaine', text: 'hello world', img: 'blockedpic' }],
            forum: [{ community: 'town', title: 'Post', by: 'Victor Kaine', body: 'yo' }],
        },
        customApps: [{
            id: 'shop1', label: 'Shop', html: '<div></div>', js: '',
            data: { orders: [{ id: 'o1', by: 'alice', item: 'ALICE_TEA' }, { id: 'o2', by: 'bob', item: 'BOB_POISON' }] },
        }],
    });
    assert.ok(!html.includes('SECRET_BOB_BIO'));
    assert.ok(html.includes('Baker'));
    assert.ok(!html.includes('SECRET_ONE_SIDED_REL'));
    assert.ok(!html.includes('The Crow'));
    assert.ok(html.includes('ALICE_TEA'));
    assert.ok(!html.includes('BOB_POISON'));
    assert.ok(!html.includes('blockedpic'));
    // Unrevealed secret name "Victor Kaine" should not resolve to Bob's profile handle on the post
    assert.ok(html.includes('Victor Kaine'));
    // CUR_VIEWER reset after renderPhone
    assert.ok(eng.photoUrl('gatedimg', 'bob').includes('gated.png'));

    const internal = eng.expandInternal('[[INTERNAL:ALICE:TENSE]]\n[NOTE] [SOCIAL:blockedpic]\n[NOTE] thinking');
    assert.ok(internal && !internal.includes('blockedpic'));
});

test('index.js: pictureGate & pictureVisible fail-closed', () => {
    const m = resetSt();
    m.clock = { day: 0 };
    assert.equal(IDX.pictureGate({ id: 'p1', kind: 'ignore', owner: 'alice' }).ok, false);
    assert.equal(IDX.pictureGate({ id: 'p2', kind: 'photo', owner: 'alice', notBefore: 3 }).ok, false);
    m.clock.day = 3;
    assert.equal(IDX.pictureGate({ id: 'p2', kind: 'photo', owner: 'alice', notBefore: 3 }).ok, true);

    const evPic = { id: 'p3', kind: 'photo', owner: 'shared', eventId: 'ev-gala_1' };
    assert.equal(IDX.pictureGate(evPic, 'alice', 'ai').ok, false);
    assert.equal(IDX.pictureGate(evPic, 'alice', 'ai', { eventIds: ['other', 'EVGALA1'] }).ok, true);
    assert.equal(IDX.pictureGate({ id: 'p4', kind: 'photo', owner: 'alice', share: 'private' }, [], 'ai').ok, false);
    assert.equal(IDX.pictureGate({ id: 'p4', kind: 'photo', owner: 'alice', share: 'private' }, ['bob'], 'ai').ok, false);
    assert.equal(IDX.pictureGate({ id: 'p4', kind: 'photo', owner: 'alice', share: 'private' }, ['alice'], 'ai').ok, true);

    IDX.state.media.byId.set('secretpic', { id: 'secretpic', key: 'PhoneSim/secretpic.png', kind: 'photo', owner: 'bob' });
    m.rules = [{ id: 'r1', then: { action: 'photo', photo: 'secretpic', never: ['alice'] } }];
    assert.equal(IDX.pictureVisible('secretpic', 'alice'), false);
    assert.equal(IDX.pictureVisible('secretpic', 'bob'), true);
    assert.equal(IDX.pictureVisible('http://127.0.0.1:8000/user/images/PhoneSim_chat/alice__event__twist.png', 'alice'), false);
    assert.equal(IDX.pictureVisible('PhoneSim_chat/alice__photo__cat.png', 'alice'), true);
});

test('index.js: flushBatch partitions public/private/disjoint & defers onDone', async () => {
    const m = resetSt();
    const calls = [];
    let failCarol = true;
    stCtx.generateRaw = async req => {
        calls.push(req);
        if (failCarol && req.prompt.includes('CAROL_ONLY')) throw new Error('boom');
        return JSON.stringify({ summary: 'ok', phones: [], knowers: ['public'] });
    };
    const done = [];
    IDX.state.batch = [];
    await IDX.fireEvent({ id: 'e1', name: 'Pub1', reach: 'public', targets: [], prompt: 'PUB_ONE', state: {}, timing: {}, conditions: {} }, { quiet: true, onDone: () => done.push('e1') });
    await IDX.fireEvent({ id: 'e2', name: 'Pub2', reach: 'public', targets: [], prompt: 'PUB_TWO', state: {}, timing: {}, conditions: {} }, { quiet: true, onDone: () => done.push('e2') });
    await IDX.fireEvent({ id: 'e3', name: 'PrivA', reach: 'private', targets: ['alice'], prompt: 'ALICE_ONLY', state: {}, timing: {}, conditions: {} }, { quiet: true, onDone: () => done.push('e3') });
    await IDX.fireEvent({ id: 'e4', name: 'PrivC', reach: 'private', targets: ['carol'], prompt: 'CAROL_ONLY', state: {}, timing: {}, conditions: {} }, { quiet: true, onDone: () => done.push('e4') });
    assert.deepEqual(done, []); // deferred while batched

    const origErr = console.error; console.error = () => {};
    let count;
    try { count = await IDX.flushBatch(); } finally { console.error = origErr; }
    assert.equal(calls.length, 3); // (e1+e2), e3, e4
    assert.equal(count, 3);
    assert.deepEqual(done.sort(), ['e1', 'e2', 'e3']); // e4 failed -> onDone not called
    const privLog = m.eventLog.find(l => l.eventId === 'e3');
    assert.ok(privLog && !privLog.knowers.includes('public')); // clamped!
    assert.deepEqual(privLog.knowers, ['alice']);
});

test('index.js: callPhoneAI budgetGate after enrichment, tellReal=false on public, redacted mystery retry log', async () => {
    const m = resetSt();
    const s = IDX.S();
    assert.equal(s.names.tellReal, false);
    m.cast.alice.secret = { names: ['Elena Vance'], knownBy: [] };
    m.cast.alice.persona = { inner: 'X'.repeat(2400) };
    s.names.tellReal = true;

    const seen = [];
    stCtx.generateRaw = async req => { seen.push(req); return JSON.stringify({ items: [{ title: 'Headline', body: 'News' }] }); };
    stCtx.chat = [{ name: 'Alice', mes: 'Alice walked downtown.' }];
    await IDX.refreshNews({ quiet: true });
    assert.equal(seen.length, 1);
    assert.ok(!seen[0].prompt.includes('Elena Vance')); // public call suppresses tellReal

    // budgetGate counts enriched psycheSheet
    s.budget.perMessage = 1000;
    s.budget.overflow = 'defer';
    m.turn = 5;
    let called = false;
    stCtx.generateRaw = async () => { called = true; return '{"summary":"ok","phones":[]}'; };
    const ok = await IDX.fireEvent({ id: 'eb', name: 'Small', reach: 'private', targets: ['alice'], tokens: 100, prompt: 'hi', state: {} }, { quiet: true, noBatch: true });
    assert.equal(ok, false);
    assert.equal(called, false);
    const waited = (m.callLog || []).find(x => x.waited);
    assert.ok(waited && waited.est > 1000);

    // Redacted mystery retry log
    s.budget.perMessage = 0;
    m.cast.crow = { id: 'crow', name: 'The Crow', kind: 'mystery', mystery: { truth: 'Bob', decide: 'ai' } };
    let attempt = 0;
    stCtx.generateRaw = async () => (++attempt === 1 ? 'SUPER_SECRET_BOB_SPOILER not json' : '{"note":"planned"}');
    const warns = [];
    const origWarn = console.warn; console.warn = (...a) => warns.push(a.join(' '));
    try { await IDX.developMystery('crow', { quiet: true }); } finally { console.warn = origWarn; }
    assert.ok(warns.some(w => w.includes('[redacted]')));
    assert.ok(!warns.some(w => w.includes('SUPER_SECRET_BOB_SPOILER')));
});

test('index.js: phoneCall requireAll, absent responder isolation, psycheOnly', async () => {
    const m = resetSt();
    m.cast.alice.persona = { inner: 'ALICE_PRIVATE_INNER', secrets: 'ALICE_SECRET' };
    m.cast.carol.persona = { inner: 'CAROL_OWN_INNER' };
    m.currentPov = 'alice';
    stCtx.chat = [{ name: 'Alice', mes: 'Alice whispered LIVE_SCENE_SECRET to Bob. Bob nodded to Alice.' }];
    m.blocks = {
        'u:ab': { key: 'u:ab', kind: 'user', order: 1, script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 09:00** ALICE_BOB_ONLY_TEXT' },
        'u:ac': { key: 'u:ac', kind: 'user', order: 2, script: '[[PHONE:ALICE:WITH=carol]]\n[alice] 09:05** SHARED_AC_TEXT' },
    };
    IDX.state.pop.pov = 'alice';
    IDX.rebuildEngine();
    let reqSeen = null;
    stCtx.generateRaw = async req => { reqSeen = req; return JSON.stringify({ answered: true, transcript: 'Hello?' }); };
    await IDX.phoneCall('carol');
    assert.ok(reqSeen);
    assert.ok(!reqSeen.prompt.includes('LIVE_SCENE_SECRET'));
    assert.ok(!reqSeen.prompt.includes('ALICE_BOB_ONLY_TEXT'));
    assert.ok(reqSeen.prompt.includes('SHARED_AC_TEXT'));
    assert.ok(!reqSeen.prompt.includes('ALICE_PRIVATE_INNER'));
    assert.ok(reqSeen.prompt.includes('CAROL_OWN_INNER'));
});

test('index.js: tiered injection, impersonate suppression, onWorldInfoLoaded, mergedThread', async () => {
    const m = resetSt();
    const s = IDX.S();
    stCtx.name1 = 'Alice';
    m.currentPov = 'alice';
    m.cast.alice.persona = { secrets: 'RAW_ALICE_SECRET', secretBrief: 'SAFE_ALICE_BRIEF' };
    m.cast.bob.persona = { secrets: 'RAW_BOB_SECRET', secretBrief: 'SAFE_BOB_BRIEF' };
    m.notes = ['HIDDEN_CONTINUITY_NOTE'];
    m.blocks = {
        'u:1': { key: 'u:1', kind: 'user', order: 1, script: '[[PHONE:BOB:WITH=alice]]\n[bob] 10:00** hey\n[DRAFT:bob_secret_draft]\n[ALERT:Bank|"bob_secret_alert"]' },
        'u:2': { key: 'u:2', kind: 'user', order: 2, script: '[[PHONE:BOB:WITH=carol]]\n[bob] 10:01** BOB_CAROL_PRIVATE' },
    };
    stCtx.chat = [{ name: 'Alice', mes: 'Alice and Bob sat at the table. Bob looked at Alice.' }];
    IDX.rebuildEngine();
    IDX.updateInjection();
    assert.equal(prompts.get('phone_sim_static').depth, 6);
    assert.equal(prompts.get('phone_sim_world').depth, 4);
    assert.equal(prompts.get('phone_sim').depth, 1);
    assert.ok(prompts.get('phone_sim_world').text.includes('SAFE_ALICE_BRIEF'));
    assert.ok(!prompts.get('phone_sim_world').text.includes('RAW_ALICE_SECRET'));
    assert.ok(!prompts.get('phone_sim').text.includes('BOB_CAROL_PRIVATE'));
    assert.ok(!prompts.get('phone_sim').text.includes('HIDDEN_CONTINUITY_NOTE'));

    await IDX.onBeforeGenerate('impersonate', {}, false);
    assert.ok(!prompts.get('phone_sim_world').text.includes('SAFE_ALICE_BRIEF'));
    assert.ok(!prompts.get('phone_sim_world').text.includes('SAFE_BOB_BRIEF'));
    IDX.onReplyDone();
    assert.equal(IDX.state.genMode, 'normal');

    s.enabled = false;
    IDX.updateInjection();
    assert.equal(prompts.get('phone_sim_static').text, '');
    assert.equal(prompts.get('phone_sim_world').text, '');
    assert.equal(prompts.get('phone_sim').text, '');
    s.enabled = true;

    // onWorldInfoLoaded: branch chatId, memories gated to activePov, multi-owner bookOwners
    m.loreMap = {
        'memBook::1': { knowers: ['alice'], source: 'memories', charId: 'alice', chatId: 'chat-p1' },
        'memBook::2': { knowers: ['bob'], source: 'memories', charId: 'bob', chatId: 'chat-p1' },
        'memBook::3': { knowers: ['alice'], source: 'memories', charId: 'alice', chatId: 'other-branch' },
        'charBook::10': { knowers: ['alice'], source: 'characters', charId: 'alice' },
        'charBook::11': { knowers: ['bob'], source: 'characters', charId: 'bob' },
    };
    const lists = {
        globalLore: [
            { world: 'memBook', uid: 1, content: 'a-mem' },
            { world: 'memBook', uid: 2, content: 'b-mem' },
            { world: 'memBook', uid: 3, content: 'branch-mem' },
            { world: 'charBook', uid: 99, content: 'manual-shared-book' },
        ],
        characterLore: [], chatLore: [], personaLore: [],
    };
    await IDX.onWorldInfoLoaded(lists);
    assert.deepEqual(lists.globalLore.map(e => e.uid), [1, 99]); // alice's mem + manual entry kept (not overwritten by bob!)

    // mergedThread strips Bob's private DRAFT/ALERT when viewed by Alice
    const mt = IDX.mergedThread('alice', 'D:alice+bob');
    const mtJson = JSON.stringify(mt.th);
    assert.ok(!mtJson.includes('bob_secret_draft'));
    assert.ok(!mtJson.includes('bob_secret_alert'));
    assert.ok(mtJson.includes('hey'));
});

test('index.js: watcherRollback, lastHandoff clear, undoEvent minds/flags, compileSecretBrief, ui-profiles spoiler', async () => {
    const m = resetSt();
    const s = IDX.S();
    s.watcher.mode = 'off';
    const bookData = { entries: { 5: { uid: 5, disable: false }, 6: { uid: 6, disable: false } } };
    stCtx.loadWorldInfo = async () => bookData;
    let saved = 0;
    IDX.state.memory.save = () => { saved++; };

    m.watcher = { pending: [], log: [], lastMes: 1, since: 0, rejected: [], flags: [{ id: 'f1', mesId: 2, value: 'slip' }, { id: 'f0', mesId: null, value: 'keep-null' }] };
    m.memoryInbox = [{ id: 'mi1', mesId: 1 }, { id: 'mi2', mesId: 2 }];
    m.memoryLog = [{ who: 'alice', mesId: 1 }, { who: 'alice', mesId: 3 }];
    m.loreMap = {
        'mb::5': { knowers: ['alice'], source: 'memories', mesId: 2, chatId: 'chat-p1' },
        'mb::6': { knowers: ['alice'], source: 'memories', mesId: 2, chatId: 'other-chat' },
    };
    m.memCursor = 4;
    const q = QUESTS.newQuest({ name: 'Q', stages: [{ name: 'S0', brief: 'b0' }, { name: 'S1', brief: 'b1' }] });
    q.stage = 1; q.lastHintStage = 1; q.lastSeedTurn = 5;
    q.journal = [{ turn: 2, mesId: 1, text: 'old' }, { turn: 5, mesId: 2, text: 'new' }];
    q.stageHistory = [{ from: 0, to: 1, mesId: 2, at: 1 }];
    m.quests = [q];
    m.conflicts = [{ id: 'c1', mesId: 1 }, { id: 'c2', mesId: 2 }];
    IDX.state.memory.learn('alice', 'fact-old', 'src1', 1);
    IDX.state.memory.learn('alice', 'fact-new', 'src2', 2);

    IDX.watcherRollback(2, 'delete');
    await new Promise(r => setTimeout(r, 10));
    assert.ok(saved > 0);
    assert.deepEqual(m.watcher.flags.map(f => f.id), ['f0']);
    assert.deepEqual(m.memoryInbox.map(x => x.id), ['mi1']);
    assert.equal(m.memoryLog.length, 1);
    assert.deepEqual(m.loreMap['mb::5'].knowers, ['__none__']);
    assert.equal(bookData.entries[5].disable, true);
    assert.equal(bookData.entries[6].disable, false); // other branch untouched
    assert.equal(m.memCursor, 2);
    assert.equal(q.journal.length, 1);
    assert.equal(q.lastSeedTurn, 2);
    assert.equal(q.stage, 0);
    assert.equal(q.lastHintStage, 0);
    assert.deepEqual(m.conflicts.map(x => x.id), ['c1']);
    assert.deepEqual(m.minds.alice.facts.map(f => f.text), ['fact-old']);

    // lastHandoff cleared on empty reply
    m.lastHandoff = { ids: ['old'], at: 1 };
    IDX.state.inflight = [];
    IDX.onReplyDone();
    assert.equal(m.lastHandoff, null);

    // undoEvent removes learned minds & newly added flags (preserving pre-existing)
    m.flags = ['preexisting'];
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'secret note', phones: [], knowers: ['alice'] });
    await IDX.fireEvent({ id: 'evu', name: 'EvU', reach: 'private', targets: ['alice'], prompt: 'p', routine: true, state: {} }, { quiet: true, noBatch: true });
    const log = m.eventLog.find(l => l.eventId === 'evu');
    assert.ok(m.flags.includes('fired:evu'));
    assert.ok(m.minds.alice.facts.some(f => f.text.includes('secret note')));
    IDX.undoEvent(log.id);
    assert.deepEqual(m.flags, ['preexisting']);
    assert.ok(!m.minds.alice.facts.some(f => f.text.includes('secret note')));

    // compileSecretBrief
    m.cast.alice.persona = { secrets: 'Stole the key' };
    stCtx.generateRaw = async () => JSON.stringify({ brief: 'Checks pockets nervously near locked doors.' });
    const brief = await IDX.compileSecretBrief('alice');
    assert.equal(brief, 'Checks pockets nervously near locked doors.');
    assert.equal(m.cast.alice.persona.secretBrief, brief);

    // ui-profiles: hideFromMe wraps linkedTo in phx-spoiler and hides "linked (secret)"; memories visible when hasPhone=false
    m.cast.crow = { id: 'crow', name: 'The Crow', kind: 'mystery', hasPhone: false, mystery: { linkedTo: 'bob', hideFromMe: true } };
    const pHtml = UIP.profileSection(m.cast.crow, m, IDX.api);
    assert.ok(!pHtml.includes('linked (secret)'));
    const spoilerIdx = pHtml.indexOf('class="phx-spoiler"');
    const linkIdx = pHtml.indexOf('data-my="linkedTo"');
    assert.ok(spoilerIdx > 0 && linkIdx > spoilerIdx);
    m.cast.bob.hasPhone = false;
    assert.ok(UIP.profileSection(m.cast.bob, m, IDX.api).includes('data-mem="on"'));
});

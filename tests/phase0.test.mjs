import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { installStMock } from './st-mock.mjs';

const env = installStMock();
const { stCtx, windowObj, elements, prompts, toasts, setFetch } = env;

const AI = await import('../src/ai.js');
const CANON = await import('../src/canon.js');
const PROF = await import('../src/profiles.js');
const W = await import('../src/watcher.js');
const WEB = await import('../src/web.js');
const LORE = await import('../src/lore.js');
const WX = await import('../src/weather.js');
const INT = await import('../src/integrations.js');
const IMG = await import('../src/images.js');
const V = await import('../src/vault.js');
const MEDIA = await import('../src/media.js');
const MEM = await import('../src/memory.js');
const ENG = await import('../src/engine.js');
const KITS = await import('../src/appkits.js');
const RT = await import('../src/phone-runtime.js');
const STORY = await import('../src/story.js');
const IDX = await import('../index.js');

function resetSt() {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = {};
    stCtx.chat = [];
    stCtx._chatId = 'chat-a';
    stCtx._saves = 0;
    stCtx.callGenericPopup = async () => true;
    prompts.clear();
    toasts.length = 0;
    elements.clear();
    IDX.state.memory.mem = null;
    IDX.state.memory.file = null;
    IDX.state.memory.loadError = null;
    IDX.state.settingsScope = 'global';
    IDX.state.undo = [];
    IDX.state.pop = { pov: null, ckey: null, key: null, screen: null };
    IDX.state.popFrame = null;
    IDX.state.engine = null;
    IDX.state.sceneCache = null;
    IDX.state.scriptCache.clear();
    IDX.state.generating.clear();
    setFetch(async () => ({ ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() }));
}

test('ai.js: strips unclosed <think>, filters Gemini thoughts, sanitizes header key, passes signal, callVisionAI works', async () => {
    resetSt();
    assert.throws(() => AI.parseJsonLoose('<think>{"a":1}'), /JSON/i);
    assert.deepEqual(AI.parseJsonLoose('<think>ignore {"x":2}</think>{"ok":true}'), { ok: true });

    let seenSignal = null;
    const ctrl = new AbortController();
    stCtx.generateRaw = async opts => {
        seenSignal = opts.signal;
        return { candidates: [{ content: { parts: [{ text: 'secret thought', thought: true }, { text: 'hello' }] } }] };
    };
    const out = await AI.callPhoneAI({ system: 's', user: 'u' }, { ai: { source: 'main' } }, { signal: ctrl.signal });
    assert.equal(out.text, 'hello');
    assert.equal(seenSignal, ctrl.signal);

    // Unrecognized object returns empty text -> throws instead of "[object Object]"
    stCtx.generateRaw = async () => ({ weird: 123 });
    await assert.rejects(() => AI.callPhoneAI({ system: 's', user: 'u' }, { ai: { source: 'main' } }));

    let seenPayload = null;
    stCtx.ChatCompletionService.processRequest = async payload => {
        seenPayload = payload;
        return { choices: [{ message: { content: 'a cat' } }] };
    };
    const vis = await AI.callVisionAI('describe', 'AAAA', {
        ai: { source: 'custom' },
        vision: { source: 'custom', customUrl: 'https://example.com/v1/', customModel: 'm', customKey: 'sk-1\r\nX-Evil: 1"' },
    });
    assert.equal(vis.text, 'a cat');
    assert.ok(!/[\r\n]/.test(seenPayload.custom_include_headers));
    assert.equal(seenPayload.custom_include_headers, 'Authorization: "Bearer sk-1X-Evil: 1"');
});

test('canon.js: words, isMemoryEntry, excerptSpan, canonBlock direction', () => {
    assert.ok(CANON.words('the cat ran to an inn').includes('cat'));
    assert.ok(!CANON.words('the cat ran to an inn').includes('the'));
    assert.equal(CANON.isMemoryEntry('chat', { comment: 'Day 3 09:15: Maya remembers the fire', content: '' }), true);
    assert.equal(CANON.isMemoryEntry('chat', { comment: '2026-04-02: Sam remembers losing the key', content: '' }), true);
    assert.equal(CANON.isMemoryEntry('chat', { comment: 'Sam remembers losing the key as of Apr 2, 2026 09:15 (Day 3)', content: '' }), true);
    assert.equal(CANON.isMemoryEntry('chat', { comment: 'Maya profile', content: 'She lives downtown.' }), false);

    const long = 'A'.repeat(500) + ' Maya lost her badge in the subway. ' + 'B'.repeat(900);
    const sp = CANON.excerptSpan(long, ['Maya'], 200);
    assert.equal(sp.full, false);
    assert.equal(long.slice(sp.start, sp.end), sp.text);
    assert.ok(sp.text.includes('Maya'));

    const short = 'Maya knows Sam.';
    const sp2 = CANON.excerptSpan(short, ['Maya'], 200);
    assert.equal(sp2.full, true);
    assert.equal(sp2.text, short);

    const m = MEM.emptyMemory('c1');
    m.cast.maya = { id: 'maya', name: 'Maya', rel: { sam: 'mentor' } };
    m.cast.sam = { id: 'sam', name: 'Sam', rel: {} };
    const blk = CANON.canonBlock(m, ['maya', 'sam'], id => m.cast[id].name, 250);
    assert.match(blk, /Sam.*mentor/i);
    assert.doesNotMatch(blk, /Maya is mentor to Sam/i);
});

test('profiles.js: mirrorRel, read-only outreachDue, outreachTargets excludes linkedTo', () => {
    assert.equal(PROF.mirrorRel('mentor'), 'mentee');
    assert.equal(PROF.mirrorRel('friend'), 'friend');
    assert.equal(PROF.mirrorRel('constructor'), 'constructor');
    const c = { id: 'm1', kind: 'mystery', mystery: { linkedTo: 'sam' }, outreach: Object.assign(PROF.defaultOutreach(), { enabled: true, schedule: 'every', every: 2, perDay: 2, state: { day: 1, today: 2, lastTurn: 1, runs: 2 }, target: 'scene' }) };
    const before = JSON.stringify(c.outreach);
    const dueNext = PROF.outreachDue(c, { turn: 5, day: 2, clock: { day: 2, time: '12:00' }, text: '', scene: ['sam', 'maya'] }, () => false);
    assert.equal(dueNext.due, true);
    const dueSame = PROF.outreachDue(c, { turn: 5, day: 1, clock: { day: 1, time: '12:00' }, text: '', scene: ['sam', 'maya'] }, () => false);
    assert.equal(dueSame.due, false);
    assert.equal(JSON.stringify(c.outreach), before);
    const cast = { m1: c, sam: { id: 'sam', hasPhone: true }, maya: { id: 'maya', hasPhone: true } };
    const tg = PROF.outreachTargets(c, cast, { pov: 'maya', scene: ['sam', 'maya'] });
    assert.ok(!tg.includes('sam'));
    assert.ok(tg.includes('maya'));
});

test('watcher.js: changeKey, rejected healing, mystery ask, user thread close ask, undoEntry person', () => {
    const M = new MEM.PhoneMemory();
    M.mem = MEM.emptyMemory('c1');
    M.mem.watcher = { rejected: ['feel|a|b||[object object]', 'keep|a|b||x'] };
    const ws = W.watchState(M.mem);
    assert.deepEqual(ws.rejected, ['keep|a|b||x']);

    const k1 = W.changeKey({ kind: 'feel', a: 'a', b: 'b', value: { trust: 1, warmth: -1 }, mesId: 3 });
    const k2 = W.changeKey({ kind: 'feel', a: 'a', b: 'b', value: { warmth: -1, trust: 1 }, mesId: 3 });
    const k3 = W.changeKey({ kind: 'feel', a: 'a', b: 'b', value: { trust: 1, warmth: -1 }, mesId: 4 });
    assert.equal(k1, k2);
    assert.notEqual(k1, k3);
    assert.ok(!k1.includes('[object'));

    M.mem.cast.a = { id: 'a', name: 'Alice', kind: 'character' };
    M.mem.cast.b = { id: 'b', name: 'Bob', kind: 'character' };
    assert.equal(W.decide(M, { kind: 'detail', a: 'a', field: 'kind', value: 'mystery' }, 'auto'), 'ask');

    M.mem.threads = [{ id: 't1', a: 'a', b: 'b', text: 'owed a favor', open: true, by: 'you' }];
    assert.equal(W.decide(M, { kind: 'thread', action: 'close', a: 'a', b: 'b', value: 'owed a favor' }, 'auto'), 'ask');
    assert.equal(W.decide(M, { kind: 'thread', action: 'close', a: 'a', b: 'b', value: 'totally unrelated pizza' }, 'auto'), 'skip');

    const entry = W.applyChange(M, { kind: 'person', a: 'zoe', value: 'Zoe', mesId: 1 });
    assert.ok(M.mem.cast.zoe);
    W.undoEntry(M, entry.id);
    assert.equal(M.mem.cast.zoe, undefined);

    const dupEntry = W.applyChange(M, { kind: 'person', a: 'alicedup', value: 'AliceDup', mesId: 2 });
    assert.ok(M.mem.cast.alicedup);
    assert.equal(M.mergeChar('a', 'alicedup'), true);
    W.undoEntry(M, dupEntry.id);
    assert.ok(M.mem.cast.a);
});

test('web.js & lore.js: typeFamily, dynamicsHint budget, gateEntries narrator', () => {
    assert.notEqual(WEB.typeFamily('business partner'), 'love');
    assert.equal(WEB.typeFamily('ex-coworker'), 'work');
    assert.equal(WEB.typeFamily('ex-roommate'), 'friend');
    assert.equal(WEB.typeFamily('mentee'), WEB.typeFamily('mentor'));

    const m = MEM.emptyMemory('c1');
    m.cast.a = { id: 'a', name: 'Alice', rel: { b: 'friend' }, feel: { b: { trust: 80 } } };
    m.cast.b = { id: 'b', name: 'Bob', rel: { a: 'friend' } };
    m.threads = [{ id: 't1', a: 'a', b: 'b', text: 'X'.repeat(400), open: true }];
    const hint = WEB.dynamicsHint(m, ['a', 'b'], id => m.cast[id].name, 100);
    assert.ok(hint.length > 0 && hint.length <= 401);
    const hintSmall = WEB.dynamicsHint(m, ['a', 'b'], id => m.cast[id].name, 40);
    assert.ok(hintSmall.length > 0 && hintSmall.length <= 265, `len=${hintSmall.length}`);

    const list = [
        { world: 'W', uid: 1 },
        { world: 'W', uid: 2 },
        { world: 'W', uid: 3 },
    ];
    const knowers = { 1: ['narrator'], 2: ['__none__'], 3: ['alice'] };
    LORE.gateEntries([list], { managedBooks: new Set(['W']), knowersOf: (_w, u) => knowers[u], present: new Set(['alice']), allowNarrator: true });
    assert.deepEqual(list.map(x => x.uid), [1, 3]);
    LORE.gateEntries([list], { managedBooks: new Set(['W']), knowersOf: (_w, u) => knowers[u], present: new Set(['alice']), allowNarrator: false });
    assert.deepEqual(list.map(x => x.uid), [3]);
});

test('weather.js, integrations.js, images.js, story.js', () => {
    assert.equal(WX.parseIso('2025-02-29'), null);
    assert.ok(WX.parseIso('2024-02-29'));
    assert.equal(WX.parseIso('2026-13-01'), null);
    assert.equal(WX.parseCond('heavy hailstorm'), 'hail');
    const y = WX.yearFor('02-29', 'Thursday', 2025);
    assert.equal(WX.weekdayOf(`${y}-02-29`), 'Thursday');
    const w = { days: { '2026-03-14': { cond: 'sunny', hi: 60, lo: 0 }, '2026-03-15': { cond: 'rain', hi: 50, lo: 40 } } };
    const note0 = WX.weatherNote(w, '2026-03-14', 'F', 0);
    assert.ok(note0.includes('0°'));
    assert.ok(!/rain/i.test(note0));

    stCtx.chatMetadata = { dooms_tracker: { infoBox: { time: '12:05 a.m.' } } };
    assert.equal(INT.desTracker().time, '00:05');
    stCtx.chatMetadata = { dooms_tracker: { infoBox: { time: '3:30 p.m.' } } };
    assert.equal(INT.desTracker().time, '15:30');
    stCtx.chatMetadata = { dooms_tracker: { infoBox: { time: '25:99' } } };
    assert.equal(INT.desTracker().time, null);

    const slots = IMG.findSlots({
        threads: [{ owner: { id: 'a' }, messages: [
            { kind: 'social', social: { type: 'IMAGE', trigger: 'constructor' } },
            { kind: 'social', social: { type: 'IMAGE', trigger: 'already-here' } },
        ] }],
        feeds: { a: { gallery: [{ img: 'gal-pic' }] } },
        images: {},
        uses: { photos: true },
        exists: k => k === 'already-here',
    });
    const ids = slots.map(s => s.id);
    assert.ok(ids.includes('constructor'));
    assert.ok(ids.includes('gal-pic'));
    assert.ok(!ids.includes('already-here'));
    assert.ok(!/[|"\r\n]/.test(IMG.slashSafe('cat | /echo "hi"\nbye')));

    // selectHandoff with budget 0 must not return manual items via slice(-0)
    const ho = STORY.selectHandoff([{ id: 'q1', kind: 'manual', checked: true, at: 1 }], ['a'], 0);
    assert.deepEqual(ho.chosen, []);
    assert.equal(ho.deferred.length, 1);
});

test('vault.js: sha256Bytes matches node:crypto, safePath, isSafeChatId, rejects .svg', async () => {
    for (const len of [0, 3, 55, 56, 64, 4096]) {
        const buf = crypto.randomBytes(len);
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        const expected = crypto.createHash('sha256').update(buf).digest('hex');
        assert.equal(V.sha256Bytes(ab), expected, `len=${len}`);
    }
    assert.equal(V.isSafeChatId('story-abc123'), true);
    assert.equal(V.isSafeChatId('../evil'), false);
    assert.equal(V.isSafeChatId('a/b'), false);
    assert.equal(V.safePath('user/images/PhoneSim_library/a.png'), 'user/images/PhoneSim_library/a.png');
    assert.equal(V.safePath('user/images/PhoneSim_library/../other.png'), '');
    assert.equal(V.safePath('user/images/MyFolder/a.png'), '');
    await assert.rejects(() => V.uploadBlob(new Blob(['<svg/>'], { type: 'image/svg+xml' }), V.LIB_FOLDER, 'x', 'svg'));
});

test('media.js: null-proto SCHEMA_TYPES, parseSchema requires __ & scrubs hidden secret names, store isolation', async () => {
    assert.equal(Object.getPrototypeOf(MEDIA.SCHEMA_TYPES), null);
    assert.equal(MEDIA.SCHEMA_TYPES.constructor, undefined);
    const idx = MEDIA.nameIndex([{ id: 'maya', name: 'Maya', aliases: [], nicks: [], hidden: ['Vesper'] }]);
    assert.equal(MEDIA.parseSchema('photo_beach.png', idx), null);
    const parsed = MEDIA.parseSchema('PHOTO__vesper-rooftop.png', idx);
    assert.ok(parsed);
    assert.ok(!String(parsed.id || '').toLowerCase().includes('vesper'));

    resetSt();
    const disk = new Map();
    const legacyKey = V.keyOf(V.LIB_FOLDER, 'shared__legacy.png');
    const freshKey = V.keyOf(V.LIB_FOLDER, 'shared__fresh.png');
    disk.set(V.LIB_INDEX, { v: 2, items: { [legacyKey]: { desc: 'old', released: true, holders: [{ id: 'maya' }], notIn: ['chat-x'] }, [freshKey]: { desc: 'new' } } });
    let writes = 0;
    setFetch(async (url, init) => {
        if (String(url) === '/api/files/upload') {
            writes++;
            const body = JSON.parse(init.body);
            disk.set(body.name, JSON.parse(Buffer.from(body.data, 'base64').toString('utf8')));
            return { ok: true, status: 200 };
        }
        const mm = /\/user\/files\/([^?]+)/.exec(String(url));
        const name = mm ? decodeURIComponent(mm[1]) : '';
        if (!disk.has(name)) return { ok: false, status: 404 };
        const val = disk.get(name);
        return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(val)) };
    });
    const lib = new MEDIA.MediaLibrary();
    lib.chatId = 'chat-a';
    assert.equal(lib.circuitOf(V.keyOf(V.INBOX_FOLDER, 'drop.png')), 'inbox');
    await lib.saveStore();
    assert.equal(writes, 0, 'saveStore must be a no-op before loadStore completes');
    await lib.loadStore();
    assert.equal(lib.store.items[legacyKey].released, true);
    assert.deepEqual(lib.store.items[legacyKey].notIn, ['chat-x']);
    lib.store.items[freshKey].released = true;
    lib.store.items[freshKey].notIn = ['chat-a'];
    await lib.saveStore();
    const savedLib = disk.get(V.LIB_INDEX);
    assert.equal(savedLib.items[legacyKey].released, true);
    assert.deepEqual(savedLib.items[legacyKey].notIn, ['chat-x']);
    assert.equal(savedLib.items[freshKey].released, undefined);
    assert.deepEqual(savedLib.items[freshKey].notIn, ['chat-a']);
    assert.equal(disk.get(V.indexFile('chat-a')).items[freshKey].released, true);
});

test('memory.js: 404 vs 500/bad JSON, rekeyChar (common words & backlog), mergeChar, deleteChar, resetChar, setRelationship, unlearnFrom', async () => {
    resetSt();
    setFetch(async () => ({ ok: false, status: 404, text: async () => '' }));
    assert.equal(await MEM.loadMemoryFile('phonesim-x.json'), null);

    setFetch(async () => ({ ok: false, status: 500, text: async () => 'boom' }));
    await assert.rejects(() => MEM.loadMemoryFile('phonesim-x.json'), MEM.MemoryLoadError);

    setFetch(async () => ({ ok: true, status: 200, text: async () => '{bad json', json: async () => { throw new SyntaxError('bad'); } }));
    const M = new MEM.PhoneMemory();
    stCtx.chatMetadata = { phonesim: { file: 'phonesim-bad.json' } };
    await M.open();
    assert.ok(M.loadError);
    assert.equal(M.mem, null);
    assert.equal(M.file, null);

    // rekeyChar with common-word ID 'may' and secret.names + backlog
    M.mem = MEM.emptyMemory('c1');
    M.mem.cast.may = { id: 'may', name: 'Clara', bio: 'It may rain in May.', secret: { names: ['May'], knownBy: [] }, rel: { sam: 'friend' } };
    M.mem.cast.sam = { id: 'sam', name: 'Sam', rel: { may: 'friend' }, nick: { may: 'M' } };
    M.mem.backlog = {
        pairs: { 'may+sam': { daysAgo: 2, at: 10, lines: [{ by: 'may', text: 'I may be late', t: '09:00' }] } },
        groups: { CREW: { daysAgo: 3, at: 10, lines: [{ by: 'may', text: 'hi', t: '10:00' }] } },
    };
    M.mem.npcPromoteNo = ['may', 'sam'];
    M.mem.acts = [{ who: 'may', to: ['may', 'sam'], pov: 'may' }];
    M.mem.events = [{ id: 'ev1', conditions: { chars: ['may', 'sam'] }, triggers: [{ type: 'weatherChange', to: 'may' }, { type: 'phone', to: 'may' }] }];
    M.mem.rules = [{ id: 'r1', then: { sendTo: ['may', 'sam'] } }];
    const nid = M.rekeyChar('may', 'clara');
    assert.equal(nid, 'clara');
    assert.equal(M.mem.cast.clara.bio, 'It may rain in May.');
    assert.deepEqual(M.mem.cast.clara.secret.names, ['May']);
    assert.ok(M.mem.backlog.pairs['clara+sam']);
    assert.equal(M.mem.backlog.pairs['clara+sam'].lines[0].by, 'clara');
    assert.equal(M.mem.backlog.pairs['clara+sam'].lines[0].text, 'I may be late');
    assert.equal(M.mem.backlog.groups.CREW.lines[0].by, 'clara');
    assert.deepEqual(M.mem.npcPromoteNo, ['clara', 'sam']);
    assert.deepEqual(M.mem.acts[0].to, ['clara', 'sam']);
    assert.deepEqual(M.mem.events[0].conditions.chars, ['clara', 'sam']);
    assert.equal(M.mem.events[0].triggers[0].to, 'may');
    assert.equal(M.mem.events[0].triggers[1].to, 'clara');
    assert.deepEqual(M.mem.rules[0].then.sendTo, ['clara', 'sam']);
    const cleaned = MEM.sanitizeJsonObject(JSON.parse('{"__proto__":{"x":1},"constructor":2,"ok":{"prototype":3,"v":4}}'));
    assert.equal(Object.hasOwn(cleaned, '__proto__'), false);
    assert.equal(Object.hasOwn(cleaned, 'constructor'), false);
    assert.equal(Object.hasOwn(cleaned.ok, 'prototype'), false);
    assert.equal(cleaned.ok.v, 4);

    // setRelationship: mirrorRel, string "false" number, secret-name nick blocked
    M.setRelationship({ a: 'sam', b: 'clara', type: 'mentor', number: 'false', nickAforB: 'May' });
    assert.equal(M.mem.cast.clara.rel.sam, 'mentor');
    assert.equal(M.mem.cast.sam.rel.clara, 'mentee');
    assert.equal(M.mem.cast.sam.num.clara, false);
    assert.notEqual(M.mem.cast.sam.nick.clara, 'May');

    // mergeChar
    M.mem.cast.clara2 = { id: 'clara2', name: 'Clara Two', rel: {} };
    M.mem.backlog.pairs['clara2+sam'] = { daysAgo: 1, at: 20, lines: [{ by: 'clara2', text: 'newer', t: '11:00' }] };
    M.mem.backlog.pairs['clara+clara2'] = { daysAgo: 1, at: 5, lines: [] };
    assert.equal(M.mergeChar('clara', 'clara2'), true);
    assert.equal(M.mem.cast.clara2, undefined);
    assert.equal(M.mem.backlog.pairs['clara+sam'].lines[0].by, 'clara');
    assert.equal(M.mem.backlog.pairs['clara'], undefined);
    assert.equal(M.mem.backlog.pairs['clara+clara'], undefined);
    assert.equal(M.mem.backlog.pairs['clara+clara2'], undefined);

    // resetChar clears event/rule/u:*
    M.mem.blocks = {
        'u:1': { key: 'u:1', kind: 'event', pov: 'clara', script: '[[PHONE:CLARA]]' },
        'u:2': { key: 'u:2', kind: 'rule', pov: 'clara', script: '[[PHONE:CLARA]]' },
    };
    M.resetChar('clara', 'history');
    assert.equal(Object.keys(M.mem.blocks).length, 0);

    // learn / unlearnFrom / unlearnFromMes
    M.learn('clara', 'fact 1', 'ev1', 5);
    M.learn('clara', 'fact 2', 'ev2', 8);
    M.unlearnFrom('ev1');
    assert.equal(M.mem.minds.clara.facts.length, 1);
    M.unlearnFromMes(8);
    assert.equal(M.mem.minds.clara.facts.length, 0);

    // deleteChar sets ['__none__'] when last knower removed and cleans backlog.pairs
    M.mem.loreMap = { 'B::1': { knowers: ['clara'] } };
    M.deleteChar('clara', false);
    assert.deepEqual(M.mem.loreMap['B::1'].knowers, ['__none__']);
    assert.equal(M.mem.backlog.pairs['clara+sam'], undefined);
    assert.ok(M.mem.backlog.pairs);
    assert.deepEqual(M.mem.npcPromoteNo, ['sam']);
});

test('engine.js, appkits.js, phone-runtime.js: XSS escaping, CSP, and relay guards', () => {
    assert.equal(ENG.safeColor('red;background:url(x)', '#000'), '#000');
    assert.equal(ENG.safeColor('#34c759', '#000'), '#34c759');
    assert.equal(ENG.cssUrl('javascript:alert(1)'), '');
    assert.ok(ENG.cssUrl("a'b(c).png").includes("\\'"));

    const e = ENG.createEngine({ characters: [{ id: 'a', name: 'Alice', bgDay: 'javascript:alert(1)' }], groups: [], apps: [] });
    const th = e.parseThread('[[PHONE:A:SHOW=all]]', '', { allowEmpty: true });
    const html = e.renderPhone(th, {
        interactive: true,
        customApps: [{ id: 'x1', label: 'X', icon: '✨', color: 'bad;x', html: '<p>hi</p>', css: '</style><script>1</script>', js: '' }],
    });
    assert.ok(html.includes('Content-Security-Policy'));
    assert.ok(html.includes('data-appid='));
    assert.ok(!html.includes('javascript:alert(1)'));
    assert.ok(!html.includes('</style><script>1</script>'));
    assert.ok(!html.includes('&lt;/style&gt;&lt;script&gt;1'));
    assert.ok(!html.includes('bad;x'));

    const shop = KITS.kitCode('shop', { currency: '<img src=x>', delivery: '</script><script>alert(1)</script>' });
    assert.ok(!shop.js.includes('</script><script>'));
    assert.ok(shop.js.includes('\\u003c/script>'));

    const rtSrc = RT.iframeMain.toString();
    assert.ok(rtSrc.includes('data-allow-imgs') || rtSrc.includes('allowImgs'));
    assert.ok(rtSrc.includes('proxy'));
    assert.ok(rtSrc.includes('image\\/(?!svg)'));
    assert.ok(rtSrc.includes('ev.source === parent') || rtSrc.includes('ev.source !== parent'));
});

test('index.js: S() migration order, viewOf Proxy & secret blocking, validRecords, recapLines=0', () => {
    resetSt();
    const s = IDX.S();
    assert.equal(s.photos.scope, 'chat');
    assert.equal(s.photos.eventScope, 'chat');
    assert.equal(s.layoutV, 3);
    assert.equal(s.photosV, 1);
    const savesAfterFirst = stCtx._saves;
    IDX.S();
    assert.equal(stCtx._saves, savesAfterFirst);

    const m = MEM.emptyMemory('chat-a');
    m.cast.a = { id: 'a', name: 'Alice' };
    m.cast.b = { id: 'b', name: 'Bob' };
    IDX.state.memory.mem = m;
    IDX.state.memory.save = () => {};

    // Secret keys stay out of settingsOverride even in chat scope
    IDX.state.settingsScope = 'chat';
    s.ai.customKey = 'global-secret';
    s.ai.customUrl = 'https://safe.example/v1';
    s.ai.maxTokens = 2222;
    assert.equal(IDX.rawSettings().ai.customKey, 'global-secret');
    assert.equal(IDX.rawSettings().ai.customUrl, 'https://safe.example/v1');
    assert.equal(m.settingsOverride.ai.customKey, undefined);
    assert.equal(m.settingsOverride.ai.customUrl, undefined);
    assert.equal(m.settingsOverride.ai.maxTokens, 2222);
    // Even if a malicious save has customKey/customUrl in settingsOverride, viewOf ignores them
    m.settingsOverride.ai.customKey = 'evil-override';
    m.settingsOverride.ai.customUrl = 'https://evil.example/v1';
    assert.equal(s.ai.customKey, 'global-secret');
    assert.equal(s.ai.customUrl, 'https://safe.example/v1');
    // Self-assigning a nested Proxy object preserves chat overrides
    s.ai.tokensByKind = s.ai.tokensByKind || {};
    s.ai.tokensByKind.replies = 777;
    s.ai.tokensByKind = s.ai.tokensByKind || {};
    assert.equal(s.ai.tokensByKind.replies, 777);
    assert.equal(m.settingsOverride.ai.tokensByKind.replies, 777);
    // Prototype pollution rejected
    IDX.ovSet(['__proto__', 'polluted'], true);
    assert.equal(({}).polluted, undefined);

    // Global spread-assign does not clobber child override or leak it into global
    s.web.secrets = false;
    IDX.state.settingsScope = 'global';
    const globalSecretsBefore = IDX.rawSettings().web.secrets;
    s.web = Object.assign({}, s.web, { hint: false });
    assert.equal(IDX.rawSettings().web.hint, false);
    assert.equal(IDX.rawSettings().web.secrets, globalSecretsBefore);
    assert.equal(m.settingsOverride.web.secrets, false);
    assert.equal(m.settingsOverride.web.hint, undefined);

    // validRecords keeps event/rule/u:*
    m.blocks = {
        'u:ev': { key: 'u:ev', kind: 'event', order: 1, script: '[[PHONE:A:WITH=b]]\n[a] 10:00** hello' },
        'u:rl': { key: 'u:rl', kind: 'rule', order: 2, script: '[[PHONE:A:WITH=b]]\n[b] 10:01** hi' },
        'u:x': { key: 'u:x', kind: 'other', order: 3, script: '[[PHONE:A:WITH=b]]\n[a] 10:02** yo' },
    };
    assert.equal(IDX.validRecords().length, 3);

    // recapLines = 0 emits zero recent phone texts
    s.enabled = true;
    s.narrator.recap = true;
    s.narrator.recapLines = 0;
    IDX.rebuildEngine();
    IDX.updateInjection();
    const inj = [...prompts.values()].map(p => p.text).join('\n');
    assert.ok(!inj.includes('Recent phone texts'));
});

test('index.js: postMessage source/origin check & applyPhoneSetting allowlist', () => {
    resetSt();
    const s = IDX.S();
    const m = MEM.emptyMemory('chat-a');
    m.cast.a = { id: 'a', name: 'Alice' };
    IDX.state.memory.mem = m;
    IDX.state.memory.save = () => {};
    IDX.state.pop.pov = 'a';
    IDX.rebuildEngine();

    const popWin = {};
    elements.set('#phx-popout iframe.phx-pop-frame', { contentWindow: popWin });

    // Wrong source / wrong origin ignored
    windowObj.dispatch('message', { source: {}, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'actAs', value: true } });
    assert.equal(s.actAs, false);
    windowObj.dispatch('message', { source: popWin, origin: 'https://evil.example', data: { phx: 'setting', frameId: 'popout', key: 'actAs', value: true } });
    assert.equal(s.actAs, false);

    // Valid source & origin, allowed key works
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'actAs', value: true } });
    assert.equal(s.actAs, true);

    // Disallowed keys and wrong types/enums rejected
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'ai.customUrl', value: 'https://evil.example' } });
    assert.notEqual(s.ai.customUrl, 'https://evil.example');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'ai.expansion', value: 'bogus' } });
    assert.notEqual(s.ai.expansion, 'bogus');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'actAs', value: 'yes' } });
    assert.equal(s.actAs, true);
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'setting', frameId: 'popout', key: 'char.kind', value: 'mystery' } });
    assert.notEqual(m.cast.a.kind, 'mystery');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'app', frameId: 'popout', kind: 'save', appId: '__proto__', state: { p: 1 } } });
    assert.equal(({}).p, undefined);
});

test('index.js: conflictAction edit requires allowEdit when quiet and splices exact span', async () => {
    resetSt();
    const s = IDX.S();
    const m = MEM.emptyMemory('chat-a');
    const full = 'Intro paragraph. Maya lives in Boston. Outro paragraph.';
    const ex = 'Maya lives in Boston.';
    const start = full.indexOf(ex);
    m.conflicts = [{
        id: 'cf1', src: 'lore', book: 'World', uid: 7, comment: 'Maya',
        excerpt: ex, excerptStart: start, excerptEnd: start + ex.length, excerptFull: false,
        rewrite: 'Maya lives in Seattle.', status: 'open',
    }];
    IDX.state.memory.mem = m;
    IDX.state.memory.save = () => {};
    let saved = null;
    stCtx.loadWorldInfo = async () => ({ entries: { 7: { uid: 7, content: full } } });
    stCtx.saveWorldInfo = async (_b, d) => { saved = d.entries[7].content; };

    // quiet without allowEdit -> refused
    assert.equal(await IDX.conflictAction('cf1', 'edit', { quiet: true }), false);
    assert.equal(saved, null);

    // with allowEdit -> spliced, preserving intro and outro
    s.canon = Object.assign({}, s.canon, { books: { World: { allowEdit: true } } });
    assert.equal(await IDX.conflictAction('cf1', 'edit', { quiet: true }), true);
    assert.equal(saved, 'Intro paragraph. Maya lives in Seattle. Outro paragraph.');

    // changed entry with unmatched excerpt -> refused, never overwritten
    saved = null;
    m.conflicts[0].status = 'open';
    stCtx.loadWorldInfo = async () => ({ entries: { 7: { uid: 7, content: 'Completely different text.' } } });
    assert.equal(await IDX.conflictAction('cf1', 'edit', { quiet: true }), false);
    assert.equal(saved, null);
});

test('index.js: chatEpoch aborts in-flight AI call without mutating new chat', async () => {
    resetSt();
    const s = IDX.S();
    s.ai.source = 'main';
    const m1 = MEM.emptyMemory('chat-1');
    m1.cast.a = { id: 'a', name: 'Alice' };
    const m2 = MEM.emptyMemory('chat-2');
    m2.cast.b = { id: 'b', name: 'Bob' };
    IDX.state.memory.mem = m1;
    IDX.state.memory.save = () => {};
    stCtx.chat = [{ name: 'Narrator', send_date: '2026-01-01', mes: '<phone pov="a">b: hey</phone>' }];
    IDX.rebuildEngine();

    let resolveAi;
    stCtx.generateRaw = () => new Promise(res => { resolveAi = res; });
    const p = IDX.generateForMessage(0, { force: true });
    // Simulate switching chats while call is in flight
    IDX.state.chatEpoch++;
    IDX.state.memory.mem = m2;
    resolveAi('{"phones":["[[PHONE:A]]\\n[b] 10:00** hey"]}');
    await p;
    assert.equal(Object.keys(m2.blocks).length, 0);

    // undoLast skips snapshots from chat-1 and deletes absent UNDO_FIELDS on match
    assert.equal(IDX.undoLast(), false);
    IDX.state.undo = [{ label: 'test', at: 1, chatId: 'chat-2', data: { cast: { b: { id: 'b', name: 'Bob' } }, blocks: {}, queue: [], phones: {}, publicFeeds: {}, groups: [], quests: [], events: [], rules: [] } }];
    m2.flags = ['fired:x'];
    assert.equal(IDX.undoLast(), true);
    assert.equal(m2.flags, undefined);

    // setStoryStart validates calendar date & 24h time; deleteChatFolder rejects unsafe IDs
    assert.throws(() => IDX.setStoryStart({ mmdd: '02-29', year: 2025 }));
    assert.throws(() => IDX.setStoryStart({ mmdd: '03-14', time: '25:00', year: 2026 }));
    assert.equal(IDX.setStoryStart({ mmdd: '03-14', time: '8:05', year: 2026 }), '2026-03-14');
    assert.equal(m2.clock.time, '08:05');
    await assert.rejects(() => IDX.deleteChatFolder(V.CHAT_PREFIX + '../evil'));
});

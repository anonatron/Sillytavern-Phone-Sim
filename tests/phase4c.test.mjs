import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { installStMock } from './st-mock.mjs';

const env = installStMock();
const { stCtx, windowObj, elements, prompts, toasts, setFetch } = env;

const V = await import('../src/vault.js');
const AM = await import('../src/asset-manifest.js');
const MEDIA = await import('../src/media.js');
const MEM = await import('../src/memory.js');
const ENG = await import('../src/engine.js');
const ARCS = await import('../src/arcs.js');
const NOTIF = await import('../src/notifications.js');
const AB = await import('../src/app-bridge.js');
const IDX = await import('../index.js');

const PNG_A = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBASc4220AAAAASUVORK5CYII=', 'base64');
const PNG_B = Buffer.concat([PNG_A, Buffer.from('variant-b')]);
const PNG_C = Buffer.concat([PNG_A, Buffer.from('variant-c')]);
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const ST_FILE_RE = /^[a-zA-Z0-9_\-.]+$/;

function makeFile(bytes, name, type = 'image/png') {
    const b = new Blob([bytes], { type });
    b.name = name;
    return b;
}

/** In-memory SillyTavern user/files + user/images mock server. */
function makeDisk({ onUploadFile = null, onReadFile = null, onListFolders = null, onListImages = null, onUploadImage = null, onReadImage = null, onDeleteImage = null, allowMissingRedirect = false } = {}) {
    const files = new Map(); // name -> raw string
    const images = new Map(); // folder -> Map(file -> Buffer)
    const ops = [];
    const putImg = (folder, file, buf) => {
        if (!images.has(folder)) images.set(folder, new Map());
        images.get(folder).set(file, Buffer.from(buf));
    };
    const putJson = (name, obj) => files.set(name, JSON.stringify(obj));
    const getJson = name => (files.has(name) ? JSON.parse(files.get(name)) : null);
    const handler = async (url, init = {}) => {
        const u = String(url);
        const method = String(init.method || 'GET').toUpperCase();
        if (u.startsWith('data:image/')) {
            const b64 = u.split(',')[1] || '';
            return { ok: true, status: 200, blob: async () => new Blob([Buffer.from(b64, 'base64')], { type: 'image/png' }) };
        }
        if (u === '/api/files/upload' && method === 'POST') {
            const body = JSON.parse(init.body);
            const nm = String(body.name || '');
            if (!ST_FILE_RE.test(nm) || nm.startsWith('.') || nm.includes('..') || !/\.json$/i.test(nm)) {
                return { ok: false, status: 400, text: async () => `Invalid asset filename: ${nm}`, json: async () => ({ error: 'invalid filename' }) };
            }
            ops.push({ op: 'file-upload', name: body.name });
            if (onUploadFile) {
                const res = await onUploadFile(body);
                if (res) return res;
            }
            files.set(body.name, Buffer.from(body.data, 'base64').toString('utf8'));
            return { ok: true, status: 200, text: async () => '', json: async () => ({}) };
        }
        if (u === '/api/files/delete' && method === 'POST') {
            const body = JSON.parse(init.body);
            const name = String(body.path || '').replace(/^user\/files\//, '');
            ops.push({ op: 'file-delete', name });
            files.delete(name);
            return { ok: true, status: 200, json: async () => ({}) };
        }
        const fm = /\/user\/files\/([^?]+)/.exec(u);
        if (fm) {
            const name = decodeURIComponent(fm[1]);
            if (onReadFile) {
                const res = await onReadFile(name, init);
                if (res !== undefined && res !== false) return res;
            }
            if (!files.has(name)) return { ok: false, status: 404, text: async () => '' };
            const raw = files.get(name);
            if (method === 'HEAD') return { ok: true, status: 200 };
            return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) };
        }
        if (u === '/api/images/folders' && method === 'POST') {
            if (onListFolders) {
                const res = await onListFolders(init);
                if (res) return res;
            }
            return { ok: true, status: 200, json: async () => [...images.keys()] };
        }
        if (u === '/api/images/list' && method === 'POST') {
            const b = JSON.parse(init.body || '{}');
            if (onListImages) {
                const res = await onListImages(b.folder, init);
                if (res) return res;
            }
            const m = images.get(b.folder);
            return { ok: true, status: 200, json: async () => (m ? [...m.keys()] : []) };
        }
        if (u === '/api/images/upload' && method === 'POST') {
            const b = JSON.parse(init.body);
            // Mirror upstream ST removeFileExtension behavior when dots exist in filename.
            const stem = b.filename.includes('.') ? b.filename.slice(0, b.filename.lastIndexOf('.')) : b.filename;
            const file = `${stem}.${b.format}`;
            ops.push({ op: 'img-upload', folder: b.ch_name, file, rawFilename: b.filename });
            if (onUploadImage) {
                const res = await onUploadImage(b, file);
                if (res) return res;
            }
            putImg(b.ch_name, file, Buffer.from(b.image, 'base64'));
            return { ok: true, status: 200, json: async () => ({ path: `user/images/${b.ch_name}/${file}` }) };
        }
        if (u === '/api/images/delete' && method === 'POST') {
            const b = JSON.parse(init.body);
            ops.push({ op: 'img-delete', path: b.path });
            if (onDeleteImage) {
                const res = await onDeleteImage(b);
                if (res) return res;
            }
            const rel = String(b.path || '').replace(/^user\/images\//, '');
            const i = rel.indexOf('/');
            const folder = rel.slice(0, i), file = rel.slice(i + 1);
            const m = images.get(folder);
            if (!m || !m.has(file)) return { ok: false, status: 404 };
            m.delete(file);
            return { ok: true, status: 200, json: async () => ({}) };
        }
        const im = /\/user\/images\/([^/?]+)\/([^?#]+)/.exec(u);
        if (im) {
            const folder = decodeURIComponent(im[1]);
            const file = decodeURIComponent(im[2]);
            if (method !== 'HEAD' && !allowMissingRedirect && init.redirect !== 'error') {
                throw new Error(`Expected redirect: "error" on image read for ${u}, got ${String(init.redirect)}`);
            }
            if (onReadImage) {
                const res = await onReadImage(folder, file, init);
                if (res) return res;
            }
            const m = images.get(folder);
            if (!m || !m.has(file)) return { ok: false, status: 404, blob: async () => new Blob() };
            const buf = m.get(file);
            if (method === 'HEAD') return { ok: true, status: 200 };
            const ext = file.split('.').pop().toLowerCase();
            const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
            return { ok: true, status: 200, blob: async () => new Blob([buf], { type: mime }) };
        }
        return { ok: false, status: 404, text: async () => '', json: async () => ({}), blob: async () => new Blob() };
    };
    const writes = () => ops.filter(x => x.op.endsWith('upload') || x.op.endsWith('delete'));
    return { files, images, ops, writes, putImg, putJson, getJson, handler };
}

function resetSt({ chatId = 'chat-4c', storeId = 'st4c' } = {}) {
    stCtx.extensionSettings = {};
    stCtx.chatMetadata = { phonesim_pictures: storeId };
    stCtx.chat = [];
    stCtx.characters = [];
    stCtx.characterId = 0;
    stCtx.groupId = null;
    stCtx.groups = [];
    stCtx._chatId = chatId;
    stCtx.callGenericPopup = async () => 1;
    stCtx.generateRaw = async () => JSON.stringify({ summary: 'ok', phones: [], knowers: ['public'] });
    prompts.clear();
    toasts.length = 0;
    elements.clear();
    const s = IDX.S();
    s.enabled = true;
    s.ai.enabled = true;
    s.ai.pauseBackground = false;
    s.ai.source = 'main';
    s.photos.shrink = false;
    s.photos.scope = 'chat';
    s.photos.eventScope = 'chat';
    s.photos.offerToAI = true;
    s.photos.rollLibrary = true;
    IDX.resetChatTransientState();
    const M = new MEM.PhoneMemory();
    const m = MEM.emptyMemory(chatId);
    m.clock = { day: 3, time: '14:00', date: '2026-05-03', updated: 1 };
    m.turn = 4;
    m.cast = {
        alice: { id: 'alice', name: 'Alice', handle: '@alice', rel: { bob: 'friend' }, num: { bob: true }, hasPhone: true },
        bob: { id: 'bob', name: 'Bob', handle: '@bob', rel: { alice: 'friend' }, num: { alice: true }, hasPhone: true, secret: { names: ['Victor Kaine'], knownBy: [], revealed: false } },
        carol: { id: 'carol', name: 'Carol', handle: '@carol', rel: {}, num: {}, hasPhone: true },
    };
    AM.ensureCastUids(m);
    M.mem = m;
    M.chatId = chatId;
    M.files = AM.chatFiles(chatId);
    M.file = M.files.memory;
    M.saveCalls = [];
    M.save = (...a) => { M.saveCalls.push(a); return Promise.resolve(); };
    IDX.state.memory = M;
    IDX.state.store.setChat('legacy-4c', storeId);
    IDX.state.store.folders = new Set();
    IDX.state.store.files = new Map();
    IDX.state.store.aliases = new Map();
    const lib = new MEDIA.MediaLibrary();
    lib.chatId = storeId;
    lib.chatKey = storeId;
    lib.legacyKey = 'legacy-4c';
    lib.storeLoaded = true;
    lib.loadedFor = storeId;
    IDX.state.media = lib;
    IDX.state.mediaReady = true;
    IDX.rebuildEngine();
    return { m, M, s, lib };
}

function parseZipNode(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const dec = new TextDecoder('utf-8');
    const eocdOff = u8.length - 22;
    assert.equal(dv.getUint32(eocdOff, true), 0x06054B50, 'EOCD signature');
    const count = dv.getUint16(eocdOff + 10, true);
    const cdSize = dv.getUint32(eocdOff + 12, true);
    const cdOff = dv.getUint32(eocdOff + 16, true);
    assert.equal(cdOff + cdSize, eocdOff, 'CD ends at EOCD');
    const out = [];
    let p = cdOff;
    for (let i = 0; i < count; i++) {
        assert.equal(dv.getUint32(p, true), 0x02014B50, 'CD signature');
        const flags = dv.getUint16(p + 8, true);
        const method = dv.getUint16(p + 10, true);
        const crc = dv.getUint32(p + 16, true);
        const csize = dv.getUint32(p + 20, true);
        const usize = dv.getUint32(p + 24, true);
        const nlen = dv.getUint16(p + 28, true);
        const lhoff = dv.getUint32(p + 42, true);
        const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
        assert.equal(dv.getUint32(lhoff, true), 0x04034B50, 'local header signature');
        assert.equal(flags & 0x0800, 0x0800, 'UTF-8 bit 11 set');
        assert.equal(method, 0, 'STORE method 0');
        assert.equal(csize, usize);
        const lnlen = dv.getUint16(lhoff + 26, true);
        const data = u8.subarray(lhoff + 30 + lnlen, lhoff + 30 + lnlen + usize);
        assert.equal(AM.crc32(data), crc, `CRC-32 for ${name}`);
        out.push({ name, data: Buffer.from(data), crc });
        p += 46 + nlen;
    }
    return out;
}

test('P4C.1: immutable character UIDs across ensure/upsert/rekey/merge and no leak to PHX.cast or prompts', () => {
    const { m, M } = resetSt();
    const u = AM.makeCharUid();
    assert.equal(AM.isCharUid(u), true);
    assert.equal(AM.isCharUid('ch_short'), false);
    assert.equal(AM.isCharUid('ch_UPPERCASE1'), false);
    assert.equal(AM.isCharUid('alice'), false);

    // Idempotent and deduplicates colliding UIDs
    const aliceUid = m.cast.alice.uid;
    const bobUid = m.cast.bob.uid;
    assert.equal(AM.ensureCastUids(m).changed, false);
    m.cast.dup = { id: 'dup', name: 'Dup', uid: aliceUid };
    const ded = AM.ensureCastUids(m);
    assert.equal(ded.changed, true);
    assert.equal(ded.deduped, 1);
    assert.equal(m.cast.alice.uid, aliceUid);
    assert.notEqual(m.cast.dup.uid, aliceUid);
    assert.equal(AM.isCharUid(m.cast.dup.uid), true);

    // upsertChar preserves existing uid and assigns unique uid for new chars
    M.upsertChar({ id: 'alice', bio: 'updated', uid: 'ch_9999999999' }, 'user');
    assert.equal(m.cast.alice.uid, aliceUid);
    const dana = M.upsertChar({ id: 'dana', name: 'Dana', uid: aliceUid }, 'user');
    assert.equal(AM.isCharUid(dana.uid), true);
    assert.notEqual(dana.uid, aliceUid);

    // rekeyChar never changes c.uid
    const newId = M.rekeyChar('alice', 'alicia');
    assert.equal(newId, 'alicia');
    assert.equal(m.cast.alicia.uid, aliceUid);
    assert.equal(AM.uidForChar(m, 'alicia'), aliceUid);
    assert.equal(AM.uidForChar(m, 'alice'), aliceUid);
    assert.equal(AM.resolveCharByUid(m, aliceUid).id, 'alicia');
    assert.equal(AM.charIdByUid(m, aliceUid), 'alicia');

    // mergeChar preserves keep.uid and appends drop.uid + drop.mergedUids (deduped)
    const dupUid = m.cast.dup.uid;
    const oldMerged = 'ch_oldmerged1';
    m.cast.dup.mergedUids = [oldMerged, oldMerged];
    assert.equal(M.mergeChar('alicia', 'dup'), true);
    assert.equal(m.cast.alicia.uid, aliceUid);
    assert.deepEqual(m.cast.alicia.mergedUids, [dupUid, oldMerged]);
    assert.equal(AM.resolveCharByUid(m, dupUid).id, 'alicia');
    assert.equal(AM.resolveCharByUid(m, oldMerged).id, 'alicia');
    const umap = AM.charUidMap(m);
    assert.equal(umap.get(aliceUid), 'alicia');
    assert.equal(umap.get(dupUid), 'alicia');
    assert.equal(umap.get(bobUid), 'bob');

    // Never leaked to buildStory, castSheet, or PHX.cast / customAppDoc
    const story = IDX.buildStory();
    const storyJson = JSON.stringify(story.characters);
    for (const secret of [aliceUid, dupUid, oldMerged, bobUid, 'mergedUids']) {
        assert.ok(!storyJson.includes(secret), `buildStory leaked ${secret}`);
    }
    const eng = IDX.rebuildEngine();
    const sheet = eng.castSheet();
    assert.ok(!sheet.includes(aliceUid) && !sheet.includes(dupUid));
    const built = eng.customAppDoc({ id: 'x-t', label: 'T', html: '<p>hi</p>', css: '', js: '' }, 'alicia', {});
    const srcdoc = typeof built === 'string' ? built : built.doc;
    assert.ok(typeof srcdoc === 'string' && srcdoc.includes('"alicia"'));
    assert.ok(!srcdoc.includes(aliceUid) && !srcdoc.includes(dupUid) && !srcdoc.includes('mergedUids'));
});

test('P4C.1: canonicalFileName, parseCanonicalFileName, assetIdFromHash collisions, and parseDropInFileName', () => {
    const { m } = resetSt();
    assert.deepEqual([...AM.ASSET_BUCKETS], ['char', 'evt', 'app', 'world', 'ui', 'shared']);

    // assetIdFromHash + collision extension
    const h1 = 'a1b2c3d4' + '1111' + '0'.repeat(52);
    const h2 = 'a1b2c3d4' + '2222' + '0'.repeat(52);
    const h3 = 'a1b2c3d4' + '2222' + '3333' + '0'.repeat(48);
    assert.equal(AM.assetIdFromHash(h1), 'img_a1b2c3d4');
    const idx = new Map([['img_a1b2c3d4', h1]]);
    assert.equal(AM.assetIdFromHash(h1, idx), 'img_a1b2c3d4', 'same hash stays idempotent');
    assert.equal(AM.assetIdFromHash(h2, idx), 'img_a1b2c3d42222', 'distinct hash extends to 12');
    idx.set('img_a1b2c3d42222', h2);
    assert.equal(AM.assetIdFromHash(h3, idx), 'img_a1b2c3d422223333', 'extends to 16');

    // canonicalFileName: no dots in slug, strips charKeys & unrevealed secret.names, safe raster ext only
    const fn = AM.canonicalFileName({
        bucket: 'evt', kind: 'photo',
        slug: 'alice.and.bob..Victor.Kaine_torn.ticket.v2',
        hash: h1, ext: 'jpeg', m,
    });
    assert.equal(fn, 'evt__photo__and-torn-ticket-v2__a1b2c3d4.jpg');
    const stem = fn.slice(0, fn.lastIndexOf('.'));
    assert.ok(!stem.includes('.'), 'zero dots in canonical stem');
    assert.ok(!fn.includes('alice') && !fn.includes('bob') && !fn.includes('victor') && !fn.includes('kaine'));

    // Joined secret name & empty-after-strip fallback
    const fnEmpty = AM.canonicalFileName({
        bucket: 'char', kind: 'selfie', desc: 'alice VictorKaine bob', hash: h1, ext: 'png',
        secretNames: ['Victor Kaine'], charKeys: ['alice', 'bob'],
    });
    assert.equal(fnEmpty, 'char__selfie__item__a1b2c3d4.png');

    // Revealed secret name is not stripped as a secret
    m.cast.bob.secret.revealed = true;
    const fnRev = AM.canonicalFileName({ bucket: 'world', kind: 'news', desc: 'kaine statue', hash: h1, ext: 'webp', m });
    assert.equal(fnRev, 'world__news__kaine-statue__a1b2c3d4.webp');
    m.cast.bob.secret.revealed = false;

    // Unsafe extensions rejected
    assert.throws(() => AM.canonicalFileName({ bucket: 'ui', kind: 'icon', slug: 'x', hash: h1, ext: 'svg' }));
    assert.throws(() => AM.canonicalFileName({ bucket: 'ui', kind: 'icon', slug: 'x', hash: h1, ext: 'html' }));

    // parseCanonicalFileName
    const pc = AM.parseCanonicalFileName(fn);
    assert.deepEqual(pc, {
        format: 'canonical', bucket: 'evt', kind: 'photo', slug: 'and-torn-ticket-v2',
        hash: 'a1b2c3d4', ext: 'jpg', stem: 'evt__photo__and-torn-ticket-v2__a1b2c3d4', assetId: 'img_a1b2c3d4',
    });
    assert.equal(AM.parseCanonicalFileName('char__photo__bad.dot__a1b2c3d4.png'), null);
    assert.equal(AM.parseCanonicalFileName('CHAR__photo__ok__a1b2c3d4.png'), null);
    assert.equal(AM.parseCanonicalFileName('bogus__photo__ok__a1b2c3d4.png'), null);
    assert.equal(AM.parseCanonicalFileName('char__photo__ok__a1b2c3d4.svg'), null);

    // parseDropInFileName: structured tokens
    const p1 = AM.parseDropInFileName('char-alice+bob__evt-gala__when-day5__photo__torn-ticket.png', { m, eventIds: ['gala'] });
    assert.equal(p1.format, 'dropin');
    assert.equal(p1.owner, 'alice');
    assert.equal(p1.ownerUid, m.cast.alice.uid);
    assert.deepEqual(p1.subjectIds, ['alice', 'bob']);
    assert.deepEqual(p1.subjects, [m.cast.alice.uid, m.cast.bob.uid]);
    assert.deepEqual(p1.eventIds, ['gala']);
    assert.equal(p1.kind, 'photo');
    assert.equal(p1.bucket, 'evt');
    assert.equal(p1.desc, 'torn ticket');
    assert.equal(p1.revealState, 'held');
    assert.equal(p1.triggers.length, 1);
    assert.equal(p1.triggers[0].type, 'storyDay');
    assert.equal(p1.triggers[0].n, 5);

    const p2 = AM.parseDropInFileName(
        'owner-carol__char-Victor-Kaine__arc-harbor@2__app-x-bounty__when-2026-05-10__when-flag-clue_1__when-loc-old-pier__share-private__state-locked__tag-clue+night__bucket-evt__kind-scene__<img src=x>-VictorKaine-dock.png',
        { m },
    );
    assert.equal(p2.owner, 'carol');
    assert.deepEqual(p2.subjectIds, ['bob'], 'secret name matches bob internally');
    assert.equal(p2.arcId, 'harbor');
    assert.equal(p2.stage, 2);
    assert.equal(p2.appId, 'x-bounty');
    assert.equal(p2.share, 'private');
    assert.equal(p2.revealState, 'locked');
    assert.equal(p2.bucket, 'evt');
    assert.equal(p2.kind, 'scene');
    assert.deepEqual(p2.tags, ['clue', 'night']);
    assert.deepEqual(p2.triggers.map(t => t.type), ['date', 'flag', 'location']);
    assert.equal(p2.triggers[0].when, '2026-05-10');
    assert.equal(p2.triggers[1].flag, 'clue_1');
    assert.equal(p2.triggers[2].words, 'old pier');
    assert.ok(!/[<>]/.test(p2.desc), 'no raw HTML in desc');
    assert.ok(!/victor|kaine/i.test(p2.desc + ' ' + p2.slug + ' ' + p2.id), 'no secret name leaked in desc/slug/id');

    // Canonical + legacy v4.19 + legacy v4.26 + legacy levels
    assert.equal(AM.parseDropInFileName(fn, { m }).format, 'canonical');
    const leg19 = AM.parseDropInFileName('SOCIAL__night-rooftop-alice-happy_dance.gif', { m });
    assert.equal(leg19.format, 'legacy-schema');
    assert.equal(leg19.owner, 'alice');
    assert.equal(leg19.kind, 'photo');
    assert.equal(leg19.desc, 'happy dance');
    assert.equal(AM.parseDropInFileName('PHOTO__state-fair.png', { m }).format, 'legacy-schema');
    assert.equal(AM.parseDropInFileName('PHOTO__kind-smile.png', { m }).format, 'legacy-schema');
    const leg26 = AM.parseDropInFileName('alice__SELFIE__gym_mirror.jpg', { m });
    assert.equal(leg26.format, 'legacy-vault');
    assert.equal(leg26.owner, 'alice');
    assert.equal(leg26.kind, 'selfie');
    const legUi = AM.parseDropInFileName('_ui__typing.gif', { m });
    assert.equal(legUi.format, 'legacy-vault');
    assert.equal(legUi.ui, true);
    const legLv = AM.parseDropInFileName('event__gala__ticket.png', { m });
    assert.equal(legLv.format, 'legacy-levels');
    assert.equal(legLv.eventId, 'gala');
});

test('P4C.1: user/files/ layout names and card/group theme helpers (sanitized, serialized)', async () => {
    resetSt();
    const tricky = ['../evil', '.hidden', 'Alice - 2026-05-01@12h00m (日本語)!', 'a__b__c', 'x'.repeat(120), ''];
    for (const id of tricky) {
        const cf = AM.chatFiles(id);
        for (const k of ['memory', 'media', 'apps', 'backup', 'legacyMemory', 'legacyMedia']) {
            assert.match(cf[k], ST_FILE_RE, `${k}=${cf[k]}`);
            assert.ok(!cf[k].startsWith('.') && !cf[k].includes('..'));
        }
        const ct = AM.cardThemeFile(id);
        const gt = AM.groupThemeFile(id);
        assert.match(ct, ST_FILE_RE);
        assert.match(gt, ST_FILE_RE);
        assert.ok(!ct.startsWith('.') && !gt.startsWith('.'));
    }
    assert.equal(AM.libraryMediaFile(), 'phonesim__library__media.json');
    assert.notEqual(AM.cardThemeFile('Alice.png'), AM.cardThemeFile('Alice.webp'));
    assert.equal(AM.groupThemeFile('1700000001_grp'), 'phonesim__group_1700000001_grp__theme.json');
    assert.notEqual(AM.groupThemeFile('grp!'), AM.groupThemeFile('grp?'));
    assert.notEqual(AM.chatFileKey('chat a'), AM.chatFileKey('chat-a'));

    let inFlight = 0, maxInFlight = 0;
    const disk = makeDisk({
        onUploadFile: async () => {
            inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise(r => setTimeout(r, 10));
            inFlight--;
            return null;
        },
    });
    setFetch(disk.handler);

    const dirty = JSON.parse('{"accent":"#123456","__proto__":{"polluted":1},"constructor":2,"nested":{"prototype":3,"ok":true}}');
    await Promise.all([
        IDX.writeCardTheme('Alice.png', { accent: '#000000' }),
        IDX.api.writeCardTheme('Alice.png', dirty),
    ]);
    assert.equal(maxInFlight, 1, 'theme writes serialized per file');
    const saved = await IDX.readCardTheme('Alice.png');
    assert.equal(saved.accent, '#123456');
    assert.equal(Object.hasOwn(saved, '__proto__'), false);
    assert.equal(Object.hasOwn(saved, 'constructor'), false);
    assert.equal(Object.hasOwn(saved.nested, 'prototype'), false);
    assert.equal(saved.nested.ok, true);
    assert.equal(({}).polluted, undefined);

    // Poisoned file on disk is also sanitized on read
    disk.files.set(AM.groupThemeFile('g1'), '{"mode":"dark","__proto__":{"x":1},"constructor":"bad"}');
    const g = await IDX.api.readGroupTheme('g1');
    assert.equal(g.mode, 'dark');
    assert.equal(Object.hasOwn(g, '__proto__'), false);
    assert.equal(Object.hasOwn(g, 'constructor'), false);
    await IDX.writeGroupTheme('g1', { mode: 'light' });
    assert.equal((await IDX.readGroupTheme('g1')).mode, 'light');
    assert.ok(disk.ops.every(o => o.op === 'file-upload' && o.name.endsWith('__theme.json')));
});

test('P4C.1: PhoneMemory split apps.json, rolling backup.json, corruption recovery, concurrency, and legacy fallback', async () => {
    resetSt();
    let inFlight = 0, maxInFlight = 0;
    const disk = makeDisk({
        onUploadFile: async () => {
            inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise(r => setTimeout(r, 8));
            inFlight--;
            return null;
        },
    });
    setFetch(disk.handler);

    const cid = 'Story - 2026-05-01';
    const cf = AM.chatFiles(cid);
    const M = new MEM.PhoneMemory();
    const m = await M.open(cid);
    m.cast.alice = { id: 'alice', name: 'Alice' };
    m.appProfiles['x-radio'] = {
        label: 'Radio', permissions: { images: 'allow' }, limits: { maxTokensPerCall: 300 },
        html: '<main>Radio</main>', css: 'body{color:#fff}', js: 'console.log(1);',
    };
    m.phones.alice = { apps: [{ id: 'x-local', label: 'Local', html: '<p>L</p>', css: '', js: '1;' }], feeds: {}, appState: {} };
    m.appHistory['x-radio'] = [{ id: 'r1', at: 1, label: 'init', html: '<main>v0</main>', css: '', js: '' }];

    // First save writes apps.json (before memory.json), memory.json (slim), and backup.json
    await M.save(true);
    const rawMem = disk.getJson(cf.memory);
    const rawApps = disk.getJson(cf.apps);
    const rawBak = disk.getJson(cf.backup);
    assert.equal(rawMem.appsSplit, 1);
    assert.equal(rawMem.appProfiles['x-radio'].label, 'Radio');
    assert.deepEqual(rawMem.appProfiles['x-radio'].permissions, { images: 'allow' });
    assert.equal(rawMem.appProfiles['x-radio'].html, undefined);
    assert.equal(rawMem.appProfiles['x-radio'].js, undefined);
    assert.equal(rawMem.phones.alice.apps[0].html, undefined);
    assert.deepEqual(rawMem.appHistory, {});
    assert.equal(rawApps.schema, 'phonesim-apps/v1');
    assert.equal(rawApps.appProfiles['x-radio'].html, '<main>Radio</main>');
    assert.equal(rawApps.phoneApps.alice['x-local'].html, '<p>L</p>');
    assert.equal(rawApps.appHistory['x-radio'].length, 1);
    assert.equal(rawBak.schema, 'phonesim-backup/v1');
    assert.equal(AM.verifyBackupSnapshot(rawBak, cid).ok, true);
    assert.ok(disk.ops.findIndex(o => o.name === cf.apps) < disk.ops.findIndex(o => o.name === cf.memory));

    // Routine saves with unchanged apps skip apps.json and throttle backup.json; concurrent saves are serialized
    const appsCount1 = disk.ops.filter(o => o.name === cf.apps).length;
    const bakCount1 = disk.ops.filter(o => o.name === cf.backup).length;
    m.notes.push('n1');
    const p1 = M.save(true);
    m.notes.push('n2');
    const p2 = M.save(true);
    m.notes.push('n3');
    const p3 = M.save(true);
    await Promise.all([p1, p2, p3]);
    assert.equal(maxInFlight, 1, 'concurrent saves serialized');
    assert.equal(disk.ops.filter(o => o.name === cf.apps).length, appsCount1, 'apps.json skipped when unchanged');
    assert.equal(disk.ops.filter(o => o.name === cf.backup).length, bakCount1, 'backup throttled');
    assert.deepEqual(disk.getJson(cf.memory).notes, ['n1', 'n2', 'n3']);

    // Reopen merges apps seamlessly and still skips rewriting apps.json when unchanged
    const M2 = new MEM.PhoneMemory();
    const m2 = await M2.open(cid);
    assert.equal(m2.appsSplit, undefined);
    assert.equal(m2.appProfiles['x-radio'].html, '<main>Radio</main>');
    assert.equal(m2.phones.alice.apps[0].html, '<p>L</p>');
    assert.equal(m2.appHistory['x-radio'].length, 1);
    assert.equal(AM.isCharUid(m2.cast.alice.uid), true);
    m2.notes.push('n4');
    await M2.save(true);
    assert.equal(disk.ops.filter(o => o.name === cf.apps).length, appsCount1, 'still skipped after reopen');

    // Changing app code rewrites apps.json
    m2.appProfiles['x-radio'].js = 'console.log(2);';
    await M2.save(true, { backup: true });
    assert.equal(disk.ops.filter(o => o.name === cf.apps).length, appsCount1 + 1);
    const goodBakRaw = disk.files.get(cf.backup);

    // Empty memory never overwrites a good backup
    const MEmpty = new MEM.PhoneMemory();
    MEmpty.mem = MEM.emptyMemory(cid);
    MEmpty.chatId = cid; MEmpty.files = cf; MEmpty.file = cf.memory;
    const wb = await MEmpty.writeBackup();
    assert.equal(wb.ok, false);
    assert.equal(disk.files.get(cf.backup), goodBakRaw);

    // Branch fork inherits split apps from parent pointer
    stCtx.chatMetadata = { phonesim: { file: cf.memory, appsFile: cf.apps } };
    const MFork = new MEM.PhoneMemory();
    const mf = await MFork.open('Story - branch');
    assert.equal(mf.appProfiles['x-radio'].js, 'console.log(2);');
    await MFork.flush();
    stCtx.chatMetadata = {};

    // Corrupt memory.json auto-recovers from verified backup.json
    toasts.length = 0;
    disk.files.set(cf.memory, '{corrupt json!!!');
    const MRec = new MEM.PhoneMemory();
    const mRec = await MRec.open(cid);
    assert.ok(mRec);
    assert.equal(MRec.recoveredFromBackup, true);
    assert.equal(mRec.appProfiles['x-radio'].js, 'console.log(2);');
    assert.ok(toasts.some(t => t.level === 'warning' && /Recovered phone memory from verified backup/i.test(t.msg)));

    // Explicit recoverFromBackup & inspectBackup
    const insp = await MRec.inspectBackup(cid);
    assert.equal(insp.exists, true);
    assert.equal(insp.valid, true);
    const expRec = await MRec.recoverFromBackup(cid, { save: true });
    assert.equal(expRec.ok, true);
    assert.equal(disk.getJson(cf.memory).appsSplit, 1);

    // Bad-checksum backup and wrong-chatId backup are rejected without wiping corrupt file
    const origErr = console.error; console.error = () => {};
    try {
        disk.files.set(cf.memory, '{still corrupt');
        const tampered = JSON.parse(goodBakRaw);
        tampered.memory.notes.push('tampered');
        disk.putJson(cf.backup, tampered);
        const writesBefore = disk.writes().length;
        const MBad = new MEM.PhoneMemory();
        assert.equal(await MBad.open(cid), null);
        assert.ok(MBad.loadError);
        assert.equal(MBad.recoveredFromBackup, false);
        assert.equal(MBad.file, null);
        assert.equal(disk.writes().length, writesBefore);
        assert.equal(disk.files.get(cf.memory), '{still corrupt');

        // Wrong chatId
        const wrongChat = AM.buildBackupSnapshot({ chatId: 'other-chat', memoryJson: JSON.stringify({ version: 2, chatId: 'other-chat', notes: ['x'] }) });
        disk.putJson(cf.backup, wrongChat);
        const MWrong = new MEM.PhoneMemory();
        assert.equal(await MWrong.open(cid), null);
        assert.equal(MWrong.recoveredFromBackup, false);

        // Transient 500 does NOT auto-recover from backup
        disk.files.set(cf.backup, goodBakRaw);
        setFetch(async (u, init) => String(u).includes(encodeURIComponent(cf.memory)) ? { ok: false, status: 500 } : disk.handler(u, init));
        const M500 = new MEM.PhoneMemory();
        assert.equal(await M500.open(cid), null);
        assert.equal(M500.recoveredFromBackup, false);
        setFetch(disk.handler);
    } finally { console.error = origErr; }

    // Legacy phonesim-*.json read fallback (non-destructive)
    const legId = 'Legacy Chat';
    const legCf = AM.chatFiles(legId);
    disk.putJson(legCf.legacyMemory, { version: 2, relV: 3, chatId: legId, notes: ['from-legacy'], cast: { sam: { id: 'sam', name: 'Sam' } } });
    const MLeg = new MEM.PhoneMemory();
    const mLeg = await MLeg.open(legId);
    assert.equal(MLeg.loadedFromLegacy, true);
    assert.deepEqual(mLeg.notes, ['from-legacy']);
    await MLeg.save(true);
    assert.ok(disk.files.has(legCf.memory));
    assert.ok(disk.files.has(legCf.legacyMemory), 'legacy file never deleted automatically');

    // MediaLibrary legacy index fallback
    disk.putJson(V.LEGACY_LIB_INDEX, { v: 2, items: { [V.keyOf(V.LIB_FOLDER, 'a.png')]: { desc: 'lib-old' } }, aliases: { 'old-lib': 'img_11111111' } });
    disk.putJson(V.legacyIndexFile('leg1'), { v: 2, items: { [V.keyOf(V.chatFolder('leg1'), 'b.png')]: { desc: 'chat-old' } } });
    const lib = new MEDIA.MediaLibrary();
    lib.chatId = 'leg1';
    await lib.loadStore();
    assert.equal(lib.store.items[V.keyOf(V.LIB_FOLDER, 'a.png')].desc, 'lib-old');
    assert.equal(lib.store.items[V.keyOf(V.chatFolder('leg1'), 'b.png')].desc, 'chat-old');
    assert.equal(lib.store.aliases['old-lib'], 'img_11111111');
});

test('P4C.1: manifest metadata, rename-proof ownerUid/subjects, narrativeNote privacy, per-chat revealState, pictureGate', async () => {
    const { m, M, lib } = resetSt();
    const disk = makeDisk();
    setFetch(disk.handler);

    // sanitizeVirtualPath
    assert.equal(AM.sanitizeVirtualPath('/../events\\gala/../evidence/./'), 'events/gala/evidence');
    assert.equal(AM.sanitizeVirtualPath('C:\\characters\0\\alice\\roll'), 'characters/alice/roll');

    // Upload a chat photo owned by alice with subjects [alice, carol] and narrativeNote
    const key = await IDX.uploadPicture(makeFile(PNG_A, 'ticket.png'), {
        owner: 'alice', subjects: ['alice', 'carol'], kind: 'photo', share: 'private',
        desc: 'Alice torn ticket', narrativeNote: 'AUTHOR_ONLY_CLUE_BLOODSTAIN',
        eventIds: ['ev-gala', 'ev-after'], arcId: 'arc-1', stage: 2, revealState: 'released',
    });
    assert.ok(!key.includes('alice'), 'canonical filename omits mutable char key');
    const meta0 = IDX.getAssetMeta(key);
    assert.equal(meta0.v, AM.MANIFEST_VERSION);
    assert.equal(meta0.owner, 'alice');
    assert.equal(meta0.ownerUid, m.cast.alice.uid);
    assert.deepEqual(meta0.subjectIds, ['alice', 'carol']);
    assert.deepEqual(meta0.eventIds, ['ev-gala', 'ev-after']);
    assert.equal(meta0.eventId, 'ev-gala');
    assert.equal(meta0.stage, 2);

    // Rename alice -> alicia and merge carol -> alicia: zero disk renames and zero manifest rewrites!
    const opsBefore = disk.writes().length;
    await IDX.renameCharacterId('alice', 'alicia');
    await IDX.mergeCharacters('alicia', 'carol');
    assert.equal(disk.writes().length, opsBefore, 'zero disk or manifest writes on rekey/merge of UID-backed asset');
    const meta1 = IDX.getAssetMeta(key);
    assert.equal(meta1.owner, 'alicia');
    assert.deepEqual(meta1.subjectIds, ['alicia'], 'merged subject UIDs deduplicate to alicia');
    assert.equal(IDX.pictureGate(IDX.resolveAsset(key), 'alicia', 'roll').ok, true);
    assert.equal(IDX.pictureGate(IDX.resolveAsset(key), 'bob', 'ai').ok, false);

    // narrativeNote NEVER leaked into PHX.images.list or collectAllowedAppImages or public photoSheet
    m.appProfiles['x-app'] = { label: 'App', permissions: { images: 'allow' } };
    const allowed = IDX.allowedAppImagesFor('alicia', { appId: 'x-app' });
    assert.ok(allowed.length === 1);
    assert.ok(!JSON.stringify(allowed).includes('AUTHOR_ONLY_CLUE_BLOODSTAIN'));
    const listed = await IDX.dispatchAppBridge({ appId: 'x-app', owner: 'alicia', method: 'images.list', payload: {} });
    assert.equal(listed.ok, true);
    assert.ok(!JSON.stringify(listed.result).includes('AUTHOR_ONLY_CLUE_BLOODSTAIN'));
    assert.ok(!JSON.stringify(listed.result).includes('ownerUid'));
    const pubKey = await IDX.uploadPicture(makeFile(PNG_C, 'pub.png'), {
        owner: 'shared', kind: 'photo', share: 'public', desc: 'Town square', narrativeNote: 'PUBLIC_HIDDEN_CLUE',
    });
    assert.ok(pubKey);
    assert.ok(IDX.api.photoSheet({ isPublic: false, viewer: ['alicia'] }).includes('PUBLIC_HIDDEN_CLUE'));
    assert.ok(!IDX.api.photoSheet({ isPublic: true, viewer: ['alicia'] }).includes('PUBLIC_HIDDEN_CLUE'));
    assert.ok(!IDX.api.photoSheet({ isPublic: false, mayPublish: true, viewer: ['alicia'] }).includes('PUBLIC_HIDDEN_CLUE'));
    assert.ok(!IDX.api.photoSheet({ isPublic: false, isolated: true, viewer: ['alicia'] }).includes('PUBLIC_HIDDEN_CLUE'));

    // Per-chat revealState: library item never leaks released/holders across chats
    const libKey = await IDX.uploadPicture(makeFile(PNG_B, 'relic.png'), {
        owner: 'shared', scope: 'library', kind: 'photo', share: 'public', desc: 'ancient relic', revealState: 'locked',
    });
    assert.equal(IDX.pictureGate(IDX.resolveAsset(libKey), 'alicia', 'render').ok, false);
    assert.equal(IDX.pictureGate(IDX.resolveAsset(libKey), 'alicia', 'ai').ok, false);
    assert.equal(IDX.pictureGate(IDX.resolveAsset(libKey), 'alicia', 'render', { authorOverride: true }).ok, true);

    await IDX.saveAssetMeta(libKey, { revealState: 'released', holders: ['alicia'], never: ['bob'] });
    assert.equal(IDX.pictureGate(IDX.resolveAsset(libKey), 'alicia', 'render').ok, true);
    assert.equal(IDX.pictureGate(IDX.resolveAsset(libKey), 'bob', 'render').ok, false, 'never blocks bob');
    const savedLib = disk.getJson(V.LIB_INDEX);
    assert.equal(savedLib.items[libKey].released, undefined);
    assert.equal(savedLib.items[libKey].revealState, undefined);
    assert.equal(savedLib.items[libKey].holders, undefined);
    assert.equal(savedLib.items[libKey].never, undefined);
    assert.equal(savedLib.items[libKey].defaultRevealState, 'locked');

    // Switch to Chat B: library item is still locked with no holders!
    const mB = MEM.emptyMemory('chat-b');
    mB.cast = { alicia: { id: 'alicia', name: 'Alicia' }, bob: { id: 'bob', name: 'Bob' } };
    AM.ensureCastUids(mB);
    M.mem = mB;
    const libB = new MEDIA.MediaLibrary();
    libB.chatId = 'st-b';
    await libB.scan([{ id: 'alicia', name: 'Alicia' }], { chatId: 'st-b', chatKey: 'st-b' });
    const libItemB = libB.byKey.get(libKey);
    assert.equal(IDX.pictureGate(libItemB, 'alicia', 'render').ok, false);
    assert.deepEqual(AM.buildAssetMetaView(libItemB, mB).holders, []);

    // held state: blocks non-holders, allows explicit holder in render/roll, allows ai when offeredToAi
    const heldItem = { id: 'h1', key: '/user/images/PhoneSim_chat_st-b/h1.png', kind: 'photo', owner: 'alicia', share: 'public', revealState: 'held' };
    assert.equal(IDX.pictureGate(heldItem, 'alicia', 'render').ok, false);
    assert.equal(IDX.pictureGate(heldItem, 'alicia', 'ai').ok, false);
    mB.photoState[heldItem.key] = { holders: [{ id: 'alicia' }], offeredToAi: true };
    assert.equal(IDX.pictureGate(heldItem, 'alicia', 'render').ok, true);
    assert.equal(IDX.pictureGate(heldItem, 'bob', 'render').ok, false);
    assert.equal(IDX.pictureGate(heldItem, 'bob', 'ai').ok, true);

    // migrateImportedMemory & deleteChar & undoLast
    toasts.length = 0;
    assert.equal(IDX.migrateImportedMemory({
        version: 2, appsSplit: 1,
        cast: { zoe: { id: 'zoe', name: 'Zoe' }, bob: { id: 'bob', name: 'Bob' } },
        photoState: { img_12345678: { revealState: 'released', holders: ['zoe'], never: ['bob'] } },
        photoSuggestions: [{ id: 'ps1', assetId: 'img_12345678', name: 'Clue', triggerTargets: ['zoe'] }],
    }, mB), true);
    assert.ok(toasts.some(t => t.level === 'warning' && /apps\.json/i.test(t.msg)), 'warns when importing slim appsSplit: 1 memory');
    assert.equal(mB.appsSplit, undefined);
    assert.equal(AM.isCharUid(mB.cast.zoe.uid), true);
    assert.equal(mB.photoState.img_12345678.revealState, 'released');
    M.deleteChar('zoe', false);
    assert.deepEqual(mB.photoState.img_12345678.holders, []);
    assert.deepEqual(mB.photoSuggestions[0].triggerTargets, []);
    IDX.state.undo = [{ label: 'u', at: 1, chatId: 'chat-b', data: { cast: {}, blocks: {}, queue: [], phones: {}, publicFeeds: {}, groups: [], quests: [], events: [], rules: [] } }];
    assert.equal(IDX.undoLast(), true);
    assert.equal(mB.photoState, undefined);
    assert.equal(mB.photoSuggestions, undefined);
});

test('P4C.1: photo triggers (all 5 actions, dryRun, triggerOnce, bgAllowed/budget) and Story Timeline', async () => {
    const { m, s, lib } = resetSt();
    const disk = makeDisk();
    setFetch(disk.handler);

    m.clock = { day: 5, time: '18:00', date: '2026-05-05' };
    m.flags = ['found_key'];
    m.events = [
        { id: 'ev_sug', name: 'Gala Hint', mode: 'suggest', prompt: 'hint', enabled: true, state: {}, timing: {}, conditions: {} },
        { id: 'ev_surp', name: 'Alarm', mode: 'surprise', reach: 'public', targets: [], outputs: ['alert'], prompt: 'alarm!', enabled: true, state: {}, timing: {}, conditions: {} },
    ];
    m.quests = [ARCS.newArc({ id: 'arc_h', name: 'Harbor', status: 'active', stages: [{ id: 's0', name: 'Intro', targetDay: 8 }] })];
    m.cast.crow = { id: 'crow', name: 'Crow', kind: 'mystery', mystery: { hideFromMe: true, truth: 'SECRET_CROW_TRUTH', revealed: false } };

    const mk = (id, extra) => Object.assign({
        id, assetId: 'img_' + id.padEnd(8, '0').slice(0, 8).replace(/[^0-9a-f]/g, 'a'),
        key: `/user/images/PhoneSim_chat_st4c/${id}.png`,
        url: `/user/images/PhoneSim_chat_st4c/${id}.png`,
        kind: 'photo', owner: 'alice', share: 'public', desc: `Photo ${id}`, circuit: 'chat', revealState: 'locked',
    }, extra);
    assert.equal(AM.isAssetId(mk('xyz', {}).assetId), true);
    lib.items = [
        mk('p_unlock', { assetId: 'img_00000001', triggers: [{ type: 'storyDay', op: 'gte', n: 5 }], triggerAction: 'unlock' }),
        mk('p_offer', { assetId: 'img_00000002', triggers: [{ type: 'flag', flag: 'found_key' }], triggerAction: 'offer-to-ai' }),
        mk('p_roll', { assetId: 'img_00000003', triggers: [{ type: 'date', when: '2026-05-05' }], triggerAction: 'deliver-to-roll', triggerTargets: [m.cast.alice.uid, 'bob'], never: ['bob'] }),
        mk('p_inbox', { assetId: 'img_00000004', triggers: [{ type: 'flag', flag: 'missing' }, { type: 'storyDay', op: 'eq', n: 5 }], triggerMatch: 'any', triggerAction: 'suggest-in-inbox', arcId: 'arc_h', stage: 0, eventIds: ['ev_sug'] }),
        mk('p_ev_sug', { assetId: 'img_00000005', triggers: [{ type: 'storyDay', op: 'gte', n: 5 }], triggerAction: 'fire-event', triggerEventId: 'ev_sug' }),
        mk('p_ev_ai', { assetId: 'img_00000006', triggers: [{ type: 'storyDay', op: 'gte', n: 5 }], triggerAction: 'fire-event', triggerEventId: 'ev_surp' }),
        mk('p_future', { assetId: 'img_00000007', desc: 'SECRET_CROW_TRUTH clue', narrativeNote: 'NO_TIMELINE_NOTE', triggers: [{ type: 'storyDay', op: 'gte', n: 9 }], triggerAction: 'unlock', arcId: 'arc_h', stage: 0, eventIds: ['ev_sug'] }),
        mk('p_arc_undated', { assetId: 'img_00000008', triggers: [{ type: 'flag', flag: 'later' }], triggerAction: 'unlock', arcId: 'arc_h', stage: 0 }),
        mk('p_cond_only', { assetId: 'img_00000009', triggers: [{ type: 'location', words: 'lighthouse' }], triggerAction: 'unlock' }),
        mk('p_repeat', { assetId: 'img_0000000a', triggers: [{ type: 'flag', flag: 'found_key' }], triggerAction: 'suggest-in-inbox', triggerOnce: false }),
    ];

    // Story timeline includes dated, arc-stage-linked, and undated armed photos; redacts hideFromMe & omits narrativeNote
    const tl = IDX.storyTimeline({ back: 1, ahead: 10 });
    const day9 = tl.days.find(d => d.day === 9).items.find(i => i.photoId === 'p_future');
    assert.ok(day9);
    assert.equal(day9.arcId, 'arc_h');
    assert.equal(day9.stage, 0);
    assert.ok(day9.sub.includes('stage 1'), `expected 1-based stage label in ${day9.sub}`);
    assert.deepEqual(day9.eventIds, ['ev_sug']);
    assert.ok(!JSON.stringify(day9).includes('SECRET_CROW_TRUTH'));
    assert.ok(!JSON.stringify(tl).includes('NO_TIMELINE_NOTE'));
    assert.ok(tl.days.find(d => d.day === 8).items.some(i => i.photoId === 'p_arc_undated'));
    assert.ok(tl.unscheduled.some(i => i.layer === 'photo' && i.photoId === 'p_cond_only'));

    // dryRun makes zero mutations and zero AI calls
    let aiCalls = 0;
    stCtx.generateRaw = async () => { aiCalls++; return JSON.stringify({ summary: 'Alarm rang', phones: [], knowers: ['public'] }); };
    const dry = await IDX.evaluatePhotoTriggers({ dryRun: true });
    assert.equal(dry.matched.length, 7);
    assert.equal(dry.fired.length, 0);
    assert.deepEqual(m.photoState, {});
    assert.equal(aiCalls, 0);

    // Pause background AI: zero-token actions & suggest-mode event fire; AI fire-event is skipped (bg-paused)
    s.ai.pauseBackground = true;
    const r1 = await IDX.evaluatePhotoTriggers();
    assert.equal(aiCalls, 0);
    assert.equal(m.photoState.img_00000001.revealState, 'released');
    assert.equal(m.photoState.img_00000002.offeredToAi, true);
    assert.equal(m.photoState.img_00000002.revealState, 'held');
    assert.deepEqual(m.photoState.img_00000003.holders.map(h => h.id), ['alice'], 'bob excluded by never');
    assert.ok(m.phones.alice.feeds.camera.some(x => x.img === 'p_roll'));
    assert.equal(m.photoSuggestions.length, 2);
    assert.ok(m.suggestions.some(x => x.eventId === 'ev_sug'));
    assert.ok(r1.skipped.some(x => x.id === 'p_ev_ai' && x.why === 'bg-paused'));
    assert.equal(NOTIF.pendingInboxCount(m), 3); // 2 photoSuggestions + 1 event suggestion

    // Resume background AI with tight budget: fire-event respects budgetGate and defers
    s.ai.pauseBackground = false;
    s.budget = Object.assign({}, s.budget, { perMessage: 1, overflow: 'defer' });
    const rBud = await IDX.evaluatePhotoTriggers();
    assert.equal(aiCalls, 0, 'budgetGate blocked AI fire-event');
    assert.ok(rBud.fired.some(x => x.id === 'p_ev_ai' && x.status === 'deferred'));
    assert.ok(m.deferred.some(d => d.dedupeKey === 'event:ev_surp'));
    // Clear deferral and reset p_ev_ai to verify live firing once budget allows
    m.deferred = [];
    delete m.photoState.img_00000006;
    s.budget.perMessage = 0;
    const r2 = await IDX.evaluatePhotoTriggers();
    assert.equal(aiCalls, 1);
    assert.deepEqual(r2.fired.map(x => x.id), ['p_ev_ai']);
    assert.ok(r2.skipped.some(x => x.id === 'p_unlock' && x.why === 'already-fired'));
    assert.ok(r2.skipped.some(x => x.id === 'p_repeat' && x.why === 'already-this-turn'));

    // Next turn: triggerOnce:false refires and deduplicates inbox suggestion
    m.turn++;
    const r3 = await IDX.evaluatePhotoTriggers();
    assert.deepEqual(r3.fired.map(x => x.id), ['p_repeat']);
    assert.equal(m.photoSuggestions.length, 2, 'deduplicated');

    // photoSuggestionAction
    const sg = m.photoSuggestions.find(x => x.photoId === 'p_inbox');
    assert.equal(await IDX.photoSuggestionAction(sg.id, 'unlock'), true);
    assert.equal(m.photoState.img_00000004.revealState, 'released');
    assert.equal(m.photoSuggestions.length, 1);
});

test('P4C.1: recordPhotoViewed (onViewed flag/knows/beat/eventId, once, onceGlobal, gate & postMessage)', async () => {
    const { m, lib } = resetSt();
    m.events = [{ id: 'ev_clue', name: 'Clue Found', mode: 'suggest', prompt: 'clue', enabled: true, state: {}, timing: {}, conditions: {} }];
    lib.items = [
        {
            id: 'clue1', assetId: 'img_c1000001', key: '/user/images/PhoneSim_chat_st4c/clue1.png',
            url: '/user/images/PhoneSim_chat_st4c/clue1.png', kind: 'photo', owner: 'alice', share: 'public',
            circuit: 'chat', revealState: 'released',
            onViewed: { enabled: true, flag: 'saw_clue', knows: 'Bob kept the gala stub', knowsAbout: 'bob', beat: 'Alice noticed the torn stub.', eventId: 'ev_clue', once: true },
        },
        {
            id: 'locked1', assetId: 'img_c1000002', key: '/user/images/PhoneSim_chat_st4c/locked1.png',
            kind: 'photo', owner: 'alice', share: 'public', circuit: 'chat', revealState: 'locked',
            onViewed: { enabled: true, flag: 'should_not_set' },
        },
        {
            id: 'priv1', assetId: 'img_c1000003', key: '/user/images/PhoneSim_chat_st4c/priv1.png',
            kind: 'photo', owner: 'alice', share: 'private', circuit: 'chat', revealState: 'released',
            onViewed: { enabled: true, flag: 'priv_seen' },
        },
        {
            id: 'other1', assetId: 'img_c1000004', key: '/user/images/PhoneSim_chat_other/o.png',
            kind: 'photo', owner: 'shared', share: 'public', circuit: 'other',
            onViewed: { enabled: true, flag: 'other_seen' },
        },
        {
            id: 'glob1', assetId: 'img_c1000005', key: '/user/images/PhoneSim_chat_st4c/g.png',
            kind: 'photo', owner: 'shared', share: 'public', circuit: 'chat',
            onViewed: { enabled: true, beat: 'First finder only.', once: true, onceGlobal: true },
        },
    ];

    // Blocked cases
    assert.equal((await IDX.recordPhotoViewed('locked1', 'alice')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('priv1', 'bob')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('other1', 'alice')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('clue1', 'nobody')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('clue1', '__proto__')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('__proto__', 'alice')).ok, false);
    assert.deepEqual(m.flags, []);

    // dryRun
    const dr = await IDX.recordPhotoViewed('clue1', 'alice', { dryRun: true });
    assert.equal(dr.ok, true);
    assert.equal(dr.hookWouldFire, true);
    assert.deepEqual(m.flags, []);

    // Live view by alice
    const v1 = await IDX.api.recordPhotoViewed('clue1', 'alice');
    assert.equal(v1.ok, true);
    assert.equal(v1.hookFired, true);
    assert.ok(Array.isArray(m.flags) && m.flags.includes('saw_clue'));
    assert.ok(m.minds.alice.facts.some(f => f.text === 'Bob kept the gala stub'));
    assert.ok(m.cast.alice.knows.bob.some(k => k.text === 'Bob kept the gala stub'));
    assert.ok(m.queue.some(q => q.text === 'Alice noticed the torn stub.'));
    assert.equal(v1.effects.eventStatus, 'suggested');
    assert.ok(m.photoState.img_c1000001.viewedBy[m.cast.alice.uid]);

    // Second view by alice does not re-fire; view by carol DOES fire (per-viewer once)
    const qLen = m.queue.length;
    const v2 = await IDX.recordPhotoViewed('clue1', 'alice');
    assert.equal(v2.hookFired, false);
    assert.equal(m.queue.length, qLen);
    const v3 = await IDX.recordPhotoViewed('clue1', 'carol');
    assert.equal(v3.hookFired, true);

    // onceGlobal fires only for the first viewer
    assert.equal((await IDX.recordPhotoViewed('glob1', 'alice')).hookFired, true);
    assert.equal((await IDX.recordPhotoViewed('glob1', 'bob')).hookFired, false);

    // d.phx === 'photoview' enforces origin + ownerMatches() and falls through empty d.id to d.key/d.src
    IDX.state.pop.pov = 'alice';
    const popWin = {};
    elements.set('#phx-popout iframe.phx-pop-frame', { contentWindow: popWin });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'photoview', frameId: 'popout', id: 'priv1' } });
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'photoview', frameId: 'popout', owner: 'bob', id: 'priv1' } });
    windowObj.dispatch('message', { source: popWin, origin: 'https://evil.example', data: { phx: 'photoview', frameId: 'popout', owner: 'alice', id: 'priv1' } });
    await new Promise(r => setTimeout(r, 10));
    assert.ok(!m.flags.includes('priv_seen'), 'missing/mismatched owner or wrong origin must be ignored');
    const privItem = lib.items.find(x => x.id === 'priv1');
    windowObj.dispatch('message', { source: popWin, origin: 'http://127.0.0.1:8000', data: { phx: 'photoview', frameId: 'popout', owner: 'alice', id: '', key: '   ', src: privItem.key } });
    await new Promise(r => setTimeout(r, 10));
    assert.ok(m.flags.includes('priv_seen'));
});

test('P4C.1: persistent aliases in resolveAsset, [SOCIAL:id], PHX.images.get, and splitPictures', async () => {
    const { m, lib } = resetSt();
    const disk = makeDisk();
    const canonFile = `char__photo__sunset__${sha(PNG_A).slice(0, 8)}.png`;
    const canonKey = V.keyOf(V.chatFolder('st4c'), canonFile);
    const assetId = 'img_' + sha(PNG_A).slice(0, 8);
    disk.putImg(V.chatFolder('st4c'), canonFile, PNG_A);
    const oldKey = '/user/images/PhoneSim_chat_st4c/alice__PHOTO__old_sunset.png';
    disk.putJson(V.indexFile('st4c'), {
        v: 2,
        items: { [canonKey]: { assetId, id: 'sunset-new', owner: 'alice', ownerUid: m.cast.alice.uid, kind: 'photo', share: 'public', desc: 'Sunset' } },
        files: { [canonKey]: { hash: sha(PNG_A), size: PNG_A.length, assetId } },
        aliases: { 'old-sunset': assetId, 'older-sunset': 'old-sunset', [oldKey]: assetId },
    });
    setFetch(disk.handler);
    lib.storeLoaded = false;
    await IDX.scanMedia();
    const eng = IDX.rebuildEngine();

    assert.equal(IDX.resolveAsset(assetId).key, canonKey);
    assert.equal(IDX.resolveAsset('old-sunset').key, canonKey);
    assert.equal(IDX.resolveAsset('older-sunset').key, canonKey);
    assert.equal(IDX.resolveAsset(oldKey).key, canonKey);
    assert.equal(IDX.resolveAsset('constructor'), null);

    // [SOCIAL:old-sunset] renders the canonical URL
    const th = eng.parseThread('[[PHONE:ALICE:WITH=bob]]\n[alice] 10:00** [SOCIAL:old-sunset]');
    const html = eng.renderPhone(th, {});
    assert.ok(html.includes(canonFile), '[SOCIAL:old-sunset] resolved to canonical file');

    // Locking the asset blocks the alias too
    m.photoState[assetId] = { revealState: 'locked' };
    assert.equal(eng.photoUrl('old-sunset', 'alice', 'alice'), '');
    delete m.photoState[assetId];

    // PHX.images.get resolves persistent store.aliases (including multi-hop and legacy URL)
    m.appProfiles['x-gal'] = { label: 'Gal', permissions: { images: 'allow' } };
    const expectedData = 'data:image/png;base64,' + PNG_A.toString('base64');
    assert.equal((await IDX.dispatchAppBridge({ appId: 'x-gal', owner: 'alice', method: 'images.get', payload: { id: 'old-sunset' } })).result, expectedData);
    assert.equal((await IDX.dispatchAppBridge({ appId: 'x-gal', owner: 'alice', method: 'images.get', payload: { id: 'older-sunset' } })).result, expectedData);
    assert.equal((await IDX.dispatchAppBridge({ appId: 'x-gal', owner: 'alice', method: 'images.get', payload: { id: oldKey } })).result, expectedData);

    // splitPictures preserves aliases
    const count = await IDX.splitPictures();
    assert.equal(count, 1);
    const newStoreId = IDX.state.store.chatId;
    assert.notEqual(newStoreId, 'st4c');
    const newIdx = disk.getJson(V.indexFile(newStoreId));
    assert.equal(newIdx.aliases['old-sunset'], assetId);
    assert.equal(newIdx.aliases[oldKey], assetId);
});

test('P4C.1: buildVirtualTree, filterAssets, buildStoreZip (PKZIP + python3 zipfile), and exportMediaZip', async () => {
    const { m, s, lib } = resetSt();
    s.ai.customKey = 'sk-SUPER-SECRET-API-KEY';
    const items = [
        { id: 'a1', assetId: 'img_11111111', key: '/user/images/PhoneSim_chat_st4c/a1.png', ownerUid: m.cast.alice.uid, subjects: [m.cast.alice.uid, m.cast.bob.uid], kind: 'photo', desc: 'Harbor walk', narrativeNote: 'hidden-note-xyz', sha256: sha(PNG_A), circuit: 'chat', revealState: 'released' },
        { id: 'a2', assetId: 'img_22222222', key: '/user/images/PhoneSim_chat_st4c/a2.png', owner: 'shared', eventIds: ['gala'], kind: 'photo', desc: 'Gala clue', sha256: sha(PNG_A), circuit: 'chat', revealState: 'locked', triggers: [{ type: 'storyDay', op: 'gte', n: 9 }] },
        { id: 'a3', assetId: 'img_33333333', key: '/user/images/PhoneSim_chat_st4c/a3.png', owner: 'shared', appId: 'x-bounty', kind: 'scene', desc: 'Banner', sha256: sha(PNG_B), circuit: 'chat' },
        { id: 'a4', assetId: 'img_44444444', key: '/user/images/PhoneSim_inbox/drop.png', folder: V.INBOX_FOLDER, kind: 'photo', desc: 'Drop', circuit: 'inbox' },
        { id: 'l1', assetId: 'img_55555555', key: '/user/images/PhoneSim_library/l1.png', owner: 'shared', kind: 'profile', desc: 'Avatar', sha256: sha(PNG_C), circuit: 'library' },
        { id: 'o1', key: '/user/images/PhoneSim_chat_other/o1.png', owner: 'shared', kind: 'photo', desc: 'Other', circuit: 'other' },
    ];
    const tree = AM.buildVirtualTree(items, { m, scope: 'all' });
    assert.equal(tree.total, 5);
    assert.equal(tree.byPath['chat'].count, 4);
    assert.equal(tree.byPath['chat/characters/alice/roll'].count, 1);
    assert.equal(tree.byPath['chat/events/gala/evidence'].count, 1);
    assert.equal(tree.byPath['chat/apps/x-bounty/assets'].count, 1);
    assert.equal(tree.byPath['chat/inbox'].count, 1);
    assert.equal(tree.byPath['library/ui/avatars'].count, 1);

    assert.deepEqual(AM.filterAssets(items, { status: 'locked', m }).map(x => x.id), ['a2']);
    assert.deepEqual(AM.filterAssets(items, { status: 'armed', m }).map(x => x.id), ['a2']);
    assert.deepEqual(AM.filterAssets(items, { status: 'duplicates', m }).map(x => x.id), ['a1', 'a2']);
    assert.deepEqual(AM.filterAssets(items, { status: 'unused', usedIds: new Set(['a1', 'a3', 'l1']), m }).map(x => x.id), ['a2', 'a4']);
    assert.deepEqual(AM.filterAssets(items, { folder: 'chat/events', m }).map(x => x.id), ['a2']);
    assert.deepEqual(AM.filterAssets(items, { owner: 'bob', m }).map(x => x.id), ['a1'], 'matches subjects');
    assert.equal(AM.filterAssets(items, { query: 'hidden-note-xyz', m }).length, 0);
    assert.equal(AM.filterAssets(items, { query: 'hidden-note-xyz', m, includeNotes: true }).length, 1);

    // buildStoreZip: UTF-8, duplicate dedup, leading slash/backslash sanitization, zip-slip rejection, limits
    const zipBytes = AM.buildStoreZip([
        { path: 'characters/alice/café-写真.png', data: PNG_A, mtime: new Date('2026-05-03T12:30:10Z') },
        { path: '/shared\\dup.txt', data: 'first' },
        { path: 'shared/dup.txt', data: 'second' },
    ]);
    const parsed = parseZipNode(zipBytes);
    assert.deepEqual(parsed.map(x => x.name), ['characters/alice/café-写真.png', 'shared/dup.txt', 'shared/dup-2.txt']);
    assert.deepEqual(parsed[0].data, PNG_A);
    assert.equal(parsed[1].data.toString('utf8'), 'first');
    assert.equal(parsed[2].data.toString('utf8'), 'second');

    // Verify with python3 zipfile in-memory via stdin (zero temp files on disk)
    const py = spawnSync('python3', ['-c', 'import io, sys, zipfile; z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; print("\\n".join(z.namelist()))'], { input: Buffer.from(zipBytes), encoding: 'utf8' });
    assert.equal(py.status, 0, py.stderr || String(py.error || 'python3 unavailable'));
    assert.deepEqual(py.stdout.trim().split('\n'), ['characters/alice/café-写真.png', 'shared/dup.txt', 'shared/dup-2.txt']);

    assert.throws(() => AM.buildStoreZip([{ path: '../evil.txt', data: 'x' }]));
    assert.throws(() => AM.buildStoreZip([{ path: 'a\\..\\evil.txt', data: 'x' }]));
    assert.throws(() => AM.buildStoreZip([{ path: 'a\0b.txt', data: 'x' }]));
    assert.equal(parseZipNode(AM.buildStoreZip([{ path: '../evil.txt', data: 'x' }], { rejectUnsafe: false }))[0].name, 'evil.txt');
    assert.throws(() => AM.buildStoreZip([{ path: 'big.bin', data: new Uint8Array(200) }], { maxBytes: 100 }));
    assert.throws(() => AM.buildStoreZip(new Array(65535)));
    assert.throws(() => AM.buildStoreZip(new Array(65536)));

    // exportMediaZip excludes other chats, library (when scope='chat'), and API keys
    const disk = makeDisk();
    disk.putImg(V.chatFolder('st4c'), 'a1.png', PNG_A);
    disk.putImg(V.chatFolder('st4c'), 'a3.png', PNG_B);
    disk.putImg(V.LIB_FOLDER, 'l1.png', PNG_C);
    disk.putImg(V.chatFolder('other'), 'o1.png', PNG_C);
    setFetch(disk.handler);
    lib.items = items;
    const exp = await IDX.exportMediaZip({ scope: 'chat', includeManifest: true });
    assert.equal(exp.ok, true);
    assert.equal(exp.count, 2);
    assert.equal(exp.skipped.length, 1); // a2.png missing on disk
    const expEntries = parseZipNode(new Uint8Array(await exp.blob.arrayBuffer()));
    assert.ok(expEntries.some(e => e.name === 'characters/alice/roll/a1.png'));
    assert.ok(expEntries.some(e => e.name === 'apps/x-bounty/assets/a3.png'));
    assert.ok(!expEntries.some(e => e.name.includes('o1.png') || e.name.includes('l1.png')));
    const mf = expEntries.find(e => e.name === 'manifest.json').data.toString('utf8');
    assert.ok(!mf.includes('sk-SUPER-SECRET-API-KEY'));
    assert.ok(!mf.includes('Victor Kaine'));

    // Non-vacuous M17 + P4C.2 #5: secret name & hidden-mystery redaction across all manifest fields and ZIP paths
    const secFile = 'victor-kaine-dock.png';
    disk.putImg(V.chatFolder('st4c'), secFile, PNG_C);
    m.cast.phantom = { id: 'phantom', name: 'Phantom', kind: 'mystery', mystery: { hideFromMe: true, linkedTo: 'carol', truth: 'PHANTOM_VAULT_TRUTH', revealed: false } };
    lib.items = [{
        id: 'kaine-id', assetId: 'img_' + sha(PNG_C).slice(0, 8),
        key: V.keyOf(V.chatFolder('st4c'), secFile), url: V.keyOf(V.chatFolder('st4c'), secFile),
        circuit: 'chat', owner: 'alice', subjects: ['phantom'], kind: 'photo', share: 'private',
        desc: 'Photo of Victor Kaine at pier',
        narrativeNote: 'Carol met Victor Kaine with PHANTOM_VAULT_TRUTH',
        tags: ['harbor', 'kaine', 'Victor Kaine'],
        aliases: ['safe-alias', 'victor-kaine', 'Victor%20Kaine', 'bad%E0%A4%A', 'kaine_old'],
        virtualPath: 'shared/kaine-folder/safe', virtualPathCustom: true,
        triggers: [{ type: 'flag', flag: 'kaine_seen' }, { type: 'location', words: 'Victor Kaine pier' }],
        onViewed: { flag: 'saw_kaine', knows: 'Victor Kaine fled', beat: 'Kaine spotted', knowsAbout: 'bob' },
        appId: 'x-kaine', eventIds: ['evt-kaine'], arcId: 'arc-kaine', triggerEventId: 'ev-kaine',
    }];
    const expSec = await IDX.exportMediaZip({ scope: 'chat', includeManifest: true });
    assert.equal(expSec.ok, true);
    assert.equal(expSec.count, 1);
    const secEntries = parseZipNode(new Uint8Array(await expSec.blob.arrayBuffer()));
    for (const en of secEntries) assert.ok(!/victor|kaine|phantom_vault_truth/i.test(en.name), `ZIP entry name leaked: ${en.name}`);
    const secMfRaw = secEntries.find(e => e.name === 'manifest.json').data.toString('utf8');
    assert.ok(!/victor|kaine|phantom_vault_truth|carol|%e0%a4%a/i.test(secMfRaw), `manifest leaked: ${secMfRaw}`);
    const secMf = JSON.parse(secMfRaw);
    assert.deepEqual(secMf.assets[0].aliases, ['safe-alias']);
    assert.equal(secMf.assets[0].virtualPath, 'shared/redacted/safe');
});

test('P4C.1: SHA-256 fallback, same-scope dedup (never library->chat), and write-verify-before-delete', async () => {
    // Pure-JS SHA-256 matches node:crypto (including Uint8Array subarray and UTF-8 text)
    for (const s of ['', 'abc', 'héllo 🌍', 'a'.repeat(55), 'b'.repeat(56), 'c'.repeat(63), 'd'.repeat(64), 'x'.repeat(1000)]) {
        assert.equal(V.sha256Text(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
    }
    const big = crypto.randomBytes(200);
    const sub = big.subarray(17, 143);
    assert.equal(AM.sha256Bytes(sub), sha(sub));
    const aligned = new Uint8Array(crypto.randomBytes(128));
    const u16 = new Uint16Array(aligned.buffer, 16, 20);
    const u16Bytes = Buffer.from(aligned.buffer, 16, 40);
    const dvView = new DataView(aligned.buffer, 19, 55);
    const dvBytes = Buffer.from(aligned.buffer, 19, 55);
    assert.equal(AM.sha256Bytes(u16), sha(u16Bytes));
    assert.equal(AM.sha256Bytes(dvView), sha(dvBytes));
    assert.equal(AM.crc32(u16), AM.crc32(u16Bytes));
    assert.equal(AM.crc32(dvView), AM.crc32(dvBytes));
    assert.equal(V.bytesToB64(u16), u16Bytes.toString('base64'));
    assert.equal(V.bytesToB64(dvView), dvBytes.toString('base64'));
    // Simulate plain-HTTP LAN where crypto.subtle is absent
    const origCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
        assert.equal(await V.sha256(new Blob([PNG_A])), sha(PNG_A));
    } finally {
        if (origCrypto) Object.defineProperty(globalThis, 'crypto', origCrypto);
    }

    const { m, lib } = resetSt();
    const disk = makeDisk();
    setFetch(disk.handler);

    // Upload to library, then upload identical bytes to chat: MUST NOT merge library -> chat!
    const libKey = await IDX.uploadPicture(makeFile(PNG_A, 'shared.png'), { owner: 'shared', scope: 'library', desc: 'lib dock', tags: ['lib-tag'] });
    const chatKey1 = await IDX.uploadPicture(makeFile(PNG_A, 'chat1.png'), { owner: 'alice', scope: 'chat', desc: 'chat dock', tags: ['t1'], subjects: ['alice'], id: 'dock-1' });
    assert.notEqual(chatKey1, libKey, 'chat upload keeps separate copy and never merges library -> chat');
    assert.ok(disk.images.get(V.LIB_FOLDER).size === 1);
    assert.deepEqual(disk.getJson(V.LIB_INDEX).items[libKey].tags, ['lib-tag'], 'library metadata untouched');

    // Second identical upload in the SAME chat scope reuses physical copy and merges tags/subjects/aliases/refs
    const uploadsBefore = disk.ops.filter(o => o.op === 'img-upload').length;
    const chatKey2 = await IDX.uploadPicture(makeFile(PNG_A, 'chat2.png'), { owner: 'alice', scope: 'chat', desc: 'chat dock 2', tags: ['t2'], subjects: ['bob'], id: 'dock-2' });
    assert.equal(chatKey2, chatKey1);
    assert.equal(disk.ops.filter(o => o.op === 'img-upload').length, uploadsBefore);
    const merged = lib.store.items[chatKey1];
    assert.deepEqual(merged.tags.sort(), ['t1', 't2']);
    assert.deepEqual(merged.subjects.sort(), [m.cast.alice.uid, m.cast.bob.uid].sort());
    assert.ok(lib.store.files[chatKey1].refs.includes('chat-4c'));
    assert.equal(lib.store.aliases['dock-2'], merged.assetId);
    assert.equal((disk.getJson(V.LIB_INDEX).aliases || {})['dock-2'], undefined, 'chat-only alias must not leak into LIB_INDEX');
    assert.equal(disk.getJson(V.indexFile('st4c')).aliases['dock-2'], merged.assetId);

    // moveVerifiedImage aborts delete on hash mismatch, 404, 500, and 0-byte readback
    const srcKey = V.keyOf(V.chatFolder('st4c'), 'src.png');
    disk.putImg(V.chatFolder('st4c'), 'src.png', PNG_B);
    for (const mode of ['mismatch', '404', '500', 'empty']) {
        const failDisk = makeDisk({
            onReadImage: async (folder, file) => {
                if (file !== 'dst.png') return null;
                if (mode === 'mismatch') return { ok: true, status: 200, blob: async () => new Blob([PNG_C]) };
                if (mode === '404') return { ok: false, status: 404 };
                if (mode === '500') return { ok: false, status: 500 };
                return { ok: true, status: 200, blob: async () => new Blob([]) };
            },
        });
        failDisk.putImg(V.chatFolder('st4c'), 'src.png', PNG_B);
        setFetch(failDisk.handler);
        await assert.rejects(() => V.moveVerifiedImage({ fromKey: srcKey, toFolder: V.chatFolder('st4c'), toName: 'dst', format: 'png' }));
        assert.equal(failDisk.ops.filter(o => o.op === 'img-delete').length, 0, `no delete on ${mode}`);
        assert.ok(failDisk.images.get(V.chatFolder('st4c')).has('src.png'));
    }

    // moveVerifiedImage saves manifest (onCommit) BEFORE deleting, and refuses library -> chat delete & shared-branch delete
    const order = [];
    const okDisk = makeDisk({ onDeleteImage: async () => { order.push('delete'); return null; } });
    okDisk.putImg(V.chatFolder('st4c'), 'src.png', PNG_B);
    okDisk.putImg(V.LIB_FOLDER, 'libsrc.png', PNG_B);
    setFetch(okDisk.handler);
    const mvShared = await V.moveVerifiedImage({
        fromKey: srcKey, toFolder: V.chatFolder('st4c'), toName: 'dst1', format: 'png',
        isSharedBranch: true,
    });
    assert.equal(mvShared.deleted, false);
    assert.equal(mvShared.deleteSkippedReason, 'shared-branch');

    const mvOk = await V.moveVerifiedImage({
        fromKey: srcKey, toFolder: V.chatFolder('st4c'), toName: 'dst2', format: 'png',
        onCommit: async () => { order.push('commit'); },
    });
    assert.equal(mvOk.deleted, true);
    assert.deepEqual(order, ['commit', 'delete']);

    await assert.rejects(() => V.moveVerifiedImage({
        fromKey: V.keyOf(V.LIB_FOLDER, 'libsrc.png'),
        existingToKey: V.keyOf(V.chatFolder('st4c'), 'dst2.png'),
    }));

    // applySchemaName uses canonical name + write-verify + persistent aliases + rewriteRefs
    const asDisk = makeDisk();
    const legKey = V.keyOf(V.chatFolder('st4c'), 'alice__PHOTO__pier_walk.png');
    asDisk.putImg(V.chatFolder('st4c'), 'alice__PHOTO__pier_walk.png', PNG_C);
    setFetch(asDisk.handler);
    lib.storeLoaded = false;
    await IDX.state.store.refresh();
    await IDX.scanMedia();
    m.rules = [{ id: 'rp', then: { action: 'photo', photo: legKey } }];
    const renamedKey = await IDX.applySchemaName(legKey);
    assert.equal(renamedKey, V.keyOf(V.chatFolder('st4c'), `char__photo__pier-walk__${sha(PNG_C).slice(0, 8)}.png`));
    assert.equal(lib.store.aliases[legKey], 'img_' + sha(PNG_C).slice(0, 8));
    assert.equal(m.rules[0].then.photo, renamedKey);
    assert.ok(!asDisk.images.get(V.chatFolder('st4c')).has('alice__PHOTO__pier_walk.png'));
});

test('P4C.1: auditStorageHealth, planSafeMigration (dry-run), applySafeMigration (incl. chatEpoch abort), and rebuildMediaIndexFromDisk', async () => {
    const { m, M, lib } = resetSt();
    // Restore real save for migration test
    M.save = MEM.PhoneMemory.prototype.save.bind(M);
    const cf = AM.chatFiles('chat-4c', { storeId: 'st4c' });
    const chatDir = V.chatFolder('st4c');
    const disk = makeDisk();
    const k1 = V.keyOf(chatDir, 'alice__PHOTO__beach.png');
    const k2 = V.keyOf(chatDir, 'alice__PHOTO__beach_copy.png');
    const kOrphan = V.keyOf(chatDir, 'orphan.png');
    const kLib = V.keyOf(V.LIB_FOLDER, `shared__photo__beach__${sha(PNG_A).slice(0, 8)}.png`);
    disk.putImg(chatDir, 'alice__PHOTO__beach.png', PNG_A);
    disk.putImg(chatDir, 'alice__PHOTO__beach_copy.png', PNG_A);
    disk.putImg(chatDir, 'orphan.png', PNG_B);
    disk.putImg(V.LIB_FOLDER, `shared__photo__beach__${sha(PNG_A).slice(0, 8)}.png`, PNG_A); // same hash as chat, must NOT merge library->chat
    disk.putImg('PhoneSim_legacy-4c_alice', 'old.png', PNG_C);
    disk.putImg(V.INBOX_FOLDER, 'char-alice__evt-gala__when-day6__photo__note.png', PNG_C);
    disk.putJson(cf.legacyMemory, { version: 2, chatId: 'chat-4c', notes: ['old'] });
    lib.store.items = {
        [k1]: { id: 'beach', owner: 'alice', kind: 'photo', desc: 'beach' },
        [k2]: { id: 'beach-copy', owner: 'alice', kind: 'photo', desc: 'beach copy' },
        [V.keyOf(chatDir, 'ghost.png')]: { id: 'ghost', kind: 'photo' },
    };
    lib.store.files = {
        [k1]: { hash: sha(PNG_A), size: PNG_A.length },
        [k2]: { hash: sha(PNG_A), size: PNG_A.length },
        [kLib]: { hash: sha(PNG_A), size: PNG_A.length },
    };
    m.rules = [{ id: 'r1', then: { action: 'photo', photo: k2 } }, { id: 'r2', then: { action: 'photo', photo: '/user/images/PhoneSim_chat_st4c/missing.png' } }];
    setFetch(disk.handler);

    // Audit is strictly read-only
    const audit = await IDX.auditStorageHealth({ checkDisk: true });
    assert.equal(disk.writes().length, 0, 'audit performs zero writes');
    assert.equal(audit.ok, false);
    assert.equal(audit.duplicates.length, 1);
    assert.equal(audit.duplicates[0].scope, 'chat');
    assert.ok(!audit.duplicates[0].remove.includes(kLib), 'never flags library file to merge into chat');
    assert.ok(audit.orphans.some(o => o.key === kOrphan));
    assert.ok(audit.brokenRefs.some(b => b.where === 'rule:r2'));
    assert.ok(audit.legacyFolders.some(f => f.folder === 'PhoneSim_legacy-4c_alice'));
    assert.ok(audit.legacyFiles.some(f => f.name === cf.legacyMemory));
    assert.ok(audit.legacyNames.some(n => n.key === k1));
    assert.ok(audit.drift.some(d => d.kind === 'missing-on-disk' && d.key.endsWith('ghost.png')));

    // Plan is strictly dry-run (zero writes)
    const plan = await IDX.planSafeMigration({ renameLegacy: true, dedup: true, migrateFiles: true, importInbox: true });
    assert.equal(disk.writes().length, 0, 'plan performs zero writes');
    assert.ok(plan.actions.some(a => a.kind === 'migrate-memory'));
    assert.ok(plan.actions.some(a => a.kind === 'dedup'));
    assert.ok(plan.actions.some(a => a.kind === 'rename-canonical'));
    assert.ok(plan.actions.some(a => a.kind === 'move-legacy'));
    assert.ok(plan.actions.some(a => a.kind === 'import-inbox'));

    // Inject a malicious library -> chat action and verify applySafeMigration skips it
    plan.actions.unshift({ id: 'evil', kind: 'dedup', from: kLib, to: k1, scope: 'chat', hash: sha(PNG_A) });

    // Wrong chatId rejected
    const badChat = await IDX.applySafeMigration(Object.assign({}, plan, { chatId: 'other-chat' }));
    assert.equal(badChat.ok, false);
    assert.equal(badChat.aborted, true);
    assert.equal(disk.writes().length, 0);

    // Apply executes backup first, skips library->chat, rewrites refs, keeps library intact
    const res = await IDX.applySafeMigration(plan);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.ok(disk.files.has(cf.backup), 'rolling backup written');
    assert.equal(disk.ops[0].name, cf.backup, 'backup is the very first write');
    assert.ok(res.skipped.some(x => x.id === 'evil' && x.reason === 'refused-library-to-chat'));
    assert.ok(disk.images.get(V.LIB_FOLDER).size === 1, 'library file untouched');
    assert.ok(res.aliasesAdded > 0);
    assert.ok(m.rules[0].then.photo.includes('__photo__beach__'), `rule ref rewritten: ${m.rules[0].then.photo}`);
    assert.ok(disk.files.has(cf.memory));
    assert.ok(disk.files.has(cf.legacyMemory), 'legacy memory kept');

    // chatEpoch abort mid-migration stops before deleting/committing (and reaches img-upload)
    disk.putImg(chatDir, 'abort_me.png', PNG_B);
    const abortPlan = {
        id: 'mig_abort', chatId: 'chat-4c', storeId: 'st4c',
        actions: [{ id: 'a1', kind: 'rename-canonical', from: V.keyOf(chatDir, 'abort_me.png'), to: V.keyOf(chatDir, `shared__photo__abort__${sha(PNG_B).slice(0, 8)}.png`), scope: 'chat', hash: sha(PNG_B) }],
    };
    const abortDisk = makeDisk({
        onUploadImage: async () => { IDX.state.chatEpoch++; return null; },
    });
    abortDisk.putImg(chatDir, 'abort_me.png', PNG_B);
    setFetch(abortDisk.handler);
    const badStore = await IDX.applySafeMigration(Object.assign({}, abortPlan, { storeId: 'wrong-store' }));
    assert.equal(badStore.ok, false);
    assert.equal(badStore.aborted, true);
    assert.equal(abortDisk.writes().length, 0);
    const abRes = await IDX.applySafeMigration(abortPlan);
    assert.equal(abRes.ok, false);
    assert.equal(abRes.aborted, true);
    assert.equal(abortDisk.ops.filter(o => o.op === 'img-upload').length, 1, 'reached upload before aborting');
    assert.equal(abortDisk.ops.filter(o => o.op === 'img-delete').length, 0);

    // rebuildMediaIndexFromDisk: dryRun + live, preserves existing metadata & aliases
    const rbDisk = makeDisk();
    const keepFile = `char__photo__keep__${sha(PNG_A).slice(0, 8)}.png`;
    const keepKey = V.keyOf(chatDir, keepFile);
    rbDisk.putImg(chatDir, keepFile, PNG_A);
    rbDisk.putImg(V.INBOX_FOLDER, 'char-bob__evt-gala__when-day7__photo__keycard.png', PNG_B);
    setFetch(rbDisk.handler);
    lib.store = {
        v: 2,
        items: { [keepKey]: { assetId: 'img_' + sha(PNG_A).slice(0, 8), sha256: sha(PNG_A), bytes: PNG_A.length, bucket: 'char', owner: 'alice', ownerUid: m.cast.alice.uid, desc: 'Custom user desc', narrativeNote: 'Keep me!' } },
        files: { [keepKey]: { hash: sha(PNG_A), size: PNG_A.length } },
        aliases: { 'legacy-keep': 'img_' + sha(PNG_A).slice(0, 8) },
        redirects: {}, tidied: {}, dismissed: {}, registry: {},
    };
    const rbDry = await IDX.rebuildMediaIndexFromDisk({ scope: 'chat', dryRun: true });
    assert.equal(rbDry.ok, true);
    assert.equal(rbDry.added, 1);
    assert.equal(rbDry.preserved, 1);
    assert.equal(rbDisk.writes().length, 0);

    const rbLive = await IDX.rebuildMediaIndexFromDisk({ scope: 'chat', dryRun: false });
    assert.equal(rbLive.ok, true);
    assert.equal(rbLive.added, 1);
    assert.equal(rbLive.preserved, 1);
    assert.equal(rbLive.total, 2);
    assert.equal(lib.store.items[keepKey].narrativeNote, 'Keep me!');
    assert.equal(lib.store.aliases['legacy-keep'], 'img_' + sha(PNG_A).slice(0, 8));
    const inboxKey = V.keyOf(V.INBOX_FOLDER, 'char-bob__evt-gala__when-day7__photo__keycard.png');
    assert.equal(lib.store.items[inboxKey].ownerUid, m.cast.bob.uid);
    assert.equal(lib.store.items[inboxKey].sha256, sha(PNG_B));
    assert.equal(lib.store.items[inboxKey].triggers[0].n, 7);
});

/* ------------------------------------------------------------------ Phase 4C-1 Core Fixer Regression Tests */

test('P4C.1-fix H1, H2, H3, L2, L3, M2, M3, L11: memory apps split, backup binding, legacy pointer, and save ordering', async () => {
    resetSt();
    const cid = 'chat-h123';
    const cf = AM.chatFiles(cid);
    let readHook = null;
    let uploadHook = null;
    const disk = makeDisk({
        onReadFile: (name, init) => (readHook ? readHook(name, init) : undefined),
        onUploadFile: body => (uploadHook ? uploadHook(body) : null),
    });
    setFetch(disk.handler);
    stCtx.chatMetadata = {};

    // Seed a split memory with backup (v1 apps), then update apps to v2 without overwriting backup
    const M1 = new MEM.PhoneMemory();
    const m1 = await M1.open(cid);
    m1.cast.alice = { id: 'alice', name: 'Alice' };
    m1.appProfiles['x-radio'] = { label: 'Radio', js: 'console.log("v1");' };
    await M1.save(true, { backup: true, throwOnError: true });
    const bakV1 = disk.files.get(cf.backup);
    m1.appProfiles['x-radio'].js = 'console.log("v2-healthy");';
    await M1.save(true, { throwOnError: true });
    const appsV2 = disk.files.get(cf.apps);
    assert.ok(appsV2.includes('v2-healthy'));

    const origErr = console.error; console.error = () => {};
    try {
        // H1: transient 500 on apps.json must NOT recover stale backup or overwrite healthy apps.json
        readHook = name => (name === cf.apps ? { ok: false, status: 500, text: async () => 'boom' } : undefined);
        const writes0 = disk.writes().length;
        const M500 = new MEM.PhoneMemory();
        assert.equal(await M500.open(cid), null);
        assert.ok(M500.loadError);
        assert.equal(M500.recoveredFromBackup, false);
        assert.equal(disk.writes().length, writes0);
        assert.equal(disk.files.get(cf.apps), appsV2);

        // H1: network error (null response -> status 0) on apps.json must fail closed, not treat as 404
        readHook = name => (name === cf.apps ? null : undefined);
        const rdNull = await V.readJsonDetailed(cf.apps);
        assert.equal(rdNull.status, 0);
        assert.equal(rdNull.ok, false);
        const MNull = new MEM.PhoneMemory();
        assert.equal(await MNull.open(cid), null);
        assert.equal(MNull.loadError.status, 0);
        readHook = null;

        // H1: corrupt apps.json recovers from backup and sets recoveredChecksum so next routine save does NOT clobber backup
        disk.files.set(cf.apps, '{broken apps');
        const MCor = new MEM.PhoneMemory();
        const mCor = await MCor.open(cid);
        assert.ok(mCor);
        assert.equal(MCor.recoveredFromBackup, true);
        assert.equal(mCor.appProfiles['x-radio'].js, 'console.log("v1");');
        const bakUploadsBefore = disk.ops.filter(o => o.op === 'file-upload' && o.name === cf.backup).length;
        mCor.notes.push('after-recovery');
        await MCor.save(true, { throwOnError: true });
        assert.equal(disk.ops.filter(o => o.op === 'file-upload' && o.name === cf.backup).length, bakUploadsBefore, 'backup not immediately overwritten after apps recovery');
        assert.equal(disk.files.get(cf.backup), bakV1);

        // H2: unsupported apps.json schema (phonesim-apps/v2) fails closed even when v1 backup exists
        const v2Doc = JSON.stringify({ schema: 'phonesim-apps/v2', appProfiles: { 'x-radio': { js: 'future' } } });
        disk.files.set(cf.apps, v2Doc);
        const MV2 = new MEM.PhoneMemory();
        assert.equal(await MV2.open(cid), null);
        assert.ok(MV2.loadError);
        assert.equal(MV2.recoveredFromBackup, false);
        assert.equal(disk.files.get(cf.apps), v2Doc);

        // H2: fork with unsupported v2 apps.json also fails closed
        stCtx.chatMetadata = { phonesim: { file: cf.memory, appsFile: cf.apps } };
        const MForkV2 = new MEM.PhoneMemory();
        assert.equal(await MForkV2.open('chat-h123-fork-v2'), null);
        assert.ok(MForkV2.loadError);

        // H2: missing apps.json without backup fails closed (both direct open and branch fork)
        disk.files.delete(cf.apps);
        disk.files.delete(cf.backup);
        stCtx.chatMetadata = {};
        const MMiss = new MEM.PhoneMemory();
        assert.equal(await MMiss.open(cid), null);
        assert.ok(MMiss.loadError);
        stCtx.chatMetadata = { phonesim: { file: cf.memory, appsFile: cf.apps } };
        const MForkMiss = new MEM.PhoneMemory();
        assert.equal(await MForkMiss.open('chat-h123-fork-miss'), null);
        assert.ok(MForkMiss.loadError);

        // H2: mergeMemoryApps preserves appsSplit when appsDoc is invalid; verifyBackupSnapshot rejects appsSplit:1 without apps
        const slim = { chatId: cid, appsSplit: 1, cast: {} };
        AM.mergeMemoryApps(slim, null);
        assert.equal(slim.appsSplit, 1);
        const noAppsSnap = { schema: 'phonesim-backup/v1', v: 2, chatId: cid, at: 1, memory: { chatId: cid, appsSplit: 1, cast: {} } };
        noAppsSnap.checksum = V.sha256Text(AM.canonicalJson({ chatId: cid, memory: noAppsSnap.memory }));
        assert.equal(AM.verifyBackupSnapshot(noAppsSnap, cid).ok, false);

        // L2: chatId is bound into backup checksum (forging doc.chatId fails even with matching expectedChatId)
        const parsedBak = JSON.parse(bakV1);
        assert.equal(AM.verifyBackupSnapshot(parsedBak, cid).ok, true);
        const forged = Object.assign({}, parsedBak, { chatId: 'other-chat' });
        assert.equal(AM.verifyBackupSnapshot(forged, 'other-chat').ok, false);
        // Legacy unbound backup accepted only when doc.memory.chatId === doc.chatId
        const legMem = { chatId: cid, cast: { alice: { id: 'alice', name: 'Alice' } } };
        const legSnap = { schema: parsedBak.schema, v: parsedBak.v, chatId: cid, at: 1, memory: legMem, checksum: V.sha256Text(AM.canonicalJson({ memory: legMem })) };
        assert.equal(AM.verifyBackupSnapshot(legSnap, cid).ok, true);
        assert.equal(AM.verifyBackupSnapshot(Object.assign({}, legSnap, { chatId: 'evil' }), 'evil').ok, false);

        // L3: loadMemoryFile rejects unsafe/non-phonesim pointer.file and pointer.appsFile
        disk.putJson('secret.json', { chatId: 'x', cast: { eve: { id: 'eve', name: 'Eve' } } });
        stCtx.chatMetadata = { phonesim: { file: 'secret.json' } };
        const MUnsafe = new MEM.PhoneMemory();
        assert.equal(await MUnsafe.open('chat-unsafe-ptr'), null);
        assert.ok(MUnsafe.loadError);
        stCtx.chatMetadata = { phonesim: { file: '../phonesim-evil.json' } };
        const MTrav = new MEM.PhoneMemory();
        assert.equal(await MTrav.open('chat-trav-ptr'), null);
        assert.ok(MTrav.loadError);
    } finally {
        console.error = origErr;
        readHook = null;
    }

    // H3: opening a legacy chat keeps chatMetadata.phonesim.file at legacyMemory until saved; branching before save inherits data
    const legCid = 'chat-legacy-h3';
    const lcf = AM.chatFiles(legCid);
    const legData = MEM.emptyMemory(legCid);
    legData.cast.alice = { id: 'alice', name: 'Legacy Alice' };
    disk.putJson(lcf.legacyMemory, legData);
    const legMeta = {};
    stCtx.chatMetadata = legMeta;
    const MLeg = new MEM.PhoneMemory();
    const mLeg = await MLeg.open(legCid);
    assert.equal(mLeg.cast.alice.name, 'Legacy Alice');
    assert.equal(legMeta.phonesim.file, lcf.legacyMemory, 'pointer stays on legacy file before canonical save');
    assert.equal(disk.files.has(lcf.memory), false);
    // Branch before saving
    stCtx.chatMetadata = JSON.parse(JSON.stringify(legMeta));
    const MBranch = new MEM.PhoneMemory();
    const mBr = await MBranch.open('chat-legacy-h3-br');
    assert.equal(mBr.cast.alice.name, 'Legacy Alice');
    await MBranch.flush();
    // Fallback via pointer.legacyFile when pointer.file points to missing canonical file
    stCtx.chatMetadata = { phonesim: { file: lcf.memory, legacyFile: lcf.legacyMemory } };
    const MBranch2 = new MEM.PhoneMemory();
    const mBr2 = await MBranch2.open('chat-legacy-h3-br2');
    assert.equal(mBr2.cast.alice.name, 'Legacy Alice');
    await MBranch2.flush();
    // Saving MLeg repoints legMeta.phonesim.file to canonical files.memory
    stCtx.chatMetadata = legMeta;
    await MLeg.save(true, { throwOnError: true });
    assert.equal(disk.files.has(lcf.memory), true);
    assert.equal(legMeta.phonesim.file, lcf.memory);

    // M3: save(true, { throwOnError: true }) rejects on 500 without poisoning the save queue; !sp.hasApps writes memory.json BEFORE clearing apps.json
    const ordCid = 'chat-ord-m3';
    const ocf = AM.chatFiles(ordCid);
    stCtx.chatMetadata = {};
    const MOrd = new MEM.PhoneMemory();
    const mOrd = await MOrd.open(ordCid);
    mOrd.cast.alice = { id: 'alice', name: 'Alice' };
    mOrd.appProfiles['x-a'] = { label: 'A', js: '1;' };
    await MOrd.save(true, { throwOnError: true });
    uploadHook = body => (body.name === ocf.memory ? { ok: false, status: 500, text: async () => 'disk full' } : null);
    const origErr2 = console.error; console.error = () => {};
    try {
        await assert.rejects(() => MOrd.save(true, { throwOnError: true }), /500/);
    } finally {
        console.error = origErr2;
        uploadHook = null;
    }
    delete mOrd.appProfiles['x-a'];
    disk.ops.length = 0;
    await MOrd.save(true, { throwOnError: true });
    const upNames = disk.ops.filter(o => o.op === 'file-upload').map(o => o.name);
    const memIdx = upNames.indexOf(ocf.memory);
    const appsIdx = upNames.indexOf(ocf.apps);
    assert.ok(memIdx >= 0 && appsIdx > memIdx, `expected memory.json before apps.json clear, got ${JSON.stringify(upNames)}`);

    // M2: _saveState is replaced per open() session so an in-flight save cannot clobber a new session's state
    const ssBefore = MOrd._saveState;
    let releaseUpload;
    const gate = new Promise(r => { releaseUpload = r; });
    mOrd.appProfiles['x-b'] = { label: 'B', js: 'old();' };
    uploadHook = async body => { if (body.name === ocf.apps) await gate; return null; };
    const inflight = MOrd.save(true, { throwOnError: true });
    // Re-open creates a distinct _saveState object
    const MOrd2 = MOrd;
    const openP = MOrd2.open('chat-ord-m3-other');
    await new Promise(r => setTimeout(r, 10));
    releaseUpload();
    await inflight;
    await openP;
    uploadHook = null;
    assert.notEqual(MOrd2._saveState, ssBefore);
    assert.equal(MOrd2._saveState.lastAppsSig, null);

    // L11: splitMemoryApps({ computeSig: false }) skips sync hash; buildBackupSnapshotAsync matches verifyBackupSnapshot
    const spNoSig = AM.splitMemoryApps({ chatId: 'c1', appProfiles: { 'x-a': { js: 'hi' } } }, { computeSig: false });
    assert.equal(spNoSig.hasApps, true);
    assert.equal(spNoSig.appsSig, null);
    const snapAsync = await AM.buildBackupSnapshotAsync({ chatId: 'c1', memoryJson: JSON.stringify(spNoSig.slim), appsJson: spNoSig.appsJson });
    assert.equal(AM.verifyBackupSnapshot(snapAsync, 'c1').ok, true);
});

test('P4C.1-fix H4 & P4C.2 #7: recoverFromBackup lifecycle, chatEpoch bump, pending timer, and save failure', async () => {
    const { lib } = resetSt({ chatId: 'chat-rec', storeId: 'st-rec' });
    const cid = 'chat-rec';
    const cf = AM.chatFiles(cid);
    let readHook = null;
    let uploadHook = null;
    const disk = makeDisk({
        onReadFile: name => (readHook ? readHook(name) : undefined),
        onUploadFile: body => (uploadHook ? uploadHook(body) : null),
    });
    setFetch(disk.handler);

    // Use a real PhoneMemory (not stubbed save)
    const M = new MEM.PhoneMemory();
    stCtx.chatMetadata = { phonesim_pictures: 'st-rec' };
    const m0 = await M.open(cid);
    m0.cast.alice = { id: 'alice', name: 'Alice', networks: { n1: { role: 'member' } } };
    m0.cast.carol = { id: 'carol', name: 'Carol', networks: { n1: { role: 'member' } } };
    m0.renamedIds = { ali: 'alice' };
    m0.networks = [{ id: 'n1', name: 'Crew', group: 'Crew' }];
    m0.photoSuggestions = [{ id: 'ps1', assetId: 'img_11111111', name: 'Clue' }];
    await M.save(true, { backup: true, throwOnError: true });
    // Now add an app after the backup so _hadAppsFile becomes true
    m0.appProfiles['x-later'] = { label: 'Later', js: 'later();' };
    m0.cast.bob = { id: 'bob', name: 'Bob' };
    m0.renamedIds = { bobby: 'bob' };
    await M.save(true, { throwOnError: true });
    assert.equal(M._saveState.hadAppsFile, true);
    IDX.state.memory = M;

    // Seed #rightSendForm and #phx-qbadge (to verify updateBadge runs) and a listener
    const hostEl = document.createElement('div');
    const badgeEl = document.createElement('div');
    badgeEl.id = 'phx-qbadge';
    badgeEl.innerHTML = 'STALE';
    elements.set('#rightSendForm', hostEl);
    elements.set('#phx-qbadge', badgeEl);
    let listenerCalls = 0;
    M.onChange(() => { listenerCalls++; });
    lib.raw = [];
    lib.scannedAt = Date.now();
    lib.scannedFor = 'st-rec';

    // Reject cross-chat chatId
    const cross = await IDX.recoverFromBackup({ chatId: 'other-chat' });
    assert.equal(cross.ok, false);
    const crossDirect = await M.recoverFromBackup('other-chat');
    assert.equal(crossDirect.ok, false);

    // Guard chatEpoch before committing
    readHook = async name => { if (name === cf.backup) IDX.state.chatEpoch++; return undefined; };
    const ab = await IDX.recoverFromBackup({ save: false });
    assert.equal(ab.ok, false);
    assert.ok(M.mem.cast.bob, 'aborted recovery must not overwrite live memory');
    readHook = null;

    // Schedule a pending debounced save, then recover with save: false -> timer must be cleared
    M.save(false);
    assert.ok(M._t, 'pending debounced timer scheduled');
    const writesBefore = disk.writes().length;
    const epochBefore = IDX.state.chatEpoch;
    IDX.state.undo = [{ label: 'stale', chatId: cid }];
    const r = await IDX.recoverFromBackup({ save: false });
    assert.equal(r.ok, true);
    assert.equal(r.saved, false);
    assert.ok(r.chatEpoch > epochBefore, 'chatEpoch bumped on recovery');
    assert.equal(r.chatEpoch, IDX.state.chatEpoch);
    assert.equal(r.mem, M.mem);
    assert.equal(M._t, null, 'pending debounced save timer cleared');
    assert.equal(disk.writes().length, writesBefore, 'save: false wrote nothing');
    assert.equal(M.mem.cast.bob, undefined);
    assert.equal(M._saveState.hadAppsFile, true, 'preserves prior hadAppsFile so stale apps.json will be cleared on save');
    assert.equal(M._saveState.lastBackupSave, M._saveState.saveCount);
    assert.ok(Array.isArray(M.mem.groups) && M.mem.groups.some(g => g.name === 'Crew'), 'networkToGroup restored');
    assert.ok(listenerCalls >= 1, 'listeners notified');
    assert.equal(lib.uidCast, M.mem.cast);
    assert.deepEqual(lib.renamed, { ali: 'alice' });
    assert.deepEqual(IDX.state.undo, [], 'resetChatTransientState cleared undo');
    assert.equal(IDX.state.mediaReady, true);
    assert.notEqual(badgeEl.innerHTML, 'STALE', 'updateBadge() refreshed launcher badge');

    // M3 + H4: recoverFromBackup({ save: true }) returning 500 reports ok: false, saved: false, restoredInMemory: true
    uploadHook = body => (body.name === cf.memory ? { ok: false, status: 500, text: async () => 'fail' } : null);
    const origErr = console.error; console.error = () => {};
    try {
        const rf = await IDX.recoverFromBackup({ save: true });
        assert.equal(rf.ok, false);
        assert.equal(rf.saved, false);
        assert.equal(rf.restoredInMemory, true);
        assert.equal(rf.chatEpoch, IDX.state.chatEpoch);
        assert.equal(rf.mem, M.mem);
    } finally {
        console.error = origErr;
        uploadHook = null;
    }
});

test('P4C.1-fix H5, H6, H7, H8, H9, M1, M4, M6, L9: media index safety, SSRF, migration, self-delete, library id, splitPictures', async () => {
    const { m, M, lib } = resetSt({ chatId: 'chat-h59', storeId: 'st59' });
    const chatDir = V.chatFolder('st59');
    let readHook = null;
    let listFoldersHook = null;
    let listImagesHook = null;
    let uploadFileHook = null;
    let uploadImgHook = null;
    let deleteImgHook = null;
    const disk = makeDisk({
        onReadFile: name => (readHook ? readHook(name) : undefined),
        onListFolders: () => (listFoldersHook ? listFoldersHook() : null),
        onListImages: f => (listImagesHook ? listImagesHook(f) : null),
        onUploadFile: b => (uploadFileHook ? uploadFileHook(b) : null),
        onUploadImage: (b, f) => (uploadImgHook ? uploadImgHook(b, f) : null),
        onDeleteImage: b => (deleteImgHook ? deleteImgHook(b) : null),
    });
    setFetch(disk.handler);

    // H5: readMediaIndex throws MediaIndexError on status 0/500/corrupt/non-object and does NOT fall back to legacy on status 0
    disk.putJson(V.legacyIndexFile('st59'), { items: { stale: { desc: 'stale' } } });
    readHook = name => (name === V.indexFile('st59') ? null : undefined);
    await assert.rejects(() => V.readMediaIndex('st59'), e => e instanceof V.MediaIndexError && e.status === 0);
    readHook = name => (name === V.indexFile('st59') ? { ok: false, status: 500, text: async () => 'err' } : undefined);
    await assert.rejects(() => V.readMediaIndex('st59'), e => e instanceof V.MediaIndexError && e.status === 500);
    readHook = null;
    disk.files.set(V.indexFile('st59'), '{corrupt');
    await assert.rejects(() => V.readMediaIndex('st59'), e => e instanceof V.MediaIndexError && e.corrupt === true);
    disk.files.set(V.indexFile('st59'), '["not-an-object"]');
    await assert.rejects(() => V.readMediaIndex('st59'), e => e instanceof V.MediaIndexError && e.corrupt === true);

    // H5: loadStore keeps storeLoaded=false & sets loadError; saveStore({ throwIfUnloaded: true }) rejects; auditStorageHealth surfaces storeError; splitPictures aborts
    const badLib = new MEDIA.MediaLibrary();
    badLib.chatId = 'st59';
    await assert.rejects(() => badLib.loadStore(), V.MediaIndexError);
    assert.equal(badLib.storeLoaded, false);
    assert.ok(badLib.loadError instanceof V.MediaIndexError);
    await assert.rejects(() => badLib.saveStore({ throwIfUnloaded: true }));
    IDX.state.media = badLib;
    const audErr = await IDX.auditStorageHealth();
    assert.equal(audErr.ok, false);
    assert.equal(audErr.storeLoaded, false);
    assert.equal(audErr.storeError.corrupt, true);
    disk.putImg(chatDir, 'keep.png', PNG_A);
    await assert.rejects(() => IDX.splitPictures(), V.MediaIndexError);
    assert.equal(disk.ops.filter(o => o.op === 'img-upload').length, 0, 'splitPictures aborted before copying');
    disk.files.delete(V.indexFile('st59'));
    disk.files.delete(V.legacyIndexFile('st59'));
    IDX.state.media = lib;

    // H9: 'library' rejected as chatId everywhere and deleteChatFolder guards library + chatEpoch
    assert.equal(V.isSafeChatId('library'), false);
    assert.equal(V.isSafeChatId('LIBRARY'), false);
    assert.throws(() => V.indexFile('library'));
    assert.throws(() => V.legacyIndexFile('library'));
    assert.notEqual(AM.chatFiles('x', { storeId: 'library' }).media, V.LIB_INDEX);
    disk.putJson(V.LIB_INDEX, { v: 2, items: { keep: { desc: 'ok' } } });
    await assert.rejects(() => IDX.deleteChatFolder(V.CHAT_PREFIX + 'library'));
    await assert.rejects(() => IDX.deleteChatFolder(V.CHAT_PREFIX + 'Library'));
    assert.ok(disk.files.has(V.LIB_INDEX));
    const oldFolder = V.CHAT_PREFIX + 'dead1';
    disk.putImg(oldFolder, 'a.png', PNG_A);
    disk.putImg(oldFolder, 'b.png', PNG_B);
    disk.putJson(V.indexFile('dead1'), { v: 2, items: {} });
    IDX.state.store.files.set(oldFolder, ['a.png', 'b.png']);
    deleteImgHook = async () => { IDX.state.chatEpoch++; return null; };
    const delN = await IDX.deleteChatFolder(oldFolder);
    assert.equal(delN, 1);
    assert.ok(disk.images.get(oldFolder).has('b.png'), 'stopped deleting after chatEpoch changed');
    assert.ok(disk.files.has(V.indexFile('dead1')), 'did not delete index after chatEpoch changed');
    deleteImgHook = null;

    // M1: splitKey & verifyImage SSRF/redirect/maxBytes guards
    for (const bad of ['//user/images/a/b.png', 'https://evil.example/a/b.png', 'user/images/a\\b.png', 'user/images/a/%2e%2e/b.png', '/proxy/http://evil', 'user/images/a/../b.png', 'user/images/a/b\0.png']) {
        assert.equal(V.splitKey(bad), null, `splitKey must reject ${bad}`);
    }
    assert.equal((await V.verifyImage('//evil.example/x.png')).ok, false);
    assert.equal((await V.verifyImage('https://evil.example/x.png')).ok, false);
    assert.equal((await V.verifyImage('/proxy/x.png')).ok, false);
    assert.equal((await V.verifyImage(V.keyOf(chatDir, 'keep.png'), '', { maxBytes: 10 })).ok, false);
    setFetch(async () => ({ ok: true, status: 200, redirected: true, blob: async () => new Blob([PNG_A]) }));
    assert.equal((await V.verifyImage(V.keyOf(chatDir, 'keep.png'))).ok, false);
    setFetch(async () => ({ ok: false, status: 0, type: 'opaqueredirect' }));
    assert.equal((await V.verifyImage(V.keyOf(chatDir, 'keep.png'))).ok, false);
    setFetch(async () => ({ ok: true, status: 200, url: 'https://evil.example/x.png', blob: async () => new Blob([PNG_A]) }));
    assert.equal((await V.verifyImage(V.keyOf(chatDir, 'keep.png'))).ok, false);
    setFetch(disk.handler);

    // M4: uploadBlob rejects dotted stems
    await assert.rejects(() => V.uploadBlob(new Blob([PNG_A], { type: 'image/png' }), chatDir, 'photo.v2', 'png'));

    // H6: >200 files never emits 00000000; planSafeMigration hashes unhashed candidates and extends hashLen on collision
    const bigDisk = makeDisk();
    for (let i = 0; i < 201; i++) {
        bigDisk.putImg(chatDir, `shared__photo__p${i}__${sha(PNG_A).slice(0, 8)}.png`, PNG_A);
    }
    bigDisk.putImg(chatDir, 'legacy_one.png', PNG_B);
    const collName = `shared__photo__legacy-one__${sha(PNG_B).slice(0, 8)}.png`;
    bigDisk.putImg(chatDir, collName, PNG_C); // distinct hash occupying 8-hex canonical slot
    const caseFile = `CHAR__photo__upper__${sha(PNG_C).slice(0, 8)}.png`;
    bigDisk.putImg(chatDir, caseFile, PNG_C);
    setFetch(bigDisk.handler);
    lib.store = { v: 2, items: { [V.keyOf(chatDir, caseFile)]: { bucket: 'char', kind: 'photo', desc: 'upper' } }, files: {}, redirects: {}, aliases: {}, tidied: {}, dismissed: {}, registry: {} };
    const bigAud = await IDX.auditStorageHealth();
    assert.equal(bigAud.hashesSkipped, true);
    const legRow = bigAud.legacyNames.find(x => x.file === 'legacy_one.png');
    assert.ok(legRow);
    assert.equal(legRow.needsHash, true);
    assert.equal(legRow.suggested, '');
    assert.ok(!JSON.stringify(bigAud.legacyNames).includes('00000000'));
    const bigPlan = await IDX.planSafeMigration({ dedup: false });
    const renAct = bigPlan.actions.find(a => a.from === V.keyOf(chatDir, 'legacy_one.png'));
    assert.ok(renAct && renAct.hash === sha(PNG_B));
    assert.ok(renAct.to.includes(`__${sha(PNG_B).slice(0, 12)}.png`), `expected extended hashLen, got ${renAct.to}`);
    const caseAct = bigPlan.actions.find(a => a.from.includes('CHAR__photo__upper__'));
    assert.ok(caseAct && caseAct.safe === false, 'case-only rename marked safe: false');

    // L9: failed /api/images/list surfaces error and skips missing-on-disk; kept redirects not treated as duplicates
    setFetch(disk.handler);
    lib.store = {
        v: 2,
        items: { [V.keyOf(chatDir, 'ghost.png')]: { id: 'g1', desc: 'ghost' } },
        files: {}, redirects: {}, aliases: {}, tidied: {}, dismissed: {}, registry: {},
    };
    listImagesHook = f => (f === chatDir ? { ok: false, status: 500, json: async () => ({}) } : null);
    const failAud = await IDX.auditStorageHealth();
    assert.equal(failAud.diskOk, false);
    assert.ok(failAud.failedFolders.includes(chatDir));
    assert.ok(failAud.errors.length > 0);
    assert.equal(failAud.drift.some(d => d.kind === 'missing-on-disk'), false);
    listImagesHook = null;
    disk.putImg(chatDir, 'dup_old.png', PNG_A);
    lib.store.redirects[V.keyOf(chatDir, 'dup_old.png')] = V.keyOf(chatDir, 'keep.png');
    const redAud = await IDX.auditStorageHealth();
    assert.equal(redAud.duplicates.length, 0, 'kept redirect skipped as duplicate');

    // M4 + H6 + L9: applySafeMigration guards (safe:false, no-memory backup, legacyTarget, target folder, cross-folder dedup, move-legacy spoof, dotted stem, hash, target collision, proto-pollution, rollback, deleteFile throw)
    disk.putImg(chatDir, 'src_b.png', PNG_B);
    disk.putImg(chatDir, `shared__photo__taken__${sha(PNG_B).slice(0, 8)}.png`, PNG_C);
    disk.putImg('PhoneSim_otherchat_alice', 'x.png', PNG_B);
    disk.putImg(V.LIB_FOLDER, 'lib_b.png', PNG_B);
    const origWb = M.writeBackup.bind(M);
    M.writeBackup = async () => ({ ok: false, skipped: 'no-memory' });
    const noMemRes = await IDX.applySafeMigration({
        id: 'm_nomem', chatId: 'chat-h59', storeId: 'st59',
        actions: [{ id: 'x', kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(chatDir, `shared__photo__ok__${sha(PNG_B).slice(0, 8)}.png`), hash: sha(PNG_B) }],
    });
    assert.equal(noMemRes.ok, false);
    assert.equal(noMemRes.aborted, true);
    M.writeBackup = async () => ({ ok: true });

    const guardRes = await IDX.applySafeMigration({
        id: 'm_guards', chatId: 'chat-h59', storeId: 'st59',
        actions: [
            { id: 'unsafe', safe: false, kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(chatDir, `shared__photo__u__${sha(PNG_B).slice(0, 8)}.png`), hash: sha(PNG_B) },
            { id: 'nohash', kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(chatDir, `shared__photo__n__${sha(PNG_B).slice(0, 8)}.png`) },
            { id: 'badleg', kind: 'move-legacy', from: V.keyOf('PhoneSim_otherchat_alice', 'x.png'), to: V.keyOf(chatDir, `shared__photo__l__${sha(PNG_B).slice(0, 8)}.png`), hash: sha(PNG_B) },
            { id: 'spoofleg', kind: 'move-legacy', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(V.LIB_FOLDER, `shared__photo__s__${sha(PNG_B).slice(0, 8)}.png`), hash: sha(PNG_B) },
            { id: 'badtgt', kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(V.INBOX_FOLDER, 'x.png'), hash: sha(PNG_B) },
            { id: 'xdedup', kind: 'dedup', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(V.LIB_FOLDER, 'lib_b.png'), hash: sha(PNG_B) },
            { id: 'dotted', kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(chatDir, 'bad.stem.png'), hash: sha(PNG_B) },
            { id: 'taken', kind: 'rename-canonical', from: V.keyOf(chatDir, 'src_b.png'), to: V.keyOf(chatDir, `shared__photo__taken__${sha(PNG_B).slice(0, 8)}.png`), hash: sha(PNG_B) },
        ],
    });
    const byId = Object.fromEntries(guardRes.skipped.map(s => [s.id, s.reason]));
    assert.equal(byId.unsafe, 'requires-explicit-selection');
    assert.equal(byId.nohash, 'missing-or-invalid-hash');
    assert.equal(byId.badleg, 'refused-other-chat-legacy');
    assert.equal(byId.spoofleg, 'refused-not-legacy-folder');
    assert.equal(byId.badtgt, 'refused-invalid-target-folder');
    assert.equal(byId.xdedup, 'refused-cross-folder-dedup');
    assert.equal(byId.dotted, 'refused-dotted-stem');
    assert.equal(byId.taken, 'target-exists-different-hash');

    // M4: rollback on saveStore reject
    const srcBKey = V.keyOf(chatDir, 'src_b.png');
    const dstBKey = V.keyOf(chatDir, `shared__photo__rb__${sha(PNG_B).slice(0, 8)}.png`);
    lib.store.items[srcBKey] = { id: 'srcb', desc: 'orig' };
    uploadFileHook = body => (body.name === V.indexFile('st59') ? { ok: false, status: 500, text: async () => 'boom' } : null);
    const rbRes = await IDX.applySafeMigration({
        id: 'm_rb', chatId: 'chat-h59', storeId: 'st59',
        actions: [{ id: 'rb1', kind: 'rename-canonical', from: srcBKey, to: dstBKey, hash: sha(PNG_B) }],
    });
    assert.equal(rbRes.ok, false);
    assert.equal(lib.store.items[srcBKey].desc, 'orig', 'rolled back source item');
    assert.equal(lib.store.items[dstBKey], undefined, 'rolled back target item');
    assert.equal(lib.store.redirects[srcBKey], undefined, 'rolled back redirect');
    assert.ok(disk.images.get(chatDir).has('src_b.png'), 'source not deleted');
    uploadFileHook = null;

    // M4: deleteFile throw after saveStore keeps committed move in applied with deleteSkippedReason: 'delete-failed' + proto-safe act.meta
    const evilMeta = JSON.parse('{"__proto__":{"polluted":true},"desc":"clean"}');
    deleteImgHook = async () => ({ ok: false, status: 500 });
    const dfRes = await IDX.applySafeMigration({
        id: 'm_df', chatId: 'chat-h59', storeId: 'st59',
        actions: [{ id: 'df1', kind: 'rename-canonical', from: srcBKey, to: dstBKey, hash: sha(PNG_B), meta: evilMeta }],
    });
    assert.equal(dfRes.ok, false);
    assert.equal(dfRes.applied.length, 1);
    assert.equal(dfRes.applied[0].deleted, false);
    assert.equal(dfRes.applied[0].deleteSkippedReason, 'delete-failed');
    assert.equal(({}).polluted, undefined);
    assert.equal(lib.store.items[dstBKey].polluted, undefined);
    deleteImgHook = null;

    // M3: migrate-memory reports ok: false when save(true, { throwOnError: true }) rejects
    M.save = MEM.PhoneMemory.prototype.save.bind(M);
    uploadFileHook = body => (body.name === M.files.memory ? { ok: false, status: 500, text: async () => 'err' } : null);
    const origErr = console.error; console.error = () => {};
    try {
        const mmRes = await IDX.applySafeMigration({
            id: 'm_mm', chatId: 'chat-h59', storeId: 'st59',
            actions: [{ id: 'mm1', kind: 'migrate-memory', from: M.files.legacyMemory, to: M.files.memory }],
        });
        assert.equal(mmRes.ok, false);
        assert.equal(mmRes.applied.length, 0);
    } finally {
        console.error = origErr;
        uploadFileHook = null;
        M.writeBackup = origWb;
        M.save = () => Promise.resolve();
    }

    // H7: moveVerifiedImage self-delete protection (prefix/?v=1/percent-encoding and case-only)
    disk.putImg(chatDir, 'my pic.png', PNG_A);
    const mvSame = await V.moveVerifiedImage({
        fromKey: `/user/images/${chatDir}/my%20pic.png?v=1`,
        existingToKey: `user/images/${chatDir}/my pic.png`,
        expectedHash: sha(PNG_A),
        deleteOld: true,
    });
    assert.equal(mvSame.deleted, false);
    assert.equal(mvSame.deleteSkippedReason, 'same-key');
    assert.ok(disk.images.get(chatDir).has('my pic.png'));
    disk.putImg(chatDir, 'CHAR__x.png', PNG_A);
    const mvCase = await V.moveVerifiedImage({
        fromKey: V.keyOf(chatDir, 'CHAR__x.png'),
        toFolder: chatDir, toName: 'char__x', format: 'png',
        expectedHash: sha(PNG_A), deleteOld: true,
    });
    assert.equal(mvCase.deleted, false);
    assert.equal(mvCase.deleteSkippedReason, 'same-key-case');
    assert.ok(disk.images.get(chatDir).has('CHAR__x.png'));

    // H7 + H8 + M8: reorganizeApply refuses self-merge, 'other' circuit, 0-byte, counts freed only when deleted, skips chat->lib meta merge, aborts on chatEpoch
    disk.putImg(chatDir, 'empty.png', Buffer.alloc(0));
    disk.putImg(chatDir, 'dup_shared.png', PNG_A);
    disk.putImg(chatDir, 'chat_priv_b.png', PNG_B);
    const libBKey = V.keyOf(V.LIB_FOLDER, 'lib_b.png');
    const chatBKey = V.keyOf(chatDir, 'chat_priv_b.png');
    lib.store.items[libBKey] = { id: 'lib-b', desc: 'Library clean', tags: ['pub'] };
    lib.store.items[chatBKey] = { id: 'chat-secret-id', desc: 'Chat secret', tags: ['chat-only'], narrativeNote: 'PRIVATE_NOTE' };
    lib.store.files[chatBKey] = { hash: sha(PNG_B), size: PNG_B.length, aliases: ['chat-alias.png'] };
    lib.store.registry = { st59: { files: ['chat-a', 'chat-b'] } }; // shared branch
    const rApp = await IDX.reorganizeApply({
        moves: [
            { from: V.keyOf(chatDir, 'keep.png') + '?v=2', folder: chatDir, file: 'keep.png', mergeInto: V.keyOf(chatDir, 'keep.png'), hash: sha(PNG_A), size: PNG_A.length },
            { from: V.keyOf(chatDir, 'keep.png'), folder: chatDir, file: 'keep.png', toFolder: chatDir, toName: 'keep', ext: 'png', hash: sha(PNG_A), size: PNG_A.length },
            { from: V.keyOf(V.chatFolder('other'), 'z.png'), folder: V.chatFolder('other'), file: 'z.png', toFolder: chatDir, toName: 'z', ext: 'png', hash: sha(PNG_A), size: PNG_A.length },
            { from: V.keyOf(chatDir, 'empty.png'), folder: chatDir, file: 'empty.png', toFolder: chatDir, toName: 'empty2', ext: 'png', hash: sha(Buffer.alloc(0)), size: 0 },
            { from: V.keyOf(chatDir, 'dup_shared.png'), folder: chatDir, file: 'dup_shared.png', mergeInto: V.keyOf(chatDir, 'keep.png'), hash: sha(PNG_A), size: PNG_A.length },
            { from: chatBKey, folder: chatDir, file: 'chat_priv_b.png', mergeInto: libBKey, hash: sha(PNG_B), size: PNG_B.length, toName: 'chat_priv_b', ext: 'png', scope: 'chat' },
        ],
    });
    assert.equal(rApp.errors.length, 3, JSON.stringify(rApp.errors)); // self-merge, other, 0-byte
    assert.equal(rApp.freed, 0, 'shared branch kept old files so freed must be 0');
    assert.ok(disk.images.get(chatDir).has('keep.png'));
    assert.ok(disk.images.get(chatDir).has('dup_shared.png'));
    assert.deepEqual(lib.store.items[libBKey].tags, ['pub'], 'chat tags not merged into existing library item');
    assert.equal(lib.store.items[libBKey].narrativeNote, undefined);
    assert.equal((lib.store.files[libBKey].aliases || []).includes('chat-alias.png'), false);
    assert.equal((disk.getJson(V.LIB_INDEX).aliases || {})['chat-secret-id'], undefined);

    // H8: mid-run chatEpoch abort in reorganizeApply
    lib.store.registry = {};
    disk.putImg(chatDir, 'reorg_ab.png', PNG_C);
    uploadImgHook = async () => { IDX.state.chatEpoch++; return null; };
    const rAb = await IDX.reorganizeApply({
        moves: [{ from: V.keyOf(chatDir, 'reorg_ab.png'), folder: chatDir, file: 'reorg_ab.png', toFolder: chatDir, toName: 'reorg_ab_new', ext: 'png', hash: sha(PNG_C), size: PNG_C.length }],
    });
    assert.equal(rAb.aborted, true);
    assert.ok(disk.images.get(chatDir).has('reorg_ab.png'));
    uploadImgHook = null;

    // M6: splitPictures sanitizes dotted stems collision-free, uses writeVerifiedImage, preserves assetId, sets refs=[curChat], adds alias/redirect, rewrites refs
    const spDisk = makeDisk();
    const spDir = V.chatFolder('st59');
    spDisk.putImg(spDir, 'photo.v2.png', PNG_A);
    spDisk.putImg(spDir, 'photo-v2.png', PNG_B);
    const oldDotKey = V.keyOf(spDir, 'photo.v2.png');
    const aidA = 'img_' + sha(PNG_A).slice(0, 8);
    spDisk.putJson(V.indexFile('st59'), {
        v: 2, chat: 'st59',
        items: { [oldDotKey]: { id: 'pv2', assetId: aidA, desc: 'dotted' } },
        files: { [oldDotKey]: { hash: sha(PNG_A), size: PNG_A.length, assetId: aidA, refs: ['parent-chat', 'chat-h59'] } },
        aliases: {}, redirects: {},
    });
    setFetch(spDisk.handler);
    lib.storeLoaded = false;
    m.rules = [{ id: 'r1', then: { action: 'photo', photo: oldDotKey } }];
    const spCount = await IDX.splitPictures();
    assert.equal(spCount, 2);
    const newStoreId = IDX.state.store.chatId;
    const newDir = V.chatFolder(newStoreId);
    const newDotKey = V.keyOf(newDir, 'photo-v2-2.png');
    assert.ok(spDisk.images.get(newDir).has('photo-v2.png'));
    assert.ok(spDisk.images.get(newDir).has('photo-v2-2.png'));
    const newIdx = spDisk.getJson(V.indexFile(newStoreId));
    assert.equal(newIdx.files[newDotKey].assetId, aidA);
    assert.deepEqual(newIdx.files[newDotKey].refs, ['chat-h59']);
    assert.ok(newIdx.files[newDotKey].aliases.includes('photo.v2.png'));
    assert.equal(newIdx.redirects[oldDotKey], newDotKey);
    assert.equal(newIdx.aliases[oldDotKey], aidA);
    assert.equal(m.rules[0].then.photo, newDotKey);
    assert.equal(AM.isSharedBranchStore(newIdx, newStoreId), false);
});

test('P4C.1-fix H10, M5, M7, M8, M9, M10, M11, M12, L4, L12: drop-ins, gates, ownership, dedup, and uploads', async () => {
    const { m, M, lib } = resetSt({ chatId: 'chat-m', storeId: 'stm' });
    const chatDir = V.chatFolder('stm');
    let uploadImgHook = null;
    let uploadFileHook = null;
    const disk = makeDisk({
        onUploadImage: (b, f) => (uploadImgHook ? uploadImgHook(b, f) : null),
        onUploadFile: b => (uploadFileHook ? uploadFileHook(b) : null),
    });
    setFetch(disk.handler);

    // H10: library drop-in with state-locked / when-* gets defaultRevealState; pictureGate holds triggers when revealState unset
    disk.putImg(V.LIB_FOLDER, 'char-alice__state-locked__photo__vault.png', PNG_A);
    disk.putImg(V.LIB_FOLDER, 'char-alice__when-day9__photo__note.png', PNG_B);
    await IDX.scanMedia();
    const libLocked = lib.byKey.get(V.keyOf(V.LIB_FOLDER, 'char-alice__state-locked__photo__vault.png'));
    const libWhen = lib.byKey.get(V.keyOf(V.LIB_FOLDER, 'char-alice__when-day9__photo__note.png'));
    assert.equal(libLocked.defaultRevealState, 'locked');
    assert.equal(libWhen.defaultRevealState, 'held');
    assert.equal(IDX.pictureGate(libLocked, 'alice', 'render').ok, false);
    assert.equal(IDX.pictureGate(libWhen, 'alice', 'render').ok, false);
    assert.equal(IDX.pictureGate({ id: 'tr1', key: V.keyOf(chatDir, 'tr1.png'), owner: 'alice', kind: 'photo', share: 'public', triggers: [{ type: 'storyDay', op: 'gte', n: 9 }] }, 'alice', 'render').ok, false);

    // M5: applySchemaName rejects 'other', preserves unindexed inbox drop-in meta, extends hashLen on collision, sets defaultRevealState on chat->library, checks alive()
    const inboxFile = 'char-alice__arc-heist@2__app-x-map__when-day6__share-friends__state-locked__tag-clue__photo__blueprint.png';
    disk.putImg(V.INBOX_FOLDER, inboxFile, PNG_C);
    const coll8 = `app__photo__blueprint__${sha(PNG_C).slice(0, 8)}.png`;
    disk.putImg(chatDir, coll8, PNG_A);
    await IDX.scanMedia();
    const otherKey = V.keyOf(V.chatFolder('other'), 'o.png');
    lib.byKey.set(otherKey, { key: otherKey, file: 'o.png', circuit: 'other', src: 'phonesim', desc: 'other' });
    assert.equal(await IDX.applySchemaName(otherKey), '');
    const movedKey = await IDX.applySchemaName(V.keyOf(V.INBOX_FOLDER, inboxFile), { scope: 'chat' });
    assert.ok(movedKey.includes(`__${sha(PNG_C).slice(0, 12)}.png`), `expected extended hashLen, got ${movedKey}`);
    const mvMeta = lib.store.items[movedKey];
    assert.equal(mvMeta.arcId, 'heist');
    assert.equal(mvMeta.stage, 2);
    assert.equal(mvMeta.appId, 'x-map');
    assert.equal(mvMeta.share, 'friends');
    assert.equal(mvMeta.revealState, 'locked');
    assert.ok(mvMeta.tags.includes('clue'));
    assert.equal(mvMeta.triggers[0].n, 6);
    await IDX.scanMedia();
    const toLibKey = await IDX.applySchemaName(movedKey, { scope: 'library', force: true });
    assert.ok(toLibKey.startsWith(`/user/images/${V.LIB_FOLDER}/`));
    assert.equal(lib.store.items[toLibKey].defaultRevealState, 'locked');

    // M7: writePicture chatEpoch abort & cloneSanitized __proto__ setter safety; L12: clearRoleAlias cross-extension .jpg vs .png
    const protoMeta = JSON.parse('{"__proto__":{"evil":1},"desc":"safe"}');
    const w1 = await IDX.writePicture(new Blob([PNG_A], { type: 'image/png' }), {
        folder: chatDir, format: 'png', meta: protoMeta,
        canonical: { bucket: 'char', kind: 'profile', desc: 'avatar' }, roleAlias: 'alice__profile__avatar.png',
    });
    assert.equal(lib.store.items[w1.key].evil, undefined);
    assert.equal(Object.getPrototypeOf(lib.store.items[w1.key]), Object.prototype);
    const w2 = await IDX.writePicture(new Blob([PNG_B], { type: 'image/jpeg' }), {
        folder: chatDir, format: 'jpg', replace: true,
        canonical: { bucket: 'char', kind: 'profile', desc: 'avatar' }, roleAlias: 'alice__profile__avatar.jpg',
    });
    assert.equal((lib.store.files[w1.key].aliases || []).includes('alice__profile__avatar.png'), false, 'cross-ext role alias cleared');
    assert.ok(lib.store.files[w2.key].aliases.includes('alice__profile__avatar.jpg'));
    uploadImgHook = async () => { IDX.state.chatEpoch++; return null; };
    await assert.rejects(() => IDX.writePicture(new Blob([Buffer.concat([PNG_A, Buffer.from('ab')])], { type: 'image/png' }), {
        folder: chatDir, format: 'png', canonical: { bucket: 'shared', kind: 'photo', desc: 'abort' },
    }), e => e && e.aborted === true);
    uploadImgHook = null;

    // M8: multi-hop library aliases preserved; byAssetId prefers chat over library; photoState lib: isolation (no cross-scope never bleed)
    const aidA = 'img_' + sha(PNG_A).slice(0, 8);
    lib.store.aliases['lib-hop-1'] = aidA;
    lib.store.aliases['lib-hop-2'] = 'lib-hop-1';
    lib.store._aliasScope = Object.assign({}, lib.store._aliasScope, { 'lib-hop-1': 'library', 'lib-hop-2': 'library' });
    await lib.saveStore({ throwIfUnloaded: true });
    assert.equal(disk.getJson(V.LIB_INDEX).aliases['lib-hop-2'], 'lib-hop-1');
    await IDX.scanMedia();
    assert.equal(lib.byAssetId.get(aidA).circuit, 'chat', 'byAssetId prefers chat over library');
    const chatItemA = lib.byKey.get(w1.key);
    const libItemA = lib.byKey.get(V.keyOf(V.LIB_FOLDER, 'char-alice__state-locked__photo__vault.png'));
    const psChat = AM.ensurePhotoState(m, chatItemA);
    const psLib = AM.ensurePhotoState(m, libItemA);
    assert.notEqual(AM.photoStateKey(chatItemA), AM.photoStateKey(libItemA));
    psChat.never = ['bob'];
    psLib.revealState = 'released';
    psLib.never = ['carol'];
    assert.equal(IDX.pictureGate(chatItemA, 'bob', 'render').ok, false);
    assert.equal(IDX.pictureGate(chatItemA, 'carol', 'render').ok, true, 'lib never must not bleed onto chat copy');
    assert.equal(IDX.pictureGate(libItemA, 'carol', 'render').ok, false);
    assert.equal(IDX.pictureGate(libItemA, 'bob', 'render').ok, true, 'chat never must not bleed onto lib copy');

    // M9 + N8: canonicalFileName kind allowlist, camelCase, kaine__PHOTO__dock.png, single-segment non-drop-in, 3-part legacy-vault, Mark vs market
    const mMark = { cast: {
        bob: m.cast.bob,
        mark: { id: 'mark', name: 'Mark', secret: { names: ['Mark'], knownBy: [], revealed: false } },
    } };
    const cfKind = AM.canonicalFileName({ bucket: 'char', kind: 'kaine', desc: 'AliceRooftop VictorKaine market MarkDock mark2', hash: sha(PNG_A), ext: 'png', m: mMark });
    assert.ok(!/kaine|victor/i.test(cfKind), `secret leaked in ${cfKind}`);
    assert.ok(cfKind.includes('market'), `short name Mark must not strip market: ${cfKind}`);
    assert.ok(!/\bmark\b|mark-dock|mark2/i.test(cfKind.replace('market', '')), `MarkDock/mark2 leaked in ${cfKind}`);
    assert.ok(AM.canonicalFileName({ bucket: 'char', kind: 'photo', desc: 'AliceRooftop', hash: sha(PNG_A), ext: 'png', m }).includes('rooftop'));
    const pKaine = AM.parseDropInFileName('kaine__PHOTO__dock.png', { m });
    assert.ok(!/kaine/i.test(pKaine.owner || '') && !/kaine/i.test(pKaine.desc || ''));
    const pScrub = AM.parseDropInFileName('evt-kaine-gala__arc-victor-plot__app-x-kaine__when-flag-kaine-key__photo__dock.png', { m });
    assert.ok(!/kaine|victor/i.test(JSON.stringify([pScrub.eventIds, pScrub.arcId, pScrub.appId, pScrub.triggers])));
    assert.notEqual(AM.parseDropInFileName('event-horizon.png', { m }).format, 'dropin');
    assert.notEqual(AM.parseDropInFileName('kind-smile.png', { m }).format, 'dropin');
    assert.notEqual(AM.parseDropInFileName('alice__photo__event-horizon.png', { m }).format, 'dropin');

    // M10: owner:'shared', ownerUid:'' does not fall back to parsedDrop.ownerUid; deleted alice UID not inherited by new alice; applyNameProposals & aiMatchInbox update ownerUid
    lib.store.items[libItemA.key] = { owner: 'shared', ownerUid: '' };
    lib.rebuild();
    assert.equal(lib.byKey.get(libItemA.key).owner, 'shared');
    assert.equal(lib.byKey.get(libItemA.key).ownerUid, '');
    const staleAlice = { owner: 'alice', ownerUid: 'ch_deadbeef0000', circuit: 'chat', key: V.keyOf(chatDir, 'old.png') };
    assert.equal(AM.resolveAssetOwner(staleAlice, m), '', 'new alice must not inherit deleted alice UID');
    await IDX.applyNameProposals([{ key: w1.key, owner: 'bob', desc: 'bob portrait' }]);
    assert.equal(lib.store.items[w1.key].ownerUid, m.cast.bob.uid);
    await IDX.applyNameProposals([{ key: w1.key, owner: 'shared', desc: 'shared portrait' }]);
    assert.equal(lib.store.items[w1.key].ownerUid, '');
    stCtx.generateRaw = async () => JSON.stringify({ pictures: [{ n: 0, owner: 'carol', kind: 'photo', desc: 'carol pic' }] });
    await IDX.aiMatchInbox([lib.byKey.get(w1.key)]);
    assert.equal(lib.store.items[w1.key].ownerUid, m.cast.carol.uid);

    // M11: explicit ps.revealState === 'held' stays held after linked event fired; pre-scan pictureVisible checks m.photoState and drop-in names
    m.eventLog = [{ eventId: 'ev_done' }];
    const evPhoto = { id: 'evp', assetId: 'img_ee000001', key: V.keyOf(chatDir, 'evp.png'), owner: 'alice', kind: 'photo', share: 'public', eventIds: ['ev_done'] };
    assert.equal(IDX.pictureGate(evPhoto, 'alice', 'render').ok, true);
    m.photoState.img_ee000001 = { revealState: 'held' };
    assert.equal(IDX.pictureGate(evPhoto, 'alice', 'render').ok, false, 'explicit held stays held after event fired');
    assert.equal(IDX.pictureVisible(V.keyOf(chatDir, 'char-alice__state-locked__x.png'), 'alice'), false);
    assert.equal(IDX.pictureVisible(V.keyOf(chatDir, 'char-alice__state-held__x.png'), 'alice'), false);
    assert.equal(IDX.pictureVisible(V.keyOf(chatDir, 'char-alice__when-day5__x.png'), 'alice'), false);
    assert.equal(IDX.pictureVisible(V.keyOf(chatDir, 'char-alice__evt-gala__x.png'), 'alice'), false);
    m.photoState.img_abcdef01 = { revealState: 'locked' };
    assert.equal(IDX.pictureVisible(V.keyOf(chatDir, 'shared__photo__pre__abcdef01.png'), 'alice'), false);
    assert.equal(IDX.pictureVisible('constructor', 'alice'), true, 'prototype key safe');

    // M12 + P4C.2 #1, #3, #8: ensureCastUids saves, saveMemory before saveStore, clearing revealState deletes released, authoritative holders:[]/never:[], shared branch skips lib.store.items, virtualPathCustom, triggerFired:false clears triggerLastTurn
    const order = [];
    M.save = () => { order.push('mem'); return Promise.resolve(); };
    uploadFileHook = body => { if (body.name === V.indexFile('stm')) order.push('store'); return null; };
    delete m.cast.carol.uid;
    lib.store.items[w1.key] = Object.assign({}, lib.store.items[w1.key], { revealState: 'released', released: true, holders: [{ id: 'bob' }], never: ['carol'] });
    m.photoState[aidA] = { scope: 'chat', triggerFired: true, triggerFiredAt: 123, triggerLastTurn: 4, triggerDelayedUntil: 9 };
    const saved = await IDX.saveAssetMeta(w1.key, { revealState: '', holders: [], never: [], triggerFired: false, desc: 'updated desc' });
    assert.ok(AM.isCharUid(m.cast.carol.uid));
    assert.ok(order.indexOf('mem') >= 0 && order.indexOf('mem') < order.indexOf('store'), `expected mem before store: ${JSON.stringify(order)}`);
    assert.equal(lib.store.items[w1.key].released, undefined);
    assert.deepEqual(saved.holders, []);
    assert.deepEqual(saved.never, []);
    assert.equal(m.photoState[aidA].triggerLastTurn, undefined);
    assert.equal(m.photoState[aidA].triggerDelayedUntil, undefined);
    assert.equal(saved.virtualPathCustom, false, 'auto-pathed item keeps virtualPathCustom: false');
    uploadFileHook = null;
    // Empty lib.raw clearing virtualPath does not leave stale custom path
    const savedRaw = lib.raw;
    lib.raw = [];
    await IDX.saveAssetMeta(w1.key, { virtualPath: 'shared/custom-spot' });
    assert.equal(IDX.getAssetMeta(w1.key).virtualPathCustom, true);
    const clearedVp = await IDX.saveAssetMeta(w1.key, { virtualPath: '' });
    assert.equal(clearedVp.virtualPathCustom, false);
    assert.notEqual(clearedVp.virtualPath, 'shared/custom-spot');
    lib.raw = savedRaw;
    // Shared branch (detected via files[k].refs per L12) skips writing per-chat state to lib.store.items
    lib.store.files[w1.key].refs = ['chat-m', 'chat-m-branch'];
    assert.equal(AM.isSharedBranchStore(lib.store, 'stm'), true);
    await IDX.saveAssetMeta(w1.key, { revealState: 'locked', never: ['bob'] });
    assert.equal(lib.store.items[w1.key].revealState, undefined);
    lib.store.files[w1.key].refs = ['chat-m'];

    // L4 + N8: uploadPicture inbox CON + secret scrub + defaultRevealState/never; locked + released:true; dedup unions never & keeps locked
    const pngD = Buffer.concat([PNG_A, Buffer.from('variant-d')]);
    const inbCon = await IDX.uploadPicture(makeFile(pngD, 'CON.png'), { owner: '', revealState: 'locked', never: ['bob'] });
    assert.ok(!/\/CON\.png$/i.test(inbCon), `Windows reserved name not guarded: ${inbCon}`);
    assert.equal(lib.store.items[inbCon].defaultRevealState, 'locked');
    const inbPs = AM.getPhotoState(m, { assetId: 'img_' + sha(pngD).slice(0, 8), key: inbCon, circuit: 'inbox' });
    assert.deepEqual(inbPs.never, ['bob']);
    const pngE = Buffer.concat([PNG_A, Buffer.from('variant-e')]);
    const inbSec = await IDX.uploadPicture(makeFile(pngE, 'victor-kaine-note.png'), { owner: '' });
    assert.ok(!/victor|kaine/i.test(inbSec), `secret leaked in inbox filename: ${inbSec}`);
    const pngF = Buffer.concat([PNG_A, Buffer.from('variant-f')]);
    const kLock = await IDX.uploadPicture(makeFile(pngF, 'f.png'), { owner: 'alice', revealState: 'locked', released: true, never: ['bob'] });
    assert.equal(lib.store.items[kLock].released, undefined, 'locked + released:true must not set released');
    const kLock2 = await IDX.uploadPicture(makeFile(pngF, 'f2.png'), { owner: 'alice', revealState: 'released', never: ['carol'] });
    assert.equal(kLock2, kLock);
    const psLock = AM.getPhotoState(m, { assetId: 'img_' + sha(pngF).slice(0, 8), key: kLock, circuit: 'chat' });
    assert.equal(psLock.revealState, 'locked', 'dedup must not silently unlock locked photo');
    assert.deepEqual(psLock.never.sort(), ['bob', 'carol']);
    assert.equal(lib.store.items[kLock].released, undefined);

    // L12: tidyMedia & generateImages produce canonical filenames; offer-to-ai renders once AI sends [SOCIAL:id]
    const pngG = Buffer.concat([PNG_A, Buffer.from('variant-g')]);
    disk.putImg('MyFolder', 'alice_cafe.png', pngG);
    lib.items.push({ key: V.keyOf('MyFolder', 'alice_cafe.png'), url: V.keyOf('MyFolder', 'alice_cafe.png'), path: 'user/images/MyFolder/alice_cafe.png', file: 'alice_cafe.png', src: 'folder', owner: 'alice', kind: 'photo', desc: 'cafe latte', id: 'cafe1', tags: [] });
    assert.equal(await IDX.tidyMedia(), 1);
    const tidiedTo = lib.store.tidied[V.keyOf('MyFolder', 'alice_cafe.png')];
    assert.ok(AM.parseCanonicalFileName(tidiedTo), `tidyMedia should write canonical name, got ${tidiedTo}`);

    const s = IDX.S();
    s.images.backend = 'custom';
    s.images.customUrl = 'http://127.0.0.1:9999/v1/images/generations';
    const pngH = Buffer.concat([PNG_A, Buffer.from('variant-h')]);
    setFetch(async (u, init) => {
        if (String(u).includes('/v1/images/generations')) return { ok: true, status: 200, json: async () => ({ data: [{ b64_json: pngH.toString('base64') }] }) };
        return disk.handler(u, init);
    });
    const genDone = await IDX.generateImages([{ id: 'gen1', desc: 'neon alley', use: 'photos', owner: 'alice', prompt: 'neon alley' }], { ask: false, promptMode: 'template' });
    assert.deepEqual(genDone, ['gen1']);
    assert.ok(AM.parseCanonicalFileName(m.images.gen1.url.split('?')[0]), `generateImages should write canonical name, got ${m.images.gen1.url}`);
    setFetch(disk.handler);

    // offer-to-ai render via [SOCIAL:id]
    const offItem = { id: 'off1', assetId: 'img_0ff00001', key: V.keyOf(chatDir, 'off1.png'), owner: 'alice', kind: 'photo', share: 'friends', revealState: 'held', offeredToAi: true };
    assert.equal(IDX.pictureGate(offItem, 'bob', 'render').ok, false);
    m.blocks = { 'u:1': { key: 'u:1', kind: 'action', order: 1, script: '[[PHONE:ALICE:WITH=bob]]\n[alice] 10:00** [SOCIAL:off1]' } };
    assert.equal(IDX.pictureGate(offItem, 'bob', 'render').ok, true, 'recipient of AI-sent [SOCIAL:id] can render offered photo');
    assert.equal(IDX.pictureGate(offItem, 'carol', 'render').ok, false, 'non-recipient still blocked');
});

test('P4C.1-fix M13, M14, M15, M16, L1, L5, L6, L7, L8, L10, N1-N8, P4C.2 #2/#4/#5/#6, and UI-H2 /thumbnail', async () => {
    const { m, M, s, lib } = resetSt({ chatId: 'chat-misc', storeId: 'stmisc' });
    const chatDir = V.chatFolder('stmisc');
    const disk = makeDisk();
    setFetch(disk.handler);

    // M13 + N2: collectAllowedAppImages decoded/malformed alias, 68-char assetId, recordExamined, memImages storeAliases + triggers, renamedIds
    const fullAid = 'img_' + 'a'.repeat(64);
    const kAllowed = V.keyOf(chatDir, 'ok.png');
    const kHidden = V.keyOf(chatDir, 'hid.png');
    const kTrig = V.keyOf(chatDir, 'trig.png');
    m.renamedIds = { ali: 'alice' };
    const appImgs = AB.collectAllowedAppImages({
        items: [
            { id: 'ok1', assetId: fullAid, key: kAllowed, url: kAllowed, owner: 'ali', kind: 'photo', share: 'private', circuit: 'chat', aliases: ['good', 'Victor%20Kaine', 'bad%E0%A4%A'] },
            { id: 'hid1', assetId: 'img_11223344', key: kHidden, url: kHidden, owner: 'alice', kind: 'photo', share: 'public', circuit: 'chat', hidden: true },
        ],
        memImages: {
            'old-hid': { url: '/user/images/PhoneSim_chat_stmisc/old_hid.png', owner: 'alice' },
            'trig-mem': { url: kTrig, owner: 'alice' },
        },
        storeItems: {
            [kTrig]: { id: 'trig1', owner: 'alice', kind: 'photo', share: 'public', triggers: [{ type: 'storyDay', op: 'gte', n: 99 }] },
        },
        storeAliases: { 'old-hid': 'img_11223344', '/user/images/PhoneSim_chat_stmisc/old_hid.png': 'img_11223344' },
        storeLoaded: true, mediaReady: true, viewer: 'alice', chatId: 'stmisc',
        cast: m.cast, renamedIds: m.renamedIds, pictureGate: IDX.pictureGate,
        origin: 'http://127.0.0.1:8000',
    });
    assert.equal(appImgs.length, 1);
    assert.equal(appImgs[0].assetId, fullAid, '68-char assetId preserved');
    assert.deepEqual(appImgs[0].aliases, ['good']);

    // M14: photoSheet safeNote unions viewer + audience (string or array) and blocks <think>secret</think> + strips newlines
    m.cast.bob.secret.knownBy = ['alice'];
    m.cast.bob.secret.knowersMayUse = true;
    const pNote = { id: 'pn1', key: V.keyOf(chatDir, 'pn1.png'), owner: 'alice', kind: 'photo', share: 'public', desc: 'note', narrativeNote: 'Victor Kaine was here' };
    const pThink = { id: 'pn2', key: V.keyOf(chatDir, 'pn2.png'), owner: 'alice', kind: 'photo', share: 'public', desc: 'think', narrativeNote: 'Safe <think>Victor Kaine</think> tail' };
    const pNl = { id: 'pn3', key: V.keyOf(chatDir, 'pn3.png'), owner: 'alice', kind: 'photo', share: 'public', desc: 'nl', narrativeNote: 'line1\nline2\x07end' };
    for (const x of [pNote, pThink, pNl]) { lib.byId.set(x.id, x); lib.items.push(x); }
    assert.ok(IDX.api.photoSheet({ viewer: ['alice'], audience: 'bob' }).includes('Victor Kaine was here'));
    assert.ok(!IDX.api.photoSheet({ viewer: ['alice'], audience: 'carol' }).includes('Victor Kaine'), 'string audience carol blocks secret');
    assert.ok(!IDX.api.photoSheet({ viewer: ['carol'], audience: ['alice'] }).includes('Victor Kaine'), 'viewer carol unioned with audience');
    assert.ok(!IDX.api.photoSheet({ viewer: ['carol'] }).includes('Safe'), '<think>secret</think> blocks note');
    assert.ok(IDX.api.photoSheet({ viewer: ['carol'] }).includes('clue: line1 line2 end'));
    m.cast.bob.secret.knownBy = [];

    // M15 + L5: applyPhotoViewed blocks inbox/sprite & non-friend, syncs appFlags, retries onViewed event after bg-paused/throw + in-flight guard
    m.appFlags = { flag_sync: false };
    m.events = [{ id: 'ev_ov', name: 'OV', mode: 'surprise', reach: 'public', targets: [], outputs: ['alert'], prompt: 'go', enabled: true, state: {}, timing: {}, conditions: {} }];
    const pInb = { id: 'inb1', assetId: 'img_aa000001', key: V.keyOf(V.INBOX_FOLDER, 'i.png'), circuit: 'inbox', owner: 'alice', kind: 'photo', share: 'public', onViewed: { flag: 'no_inb' } };
    const pSpr = { id: 'spr1', assetId: 'img_aa000002', key: V.keyOf(chatDir, 's.png'), src: 'sprite', circuit: 'chat', owner: 'alice', kind: 'photo', share: 'public', onViewed: { flag: 'no_spr' } };
    const pFr = { id: 'fr1', assetId: 'img_aa000003', key: V.keyOf(chatDir, 'fr.png'), circuit: 'chat', owner: 'alice', kind: 'photo', share: 'friends', onViewed: { flag: 'flag_sync', eventId: 'ev_ov' } };
    lib.items.push(pInb, pSpr, pFr);
    assert.equal((await IDX.recordPhotoViewed('inb1', 'alice')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('spr1', 'alice')).ok, false);
    assert.equal((await IDX.recordPhotoViewed('fr1', 'carol')).ok, false, 'non-friend carol blocked');
    s.ai.pauseBackground = true;
    const vr1 = await IDX.recordPhotoViewed('fr1', 'bob');
    assert.equal(vr1.ok, true);
    assert.equal(m.appFlags.flag_sync, true, 'existing appFlags key synced');
    assert.equal(vr1.effects.eventStatus, 'bg-paused');
    assert.equal(!!(m.photoState.img_aa000003.onViewedEventBy && m.photoState.img_aa000003.onViewedEventBy[m.cast.bob.uid]), false, 'not marked done on bg-paused');
    // Retry with custom host testing throw -> retry -> in-flight guard -> ok
    let evCalls = 0; let releaseEv;
    const mkOvHost = fn => ({
        lib, getMem: () => m, isAlive: () => true, resolveAsset: () => pFr, pictureGate: () => ({ ok: true }),
        hasReceived: () => true, triggerEvent: fn, save: () => {}, onDirty: () => {},
    });
    await AM.applyPhotoViewed(mkOvHost(async () => { evCalls++; throw new Error('net'); }), 'fr1', 'bob');
    assert.equal(evCalls, 1);
    const gate = new Promise(r => { releaseEv = r; });
    const pA = AM.applyPhotoViewed(mkOvHost(async () => { evCalls++; await gate; return { ok: true, status: 'fired' }; }), 'fr1', 'bob');
    const pB = AM.applyPhotoViewed(mkOvHost(async () => { evCalls++; return { ok: true, status: 'fired' }; }), 'fr1', 'bob');
    releaseEv();
    await Promise.all([pA, pB]);
    assert.equal(evCalls, 2, 'in-flight guard prevented duplicate triggerEvent');
    assert.ok(m.photoState.img_aa000003.onViewedEventBy[m.cast.bob.uid]);
    s.ai.pauseBackground = false;

    // M16 + P4C.2 #6: triggerPhotoEvent events.enabled / maxRuns / delay persistence; runPhotoTriggers [{}] & redacted reason; photoSuggestionAction guards
    m.turn = 10;
    m.flags = ['kaine_flag'];
    m.events = [
        { id: 'ev_max', name: 'Max', mode: 'suggest', prompt: 'p', enabled: true, maxRuns: 1, runs: 1, state: {}, timing: {}, conditions: {} },
        { id: 'ev_ap', name: 'Approve', mode: 'approve', reach: 'public', targets: [], outputs: ['alert'], prompt: 'p', enabled: true, state: {}, timing: {}, conditions: {} },
    ];
    lib.items = [
        { id: 't_empty', assetId: 'img_bb000001', key: V.keyOf(chatDir, 'te.png'), circuit: 'chat', owner: 'alice', kind: 'photo', revealState: 'locked', triggers: [{}], triggerAction: 'unlock' },
        { id: 't_max', assetId: 'img_bb000002', key: V.keyOf(chatDir, 'tm.png'), circuit: 'chat', owner: 'alice', kind: 'photo', revealState: 'held', triggers: [{ type: 'storyDay', op: 'gte', n: 1 }], triggerAction: 'fire-event', triggerEventId: 'ev_max' },
        { id: 't_ap', assetId: 'img_bb000003', key: V.keyOf(chatDir, 'ta.png'), circuit: 'chat', owner: 'alice', kind: 'photo', revealState: 'held', triggers: [{ type: 'storyDay', op: 'gte', n: 1 }], triggerAction: 'fire-event', triggerEventId: 'ev_ap' },
        { id: 't_sug', assetId: 'img_bb000004', key: V.keyOf(chatDir, 'ts.png'), circuit: 'chat', owner: 'alice', kind: 'photo', revealState: 'released', desc: 'Victor Kaine dock', triggers: [{ type: 'flag', flag: 'kaine_flag' }], triggerAction: 'suggest-in-inbox' },
    ];
    s.events.enabled = false;
    const trOff = await IDX.evaluatePhotoTriggers();
    assert.equal(trOff.fired.some(x => x.id === 't_empty'), false, '[{}] must not fire');
    assert.ok(trOff.skipped.some(x => x.id === 't_ap' && x.why === 'events-disabled'), JSON.stringify(trOff.skipped));
    assert.ok(!/kaine/i.test(m.photoSuggestions[0].reason || ''), 'suggestion reason redacted');
    s.events.enabled = true;
    stCtx.callGenericPopup = async box => {
        box.querySelector = sel => (sel.includes('turns') ? { value: '4' } : { value: 'p' });
        return 3; // Delay
    };
    const trDel = await IDX.evaluatePhotoTriggers();
    assert.ok(trDel.skipped.some(x => x.id === 't_max' && x.why === 'max-runs'), JSON.stringify(trDel.skipped));
    assert.equal(m.events[1].state.delayedUntil, 14);
    assert.equal(m.photoState.img_bb000003.triggerDelayedUntil, 14);
    // photoSuggestionAction: missing asset returns false; offer on released does NOT downgrade to held; deliver rejects 'other' and redacts it.desc
    m.photoSuggestions.push(
        { id: 'sg_miss', assetId: 'img_dead0000', name: 'Missing' },
        { id: 'sg_off', assetId: 'img_bb000004', name: 'Offer' },
        { id: 'sg_del', assetId: 'img_bb000004', name: 'Deliver', desc: '', triggerTargets: ['alice'] },
        { id: 'sg_oth', key: V.keyOf(V.chatFolder('other'), 'o.png'), name: 'Other', triggerTargets: ['alice'] },
    );
    lib.items.push({ id: 'oth', key: V.keyOf(V.chatFolder('other'), 'o.png'), circuit: 'other', owner: 'alice', kind: 'photo' });
    assert.equal(await IDX.photoSuggestionAction('sg_miss', 'unlock'), false);
    assert.equal(await IDX.photoSuggestionAction('sg_off', 'offer'), true);
    assert.equal(AM.effectiveRevealState(lib.items[3], m), 'released', 'offer must not downgrade released to held');
    assert.equal(await IDX.photoSuggestionAction('sg_oth', 'deliver'), false);
    assert.equal(await IDX.photoSuggestionAction('sg_del', 'deliver'), true);
    assert.ok(!/victor|kaine/i.test(m.phones.alice.feeds.camera[0].caption));

    // L1: rebuildMediaIndexFromDisk scope:'library' excludes INBOX_FOLDER; dryRun writes nothing; 404 folder treated as empty; defaultRevealState for inbox
    const rbDisk = makeDisk({ onListImages: f => (f === V.INBOX_FOLDER ? { ok: false, status: 404 } : null) });
    rbDisk.putImg(V.LIB_FOLDER, 'char-alice__state-held__photo__l.png', PNG_A);
    rbDisk.putImg(V.INBOX_FOLDER, 'char-alice__state-locked__photo__i.png', PNG_B);
    setFetch(rbDisk.handler);
    lib.storeLoaded = false;
    const rbLib = await IDX.rebuildMediaIndexFromDisk({ scope: 'library', dryRun: true });
    assert.equal(rbLib.ok, true);
    assert.equal(rbLib.total, 1, 'scope:library excludes INBOX_FOLDER');
    assert.equal(rbDisk.writes().length, 0);
    const rbChat404 = await IDX.rebuildMediaIndexFromDisk({ scope: 'chat', dryRun: true });
    assert.equal(rbChat404.ok, true, '404 missing inbox folder treated as empty');
    setFetch(disk.handler);

    // L6: normalizeTriggers preserves generated base.id when copy has empty id
    const ntr = AM.normalizeTriggers([{ type: 'flag', flag: 'ok', id: '' }]);
    assert.ok(ntr[0].id && typeof ntr[0].id === 'string');

    // L7: prunePhotoStateChar prunes mergedUids + viewedBy/onViewedBy; buildStory strips uid/mergedUids on un-adopted lib.characters
    m.cast.carol.mergedUids = ['ch_111122223333'];
    m.photoState.img_cc000001 = {
        holders: [{ id: 'old', uid: 'ch_111122223333' }],
        viewedBy: { [m.cast.carol.uid]: 1, ch_111122223333: 2, [m.cast.alice.uid]: 3 },
        onViewedBy: { [m.cast.carol.uid]: 1, ch_111122223333: 2 },
    };
    M.deleteChar('carol', false);
    assert.deepEqual(m.photoState.img_cc000001.holders, []);
    assert.deepEqual(Object.keys(m.photoState.img_cc000001.viewedBy), [m.cast.alice.uid]);
    assert.deepEqual(Object.keys(m.photoState.img_cc000001.onViewedBy || {}), []);
    s.library = 'custom';
    s.customLibrary = { characters: [{ id: 'unadopted', name: 'Una', uid: 'ch_999988887777', mergedUids: ['ch_000011112222'] }] };
    const una = IDX.buildStory().characters.find(c => c.id === 'unadopted');
    assert.equal(una.uid, undefined);
    assert.equal(una.mergedUids, undefined);
    s.library = 'default';

    // L8: sanitizeZipPath trims before '..' and checks !segs.length for drive letters
    assert.throws(() => AM.buildStoreZip([{ path: 'a/ .. /b.txt', data: 'x' }]));
    assert.equal(parseZipNode(AM.buildStoreZip([{ path: '/C:/a.txt', data: 'x' }], { rejectUnsafe: false }))[0].name, 'a.txt');

    // L10: null/undefined mes and triggerFiredAt do not coerce to 0
    const nps = AM.normalizePhotoState({ img_dd000001: { holders: [{ id: 'alice', mes: null }], triggerFiredAt: null } }, m);
    assert.equal(nps.img_dd000001.holders[0].mes, undefined);
    assert.equal(nps.img_dd000001.triggerFiredAt, undefined);

    // L12: mergeDedupMeta does not widen omitted share on non-empty existing to 'public'
    assert.equal(AM.mergeDedupMeta({ id: 'x', desc: 'd' }, { share: 'public' }).share, undefined);
    assert.equal(AM.mergeDedupMeta({ id: 'x', desc: 'd' }, { share: 'private' }).share, 'private');

    // N1, N3, N4, N5, N6, N8
    for (const k of ['triggerLastTurn', 'triggerCount', 'onViewedBy', 'onViewedFired']) assert.ok(AM.CHAT_ONLY_ITEM_KEYS.includes(k));
    assert.equal(AM.groupThemeFile('1700000001_grp'), 'phonesim__group_1700000001_grp__theme.json');
    assert.ok(!AM.groupThemeFile('a__b_').includes('___'));
    const gBang = AM.groupThemeFile('grp!');
    const gHash = /group_grp_([0-9a-f]{8})__/.exec(gBang)[1];
    assert.notEqual(AM.groupThemeFile(`grp_${gHash}`), gBang);
    const spPa = AM.splitMemoryApps({ chatId: 'c', phones: { alice: { apps: [{ id: '#1', js: 'lit' }, { name: 'anon', js: 'idx' }] } } });
    const mergedPa = AM.mergeMemoryApps(spPa.slim, spPa.appsDoc);
    assert.equal(mergedPa.phones.alice.apps[0].js, 'lit');
    assert.equal(mergedPa.phones.alice.apps[1].js, 'idx');
    assert.equal(AM.sanitizeVirtualPath('-.foo'), 'foo');
    assert.ok(!/[./-]$/.test(AM.sanitizeVirtualPath('a'.repeat(158) + '/.b')));
    const cycStore = { aliases: { b: 'a' } };
    AM.recordAliases(cycStore, ['a'], 'b');
    assert.equal(cycStore.aliases.a, 'b');
    assert.equal(cycStore.aliases.b, undefined, '2-cycle broken by dropping stale reverse edge');
    const capStore = { aliases: {} };
    AM.recordAliases(capStore, Array.from({ length: AM.MAX_STORE_ALIASES + 25 }, (_, i) => `al_${i}`), 'img_00000001');
    assert.ok(Object.keys(capStore.aliases).length <= AM.MAX_STORE_ALIASES, 'store.aliases capped');
    // eslint-disable-next-line no-sparse-arrays
    assert.equal(AM.canonicalJson([1, , 3]), '[1,null,3]');
    const mBadU = { cast: { x: { id: 'x', mergedUids: 'not-array' } } };
    AM.ensureCastUids(mBadU);
    assert.equal(mBadU.cast.x.mergedUids, undefined);
    assert.equal(AM.isMeaningfulMemory({ worldSheet: {}, worldDesign: {} }), false);
    await assert.rejects(() => V.writeJsonText('evil.html', '{}'));

    // P4C.2 #2, #4, #5: filterAssets Map empty values & situation; buildVirtualTree & collectArmedPhotos redaction
    const usedMap = new Map([['u1', []], ['u2', 0], ['u3', new Set()], ['u4', [{ by: 'alice' }]], ['u5', false]]);
    const fItems = [
        { id: 'u1', key: 'k1', situation: ['rooftop rain'], desc: 'a' },
        { id: 'u2', key: 'k2', desc: 'b' },
        { id: 'u3', key: 'k3', desc: 'c' },
        { id: 'u4', key: 'k4', situation: ['cafe'], desc: 'd' },
        { id: 'u5', key: 'k5', desc: 'e' },
    ];
    assert.deepEqual(AM.filterAssets(fItems, { status: 'unused', usedIds: usedMap }).map(x => x.id), ['u1', 'u2', 'u3', 'u5']);
    assert.deepEqual(AM.filterAssets(fItems, { query: 'rooftop' }).map(x => x.id), ['u1']);
    m.cast.ghost = { id: 'ghost', name: 'Ghost', kind: 'mystery', mystery: { hideFromMe: true, linkedTo: 'alice', truth: 'GHOST_SECRET', revealed: false } };
    m.quests = [ARCS.newArc({ id: 'arc_g', name: 'Alice and Victor Kaine', linkedMysteries: ['ghost'], status: 'active', stages: [{ id: 's0', name: 'One', targetDay: 6 }] })];
    const tree = IDX.buildVirtualTree([
        { id: 'g1', key: V.keyOf(chatDir, 'g1.png'), owner: 'ghost', circuit: 'chat', kind: 'photo' },
        { id: 'g2', key: V.keyOf(chatDir, 'g2.png'), owner: 'alice', circuit: 'chat', kind: 'photo', virtualPath: 'shared/kaine-vault', virtualPathCustom: true },
    ], { m, scope: 'chat' });
    assert.equal(tree.byPath['chat/characters/ghost'].label, 'Hidden mystery');
    assert.ok(!/kaine/i.test(tree.byPath['chat/shared/kaine-vault'].label));
    lib.items = [{
        id: 'ap1', assetId: 'img_ff000001', key: V.keyOf(chatDir, 'ap1.png'), circuit: 'chat',
        owner: 'bob', subjects: ['ghost'], arcId: 'arc_g', stage: 0, kind: 'photo',
        desc: 'Alice seen with Victor Kaine', triggers: [{ type: 'storyDay', op: 'gte', n: 6 }],
    }];
    const tl = IDX.storyTimeline({ back: 1, ahead: 5 });
    const apRow = tl.days.find(d => d.day === 6).items.find(i => i.photoId === 'ap1');
    assert.ok(apRow);
    assert.ok(!/alice|victor|kaine/i.test(apRow.title + ' ' + apRow.sub), `armed photo leaked: ${JSON.stringify(apRow)}`);

    // Additive UI-reviewer H2: /thumbnail?type=... keys never collide in resolve, getAssetMeta, saveAssetMeta, or pictureVisible
    const kAlice = '/thumbnail?type=avatar&file=alice.png';
    const kBob = '/thumbnail?type=avatar&file=bob.png';
    const kCarol = '/thumbnail?type=avatar&file=carol.png';
    const cAlice = { id: 'card-alice', key: kAlice, url: kAlice, src: 'card', circuit: 'outside', owner: 'alice', kind: 'profile', desc: 'Alice card' };
    const cBob = { id: 'card-bob', key: kBob, url: kBob, src: 'card', circuit: 'outside', owner: 'bob', kind: 'profile', desc: 'Bob card' };
    lib.raw = [];
    lib.items = [cAlice, cBob];
    lib.byKey = new Map([[kAlice, cAlice], [kBob, cBob]]);
    lib.byId = new Map([['card-alice', cAlice], ['card-bob', cBob]]);
    assert.equal(lib.resolve(kAlice), cAlice);
    assert.equal(lib.resolve(kBob), cBob);
    assert.equal(lib.resolve('thumbnail?type=avatar&file=bob.png'), cBob);
    assert.equal(lib.resolve(kCarol), null, 'unmatched /thumbnail?... must not fall back to first card');
    assert.equal(IDX.getAssetMeta(kBob).key, kBob);
    const savedBob = await IDX.saveAssetMeta(kBob, { desc: 'Edited Bob', revealState: 'locked' });
    assert.equal(savedBob.key, kBob);
    assert.equal(savedBob.desc, 'Edited Bob');
    assert.equal(lib.store.items[kAlice], undefined, 'Alice card untouched');
    assert.equal(lib.store.items[kBob].desc, 'Edited Bob');
    assert.equal((disk.getJson(V.LIB_INDEX).items || {})[kBob], undefined, 'card override stays in chat index');
    assert.equal(IDX.pictureVisible(kAlice, 'alice'), true);
    assert.equal(IDX.pictureVisible(kBob, 'alice'), false);
    assert.equal(IDX.pictureVisible(kCarol, 'alice'), true);
});

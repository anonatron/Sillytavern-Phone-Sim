import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import * as PC from '../src/photo-callbacks.js';
import * as DSL from '../src/callback-dsl.js';
import * as SC from '../src/series-carry.js';
import * as PERF from '../src/perf.js';
import * as WD from '../src/world-design.js';
import * as PT from '../src/phone-theme.js';
import { MediaLibrary, MEDIA_KINDS } from '../src/media.js';
import { PHONE_DSL, KIT_FILL_SYSTEM } from '../src/prompts.js';
import { hash32 as engineHash32 } from '../src/engine.js';
import { LIB_FOLDER, INBOX_FOLDER, chatFolder } from '../src/vault.js';
import { isCharUid, freshCharUid } from '../src/asset-manifest.js';
import * as PEA from '../src/phone-extra-apps.js';
import * as PM from '../src/phone-mechanics.js';
import * as PI from '../src/phone-interactions.js';
import * as PSH from '../src/phone-shell.js';
import * as EV from '../src/events.js';
import * as RU from '../src/rules.js';
import * as ARCS from '../src/arcs.js';
import * as AB from '../src/app-bridge.js';
import * as AP from '../src/app-patch.js';
import * as PROF from '../src/profiles.js';
import { emptyMemory, rewriteCharId as memRewriteCharId } from '../src/memory.js';

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBASc4VvAAAAAElFTkSuQmCC';

function makeRng(values) {
    let i = 0;
    return () => values[i++ % values.length];
}

function makeBaseMem() {
    const used = new Set();
    const uidAlex = freshCharUid(used); used.add(uidAlex);
    const uidMaya = freshCharUid(used); used.add(uidMaya);
    const uidSam = freshCharUid(used); used.add(uidSam);
    return {
        chatId: 'chat-book-1',
        turn: 10,
        clock: { day: 5, time: '19:30', date: '2026-10-14', updated: 1234 },
        cast: {
            alex: { id: 'alex', uid: uidAlex, name: 'Alex', kind: 'character', hasPhone: true, activity: { groups: 80, social: 90, reacts: 50 } },
            maya: { id: 'maya', uid: uidMaya, name: 'Maya', kind: 'character', hasPhone: true, activity: { groups: 20, social: 30, reacts: 50 }, secret: { names: ['Vespera'], knownBy: ['alex'], knowersMayUse: true, revealed: false } },
            sam: { id: 'sam', uid: uidSam, name: 'Sam', kind: 'character', hasPhone: true, activity: { groups: 0, social: 0, reacts: 10 } },
            pend: { id: 'pend', name: 'Pending', kind: 'character', pending: true, hasPhone: true },
            ghost: { id: 'ghost', name: 'Cipher', kind: 'mystery', hasPhone: true, mystery: { linkedTo: 'maya', revealed: false, hideFromMe: true, truth: 'Cipher is Maya in disguise', motive: 'Recover the vault ledger' } },
            shop: { id: 'shop', name: 'Corner Mart', kind: 'entity', hasPhone: false },
            npc1: { id: 'npc1', name: 'Barista', kind: 'npc', hasPhone: true },
            nophone: { id: 'nophone', name: 'Hermit', kind: 'character', hasPhone: false },
            muted: { id: 'muted', name: 'Muted', kind: 'character', hasPhone: true, noPhoneContent: true },
        },
        groups: [{ name: 'Rooftop Crew', members: ['alex', 'maya', 'sam'] }],
        events: [
            { id: 'ev-gala', name: 'Autumn Gala' },
            { id: 'ev-unfired', name: 'Midnight Heist' },
            { id: 'ev-secret', name: 'Vespera Coronation' },
        ],
        eventLog: [{ eventId: 'ev-gala' }, { eventId: 'ev-secret' }],
        quests: [
            { id: 'q1', name: 'Harbor Signal', status: 'seeding', premise: 'The lighthouse broadcasts stolen cipher keys', hideFromMe: false },
        ],
        lockedThreads: ['Old dock :: sunken submarine beneath pier nine'],
        threads: [{ id: 't1', a: 'alex', b: 'maya', text: 'missing brass locket', open: true, locked: false }],
        appState: {},
        photoState: {},
        hiddenChats: {},
    };
}

/* ================================================================== 1. photo-callbacks.js */

test('P6C-1B photo-callbacks: settings clamping, store normalization, caps, BAD_KEYS, and lifecycle', () => {
    assert.deepEqual(PC.DEFAULT_PHOTO_CALLBACKS, {
        enabled: true,
        groupChance: 0.25,
        dmChance: 0.15,
        socialChance: 0.30,
        cooldownTurns: 4,
        maxPicks: 2,
        includeShared: true,
        includeMemes: true,
        minAgeTurns: 1,
        allowUnusedBank: true,
        badge: true,
    });

    const clamped = PC.normalizeCallbackSettings({
        enabled: false,
        groupChance: 25,
        dmChance: -0.5,
        socialChance: '0.4',
        cooldownTurns: 999,
        maxPicks: 0,
        minAgeTurns: -3,
        includeShared: 'no',
        includeMemes: false,
        allowUnusedBank: false,
        badge: false,
    });
    assert.equal(clamped.enabled, false);
    assert.equal(clamped.groupChance, 1);
    assert.equal(clamped.dmChance, 0);
    assert.equal(clamped.socialChance, 0.4);
    assert.equal(clamped.cooldownTurns, 50);
    assert.equal(clamped.maxPicks, 1);
    assert.equal(clamped.minAgeTurns, 0);
    assert.equal(clamped.includeShared, true);
    assert.equal(clamped.includeMemes, false);
    assert.equal(clamped.allowUnusedBank, false);
    assert.equal(clamped.badge, false);

    // Nested settings object support & strict numeric coercion (L1)
    assert.equal(PC.normalizeCallbackSettings({ photos: { callbacks: { maxPicks: 9 } } }).maxPicks, 3);
    assert.equal(PC.normalizeCallbackSettings({ enabled: false, photos: {} }).enabled, true, 'must not read top-level enabled when photos lacks callbacks');
    assert.equal(PC.normalizeCallbackSettings({ enabled: false, callbacks: null }).enabled, true);
    assert.equal(PC.normalizeCallbackSettings({ groupChance: true }).groupChance, 0.25);
    for (const badNum of ['   ', [], {}, Symbol('n'), false, null]) {
        const s = PC.normalizeCallbackSettings({ groupChance: badNum, cooldownTurns: badNum, minAgeTurns: badNum });
        assert.equal(s.groupChance, 0.25);
        assert.equal(s.cooldownTurns, 4);
        assert.equal(s.minAgeTurns, 1);
    }

    // Empty & non-mutating read
    const m = { turn: 5 };
    assert.equal(PC.isMeaningfulPhotoCallbacks(PC.emptyPhotoCallbacks()), false);
    assert.equal(PC.isMeaningfulPhotoCallbacks(null), false);
    const snap = PC.getPhotoCallbacks(m);
    assert.deepEqual(snap, PC.emptyPhotoCallbacks());
    assert.equal('photoCallbacks' in m, false, 'getPhotoCallbacks must not mutate m');

    // BAD_KEYS, case-merge, negative turns, MAX_SAFE_INTEGER, and non-mutation (tested BEFORE cap eviction)
    const dirtySmall = JSON.parse('{"lastTurn":7,"byPhoto":{"__proto__":9999,"constructor":9998,"prototype":9997,"toString":9996,"hasOwnProperty":9995,"Beach":3,"beach":5,"bad":-1,"blank":"   ","arr":[],"huge":1e30},"bySurface":{"__proto__":9999,"toString":9999,"dm:alex+maya":6},"history":[{"id":"__proto__","by":"alex","turn":1},{"id":"toString","by":"alex","turn":2},{"id":"Beach","by":"constructor","surface":"dm:alex+maya","turn":5,"at":100},{"id":"Pier","by":"hasOwnProperty","surface":"__proto__","turn":1e30,"at":200}]}');
    const dirtySmallBefore = JSON.stringify(dirtySmall);
    const normSmall = PC.normalizePhotoCallbacks(dirtySmall);
    assert.equal(JSON.stringify(dirtySmall), dirtySmallBefore, 'normalizePhotoCallbacks must not mutate input');
    for (const bk of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'tostring', 'hasownproperty']) {
        assert.equal(Object.hasOwn(normSmall.byPhoto, bk), false, `byPhoto leaked ${bk}`);
        assert.equal(Object.hasOwn(normSmall.bySurface, bk), false, `bySurface leaked ${bk}`);
    }
    assert.equal(normSmall.byPhoto.beach, 5);
    assert.equal(normSmall.byPhoto.bad, undefined);
    assert.equal(normSmall.byPhoto.blank, undefined);
    assert.equal(normSmall.byPhoto.arr, undefined);
    assert.equal(normSmall.byPhoto.huge, Number.MAX_SAFE_INTEGER);
    assert.equal(normSmall.history.length, 2);
    assert.deepEqual(normSmall.history[0], { id: 'beach', by: '', surface: 'dm:alex+maya', turn: 5, at: 100 });
    assert.deepEqual(normSmall.history[1], { id: 'pier', by: '', surface: '', turn: Number.MAX_SAFE_INTEGER, at: 200 });
    assert.equal(PC.normalizePhotoCallbacks({ lastTurn: Symbol('x') }).lastTurn, null);

    // History walk-backwards keeps valid entries behind 240+ invalid entries (L2)
    const buried = { history: [{ id: 'keeper', by: 'alex', turn: 2 }, ...Array.from({ length: 300 }, () => null)] };
    assert.equal(PC.isMeaningfulPhotoCallbacks(buried), true);
    assert.deepEqual(PC.normalizePhotoCallbacks(buried).history.map(h => h.id), ['keeper']);

    // Caps (with high-turn BAD_KEYS still excluded)
    const dirty = JSON.parse('{"lastTurn":7,"byPhoto":{"__proto__":9999,"constructor":9998,"prototype":9997,"Beach":3,"beach":5,"bad":-1},"bySurface":{"__proto__":9999,"dm:alex+maya":6},"history":[]}');
    for (let i = 0; i < 520; i++) dirty.byPhoto[`p-${i}`] = i;
    for (let i = 0; i < 210; i++) dirty.bySurface[`s-${i}`] = i;
    for (let i = 0; i < 140; i++) dirty.history.push({ id: `h-${i}`, by: 'alex', surface: 'social', turn: i, at: i });
    dirty.history.push({ id: '__proto__', by: 'alex', turn: 9999 });
    const norm = PC.normalizePhotoCallbacks(dirty);
    assert.equal(Object.prototype.hasOwnProperty.call(norm.byPhoto, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm.byPhoto, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm.byPhoto, 'prototype'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(norm.bySurface, '__proto__'), false);
    assert.equal(Object.keys(norm.byPhoto).length, PC.PHOTO_CALLBACK_CAPS.byPhoto);
    assert.equal(Object.keys(norm.bySurface).length, PC.PHOTO_CALLBACK_CAPS.bySurface);
    assert.equal(norm.history.length, PC.PHOTO_CALLBACK_CAPS.history);
    assert.equal(norm.byPhoto['p-519'], 519);
    assert.equal(norm.history.at(-1).id, 'h-139');
    assert.equal(({}).polluted, undefined);
    assert.equal(PC.isMeaningfulPhotoCallbacks(norm), true);

    // recordCallbackUse ignores empty / BAD_KEYS without mutating m
    assert.equal(PC.recordCallbackUse(m, []), 0);
    assert.equal(PC.recordCallbackUse(m, [{ id: '__proto__', by: 'alex' }]), 0);
    assert.equal('photoCallbacks' in m, false);

    // Lifecycle: record -> rewrite -> prune -> reset
    assert.equal(PC.recordCallbackUse(m, [
        { id: 'Rooftop', by: 'alex', surface: 'dm:alex+maya' },
        { id: 'Gala', by: 'maya', surface: 'group:G:alex+maya+sam' },
        { id: 'Solo', by: 'sam', surface: 'social' },
        { id: 'Named', by: 'maya', surface: 'group:alex' },
    ], { turn: 8, now: 1000 }), 4);
    PC.recordCallbackUse(m, [{ id: 'Gala', by: 'alex', surface: 'dm:maya+zoe' }], { turn: 10, now: 2000 });
    assert.equal(m.photoCallbacks.byPhoto.rooftop, 8);
    assert.equal(m.photoCallbacks.lastTurn, 10);

    // Rewrite alex -> zoe (collides dm:alex+maya -> dm:maya+zoe, keeps max 10; keeps named group:alex)
    assert.equal(PC.rewritePhotoCallbacksCharId(m, 'alex', 'zoe'), true);
    assert.equal(m.photoCallbacks.bySurface['dm:alex+maya'], undefined);
    assert.equal(m.photoCallbacks.bySurface['dm:maya+zoe'], 10);
    assert.equal(m.photoCallbacks.bySurface['group:G:maya+sam+zoe'], 8);
    assert.equal(m.photoCallbacks.bySurface['group:alex'], 8);
    assert.ok(m.photoCallbacks.history.some(h => h.id === 'rooftop' && h.by === 'zoe' && h.surface === 'dm:maya+zoe'));
    assert.equal(PC.rewritePhotoCallbacksCharId(m, 'zoe', '__proto__'), false);

    // Prune zoe: drops dm:maya+zoe & zoe's history, shrinks group:G:maya+sam+zoe -> group:G:maya+sam, lowers gala to 8, drops rooftop
    assert.equal(PC.prunePhotoCallbacksChar(m, 'zoe'), true);
    assert.equal(m.photoCallbacks.bySurface['dm:maya+zoe'], undefined);
    assert.equal(m.photoCallbacks.bySurface['group:G:maya+sam'], 8);
    assert.equal(m.photoCallbacks.byPhoto.rooftop, undefined);
    assert.equal(m.photoCallbacks.byPhoto.gala, 8);
    assert.equal(m.photoCallbacks.byPhoto.solo, 8);
    assert.equal(m.photoCallbacks.lastTurn, 8);

    // Reset profile/apps mode is a no-op; history mode clears sam's entries, social surface, and group containing sam
    assert.equal(PC.resetPhotoCallbacksChar(m, 'sam', 'profile'), false);
    assert.equal(PC.resetPhotoCallbacksChar(m, 'sam', 'apps'), false);
    assert.equal(PC.resetPhotoCallbacksChar(m, 'sam', Symbol('m')), false);
    assert.equal(PC.resetPhotoCallbacksChar(m, 'sam', 'history'), true);
    assert.equal(m.photoCallbacks.byPhoto.solo, undefined);
    assert.equal(m.photoCallbacks.bySurface.social, undefined);
    assert.equal(m.photoCallbacks.bySurface['group:G:maya+sam'], undefined);
    assert.equal(m.photoCallbacks.byPhoto.named, 8);

    // Lifecycle edge cases (L2): preserve higher byPhoto/bySurface, lower/drop social/named-group,
    // drop group:alex+zoe on merge, nested expand:dm:..., dedupe+sort rem, long surface key no split
    const ml = {
        turn: 25,
        photoCallbacks: {
            lastTurn: 25,
            byPhoto: { kept: 25, socpic: 20, other: 5 },
            bySurface: {
                social: 20,
                'group:club': 20,
                'group:alex+zoe': 9,
                'group:G:alex+zoe': 9,
                'expand:dm:alex+maya': 7,
                'group:zoe+maya+maya+alex': 6,
            },
            history: [
                { id: 'kept', by: 'alex', surface: 'social', turn: 10, at: 1 },
                { id: 'socpic', by: 'alex', surface: 'social', turn: 20, at: 2 },
                { id: 'socpic', by: 'alex', surface: 'group:club', turn: 20, at: 3 },
                { id: 'other', by: 'maya', surface: 'social', turn: 5, at: 4 },
            ],
        },
    };
    const mlMerge = JSON.parse(JSON.stringify(ml));
    assert.equal(PC.rewritePhotoCallbacksCharId(mlMerge, 'alex', 'zoe'), true);
    assert.equal(mlMerge.photoCallbacks.bySurface['group:zoe'], undefined, 'collapsed group must be dropped');
    assert.equal(mlMerge.photoCallbacks.bySurface['group:G:zoe'], undefined);
    assert.equal(mlMerge.photoCallbacks.bySurface['group:'], undefined);
    assert.equal(mlMerge.photoCallbacks.bySurface['expand:dm:maya+zoe'], 7);

    assert.equal(PC.prunePhotoCallbacksChar(ml, 'alex'), true);
    assert.equal(ml.photoCallbacks.byPhoto.kept, 25, 'higher byPhoto turn must not be lowered');
    assert.equal(ml.photoCallbacks.byPhoto.socpic, undefined);
    assert.equal(ml.photoCallbacks.bySurface.social, 5, 'social lowered to remaining maya entry');
    assert.equal(ml.photoCallbacks.bySurface['group:club'], undefined, 'named group cleared when sole entry removed');
    assert.equal(ml.photoCallbacks.bySurface['expand:dm:alex+maya'], undefined);
    assert.equal(ml.photoCallbacks.bySurface['group:maya+zoe'], 6, 'shrunk group deduped and sorted');

    // Long surface key does not split trailing char ID into a colliding prefix
    const longMembers = Array.from({ length: 16 }, (_, i) => `member${String(i).padStart(2, '0')}`);
    const longSurf = `group:${longMembers.join('+')}+alex`;
    assert.ok(longSurf.length > 120);
    const mLong = { turn: 10 };
    PC.recordCallbackUse(mLong, [{ id: 'lp', by: 'member00', surface: longSurf }], { turn: 10 });
    const savedKeys = Object.keys(mLong.photoCallbacks.bySurface);
    assert.equal(savedKeys.length, 1);
    assert.ok(savedKeys[0].length <= 120);
    const parts = savedKeys[0].slice('group:'.length).split('+');
    assert.ok(parts.at(-1).startsWith('~'), 'overflow marked with hash suffix');
    for (const p of parts.slice(0, -1)) assert.ok(longMembers.includes(p), `unsplit member ${p}`);
    assert.equal(PC.prunePhotoCallbacksChar(mLong, 'mem'), false);
    assert.equal(PC.resetPhotoCallbacksChar(mLong, 'member00', 'phone'), true);
    assert.deepEqual(mLong.photoCallbacks.bySurface, {});
});

test('P6C-1B photo-callbacks: isSharedWithChar and photoSheetMatchesNear', () => {
    const m = makeBaseMem();
    m.photoState['held-pic'] = { holders: [m.cast.maya.uid] };
    m.hiddenChats.sam = { 'D:alex+sam': 5 };

    const uses = new Map([
        ['chat-pic', [{ by: 'alex', members: ['alex', 'maya'], how: 'sent', ckey: 'D:alex+maya', order: 2 }]],
        ['deleted-chat-pic', [{ by: 'alex', members: ['alex', 'sam'], how: 'sent', ckey: 'D:alex+sam', order: 3 }]],
        ['pub-pic', [{ by: 'alex', members: ['maya'], how: 'posted', pub: true, order: 4 }]],
    ]);

    assert.equal(PC.isSharedWithChar({ id: 'held-pic', owner: 'alex' }, 'maya', { m, uses }), true);
    assert.equal(PC.isSharedWithChar({ id: 'held-pic', owner: 'alex' }, 'sam', { m, uses }), false);
    assert.equal(PC.isSharedWithChar({ id: 'chat-pic', owner: 'alex' }, 'maya', { m, uses }), true);
    assert.equal(PC.isSharedWithChar({ id: 'deleted-chat-pic', owner: 'alex' }, 'sam', { m, uses }), false);
    assert.equal(PC.isSharedWithChar({ id: 'pub-pic', owner: 'alex' }, 'maya', { m, uses }), false, 'public-only use without holder is not shared-with-them');
    assert.equal(PC.isSharedWithChar({ id: 'common', owner: 'shared' }, 'maya', { m, uses }), false);
    assert.equal(PC.isSharedWithChar({ id: 'common', owner: 'shared' }, 'maya', { m, uses, includeOwnerShared: true }), true);

    assert.equal(PC.photoSheetMatchesNear({ id: 'held-pic', owner: 'alex' }, new Set(['maya']), { m, uses }), true);
    assert.equal(PC.photoSheetMatchesNear({ id: 'chat-pic', owner: 'alex' }, new Set(['maya']), { m, uses }), true);
    assert.equal(PC.photoSheetMatchesNear({ id: 'chat-pic', owner: 'alex' }, new Set(['maya']), { m, uses, includeShared: false }), false);
    assert.equal(PC.photoSheetMatchesNear({ id: 'common', owner: 'shared' }, new Set(['sam']), { m, uses }), true);
    assert.equal(PC.photoSheetMatchesNear({ id: 'unshared', owner: 'alex' }, new Set(['sam']), { m, uses }), false);
    // M5 & L5: ignore how:'app' and non-owner u.by on non-pub how:'posted'; SYSTEM_SENDERS excluded; normChar near on owner
    const spoofUses = new Map([
        ['app-pic', [{ by: 'sam', members: ['alex'], owner: 'alex', how: 'app', order: 1 }]],
        ['post-pic', [{ by: 'sam', members: ['alex'], owner: 'alex', how: 'posted', order: 2 }]],
        ['sys-pic', [{ by: 'unknown', members: ['unknown', 'system'], how: 'sent', order: 3 }]],
    ]);
    assert.equal(PC.isSharedWithChar({ id: 'app-pic', owner: 'alex' }, 'sam', { m, uses: spoofUses }), false);
    assert.equal(PC.sharedWithIds({ id: 'app-pic', owner: 'alex' }, { m, uses: spoofUses }).has('sam'), false);
    assert.equal(PC.isSharedWithChar({ id: 'post-pic', owner: 'alex' }, 'sam', { m, uses: spoofUses }), false);
    assert.equal(PC.isSharedWithChar({ id: 'post-pic', owner: 'maya' }, 'alex', { m, uses: spoofUses }), true);
    assert.equal(PC.isSharedWithChar({ id: 'sys-pic', owner: 'alex', holders: ['unknown', 'system'] }, 'unknown', { m, uses: spoofUses }), false);
    assert.equal(PC.sharedWithIds({ id: 'sys-pic', owner: 'alex', holders: ['unknown', 'system', 'maya'] }, { m, uses: spoofUses }).has('unknown'), false);
    assert.equal(PC.photoSheetMatchesNear({ id: 'own-pic', owner: 'alex' }, new Set([m.cast.alex.uid]), { m, includeShared: false }), true);
});

test('P6C-1B photo-callbacks: eligibleCallbackPool enforces all privacy, epistemic, sender, cooldown, and weighting gates', () => {
    const m = makeBaseMem();
    m.appState.alex = {
        photos: {
            hidden: ['APP-HID'],
            deleted: [{ id: 'app-del-key', deletedAt: 100 }],
            purged: ['IMG_DEADBEEF'],
            captions: { 'Cap-Leak': 'Remember Vespera here' },
        },
    };
    m.photoState['priv-both'] = { holders: ['maya'] };
    m.photoState['priv-partial'] = { holders: ['maya'] };
    m.photoState['pub-ps-never'] = { never: ['sam'] };
    m.photoState['locked-ps'] = { revealState: 'locked' };

    const items = [
        { id: 'ok-pub', owner: 'alex', kind: 'photo', share: 'public', desc: 'Sunny rooftop coffee', tags: ['rooftop', 'coffee'], narrativeNote: 'DO_NOT_LEAK_NOTE', prompt: 'DO_NOT_LEAK_PROMPT' },
        { id: 'ok-friends', owner: 'alex', kind: 'selfie', share: 'friends', desc: 'Rainy train selfie', subjects: [m.cast.maya.uid], eventId: 'ev-gala', tags: ['gala'] },
        { id: 'ok-meme', owner: 'shared', kind: 'meme', share: 'public', desc: 'Cat staring at toast', tags: ['funny'] },
        { id: 'ok-react', owner: 'alex', kind: 'reaction', share: 'public', desc: 'Thumbs up sticker' },
        { id: 'bad-kind', owner: 'alex', kind: 'wallpaper', share: 'public', desc: 'Blue sky' },
        { id: 'bad-hidden', owner: 'alex', kind: 'photo', share: 'public', hidden: true, desc: 'x' },
        { id: 'bad-uhid', owner: 'alex', kind: 'photo', share: 'public', userHidden: true, desc: 'x' },
        { id: 'bad-locked', owner: 'alex', kind: 'photo', share: 'public', locked: true, desc: 'x' },
        { id: 'bad-del', owner: 'alex', kind: 'photo', share: 'public', deleted: true, desc: 'x' },
        { id: 'bad-purged', owner: 'alex', kind: 'photo', share: 'public', purged: true, desc: 'x' },
        { id: 'bad-hfm', owner: 'alex', kind: 'photo', share: 'public', hideFromMe: true, desc: 'x' },
        { id: 'bad-status', owner: 'alex', kind: 'photo', share: 'public', status: 'deleted', desc: 'x' },
        { id: 'bad-share', owner: 'alex', kind: 'photo', share: '', desc: 'x' },
        { id: 'bad-other', owner: 'alex', kind: 'photo', share: 'public', circuit: 'other', desc: 'x' },
        { id: 'app-hid', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'app-del', key: 'APP-DEL-KEY', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'app-prg', assetId: 'img_deadbeef', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'locked-ps', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'priv-both', owner: 'alex', kind: 'photo', share: 'private', desc: 'Just us two' },
        { id: 'priv-partial', owner: 'alex', kind: 'photo', share: 'private', desc: 'Shared with maya only' },
        { id: 'priv-solo', owner: 'alex', kind: 'photo', share: 'private', desc: 'Only alex' },
        { id: 'priv-shared-owner', owner: 'shared', kind: 'photo', share: 'private', desc: 'Unheld shared private' },
        { id: 'pub-never', owner: 'alex', kind: 'photo', share: 'public', never: ['sam'], desc: 'Not for sam' },
        { id: 'pub-ps-never', owner: 'alex', kind: 'photo', share: 'public', desc: 'PS never sam' },
        { id: 'pub-nm-never', owner: 'alex', kind: 'photo', share: 'public', desc: 'Map never sam' },
        { id: 'future-day', owner: 'alex', kind: 'photo', share: 'public', notBefore: 6, desc: 'Day 6' },
        { id: 'unfired-ev', owner: 'alex', kind: 'photo', share: 'public', eventId: 'ev-unfired', desc: 'Heist' },
        { id: 'leak-secret', owner: 'alex', kind: 'photo', share: 'public', desc: 'With Vespera at dusk' },
        { id: 'vespera-id', owner: 'alex', kind: 'photo', share: 'public', desc: 'Harbor photo' },
        { id: 'leak-think', owner: 'alex', kind: 'photo', share: 'public', desc: 'Nice <think>Vespera</think> view' },
        { id: 'leak-ev', owner: 'alex', kind: 'photo', share: 'public', eventId: 'ev-secret', desc: 'Party' },
        { id: 'leak-premise', owner: 'alex', kind: 'photo', share: 'public', desc: 'The lighthouse broadcasts stolen cipher keys tonight' },
        { id: 'leak-locked', owner: 'alex', kind: 'photo', share: 'public', desc: 'Saw sunken submarine beneath pier nine' },
        { id: 'leak-custom', owner: 'alex', kind: 'photo', share: 'public', desc: 'SPOILER_TOKEN_77' },
        { id: 'cap-leak', owner: 'alex', kind: 'photo', share: 'public', desc: 'Plain bridge' },
        { id: 'maya-only', owner: 'maya', kind: 'photo', share: 'friends', desc: 'Maya cat' },
        { id: 'maya-shared', owner: 'maya', kind: 'photo', share: 'friends', desc: 'Maya sent to alex' },
    ];
    const neverMap = { 'pub-nm-never': ['sam'] };
    const uses = new Map([
        ['maya-shared', [{ by: 'maya', members: ['maya', 'alex'], how: 'sent', ckey: 'D:alex+maya', stamp: 'Day 2', order: 1, turn: 4 }]],
        ['ok-friends', [{ by: 'alex', members: ['alex', 'maya'], how: 'sent', ckey: 'D:alex+maya', stamp: 'Day 3', order: 2, turn: 6 }]],
    ]);
    const hasSpoiler = txt => txt.includes('SPOILER_TOKEN_77');

    // Public Social: ONLY share === 'public' with empty effective never, no secret leaks, no narrativeNote/prompt
    const soc = PC.eligibleCallbackPool({ m, items, sender: 'alex', isPublic: true, neverMap, uses, hasSpoiler });
    const socIds = new Set(soc.map(x => x.id));
    assert.deepEqual([...socIds].sort(), ['ok-meme', 'ok-pub', 'ok-react']);
    const socJson = JSON.stringify(soc);
    assert.ok(!socJson.includes('DO_NOT_LEAK_NOTE'));
    assert.ok(!socJson.includes('DO_NOT_LEAK_PROMPT'));

    // DM alex -> maya (both know Vespera, and both hold priv-both / priv-partial)
    const dmMaya = PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: ['maya'], neverMap, uses, hasSpoiler, eventId: 'ev-gala', tags: ['gala'] });
    const dmMayaIds = new Set(dmMaya.map(x => x.id));
    assert.ok(dmMayaIds.has('priv-both'));
    assert.ok(!dmMayaIds.has('priv-solo'));
    assert.ok(!dmMayaIds.has('priv-shared-owner'));
    assert.ok(dmMayaIds.has('maya-shared'));
    assert.ok(!dmMayaIds.has('maya-only'));
    assert.ok(dmMayaIds.has('pub-never'), 'sam is not in alex+maya DM');
    assert.ok(dmMayaIds.has('leak-secret'), 'alex and maya both know Vespera with knowersMayUse');
    assert.ok(!dmMayaIds.has('leak-premise'));
    assert.ok(!dmMayaIds.has('leak-locked'));
    assert.ok(!dmMayaIds.has('leak-custom'));
    assert.ok(!dmMayaIds.has('future-day'));
    assert.ok(!dmMayaIds.has('unfired-ev'));
    assert.ok(!dmMayaIds.has('app-hid') && !dmMayaIds.has('app-del') && !dmMayaIds.has('app-prg'));
    assert.equal(dmMaya[0].id, 'ok-friends', 'used + shared + subject + event + tag photo ranks highest');
    assert.equal(dmMaya[0].stamp, 'Day 3');

    // Group alex -> [maya, sam]: priv-partial blocked (sam doesn't hold), never(sam) blocked, Vespera leaks blocked (incl. cap-leak & think & id & event)
    const grp = PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: ['maya', 'sam'], neverMap, uses, hasSpoiler });
    const grpIds = new Set(grp.map(x => x.id));
    assert.ok(!grpIds.has('priv-both'));
    assert.ok(!grpIds.has('priv-partial'));
    assert.ok(!grpIds.has('pub-never'));
    assert.ok(!grpIds.has('pub-ps-never'));
    assert.ok(!grpIds.has('pub-nm-never'));
    assert.ok(!grpIds.has('leak-secret'));
    assert.ok(!grpIds.has('vespera-id'));
    assert.ok(!grpIds.has('leak-think'));
    assert.ok(!grpIds.has('leak-ev'));
    assert.ok(!grpIds.has('cap-leak'));
    // Private DM `where` and `stamp` should not leak into group with sam who wasn't in that DM
    const grpFriends = grp.find(x => x.id === 'ok-friends');
    assert.equal(grpFriends.where, '');
    assert.equal(grpFriends.stamp, '');

    // Empty and self-only audience fail closed for private, secret names, AND non-empty never (H4)
    for (const aud of [[], ['alex']]) {
        const closed = PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: aud, neverMap, uses, hasSpoiler });
        const closedIds = new Set(closed.map(x => x.id));
        assert.ok(!closedIds.has('priv-both'));
        assert.ok(!closedIds.has('priv-solo'));
        assert.ok(!closedIds.has('leak-secret'));
        assert.ok(!closedIds.has('pub-never'));
        assert.ok(!closedIds.has('pub-ps-never'));
        assert.ok(!closedIds.has('pub-nm-never'));
    }
    // Explicit allowSelf: true allows Notes-to-self
    const selfOk = new Set(PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: ['alex'], allowSelf: true, neverMap, uses, hasSpoiler }).map(x => x.id));
    assert.ok(selfOk.has('priv-solo') && selfOk.has('leak-secret') && selfOk.has('pub-never'));
    // Set audience supported (L5)
    const setAud = new Set(PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: new Set(['sam']), neverMap, uses, hasSpoiler }).map(x => x.id));
    assert.ok(!setAud.has('pub-never') && !setAud.has('leak-secret'));

    // includeMemes: false & includeShared: false & allowUnusedBank: false
    const noMeme = PC.eligibleCallbackPool({ m, items, sender: 'alex', isPublic: true, neverMap, uses, hasSpoiler, settings: { includeMemes: false } });
    assert.deepEqual(noMeme.map(x => x.id), ['ok-pub']);
    const noShared = PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: ['maya'], neverMap, uses, hasSpoiler, settings: { includeShared: false } });
    assert.ok(!noShared.some(x => x.id === 'maya-shared' || x.id === 'ok-meme'));
    const usedOnly = PC.eligibleCallbackPool({ m, items, sender: 'alex', audience: ['maya'], neverMap, uses, hasSpoiler, settings: { allowUnusedBank: false } });
    assert.deepEqual(usedOnly.map(x => x.id).sort(), ['maya-shared', 'ok-friends']);

    // pictureGate callback enforced for sender and every audience member, 'ai' + gateOpts, boolean return, and fail-closed
    const gateCalls = [];
    const gated = PC.eligibleCallbackPool({
        m,
        items: [items[0]],
        sender: 'alex',
        audience: ['maya', 'sam'],
        pictureGate: (it, viewer) => { gateCalls.push(viewer); return { ok: viewer !== 'sam' }; },
    });
    assert.equal(gated.length, 0);
    assert.ok(gateCalls.includes('sam'));
    const senderGateCalls = [];
    const senderBlocked = PC.eligibleCallbackPool({
        m,
        items: [items[0]],
        sender: 'alex',
        audience: ['maya'],
        eventId: 'ev-gala',
        eventIds: ['ev-extra'],
        neverMap,
        pictureGate: (it, viewer, purpose, go) => {
            senderGateCalls.push({ id: it.id, viewer, purpose, go });
            return viewer !== 'alex';
        },
    });
    assert.equal(senderBlocked.length, 0, 'boolean false must reject sender');
    assert.deepEqual(senderGateCalls.map(c => c.viewer), ['maya', 'alex']);
    assert.ok(senderGateCalls.every(c => c.purpose === 'ai' && c.go.isPublic === false && c.go.eventId === 'ev-gala' && c.go.neverMap === neverMap));
    assert.deepEqual(senderGateCalls[0].go.audience, ['maya']);
    assert.deepEqual(senderGateCalls[0].go.eventIds, ['ev-gala', 'ev-extra']);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], pictureGate: () => true }).length, 1);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], pictureGate: () => 1 }).length, 0);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], requireGate: true }).length, 0);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], pictureGate: () => { throw new Error('boom'); } }).length, 0);

    // Invalid senders & c.activity weighting
    const sharedItem = [{ id: 's1', owner: 'shared', kind: 'photo', share: 'public', desc: 'Park' }];
    for (const bad of ['pend', 'ghost', 'shop', 'npc1', 'nophone', 'muted', 'unknown', '__proto__']) {
        assert.equal(PC.eligibleCallbackPool({ m, items: sharedItem, sender: bad, audience: ['alex'] }).length, 0, `sender ${bad} must be excluded`);
    }
    assert.equal(PC.eligibleCallbackPool({ m, items: sharedItem, sender: 'sam', mode: 'group', audience: ['alex', 'maya'] }).length, 0, 'activity.groups === 0');
    assert.equal(PC.eligibleCallbackPool({ m, items: sharedItem, sender: 'sam', isPublic: true }).length, 0, 'activity.social === 0');
    assert.equal(PC.eligibleCallbackPool({ m, items: sharedItem, sender: 'sam', mode: 'dm', audience: ['alex'] }).length, 1, 'DM still allowed');
    const multi = PC.eligibleCallbackPool({ m, items: sharedItem, senders: ['alex', 'maya', 'sam'], isPublic: true });
    assert.deepEqual(multi.map(x => x.by), ['alex', 'maya']);
    assert.ok(multi[0].weight > multi[1].weight, 'more active sender gets higher weight');

    // Cooldowns (per-photo & per-surface) and minAgeTurns
    const recentUses = new Map([
        ['ok-pub', [{ by: 'alex', members: ['alex', 'maya'], how: 'sent', turn: 10, order: 1 }]],
    ]);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], uses: recentUses, turn: 10, settings: { minAgeTurns: 1 } }).length, 0);
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0]], sender: 'alex', audience: ['maya'], uses: recentUses, turn: 11, settings: { minAgeTurns: 1 } }).length, 1);
    PC.recordCallbackUse(m, [{ id: 'ok-pub', by: 'alex', surface: 'dm:alex+maya' }], { turn: 10 });
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0], items[1]], sender: 'alex', audience: ['maya'], surface: 'dm:alex+maya', turn: 13, settings: { cooldownTurns: 4 } }).length, 0, 'surface cooldown');
    const otherSurf = PC.eligibleCallbackPool({ m, items: [items[0], items[1]], sender: 'alex', audience: ['maya'], surface: 'dm:other', turn: 13, settings: { cooldownTurns: 4 } });
    assert.deepEqual(otherSurf.map(x => x.id), ['ok-friends'], 'per-photo cooldown on ok-pub only');
    assert.equal(PC.eligibleCallbackPool({ m, items: [items[0], items[1]], sender: 'alex', audience: ['maya'], surface: 'dm:alex+maya', turn: 14, settings: { cooldownTurns: 4 } }).length, 2, 'cooldown expired');
});

test('P6C-1B photo-callbacks: rollCallbackPrompt, previewCallbackCandidates, and record-on-use-only', () => {
    const m = makeBaseMem();
    const items = [
        { id: 'p1', owner: 'alex', kind: 'photo', share: 'public', desc: 'Sunset pier' },
        { id: 'p2', owner: 'alex', kind: 'selfie', share: 'public', desc: 'Coffee cup' },
        { id: 'p3', owner: 'alex', kind: 'scene', share: 'public', desc: 'Rainy alley' },
    ];

    // Roll miss => 0 tokens, ''
    const miss = PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: ['maya'], rng: () => 0.99 });
    assert.equal(miss.text, '');
    assert.deepEqual(miss.picks, []);
    assert.equal(m.photoCallbacks, undefined);

    // Disabled => ''
    const off = PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: ['maya'], settings: { enabled: false }, rng: () => 0 });
    assert.equal(off.text, '');

    // Empty pool => ''
    const empty = PC.rollCallbackPrompt({ m, items: [], sender: 'alex', audience: ['maya'], rng: () => 0 });
    assert.equal(empty.text, '');

    // Roll hit (DM) does NOT record cooldown until record() is called
    const hit = PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: ['maya'], rng: makeRng([0.05, 0.0, 0.0]) });
    assert.equal(hit.picks.length, 2);
    assert.notEqual(hit.picks[0].id, hit.picks[1].id);
    assert.ok(hit.text.includes('[CALLBACK:<id>]'));
    assert.ok(!hit.text.includes('[SOCIAL:'), 'nudge must not invite [SOCIAL:<id>] bypass');
    assert.equal(m.photoCallbacks, undefined, 'roll alone must not record cooldown');
    assert.equal(hit.record([]), 0);
    assert.equal(m.photoCallbacks, undefined);
    assert.equal(hit.record([hit.picks[0].id]), 1);
    assert.equal(m.photoCallbacks.byPhoto[hit.picks[0].id], 10);
    assert.equal(m.photoCallbacks.bySurface['dm:alex+maya'], 10);

    // Social format
    const soc = PC.rollCallbackPrompt({ m, items, sender: 'alex', isPublic: true, rng: makeRng([0.1, 0.0]) });
    assert.ok(soc.text.includes('"callback": true'));
    assert.ok(soc.text.includes('"throwback"'));
    assert.ok(!soc.picks.some(p => p.id === hit.picks[0].id), 'recorded photo is on cooldown');

    // Preview (force: true) bypasses surface cooldown and disabled flag, never mutates
    const prev = PC.previewCallbackCandidates({ m, items, sender: 'alex', audience: ['maya'], settings: { enabled: false }, rng: () => 0 });
    assert.equal(prev.total, 2);
    assert.equal(prev.picks.length, 2);
    assert.equal(prev.record(['p2']), 0);
    assert.equal(m.photoCallbacks.history.length, 1);

    // Preview with ignoreSurfaceCooldown: false and no explicit surface agrees on total/pool/picks (L3) & single scan
    const prevCd = PC.previewCallbackCandidates({ m, items, sender: 'alex', audience: ['maya'], ignoreSurfaceCooldown: false, rng: () => 0 });
    assert.equal(prevCd.surface, 'dm:alex+maya');
    assert.equal(prevCd.total, 0);
    assert.deepEqual(prevCd.picks, []);
    assert.deepEqual(prevCd.pool, []);
    let scanCalls = 0;
    PC.previewCallbackCandidates({ m, items: [items[1]], sender: 'alex', audience: ['maya'], pictureGate: () => { scanCalls++; return true; }, rng: () => 0 });
    assert.equal(scanCalls, 2, 'single eligibleCallbackPool scan (maya + alex, not 4)');

    // rng edge cases: 0 hits, 1/NaN/null/false miss (Nit)
    assert.equal(PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: ['sam'], rng: () => 0 }).picks.length, 2);
    for (const badR of [1, NaN, -0.1, null, false, '0', Symbol('r')]) {
        assert.equal(PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: ['sam'], rng: () => badR }).text, '');
    }

    // Long defaultSurfaceKey wrapped in cleanSurfaceKey hits early cooldown check (L2)
    const manyAud = Array.from({ length: 18 }, (_, i) => `member${String(i).padStart(2, '0')}`);
    const longHit = PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: manyAud, rng: () => 0 });
    assert.ok(longHit.surface.length <= 120);
    longHit.record([longHit.picks[0].id]);
    let rngCalled = false;
    const longCd = PC.rollCallbackPrompt({ m, items, sender: 'alex', audience: manyAud, rng: () => { rngCalled = true; return 0; } });
    assert.equal(longCd.text, '');
    assert.equal(rngCalled, false, 'early surface cooldown check must match truncated key');

    // Multi-sender weighting groups by photo ID first (no N× skew on shared photo, L4)
    const mw = makeBaseMem();
    const sIds = [];
    for (let i = 0; i < 10; i++) {
        const id = `u${i}`;
        mw.cast[id] = { id, name: `U${i}`, kind: 'character', hasPhone: true, activity: { social: 50 } };
        sIds.push(id);
    }
    const skewItems = [
        { id: 'shared-meme', owner: 'shared', kind: 'meme', share: 'public', desc: 'Shared meme' },
        { id: 'solo-pic', owner: 'u0', kind: 'photo', share: 'public', desc: 'Solo pic' },
    ];
    // shared-meme weight = 1.75 * 1.125, solo-pic weight = 1.0 * 1.125 -> solo-pic starts at 1.75/2.75 = 0.636 (not 17.5/18.5 = 0.946)
    const pickSolo = PC.rollCallbackPrompt({ m: mw, items: skewItems, senders: sIds, isPublic: true, settings: { maxPicks: 1 }, rng: makeRng([0, 0.7]) });
    assert.equal(pickSolo.picks[0].id, 'solo-pic');
    const pickShared = PC.rollCallbackPrompt({ m: mw, items: skewItems, senders: sIds, isPublic: true, settings: { maxPicks: 1 }, rng: makeRng([0, 0.1, 0.99]) });
    assert.equal(pickShared.picks[0].id, 'shared-meme');
    assert.equal(pickShared.picks[0].by, 'u9');
});

test('P6C-1B photo-callbacks: O(n) DSL parser, no-ReDoS, extractCallbackIds, and formatCallbackToken', () => {
    // src/callback-dsl.js is zero-import and re-exported identically from photo-callbacks.js
    const dslSrc = fs.readFileSync(new URL('../src/callback-dsl.js', import.meta.url), 'utf8');
    assert.ok(!/^\s*import\b|\bimport\s*\(/m.test(dslSrc), 'callback-dsl.js must have zero imports');
    assert.equal(PC.parseCallbackToken, DSL.parseCallbackToken);
    assert.equal(PC.findCallbackTokens, DSL.findCallbackTokens);
    assert.equal(PC.extractCallbackIds, DSL.extractCallbackIds);
    assert.equal(PC.formatCallbackToken, DSL.formatCallbackToken);

    const bareSrc = '  [CALLBACK]  ';
    const bare = PC.parseCallbackToken(bareSrc);
    assert.equal(bare.bare, true);
    assert.equal(bare.ref, '');
    assert.equal(bare.mode, 'plain');
    assert.equal(bare.start, 2);
    assert.equal(bare.end, 12);
    assert.equal(bareSrc.slice(bare.start, bare.end), bare.raw);

    const simple = PC.parseCallbackToken('[callback:rooftop-1]');
    assert.equal(simple.bare, false);
    assert.equal(simple.id, 'rooftop-1');
    assert.equal(simple.mode, 'plain');

    const dash = PC.parseCallbackToken('[CALLBACK-rooftop-1]');
    assert.equal(dash.id, 'rooftop-1');

    const cap = PC.parseCallbackToken('[CALLBACK:beach|Day 3] “miss this!”');
    assert.equal(cap.id, 'beach');
    assert.equal(cap.stamp, 'Day 3');
    assert.equal(cap.caption, 'miss this!');
    assert.equal(cap.mode, 'caption');

    const meme = PC.parseCallbackToken('[CALLBACK:cat] "when you" “forget keys”');
    assert.equal(meme.top, 'when you');
    assert.equal(meme.bottom, 'forget keys');
    assert.equal(meme.caption, '');
    assert.equal(meme.mode, 'meme');

    const quotedSrc = '  [QUOTE:maya| remember? ] [CALLBACK:beach] "yep"  ';
    const quoted = PC.parseCallbackToken(quotedSrc);
    assert.equal(quoted.quote.who, 'maya');
    assert.equal(quoted.quote.text, 'remember?');
    assert.equal(quoted.id, 'beach');
    assert.equal(quoted.caption, 'yep');
    assert.equal(quotedSrc.slice(quoted.start, quoted.end), '[CALLBACK:beach] "yep"');
    assert.equal(PC.parseCallbackToken('[QUOTE:maya|hi] [CALLBACK:beach]', { allowQuotePrefix: false }), null);
    const inlSrc = '  [QUOTE:maya|hi]\n  see [CALLBACK:beach] now  ';
    const inl = PC.parseCallbackToken(inlSrc, { allowInline: true });
    assert.equal(inlSrc.slice(inl.start, inl.end), '[CALLBACK:beach]');

    // M10 & L9: matching quote pairs, escaped quotes, ws >= 1 inline, empty quotes, caps, surrogate-safe, BAD_KEYS
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] "she said “hi”"').caption, 'she said “hi”');
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] "she said \\"hi\\""').caption, 'she said "hi"');
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] ”bad”'), null);
    const inlineQuoted = PC.findCallbackTokens('"[CALLBACK:a]" and "b" [POST:alex|"[CALLBACK:c]"|"x"] “[CALLBACK:d]” “e”');
    assert.deepEqual(inlineQuoted.map(t => [t.id, t.mode, t.caption]), [['a', 'plain', ''], ['c', 'plain', ''], ['d', 'plain', '']]);
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] ""').mode, 'plain');
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] "" ""').mode, 'plain');
    assert.equal(PC.parseCallbackToken('[CALLBACK:a] "" "bot"').mode, 'meme');
    const longCap = PC.parseCallbackToken(`[CALLBACK:a] "${'x'.repeat(199)}😀${'y'.repeat(50)}"`);
    assert.equal(longCap.caption.length, 199, 'capped at 200 without splitting surrogate pair');
    assert.ok(longCap.caption.isWellFormed());
    const longMeme = PC.parseCallbackToken(`[CALLBACK:a] "${'t'.repeat(250)}" "${'b'.repeat(250)}"`);
    assert.equal(longMeme.top.length, 160);
    assert.equal(longMeme.bottom.length, 160);
    assert.equal(PC.formatCallbackToken({ id: '__pro|to__' }), '');
    assert.equal(PC.formatCallbackToken({ id: 'toString' }), '');
    assert.equal(PC.formatCallbackToken({ id: '|||' }), '');
    assert.equal(PC.formatCallbackToken({ id: '' }), '[CALLBACK]');
    const slashRt = PC.parseCallbackToken(PC.formatCallbackToken({ id: 'a', caption: 'trail\\' }));
    assert.equal(slashRt.caption, 'trail\\');
    assert.deepEqual(PC.extractCallbackIds('[CALLBACK:__proto__] [CALLBACK:toString] [CALLBACK:ok]'), ['ok']);

    assert.equal(PC.parseCallbackToken('[CALLBACK:]'), null);
    assert.equal(PC.parseCallbackToken('[CALLBACK:a|b|c]'), null);
    assert.equal(PC.parseCallbackToken('hello [CALLBACK:beach] world'), null);
    assert.equal(PC.parseCallbackToken('hello [CALLBACK:beach] world', { allowInline: true }).id, 'beach');

    assert.deepEqual(
        PC.extractCallbackIds('[QUOTE:maya|hi] [CALLBACK:Beach]\n[CALLBACK]\n[CALLBACK:rooftop|Day 1] "x" [CALLBACK:beach]'),
        ['beach', 'rooftop'],
    );

    const fmt = PC.formatCallbackToken({
        id: 'beach|bad[1]\n"x"',
        stamp: 'Day 3|[\r\n"z"]',
        top: 'hi "there"\n[ok]',
        bottom: 'bye | now',
    });
    assert.ok(!/[\r\n]/.test(fmt));
    const rt = PC.parseCallbackToken(fmt);
    assert.ok(rt);
    assert.equal(rt.id, 'beachbad1x');
    assert.equal(rt.stamp, 'Day 3 z');
    assert.equal(rt.top, 'hi there ok');
    assert.equal(rt.bottom, 'bye now');

    // Adversarial long inputs (no ReDoS)
    const t0 = performance.now();
    const evil1 = '[CALLBACK:' + 'a'.repeat(100000);
    const evil2 = '[CALLBACK:a] "'.repeat(10000);
    const evil3 = '[CALLBACK:a]' + ' '.repeat(100000) + '"' + 'x'.repeat(100000);
    assert.equal(PC.parseCallbackToken(evil1), null);
    assert.ok(PC.extractCallbackIds(evil2).length === 1);
    assert.equal(PC.parseCallbackToken(evil3), null);
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 1000, `expected linear-time parse, took ${elapsed}ms`);
});

test('P6C-1B photo-callbacks: resolveScriptCallbacks and validateSocialCallback', () => {
    const m = makeBaseMem();
    const items = [
        { id: 'rooftop-1', owner: 'alex', kind: 'photo', share: 'public', desc: 'Night rooftop lights', tags: ['rooftop', 'night'] },
        { id: 'rooftop-2', owner: 'alex', kind: 'photo', share: 'public', desc: 'Fresh rooftop sunset', tags: ['rooftop', 'sunset'] },
        { id: 'selfie-1', owner: 'alex', kind: 'selfie', share: 'friends', desc: 'Smiling selfie', tags: ['happy'] },
        { id: 'rooftop', owner: 'alex', kind: 'photo', share: 'private', desc: 'Private rooftop photo' },
        { id: 'pub-never', owner: 'alex', kind: 'photo', share: 'public', never: ['sam'], desc: 'No sam' },
        { id: 'maya-pub', owner: 'maya', kind: 'photo', share: 'public', desc: 'Maya garden', tags: ['garden'] },
    ];
    const uses = new Map([
        ['rooftop-1', [{ by: 'alex', members: [], how: 'posted', pub: true, stamp: 'Day 2', order: 1, turn: 3 }]],
    ]);
    PC.recordCallbackUse(m, [{ id: 'rooftop-1', by: 'alex', surface: 'dm:alex+maya' }], { turn: 10 });

    const script = [
        '[[PHONE:ALEX:WITH=MAYA]]',
        '[alex] 20:01** [CALLBACK:rooftop-1] “still my fav”',
        '[alex] 20:02** [CALLBACK:rooftop]',
        '[alex] 20:03** [QUOTE:maya|show me] [CALLBACK:selfie] "here"',
        '[alex] 20:04** [QUOTE:maya|nope] [CALLBACK:no-such-tag-999]',
        '[alex] 20:05** [CALLBACK]',
        '[alex] 20:06** look at this [CALLBACK:rooftop] okay',
        '[alex] 20:07** hey [maya] 20:08** [CALLBACK:maya-pub] "top" "bot"',
        '[POST:alex|"check [CALLBACK:selfie-1]"]',
    ].join('\n');

    const res = PC.resolveScriptCallbacks(script, { m, items, uses, rng: () => 0 });
    const lines = res.script.split('\n');
    assert.ok(lines.includes('[alex] 20:01** [CALLBACK:rooftop-1] "still my fav"'), 'exact ID ignores cooldown');
    assert.ok(!res.script.includes('[CALLBACK:rooftop]') && !lines.some(l => l.includes('20:02**')), 'disallowed exact ID must NOT fall through to off-cooldown rooftop-2 tag match');
    assert.ok(lines.includes('[alex] 20:03** [QUOTE:maya|show me] [CALLBACK:selfie-1] "here"'), 'tag/kind pinned after QUOTE');
    assert.ok(!res.script.includes('no-such-tag-999') && !res.script.includes('nope'), 'dropped whole-message QUOTE line removed');
    assert.ok(lines.some(l => l.startsWith('[alex] 20:05** [CALLBACK:') && !l.includes('[CALLBACK]')), 'bare CALLBACK pinned');
    assert.ok(lines.includes('[alex] 20:06** look at this okay'), 'inline dropped callback stripped cleanly');
    assert.ok(lines.includes('[maya] 20:08** [CALLBACK:maya-pub] "top" "bot"'), 'packed speaker attributed to maya');
    assert.ok(!res.script.includes('[POST:alex|"check [CALLBACK:selfie-1]"]'), 'friends-only photo dropped from public POST');
    assert.equal(res.dropped, 4);
    assert.ok(res.used.some(u => u.id === 'rooftop-1' && u.by === 'alex'));
    assert.ok(res.used.some(u => u.id === 'maya-pub' && u.by === 'maya'));

    // Self-only script with no other participant fails closed on private photo
    const solo = PC.resolveScriptCallbacks('[[PHONE:ALEX]]\n[alex] 10:00** [CALLBACK:rooftop]', { m, items });
    assert.equal(solo.dropped, 1);
    assert.equal(solo.used.length, 0);

    // validateSocialCallback
    const orig = { by: 'alex', text: 'Throwback! [CALLBACK:rooftop-1]' };
    const v1 = PC.validateSocialCallback(orig, { m, items, uses });
    assert.equal(v1.valid, true);
    assert.equal(v1.usedId, 'rooftop-1');
    assert.equal(v1.item.img, 'rooftop-1');
    assert.equal(v1.item.callback, true);
    assert.equal(v1.item.throwback, 'Day 2');
    assert.equal(v1.item.text, 'Throwback!');
    assert.ok(orig.text.includes('[CALLBACK:rooftop-1]'), 'must not mutate input item');

    // Spoiler throwback stamp falls back to safe cand.stamp
    const vStamp = PC.validateSocialCallback({ by: 'alex', text: 'hi', img: 'rooftop-1', callback: true, throwback: 'Vespera night' }, { m, items, uses });
    assert.equal(vStamp.valid, true);
    assert.equal(vStamp.item.throwback, 'Day 2');

    // Friends-only & never-list & unknown callback stripped
    for (const badImg of ['selfie-1', 'pub-never', 'unknown-id']) {
        const vb = PC.validateSocialCallback({ by: 'alex', text: 'hi', img: badImg, callback: true, throwback: 'Day 1' }, { m, items, uses });
        assert.equal(vb.valid, false, badImg);
        assert.equal(vb.usedId, '');
        assert.equal(vb.item.img, undefined);
        assert.equal(vb.item.callback, undefined);
        assert.equal(vb.item.throwback, undefined);
    }

    // Non-callback unknown img: stripped by default, preserved when allowNewImg: true
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'new', img: 'fresh-pic' }, { m, items }).valid, false);
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'new', img: 'fresh-pic' }, { m, items, allowNewImg: true }).valid, true);
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'plain text' }, { m, items }).valid, true);
});

test('P6C-1B photo-callbacks: security hardening (H1-H5, M1-M7, L4-L9)', () => {
    const m = makeBaseMem();
    m.cast.zoe = { id: 'zoe', name: 'Zoe', kind: 'character', hasPhone: true, activity: { groups: '   ', social: [] } };
    m.cast.hidchar = { id: 'hidchar', uid: 'u_hid_1', name: 'Hidden', kind: 'character', hasPhone: true, mystery: { hideFromMe: true, revealed: false } };
    m.cast.sam.networks = { rivalnet: true };
    m.events.push({ id: 'ev-hid', name: 'Quiet', hideFromMe: true });
    m.eventLog.push({ eventId: 'ev-hid' }, { eventId: 'ev-log-hid', hideFromMe: true });
    m.quests.push({ id: 'q-hid', name: 'Quiet Arc', hideFromMe: true });
    m.groups.push({ name: 'Big Crew', members: ['alex', 'maya', 'zoe', 'sam'] });
    m.photoState['priv-am'] = { holders: ['maya'] };
    m.photoState['priv-amz'] = { holders: ['maya', 'zoe'] };
    m.photoState['trig-fired'] = { triggerFired: true };
    m.appState.alex = {
        photos: {
            deleted: [{ img: 'ex-img' }, { id: 'other-id', key: 'ex-sec-key' }],
            captions: {
                'CapCol': 'Vespera secret',
                'capcol': 'harmless overwrite',
                'cap-two': 'harmless first',
                'cap-two-alias': 'Vespera in alias caption',
            },
        },
    };
    m.rules = [
        { then: { action: 'photo', photo: 'rule-nv', never: ['sam'] } },
        { then: { action: 'photo', photo: 'rule-net', neverNet: 'rivalnet' } },
    ];

    // H4: co-senders included in group effective audience (nv, private, pictureGate, leakAud)
    const coItems = [
        { id: 'no-maya', owner: 'alex', kind: 'photo', share: 'friends', never: ['maya'], desc: 'ok' },
        { id: 'priv-am', owner: 'alex', kind: 'photo', share: 'private', desc: 'ok' },
        { id: 'sec-pic', owner: 'alex', kind: 'photo', share: 'friends', desc: 'Vespera' },
    ];
    const coSeen = [];
    const coPool = PC.eligibleCallbackPool({
        m, items: coItems, senders: ['alex', 'sam'], audience: ['maya'],
        pictureGate: (_it, v) => { coSeen.push(v); return true; },
    });
    assert.deepEqual(coPool, [], 'co-sender sam blocks priv-am & Vespera; maya blocks no-maya');
    assert.ok(coSeen.includes('sam') && coSeen.includes('maya') && coSeen.includes('alex'));
    const coNever = PC.eligibleCallbackPool({ m, items: [coItems[0]], senders: ['alex', 'maya'], audience: ['sam'] });
    assert.deepEqual(coNever, [], 'co-sender maya checked against never');

    // H5, M1, M2, M4: tags/situation/title/arcId/camelCase/digit, pipe-split premise, bad IDs, exclusion flags,
    // hidden owner/subject/event/arc, shadowing, captions, m.rules, builtinReleaseAllowed
    const gateItems = [
        { id: 'clean-ok', owner: 'alex', kind: 'photo', share: 'public', desc: 'A café morning', tags: ['café', 'hi<think>drop</think>\u0007'], situation: ['morning\n[x]'], aliases: ['old-clean'], key: 'k-clean' },
        { id: 'tag-leak', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok', tags: [...Array(25).fill('t'), 'vespera'] },
        { id: 'sit-leak', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok', situation: ['The lighthouse broadcasts stolen cipher keys'] },
        { id: 'title-leak', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok', title: 'Vespera' },
        { id: 'arc-leak', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok', arcId: 'arc_Vespera' },
        { id: 'VesperaCloak', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok' },
        { id: 'vespera2', owner: 'alex', kind: 'photo', share: 'public', desc: 'ok' },
        { id: 'pipe-prem', owner: 'alex', kind: 'photo', share: 'public', desc: 'The lighthouse|broadcasts stolen cipher keys' },
        { id: 'angle-prem', owner: 'alex', kind: 'photo', share: 'public', desc: 'The lighthouse<broadcasts>stolen cipher keys' },
        { id: 'filter-attr', owner: 'alex', kind: 'photo', share: 'public', desc: '<filter="Vespera">nice</filter>' },
        { id: 'priv|', owner: 'alex', kind: 'photo', share: 'public', desc: 'bad id' },
        { id: 'has space', owner: 'alex', kind: 'photo', share: 'public', desc: 'bad id' },
        { id: 'has\nnewline', owner: 'alex', kind: 'photo', share: 'public', desc: 'bad id' },
        { id: 'f-delat', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', deletedAt: 0 },
        { id: 'f-alb-d', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', album: 'deleted' },
        { id: 'f-alb-h', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', album: 'hidden' },
        { id: 'f-rev-h', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', revealState: 'hidden' },
        { id: 'f-inbox-c', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', circuit: 'inbox' },
        { id: 'f-inbox-s', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', status: 'inbox' },
        { id: 'f-sprite', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', src: 'sprite' },
        { id: 'f-ign', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', ignore: true },
        { id: 'f-role-i', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', role: 'ignore' },
        { id: 'f-role-h', owner: 'alex', kind: 'photo', share: 'public', desc: 'x', role: 'hidden' },
        { id: 'f-hid-ow', owner: 'ghost', holders: ['alex'], kind: 'photo', share: 'public', desc: 'x' },
        { id: 'f-hid-sub', owner: 'alex', subjects: ['u_hid_1'], kind: 'photo', share: 'public', desc: 'x' },
        { id: 'f-hid-ev', owner: 'alex', eventId: 'ev-hid', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'f-hid-log', owner: 'alex', eventId: 'ev-log-hid', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'f-hid-arc', owner: 'alex', arcId: 'q-hid', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'ex-img', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'ex-sec', key: 'ex-sec-key', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'capcol', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'cap-two', aliases: ['cap-two-alias'], owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'rule-nv', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        { id: 'rule-net', owner: 'alex', kind: 'photo', share: 'public', desc: 'x' },
        // Shadowing: disallowed non-hidden 'beach' blocks later eligible 'beach'; hidden 'cove' does not
        { id: 'beach', owner: 'alex', kind: 'photo', share: 'private', desc: 'priv' },
        { id: 'beach', owner: 'alex', kind: 'photo', share: 'public', desc: 'pub' },
        { id: 'cove', owner: 'alex', kind: 'photo', share: 'private', hidden: true, desc: 'old' },
        { id: 'cove', owner: 'alex', kind: 'photo', share: 'public', desc: 'live' },
        // builtinReleaseAllowed: role, triggers, offeredToAi, held+event+triggers
        { id: 'rel-role', owner: 'alex', kind: 'photo', share: 'public', role: 'event', desc: 'x' },
        { id: 'rel-trig', owner: 'alex', kind: 'photo', share: 'public', triggers: [{ type: 'flag' }], desc: 'x' },
        { id: 'rel-offered', owner: 'alex', kind: 'photo', share: 'public', role: 'event', offeredToAi: true, desc: 'x' },
        { id: 'rel-ev-held-ok', owner: 'alex', kind: 'photo', share: 'public', eventId: 'ev-gala', revealState: 'held', desc: 'x' },
        { id: 'rel-ev-held-trig', owner: 'alex', kind: 'photo', share: 'public', eventId: 'ev-gala', revealState: 'held', triggers: [{ type: 'flag' }], desc: 'x' },
        { id: 'trig-fired', owner: 'alex', kind: 'photo', share: 'public', eventId: 'ev-gala', revealState: 'held', triggers: [{ type: 'flag' }], desc: 'x' },
    ];
    const pubRes = PC.eligibleCallbackPool({ m, items: gateItems, sender: 'alex', isPublic: true });
    assert.deepEqual(pubRes.map(x => x.id).sort(), ['clean-ok', 'cove', 'rel-ev-held-ok', 'rel-offered', 'trig-fired']);
    const cleanRow = pubRes.find(x => x.id === 'clean-ok');
    assert.deepEqual(cleanRow.tags, ['café', 'hi']);
    assert.deepEqual(cleanRow.situation, ['morning x']);
    // builtinReleaseAllowed runs even when a permissive custom pictureGate is passed
    assert.equal(PC.eligibleCallbackPool({ m, items: [gateItems.find(x => x.id === 'rel-role')], sender: 'alex', isPublic: true, pictureGate: () => true }).length, 0);
    // checkSender rejects mystery.hideFromMe even when kind === 'character'; zoe blank/[] activity defaults to 50 (not 0)
    assert.equal(PC.eligibleCallbackPool({ m, items: [{ id: 's', owner: 'shared', kind: 'photo', share: 'public', desc: 'ok' }], sender: 'hidchar', isPublic: true }).length, 0);
    assert.equal(PC.eligibleCallbackPool({ m, items: [{ id: 's', owner: 'shared', kind: 'photo', share: 'public', desc: 'ok' }], sender: 'zoe', isPublic: true }).length, 1);
    // neverMap accepts Map and mixed-case keys
    assert.equal(PC.eligibleCallbackPool({ m, items: [gateItems[0]], sender: 'alex', isPublic: true, neverMap: new Map([['CLEAN-OK', ['sam']]]) }).length, 0);
    assert.equal(PC.eligibleCallbackPool({ m, items: [gateItems[0]], sender: 'alex', isPublic: true, neverMap: { 'Clean-Ok': ['sam'] } }).length, 0);

    // M1 & M5: truncated stamp/where leak, sender-visible usedCount/lastUsedTurn, alias byPhoto max, taken/safe stamp, formatUseWhere
    const truncUses = new Map([
        ['clean-ok', [
            { by: 'alex', members: ['alex', 'maya'], how: 'sent', stamp: 'Day 1', order: 1, turn: 2 },
            { by: 'alex', members: ['alex', 'maya', 'sam'], how: 'sent', group: true, title: 'The lighthouse broadcasts stolen cipher keys', stamp: 'x'.repeat(42) + ' Vespera', order: 2, turn: 4 },
        ]],
    ]);
    const trGrp = PC.eligibleCallbackPool({ m, items: [gateItems[0]], sender: 'alex', audience: ['maya', 'sam'], uses: truncUses });
    assert.equal(trGrp[0].stamp, '', 'truncated stamp leak rejected');
    assert.equal(trGrp[0].where, '', '>40-char premise where rejected');
    const sharedPic = [{ id: 'sh', owner: 'shared', kind: 'photo', share: 'public', desc: 'Park', aliases: ['sh-old'] }];
    const dmOnlyUses = new Map([['sh', [{ by: 'alex', members: [m.cast.alex.uid, m.cast.maya.uid], how: 'sent', stamp: 'Day 2', order: 1, turn: 9 }]]]);
    const samView = PC.eligibleCallbackPool({ m, items: sharedPic, sender: 'sam', audience: ['zoe'], uses: dmOnlyUses, turn: 9, settings: { minAgeTurns: 2 } });
    assert.equal(samView.length, 1);
    assert.equal(samView[0].used, 0, 'sam cannot see alex+maya private DM use');
    assert.equal(samView[0].lastUsedTurn, null);
    const alexView = PC.eligibleCallbackPool({ m, items: sharedPic, sender: 'alex', audience: ['maya'], uses: dmOnlyUses, turn: 12, nameOf: () => { throw new Error('nope'); } });
    assert.equal(alexView[0].where, 'maya', 'formatUseWhere normalizes UIDs and guards throwing nameOf');
    // store.byPhoto across lookupKeys (alias) taken as max for minAgeTurns when cooldownTurns < minAgeTurns
    PC.recordCallbackUse(m, [{ id: 'sh-old', by: 'alex', surface: 'social' }], { turn: 11 });
    assert.equal(PC.eligibleCallbackPool({ m, items: sharedPic, sender: 'alex', audience: ['maya'], uses: dmOnlyUses, turn: 13, settings: { cooldownTurns: 1, minAgeTurns: 5 } }).length, 0);

    // M6: turn 0 / null / rollback does not permanently lock out cooldown or minAgeTurns; recordCallbackUse overwrites stale future
    const mr = makeBaseMem();
    mr.turn = 20;
    PC.recordCallbackUse(mr, [{ id: 'clean-ok', by: 'alex', surface: 'dm:alex+maya' }], { turn: 20 });
    const futureUses = new Map([['clean-ok', [{ by: 'alex', members: ['alex', 'maya'], how: 'sent', turn: 20, order: 1 }]]]);
    mr.turn = null;
    assert.equal(PC.eligibleCallbackPool({ m: mr, items: [gateItems[0]], sender: 'alex', audience: ['maya'], surface: 'dm:alex+maya', uses: futureUses }).length, 1);
    assert.equal(PC.rollCallbackPrompt({ m: mr, items: [gateItems[0]], sender: 'alex', audience: ['maya'], turn: 0, rng: () => 0 }).picks.length, 1);
    PC.recordCallbackUse(mr, [{ id: 'clean-ok', by: 'alex', surface: 'dm:alex+maya', turn: 6 }, { id: 'clean-ok', by: 'alex', surface: 'dm:alex+maya', turn: 4 }], { turn: 4 });
    assert.equal(mr.photoCallbacks.byPhoto['clean-ok'], 6, 'overwrites stale future 20 and takes max within batch');
    assert.equal(mr.photoCallbacks.bySurface['dm:alex+maya'], 6);
    assert.equal(mr.photoCallbacks.lastTurn, 6);

    // H2, H3, H5, M1, M3, L4, L5, L9: resolveScriptCallbacks
    const sItems = [
        { id: 'pub-a', owner: 'alex', kind: 'photo', share: 'public', desc: 'A café cup', tags: ['café'], aliases: ['pub-a-alias'], key: 'k-pub-a', url: '/user/images/PhoneSim_chat_1/alex__pub.png' },
        { id: 'fr-a', owner: 'alex', kind: 'selfie', share: 'friends', desc: 'Friends only', tags: ['smile'] },
        { id: 'priv-am', owner: 'alex', kind: 'photo', share: 'private', desc: 'Alex+Maya', url: '/user/images/PhoneSim_chat_1/alex__priv.png', path: 'user/images/PhoneSim_chat_1/alex__priv.png', full: '/full/alex__priv.png' },
        { id: 'priv-amz', owner: 'alex', kind: 'photo', share: 'private', desc: 'Trio' },
        { id: 'nv-sam', owner: 'alex', kind: 'photo', share: 'public', never: ['sam'], desc: 'No sam' },
        { id: 'pub-m', owner: 'maya', kind: 'photo', share: 'public', desc: 'Maya pic' },
    ];
    const sUses = new Map([['pub-a', [{ by: 'alex', members: [], how: 'posted', pub: true, stamp: 'Day 2', order: 1, turn: 1 }]]]);
    const pubScript = [
        '[[PHONE:ALEX:WITH=MAYA]]',
        '[POST:"[CALLBACK:fr-a]"]',
        '[alex] 20:01** [POST:maya|"[CALLBACK:pub-a]"]',
        '[NEWS:"[CALLBACK:fr-a]"]',
        '[JOBS:"[CALLBACK:fr-a]"]',
        '[GUILD:"[CALLBACK:fr-a]"]',
        '[APP:social|"[CALLBACK:fr-a]"]',
        '[APP:news|"[CALLBACK:fr-a]"]',
        '[APP:forum|"[CALLBACK:fr-a]"]',
        '[POST:"[CALLBACK:pub-a|Day 9]"]',
        '[POST:alex|"[CALLBACK:pub-a]"|"x"]',
        '[alex] 20:02** [CALLBACK:pub-a]',
        '[alex] 20:03** [QUOTE:maya|see [CALLBACK:priv-am]] hi',
        '[alex] 20:04** [CALLBACK:pub-a-alias]',
        '[alex] 20:05** [CALLBACK:café]',
        '[alex] 20:06** [CALLBACK:a]',
    ].join('\n');
    const pr = PC.resolveScriptCallbacks(pubScript, { m, items: sItems, uses: sUses, attachStamp: true, rng: () => 0 });
    assert.ok(!pr.script.includes('fr-a'));
    assert.ok(!pr.script.includes('20:01**'), 'timed POST attributed to maya drops alex-only pub-a');
    assert.ok(pr.script.includes('[POST:"[CALLBACK:pub-a]"]'), 'stamp omitted inside POST event');
    assert.ok(pr.script.includes('[POST:alex|"[CALLBACK:pub-a]"|"x"]'), 'inline quote not swallowed');
    assert.ok(pr.script.includes('[alex] 20:02** [CALLBACK:pub-a|Day 2]'), 'attachStamp works on normal line');
    assert.ok(pr.script.includes('[alex] 20:03** [QUOTE:maya|see] hi'), 'CALLBACK inside QUOTE stripped');
    assert.ok(!PC.extractCallbackIds(pr.script).includes('priv-am'));
    assert.ok(pr.script.includes('[alex] 20:04** [CALLBACK:pub-a|Day 2]'), 'alias resolves');
    assert.ok(pr.script.includes('[alex] 20:05** [CALLBACK:pub-a|Day 2]'), 'Unicode tag matches');
    assert.ok(!pr.script.includes('20:06**'), '1-char tag does not match word "a"');

    // H3: packed without space, non-callback line packed + <br>, untimed speaker, [CALL:sam], GROUP= norm/unresolved, superset, union audience, __proto__ speaker
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:WITH=MAYA]]\n[alex] 20:00** hey[maya] 20:08** [CALLBACK:pub-a]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX]]\n[alex] 20:00** hi [maya] 20:01** yo\n[CALLBACK:pub-a]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX]]<br>[sam] 20:00** hi<br>[alex] 20:01** [CALLBACK:nv-sam]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:WITH=MAYA]]\n[sam]hey\n[alex] 20:01** [CALLBACK:nv-sam]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:WITH=MAYA]]\n[CALL:sam]\n[alex] 20:01** [CALLBACK:nv-sam]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:GROUP=Rooftop-Crew]]\n[alex] 20:01** [CALLBACK:nv-sam]', { m, items: sItems, audience: ['alex', 'maya'] }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:GROUP=Unknown-Club:WITH=MAYA]]\n[alex] 20:01** [CALLBACK:priv-am]', { m, items: sItems }).dropped, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:GROUP=Unknown-Club:WITH=MAYA]]\n[alex] 20:01** [CALLBACK:priv-am]', { m, items: sItems, groups: [{ name: 'Unknown Club', members: ['alex', 'maya'] }] }).used.length, 1);
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:WITH=MAYA,ZOE]]\n[alex] 20:01** [CALLBACK:priv-amz]', { m, items: sItems }).dropped, 1, 'superset Big Crew includes sam');
    assert.equal(PC.resolveScriptCallbacks('[[PHONE:ALEX:WITH=MAYA]]\n[alex] 20:00** hi\n[__proto__] 20:01** [CALLBACK:pub-a]', { m, items: sItems }).dropped, 1);

    // H5 & M1: caption/top/bottom leak check (incl. >200-char truncated tail, <think>/<filter>, cross-arg, and it passed to hasSpoiler)
    const seenItems = [];
    const capRes = PC.resolveScriptCallbacks([
        '[[PHONE:ALEX:WITH=SAM]]',
        `[alex] 20:01** [CALLBACK:pub-a] "${'x'.repeat(196)} Vespera"`,
        '[alex] 20:02** [CALLBACK:pub-a] "hi <think>secret</think> there"',
        '[alex] 20:03** [CALLBACK:pub-a] "Vespera" "safe bot"',
        '[alex] 20:04** [CALLBACK:pub-a] "Maya is" "Cipher"',
        '[alex] 20:05** [CALLBACK:pub-a|Day 1] "ok"',
    ].join('\n'), {
        m, items: sItems,
        hasSpoiler: (txt, it) => { if (txt === 'Day 1') seenItems.push(it && it.id); return false; },
    });
    const cLines = capRes.script.split('\n');
    assert.ok(cLines.includes('[alex] 20:01** [CALLBACK:pub-a]'));
    assert.ok(cLines.includes('[alex] 20:02** [CALLBACK:pub-a] "hi there"'));
    assert.ok(cLines.includes('[alex] 20:03** [CALLBACK:pub-a] "" "safe bot"'));
    assert.ok(cLines.includes('[alex] 20:04** [CALLBACK:pub-a]'));
    assert.deepEqual(seenItems, ['pub-a']);

    // L4: enabled: false drops bare/tag in resolveScriptCallbacks, keeps exact ID, honors allowWhenDisabled
    const disScript = '[[PHONE:ALEX:WITH=MAYA]]\n[alex] 20:01** [CALLBACK]\n[alex] 20:02** [CALLBACK:café]\n[alex] 20:03** [CALLBACK:pub-a]';
    const disRes = PC.resolveScriptCallbacks(disScript, { m, items: sItems, settings: { enabled: false } });
    assert.equal(disRes.dropped, 2);
    assert.deepEqual(disRes.used.map(u => u.id), ['pub-a']);
    assert.equal(PC.resolveScriptCallbacks(disScript, { m, items: sItems, settings: { enabled: false }, allowWhenDisabled: true }).dropped, 0);

    // H1, H5, M1, M7, L4: validateSocialCallback hardening
    const protoItem = JSON.parse('{"by":"alex","text":"hi","__proto__":{"img":"priv-am","callback":true}}');
    const vp = PC.validateSocialCallback(protoItem, { m, items: sItems });
    assert.equal(Object.getPrototypeOf(vp.item), Object.prototype);
    assert.equal(vp.item.img, undefined);
    assert.equal(vp.item.callback, undefined);
    assert.equal(Object.hasOwn(vp.item, '__proto__'), false);

    for (const spoof of ['priv-am?v=1', 'priv-am#x', 'PhoneSim_chat_1/alex__priv.png', 'user/images/PhoneSim_chat_1/alex__priv.png', '/full/alex__priv.png', 'https://evil.example/a.png', '../x', 'a'.repeat(65), 'toString']) {
        const vs = PC.validateSocialCallback({ by: 'alex', text: 'x', img: spoof }, { m, items: sItems, allowNewImg: true });
        assert.equal(vs.valid, false, `spoof ${spoof}`);
        assert.equal(vs.item.img, undefined);
    }
    const vTrim = PC.validateSocialCallback({ by: 'alex', text: 'x', img: '  fresh-1  ', callback: false, throwback: '' }, { m, items: sItems, allowNewImg: true });
    assert.equal(vTrim.valid, true);
    assert.equal(vTrim.item.img, 'fresh-1');
    assert.equal(Object.hasOwn(vTrim.item, 'callback'), false);
    assert.equal(Object.hasOwn(vTrim.item, 'throwback'), false);

    // resolveAsset hook blocks private alias/m.images and resolves eligible public alias; throw fails closed
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'x', img: 'alias-priv' }, { m, items: sItems, allowNewImg: true, resolveAsset: () => ({ id: 'priv-am', share: 'private' }) }).valid, false);
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'x', img: 'alias-pub' }, { m, items: sItems, allowNewImg: true, resolveAsset: () => sItems[0] }).item.img, 'pub-a');
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: 'x', img: 'alias-err' }, { m, items: sItems, allowNewImg: true, resolveAsset: () => { throw new Error('boom'); } }).valid, false);

    // Non-string/non-boolean fields & blank img
    for (const bad of [
        { by: 'alex', img: ['priv-am'] },
        { by: 'alex', callback: 'true', img: 'pub-a' },
        { by: 'alex', callback: 1 },
        { by: 'alex', throwback: ['Vespera'] },
        { by: 'alex', throwback: true },
    ]) {
        const vb = PC.validateSocialCallback(bad, { m, items: sItems, allowNewImg: true });
        assert.equal(vb.valid, false);
        assert.equal(Object.hasOwn(vb.item, 'img'), false);
        assert.equal(Object.hasOwn(vb.item, 'callback'), false);
        assert.equal(Object.hasOwn(vb.item, 'throwback'), false);
    }
    const vBlank = PC.validateSocialCallback({ by: 'alex', text: 'hi', img: '   ', callback: false, throwback: '  ' }, { m, items: sItems });
    assert.equal(vBlank.valid, true);
    assert.equal(Object.hasOwn(vBlank.item, 'img'), false);
    assert.equal(Object.hasOwn(vBlank.item, 'callback'), false);
    assert.equal(Object.hasOwn(vBlank.item, 'throwback'), false);

    // caption/snippet lift, rejected lifted.caption NOT copied, leaking lifted.caption dropped, rawImg does not borrow lifted.stamp
    const vRejCap = PC.validateSocialCallback({ by: 'alex', text: '[CALLBACK:priv-am] "secret cap"' }, { m, items: sItems });
    assert.equal(vRejCap.valid, false);
    assert.equal(vRejCap.item.text, '');
    const vLeakCap = PC.validateSocialCallback({ by: 'alex', text: '[CALLBACK:pub-a] "Vespera"' }, { m, items: sItems });
    assert.equal(vLeakCap.valid, true);
    assert.equal(vLeakCap.item.text, '');
    const vSnip = PC.validateSocialCallback({ by: 'alex', snippet: 'see [CALLBACK:pub-a] "nice"' }, { m, items: sItems });
    assert.equal(vSnip.valid, true);
    assert.equal(vSnip.item.img, 'pub-a');
    assert.equal(vSnip.item.snippet, 'see');
    assert.equal(vSnip.item.text, 'nice');
    const vMix = PC.validateSocialCallback({ by: 'alex', img: 'pub-a', text: '[CALLBACK:priv-am|Stolen] "Other"' }, { m, items: sItems });
    assert.equal(vMix.valid, true);
    assert.equal(vMix.item.img, 'pub-a');
    assert.equal(vMix.item.throwback, undefined, 'must not borrow lifted.stamp when rawImg is set');
    assert.equal(vMix.item.text, '');

    // Truncated throwback leak (no cand.stamp) & cand.stamp preferred over AI throwback & it passed to hasSpoiler
    const tbItems = [];
    const vTbLeak = PC.validateSocialCallback({ by: 'alex', img: 'pub-a', callback: true, throwback: 'x'.repeat(42) + ' Vespera' }, {
        m, items: sItems, hasSpoiler: (_t, it) => { tbItems.push(it && it.id); return false; },
    });
    assert.equal(vTbLeak.item.throwback, undefined);
    assert.ok(tbItems.includes('pub-a'));
    assert.equal(PC.validateSocialCallback({ by: 'alex', img: 'pub-a', callback: true, throwback: 'Tampered' }, { m, items: sItems, uses: sUses }).item.throwback, 'Day 2');

    // M7: !isCallback allows entity and activity.social === 0 and shared/meme even with includeShared/includeMemes false
    const memeItems = [{ id: 'm1', owner: 'shared', kind: 'meme', share: 'public', desc: 'Funny' }];
    const vShop = PC.validateSocialCallback({ by: 'shop', text: 'sale', img: 'm1', callback: false }, { m, items: memeItems, noPhoneContent: id => id === 'shop', settings: { includeShared: false, includeMemes: false } });
    assert.equal(vShop.valid, true);
    assert.equal(Object.hasOwn(vShop.item, 'callback'), false);
    assert.equal(PC.validateSocialCallback({ by: 'sam', text: 'hi', img: 'm1' }, { m, items: memeItems }).valid, true);
    assert.equal(PC.validateSocialCallback({ by: 'shop', text: 'tb', img: 'm1', callback: true }, { m, items: memeItems }).valid, false);

    // L4: enabled: false gates callback items in validateSocialCallback, keeps !isCallback, honors allowWhenDisabled
    assert.equal(PC.validateSocialCallback({ by: 'alex', img: 'pub-a', callback: true }, { m, items: sItems, settings: { enabled: false } }).valid, false);
    assert.equal(PC.validateSocialCallback({ by: 'alex', text: '[CALLBACK]' }, { m, items: sItems, settings: { enabled: false } }).valid, false);
    assert.equal(PC.validateSocialCallback({ by: 'alex', img: 'pub-a', callback: true }, { m, items: sItems, settings: { enabled: false }, allowWhenDisabled: true }).valid, true);
    assert.equal(PC.validateSocialCallback({ by: 'alex', img: 'pub-a' }, { m, items: sItems, settings: { enabled: false } }).valid, true);
});

/* ================================================================== 2. series-carry.js */

function makeSeriesFixture() {
    const m = makeBaseMem();
    m.memCursor = 42;
    m.turn = 88;
    m.currentPov = 'alex';
    m.povLocked = true;
    m.renamedIds = { oldalex: 'alex', oldpend: 'pend' };
    m.mergedIds = { alexdup: 'alex', penddup: 'pend' };
    m.notDupes = ['alex+sam', 'alex+pend'];
    m.npcPromoteNo = ['npc1', 'pend'];
    m.relTypes = ['Sworn Ally', 'sworn ally', ''];
    m.cast.alex.bio = 'Works at dock; leaked sk-1234567890abcdef123456 and my-secret-cfg-key-9999';
    m.cast.alex.apiKey = 'should-vanish';
    m.cast.alex.auth = { key: 'auth-key-vanish', profileId: 'auth-prof-vanish', label: 'ok' };
    m.cast.alex.rel = { maya: 'close', pend: 'stranger' };
    m.cast.alex.nick = { maya: 'May', pend: 'P' };
    m.cast.alex.num = { maya: true };
    m.cast.alex.netRel = { guild: { type: 'colleague', number: true }, pend: { type: 'ally', number: false } };
    m.cast.alex.knows = {
        maya: [{ text: 'Likes espresso', with: ['sam', 'pend'], from: 'chat', mesId: 17, msgIdx: 17, turn: 9, at: 999, _order: 17.01, order: 17 }],
        pend: [{ text: 'Pending secret', from: 'chat' }],
    };
    m.cast.alex.offscreen = [{ text: 'Walked the pier', turn: 14, mesId: 14 }];
    m.cast.alex.memories = [{ text: 'Saw the fog', turn: 15 }];
    m.cast.alex.lastSeen = { maya: 80 };
    m.cast.alex.outreach = { enabled: true, picked: ['maya', 'pend'], state: { lastTurn: 55, day: 5, today: 2, runs: 9 } };
    m.cast.maya.rel = { alex: 'close' };
    m.cast.maya.secret.knownBy = ['alex', 'pend'];
    m.cast.ghost.mystery.sent = 4;
    m.cast.ghost.mystery.log = [{ text: 'Sent hint', turn: 21, mesId: 21 }];
    delete m.cast.sam.uid; // should get a permanent uid without mutating m
    m.groups = [{ name: 'Rooftop Crew', members: ['alex', 'maya', 'sam', 'pend'] }];

    m.world = { networkName: 'HarborNet', location: 'Oakhaven' };
    m.worldSheet = { sections: { setting: { text: 'Foggy port city' } } };
    m.worldDesign = { era: '2030s', palette: { accent: '#22c55e' } };
    m.forumBoards = [
        { id: 'b1', name: 'Guild', passphrase: 'secret-board-pw' },
        { id: 'b2', name: 'Open', passphrase: '' },
        { id: 'b3', name: 'Hashed', passHash: 'a1b2c3d4' },
        { id: 'b4', name: 'Numeric', passphrase: 778899 },
    ];
    m.weather = {
        climate: 'coastal', hemisphere: 'south', multiDayStorms: true,
        customConditions: [{ id: 'ash', label: 'Ashfall' }], location: 'Oakhaven',
        days: { '2026-10-14': { hi: 18 } }, areaDays: { dock: {} }, lastTurn: 80, sig: 'old',
    };
    m.phoneTheme = { pack: 'noir-editorial' };
    m.phoneThemes = { alex: { carrier: 'AlexNet' }, pend: { carrier: 'PendNet' } };
    m.appSkins = { chats: { label: 'Chirp' } };
    m.homeLayout = { items: ['chats'] };
    m.homeLayouts = { alex: { items: ['chats', 'wallet'] }, pend: { items: ['chats'] } };
    m.deviceState = {
        alex: { blocked: ['npc1', 'pend'], wallpaper: 'wp.png', lockedApps: ['notes'], passcodeHint: 'cat', passcode: ' 4321 ', locked: true, nowPlaying: { title: 'Rain' } },
        pend: { passcodeHint: 'drop' },
    };
    m.optInApps = { wallet: true, maps: true };
    m.phoneOptInApps = { alex: { clock: true }, pend: { music: true } };
    m.minds = {
        alex: { facts: [{ text: 'Pier 4 is locked', from: 'sms', mesId: 12, turn: 4, at: 500 }] },
        pend: { facts: [{ text: 'Drop me', from: 'sms' }] },
    };
    m.loreMap = {
        'HarborBook::12': { knowers: ['alex', 'pend'], source: 'canon', charId: 'alex', ref: 'char:alex', mesId: 9, chatId: 'chat-book-1' },
        'HarborBook::13': { knowers: ['pend'], source: 'canon', charId: null, ref: 'r13', mesId: 10, chatId: 'chat-book-1' },
        'HarborBook::14': { knowers: ['__none__'], source: 'memories', charId: 'maya', rolledBack: true, mesId: 11, chatId: 'chat-book-1' },
        'HarborBook::15': { knowers: ['alex'], source: 'characters', charId: 'pend', chatId: 'chat-book-1' },
        '../evil::1': { knowers: ['public'], source: 'canon' },
    };
    m.threads.push(
        { id: 't-done', a: 'alex', b: 'sam', text: 'old resolved', open: false },
        { id: 't-pend2', a: 'alex', b: 'pend', text: 'drop pending pair', open: true },
        { id: 't-pend3', parties: ['alex', 'maya', 'pend'], a: 'alex', b: 'maya', text: 'keep trimmed trio', open: true },
    );
    m.flags = ['met_maya', 'met_maya'];
    m.notes = [{ id: 'n1', text: 'Keep tone noir', mesId: 3 }];
    m.memoryLog = [{ id: 'ml1', who: 'alex', text: 'Found key', mesId: 19, turn: 7 }, { id: 'ml2', who: 'pend', text: 'Drop' }];
    m.quests[0].targets = ['alex', 'pend'];
    m.quests[0].journal = [{ day: 1, text: 'First signal', turn: 2 }];
    m.quests.push(
        {
            id: 'q-hidden', name: 'HIDDEN_ARC_TITLE_XYZ', status: 'active', hideFromMe: true,
            premise: 'ULTRA_SECRET_PREMISE_XYZ', stageTurn: 40, fromTurn: 12, lastSeedTurn: 77,
            stages: [{ id: 's1', name: 'One', brief: 'First beat' }, { id: 's2', name: 'Two', brief: 'Second beat' }],
            stage: 1, clues: [{ id: 'c1', text: 'Torn map', mesId: 33, turn: 22, knowers: ['alex', 'pend'] }],
        },
        { id: 'q-res', name: 'Done Arc', status: 'resolved', premise: 'old' },
        { id: 'q-arch', name: 'Archived Arc', status: 'archived', enabled: true, premise: 'old' },
        { id: 'q-aban', name: 'Abandoned Arc', status: 'abandoned', enabled: true, premise: 'old' },
        { id: 'q-done', name: 'Done2', status: 'done', enabled: true, premise: 'old' },
    );
    m.clues = [
        { id: 'cl1', scope: 'pov', ownerId: 'alex', title: 'Ticket stub', arcId: 'q1', mesId: 25, turn: 11, status: 'open' },
        { id: 'cl-kept-res', scope: 'author', title: 'Closed on active arc', arcId: 'q1', status: 'resolved' },
        { id: 'cl-dangling-res', scope: 'author', title: 'Closed on dropped arc', arcId: 'q-res', status: 'resolved' },
        { id: 'cl-pend', scope: 'pov', ownerId: 'pend', title: 'Pending clue', status: 'open' },
        { id: 'cl-drop', scope: 'author', title: 'Trash', status: 'dismissed' },
    ];
    m.hotlines = [{ id: 'hl1', number: '555-0199', label: 'Harbor Tip', dialedBy: ['alex'], dialedCount: 3 }];
    m.burners = [
        { id: 'br1', ownerId: 'maya', handle: 'nightowl', number: '555-0144', linkedMysteryId: 'ghost', knowers: ['alex', 'pend'] },
        { id: 'br-pend', ownerId: 'pend', handle: 'pendalt', number: '555-0145' },
    ];
    m.appProfiles = {
        'x-club': {
            id: 'x-club',
            label: 'Club',
            kit: 'forum',
            installedOn: ['alex', 'pend'],
            permissions: { wallet: 'allow', images: 'allow', notify: 'ask' },
            limits: { allowedFlags: ['secret_flag'], requireUserGesture: false, maxTokensPerCall: 500000 },
            levers: { passphrase: 'open sesame', passHash: 'deadbeef', order: 2 },
            js: 'const APP_PASS_HASH="cafebabe"; const appUnlockKey=()=>"app:"+APP_PASS_HASH;',
            data: {
                ckey: 'G:club',
                key: 'non-auth-key-kept',
                settings: { ai: { apiKey: 'nope', key: 'nope' } },
                provider: { key: 'provider-key-vanish' },
                connectionProfile: 'prof-secret',
                boards: [
                    { id: 'vip', name: 'VIP', passphrase: 'sword' },
                    { id: 'gen', name: 'Gen', passphrase: '' },
                    { id: 'hashb', name: 'HashB', passHash: '1122aabb' },
                ],
            },
        },
        'x-shop': { id: 'x-shop', label: 'Mart', kit: 'shop', data: { catalog: [{ id: 'i1', name: 'Tea' }], orders: [{ id: 'o1', by: 'alex' }] } },
        'x-book': { id: 'x-book', label: 'Seats', kit: 'bookings', data: { services: [{ id: 'sv1', name: 'Table' }], bookings: [{ id: 'bk1', by: 'alex' }] } },
        'x-game': { id: 'x-game', label: 'Arcade', kit: 'game', data: { scores: [{ by: 'alex', score: 99 }] } },
    };
    m.appCadence = [{ id: 'cd1', who: 'alex', state: { lastTurn: 44, day: 5, today: 3, runs: 12, delayedUntil: 50 } }];
    m.appFlags = { 'app:x-club:mode': 'open' };
    m.phones = {
        alex: {
            apps: [{ id: 'x-mini', label: 'Mini', permissions: { wallet: 'allow', flags: 'allow' }, levers: { passphrase: 'mini-secret-pw' } }],
            feeds: { news: [{ title: 'STALE_BOOK1_FEED' }] },
            appState: { 'x-mini': { stale: true } },
        },
        pend: { apps: [{ id: 'x-pend', label: 'Pend' }], feeds: {}, appState: {} },
    };
    m.events = [
        { id: 'ev-rec', name: 'Market Day', enabled: true, recurring: true, runs: 5, targets: ['alex'], state: { lastTurn: 60, delayedUntil: 70 } },
        { id: 'ev-spent', name: 'One Shot Done', enabled: false, recurring: false, runs: 1, state: { lastTurn: 10 } },
        { id: 'ev-spent-on', name: 'One Shot Still Enabled', enabled: true, recurring: false, runs: 2, state: { lastTurn: 12 } },
        { id: 'ev-fresh', name: 'Unfired One Shot', enabled: true, recurring: false, runs: 0 },
    ];
    m.rules = [
        { id: 'r1', name: 'Rain alert', scope: { kind: 'profile', id: 'alex' }, often: { mode: 'everyN', n: 3 }, lastTurn: 50, fired: true, state: { runs: 3, lastTurn: 50, delayedUntil: 55 } },
        { id: 'r-once-spent', name: 'Spent Once', enabled: true, often: { mode: 'once', n: 1 }, state: { runs: 1, lastTurn: 5 } },
        { id: 'r-once-fresh', name: 'Fresh Once', enabled: true, often: { mode: 'once', n: 1 }, state: { runs: 0, lastTurn: null } },
    ];
    m.inventory = { alex: [{ name: 'Brass Key', n: 1, mesId: 8 }], pend: [{ name: 'Drop', n: 1 }] };
    m.extraApps = {
        alex: {
            wallet: {
                currency: '€', balance: 250, allowNegative: false,
                accounts: [{ id: 'ac1', name: 'Checking', balance: 250 }],
                passes: [{ id: 'ps1', title: 'Ferry Pass' }],
                ledger: [{ id: 'tx1', amount: 10, direction: 'out', title: 'Coffee', peerId: 'maya' }],
                receipts: [{ id: 'rc1', amount: 10, title: 'Coffee receipt' }],
            },
            maps: {
                mapImage: '/user/images/PhoneSim_library/harbor_map.png',
                places: [{ id: 'pl1', label: 'Pier 4' }],
                pins: [{ id: 'p1', label: 'Dock Gate', x: 20, y: 40 }],
                favorites: ['pl1'],
                shareMode: 'selected',
                shareLocationWith: ['maya', 'pend'],
                lastCheckIn: 'Pier 4',
                lastCheckInAt: 12345,
                history: ['legacy-old'],
            },
            voicememos: {
                items: [{ id: 'vm1', title: 'Log 1', transcript: 'Static on pier', pin: '9999', hasPin: true, locked: true, speaker: 'maya' }],
                deleted: [{ id: 'vm-old' }],
            },
            music: {
                tracks: [{ id: 'tr1', title: 'Foghorn', artist: 'Docks' }],
                playlists: [{ id: 'plm1', name: 'Night', trackIds: ['tr1'] }],
                episodes: [{ id: 'ep1', title: 'Harbor Hour' }],
                liked: ['tr1'],
                current: { title: 'Foghorn', artist: 'Docks', playing: true },
                nowPlaying: { title: 'LegacySong' },
            },
            clock: {
                zones: [{ id: 'tz1', label: 'UTC', offsetMin: 0 }],
                alarms: [{ id: 'am1', label: 'Wake', time: '07:00', snoozedUntil: '07:10', lastFiredKey: 'd1:07:00' }],
                countdowns: [{ id: 'cd1', label: 'Regatta', targetDate: '2027-06-01' }],
                running: true,
            },
        },
        pend: { wallet: { balance: 50 } },
    };
    m.extraShared = {
        mapImage: '/user/images/PhoneSim_library/city_map.png',
        mapPins: [{ id: 'sp1', label: 'Lighthouse', x: 80, y: 15 }],
        places: [{ id: 'spl1', label: 'Old Quay' }],
        stations: [{ id: 'st1', name: 'Harbor FM', freq: '98.1' }],
        episodes: [{ id: 'sep1', title: 'Tide Report' }],
        sharedPlaylists: [{ id: 'shpl1', name: 'Crew Mix' }],
    };
    m.appState = {
        alex: {
            contacts: { maya: { note: 'Friend' }, pend: { note: 'Drop' } },
            customContacts: [{ id: 'cc1', name: 'Dentist', number: '555-0100' }],
            weatherUnit: 'f',
            weatherArea: 'Docks',
            chats: { stale: true },
            reactions: { stale: true },
            browser: { history: ['STALE_HISTORY'] },
            callLogs: [{ id: 'c1' }],
            voicemails: [{ id: 'v1' }],
            notes: { items: [{ id: 'nt1', title: 'Secret', pin: '654321' }] },
        },
        pend: { weatherArea: 'Drop' },
    };
    m.photoState = { img_11223344: { never: ['sam'] } };
    // Ephemeral state that must NEVER be exported
    m.blocks = { 'm:1:0': { key: 'm:1:0', script: 'STALE_BLOCK' } };
    m.backlog = { pairs: { 'alex+maya': { lines: ['STALE_BACKLOG'] } } };
    m.queue = [{ id: 'q-stale', text: 'STALE_QUEUE' }];
    m.publicFeeds = { social: [{ text: 'STALE_PUB' }] };
    m.photoCallbacks = { lastTurn: 80, byPhoto: { p1: 80 }, bySurface: { social: 80 }, history: [{ id: 'p1', by: 'alex', surface: 'social', turn: 80, at: 1 }] };
    m.snoopLog = [{ who: 'alex' }];
    m.alerts = [{ id: 'a1' }];
    m.appHistory = { 'x-club': [{ id: 'rev1' }] };
    m.appIdeas = [{ id: 'idea1', title: 'STALE_IDEA' }];
    m.appSchedule = [{ id: 'sch1', owner: 'alex', evId: 'STALE_SCHED' }];
    m.images = { p1: { url: '/user/images/PhoneSim_chat_abc/STALE_IMG.png' } };
    m.scene = { pins: ['alex'], excludes: ['sam'] };
    m.trigPrev = { rel: { alex: { maya: 'STALE_TRIG' } } };
    m.sceneSeen = { alex: 1 };
    m.npcSeen = { npc1: 1 };
    m.npcUsed = { npc1: 1 };
    m.lastOffscreenShown = [{ id: 'alex' }];
    m.usage = { calls: 99 };
    m.promptLog = [{ p: 'STALE_PROMPT' }];

    const settings = {
        ai: { customKey: 'my-secret-cfg-key-9999', customUrl: 'https://private-llm.example.invalid/v1' },
        cardThemes: { 'card-1': { pack: 'modern-glass' } },
        cardOptInApps: { 'card-1': { music: true } },
    };
    const libraryItems = [
        { key: '/user/images/PhoneSim_library/alex__beach.png', url: '/user/images/PhoneSim_library/alex__beach.png', folder: 'PhoneSim_library', circuit: 'library', scope: 'story', id: 'beach', assetId: 'img_11223344', owner: 'alex', kind: 'photo', desc: 'Beach day', prompt: 'SECRET_IMG_PROMPT', narrativeNote: 'SECRET_IMG_NOTE', share: 'public', tags: ['sun'], never: ['npc1'] },
        { key: '/user/images/PhoneSim_library/vespera__cloak.png', url: PNG_1X1, scope: 'library', id: 'vespera-cloak', assetId: 'img_55667788', owner: 'maya', kind: 'photo', desc: 'Cloak', share: 'private' },
        { key: '/user/images/PhoneSim_library/big.png', url: 'data:image/png;base64,' + 'A'.repeat(70000), scope: 'library', id: 'big-data', owner: 'shared', kind: 'photo', desc: 'Huge inline' },
        { key: '/user/images/PhoneSim_chat_abc/priv.png', url: '/user/images/PhoneSim_chat_abc/priv.png', folder: 'PhoneSim_chat_abc', circuit: 'chat', scope: 'chat', id: 'chat-priv', owner: 'alex' },
        { key: '/user/images/PhoneSim_chat_abc/spoof.png', scope: 'library', id: 'chat-spoof', owner: 'alex' },
        { key: '/user/images/PhoneSim_library/bad.svg', url: '/user/images/PhoneSim_library/bad.svg', scope: 'library', id: 'svg-item', owner: 'shared' },
    ];
    return { m, settings, libraryItems };
}

test('P6C-1B series-carry: export with real schemas, stripping, pending exclusion, and carried fields', () => {
    const { m, settings, libraryItems } = makeSeriesFixture();
    const beforeJson = JSON.stringify(m);

    const snap = SC.exportSeriesSnapshot({
        m,
        settings,
        cardKey: 'card-1',
        libraryItems,
        bookTitle: 'Book One',
        nextBookTitle: 'Book Two',
        notes: 'Fresh start in autumn',
        now: 5000,
    });

    assert.equal(JSON.stringify(m), beforeJson, 'exportSeriesSnapshot must not mutate m');
    assert.equal(snap.schema, SC.SERIES_SCHEMA);
    assert.equal(snap.v, 1);
    const snapJson = JSON.stringify(snap);

    for (const forbidden of [
        'sk-1234567890abcdef123456', 'my-secret-cfg-key-9999', 'private-llm.example.invalid',
        'should-vanish', 'auth-key-vanish', 'auth-prof-vanish', 'provider-key-vanish', 'prof-secret',
        'open sesame', 'sword', 'secret-board-pw', 'mini-secret-pw', 'deadbeef', 'cafebabe', 'a1b2c3d4', '1122aabb', '778899',
        '4321', '9999', '654321',
        'STALE_BLOCK', 'STALE_BACKLOG', 'STALE_QUEUE', 'STALE_PUB', 'STALE_BOOK1_FEED', 'STALE_HISTORY', 'STALE_PROMPT',
        'STALE_IDEA', 'STALE_SCHED', 'STALE_IMG', 'STALE_TRIG',
        'SECRET_IMG_PROMPT', 'SECRET_IMG_NOTE', 'PhoneSim_chat_abc', 'chat-priv', 'chat-spoof',
        'chat-book-1', '../evil',
    ]) {
        assert.ok(!snapJson.includes(forbidden), `snapshot leaked ${forbidden}`);
    }

    // Cast & newly carried fields & pending filtering
    assert.equal(snap.data.cast.cast.pend, undefined);
    assert.equal(snap.data.cast.cast.alex.uid, m.cast.alex.uid);
    assert.ok(isCharUid(snap.data.cast.cast.sam.uid));
    assert.deepEqual(snap.data.cast.cast.maya.secret.names, ['Vespera']);
    assert.deepEqual(snap.data.cast.cast.maya.secret.knownBy, ['alex']);
    assert.deepEqual(snap.data.cast.cast.alex.rel, { maya: 'close' });
    assert.deepEqual(snap.data.cast.cast.alex.netRel, { guild: { type: 'colleague', number: true }, pend: { type: 'ally', number: false } }, 'netRel is network-keyed');
    assert.deepEqual(snap.data.cast.cast.alex.knows, { maya: [{ text: 'Likes espresso', with: ['sam'], from: 'chat' }] });
    assert.deepEqual(snap.data.cast.cast.alex.offscreen, [{ text: 'Walked the pier' }]);
    assert.deepEqual(snap.data.cast.cast.alex.memories, [{ text: 'Saw the fog' }]);
    assert.equal(snap.data.cast.cast.alex.lastSeen, undefined);
    assert.equal(snap.data.cast.cast.ghost.mystery.sent, 0);
    assert.deepEqual(snap.data.cast.cast.ghost.mystery.log, [{ text: 'Sent hint' }]);
    assert.deepEqual(snap.data.cast.groups[0].members, ['alex', 'maya', 'sam']);
    assert.deepEqual(snap.data.cast.renamedIds, { oldalex: 'alex' });
    assert.deepEqual(snap.data.cast.mergedIds, { alexdup: 'alex' });
    assert.deepEqual(snap.data.cast.notDupes, ['alex+sam']);
    assert.deepEqual(snap.data.cast.npcPromoteNo, ['npc1']);
    assert.equal(snap.data.cast.currentPov, 'alex');
    assert.equal(snap.data.cast.povLocked, true);

    // Pending excluded from sibling maps
    assert.equal(snap.data.themes.phoneThemes.pend, undefined);
    assert.equal(snap.data.themes.homeLayouts.pend, undefined);
    assert.equal(snap.data.themes.phoneOptInApps.pend, undefined);
    assert.equal(snap.data.themes.deviceState.pend, undefined);
    assert.deepEqual(snap.data.themes.deviceState.alex.blocked, ['npc1']);
    assert.equal(snap.data.themes.deviceState.alex.wallpaper, undefined, 'wallpaper is not a defaultDeviceState field');
    assert.equal(snap.data.themes.deviceState.alex.locked, undefined);
    assert.equal(snap.data.themes.deviceState.alex.nowPlaying, undefined);
    assert.equal(snap.data.themes.deviceState.alex.passcodeHint, 'cat');
    assert.equal(snap.data.extras.inventory.pend, undefined);
    assert.equal(snap.data.extras.extraApps.pend, undefined);
    assert.equal(snap.data.extras.appState.pend, undefined);
    assert.equal(snap.data.extras.appState.alex.contacts.pend, undefined);
    assert.equal(snap.data.extras.appState.alex.notes, undefined);
    assert.deepEqual(snap.data.extras.extraApps.alex.maps.shareLocationWith, ['maya']);
    assert.deepEqual(snap.data.apps.appProfiles['x-club'].installedOn, ['alex']);
    assert.equal(snap.data.apps.phoneApps.pend, undefined);

    // World & themes
    assert.equal(snap.data.world.weather.days, undefined);
    assert.equal(snap.data.world.weather.areaDays, undefined);
    assert.equal(snap.data.world.weather.hemisphere, 'south');
    assert.equal(snap.data.world.forumBoards[0].gated, true);
    assert.equal(snap.data.world.forumBoards[1].gated, undefined);
    assert.equal(snap.data.world.forumBoards[2].gated, true);
    assert.equal(snap.data.world.forumBoards[2].passHash, undefined);
    assert.equal(snap.data.world.forumBoards[3].gated, true);
    assert.deepEqual(snap.data.themes.cardTheme, { pack: 'modern-glass' });
    assert.deepEqual(snap.data.themes.cardOptInApps, { music: true });

    // Relationships & knowledge & loreMap
    assert.deepEqual(snap.data.relationships.threads.map(t => t.id), ['t1', 't-pend3']);
    assert.deepEqual(snap.data.relationships.threads[1].parties, ['alex', 'maya']);
    assert.deepEqual(snap.data.relationships.relTypes, ['sworn ally']);
    assert.deepEqual(Object.keys(snap.data.knowledge.loreMap).sort(), ['HarborBook::12', 'HarborBook::13', 'HarborBook::14']);
    assert.deepEqual(snap.data.knowledge.loreMap['HarborBook::12'].knowers, ['alex']);
    assert.equal(snap.data.knowledge.loreMap['HarborBook::12'].mesId, undefined);
    assert.equal(snap.data.knowledge.loreMap['HarborBook::12'].chatId, undefined);
    assert.deepEqual(snap.data.knowledge.loreMap['HarborBook::13'].knowers, ['__none__'], 'pending-only knowers fail closed');
    assert.equal(snap.data.knowledge.loreMap['HarborBook::14'].rolledBack, true);
    assert.deepEqual(snap.data.knowledge.memoryLog.map(x => x.id), ['ml1']);

    // Arcs, clues, hotlines, burners
    assert.deepEqual(snap.data.arcs.quests.map(q => q.id), ['q1', 'q-hidden']);
    const qh = snap.data.arcs.quests[1];
    assert.equal(qh.stage, 1);
    assert.equal(qh.stageTurn, 0);
    assert.equal(qh.fromTurn, null);
    assert.equal(qh.lastSeedTurn, null);
    assert.equal(qh.clues[0].mesId, null);
    assert.equal(qh.clues[0].turn, null);
    assert.deepEqual(qh.clues[0].knowers, ['alex']);
    assert.deepEqual(snap.data.arcs.clues.map(c => c.id), ['cl1', 'cl-kept-res']);
    assert.deepEqual(snap.data.arcs.hotlines[0].dialedBy, []);
    assert.equal(snap.data.arcs.hotlines[0].dialedCount, 0);
    assert.deepEqual(snap.data.arcs.burners.map(b => b.id), ['br1']);
    assert.deepEqual(snap.data.arcs.burners[0].knowers, ['alex']);

    // Apps, passphrases, passHash, baked forum hash, kit runtime rows, cadence, events, rules
    const club = snap.data.apps.appProfiles['x-club'];
    assert.equal(club.levers.gated, true);
    assert.equal(club.levers.passphrase, undefined);
    assert.equal(club.levers.passHash, undefined);
    assert.ok(club.js.includes('APP_PASS_HASH="gated"'));
    assert.equal(club.data.boards[0].gated, true);
    assert.equal(club.data.boards[1].gated, undefined);
    assert.equal(club.data.boards[2].gated, true);
    assert.equal(club.data.boards[2].passHash, undefined);
    assert.equal(club.data.ckey, 'G:club');
    assert.equal(club.data.key, 'non-auth-key-kept');
    assert.equal(snap.data.apps.phoneApps.alex[0].levers.passphrase, undefined);
    assert.equal(snap.data.apps.phoneApps.alex[0].levers.gated, true);
    assert.deepEqual(snap.data.apps.appProfiles['x-shop'].data.orders, []);
    assert.deepEqual(snap.data.apps.appProfiles['x-book'].data.bookings, []);
    assert.deepEqual(snap.data.apps.appProfiles['x-game'].data.scores, []);
    assert.deepEqual(snap.data.apps.appCadence[0].state, { lastTurn: null, day: null, today: 0, runs: 0, delayedUntil: null });
    assert.deepEqual(snap.data.apps.events.map(e => e.id), ['ev-rec', 'ev-fresh']);
    assert.equal(snap.data.apps.events[0].runs, 0);
    assert.equal(snap.data.apps.events[0].state.lastTurn, null);
    assert.deepEqual(snap.data.apps.rules.map(r => r.id), ['r1', 'r-once-fresh']);
    assert.equal(snap.data.apps.rules[0].fired, false);
    assert.equal(snap.data.apps.rules[0].state.runs, 0);

    // Media & extraApps transient keys
    const beach = snap.data.media.items.find(x => x.id === 'beach');
    assert.equal(beach.key, '/user/images/PhoneSim_library/alex__beach.png');
    assert.equal(beach.ownerUid, m.cast.alex.uid);
    assert.equal(beach.assetScope, 'library');
    assert.deepEqual(beach.never, ['npc1', 'sam'], 'photoState never merged via effectiveNeverRefs');
    assert.equal(snap.data.media.items.find(x => x.id === 'big-data').url, '');
    assert.equal(snap.data.media.items.find(x => x.id === 'big-data').share, 'private', 'missing share fails closed');
    const svgItem = snap.data.media.items.find(x => x.id === 'svg-item');
    assert.equal(svgItem.url, '');
    assert.equal(svgItem.key, '', 'SVG key must also be stripped');

    const ea = snap.data.extras.extraApps.alex;
    assert.equal(ea.wallet.ledger, undefined);
    assert.equal(ea.wallet.receipts, undefined);
    assert.equal(ea.maps.lastCheckIn, undefined);
    assert.equal(ea.maps.lastCheckInAt, undefined);
    assert.equal(ea.maps.history, undefined);
    assert.equal(ea.voicememos.items[0].pin, undefined);
    assert.equal(ea.voicememos.items[0].locked, true);
    assert.equal(ea.voicememos.items[0].gated, true);
    assert.equal(ea.voicememos.items[0].hasPin, false);
    assert.equal(ea.voicememos.deleted, undefined);
    assert.equal(ea.music.current, undefined);
    assert.equal(ea.music.nowPlaying, undefined);
    assert.equal(ea.clock.running, undefined);
    assert.equal(ea.clock.alarms[0].snoozedUntil, undefined);
    assert.equal(ea.clock.alarms[0].lastFiredKey, undefined);
    assert.equal(snap.data.extras.extraShared.stations[0].name, 'Harbor FM');
    assert.equal(snap.data.extras.appState.alex.weatherUnit, 'F');
    assert.equal(snap.data.extras.appState.alex.chats, undefined);

    // No non-null/non-zero message index anywhere in snapshot (order allowed only in app data/levers/appFlags)
    const walk = (obj, allowOrder = false) => {
        if (!obj || typeof obj !== 'object') return;
        for (const [k, v] of Object.entries(obj)) {
            if (['mesId', 'msgIdx', '_order', 'lastTurn', 'fromTurn', 'stageTurn'].includes(k) || (!allowOrder && k === 'order')) {
                assert.ok(v === null || v === 0, `unexpected ${k}=${v}`);
            }
            walk(v, allowOrder || (obj !== snap && k === 'data') || k === 'levers' || k === 'appFlags');
        }
    };
    walk(snap);

    // Optional flags: includeResolvedArcs (no resurrection), includePasscodes (trimmed), keepLedger, keepAppRuntime, includeVoiceMemoPins
    const snapOpt = SC.exportSeriesSnapshot({
        m, includeResolvedArcs: true, includePasscodes: true, includeVoiceMemoPins: true,
        keepLedger: true, keepAppRuntime: true, resetClock: true,
    });
    assert.equal(snapOpt.data.arcs.quests.length, 6);
    for (const qid of ['q-res', 'q-arch', 'q-aban', 'q-done']) {
        const normQ = ARCS.normalizeArc(snapOpt.data.arcs.quests.find(q => q.id === qid));
        assert.equal(normQ.status, 'resolved', `${qid} must stay resolved after normalizeArc`);
        assert.equal(normQ.enabled, false);
    }
    assert.equal(snapOpt.data.arcs.quests[0].journal[0].day, null, 'resetClock clears journal day');
    assert.deepEqual(snapOpt.data.world.clock, { day: 1, time: null, date: null, updated: null });
    assert.equal(snapOpt.data.themes.deviceState.alex.passcode, '4321');
    assert.equal(snapOpt.data.extras.extraApps.alex.voicememos.items[0].pin, '9999');
    assert.equal(snapOpt.data.extras.extraApps.alex.voicememos.items[0].hasPin, true);
    assert.equal(snapOpt.data.extras.extraApps.alex.wallet.ledger.length, 1);
    assert.equal(snapOpt.data.apps.appProfiles['x-shop'].data.orders.length, 1);

    // Deep nesting warns and preserves array indices (no compaction)
    let deep = { leaf: 1 };
    for (let i = 0; i < 40; i++) deep = { next: deep };
    const deepSnap = SC.exportSeriesSnapshot({ m: { world: { arr: ['a', () => {}, 'c'], deep } } });
    assert.deepEqual(deepSnap.data.world.world.arr, ['a', null, 'c']);
    assert.ok(deepSnap.meta.warnings.some(w => /truncated/i.test(w)));

    // Export > 8 MB (multi-byte UTF-8 where .length <= 8 MB) throws
    const huge = '中'.repeat(3 * 1024 * 1024);
    assert.ok(huge.length < SC.MAX_SERIES_SNAPSHOT_BYTES);
    assert.throws(() => SC.exportSeriesSnapshot({ m: { world: { blob: huge } } }), /8 MB/);
});

test('P6C-1B series-carry: credential scrubbing, SAFE_RASTER_DATA_RE, entity-ID maps, and app code safety', () => {
    const settings = {
        ai: { customKey: 'cfg-secret-key-12345', customUrl: 'https://llm-priv.example.invalid/v1' },
        images: { apiKey: 'img-secret-key-67890' },
    };
    const m = {
        cast: {
            cookie: {
                id: 'cookie', name: 'Cookie',
                cookie: 'drop-session-cookie',
                token: 'drop-raw-token',
                bio: 'data:image/png;base64, sk-1234567890abcdef123456',
                avatar: PNG_1X1,
                'x-goog-api-key': 'g-drop',
                'x-auth-token': 'xa-drop',
                api_secret: 'as-drop',
                openrouter_key: 'or-drop',
                custom_headers: { 'X-Secret': 'ch-drop' },
                oauth: { secret: 'oauth-drop', key: 'ok-drop', profileId: 'op-drop', label: 'keep' },
                vision: { check: { secret: 'vc-drop' }, key: 'vk-drop', mode: 'keep' },
                images: { key: 'ik-drop', secret: 'is-drop', profileId: 'ip-drop' },
                settingsOverride: { ai: { k: 'so-ai-drop' }, vision: { k: 'so-v-drop' }, images: { k: 'so-i-drop' }, profileId: 'so-p-drop' },
                rel: { ai: 'friend', cookie: 'self' },
                knows: { ai: [{ text: 'Runs on solar' }] },
            },
            ai: { id: 'ai', name: 'Aida', secret: { names: ['ZeroOne'], knownBy: ['cookie'], revealed: false }, rel: { cookie: 'friend' } },
            vision: { id: 'vision', name: 'Vis', check: 'keep-char-check', secret: { names: ['Optic'], revealed: false } },
        },
        appProfiles: {
            token: {
                id: 'token',
                label: 'Token Game',
                js: `const password = el.value;\nif (password === 'x') { return true; }\nconst k = "sk-1234567890abcdef123456";\nconst c = "cfg-secret-key-12345";\nconst i = "img-secret-key-67890";\nconst u = "https://user:pass@host.example/a?x-goog-api-key=secretval";`,
                levers: { order: 4, turn: 2, mesId: 99 },
                data: { token: 'gold-coin', cookie: 'choc-chip', order: 7, turn: 11, mesId: 42, _order: 1.5, auth: { token: 'auth-tok-drop', cookie: 'auth-ck-drop' } },
            },
            settings: { id: 'settings', label: 'Prefs', about: 'Built-in settings profile' },
        },
        appFlags: { order: 3, turn: 9, 'app:token:stage': 'boss', apiKey: 'flag-api-drop' },
    };
    const libraryItems = [
        { key: '/user/images/PhoneSim_library/ok.png', url: '/user/images/PhoneSim_library/ok.png?api_key=leak123', scope: 'library', id: 'q-cred' },
        { key: '/user/images/PhoneSim_library/cfg-secret-key-12345.png', scope: 'library', id: 'k-cred' },
    ];
    const snap = SC.exportSeriesSnapshot({ m, settings, libraryItems });
    const raw = JSON.stringify(snap);
    for (const bad of [
        'sk-1234567890abcdef123456', 'cfg-secret-key-12345', 'img-secret-key-67890', 'llm-priv.example.invalid',
        'drop-session-cookie', 'drop-raw-token', 'g-drop', 'xa-drop', 'as-drop', 'or-drop', 'ch-drop',
        'oauth-drop', 'ok-drop', 'op-drop', 'vc-drop', 'vk-drop', 'ik-drop', 'is-drop', 'ip-drop',
        'so-ai-drop', 'so-v-drop', 'so-i-drop', 'so-p-drop', 'auth-tok-drop', 'auth-ck-drop',
        'flag-api-drop', 'user:pass@', 'secretval', 'leak123',
    ]) {
        assert.ok(!raw.includes(bad), `leaked ${bad}`);
    }
    assert.equal(snap.data.media.items.find(x => x.id === 'q-cred').url, '');
    assert.equal(snap.data.media.items.find(x => x.id === 'q-cred').key, '/user/images/PhoneSim_library/ok.png');
    assert.equal(snap.data.media.items.find(x => x.id === 'k-cred').key, '');

    // Round-trip through parseSnapshot/applySeriesSnapshot preserves entity IDs & app.js
    const target = { chatId: 'c2' };
    const res = SC.applySeriesSnapshot(target, raw, { mode: 'replace', settings });
    assert.equal(res.ok, true);
    assert.ok(target.cast.cookie);
    assert.equal(target.cast.cookie.avatar, PNG_1X1);
    assert.equal(target.cast.cookie.oauth.label, 'keep');
    assert.equal(target.cast.cookie.vision.mode, 'keep');
    assert.deepEqual(target.cast.ai.secret.names, ['ZeroOne']);
    assert.equal(target.cast.ai.rel.cookie, 'friend');
    assert.deepEqual(target.cast.vision.secret.names, ['Optic']);
    assert.equal(target.cast.vision.check, 'keep-char-check');
    assert.ok(target.appProfiles.token);
    assert.ok(target.appProfiles.settings);
    assert.ok(target.appProfiles.token.js.includes("const password = el.value;"));
    assert.ok(target.appProfiles.token.js.includes("if (password === 'x')"));
    assert.equal(target.appProfiles.token.data.token, 'gold-coin');
    assert.equal(target.appProfiles.token.data.cookie, 'choc-chip');
    assert.equal(target.appProfiles.token.data.order, 7);
    assert.equal(target.appProfiles.token.data.turn, 11);
    assert.equal(target.appProfiles.token.data.mesId, undefined);
    assert.equal(target.appProfiles.token.levers.order, 4);
    assert.equal(target.appProfiles.token.levers.turn, 2);
    assert.equal(target.appFlags.order, 3);
    assert.equal(target.appFlags.turn, 9);
    assert.equal(target.appFlags.apiKey, undefined);
});

test('P6C-1B series-carry: isLibraryMediaItem spoofing/traversal, BAD_KEYS, share, and MEDIA_KINDS', () => {
    const rejected = [
        null, 'str', [],
        { folder: 'PhoneSim_chat_abc', scope: 'library' },
        { folder: ' PhoneSim_chat_abc', scope: 'library' },
        { folder: 'PhoneSim_inbox', scope: 'library' },
        { folder: 'OtherFolder', scope: 'library' },
        { folder: PNG_1X1, scope: 'library' },
        { key: PNG_1X1, scope: 'library' },
        { path: PNG_1X1, scope: 'library' },
        { key: 'data:image/png;base64,../PhoneSim_chat_x', scope: 'library' },
        { key: 'data:text/html,<script>alert(1)</script>', scope: 'library' },
        { url: 'data:text/html,<script>alert(1)</script>', scope: 'library' },
        { url: 'data:image/png;base64, not-base64!', scope: 'library' },
        { key: 'javascript:alert(1)', scope: 'library' },
        { key: '//evil.com/x.png', scope: 'library' },
        { key: '/proxy/PhoneSim_library/x.png', scope: 'library' },
        { key: '/user/files/phonesim__other__memory.json', scope: 'library' },
        { key: '/user/images/PhoneSim_library%2fx.png', scope: 'library' },
        { key: '/user/images/PhoneSim_library/sub/x.png', scope: 'library' },
        { key: '/user/images/PhoneSim_library/x.png?api_key=1', scope: 'library' },
        { key: '/user/images/PhoneSim_library/' + 'a'.repeat(500) + '.png', scope: 'library' },
        { url: '/user/images/Other/x.png?x=/PhoneSim_library/' },
        { url: '/user/images/PhoneSim_library/x.png?file=PhoneSim_chat_abc.png', scope: 'library' },
        { url: 'http://localhost:8000/user/images/PhoneSim_library/x.png', scope: 'library' },
        { scope: 'app', key: '/user/images/PhoneSim_library/x.png' },
        { scope: 'inbox', key: '/user/images/PhoneSim_library/x.png' },
        { scope: 'chat', key: '/user/images/PhoneSim_library/x.png' },
        { assetScope: 'chat', key: '/user/images/PhoneSim_library/x.png' },
        { circuit: 'mystery-circuit', scope: 'library' },
        { scope: 'story', id: 'no-lib-proof' },
        { scope: { toString: 1, valueOf: 1 }, folder: 'PhoneSim_library' },
    ];
    for (const item of rejected) {
        assert.equal(SC.isLibraryMediaItem(item), false, `should reject ${item && typeof item === 'object' ? JSON.stringify(item).slice(0, 80) : String(item)}`);
    }

    assert.equal(SC.isLibraryMediaItem({ assetScope: 'library', id: 'a1' }), true);
    assert.equal(SC.isLibraryMediaItem({ folder: 'PhoneSim_library', key: '/user/images/PhoneSim_library/a.png' }), true);
    assert.equal(SC.isLibraryMediaItem({ url: 'http://localhost:8000/user/images/PhoneSim_library/x.png' }, { origin: 'http://localhost:8000' }), true);
    assert.equal(SC.isLibraryMediaItem({ key: '/user/images/PhoneSim_library/a.png', url: PNG_1X1 }), true);

    // BAD_KEYS on id/owner stripped, unknown share -> private, every MEDIA_KINDS preserved
    const kindItems = MEDIA_KINDS.map(([k], i) => ({
        key: `/user/images/PhoneSim_library/k${i}.png`, scope: 'library', id: `k-${k}`, kind: k, share: 'bogus',
    }));
    kindItems.push({
        key: '/user/images/PhoneSim_library/badmeta.png', scope: 'library',
        id: 'constructor', owner: 'toString', kind: 'custom-secret-kind',
    });
    const snap = SC.exportSeriesSnapshot({ m: {}, libraryItems: kindItems });
    for (const [k] of MEDIA_KINDS) {
        const hit = snap.data.media.items.find(x => x.id === `k-${k}`);
        assert.equal(hit.kind, k);
        assert.equal(hit.share, 'private');
    }
    const badMeta = snap.data.media.items.find(x => x.key.endsWith('badmeta.png'));
    assert.equal(badMeta.id, '');
    assert.equal(badMeta.owner, '');
    assert.equal(badMeta.kind, 'photo');
});

test('P6C-1B series-carry: parseSnapshot & inspectSeriesSnapshot hardening, BAD_KEYS, sizes, and emptyMemory', () => {
    // Version gate (strict v === 1)
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 2, data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 'bad', data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: '1', data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 0, data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: 'wrong', v: 1, data: {} }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot('{bad json').ok, false);
    assert.equal(SC.inspectSeriesSnapshot('[]').ok, false);
    assert.equal(SC.inspectSeriesSnapshot(null).ok, false);

    // null opts
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: {} }, null).ok, true);

    // Pure-JSON {"toString":1,"valueOf":1} everywhere never throws
    const poison = '{"toString":1,"valueOf":1}';
    const poisonJson = `{"schema":"phonesim-series-v1","v":1,"meta":{"exportedAt":${poison},"cardKey":" __proto__ "},"data":{`
        + `"cast":{"cast":{"maya":{"secret":{"names":${poison}},"mystery":{"truth":${poison}}}},"groups":[{"name":${poison}}]},`
        + `"world":{"clock":{"day":${poison}}},`
        + `"arcs":{"quests":[{"id":${poison},"premise":${poison}}],"hotlines":[{"id":${poison}}],"burners":[{"id":${poison}}]},`
        + `"apps":{"events":[{"id":${poison}}],"rules":[{"id":${poison}}]},`
        + `"media":{"items":[{"scope":${poison},"share":${poison}},{"scope":"library","id":"ok","share":${poison}}]}}}`;
    const pInfo = SC.inspectSeriesSnapshot(poisonJson);
    assert.equal(pInfo.ok, true);
    assert.equal(pInfo.meta.exportedAt, null);
    assert.equal(pInfo.meta.cardKey, '');
    assert.equal(SC.applySeriesSnapshot({ chatId: 'p' }, poisonJson, { mode: 'replace' }).ok, true);

    // toJSON, throwing/non-enumerable getters, Proxy, Symbol, BigInt, NaN, circular, DAG bomb, depth > 32
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: {}, toJSON() { return '{}'; } }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: {}, toJSON() { return undefined; } }).ok, false);
    const hiddenToJson = { schema: SC.SERIES_SCHEMA, v: 1, data: {} };
    Object.defineProperty(hiddenToJson, 'toJSON', { value: () => ({ schema: SC.SERIES_SCHEMA, v: 1, data: {} }), enumerable: false });
    assert.equal(SC.inspectSeriesSnapshot(hiddenToJson).ok, false);
    const getterObj = { schema: SC.SERIES_SCHEMA, v: 1, get data() { throw new Error('boom'); } };
    assert.equal(SC.inspectSeriesSnapshot(getterObj).ok, false);
    const nonEnumGetter = { v: 1, data: {} };
    Object.defineProperty(nonEnumGetter, 'schema', { get() { throw new Error('boom'); }, enumerable: false });
    assert.equal(SC.inspectSeriesSnapshot(nonEnumGetter).ok, false);
    const badProxy = new Proxy({}, { getPrototypeOf() { throw new Error('proxy boom'); } });
    assert.equal(SC.inspectSeriesSnapshot(badProxy).ok, false);
    const rev = Proxy.revocable({}, {});
    rev.revoke();
    assert.equal(SC.inspectSeriesSnapshot(rev.proxy).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { world: { x: Symbol('s') } } }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { [Symbol('k')]: 1 } }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { world: { x: 1n } } }).ok, false);
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { world: { x: NaN } } }).ok, false);
    const circ = { schema: SC.SERIES_SCHEMA, v: 1, data: {} };
    circ.data.self = circ;
    assert.equal(SC.inspectSeriesSnapshot(circ).ok, false);
    let dag = { a: 'x' };
    for (let i = 0; i < 20; i++) dag = { l: dag, r: dag };
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { world: dag } }).ok, false);
    const deepJson = `{"schema":"phonesim-series-v1","v":1,"data":{"world":{"world":${'['.repeat(40)}1${']'.repeat(40)}}}}`;
    assert.equal(SC.inspectSeriesSnapshot(deepJson).ok, false);

    // Object.create(null) snapshot & currentMem with turn: Symbol() and throwing getter
    const nullSnap = Object.create(null);
    nullSnap.schema = SC.SERIES_SCHEMA;
    nullSnap.v = 1;
    nullSnap.data = Object.create(null);
    const nullCur = Object.create(null);
    nullCur.turn = Symbol('t');
    nullCur.cast = Object.create(null);
    const nullInfo = SC.inspectSeriesSnapshot(nullSnap, { currentMem: nullCur });
    assert.equal(nullInfo.ok, true);
    assert.equal(nullInfo.hasExistingData, false);
    const throwCur = { get cast() { throw new Error('secret getter'); } };
    assert.equal(SC.inspectSeriesSnapshot(nullSnap, { currentMem: throwCur }).ok, false);

    // BAD_KEYS stripped (Object.hasOwn) & cardKey trimmed before check & targetMem own __proto__
    const protoJson = '{"schema":"phonesim-series-v1","v":1,"__proto__":{"polluted":1},"constructor":{"x":1},"prototype":{"y":1},"data":{"cast":{"cast":"nope","__proto__":{"p":1}},"arcs":{"quests":[null,123]},"media":{"items":"bad"},"world":null,"apps":{"appFlags":{"__proto__":1,"constructor":2,"prototype":3,"toString":4,"ok":true}}}}';
    const malformed = SC.inspectSeriesSnapshot(protoJson);
    assert.equal(malformed.ok, true);
    assert.ok(malformed.warnings.length >= 3);
    assert.equal(({}).polluted, undefined);
    const protoTarget = JSON.parse('{"chatId":"c","appFlags":{"__proto__":{"evil":1},"keep":true}}');
    assert.equal(SC.applySeriesSnapshot(protoTarget, protoJson, { mode: 'merge' }).ok, true);
    assert.equal(Object.getPrototypeOf(protoTarget.appFlags), Object.prototype);
    for (const bk of ['__proto__', 'constructor', 'prototype', 'toString']) {
        assert.equal(Object.hasOwn(protoTarget.appFlags, bk), false, bk);
    }
    assert.equal(protoTarget.appFlags.ok, true);
    assert.equal(SC.exportSeriesSnapshot({ m: {}, cardKey: ' __proto__ ' }).meta.cardKey, '');

    // Multi-byte UTF-8 > 8 MB with .length <= 8 MB
    const mbStr = `{"schema":"phonesim-series-v1","v":1,"data":{"world":{"world":{"x":"${'中'.repeat(3 * 1024 * 1024)}"}}}}`;
    assert.ok(mbStr.length <= SC.MAX_SERIES_SNAPSHOT_BYTES);
    assert.equal(SC.inspectSeriesSnapshot(mbStr).ok, false);
    assert.equal(SC.applySeriesSnapshot({ chatId: 'c' }, mbStr).ok, false);
    assert.equal(SC.inspectSeriesSnapshot('x'.repeat(SC.MAX_SERIES_SNAPSHOT_BYTES + 1)).ok, false);

    // hasExistingData: false on emptyMemory() + emptyExtraShared() + emptyOwnerExtraApps()
    const fresh = emptyMemory('fresh-1');
    fresh.extraShared = PEA.emptyExtraShared();
    fresh.extraApps = { alex: PEA.emptyOwnerExtraApps() };
    fresh.optInApps = {};
    fresh.phoneOptInApps = {};
    fresh.burners = [];
    fresh.alerts = [];
    fresh.clues = [];
    fresh.snoopLog = [];
    fresh.photoCallbacks = PC.emptyPhotoCallbacks();
    assert.equal(SC.inspectSeriesSnapshot(nullSnap, { currentMem: fresh }).hasExistingData, false);
    fresh.extraShared.stations.push({ id: 'st1', name: 'FM' });
    assert.equal(SC.inspectSeriesSnapshot(nullSnap, { currentMem: fresh }).hasExistingData, true);

    // Strict exportedAt parsing
    for (const bad of [null, '', '   ', false, true, [], {}, -1]) {
        assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, meta: { exportedAt: bad }, data: {} }).meta.exportedAt, null);
    }
    assert.equal(SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, meta: { exportedAt: 0 }, data: {} }).meta.exportedAt, 0);
});

test('P6C-1B series-carry: spoiler-safe inspect, hidden tags, both-side conflicts, selectKey, and warning filtering', () => {
    const used = new Set();
    const uidGhost = freshCharUid(used); used.add(uidGhost);
    const uidAlex = freshCharUid(used); used.add(uidAlex);
    const uidOldAlex = freshCharUid(used); used.add(uidOldAlex);

    const snap = {
        schema: SC.SERIES_SCHEMA,
        v: 1,
        meta: {
            bookTitle: 'See <think>Vespera</think>',
            nextBookTitle: 'Unclosed <think>Vespera',
            notes: 'Safe note <filter="notes">Vespera</filter>',
            cardKey: 'card-Vespera-1',
            warnings: ['Warn <filter="Vespera">hi</filter>', 'Nested <th<think>ink>Vespera</think>', 'Every normal day is fine'],
        },
        data: {
            cast: {
                cast: {
                    // Intentionally omit c.id on maya
                    maya: { name: 'Maya', secret: { names: ['Vespera'], revealed: false } },
                    ghost: { id: 'ghost', uid: uidGhost, name: 'Eve', kind: 'mystery', mystery: { hideFromMe: true, revealed: false, truth: 'First harmless bit; stolen emerald crown lies beneath dock' } },
                    alex: { id: 'alex', uid: uidOldAlex, name: 'Alex' },
                },
                groups: [{ name: 'SecretCrew', members: ['alex'] }],
            },
            arcs: {
                quests: [{
                    id: 'q1', name: 'Open', premise: 'alpha',
                    revealUnlocked: false, revealBrief: 'LOCKED_REVEAL_BRIEF_99',
                    stages: [{ id: 's1', name: 'S1', note: 'STAGE_AUTHOR_NOTE_77' }],
                }],
                hotlines: [{ id: 'hl-cur-hid', number: '555-0001' }, { id: 'hl-unlisted', number: '555-0002', unlisted: true }],
                burners: [
                    { id: 'br-cur-hid', ownerId: 'alex', handle: 'a1' },
                    { id: 'br-sec', ownerId: 'alex', handle: 'a2', secretName: 'Nightshade' },
                    { id: 'br-hid-owner', ownerId: 'ghost', handle: 'a3' },
                ],
            },
            apps: {
                appProfiles: { 'x-cur-hid': { id: 'x-cur-hid' }, 'x-snap-hid': { id: 'x-snap-hid', hideFromMe: true } },
                events: [{ id: 'ev-cur-hid' }],
                rules: [{ id: 'ru-cur-hid' }],
            },
            media: {
                items: [
                    { key: '/user/images/PhoneSim_library/%56espera.png', scope: 'library', id: 'enc-1', kind: 'Vespera', desc: 'plain' },
                    { key: '/user/images/PhoneSim_library/owned.png', scope: 'library', id: 'own-1', owner: 'ghost', desc: 'plain' },
                    { key: '/user/images/PhoneSim_library/owneduid.png', scope: 'library', id: 'own-2', owner: 'alias', ownerUid: uidGhost, desc: 'plain' },
                    { key: '/user/images/PhoneSim_library/note.png', scope: 'library', id: 'st-note', desc: 'Contains STAGE_AUTHOR_NOTE_77 here' },
                    { key: '/user/images/PhoneSim_library/rev.png', scope: 'library', id: 'rev-1', desc: 'LOCKED_REVEAL_BRIEF_99' },
                    { key: '/user/images/PhoneSim_library/truth.png', scope: 'library', id: 'tr-1', desc: 'stolen emerald crown lies beneath dock' },
                    { key: '/user/images/PhoneSim_library/hidname.png', scope: 'library', id: 'hn-1', desc: 'Met Eve at noon' },
                    { key: '/user/images/PhoneSim_library/hidnoasset.png', scope: 'library', id: 'vespera-secret', desc: 'Hidden no assetId', url: 'data:image/png;base64,' + 'A'.repeat(70000) },
                ],
            },
        },
    };
    const cur = {
        cast: {
            ghost: { id: 'ghost', uid: uidGhost, name: 'Shadow' },
            alex2: { id: 'alex2', uid: uidAlex, mergedUids: [uidOldAlex], name: 'Alex' },
        },
        groups: [{ name: 'SecretCrew', hideFromMe: true }],
        hotlines: [{ id: ' hl-cur-hid ', hideFromMe: true }, { id: 'hl-unlisted' }],
        burners: [{ id: ' br-cur-hid ', hideFromMe: true }, { id: 'br-sec' }, { id: 'br-hid-owner' }],
        appProfiles: { 'x-cur-hid': { hideFromMe: true }, 'x-snap-hid': {} },
        events: [{ id: ' ev-cur-hid ', alert: { hideFromMe: true } }],
        rules: [{ id: ' ru-cur-hid ', hideFromMe: true }],
    };

    const info = SC.inspectSeriesSnapshot(snap, { currentMem: cur });
    assert.equal(info.ok, true);
    assert.equal(info.meta.bookTitle, '(hidden)');
    assert.equal(info.meta.nextBookTitle, '(hidden)');
    assert.equal(info.meta.notes, '(hidden)');
    assert.equal(info.meta.cardKey, '(hidden)');
    assert.ok(info.warnings.includes('Every normal day is fine'), 'word-boundary avoids matching Eve inside Every');
    assert.deepEqual(info.conflicts.castUids.sort(), ['(hidden)', uidOldAlex].sort());
    assert.deepEqual(info.conflicts.groupNames, ['(hidden)']);
    assert.deepEqual(info.conflicts.hotlineIds, ['(hidden)', '(hidden)']);
    assert.deepEqual(info.conflicts.burnerIds, ['(hidden)', '(hidden)', '(hidden)']);
    assert.deepEqual(info.conflicts.appIds, ['(hidden)', '(hidden)']);
    assert.deepEqual(info.conflicts.eventIds, ['(hidden)']);
    assert.deepEqual(info.conflicts.ruleIds, ['(hidden)']);
    assert.equal(info.mediaItems[0].hidden, true);
    assert.equal(info.mediaItems[0].kind, 'photo');
    assert.equal(info.mediaItems[1].owner, '(hidden)');
    assert.equal(info.mediaItems[2].owner, '(hidden)');
    assert.equal(info.mediaItems[3].hidden, true);
    assert.equal(info.mediaItems[4].hidden, true);
    assert.equal(info.mediaItems[5].hidden, true);
    assert.equal(info.mediaItems[6].hidden, true);
    assert.equal(info.mediaItems[7].selectKey, 'idx:7');
    assert.equal(info.mediaItems[7].assetId, '');

    const infoJson = JSON.stringify(info);
    for (const s of ['Vespera', 'vespera', '%56espera', 'STAGE_AUTHOR_NOTE_77', 'LOCKED_REVEAL_BRIEF_99', 'emerald crown', 'Nightshade', uidGhost, 'SecretCrew', 'hl-cur-hid', 'br-cur-hid', 'x-cur-hid', 'x-snap-hid', 'ev-cur-hid', 'ru-cur-hid']) {
        assert.ok(!infoJson.includes(s), `inspect leaked ${s}`);
    }

    // selectKey selects hidden media item without assetId; apply warnings are spoiler-filtered
    const appRes = SC.applySeriesSnapshot({ chatId: 'c' }, snap, { mode: 'replace', selectedMediaKeys: ['idx:7'] });
    assert.equal(appRes.ok, true);
    assert.equal(appRes.mediaRefs.length, 1);
    assert.equal(appRes.mediaRefs[0].id, 'vespera-secret');
    assert.ok(!JSON.stringify(appRes.warnings).toLowerCase().includes('vespera'));
    assert.ok(appRes.warnings.includes('A hidden item generated a carry-forward warning.'));

    // burner.secretName caught even when cast section is absent
    const noCast = SC.inspectSeriesSnapshot({
        schema: SC.SERIES_SCHEMA, v: 1,
        meta: { notes: 'Signed by Nightshade' },
        data: { arcs: { burners: [{ id: 'b1', ownerId: 'x', handle: 'h', secretName: 'Nightshade' }] } },
    });
    assert.equal(noCast.meta.notes, '(hidden)');

    // Media preview capped at 500 while counts.media tracks all valid items
    const many = Array.from({ length: 520 }, (_, i) => ({ key: `/user/images/PhoneSim_library/p${i}.png`, scope: 'library', id: `p${i}` }));
    const manyInfo = SC.inspectSeriesSnapshot({ schema: SC.SERIES_SCHEMA, v: 1, data: { media: { items: many } } });
    assert.equal(manyInfo.ok, true);
    assert.equal(manyInfo.mediaItems.length, 500);
    assert.equal(manyInfo.counts.media, 520);
    assert.ok(manyInfo.warnings.some(w => /capped at 500/i.test(w)));
});

test('P6C-1B series-carry: app hardening, themes, and non-media image-ref sanitization', () => {
    const libraryItems = [
        { assetId: 'img_aabbccdd', key: '/user/images/PhoneSim_library/icon.png', folder: 'PhoneSim_library', circuit: 'library', scope: 'library', id: 'lib-icon' },
    ];
    const snap = {
        schema: SC.SERIES_SCHEMA,
        v: 1,
        data: {
            cast: {
                cast: {
                    alex: { id: 'alex', name: 'Alex', avatar: '/user/images/PhoneSim_chat_1/a.png', wallpaper: 'javascript:alert(1)' },
                    maya: { id: 'maya', name: 'Maya', avatar: '/thumbnail?type=avatar&file=maya.png' },
                },
            },
            themes: {
                phoneTheme: {
                    pack: 'noir-editorial',
                    bogusKey: 'drop',
                    customCss: '@import url("https://evil.example/x.css"); .a { color: red; background: url(https://evil.example/p.png); } </style><script>1</script>',
                    appSkins: {
                        chats: { label: 'Chirp', iconImage: '/user/images/PhoneSim_chat_1/c.png' },
                        notes: { label: 'Notes', iconImage: 'img_aabbccdd' },
                        mail: { label: 'Mail', iconImage: 'img_deadbeef' },
                    },
                },
                phoneThemes: { alex: { appSkins: { chats: { iconImage: '/user/images/PhoneSim_chat_1/p.png' } } } },
                appSkins: {
                    chats: { label: 'Talk', iconImage: '/user/images/PhoneSim_chat_1/s.png' },
                    notes: { iconImage: 'img_aabbccdd' },
                },
                cardTheme: {
                    pack: 'modern-glass',
                    customCss: '@import "https://evil.example/a.css";',
                    appSkins: {
                        'x-custom': { label: 'DropOnCard' },
                        chats: { iconImage: '/user/images/PhoneSim_chat_1/k.png' },
                    },
                },
            },
            apps: {
                appProfiles: {
                    'x-perm': {
                        id: 'x-perm',
                        color: 'not-a-color',
                        iconImage: '/user/images/PhoneSim_chat_1/i.png',
                        permissions: { wallet: 'allow', images: 'allow', ai: 'allow' },
                        limits: { requireUserGesture: 0, allowedFlags: ['foo'], maxTokensPerCall: 999999 },
                    },
                    'x-empty-str': { id: 'x-empty-str', limits: { requireUserGesture: '' }, iconImage: 'img_aabbccdd', color: '#22c55e' },
                    'x-omit': { id: 'x-omit', permissions: 'not-plain', limits: [1, 2] },
                    customcode: { id: 'customcode', js: 'const x = 1;' },
                    'bad id!': { id: 'bad id!', js: 'const x = 1;' },
                    'x-nonstring': { id: 'x-nonstring', js: 123 },
                    'x-huge': { id: 'x-huge', js: 'a'.repeat(AP.MAX_SECTION_CHARS + 1) },
                    'x-break-js': { id: 'x-break-js', js: 'const s = "</script><script>alert(1)</script>";' },
                    'x-break-css': { id: 'x-break-css', css: 'body{}</style><script>1</script>' },
                },
                phoneApps: {
                    alex: [{ id: 'x-mini', permissions: { wallet: 'allow', images: 'allow' }, limits: { requireUserGesture: 0, allowedFlags: ['x'] } }],
                },
                events: [{
                    id: 'ev1',
                    photos: [
                        { id: 'lib-icon', where: 'news' },
                        { id: '/user/images/PhoneSim_chat_1/ev.png', where: 'news' },
                        { id: 'javascript:alert(1)' },
                    ],
                }],
                rules: [{
                    id: 'ru-pic',
                    enabled: true,
                    then: { action: 'photo', photo: '/user/images/PhoneSim_chat_1/r.png', photoLabel: 'Old' },
                }],
            },
            extras: {
                extraApps: { alex: { maps: { mapImage: '/user/images/PhoneSim_chat_1/m.png' } } },
                extraShared: { mapImage: 'https://evil.example/map.png' },
            },
        },
    };

    const untrusted = { chatId: 'u' };
    const uRes = SC.applySeriesSnapshot(untrusted, snap, { mode: 'replace', libraryItems });
    assert.equal(uRes.ok, true);
    assert.equal(untrusted.appProfiles['x-perm'].permissions.wallet, 'off');
    assert.equal(untrusted.appProfiles['x-perm'].permissions.images, 'ask');
    assert.equal(untrusted.appProfiles['x-perm'].permissions.ai, 'ask');
    assert.equal(untrusted.appProfiles['x-perm'].imported, true);
    assert.equal(untrusted.appProfiles['x-perm'].limits.requireUserGesture, true);
    assert.equal(untrusted.appProfiles['x-perm'].limits.allowedFlags, undefined);
    assert.equal(untrusted.appProfiles['x-perm'].limits.maxTokensPerCall, 4000);
    assert.equal(untrusted.appProfiles['x-perm'].iconImage, undefined);
    assert.equal(untrusted.appProfiles['x-perm'].color, undefined);
    assert.equal(untrusted.appProfiles['x-empty-str'].limits.requireUserGesture, true);
    assert.equal(untrusted.appProfiles['x-empty-str'].iconImage, 'img_aabbccdd');
    assert.equal(untrusted.appProfiles['x-empty-str'].color, '#22c55e');
    assert.equal(untrusted.appProfiles['x-omit'].permissions, undefined);
    assert.equal(untrusted.appProfiles['x-omit'].imported, true);
    assert.equal(untrusted.appProfiles['x-omit'].limits.requireUserGesture, true);
    const resolvedOmit = AB.resolveAppPermissions(untrusted, 'x-omit');
    assert.equal(resolvedOmit.images, 'ask', 'omitted images permission must fail to ask on untrusted import');
    assert.equal(resolvedOmit.wallet, 'off');
    assert.equal(untrusted.appProfiles.customcode.imported, true);
    for (const badId of ['bad id!', 'x-nonstring', 'x-huge', 'x-break-js', 'x-break-css']) {
        assert.equal(untrusted.appProfiles[badId], undefined, `${badId} must be skipped`);
    }
    const mini = untrusted.phones.alex.apps[0];
    assert.equal(mini.permissions.wallet, 'off');
    assert.equal(mini.permissions.images, 'ask');
    assert.equal(mini.imported, true);
    assert.equal(mini.limits.requireUserGesture, true);
    assert.equal(mini.limits.allowedFlags, undefined);

    // Themes & non-media image refs
    const themeDump = JSON.stringify({ pt: untrusted.phoneTheme, pts: untrusted.phoneThemes, sk: untrusted.appSkins, ct: uRes.cardTheme });
    for (const bad of ['PhoneSim_chat_1', '@import', 'evil.example', '</style>', '<script>', 'bogusKey', 'img_deadbeef', 'DropOnCard']) {
        assert.ok(!themeDump.includes(bad), `theme leaked ${bad}`);
    }
    assert.equal(untrusted.phoneTheme.appSkins.notes.iconImage, 'img_aabbccdd');
    assert.equal(untrusted.appSkins.notes.iconImage, 'img_aabbccdd');
    assert.equal(untrusted.cast.alex.avatar, undefined);
    assert.equal(untrusted.cast.alex.wallpaper, undefined);
    assert.equal(untrusted.cast.maya.avatar, '/thumbnail?type=avatar&file=maya.png');
    assert.deepEqual(untrusted.events[0].photos, [{ id: 'lib-icon', where: 'news' }]);
    assert.equal(untrusted.rules[0].then.photo, '');
    assert.equal(untrusted.rules[0].enabled, false);
    assert.equal(untrusted.extraApps.alex.maps.mapImage, '');
    assert.equal(untrusted.extraShared.mapImage, '');

    // Export also sanitizes themes and non-media image refs
    const expTheme = SC.exportSeriesSnapshot({
        m: {
            cast: snap.data.cast.cast,
            phoneTheme: snap.data.themes.phoneTheme,
            phoneThemes: snap.data.themes.phoneThemes,
            appSkins: snap.data.themes.appSkins,
            events: snap.data.apps.events,
            rules: snap.data.apps.rules,
            extraApps: snap.data.extras.extraApps,
            extraShared: snap.data.extras.extraShared,
        },
        cardTheme: snap.data.themes.cardTheme,
        resolveAsset: ref => (ref === 'img_aabbccdd' ? libraryItems[0] : null),
    });
    const expDataDump = JSON.stringify(expTheme.data);
    for (const bad of ['PhoneSim_chat_1', '@import', 'evil.example', '</style>', 'img_deadbeef', 'javascript:']) {
        assert.ok(!expDataDump.includes(bad), `export data leaked ${bad}`);
    }
    const expFullDump = JSON.stringify(expTheme);
    for (const bad of ['PhoneSim_chat_1', 'evil.example', 'img_deadbeef', 'javascript:']) {
        assert.ok(!expFullDump.includes(bad), `export leaked ${bad}`);
    }
    assert.ok(expTheme.data.themes.phoneTheme.customCss.includes('.qt-phone'));
    assert.equal(expTheme.data.themes.appSkins.notes.iconImage, 'img_aabbccdd');
    assert.equal(expTheme.data.apps.rules[0].enabled, false);

    // Trusted import keeps allow permissions and requireUserGesture: false, still clamps limits
    const trusted = { chatId: 't' };
    const tRes = SC.applySeriesSnapshot(trusted, snap, { mode: 'replace', trustPermissions: true, libraryItems });
    assert.equal(tRes.ok, true);
    assert.equal(trusted.appProfiles['x-perm'].permissions.wallet, 'allow');
    assert.equal(trusted.appProfiles['x-perm'].permissions.images, 'allow');
    assert.equal(trusted.appProfiles['x-perm'].imported, undefined);
    assert.equal(trusted.appProfiles['x-perm'].limits.requireUserGesture, false);
    assert.equal(trusted.appProfiles['x-perm'].limits.maxTokensPerCall, 4000);
});

test('P6C-1B series-carry: replace with real normalizers, ephemeral resets, passcodes/PINs, events/rules, and clock', () => {
    const { m, settings, libraryItems } = makeSeriesFixture();
    const snap = SC.exportSeriesSnapshot({ m, settings, cardKey: 'card-1', libraryItems, includePasscodes: true, includeVoiceMemoPins: true, keepLedger: true });

    const called = new Set();
    const wrap = (name, fn) => (...args) => { called.add(name); return fn(...args); };
    const normalizers = {
        normalizeExtraApps: wrap('normalizeExtraApps', PEA.normalizeExtraAppsMap),
        normalizeExtraShared: wrap('normalizeExtraShared', PEA.normalizeExtraShared),
        normalizeOptInApps: wrap('normalizeOptInApps', PEA.normalizeOptInMap),
        normalizePhoneOptInApps: wrap('normalizePhoneOptInApps', PEA.normalizePhoneOptInMap),
        normalizeBurners: wrap('normalizeBurners', PM.normalizeBurners),
        normalizeClues: wrap('normalizeClues', PM.normalizeClues),
        normalizeHotlines: wrap('normalizeHotlines', PI.normalizeHotlines),
        normalizeAppState: wrap('normalizeAppState', PI.normalizeAppStateMap),
        normalizeHomeLayout: wrap('normalizeHomeLayout', PSH.normalizeHomeLayout),
        normalizeDeviceState: wrap('normalizeDeviceState', PSH.normalizeDeviceState),
        normalizeWorldDesign: wrap('normalizeWorldDesign', WD.normalizeWorldDesign),
        normalizeArc: wrap('normalizeArc', ARCS.normalizeArc),
        normalizeThread: wrap('normalizeThread', ARCS.normalizeThread),
        normalizeProfile: wrap('normalizeProfile', PROF.normalizeProfile),
        normalizeAppFlags: wrap('normalizeAppFlags', AB.normalizeAppFlags),
        normalizeEvent: wrap('normalizeEvent', EV.newEvent),
        normalizeRule: wrap('normalizeRule', RU.newRule),
        sanitizeAppLimits: wrap('sanitizeAppLimits', AB.sanitizeAppLimitsPatch),
        migrateImportedMemory: wrap('migrateImportedMemory', work => { work.chatId = 'must-not-override'; }),
    };

    const target = {
        chatId: 'chat-book-2',
        memCursor: 99, turn: 50,
        blocks: { old: { script: 'x' } }, backlog: { old: true }, queue: [{ id: 'old' }],
        images: { old: { url: 'x.png' } }, scene: { pins: ['alex'], excludes: ['sam'] },
        appSchedule: [{ id: 's1' }], appIdeas: [{ id: 'i1' }],
        trigPrev: { rel: {} }, sceneSeen: { alex: 1 }, npcSeen: { npc1: 1 }, npcUsed: { npc1: 1 }, lastOffscreenShown: [{ id: 'alex' }],
        photoCallbacks: { lastTurn: 12, byPhoto: { a: 12 }, bySurface: {}, history: [] },
    };
    const rep = SC.applySeriesSnapshot(target, snap, {
        mode: 'replace',
        resetClock: true,
        startDate: '2027-03-01',
        keepLedger: false,
        selectedMediaKeys: ['img_11223344'],
        libraryItems,
        normalizers,
    });
    assert.equal(rep.ok, true, rep.error);
    for (const name of Object.keys(normalizers)) {
        assert.ok(called.has(name), `normalizer ${name} was not called`);
    }
    assert.equal(target.chatId, 'chat-book-2');
    assert.equal(target.relV, 3);
    assert.equal(target.memCursor, 0);
    assert.equal(target.turn, 0);
    assert.deepEqual(target.blocks, {});
    assert.deepEqual(target.images, {});
    assert.deepEqual(target.scene, { pins: [], excludes: [] });
    assert.deepEqual(target.appSchedule, []);
    assert.deepEqual(target.appIdeas, []);
    for (const k of ['trigPrev', 'sceneSeen', 'npcSeen', 'npcUsed', 'lastOffscreenShown']) {
        assert.equal(Object.hasOwn(target, k), false, k);
    }
    assert.deepEqual(target.photoCallbacks, PC.emptyPhotoCallbacks());
    assert.deepEqual(target.clock, { day: 1, time: null, date: '2027-03-01', updated: null });
    assert.equal(target.quests.find(q => q.id === 'q1').journal[0].day, null);
    assert.equal(target.clues.length, 2);
    assert.equal(rep.applied.clues, 2);
    assert.equal(target.hotlines[0].dialedCount, 0);
    assert.equal(target.deviceState.alex.passcode, '', 'untrusted import strips passcode by default');
    assert.equal(target.extraApps.alex.voicememos.items[0].pin, '', 'untrusted import strips memo PIN by default');
    assert.equal(target.extraApps.alex.voicememos.items[0].hasPin, false);
    assert.deepEqual(target.extraApps.alex.wallet.ledger, [], 'keepLedger: false strips ledger on apply');
    assert.equal(rep.mediaRefs.length, 1);
    assert.deepEqual(rep.cardTheme, { pack: 'modern-glass' });
    assert.deepEqual(rep.cardOptInApps, { music: true });
    assert.ok(typeof RU.ruleSummary(target.rules[0]) === 'string');

    // Passcodes & memo PINs default to trustPermissions, and respect explicit override + numeric/12-char/scrub
    const pinSnap = {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            themes: {
                deviceState: {
                    a: { passcode: 1234 },
                    b: { passcode: '  1234567890123456  ' },
                    c: { passcode: 'sk-1234567890abcdef123456' },
                },
                homeLayout: ['chats', 'notes'],
                homeLayouts: { alex: ['chats'], empty: {} },
            },
            extras: { extraApps: { a: { voicememos: { items: [{ id: 'v1', title: 'T', pin: 5678, hasPin: true }] } } } },
        },
    };
    const tPin = { chatId: 'tp' };
    assert.equal(SC.applySeriesSnapshot(tPin, pinSnap, { mode: 'replace', trustPermissions: true, normalizers: { normalizeHomeLayout: PSH.normalizeHomeLayout } }).ok, true);
    assert.equal(tPin.deviceState.a.passcode, '1234');
    assert.equal(tPin.deviceState.b.passcode, '123456789012');
    assert.equal(tPin.deviceState.c, undefined, 'credential-like passcode stripped');
    assert.equal(tPin.extraApps.a.voicememos.items[0].pin, '5678');
    assert.equal(tPin.extraApps.a.voicememos.items[0].hasPin, true);
    assert.deepEqual(tPin.homeLayout, { items: ['chats', 'notes'] });
    assert.equal(Object.hasOwn(tPin.homeLayouts, 'empty'), false, 'null homeLayout entry not stored');

    const tPinOff = { chatId: 'tpo' };
    assert.equal(SC.applySeriesSnapshot(tPinOff, pinSnap, { mode: 'replace', trustPermissions: true, includePasscodes: false, includeVoiceMemoPins: false }).ok, true);
    assert.equal(tPinOff.deviceState.a, undefined);
    assert.equal(tPinOff.extraApps.a.voicememos.items[0].pin, undefined);
    assert.equal(tPinOff.extraApps.a.voicememos.items[0].hasPin, false);

    // replace with apps: false resets ph.feedSeq, ph.seenV, ph.appState; absent fields cleared; resetClock nulls date
    const partialTarget = {
        chatId: 'pt',
        currentPov: 'alex', povLocked: true, renamedIds: { a: 'b' }, mergedIds: { c: 'd' },
        clock: { day: 9, time: '12:00', date: '2026-05-05', updated: 1 },
        optInApps: { wallet: true }, phoneOptInApps: { alex: { maps: true } },
        burners: [{ id: 'b1', ownerId: 'alex', handle: 'h' }],
        extraShared: { mapImage: 'old.png', stations: [{ id: 's1', name: 'Old' }] },
        loreMap: { 'B::1': { knowers: ['alex'] } },
        cast: { alex: { id: 'alex', rel: { maya: 'rival' }, knows: { maya: [{ text: 'old' }] } }, maya: { id: 'maya', rel: { alex: 'rival' } } },
        phones: { alex: { apps: [{ id: 'keep' }], feeds: { news: [{}] }, seen: { news: 1 }, seenSeq: { news: 2 }, feedSeq: { news: 9 }, seenV: 2, appState: { keep: { x: 1 } }, lastScreen: { app: 'news' } } },
    };
    const clearRes = SC.applySeriesSnapshot(partialTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            world: { clock: null },
            themes: {},
            relationships: { byChar: { alex: {} } },
            knowledge: { byChar: {} },
            arcs: {},
            extras: {},
        },
    }, { mode: 'replace', sections: { cast: false, apps: false }, resetClock: true });
    assert.equal(clearRes.ok, true);
    assert.deepEqual(partialTarget.phones.alex.feedSeq, {});
    assert.deepEqual(partialTarget.phones.alex.seenSeq, {});
    assert.deepEqual(partialTarget.phones.alex.appState, {});
    assert.equal(Object.hasOwn(partialTarget.phones.alex, 'seenV'), false);
    assert.deepEqual(partialTarget.clock, { day: 1, time: null, date: null, updated: null });
    assert.deepEqual(partialTarget.optInApps, {});
    assert.deepEqual(partialTarget.phoneOptInApps, {});
    assert.deepEqual(partialTarget.burners, []);
    assert.deepEqual(partialTarget.extraShared, PEA.emptyExtraShared());
    assert.deepEqual(partialTarget.loreMap, {});
    assert.equal(partialTarget.cast.alex.rel, undefined);
    assert.equal(partialTarget.cast.maya.rel, undefined);
    assert.equal(partialTarget.cast.alex.knows, undefined);

    assert.equal(SC.applySeriesSnapshot(partialTarget, { schema: SC.SERIES_SCHEMA, v: 1, data: { cast: { cast: {}, currentPov: '' } } }, { mode: 'replace' }).ok, true);
    assert.equal(partialTarget.currentPov, '');
    assert.equal(partialTarget.povLocked, false);
    assert.deepEqual(partialTarget.renamedIds, {});
    assert.deepEqual(partialTarget.mergedIds, {});

    // Default event/rule normalization & spent filtering & import-side cadence/mystery/flag cleanup
    const rawAppsTarget = { chatId: 'ra' };
    assert.equal(SC.applySeriesSnapshot(rawAppsTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            cast: { cast: { g: { id: 'g', mystery: { sent: 9, log: [{ text: 'h', turn: 5 }] }, rel: { a: 'friend' }, relHistory: { a: [{ text: 'x', at: 123, turn: 4 }] } } } },
            relationships: { flags: ['  hello\nworld  ', 'a'.repeat(200)] },
            apps: {
                appCadence: [{ id: 'c1', state: { day: 9, today: 4, runs: 8, lastTurn: 3, delayedUntil: 7 } }],
                events: [
                    { id: 'e-ok', tokens: 9999999, alert: { title: 'Storm', kind: 'bogus', expiresMin: '30' } },
                    { id: 'e-spent', enabled: true, recurring: false, runs: 1 },
                ],
                rules: [
                    { id: 'r-bare', name: 'Bare' },
                    { id: 'r-spent', often: { mode: 'once' }, state: { runs: 1 } },
                ],
            },
        },
    }, { mode: 'replace' }).ok, true);
    assert.equal(rawAppsTarget.cast.g.mystery.sent, 0);
    assert.deepEqual(rawAppsTarget.cast.g.mystery.log, [{ text: 'h' }]);
    assert.deepEqual(rawAppsTarget.cast.g.relHistory.a, [{ text: 'x' }]);
    assert.equal(rawAppsTarget.flags[0], 'hello world');
    assert.equal(rawAppsTarget.flags[1].length, 160);
    assert.deepEqual(rawAppsTarget.appCadence[0].state, { lastTurn: null, day: null, today: 0, runs: 0, delayedUntil: null });
    assert.deepEqual(rawAppsTarget.events.map(e => e.id), ['e-ok']);
    assert.equal(rawAppsTarget.events[0].tokens, 200_000);
    assert.equal(rawAppsTarget.events[0].alert.kind, 'wea');
    assert.equal(rawAppsTarget.events[0].alert.expiresMin, 30);
    assert.deepEqual(rawAppsTarget.rules.map(r => r.id), ['r-bare']);
    assert.doesNotThrow(() => RU.ruleSummary(rawAppsTarget.rules[0]));

    // Clock & startDate/startDay/now validation
    const clkTarget = { chatId: 'ck', turn: 3 };
    for (const badOpts of [
        { startDate: '2026-02-31' },
        { startDate: 'not-a-date' },
        { startDate: 123 },
        { startDay: -5 },
        { startDay: 0 },
        { startDay: Symbol('d') },
        { startDay: true },
    ]) {
        assert.equal(SC.applySeriesSnapshot(clkTarget, { schema: SC.SERIES_SCHEMA, v: 1, data: {} }, badOpts).ok, false);
        assert.equal(clkTarget.turn, 3);
    }
    const badClkTarget = { chatId: 'bc' };
    const bcRes = SC.applySeriesSnapshot(badClkTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: { world: { clock: { day: 0, time: '99:99\u0000', date: '2026-02-30' } } },
    }, { mode: 'replace', now: false });
    assert.equal(bcRes.ok, true);
    assert.deepEqual(badClkTarget.clock, { day: null, time: null, date: null, updated: null });
    assert.ok(badClkTarget.updated > 1_000_000, 'now: false must not coerce to 0');
    assert.ok(SC.exportSeriesSnapshot({ m: {}, now: '' }).meta.exportedAt > 1_000_000);
});

test('P6C-1B series-carry: merge UID remap, swaps, ensureUid, deep-merge extras, shape safety, and atomicity', () => {
    // ensureUid cannot steal a later cast member's uid or mergedUids
    const used = new Set();
    const uMaya = freshCharUid(used); used.add(uMaya);
    const uMerged = freshCharUid(used); used.add(uMerged);
    const uSnap = SC.exportSeriesSnapshot({
        m: {
            cast: {
                a: { id: 'a', name: 'A' },
                b: { id: 'b', name: 'B' },
                maya: { id: 'maya', uid: uMaya, mergedUids: [uMerged], name: 'Maya' },
            },
        },
        ensureUid: (_cp, id) => (id === 'a' ? uMaya : uMerged),
    });
    assert.equal(uSnap.data.cast.cast.maya.uid, uMaya);
    assert.notEqual(uSnap.data.cast.cast.a.uid, uMaya);
    assert.notEqual(uSnap.data.cast.cast.b.uid, uMerged);

    // UID remap (built-in fallback) with a DIFFERENT cast.alex in target
    const { m, settings, libraryItems } = makeSeriesFixture();
    const snap = SC.exportSeriesSnapshot({ m, settings, libraryItems });
    const otherAlexUid = freshCharUid(new Set([m.cast.alex.uid, m.cast.maya.uid]));
    {
        const target = emptyMemory('chat-book-2');
        target.turn = 12;
        target.memCursor = 7;
        target.blocks = { keep: { script: 'KEEP' } };
        target.cast = {
            alextwo: { id: 'alextwo', uid: m.cast.alex.uid, name: 'Alex Book 2' },
            alex: { id: 'alex', uid: otherAlexUid, name: 'Different Alex' },
        };
        target.phones = {
            alextwo: { apps: [], feeds: { news: [{ title: 'KEEP_FEED' }] }, appState: {} },
            alex: { apps: [], feeds: { news: [{ title: 'OTHER_ALEX_FEED' }] }, appState: {} },
        };
        target.extraApps = {
            alextwo: PEA.emptyOwnerExtraApps(),
            alex: { wallet: { balance: 777, currency: '$' } },
        };
        target.extraShared = PEA.emptyExtraShared();
        target.appState = {
            alextwo: { chats: { keep: true }, contacts: { maya: { note: 'Existing' } } },
            alex: { contacts: { sam: { note: 'OtherAlex' } } },
        };
        const mrg = SC.applySeriesSnapshot(target, snap, { mode: 'merge' });
        assert.equal(mrg.ok, true, mrg.error);
        assert.equal(target.turn, 12);
        assert.equal(target.blocks.keep.script, 'KEEP');
        assert.deepEqual(target.clock, { day: 5, time: '19:30', date: '2026-10-14', updated: null }, 'adopts clock into all-null emptyMemory');
        assert.equal(target.cast.alextwo.name, 'Alex Book 2');
        assert.equal(target.cast.alex.name, 'Different Alex');
        assert.equal(target.phones.alex.apps.length, 0, 'must not route onto different cast.alex');
        assert.equal(target.extraApps.alex.wallet.balance, 777);
        assert.equal(target.minds.alex, undefined);
        assert.equal(target.phones.alextwo.apps[0].id, 'x-mini');
        assert.equal(target.phones.alextwo.feeds.news[0].title, 'KEEP_FEED');
        assert.equal(target.extraApps.alextwo.wallet.balance, 250, 'deep-merges into emptyOwnerExtraApps');
        assert.equal(target.extraApps.alextwo.wallet.currency, '€');
        assert.equal(target.extraShared.mapImage, '/user/images/PhoneSim_library/city_map.png');
        assert.equal(target.extraShared.stations[0].id, 'st1');
        assert.equal(target.appState.alextwo.chats.keep, true);
        assert.equal(target.appState.alextwo.contacts.maya.note, 'Existing');
        assert.ok(target.groups[0].members.includes('alextwo') && !target.groups[0].members.includes('alex'));
        assert.deepEqual(target.cast.maya.secret.knownBy, ['alextwo']);
        assert.equal(target.cast.maya.rel.alextwo, 'close');
        assert.equal(target.cast.alextwo.rel.maya, 'close');
        assert.ok(target.cast.alextwo.knows.maya.length === 1);
        assert.ok(target.threads.find(t => t.id === 't1').parties.includes('alextwo'));
        assert.deepEqual(target.quests.find(q => q.id === 'q1').targets, ['alextwo']);
        assert.deepEqual(target.burners[0].knowers, ['alextwo']);
        assert.equal(target.clues.find(c => c.id === 'cl1').ownerId, 'alextwo');
        assert.deepEqual(target.events.find(e => e.id === 'ev-rec').targets, ['alextwo']);
        assert.equal(target.rules.find(r => r.id === 'r1').scope.id, 'alextwo');
        assert.equal(target.currentPov, 'alextwo');
        assert.deepEqual(target.appProfiles['x-club'].installedOn, ['alextwo']);
        assert.deepEqual(target.loreMap['HarborBook::12'].knowers, ['alextwo']);
        assert.equal(target.loreMap['HarborBook::12'].ref, 'char:alextwo');
        assert.ok(target.minds.alextwo);
        assert.equal(target.phoneThemes.alextwo.carrier, 'AlexNet');
        assert.ok(target.homeLayouts.alextwo);
        assert.ok(target.deviceState.alextwo);
        assert.equal(target.phoneOptInApps.alextwo.clock, true);
        assert.ok(target.inventory.alextwo);
        assert.equal(mrg.mediaRefs.find(r => r.id === 'beach').owner, 'alextwo');
    }

    // UID swap (alex <-> maya) via temp IDs
    const u1 = freshCharUid(used); used.add(u1);
    const u2 = freshCharUid(used); used.add(u2);
    const swapTarget = {
        chatId: 'sw',
        cast: { maya: { id: 'maya', uid: u1, name: 'U1' }, alex: { id: 'alex', uid: u2, name: 'U2' } },
    };
    const swapRes = SC.applySeriesSnapshot(swapTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            cast: { cast: { alex: { id: 'alex', uid: u1, name: 'U1' }, maya: { id: 'maya', uid: u2, name: 'U2' } } },
            themes: { phoneThemes: { alex: { carrier: 'ForU1' }, maya: { carrier: 'ForU2' } } },
            relationships: { byChar: { alex: { rel: { maya: 'mentor' } }, maya: { rel: { alex: 'student' } } } },
        },
    }, { mode: 'merge' });
    assert.equal(swapRes.ok, true);
    assert.equal(swapTarget.phoneThemes.maya.carrier, 'ForU1');
    assert.equal(swapTarget.phoneThemes.alex.carrier, 'ForU2');
    assert.equal(swapTarget.cast.maya.rel.alex, 'mentor');
    assert.equal(swapTarget.cast.alex.rel.maya, 'student');

    // idMatch overwrite deletes replaced profile's old uid from uidToId/usedUids; duplicate incoming uid gets fresh uid
    const uOld = freshCharUid(used); used.add(uOld);
    const uNew = freshCharUid(used); used.add(uNew);
    const uZoe = freshCharUid(used); used.add(uZoe);
    const idOwTarget = { chatId: 'io', cast: { alex: { id: 'alex', uid: uOld, name: 'Old', rel: { sam: 'keep' }, netRel: { g: { type: 'ally', number: true } }, knows: { sam: [{ text: 'keep-know' }] } } } };
    assert.equal(SC.applySeriesSnapshot(idOwTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            cast: {
                cast: {
                    alex: { id: 'alex', uid: uNew, name: 'New', rel: { sam: 'drop' } },
                    zoe: { id: 'zoe', uid: uZoe, mergedUids: [uOld], name: 'Zoe' },
                    dup: { id: 'dup', uid: uNew, name: 'Dup' },
                },
            },
        },
    }, { mode: 'merge', overwriteMatches: true, sections: { cast: true, relationships: false, knowledge: false } }).ok, true);
    assert.equal(idOwTarget.cast.alex.name, 'New');
    assert.equal(idOwTarget.cast.alex.uid, uNew);
    assert.deepEqual(idOwTarget.cast.alex.rel, { sam: 'keep' }, 'deselected rel preserved on overwrite');
    assert.deepEqual(idOwTarget.cast.alex.netRel, { g: { type: 'ally', number: true } });
    assert.deepEqual(idOwTarget.cast.alex.knows, { sam: [{ text: 'keep-know' }] });
    assert.deepEqual(idOwTarget.cast.zoe.mergedUids, [uOld], 'replaced uid freed from usedUids');
    assert.notEqual(idOwTarget.cast.dup.uid, uNew);

    // Deep-merge extras does not double wallet balance; shape mismatches preserve existing data with warnings
    const shapeTarget = {
        chatId: 'sh',
        burners: [{ id: 'b1', ownerId: 'alex', handle: 'keep' }],
        optInApps: { wallet: true },
        phoneOptInApps: { alex: { maps: true } },
        extraApps: { alex: { wallet: { balance: 100, currency: '$', passes: [{ id: 'p0', title: 'Bus' }] } } },
        extraShared: { mapImage: '/user/images/PhoneSim_library/keep.png', stations: [{ id: 'st1', name: 'Old FM' }, { id: 'st2', name: 'Keep FM' }] },
        flags: ['f1'],
        minds: { alex: { facts: [{ text: 'same', from: 'old' }] } },
        cast: { alex: { id: 'alex', knows: { maya: [{ text: 'k1', from: 'old' }] }, beliefs: [{ text: 'b1', from: 'old' }] } },
        lockedThreads: ['Dock :: old'],
        notes: [{ id: 'n1', text: 'old note' }],
        memoryLog: [{ id: 'm1', text: 'old log' }],
    };
    const shRes = SC.applySeriesSnapshot(shapeTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            themes: { optInApps: ['wallet'], phoneOptInApps: ['bad'], cardOptInApps: ['music'] },
            arcs: { burners: {}, clues: [{ id: 'bad-clue', title: 'No owner' }, { id: 'ok-clue', scope: 'author', title: 'Valid' }] },
            relationships: { flags: ['f1', 'f2'], lockedThreads: ['Dock :: new'] },
            knowledge: {
                byChar: { alex: { knows: { maya: [{ text: 'k1', from: 'new' }] }, beliefs: [{ text: 'b1', from: 'new' }] } },
                minds: { alex: { facts: [{ text: 'same', from: 'new' }] } },
                notes: [{ id: 'n1', text: 'new note' }],
                memoryLog: [{ id: 'm1', text: 'new log' }],
            },
            extras: {
                extraApps: { alex: { wallet: { balance: 250, passes: [{ id: 'p1', title: 'Ferry' }] } } },
                extraShared: { mapImage: '/user/images/PhoneSim_library/new.png', stations: [{ id: 'st1', name: 'New FM' }, { id: 'st3', name: 'Third FM' }] },
            },
        },
    }, { mode: 'merge', overwriteMatches: false, normalizers: { normalizeClues: PM.normalizeClues } });
    assert.equal(shRes.ok, true);
    assert.equal(shapeTarget.burners.length, 1);
    assert.deepEqual(shapeTarget.optInApps, { wallet: true });
    assert.deepEqual(shapeTarget.phoneOptInApps, { alex: { maps: true } });
    assert.equal(shRes.cardOptInApps, null);
    assert.ok(shRes.warnings.length >= 4);
    assert.equal(shapeTarget.extraApps.alex.wallet.balance, 100, 'balance not summed or overwritten');
    assert.equal(shapeTarget.extraApps.alex.wallet.passes.length, 2);
    assert.equal(shapeTarget.extraShared.mapImage, '/user/images/PhoneSim_library/keep.png');
    assert.deepEqual(shapeTarget.extraShared.stations.map(s => s.name), ['Old FM', 'Keep FM', 'Third FM']);
    assert.equal(shRes.applied.flags, 1);
    assert.equal(shRes.applied.minds, 0);
    assert.equal(shRes.applied.clues, 1, 'post-normalizer clue count');

    // overwriteMatches: true updates lockedThreads/knows/beliefs/minds/notes/memoryLog and extraShared.mapImage/station
    const owRes = SC.applySeriesSnapshot(shapeTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            relationships: { lockedThreads: ['Dock :: new'] },
            knowledge: {
                byChar: { alex: { knows: { maya: [{ text: 'k1', from: 'new' }] }, beliefs: [{ text: 'b1', from: 'new' }] } },
                minds: { alex: { facts: [{ text: 'same', from: 'new' }] } },
                notes: [{ id: 'n1', text: 'new note' }],
                memoryLog: [{ id: 'm1', text: 'new log' }],
            },
            extras: {
                extraShared: { mapImage: '/user/images/PhoneSim_library/new.png', stations: [{ id: 'st1', name: 'New FM' }] },
            },
        },
    }, { mode: 'merge', overwriteMatches: true });
    assert.equal(owRes.ok, true);
    assert.deepEqual(shapeTarget.lockedThreads, ['Dock :: new']);
    assert.equal(shapeTarget.cast.alex.knows.maya[0].from, 'new');
    assert.equal(shapeTarget.cast.alex.beliefs[0].from, 'new');
    assert.equal(shapeTarget.minds.alex.facts[0].from, 'new');
    assert.equal(owRes.applied.minds, 1);
    assert.equal(shapeTarget.notes[0].text, 'new note');
    assert.equal(shapeTarget.memoryLog[0].text, 'new log');
    assert.equal(shapeTarget.extraShared.mapImage, '/user/images/PhoneSim_library/new.png');
    assert.deepEqual(shapeTarget.extraShared.stations.map(s => s.name), ['New FM', 'Keep FM', 'Third FM']);

    // Atomicity: customContacts: [null] & null in existing array succeed; throwing normalizer / bad offCaps / frozen target leave target untouched
    const nullArrTarget = {
        chatId: 'na',
        groups: [null, { name: 'G1', members: [] }],
        appState: { alex: { customContacts: [null, { id: 'c0', name: 'Old' }] } },
    };
    assert.equal(SC.applySeriesSnapshot(nullArrTarget, {
        schema: SC.SERIES_SCHEMA, v: 1,
        data: {
            cast: { groups: [{ name: 'G2', members: [] }] },
            extras: { appState: { alex: { customContacts: [null, { id: 'c1', name: 'New' }] } } },
        },
    }, { mode: 'merge' }).ok, true);

    const atomicTarget = {
        chatId: 'at', turn: 5,
        blocks: { b1: { script: 'KEEP' } }, queue: [{ id: 'q1' }], backlog: { k: 1 },
        cast: { alex: { id: 'alex', knows: { maya: [{ text: 'orig' }] } } },
        phones: { alex: { apps: [], feeds: { news: [{ title: 'KEEP' }] } } },
    };
    const atomicBefore = JSON.stringify(atomicTarget);
    assert.equal(SC.applySeriesSnapshot(atomicTarget, snap, {
        mode: 'replace',
        normalizers: { normalizeAppState() { throw new Error('Vespera exploded'); } },
    }).ok, false);
    assert.equal(JSON.stringify(atomicTarget), atomicBefore, 'replace must be atomic on throwing normalizer');
    const errRes = SC.applySeriesSnapshot(atomicTarget, snap, {
        mode: 'merge',
        normalizers: { migrateImportedMemory() { throw new Error('Vespera exploded'); } },
    });
    assert.equal(errRes.ok, false);
    assert.ok(!errRes.error.includes('Vespera'), 'error message must be spoiler-filtered');
    assert.equal(JSON.stringify(atomicTarget), atomicBefore, 'merge must be atomic on throwing migrateImportedMemory');
    assert.equal(SC.applySeriesSnapshot(atomicTarget, snap, { normalizers: { offCaps: 123 } }).ok, false);
    assert.equal(SC.applySeriesSnapshot(atomicTarget, snap, { normalizers: { offCaps: 'wallet' } }).ok, false);
    assert.equal(SC.applySeriesSnapshot(atomicTarget, snap, { mode: Symbol('m') }).ok, false);
    assert.equal(SC.applySeriesSnapshot(atomicTarget, '{bad').ok, false);
    assert.equal(JSON.stringify(atomicTarget), atomicBefore);

    // Also verify mergedUids match + custom rewriteCharId hook with fallback
    const mergedUidTarget = {
        chatId: 'mu',
        cast: { alextwo: { id: 'alextwo', uid: freshCharUid(used), mergedUids: [m.cast.alex.uid], name: 'Alex Merged' } },
    };
    const muRes = SC.applySeriesSnapshot(mergedUidTarget, snap, { mode: 'merge' });
    assert.equal(muRes.ok, true, muRes.error);
    assert.equal(mergedUidTarget.cast.alex, undefined);
    assert.deepEqual(mergedUidTarget.cast.maya.secret.knownBy, ['alextwo']);
    assert.equal(muRes.mediaRefs.find(r => r.id === 'beach').owner, 'alextwo');

    const frozen = Object.freeze({ chatId: 'fz', turn: 1 });
    assert.equal(SC.applySeriesSnapshot(frozen, { schema: SC.SERIES_SCHEMA, v: 1, data: {} }).ok, false);
});

test('P6C-1B series-carry: merge UID remap with real memory.js rewriteCharId hook and mergedUids', () => {
    const { m, settings, libraryItems } = makeSeriesFixture();
    const snap = SC.exportSeriesSnapshot({ m, settings, libraryItems });
    const primaryUid = freshCharUid(new Set([m.cast.alex.uid, m.cast.maya.uid]));
    const target = emptyMemory('chat-book-2');
    target.cast = {
        alextwo: { id: 'alextwo', uid: primaryUid, mergedUids: [m.cast.alex.uid], name: 'Alex Merged' },
    };
    let hookCalls = 0;
    const res = SC.applySeriesSnapshot(target, snap, {
        mode: 'merge',
        normalizers: {
            rewriteCharId: (st, oldId, newId, opts) => { hookCalls++; return memRewriteCharId(st, oldId, newId, opts); },
        },
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(hookCalls, 2, 'two-phase temp-ID rewrite');
    assert.equal(target.cast.alex, undefined);
    assert.deepEqual(target.cast.maya.secret.knownBy, ['alextwo']);
    assert.deepEqual(target.appProfiles['x-club'].installedOn, ['alextwo']);
    assert.equal(target.extraApps.alextwo.wallet.balance, 250);
    assert.equal(target.clues.find(c => c.id === 'cl1').ownerId, 'alextwo');
    assert.equal(res.mediaRefs.find(r => r.id === 'beach').owner, 'alextwo');
});

/* ================================================================== 3. perf.js */

test('P6C-1B perf: pool concurrency, order, abort, error handling', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const out = await PERF.pool([10, 20, 30, 40, 50, 60, 70, 80], 3, async (v, idx) => {
        inFlight++;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await new Promise(r => setTimeout(r, (8 - idx) * 2));
        inFlight--;
        return v + idx;
    });
    assert.ok(maxInFlight > 1 && maxInFlight <= 3, `maxInFlight=${maxInFlight}`);
    assert.deepEqual(out, [10, 21, 32, 43, 54, 65, 76, 87]);

    // Concurrency clamps to 1..32, handles ±Infinity/null/''/[]/NaN/Symbol
    const measureMax = async (conc, n = 40) => {
        let cur = 0, peak = 0;
        await PERF.pool(Array.from({ length: n }, (_, i) => i), conc, async v => {
            cur++; if (cur > peak) peak = cur;
            await new Promise(r => setTimeout(r, 4));
            cur--; return v;
        });
        return peak;
    };
    assert.equal(await measureMax(0, 3), 1);
    assert.equal(await measureMax(-Infinity, 3), 1);
    const maxInf = await measureMax(Infinity, 40);
    assert.ok(maxInf > 6 && maxInf <= 32, `maxInf=${maxInf}`);
    assert.equal(await measureMax(100, 40), 32);
    for (const dflt of [null, '', '   ', [], NaN, Symbol('c'), false]) {
        assert.equal(await measureMax(dflt, 10), 6, `default 6 for ${String(dflt)}`);
    }

    // Empty & sparse arrays
    assert.deepEqual(await PERF.pool([], 4, async x => x), []);
    // eslint-disable-next-line no-sparse-arrays
    const sparseOut = await PERF.pool([1, , 3], 2, async (v, i) => [i, v]);
    assert.deepEqual(sparseOut, [[0, 1], [1, undefined], [2, 3]]);

    // shouldAbort stops launching new items & returns dense array; immediate-true; throwing shouldAbort settles active workers
    let started = 0;
    let stop = false;
    const abortedOut = await PERF.pool(Array.from({ length: 20 }, (_, i) => i), 2, async i => {
        started++;
        if (i === 1) stop = true;
        await new Promise(r => setTimeout(r, 2));
        return i;
    }, { shouldAbort: () => stop });
    assert.ok(started <= 4, `expected abort to stop launches, started=${started}`);
    assert.equal(Object.keys(abortedOut).length, 20, 'aborted results must be dense');
    let immStarted = 0;
    const immOut = await PERF.pool([1, 2, 3], 2, async v => { immStarted++; return v; }, { shouldAbort: () => true });
    assert.equal(immStarted, 0);
    assert.equal(Object.keys(immOut).length, 3);

    let activeSettled = false;
    let abortCalls = 0;
    await assert.rejects(() => PERF.pool([1, 2, 3, 4], 2, async v => {
        if (v === 1) {
            await new Promise(r => setTimeout(r, 15));
            activeSettled = true;
        }
        return v;
    }, {
        shouldAbort: () => {
            if (++abortCalls === 3) throw new Error('abort-boom');
            return false;
        },
    }), /abort-boom/);
    assert.equal(activeSettled, true, 'active workers must settle when shouldAbort throws');

    // captureErrors, rethrow: false, and active-worker settling on multi-failure
    const cap = await PERF.pool([1, 2, 3], 2, async v => {
        if (v === 2) throw new Error('boom');
        return v * 2;
    }, { captureErrors: true });
    assert.equal(cap[0], 2);
    assert.equal(cap[1].error.message, 'boom');
    assert.equal(cap[2], 6);
    const noRethrow = await PERF.pool([1, 2], 2, async v => { if (v === 1) throw new Error('nr'); return v; }, { rethrow: false });
    assert.equal(noRethrow[0].error.message, 'nr');
    assert.equal(noRethrow[1], 2);
    let secondDone = false;
    await assert.rejects(() => PERF.pool([1, 2, 3], 2, async v => {
        if (v === 1) throw new Error('first-fail');
        if (v === 2) { await new Promise(r => setTimeout(r, 12)); secondDone = true; throw new Error('second-fail'); }
        return v;
    }), /first-fail/);
    assert.equal(secondDone, true, 'second failing worker must settle before rejection');
});

test('P6C-1B perf: createValidRecordsCache and inline sig helpers', () => {
    let legacy = true;
    const extractBlocks = mes => {
        const s = String(mes || '');
        if (!s.includes('<phone>') && !(legacy && s.includes('[[PHONE:'))) return [];
        return [{ idx: 0, srcHash: PERF.hash32(s) }];
    };
    const mesKey = (msg, idx) => `m:${msg.send_date}|${msg.name}:${idx}`;
    const cache = PERF.createValidRecordsCache({ extractBlocks, mesKey, extractKey: () => (legacy ? '1' : '0') });

    const chat = [
        { send_date: 'd1', name: 'A', mes: '<phone>one</phone>', is_system: false, swipe_id: 0 },
        { send_date: 'd2', name: 'B', mes: 'plain', is_system: false, swipe_id: 0 },
        { send_date: 'd3', name: 'S', mes: '<phone>sys</phone>', is_system: true, swipe_id: 0 },
    ];
    const m = {
        blocks: {
            'm:d1|A:0': { key: 'm:d1|A:0', kind: 'tag', srcHash: PERF.hash32(chat[0].mes), script: 's1', extra: ['e1'], at: 10 },
            'u:1': { key: 'u:1', kind: 'user', order: 0.5, script: 'u1', at: 20 },
        },
    };

    const r1 = cache.get(m, chat);
    assert.deepEqual(r1.map(r => r.key), ['m:d1|A:0', 'u:1']);
    assert.deepEqual(cache.stats(), { hits: 0, misses: 1, extracts: 2 });

    // Caller mutation must not corrupt cache or m.blocks
    r1[0]._order = 999;
    r1[0].extra.push('mutated');
    r1.push({ key: 'fake' });
    const r2 = cache.get(m, chat);
    assert.equal(r2.length, 2);
    assert.equal(r2[0]._order, 0);
    assert.deepEqual(r2[0].extra, ['e1']);
    assert.deepEqual(cache.stats(), { hits: 1, misses: 1, extracts: 2 });

    // Appending 1 chat message only extracts the new message
    chat.push({ send_date: 'd4', name: 'C', mes: 'hello', is_system: false, swipe_id: 0 });
    cache.get(m, chat);
    assert.deepEqual(cache.stats(), { hits: 1, misses: 2, extracts: 3 });

    // In-place mutation of m.blocks[k].extra and chat[0].mes invalidates cleanly
    m.blocks['m:d1|A:0'].extra.push('e2');
    const r3 = cache.get(m, chat);
    assert.deepEqual(r3[0].extra, ['e1', 'e2']);
    assert.equal(cache.stats().extracts, 3, 'unchanged messages stay cached in WeakMap');

    chat[0].mes = '<phone>swiped</phone>';
    const r4 = cache.get(m, chat);
    assert.deepEqual(r4.map(r => r.key), ['u:1']);
    assert.equal(cache.stats().extracts, 4);

    // extractKey change re-extracts
    legacy = false;
    cache.get(m, chat);
    assert.equal(cache.stats().extracts, 7);

    // clear() forces re-extract
    cache.clear();
    cache.get(m, chat);
    assert.equal(cache.stats().extracts, 10);

    // hash32 parity & inline signatures
    assert.equal(PERF.hash32('hello|world'), engineHash32('hello|world'));
    const base = { script: 'a', ownerId: 'alex', themeRev: 1, phoneLook: { textSize: 1.15, frost: 0.55 }, hiddenChats: { b: 2, a: 1 } };
    assert.equal(PERF.computeInlinePhoneSig(base), PERF.computeInlinePhoneSig(Object.assign({}, base, { phoneLook: { textSize: 1.15, frost: 0.55, externalFonts: true }, hiddenChats: { a: 1, b: 2 } })));
    assert.notEqual(PERF.computeInlinePhoneSig(base), PERF.computeInlinePhoneSig(Object.assign({}, base, { phoneLook: { textSize: 1.15, frost: 0.55, externalFonts: false } })));
    assert.notEqual(PERF.computeInlinePhoneSig(base), PERF.computeInlinePhoneSig(Object.assign({}, base, { callbackBadge: false })));
    assert.notEqual(PERF.computeInlinePhoneSig(base), PERF.computeInlinePhoneSig(Object.assign({}, base, { showChip: false })));
    assert.notEqual(PERF.computeInlinePhoneSig(base), PERF.computeInlinePhoneSig(Object.assign({}, base, { engineRev: 2 })));
    assert.notEqual(PERF.computeInlinePhoneSig({ script: 'a|b', ownerId: 'c' }), PERF.computeInlinePhoneSig({ script: 'a', ownerId: 'b|c' }));

    const i1 = PERF.computeInlineInternalSig({ body: '[[INTERNAL:ALEX]]', ownerId: 'alex', phoneLook: {} });
    const i2 = PERF.computeInlineInternalSig({ body: '[[INTERNAL:ALEX]]', ownerId: 'alex', phoneLook: { externalFonts: false } });
    assert.notEqual(i1, i2);

    // perf.js stays zero-import
    const perfSrc = fs.readFileSync(new URL('../src/perf.js', import.meta.url), 'utf8');
    assert.ok(!/^\s*import\b|\bimport\s*\(/m.test(perfSrc), 'perf.js must have zero imports');

    // createValidRecordsCache: single msg.mes read per message (miss, hit, and in-place miss),
    // delete/reorder/cleared/truncate/is_system/non-object chat/no-story fast path/multi-m/get(null)/non-fn extractKey
    let ekCalls = 0;
    const c2 = PERF.createValidRecordsCache({ extractBlocks, mesKey, extractKey: () => { ekCalls++; return 'k'; } });
    let r0 = 0, r1Reads = 0;
    let m0Text = '<phone>a</phone>';
    let m1Text = '<phone>b</phone>';
    const gChat = [
        { send_date: '1', name: 'A', is_system: false, swipe_id: 0, get mes() { r0++; return m0Text; } },
        { send_date: '2', name: 'B', is_system: false, swipe_id: 0, get mes() { r1Reads++; return m1Text; } },
        null,
    ];
    const gm = {
        blocks: {
            'm:1|A:0': { key: 'm:1|A:0', kind: 'tag', srcHash: PERF.hash32(m0Text), script: 'a', at: 1 },
            'm:2|B:0': { key: 'm:2|B:0', kind: 'tag', srcHash: PERF.hash32(m1Text), script: 'b', at: 2 },
        },
    };
    assert.deepEqual(c2.get(gm, gChat).map(r => r.key), ['m:1|A:0', 'm:2|B:0']);
    assert.deepEqual([r0, r1Reads], [1, 1], 'initial miss reads msg.mes once');
    r0 = 0; r1Reads = 0;
    c2.get(gm, gChat);
    assert.deepEqual([r0, r1Reads], [1, 1], 'hit reads msg.mes once');
    m1Text = '<phone>b2</phone>';
    r0 = 0; r1Reads = 0;
    assert.deepEqual(c2.get(gm, gChat).map(r => r.key), ['m:1|A:0']);
    assert.deepEqual([r0, r1Reads], [1, 1], 'subsequent miss reuses prefetched msg.mes reads');
    // Reorder, is_system flip, cleared, delete, truncate, non-object chat, multi-m, get(null)
    m1Text = '<phone>b</phone>';
    [gChat[0], gChat[1]] = [gChat[1], gChat[0]];
    assert.deepEqual(c2.get(gm, gChat).map(r => r.key), ['m:2|B:0', 'm:1|A:0']);
    gChat[0].is_system = true;
    assert.deepEqual(c2.get(gm, gChat).map(r => r.key), ['m:1|A:0']);
    gm.blocks['m:1|A:0'].cleared = true;
    assert.deepEqual(c2.get(gm, gChat), []);
    gm.blocks['m:1|A:0'].cleared = false;
    gChat[0].is_system = false;
    gChat.length = 1;
    assert.deepEqual(c2.get(gm, gChat).map(r => r.key), ['m:2|B:0']);
    assert.deepEqual(c2.get(gm, 'not-an-array'), []);
    delete gm.blocks['m:2|B:0'];
    assert.deepEqual(c2.get(gm, gChat), []);
    const gmNoStory = { blocks: { 'u:1': { key: 'u:1', kind: 'user', order: 1, script: 'x' } } };
    const ekBefore = ekCalls;
    assert.equal(c2.get(gmNoStory, gChat).length, 1);
    assert.equal(c2.get(gmNoStory, gChat).length, 1);
    assert.equal(ekCalls, ekBefore, 'no-story fast path skips extractKey()');
    const missesBeforeNull = c2.stats().misses;
    assert.deepEqual(c2.get(null, gChat), []);
    c2.get(gmNoStory, gChat);
    assert.equal(c2.stats().misses, missesBeforeNull + 1, 'get(null) clears retained last snapshot');
    const cStatic = PERF.createValidRecordsCache({ extractBlocks, mesKey, extractKey: 'v1' });
    const sChat = [{ send_date: '1', name: 'A', mes: '<phone>a</phone>' }];
    const sMem = { blocks: { 'm:1|A:0': { key: 'm:1|A:0', kind: 'tag', srcHash: PERF.hash32('<phone>a</phone>'), script: 'a' } } };
    cStatic.get(sMem, sChat);
    cStatic.get(sMem, sChat, { extractKey: 'v1' });
    assert.equal(cStatic.stats().extracts, 1, 'non-function extractKey respected');
    cStatic.get(sMem, sChat, { extractKey: 'v2' });
    assert.equal(cStatic.stats().extracts, 2);

    // M8 & L7: stableSigValue circular, branching cycle, deep null-proto, BigInt, Set/Map, collisions, externalFonts coercion
    const sigOf = extra => PERF.computeInlinePhoneSig({ extra });
    let deepNull = Object.create(null);
    deepNull.x = 1;
    for (let i = 0; i < 10; i++) { const p = Object.create(null); p.n = deepNull; deepNull = p; }
    assert.equal(typeof sigOf(deepNull), 'string');
    const circNull = Object.create(null); circNull.self = circNull;
    assert.equal(typeof sigOf(circNull), 'string');
    const branch = [];
    for (let i = 0; i < 10; i++) branch.push(branch);
    const bt0 = performance.now();
    assert.equal(typeof sigOf(branch), 'string');
    assert.ok(performance.now() - bt0 < 200, 'branching cycle must not blow up');
    const badObj = Object.create(Object.create(null));
    assert.equal(typeof sigOf(badObj), 'string');
    const distinct = [
        '__u__', ['__s__', undefined], '\0u', [undefined], [null],
        // eslint-disable-next-line no-sparse-arrays
        [,],
        NaN, 'NaN', Infinity, 'Infinity', -Infinity, 1n, '1', 1, 0, -0,
        new Set([1]), new Set([2]), new Set(['1']), ['\0S', 1],
        new Map([['a', 1]]), new Map([['a', 2]]), { a: 1 }, ['\0M', ['a', 1]],
    ];
    const sigSet = new Set(distinct.map(sigOf));
    assert.equal(sigSet.size, distinct.length, 'no stableSigValue collisions');
    assert.equal(sigOf(new Set([1, 2])), sigOf(new Set([2, 1])));
    assert.equal(sigOf(new Map([['a', 1], ['b', 2]])), sigOf(new Map([['b', 2], ['a', 1]])));
    const shared = { k: 1 };
    assert.equal(sigOf({ a: shared, b: shared }), sigOf({ a: { k: 1 }, b: { k: 1 } }));
    const sigOff = PERF.computeInlinePhoneSig({ phoneLook: { externalFonts: false } });
    const sigOn = PERF.computeInlinePhoneSig({ phoneLook: { externalFonts: true } });
    for (const fv of [false, 0, 'false', ' FALSE ', '0', 'no', 'off']) {
        assert.equal(PERF.computeInlinePhoneSig({ phoneLook: { externalFonts: fv } }), sigOff, `off for ${String(fv)}`);
    }
    for (const tv of [undefined, null, true, 1, 'true']) {
        assert.equal(PERF.computeInlinePhoneSig({ phoneLook: { externalFonts: tv } }), sigOn, `on for ${String(tv)}`);
    }
});

/* ================================================================== 4. media.js pooled scan */

test('P6C-1B media.js: pooled folder & sprite scans (<= 6), PhoneSim_* priority, and stale-gen abort', async () => {
    const prevSt = globalThis.SillyTavern;
    const prevFetch = globalThis.fetch;
    try {
        const chatId = 'chat-42';
        const curFolder = chatFolder(chatId);
        const otherFolders = Array.from({ length: 130 }, (_, i) => `z_other_${i}`);
        const staleLegacyPs = Array.from({ length: 125 }, (_, i) => `PhoneSim_oldchat${i}_alex`);
        const matchLegacy = `PhoneSim_${chatId}_char0`;
        const allFolders = [...otherFolders, ...staleLegacyPs, 'PhoneSim_chat_someoneelse', matchLegacy, INBOX_FOLDER, LIB_FOLDER, curFolder];
        const cast = Array.from({ length: 12 }, (_, i) => ({ id: `char${i}`, name: `Char${i}` }));
        const characters = cast.map(c => ({ name: c.name, avatar: `${c.id}.png` }));

        globalThis.SillyTavern = {
            getContext: () => ({
                getRequestHeaders: () => ({}),
                characters,
                powerUserSettings: { personas: {} },
                extensionSettings: {},
            }),
        };

        let folderIn = 0, folderMax = 0;
        let spriteIn = 0, spriteMax = 0;
        const listed = [];
        globalThis.fetch = async (url, init = {}) => {
            if (url === '/api/images/folders') return { ok: true, json: async () => allFolders };
            if (url === '/api/images/list') {
                const { folder } = JSON.parse(init.body);
                listed.push(folder);
                folderIn++; folderMax = Math.max(folderMax, folderIn);
                const delay = folder === curFolder ? 12 : (folder === LIB_FOLDER ? 6 : 2);
                await new Promise(r => setTimeout(r, delay));
                folderIn--;
                if (folder === matchLegacy) throw new Error('folder-fetch-err');
                if (folder === curFolder) return { ok: true, json: async () => ['cur.png'] };
                if (folder === LIB_FOLDER) return { ok: true, json: async () => ['shared__pic.png'] };
                if (folder === INBOX_FOLDER) return { ok: true, json: async () => ['drop.png'] };
                return { ok: true, json: async () => [] };
            }
            if (String(url).startsWith('/api/sprites/get')) {
                spriteIn++; spriteMax = Math.max(spriteMax, spriteIn);
                await new Promise(r => setTimeout(r, 4));
                spriteIn--;
                if (String(url).endsWith('=char0')) return { ok: true, json: async () => [null, 'bad', { label: 'joy', path: '/sprites/joy.png' }] };
                if (String(url).endsWith('=char1')) return { ok: true, json: async () => ({ not: 'array' }) };
                return { ok: true, json: async () => [{ label: 'joy', path: '/sprites/joy.png' }] };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        };

        const lib = new MediaLibrary();
        lib.loadStore = async () => lib.store;
        await lib.scan(cast, { chatKey: chatId, chatId });
        assert.equal(listed.length, 120);
        assert.equal(listed[0], curFolder, 'current chat folder prioritized first');
        assert.equal(listed[1], LIB_FOLDER, 'PhoneSim_library prioritized second');
        assert.equal(listed[2], INBOX_FOLDER, 'PhoneSim_inbox prioritized third');
        assert.equal(listed[3], matchLegacy, 'matching legacy PhoneSim folder prioritized fourth');
        assert.ok(listed.every(f => f.startsWith('PhoneSim_')));
        assert.ok(!listed.includes('PhoneSim_chat_someoneelse'));
        assert.ok(folderMax > 1 && folderMax <= 6, `folderMax=${folderMax}`);
        assert.ok(spriteMax > 1 && spriteMax <= 6, `spriteMax=${spriteMax}`);
        const folderFiles = lib.raw.filter(r => r.src === 'phonesim').map(r => r.file);
        assert.deepEqual(folderFiles, ['cur.png', 'shared__pic.png', 'drop.png'], 'deterministic lib.raw order despite out-of-order delays');
        const sprites = lib.raw.filter(r => r.src === 'sprite');
        assert.equal(sprites.length, 11, 'non-object/non-array sprite entries filtered cleanly');

        // Stale-gen abort stops launching folder/sprite requests and does not overwrite scannedFor
        const lib2 = new MediaLibrary();
        lib2.loadStore = async () => lib2.store;
        let abortListed = 0;
        let abortSprites = 0;
        globalThis.fetch = async url => {
            if (url === '/api/images/folders') return { ok: true, json: async () => Array.from({ length: 40 }, (_, i) => `f_${i}`) };
            if (url === '/api/images/list') {
                abortListed++;
                if (abortListed === 3) lib2._scanGen++;
                await new Promise(r => setTimeout(r, 2));
                return { ok: true, json: async () => ['a.png'] };
            }
            if (String(url).startsWith('/api/sprites/get')) {
                abortSprites++;
                return { ok: true, json: async () => [] };
            }
            return { ok: false, status: 404 };
        };
        await lib2.scan(cast, { chatKey: 'c1', chatId: 'c1' });
        assert.ok(abortListed <= 10, `expected early abort, got ${abortListed}`);
        assert.equal(abortSprites, 0, 'sprite scan must not start after stale-gen folder scan');
        assert.equal(lib2.scannedFor, null);

        // Abort during /api/images/folders, abort during sprite scan, and _loadingGen re-entry after external bump
        const lib3 = new MediaLibrary();
        lib3.loadStore = async () => lib3.store;
        let lib3Lists = 0;
        globalThis.fetch = async url => {
            if (url === '/api/images/folders') { lib3._scanGen++; return { ok: true, json: async () => ['f0'] }; }
            if (url === '/api/images/list') { lib3Lists++; return { ok: true, json: async () => [] }; }
            return { ok: false, status: 404 };
        };
        await lib3.scan(cast, { chatKey: 'c3', chatId: 'c3' });
        assert.equal(lib3Lists, 0);
        assert.equal(lib3.scannedFor, null);

        const lib4 = new MediaLibrary();
        lib4.loadStore = async () => lib4.store;
        let spCount = 0;
        globalThis.fetch = async url => {
            if (url === '/api/images/folders') return { ok: true, json: async () => [] };
            if (String(url).startsWith('/api/sprites/get')) {
                if (++spCount === 2) lib4._scanGen++;
                await new Promise(r => setTimeout(r, 3));
                return { ok: true, json: async () => [{ label: 'joy', path: '/s.png' }] };
            }
            return { ok: false, status: 404 };
        };
        await lib4.scan(cast, { chatKey: 'c4', chatId: 'c4' });
        assert.ok(spCount < 12, `expected sprite abort, got ${spCount}`);
        assert.equal(lib4.scannedFor, null);

        const lib5 = new MediaLibrary();
        lib5.loadStore = async () => lib5.store;
        let lib5Folders = 0;
        globalThis.fetch = async url => {
            if (url === '/api/images/folders') { lib5Folders++; await new Promise(r => setTimeout(r, 8)); return { ok: true, json: async () => [] }; }
            return { ok: true, json: async () => [] };
        };
        const p1 = lib5.scan([], { chatKey: 'c5', chatId: 'c5' });
        const job1 = lib5.loading;
        lib5._scanGen++;
        const p2 = lib5.scan([], { chatKey: 'c5', chatId: 'c5' });
        const job2 = lib5.loading;
        assert.notEqual(job1, job2, 'external _scanGen bump must start a fresh scan job');
        await Promise.all([p1, p2]);
        assert.equal(lib5Folders, 1, 'stale job1 aborts after loadStore; job2 completes');
        assert.equal(lib5.scannedFor, 'c5');
    } finally {
        globalThis.SillyTavern = prevSt;
        globalThis.fetch = prevFetch;
    }
});

/* ================================================================== 5. Fonts, Theme & PHONE_DSL */

test('P6C-1B world-design, phone-theme, and prompts: Google Fonts default-on, DEFAULT_APP_TERMS, PHONE_DSL', () => {
    for (const fam of ['Plus+Jakarta+Sans', 'Playfair+Display', 'Space+Grotesk', 'Quicksand', 'JetBrains+Mono']) {
        assert.ok(WD.GOOGLE_FONTS_URL.includes(fam), `missing ${fam}`);
    }
    assert.ok(WD.GOOGLE_FONTS_URL.includes('Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,500;1,600'));
    assert.ok(WD.GOOGLE_FONTS_URL.includes('Quicksand:wght@400;500;600;700'));
    assert.ok(WD.GOOGLE_FONTS_URL.includes('JetBrains+Mono:wght@400;500;600;700'));
    assert.ok(WD.GOOGLE_FONTS_LINK.includes('rel="preconnect" href="https://fonts.gstatic.com" crossorigin'));
    assert.ok(WD.GOOGLE_FONTS_LINK.includes(WD.GOOGLE_FONTS_URL));
    assert.ok(WD.GOOGLE_FONTS_LINK.includes('referrerpolicy="no-referrer"'));
    assert.equal(PT.GOOGLE_FONTS_URL, WD.GOOGLE_FONTS_URL);
    assert.equal(PT.GOOGLE_FONTS_LINK, WD.GOOGLE_FONTS_LINK);
    assert.equal(PT.isExternalFontsEnabled, WD.isExternalFontsEnabled);
    for (const tv of [undefined, null, true, 1, 'true', 'yes', 'on']) assert.equal(WD.isExternalFontsEnabled(tv), true, String(tv));
    for (const fv of [false, 0, NaN, 'false', ' FALSE ', '0', 'no', 'off', ' Off ']) assert.equal(WD.isExternalFontsEnabled(fv), false, String(fv));

    assert.ok(WD.FONT_STACKS.humanist.startsWith('"Plus Jakarta Sans"') && WD.FONT_STACKS.humanist.includes('system-ui'));
    assert.ok(WD.FONT_STACKS.geometric.startsWith('"Space Grotesk"') && WD.FONT_STACKS.geometric.includes('"Avenir Next"'));
    assert.ok(WD.FONT_STACKS.display.startsWith('"Space Grotesk"') && WD.FONT_STACKS.display.includes('"Trebuchet MS"'));
    assert.ok(WD.FONT_STACKS.serif.startsWith('"Playfair Display"') && WD.FONT_STACKS.serif.includes('Georgia'));
    assert.ok(WD.FONT_STACKS.mono.startsWith('"JetBrains Mono"') && WD.FONT_STACKS.mono.includes('ui-monospace'));
    assert.ok(WD.FONT_STACKS.rounded.startsWith('"Quicksand"') && WD.FONT_STACKS.rounded.includes('ui-rounded'));
    for (const st of Object.values(WD.FONT_STACKS)) {
        assert.ok(!/https?:|url\(|@import/i.test(st));
    }

    assert.equal(PT.DEFAULT_PHONE_LOOK.externalFonts, true);
    assert.equal(PT.THEME_PREVIEW_CSP, "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; base-uri 'none'; form-action 'none';");
    assert.equal(PT.THEME_PREVIEW_CSP_FONTS, "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data:; frame-src 'none'; base-uri 'none'; form-action 'none';");

    const docOn = PT.buildThemePreviewDoc({ theme: { pack: 'modern-glass' } });
    assert.ok(docOn.includes(PT.THEME_PREVIEW_CSP_FONTS));
    assert.ok(docOn.includes(PT.GOOGLE_FONTS_LINK));
    assert.ok(!/<script\b/i.test(docOn));
    assert.ok(!/\son[a-z]+\s*=/i.test(docOn));

    for (const fv of [false, 0, 'false', '0', 'no', ' OFF ']) {
        const docOff = PT.buildThemePreviewDoc({ theme: { pack: 'modern-glass' }, externalFonts: fv });
        assert.ok(docOff.includes(PT.THEME_PREVIEW_CSP), `strict CSP for ${String(fv)}`);
        assert.ok(!docOff.includes('fonts.googleapis.com'));
        assert.ok(!docOff.includes('fonts.gstatic.com'));
    }
    const docNull = PT.buildThemePreviewDoc({ theme: { pack: 'modern-glass' }, externalFonts: null });
    assert.ok(docNull.includes(PT.THEME_PREVIEW_CSP_FONTS));

    const termLayer = PT.sanitizeThemeLayer({
        terms: {
            wallet: { balance: 'Credits' },
            maps: { checkIn: 'Ping' },
            voicememos: { found: 'Tapes' },
            music: { nowPlaying: 'Spinning' },
            clock: { countdowns: 'Timers' },
        },
    });
    assert.equal(PT.appTerm(termLayer, 'wallet', 'balance'), 'Credits');
    assert.equal(PT.appTerm(termLayer, 'wallet', 'ledger'), 'Activity');
    assert.equal(PT.appTerm(termLayer, 'maps', 'checkIn'), 'Ping');
    assert.equal(PT.appTerm(termLayer, 'voicememos', 'found'), 'Tapes');
    assert.equal(PT.appTerm(termLayer, 'music', 'nowPlaying'), 'Spinning');
    assert.equal(PT.appTerm(termLayer, 'clock', 'countdowns'), 'Timers');
    const prov = PT.createThemeProposeProvider();
    const hintFiltered = prov.promptHint({ apps: [{ id: 'chats' }, { id: 'wallet' }], m: { optInApps: {} }, providerOpts: { includeDeep: true } });
    assert.ok(hintFiltered.includes('wallet(') && !hintFiltered.includes('voicememos(') && !hintFiltered.includes('maps('));
    const hintNoCtx = prov.promptHint({ providerOpts: { includeDeep: true } });
    assert.ok(hintNoCtx.includes('wallet(') && hintNoCtx.includes('clock('));

    for (const [appId, keys] of Object.entries({
        wallet: ['balance', 'send', 'ledger', 'passes', 'inventory'],
        maps: ['places', 'pins', 'sharing', 'checkIn'],
        voicememos: ['record', 'transcript', 'found'],
        music: ['nowPlaying', 'playlists', 'radio', 'podcasts'],
        clock: ['alarms', 'world', 'countdowns'],
    })) {
        assert.ok(PT.DEFAULT_APP_TERMS[appId], `missing DEFAULT_APP_TERMS.${appId}`);
        for (const k of keys) assert.ok(PT.DEFAULT_APP_TERMS[appId][k], `missing ${appId}.${k}`);
    }

    assert.ok(PHONE_DSL.includes('[CALLBACK:id], [CALLBACK:id] "caption"'));
    assert.ok(!PHONE_DSL.includes('"optional caption"'));
    assert.ok(PHONE_DSL.includes('[CALLBACK:tag]'));
    assert.ok(PHONE_DSL.includes('[CALLBACK]'));
    assert.ok(PHONE_DSL.includes('"top" "bottom"'));
    const dslLines = PHONE_DSL.split('\n');
    const socIdx = dslLines.findIndex(l => l.includes('[SOCIAL:short-id]'));
    assert.ok(socIdx >= 0 && dslLines[socIdx + 1].includes('[CALLBACK:id]'));

    // KIT_FILL_SYSTEM includes wiki, tracker, and bookings schemas
    for (const needle of ['- wiki:', '"categories"', '"entries"', '- tracker:', '"meters"', '"accent|ok|warn|danger"', '"logs"', '- bookings:', '"services"', '"slots"', '"bookings"', '"serviceId"']) {
        assert.ok(KIT_FILL_SYSTEM.includes(needle), `KIT_FILL_SYSTEM missing ${needle}`);
    }
});

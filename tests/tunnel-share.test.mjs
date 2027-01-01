import test from 'node:test';
import assert from 'node:assert/strict';
import * as TS from '../src/tunnel-share.js';

const es = { tunnelvision: { globalEnabled: true, postTurnEnabled: true, postTurnExtractFacts: true } };

test('sharing follows TunnelVision post-turn settings and the Phone Sim switch', () => {
    assert.equal(TS.tvSharing({ integrations: { tunnel: {} } }, es), true);
    assert.equal(TS.tvSharing({ integrations: { tunnel: { share: 'off' } } }, es), false);
    assert.equal(TS.tvSharing({}, { tunnelvision: { postTurnEnabled: false } }), false);
    assert.equal(TS.tvSharing({}, {}), false);
});

test('each TunnelVision run is folded in once per consumer', () => {
    const store = {};
    const md = { tunnelvision_postturn: { lastProcessedMsgIdx: 9, lastProcessedAt: 100, lastResult: { factsCreated: 0, trackersUpdated: 0 } } };
    assert.equal(TS.harvest(store, md), true);
    assert.equal(TS.hasChanges(store, 'memories'), false);
    assert.equal(TS.harvest(store, md), false);
    md.tunnelvision_postturn = { lastProcessedMsgIdx: 11, lastProcessedAt: 200, lastResult: { factsCreated: 2, createdUids: [4, 5] }, rollback: { book: 'Notes', createdUids: [4, 5] } };
    TS.harvest(store, md);
    assert.equal(TS.hasChanges(store, 'memories'), true);
    assert.deepEqual(TS.pending(store, 'watcher').refs, ['Notes::4', 'Notes::5']);
    TS.clearPending(store, 'memories');
    assert.equal(TS.hasChanges(store, 'memories'), false);
    assert.equal(TS.hasChanges(store, 'watcher'), true);
    assert.equal(TS.tvProcessedIdx(md), 11);
    assert.equal(TS.factsBlock([{ comment: 'Pier', content: '[Day 1, 09:00] The pier burned.' }]), '- Pier: [Day 1, 09:00] The pier burned.');
});

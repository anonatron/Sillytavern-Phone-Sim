import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/prompts.js';

test('every prompt that writes a look asks for the picture base tags', () => {
    for (const k of ['PROFILE_FILL_SYSTEM', 'WATCHER_SYSTEM']) {
        assert.ok(P[k].includes(P.LOOK_SPEC), k);
    }
    for (const part of ['1girl', '1boy', 'adult woman', 'humanization', 'distinctive physical features', 'casual clothes']) assert.ok(P.LOOK_SPEC.includes(part), part);
    assert.ok(!P.LOOK_SPEC.includes('"'), 'safe inside JSON examples');
});

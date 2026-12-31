import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/lore-spec.js';

const clock = { day: 2, date: '2026-11-19' };

test('As of line comes from the story clock', () => {
    assert.equal(L.asOfLine(clock), 'As of Day 2, November 19, 2026:');
    assert.equal(L.asOfLine({ day: 0 }), 'As of Day 0:');
    assert.equal(L.asOfLine({}), 'As of Day unknown:');
    assert.equal(L.dateKnown({}), false);
});

test('new entries get the header their type needs, and nothing is removed', () => {
    assert.equal(L.formatEntryContent({ type: 'PLOT', topic: 'harbor fire', content: '<event>The pier burned.</event>', clock }), '<TOPIC:harbor fire> As of Day 2, November 19, 2026: <event>The pier burned.</event>');
    assert.equal(L.formatEntryContent({ type: 'CANON', topic: 'city charter', content: '<law>Night markets are legal.</law>', clock }), '<TOPIC:city charter><ANCHOR:CANON> <law>Night markets are legal.</law>');
    const ch = L.formatEntryContent({ type: 'CHARACTER', topic: 'trust in Sam', content: '<knows>Sam lied.</knows>', clock, name: 'Alex Reed', tags: ['TRAIT:wary', '<CONFLICT:avoidant>'] });
    assert.match(ch, /^<TOPIC:trust in Sam> As of Day 2, November 19, 2026: <knows>Sam lied\.<\/knows>\n<BunnymoTags><NAME:Alex Reed>, <TRAIT:wary>, <CONFLICT:avoidant><\/BunnymoTags>$/);
    const kept = '<TOPIC:old feud> As of Day 0: <fact>Families split.</fact>';
    assert.equal(L.formatEntryContent({ type: 'PLOT', content: kept, clock }), kept);
});

test('patch anchors must match exactly one place', () => {
    const e = { uid: 3, content: '<TOPIC:castle> As of Day 1, November 18, 2026: The ancient castle was built in 1240 by a grumpy dwarf. It stands.', key: ['/\\bcastle\\b/i'], extensions: { other: 1 } };
    const r = L.applyLoreOp(e, { action: 'patch', anchor: 'The ancient castle || grumpy dwarf.', text: 'The castle fell on Day 2.' }, { clock });
    assert.equal(r.ok, true);
    assert.equal(r.entry.content, '<TOPIC:castle> As of Day 2, November 19, 2026: The castle fell on Day 2. It stands.');
    assert.deepEqual(r.entry.extensions, { other: 1 });
    assert.deepEqual(r.entry.key, e.key);
    assert.equal(L.applyLoreOp({ content: 'a b c. a b c.' }, { action: 'patch', anchor: 'a b c.', text: 'x' }).ok, false);
    assert.equal(L.applyLoreOp(e, { action: 'patch', anchor: 'nowhere || here', text: 'x' }).ok, false);
});

test('prepend, append, edit and delete', () => {
    const e = { content: 'Body.' };
    assert.equal(L.applyLoreOp(e, { action: 'append', text: 'More.' }).entry.content, 'Body. More.');
    assert.equal(L.applyLoreOp(e, { action: 'prepend', text: 'First.' }).entry.content, 'First. Body.');
    assert.equal(L.applyLoreOp(e, { action: 'edit', content: 'New.' }).entry.content, 'New.');
    assert.equal(L.applyLoreOp({ content: 'w '.repeat(310) }, { action: 'edit', content: 'New.' }).ok, false);
    assert.equal(L.applyLoreOp(e, { action: 'delete' }).deleted, true);
});

test('CANON entries are refused unless allowed', () => {
    const e = { content: '<TOPIC:charter><ANCHOR:CANON> <law>x</law>' };
    const r = L.applyLoreOp(e, { action: 'append', text: 'y' });
    assert.equal(r.ok, false); assert.equal(r.canon, true);
    assert.equal(L.applyLoreOp(e, { action: 'append', text: 'y' }, { allowCanon: true }).ok, true);
});

test('native settings: only the named fields, outlets, generation triggers', () => {
    const n = L.nativeFields({ outlet: true, outlet_name: 'recap', triggers: ['/\\bpier\\b/i'], trigger: 'selective', generationTriggers: ['normal', 'nope'], keysecondary: ['x'], selectiveLogic: 0, scanDepth: 8 });
    assert.deepEqual(n, { key: ['/\\bpier\\b/i'], keysecondary: ['x'], selectiveLogic: 0, constant: false, vectorized: false, triggers: ['normal'], position: 7, outletName: 'recap', scanDepth: 8, selective: true });
    assert.deepEqual(L.nativeFields({ position: 4, depth: 2, role: 1 }), { position: 4, depth: 2, role: 1 });
});

test('lorebook context shows the closest entries in full and marks CANON', () => {
    const txt = L.lorebookContext([
        { world: 'B', uid: 1, comment: 'Pier', key: ['pier'], content: 'The pier at night is quiet.' },
        { world: 'B', uid: 2, comment: 'Charter', key: ['charter'], content: '<TOPIC:charter><ANCHOR:CANON> x' },
    ], 'something happened at the pier', { full: 1 });
    assert.match(txt, /^\[book "B" uid 1\] Pier/);
    assert.match(txt, /The pier at night is quiet\./);
    assert.match(txt, /uid 2\] Charter \(CANON: do not change\)/);
    assert.equal(L.topicRegex('harbor fire'), '/\\bharbor\\s+fire\\b/i');
});

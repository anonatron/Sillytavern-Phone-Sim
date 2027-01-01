import test from 'node:test';
import assert from 'node:assert/strict';
import { readNoteMarks, readStyleMarks } from '../src/style.js';
import { stripHiddenText } from '../src/epistemic.js';

test('POV, day, time and date from hidden notes', () => {
    assert.deepEqual(readNoteMarks('Prose. <filter="notes">POV: Sam | Day 2 | 11:35 | Nov 19, 2026</filter>'), { pov: 'Sam', day: 2, time: '11:35', date: '2026-11-19' });
    assert.deepEqual(readNoteMarks('<filter="notes">\nPOV: Alex Reed\nTime: 9:05 pm\nDate: November 20, 2026\n</filter>'), { pov: 'Alex Reed', time: '21:05', date: '2026-11-20' });
    assert.deepEqual(readNoteMarks('<filter="notes" pov="Sam" time="11:35" day="3" date="2026-11-21"/>'), { pov: 'Sam', day: 3, time: '11:35', date: '2026-11-21' });
    assert.deepEqual(readNoteMarks('<filter="notes"><pov>Sam</pov> Day 4, 07:10</filter>'), { pov: 'Sam', day: 4, time: '07:10' });
    assert.deepEqual(readNoteMarks('<filter="notes">Date: the night of the festival</filter>'), { dateText: 'the night of the festival' });
    assert.deepEqual(readNoteMarks('<filter="notes">Sam knows the key is under the mat.</filter>'), {});
    assert.deepEqual(readNoteMarks('<filter="notes">POV: Sam</filter> later <filter="notes">POV: Alex</filter>').pov, 'Alex');
});
test('notes with attributes stay hidden and are still read as notes', () => {
    assert.equal(stripHiddenText('a <filter="notes" pov="Sam">secret</filter> b'), 'a  b');
    assert.deepEqual(readStyleMarks('<filter="notes" pov="Sam">hi</filter>').notes, ['hi']);
});
test('any tag and attribute names: the quoted values are read', () => {
    assert.deepEqual(readNoteMarks('<tracker="notes" who="POV: Sam" when="Day 2, 11:35" on="Nov 19, 2026"/>'), { pov: 'Sam', day: 2, time: '11:35', date: '2026-11-19' });
    assert.deepEqual(readNoteMarks('<note kind="notes" pov="Alex" time="9:05 PM">x</note>'), { pov: 'Alex', time: '21:05' });
    assert.deepEqual(readNoteMarks('<meta2="POV: Sam | Day 3 | 07:10"/>'), { pov: 'Sam', day: 3, time: '07:10' });
    assert.deepEqual(readNoteMarks('<filter event="Sam privately knows the key is under the mat."/>'), {});
    assert.deepEqual(readNoteMarks('<span style="color: red">11:35</span><phone pov="Sam">x</phone>'), {});
});
import { chatHasHiddenLines, stripStyleMarks } from '../src/style.js';
test('story POV lines and one-line hidden notes in their own format', () => {
    const reply = '<pov="Sam Rivera" day="2" date="November 19, 2026" time="11:35">\nRain again.\n<narrative note="the key" context="Sam hid it; only Sam knows">\nMore rain.';
    assert.deepEqual(readStyleMarks(reply).povs, ['Sam Rivera']);
    assert.deepEqual(readStyleMarks(reply).notes, ['the key: Sam hid it; only Sam knows']);
    assert.deepEqual(readNoteMarks(reply), { pov: 'Sam Rivera', day: 2, date: '2026-11-19', time: '11:35' });
    const clean = stripHiddenText(reply);
    assert.ok(!clean.includes('only Sam knows'));
    assert.ok(clean.includes('<pov="Sam Rivera"'));
    assert.ok(stripStyleMarks(reply).includes('<pov="Sam Rivera"'), 'a POV line is not turned into a visible divider');
    assert.equal(chatHasHiddenLines(['plain prose']), false);
    assert.equal(chatHasHiddenLines(['x', reply]), true);
    assert.equal(stripHiddenText('a <offscreen who="Alex" doing="driving">b'), 'a b');
    assert.equal(stripHiddenText('<span style="color:red">red</span>'), '<span style="color:red">red</span>');
});

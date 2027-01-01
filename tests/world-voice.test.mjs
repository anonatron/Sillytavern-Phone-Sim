import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWorldItems, worldVoiceSettings, worldBrief, DEFAULT_WORLD_PROMPT, worldItemText } from '../src/world-voice.js';
import { setKindChoice, kindChoiceOf, isBackgroundNpc, KIND_CHOICES, kindIcon } from '../src/profiles.js';

test('world items are routed only to spaces that are on and valid', () => {
    const spaces = { news: true, forum: true, social: true, newsletter: false, group: true, app: true };
    const groups = [{ name: 'Night Shift', voices: ['clerk'] }];
    const apps = [{ id: 'x-board', label: 'Board' }];
    const j = { items: [
        { space: 'news', title: 'Bridge repairs start', body: 'Crews close a lane.', image: 'crane at dawn' },
        { space: 'newsletter', subject: 'Off', body: 'x' },
        { space: 'group', group: 'night shift', by: 'clerk', text: 'forms due\nfriday' },
        { space: 'group', group: 'Night Shift', by: 'alex', text: 'not a listed voice' },
        { space: 'app', app: 'x-nope', title: 'no' },
        { space: 'app', app: 'x-board', title: 'Lost cat', body: 'grey, answers to Sam' },
        { space: 'social', by: 'cityfan22', text: 'traffic is insane lol', comments: [{ by: 'a', text: 'fr' }, { text: '' }] },
        { space: 'forum', title: 'no board' },
    ] };
    const out = normalizeWorldItems(j, { spaces, groups, apps });
    assert.deepEqual(out.map(x => x.space), ['news', 'group', 'app', 'social']);
    assert.equal(out[0].image, 'crane at dawn');
    assert.equal(out[1].text, 'forms due friday');
    assert.equal(out[3].comments.length, 1);
    assert.ok(worldItemText(out[3]).includes('fr'));
});

test('world settings fill defaults and a blank brief uses the default', () => {
    const o = worldVoiceSettings({ worldVoice: { enabled: true, spaces: { news: false } } });
    assert.equal(o.enabled, true); assert.equal(o.spaces.news, false); assert.equal(o.spaces.social, true);
    assert.equal(worldBrief(o), DEFAULT_WORLD_PROMPT);
    assert.equal(worldBrief({ prompt: ' Custom ' }), 'Custom');
});

test('background NPC is an NPC with a flag, chosen from the Kind menu', () => {
    assert.ok(KIND_CHOICES.some(k => k[0] === 'bgnpc'));
    const c = { id: 'sam', kind: 'character', memories: { on: true } };
    setKindChoice(c, 'bgnpc');
    assert.equal(c.kind, 'npc'); assert.equal(c.background, true); assert.equal(c.hasPhone, false); assert.equal(c.memories.on, false);
    assert.ok(isBackgroundNpc(c)); assert.equal(kindChoiceOf(c), 'bgnpc'); assert.equal(kindIcon(c), '🫥');
    setKindChoice(c, 'npc');
    assert.equal(isBackgroundNpc(c), false); assert.equal(kindChoiceOf(c), 'npc');
});

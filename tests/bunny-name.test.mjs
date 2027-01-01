import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBunnyBlocks, extractEntryBunnyTags } from '../src/integrations.js';

test('<NAME:…> tags name the owner of BunnyMo tags', () => {
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags><NAME:Alex Reed>, <TRAIT:Guarded>, <CONFLICT:Avoidant></BunnymoTags>') }, { 'Alex Reed': '<TRAIT:Guarded>, <CONFLICT:Avoidant>' });
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags><NAME:Alex Reed>, <TRAIT:Guarded>, <NAME:Sam Rivera>, <DERE:Kuudere></BunnymoTags>') }, { 'Alex Reed': '<TRAIT:Guarded>', 'Sam Rivera': '<DERE:Kuudere>' });
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags><NAME:Alex Reed>, <TRAIT:Guarded>\n<MBTI:INTJ></BunnymoTags>') }, { 'Alex Reed': '<TRAIT:Guarded>, <MBTI:INTJ>' });
});
test('the older "Name:" header still works', () => {
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags>Alex Reed: <TRAIT:Guarded>, <MBTI:INTJ></BunnymoTags>') }, { 'Alex Reed': '<TRAIT:Guarded>, <MBTI:INTJ>' });
    assert.equal(extractEntryBunnyTags('<BunnymoTags><TRAIT:Guarded></BunnymoTags>', { includeStandalone: false }), '<TRAIT:Guarded>');
    assert.equal(extractEntryBunnyTags('<BunnymoTags><NAME:Alex Reed>, <TRAIT:Guarded></BunnymoTags>', { includeStandalone: false }), '');
});
test('NAME values: underscores, alias in brackets, notes after a full name', () => {
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags>\n<Name:Sam_Rivera>,\n<GENRE:URBAN_FANTASY>\n- prose line\n</BunnymoTags>') }, { 'Sam Rivera': '<GENRE:URBAN_FANTASY>' });
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags><Name:Ash (Alex Reed)>, <MBTI:ENTP></BunnymoTags>') }, { Ash: '<MBTI:ENTP>', 'Alex Reed': '<MBTI:ENTP>' });
    assert.deepEqual({ ...parseBunnyBlocks('<BunnymoTags><Name:Alex Reed (Alt Universe)>, <MBTI:ENTP></BunnymoTags>') }, { 'Alex Reed': '<MBTI:ENTP>' });
});
import { tagsFor } from '../src/integrations.js';
test('family-name-first NAME tags still match the profile', () => {
    assert.equal(tagsFor({ id: 'sam', name: 'Sam Rivera' }, { 'Rivera Sam': '<MBTI:INTJ>' }), '<MBTI:INTJ>');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPromptQuery, localPromptItems, parsePrompt } from '../../src/features/discover/prompt.ts';
import { CATALOG_BASE_QUERY } from '../../src/features/discover/archive.ts';
import { makeItem } from './helpers.ts';

const key = (r: { category: string; id: string }): string => `${r.category}:${r.id}`;

test('parses a plain English prompt into genre, mood and activity rules', () => {
  const parsed = parsePrompt('calm jazz for study');
  assert.deepEqual(parsed.includes.map(key).sort(), ['activity:study', 'genre:jazz', 'mood:calm']);
  assert.deepEqual(parsed.excludes, []);
  assert.deepEqual(parsed.ignoredWords, []);
  assert.equal(parsed.limit, null);
});

test('parses German prompts with inflected adjectives and negation', () => {
  const parsed = parsePrompt('ruhiger Folk ohne Metal');
  assert.deepEqual(parsed.includes.map(key).sort(), ['genre:folk', 'mood:calm']);
  assert.deepEqual(parsed.excludes.map(key), ['genre:metal']);
  assert.deepEqual(parsed.ignoredWords, []);

  const second = parsePrompt('entspannte Klassik bitte');
  assert.deepEqual(second.includes.map(key).sort(), ['genre:classical', 'mood:calm']);
  assert.deepEqual(second.ignoredWords, []);
});

test('parses decades, count limits and multi-word aliases', () => {
  const parsed = parsePrompt('90s hip hop workout 15 songs');
  assert.deepEqual(parsed.includes.map(key).sort(), ['activity:workout', 'decade:1990s', 'genre:hip-hop']);
  assert.equal(parsed.limit, 15);
  assert.deepEqual(parsed.ignoredWords, []);

  const german = parsePrompt('80er Jahre Rock');
  assert.deepEqual(german.includes.map(key).sort(), ['decade:1980s', 'genre:rock']);
  assert.deepEqual(german.ignoredWords, []);

  assert.equal(parsePrompt('200 songs jazz').limit, 50);
  assert.equal(parsePrompt('0 songs jazz').limit, 1);
  assert.equal(parsePrompt('jazz lieder').limit, null);
});

test('parses countries, tags and English/German synonyms', () => {
  const german = parsePrompt('jazz from Germany');
  assert.deepEqual(german.includes.map(key).sort(), ['country:germany', 'genre:jazz']);
  assert.deepEqual(german.ignoredWords, []);

  const unknownWord = parsePrompt('deutsche Musik');
  assert.deepEqual(unknownWord.includes, []);
  assert.deepEqual(unknownWord.ignoredWords, ['deutsche']);

  const tags = parsePrompt('instrumental piano christmas');
  assert.deepEqual(tags.includes.map(key).sort(), ['tag:christmas', 'tag:instrumental', 'tag:piano']);

  const synonyms = parsePrompt('chill or relax');
  assert.deepEqual(synonyms.includes.map(key), ['mood:calm']);

  const germanTags = parsePrompt('Klavier und Akustik');
  assert.deepEqual(germanTags.includes.map(key).sort(), ['tag:acoustic', 'tag:piano']);
});

test('keeps rules in the same category as OR and other categories as AND', () => {
  const parsed = parsePrompt('jazz oder blues');
  assert.deepEqual(parsed.includes.map(key).sort(), ['genre:blues', 'genre:jazz']);
  const q = buildPromptQuery(parsed);
  assert.ok(q);
  assert.ok(q.startsWith(`${CATALOG_BASE_QUERY} AND (`));
  assert.ok(q.includes(' OR '));
  assert.ok(q.includes('"jazz"'));
  assert.ok(q.includes('"blues"'));
  const tail = q.slice(CATALOG_BASE_QUERY.length);
  assert.ok(tail.startsWith(' AND (subject:('), 'one OR group after the base query');
  assert.ok(tail.includes(' OR subject:('), 'both genres are OR-ed at the top level of the group');
  assert.ok(tail.endsWith('))'));
});

test('builds AND-ed category groups and NOT clauses for exclusions', () => {
  const q = buildPromptQuery(parsePrompt('jazz not metal'));
  assert.ok(q);
  assert.ok(q.startsWith(`${CATALOG_BASE_QUERY} AND subject:(`));
  assert.ok(q.includes(' AND subject:('));
  assert.ok(q.includes('NOT (subject:('));
  assert.ok(q.includes('"metal"'));
  assert.ok(!q.includes('title:'), 'queries use subject tags, not title/description text');

  const onlyExclude = buildPromptQuery(parsePrompt('ohne metal'));
  assert.ok(onlyExclude);
  assert.ok(onlyExclude.includes('NOT (subject:('));

  const negativeActivity = buildPromptQuery(parsePrompt('jazz not workout'));
  assert.ok(negativeActivity);
  assert.ok(negativeActivity.includes('AND NOT (subject:('));
  assert.ok(!negativeActivity.includes('AND NOT ((subject:('), 'negated activities use the include clause only');
});

test('reports no rules honestly and lists ignored words', () => {
  const parsed = parsePrompt('hello wonderful planet');
  assert.deepEqual(parsed.includes, []);
  assert.deepEqual(parsed.excludes, []);
  assert.deepEqual(parsed.ignoredWords, ['hello', 'wonderful', 'planet']);
  assert.equal(buildPromptQuery(parsed), null);
  assert.equal(buildPromptQuery(parsePrompt('   ')), null);

  const mixed = parsePrompt('jazz fürs Autofahren');
  assert.deepEqual(mixed.includes.map(key), ['genre:jazz']);
  assert.ok(mixed.ignoredWords.includes('fürs') || mixed.ignoredWords.includes('autofahren'));
});

test('ignored words are unique and capped, connectors are silent', () => {
  const parsed = parsePrompt('wibble wobble wibble and or the with for');
  assert.deepEqual(parsed.ignoredWords, ['wibble', 'wobble']);
  const many = parsePrompt(Array.from({ length: 30 }, (_, i) => `word${i}`).join(' '));
  assert.equal(many.ignoredWords.length, 20);
});

test('duplicate rules are collapsed', () => {
  const parsed = parsePrompt('jazz and jazz music and more jazz');
  assert.equal(parsed.includes.length, 1);
  assert.equal(key(parsed.includes[0]), 'genre:jazz');
});

test('localPromptItems mirrors AND across categories, OR within a category and exclusions', () => {
  const items = [
    makeItem({ identifier: 'calm-jazz', subject: ['jazz', 'relaxation'], downloads: 10 }),
    makeItem({ identifier: 'jazz-metal', subject: ['jazz', 'metal'], downloads: 20 }),
    makeItem({ identifier: 'calm-metal', subject: ['relaxation', 'metal'], downloads: 30 }),
    makeItem({ identifier: 'blues-study', subject: ['blues', 'instrumental', 'study'], downloads: 40 }),
    makeItem({ identifier: 'jazz-loud', subject: ['jazz', 'rock'], downloads: 50 }),
    makeItem({ identifier: 'unrelated', subject: ['polka'], downloads: 60 }),
  ];

  const calmJazz = localPromptItems(items, parsePrompt('calm jazz'), 10);
  assert.deepEqual(calmJazz.map((i) => i.identifier), ['calm-jazz']);

  const jazzNotMetal = localPromptItems(items, parsePrompt('jazz not metal'), 10);
  assert.deepEqual(jazzNotMetal.map((i) => i.identifier).sort(), ['calm-jazz', 'jazz-loud']);

  const jazzOrBlues = localPromptItems(items, parsePrompt('jazz or blues'), 10);
  assert.deepEqual(jazzOrBlues.map((i) => i.identifier).sort(), ['blues-study', 'calm-jazz', 'jazz-loud', 'jazz-metal']);

  // "study" maps to the Study mix: it includes the jazz tag, so calm-jazz and jazz-loud match too.
  const study = localPromptItems(items, parsePrompt('study'), 10);
  assert.deepEqual(study.map((i) => i.identifier), ['jazz-loud', 'blues-study', 'calm-jazz']);
  const studyJazz = localPromptItems(items, parsePrompt('study jazz'), 10);
  assert.deepEqual(studyJazz.map((i) => i.identifier), ['jazz-loud', 'calm-jazz']);

  const excludeOnly = localPromptItems(items, parsePrompt('ohne metal'), 10);
  assert.deepEqual(excludeOnly.map((i) => i.identifier).sort(), ['blues-study', 'calm-jazz', 'jazz-loud', 'unrelated']);

  assert.deepEqual(localPromptItems(items, parsePrompt('calm jazz'), 1).length, 1);
  assert.deepEqual(localPromptItems(items, parsePrompt('nothing here'), 10), []);
});

test('rule labels exist in English and German', () => {
  const parsed = parsePrompt('german 90s piano sleep');
  for (const rule of parsed.includes) {
    assert.ok(rule.labelEn.length > 0, key(rule));
    assert.ok(rule.labelDe.length > 0, key(rule));
    assert.ok(rule.clause.length > 0, key(rule));
  }
});

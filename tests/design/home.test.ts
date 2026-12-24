import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOME_SECTIONS,
  HOME_ORDER_KEY,
  defaultHomeOrder,
  isDefaultHomeOrder,
  isHomeSectionId,
  moveHomeSection,
  moveItem,
  normalizeHomeOrder,
  reorderWithKey,
} from '../../src/features/design/home-order.ts';
import { greetingKeyForHour, SECTION_KEYS } from '../../src/features/design/home.ts';
import { en, de, translate, translatePlural } from '../../src/features/design/i18n.ts';
import { createMemoryStorage, loadHomeOrder, saveHomeOrder } from '../../src/features/design/store.ts';

test('greeting follows the time of day at every boundary', () => {
  const cases: Array<[number, string]> = [
    [0, 'home.greeting.night'],
    [4, 'home.greeting.night'],
    [4.99, 'home.greeting.night'],
    [5, 'home.greeting.morning'],
    [8, 'home.greeting.morning'],
    [11, 'home.greeting.morning'],
    [11.99, 'home.greeting.morning'],
    [12, 'home.greeting.afternoon'],
    [16, 'home.greeting.afternoon'],
    [16.99, 'home.greeting.afternoon'],
    [17, 'home.greeting.evening'],
    [21, 'home.greeting.evening'],
    [21.99, 'home.greeting.evening'],
    [22, 'home.greeting.night'],
    [23, 'home.greeting.night'],
    [24, 'home.greeting.night'],
    [-1, 'home.greeting.night'],
  ];
  for (const [hour, key] of cases) {
    assert.equal(greetingKeyForHour(hour), key, `hour ${hour}`);
  }
  // Wrapped into a full line in both languages.
  assert.equal(
    translate('en', 'home.greeting.line', { greeting: translate('en', greetingKeyForHour(19) as 'home.greeting.evening'), name: 'Mara' }),
    'Good evening, Mara.',
  );
  assert.equal(
    translate('de', 'home.greeting.line', { greeting: translate('de', greetingKeyForHour(8) as 'home.greeting.morning'), name: 'Mara' }),
    'Guten Morgen, Mara.',
  );
});

test('home sections are exactly the five requested shelves with translations', () => {
  assert.deepEqual([...HOME_SECTIONS], ['continue', 'made', 'trending', 'recent', 'pinned']);
  assert.equal(HOME_SECTIONS.length, 5);
  for (const id of HOME_SECTIONS) {
    assert.equal(isHomeSectionId(id), true);
    const key = SECTION_KEYS[id];
    assert.ok(en[key].length > 0);
    assert.ok(de[key].length > 0);
    assert.notEqual(de[key], '');
  }
  assert.equal(isHomeSectionId('bogus'), false);
  assert.equal(isHomeSectionId(7), false);
  assert.deepEqual(defaultHomeOrder(), ['continue', 'made', 'trending', 'recent', 'pinned']);
  assert.equal(isDefaultHomeOrder(defaultHomeOrder()), true);
});

test('normalizeHomeOrder repairs any saved value', () => {
  assert.deepEqual(normalizeHomeOrder(null), defaultHomeOrder());
  assert.deepEqual(normalizeHomeOrder('nope'), defaultHomeOrder());
  assert.deepEqual(normalizeHomeOrder([]), defaultHomeOrder());
  assert.deepEqual(normalizeHomeOrder(['pinned', 'continue']), ['pinned', 'continue', 'made', 'trending', 'recent']);
  assert.deepEqual(
    normalizeHomeOrder(['pinned', 'pinned', 'ghost', 'recent', 'continue', 'made', 'trending']),
    ['pinned', 'recent', 'continue', 'made', 'trending'],
  );
  const original = normalizeHomeOrder(['pinned']);
  original.push('made');
  assert.deepEqual(normalizeHomeOrder(['pinned']), ['pinned', 'continue', 'made', 'trending', 'recent']);
});

test('moveItem and moveHomeSection move one shelf and keep the rest', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 99), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 9, 0), ['a', 'b', 'c']);
  const source = defaultHomeOrder();
  const moved = moveHomeSection(source, 'trending', 3);
  assert.deepEqual(moved, ['continue', 'made', 'recent', 'trending', 'pinned']);
  assert.deepEqual(source, defaultHomeOrder(), 'input array must not be mutated');
  assert.deepEqual(moveHomeSection(source, 'pinned', 0), ['pinned', 'continue', 'made', 'trending', 'recent']);
});

test('keyboard reorder maps arrows, Home and End to a new order and index', () => {
  const order = defaultHomeOrder();
  assert.deepEqual(reorderWithKey(order, 'made', 'ArrowDown'), {
    order: ['continue', 'trending', 'made', 'recent', 'pinned'],
    index: 2,
    moved: true,
  });
  assert.deepEqual(reorderWithKey(order, 'made', 'ArrowUp'), {
    order: ['made', 'continue', 'trending', 'recent', 'pinned'],
    index: 0,
    moved: true,
  });
  assert.deepEqual(reorderWithKey(order, 'recent', 'Home'), {
    order: ['recent', 'continue', 'made', 'trending', 'pinned'],
    index: 0,
    moved: true,
  });
  assert.deepEqual(reorderWithKey(order, 'continue', 'End'), {
    order: ['made', 'trending', 'recent', 'pinned', 'continue'],
    index: 4,
    moved: true,
  });
  // No-ops at the edges and for unknown keys.
  assert.deepEqual(reorderWithKey(order, 'continue', 'ArrowUp'), { order: [...order], index: 0, moved: false });
  assert.deepEqual(reorderWithKey(order, 'pinned', 'ArrowDown'), { order: [...order], index: 4, moved: false });
  assert.deepEqual(reorderWithKey(order, 'made', 'Enter'), { order: [...order], index: 1, moved: false });
  assert.deepEqual(reorderWithKey(order, 'made', 'Tab'), { order: [...order], index: 1, moved: false });
  assert.equal(reorderWithKey(order, 'nope' as never, 'ArrowUp').moved, false);
});

test('section order is saved on the device', () => {
  assert.equal(HOME_ORDER_KEY, 'lumen.design.home-order.v1');
  const storage = createMemoryStorage();
  assert.deepEqual(loadHomeOrder(storage), defaultHomeOrder());
  assert.equal(saveHomeOrder(storage, ['pinned', 'made', 'continue']), true);
  assert.equal(
    storage.getItem(HOME_ORDER_KEY),
    JSON.stringify(['pinned', 'made', 'continue', 'trending', 'recent']),
  );
  assert.deepEqual(loadHomeOrder(storage), ['pinned', 'made', 'continue', 'trending', 'recent']);
  // A storage that throws on write reports false and does not throw.
  const broken = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  assert.equal(saveHomeOrder(broken, defaultHomeOrder()), false);
  assert.deepEqual(loadHomeOrder(broken), defaultHomeOrder());
});

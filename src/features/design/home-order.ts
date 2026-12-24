/**
 * Home section order: pure helpers shared by drag, keyboard and storage.
 * No DOM here.
 */

export const HOME_SECTIONS = ['continue', 'made', 'trending', 'recent', 'pinned'] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number];

export const HOME_ORDER_KEY = 'lumen.design.home-order.v1';

export function homeOrderKey(): string {
  return HOME_ORDER_KEY;
}

export function isHomeSectionId(value: unknown): value is HomeSectionId {
  return typeof value === 'string' && (HOME_SECTIONS as readonly string[]).includes(value);
}

export function defaultHomeOrder(): HomeSectionId[] {
  return [...HOME_SECTIONS];
}

/**
 * Turns anything stored on the device into a complete, duplicate-free order:
 * known ids keep their saved position, unknown entries are dropped, missing
 * sections join at the end in their default order.
 */
export function normalizeHomeOrder(value: unknown): HomeSectionId[] {
  if (!Array.isArray(value)) return defaultHomeOrder();
  const seen = new Set<HomeSectionId>();
  const order: HomeSectionId[] = [];
  for (const item of value) {
    if (isHomeSectionId(item) && !seen.has(item)) {
      seen.add(item);
      order.push(item);
    }
  }
  for (const id of HOME_SECTIONS) {
    if (!seen.has(id)) order.push(id);
  }
  return order;
}

/** Moves the item at `from` to index `to`. Returns a new array. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

/** Moves a section one or more steps (negative is up). */
export function moveHomeSection(
  order: readonly HomeSectionId[],
  id: HomeSectionId,
  toIndex: number,
): HomeSectionId[] {
  const from = order.indexOf(id);
  if (from === -1) return [...order];
  return moveItem(order, from, toIndex);
}

export type ReorderKeyLike = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | string;

/** New order and new index for a keyboard reorder on a handle. */
export function reorderWithKey(
  order: readonly HomeSectionId[],
  id: HomeSectionId,
  key: ReorderKeyLike,
): { order: HomeSectionId[]; index: number; moved: boolean } {
  const from = order.indexOf(id);
  if (from === -1) return { order: [...order], index: -1, moved: false };
  let to = from;
  if (key === 'ArrowUp') to = Math.max(0, from - 1);
  else if (key === 'ArrowDown') to = Math.min(order.length - 1, from + 1);
  else if (key === 'Home') to = 0;
  else if (key === 'End') to = order.length - 1;
  if (to === from) return { order: [...order], index: from, moved: false };
  return { order: moveItem(order, from, to), index: to, moved: true };
}

export function isDefaultHomeOrder(order: readonly HomeSectionId[]): boolean {
  return order.length === HOME_SECTIONS.length && order.every((id, i) => id === HOME_SECTIONS[i]);
}

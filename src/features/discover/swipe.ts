/** Swipe-through-previews state machine. Pure and framework-free. */

export type SwipeDecision = 'keep' | 'skip';

export interface SwipeHistoryEntry<T> {
  item: T;
  decision: SwipeDecision;
}

export interface SwipeState<T> {
  queue: T[];
  /** Index of the current card. Equal to queue.length when done. */
  index: number;
  kept: T[];
  skipped: T[];
  history: SwipeHistoryEntry<T>[];
}

export type SwipeAction<T> =
  | { type: 'keep' }
  | { type: 'skip' }
  | { type: 'undo' }
  | { type: 'setQueue'; queue: T[] }
  | { type: 'reset' };

export function createSwipeState<T>(queue: readonly T[] = []): SwipeState<T> {
  return { queue: queue.slice(), index: 0, kept: [], skipped: [], history: [] };
}

/** Current card, or null when the deck is finished or empty. */
export function currentCard<T>(state: SwipeState<T>): T | null {
  return state.index < state.queue.length ? state.queue[state.index] : null;
}

export function isSwipeDone<T>(state: SwipeState<T>): boolean {
  return state.index >= state.queue.length;
}

export function swipeProgress<T>(state: SwipeState<T>): { position: number; total: number; remaining: number } {
  const total = state.queue.length;
  const position = Math.min(state.index + 1, total);
  return { position, total, remaining: Math.max(0, total - state.index) };
}

/** Immutable reducer for the swipe deck. Keep and skip do nothing when the deck is done. */
export function swipeReducer<T>(state: SwipeState<T>, action: SwipeAction<T>): SwipeState<T> {
  switch (action.type) {
    case 'keep': {
      const item = currentCard(state);
      if (item === null && state.index >= state.queue.length) return state;
      return {
        ...state,
        index: state.index + 1,
        kept: [...state.kept, state.queue[state.index]],
        history: [...state.history, { item: state.queue[state.index], decision: 'keep' }],
      };
    }
    case 'skip': {
      if (state.index >= state.queue.length) return state;
      return {
        ...state,
        index: state.index + 1,
        skipped: [...state.skipped, state.queue[state.index]],
        history: [...state.history, { item: state.queue[state.index], decision: 'skip' }],
      };
    }
    case 'undo': {
      const last = state.history[state.history.length - 1];
      if (!last || state.index === 0) return state;
      return {
        ...state,
        index: state.index - 1,
        history: state.history.slice(0, -1),
        kept: last.decision === 'keep' ? state.kept.slice(0, -1) : state.kept,
        skipped: last.decision === 'skip' ? state.skipped.slice(0, -1) : state.skipped,
      };
    }
    case 'setQueue':
      return createSwipeState(action.queue);
    case 'reset':
      return createSwipeState(state.queue);
    default:
      return state;
  }
}

// Tiny event emitter shared by account and social state modules.

/**
 * @returns {{ on: (fn: (payload?: any) => void) => () => void, emit: (payload?: any) => void }}
 */
export function createEmitter() {
  /** @type {Set<(payload?: any) => void>} */
  const listeners = new Set();
  return {
    on(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    emit(payload) {
      for (const fn of [...listeners]) {
        try {
          fn(payload);
        } catch (error) {
          console.error(error);
        }
      }
    },
  };
}

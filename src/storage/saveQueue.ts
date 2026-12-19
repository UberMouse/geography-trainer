// An ordered, retryable queue of writes: the session keeps going on in-memory progress while the
// queue saves each answer to storage one at a time. Plain TypeScript, no storage code.

export interface SaveQueueState {
  /** Entries pushed and not yet written, including the one being written. */
  unsaved: number;
  /** The oldest unsaved entry's write failed; nothing is attempted again until `retry()`. */
  failed: boolean;
}

export interface SaveQueue<T> {
  /** Adds an entry behind the unsaved ones; it is written in its turn (never while `failed`). */
  push(entry: T): void;
  /** Writes again from the first unsaved entry, stopping at the next failure. Resolves when idle. */
  retry(): Promise<void>;
  getState(): SaveQueueState;
  /**
   * Resolves once no write is running and either nothing is unsaved or the queue is `failed`, so
   * a failed queue never blocks a reader forever.
   */
  whenSettled(): Promise<void>;
  /** The unsaved entries in push order. */
  unsavedEntries(): readonly T[];
  /** Drops every unsaved entry and resets the state. Throws while a write is running. */
  discard(): void;
  /**
   * Puts `entries` back ahead of every unsaved entry except one being written, keeping their order; `failed` is
   * `failed || state.failed`. Writes again at once unless the queue is now failed.
   */
  restore(entries: readonly T[], failed: boolean): void;
  /** Calls `listener` after every state change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export function createSaveQueue<T>(write: (entry: T) => Promise<void>): SaveQueue<T> {
  const pending: T[] = [];
  const listeners = new Set<() => void>();
  let state: SaveQueueState = { unsaved: 0, failed: false };
  let running = false;
  let current: Promise<void> = Promise.resolve();

  function setState(next: SaveQueueState) {
    // A new object only on a real change, so `getState` suits useSyncExternalStore.
    if (next.unsaved === state.unsaved && next.failed === state.failed) return;
    state = next;
    for (const listener of [...listeners]) {
      // A throwing listener must never stop the queue.
      try {
        listener();
      } catch (error) {
        console.error('[save-queue] a listener threw', error);
      }
    }
  }

  // `running` is cleared synchronously at each exit, so a push or retry made right after (or from
  // a listener notified at) the exit always starts a new drain.
  async function drain() {
    while (pending.length > 0) {
      try {
        await write(pending[0] as T);
      } catch {
        running = false;
        setState({ unsaved: pending.length, failed: true });
        return;
      }
      pending.shift();
      // `failed` clears once the write that had failed succeeds, so a retry keeps the banner up.
      setState({ unsaved: pending.length, failed: false });
    }
    running = false;
  }

  function start(): Promise<void> {
    if (!running) {
      running = true;
      current = drain();
    }
    return current;
  }

  function settled(): Promise<void> {
    return running ? current.then(settled) : Promise.resolve();
  }

  return {
    push(entry) {
      pending.push(entry);
      setState({ unsaved: pending.length, failed: state.failed });
      if (!state.failed) void start();
    },
    retry() {
      if (running) return current;
      if (!state.failed) return Promise.resolve();
      return start();
    },
    getState: () => state,
    whenSettled: settled,
    unsavedEntries: () => [...pending],
    discard() {
      if (running) throw new Error('Cannot discard the save queue while a write is running');
      pending.length = 0;
      setState({ unsaved: 0, failed: false });
    },
    restore(entries, failed) {
      // Index 1 while a write is running: `drain` shifts the entry at index 0 when its write ends.
      pending.splice(running ? 1 : 0, 0, ...entries);
      setState({ unsaved: pending.length, failed: failed || state.failed });
      if (!state.failed) void start();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

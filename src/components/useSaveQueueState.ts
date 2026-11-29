import { useSyncExternalStore } from 'react';
import type { SaveQueue, SaveQueueState } from '../storage/saveQueue';

/** The save queue's state, re-rendering on every change. */
export function useSaveQueueState<T>(queue: SaveQueue<T>): SaveQueueState {
  return useSyncExternalStore(queue.subscribe, queue.getState, queue.getState);
}

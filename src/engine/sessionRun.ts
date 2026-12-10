// Runs a session over the queue `buildSession` produced, asking each question once (any answer at
// the item's rung holds it back for ANSWER_GAP_MS, so only a later session asks it again), and
// runs without a break until the queue is empty. Pure and immutable: every function returns a new run.

import type { SessionQuestion } from './session';

export interface SessionRun {
  /** Questions still to ask; the head is the current question. */
  readonly queue: readonly SessionQuestion[];
  /** Answers and skips in the whole session. */
  readonly answered: number;
  /** Graded answers (not skips) in the whole session. */
  readonly graded: number;
  /** Graded answers that were correct. */
  readonly correct: number;
  /** Answers and skips so far this session, per item id. */
  readonly asks: Readonly<Record<string, number>>;
  /** How many distinct items the session started with. */
  readonly itemTotal: number;
}

/** Items the session has finished with: started items no longer in the queue. Never goes down. */
export function itemsDone(run: SessionRun): number {
  return run.itemTotal - new Set(run.queue.map((q) => q.itemId)).size;
}

export interface RunAnswer {
  correct: boolean;
}

export function startRun(questions: readonly SessionQuestion[]): SessionRun {
  return {
    queue: [...questions],
    answered: 0,
    graded: 0,
    correct: 0,
    asks: {},
    itemTotal: new Set(questions.map((q) => q.itemId)).size,
  };
}

/** True while the queue is not empty; false is the session's end, and its summary. */
export function questionsRemain(run: SessionRun): boolean {
  return run.queue.length > 0;
}

/**
 * Records the answer to the current question (the head of the queue) and removes it. It is never
 * queued again, at any rating. Throws when the queue is empty.
 */
export function answerCurrent(run: SessionRun, answer: RunAnswer): SessionRun {
  const [current, ...queue] = run.queue;
  if (!current) throw new Error('No current question');
  return {
    queue,
    answered: run.answered + 1,
    graded: run.graded + 1,
    correct: run.correct + (answer.correct ? 1 : 0),
    asks: { ...run.asks, [current.itemId]: (run.asks[current.itemId] ?? 0) + 1 },
    itemTotal: run.itemTotal,
  };
}

/**
 * Drops the current question (the head of the queue). It counts towards
 * `answered` (so the next question remounts) and the item's asks, but not the graded or
 * correct counts: it was never graded. For an answer that could not be recorded. Throws when the
 * queue is empty.
 */
export function skipCurrent(run: SessionRun): SessionRun {
  const [current, ...queue] = run.queue;
  if (!current) throw new Error('No current question');
  return {
    queue,
    answered: run.answered + 1,
    graded: run.graded,
    correct: run.correct,
    asks: { ...run.asks, [current.itemId]: (run.asks[current.itemId] ?? 0) + 1 },
    itemTotal: run.itemTotal,
  };
}

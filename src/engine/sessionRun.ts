// Runs a session over the queue `buildSession` produced, asking each question once (a counted
// answer holds an item back for ANSWER_GAP_MS, so only a later session asks it again), and splits the
// session into rounds. Pure and immutable: every function returns a new run.

import type { Grade } from 'ts-fsrs';
import { SESSION_ROUND_SIZE } from './config';
import type { SessionQuestion } from './session';
import type { ItemProgress } from './srs';

export interface SessionRun {
  /** Questions still to ask; the head is the current question. */
  readonly queue: readonly SessionQuestion[];
  /** Answers and skips in the whole session. */
  readonly answered: number;
  /** Questions answered in the current round. */
  readonly answeredInRound: number;
  /** Correct answers in the current round. */
  readonly correctInRound: number;
  /** Answers and skips so far this session, per item id. */
  readonly asks: Readonly<Record<string, number>>;
  /** The round's most questions: min(SESSION_ROUND_SIZE, answeredInRound + queue.length). */
  readonly roundTotal: number;
  /** How many distinct items the session started with. */
  readonly itemTotal: number;
}

/** Items the session has finished with: started items no longer in the queue. Never goes down. */
export function itemsDone(run: SessionRun): number {
  return run.itemTotal - new Set(run.queue.map((q) => q.itemId)).size;
}

export interface RunAnswer {
  rating: Grade;
  correct: boolean;
  /** The item's progress after `applyAnswer` for this answer. */
  after: ItemProgress;
}

const roundTotalOf = (answeredInRound: number, queueLength: number): number =>
  Math.min(SESSION_ROUND_SIZE, answeredInRound + queueLength);

export function startRun(questions: readonly SessionQuestion[]): SessionRun {
  return {
    queue: [...questions],
    answered: 0,
    answeredInRound: 0,
    correctInRound: 0,
    asks: {},
    roundTotal: roundTotalOf(0, questions.length),
    itemTotal: new Set(questions.map((q) => q.itemId)).size,
  };
}

/** A round ends after SESSION_ROUND_SIZE answers or when the queue empties. */
export function roundEnded(run: SessionRun): boolean {
  return run.answeredInRound >= SESSION_ROUND_SIZE || run.queue.length === 0;
}

/** True when questions remain, so a finished round offers "Keep going". */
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
  const answeredInRound = run.answeredInRound + 1;
  return {
    queue,
    answered: run.answered + 1,
    answeredInRound,
    correctInRound: run.correctInRound + (answer.correct ? 1 : 0),
    asks: { ...run.asks, [current.itemId]: (run.asks[current.itemId] ?? 0) + 1 },
    roundTotal: roundTotalOf(answeredInRound, queue.length),
    itemTotal: run.itemTotal,
  };
}

/**
 * Drops the current question (the head of the queue). It counts towards
 * `answered` (so the next question remounts) and the item's asks, but not the round's answered or
 * correct counts: it was never graded. For an answer that could not be recorded. Throws when the
 * queue is empty.
 */
export function skipCurrent(run: SessionRun): SessionRun {
  const [current, ...queue] = run.queue;
  if (!current) throw new Error('No current question');
  return {
    queue,
    answered: run.answered + 1,
    answeredInRound: run.answeredInRound,
    correctInRound: run.correctInRound,
    asks: { ...run.asks, [current.itemId]: (run.asks[current.itemId] ?? 0) + 1 },
    roundTotal: roundTotalOf(run.answeredInRound, queue.length),
    itemTotal: run.itemTotal,
  };
}

/** "Keep going": the next round, with its counts at zero and the queue as it is. */
export function nextRound(run: SessionRun): SessionRun {
  return { ...run, answeredInRound: 0, correctInRound: 0, roundTotal: roundTotalOf(0, run.queue.length) };
}

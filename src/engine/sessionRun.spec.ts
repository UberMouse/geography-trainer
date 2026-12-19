import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import type { SessionQuestion } from './session';
import {
  answerCurrent,
  questionsRemain,
  skipCurrent,
  startRun,
  type SessionRun,
} from './sessionRun';
import type { Rung } from './srs';

type Grade = 1 | 2 | 3 | 4;

const q = (n: number, rung: Rung = 1): SessionQuestion => ({ itemId: `country:c${n}`, rung });
const queueOf = (count: number, rung: Rung = 1): SessionQuestion[] =>
  Array.from({ length: count }, (_, i) => q(i, rung));
const ids = (run: SessionRun) => run.queue.map((x) => x.itemId.replace('country:c', ''));

/** Answers the head of the queue with `rating`. */
function answer(run: SessionRun, rating: Grade): SessionRun {
  return answerCurrent(run, { correct: rating !== Rating.Again });
}

describe('sessionRun', () => {
  it('[SES-C04] starts with the whole queue and zero counts, and has no round fields', () => {
    const run = startRun(queueOf(5));
    expect(run).toMatchObject({ answered: 0, graded: 0, correct: 0, itemTotal: 5 });
    expect(run).not.toHaveProperty('roundTotal');
    expect(run).not.toHaveProperty('answeredInRound');
    expect(questionsRemain(startRun([]))).toBe(false);
  });

  it.each([
    [1, Rating.Again],
    [1, Rating.Good],
    [1, Rating.Easy],
    [2, Rating.Again],
    [2, Rating.Hard],
    [2, Rating.Good],
    [3, Rating.Again],
    [3, Rating.Good],
  ] as const)(
    '[SES-11, SES-C04] an item asked at L%i and answered %i is not asked again in the session',
    (rung, rating) => {
      const queue = [q(0, rung), ...Array.from({ length: 6 }, (_, i) => q(i + 1, 3))];
      let run = answer(startRun(queue), rating);
      expect(run).toMatchObject({ answered: 1, graded: 1, asks: { 'country:c0': 1 } });
      expect(run.correct).toBe(rating === Rating.Again ? 0 : 1);
      expect(ids(run)).toEqual(['1', '2', '3', '4', '5', '6']);
      // Nor later in the session.
      while (questionsRemain(run)) {
        expect(ids(run)).not.toContain('0');
        run = answer(run, Rating.Good);
      }
    },
  );

  it('[SES-11] ends the session when the only question left is missed', () => {
    const run = answer(startRun(queueOf(1)), Rating.Again);
    expect(run.queue).toEqual([]);
    expect(questionsRemain(run)).toBe(false);
  });

  it('[SES-13] does not stop after 20 answers: a 25-question session ends only when the queue empties', () => {
    let run = startRun(queueOf(25, 3));
    for (let i = 0; i < 20; i++) run = answer(run, Rating.Good);
    expect(questionsRemain(run)).toBe(true);
    expect(run).toMatchObject({ answered: 20, graded: 20, correct: 20 });
    expect(run.queue).toHaveLength(5);
    for (let i = 0; i < 4; i++) run = answer(run, Rating.Good);
    expect(questionsRemain(run)).toBe(true);
    run = answer(run, Rating.Again);
    expect(questionsRemain(run)).toBe(false);
    expect(run).toMatchObject({ answered: 25, graded: 25, correct: 24 });
  });

  it('[SES-13] ends the session when the queue empties, with nothing remaining', () => {
    let run = startRun([q(0, 3), q(1, 3), q(2, 3), q(3, 3), q(4, 3)]);
    run = answer(run, Rating.Good);
    run = answer(run, Rating.Again);
    for (let i = 0; i < 2; i++) run = answer(run, Rating.Good);
    expect(questionsRemain(run)).toBe(true);
    expect(run.queue).toHaveLength(1);
    run = answer(run, Rating.Hard);
    expect(questionsRemain(run)).toBe(false);
  });

  it('[SES-C04] does not mutate its inputs', () => {
    const queue = queueOf(5);
    const run = startRun(queue);
    const runSnapshot = JSON.stringify(run);
    answer(run, Rating.Good);
    expect(JSON.stringify(run)).toBe(runSnapshot);
    expect(queue).toEqual(queueOf(5));
  });

  describe('[SES-15, SES-C04] skipCurrent', () => {
    it('removes the head and leaves the graded and correct counts alone', () => {
      const run = startRun(queueOf(4));
      const next = skipCurrent(run);
      expect(ids(next)).toEqual(['1', '2', '3']);
      expect(next.answered).toBe(1);
      expect(next.graded).toBe(0);
      expect(next.correct).toBe(0);
      expect(next.asks).toEqual({ 'country:c0': 1 });
    });

    it('does not count skips as graded answers', () => {
      let run = startRun(queueOf(25));
      for (let i = 0; i < 20; i++) run = skipCurrent(run);
      expect(run).toMatchObject({ answered: 20, graded: 0, correct: 0 });
      expect(questionsRemain(run)).toBe(true);
    });

    it('does not mutate its input and throws on an empty queue', () => {
      const run = startRun(queueOf(3));
      const snapshot = JSON.stringify(run);
      skipCurrent(run);
      expect(JSON.stringify(run)).toBe(snapshot);
      expect(() => skipCurrent(startRun([]))).toThrow('No current question');
    });
  });
});

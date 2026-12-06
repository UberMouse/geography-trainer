import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { SESSION_ROUND_SIZE } from './config';
import type { SessionQuestion } from './session';
import {
  answerCurrent,
  nextRound,
  questionsRemain,
  roundEnded,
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
  it('[SES-C04] starts with the whole queue, zero counts and a total capped at the round size', () => {
    const run = startRun(queueOf(5));
    expect(run).toMatchObject({ answered: 0, answeredInRound: 0, correctInRound: 0, roundTotal: 5 });
    expect(startRun(queueOf(30)).roundTotal).toBe(SESSION_ROUND_SIZE);
    expect(roundEnded(startRun([]))).toBe(true);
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
  ] as const)('[SES-11, SES-C04] an item asked at L%i and answered %i is not asked again in the session', (rung, rating) => {
    const queue = [q(0, rung), ...Array.from({ length: 6 }, (_, i) => q(i + 1, 3))];
    let run = answer(startRun(queue), rating);
    expect(run).toMatchObject({ answered: 1, answeredInRound: 1, asks: { 'country:c0': 1 } });
    expect(run.correctInRound).toBe(rating === Rating.Again ? 0 : 1);
    expect(ids(run)).toEqual(['1', '2', '3', '4', '5', '6']);
    // Nor in a later round.
    run = nextRound(run);
    while (questionsRemain(run)) {
      expect(ids(run)).not.toContain('0');
      run = answer(run, Rating.Good);
    }
  });

  it('[SES-11] ends the last round when the only question left is missed', () => {
    const run = answer(startRun(queueOf(1)), Rating.Again);
    expect(run.queue).toEqual([]);
    expect(roundEnded(run)).toBe(true);
    expect(questionsRemain(run)).toBe(false);
  });

  it('[SES-13] ends a round after SESSION_ROUND_SIZE answers while questions remain, and keep going resets', () => {
    let run = startRun(queueOf(25, 3));
    for (let i = 0; i < SESSION_ROUND_SIZE; i++) {
      expect(roundEnded(run)).toBe(false);
      run = answer(run, Rating.Good);
    }
    expect(roundEnded(run)).toBe(true);
    expect(questionsRemain(run)).toBe(true);
    expect(run).toMatchObject({ answeredInRound: 20, correctInRound: 20, roundTotal: 20, answered: 20 });
    const next = nextRound(run);
    expect(next).toMatchObject({ answeredInRound: 0, correctInRound: 0, roundTotal: 5, answered: 20 });
    expect(roundEnded(next)).toBe(false);
    expect(next.queue).toEqual(run.queue);
  });

  it('[SES-13] ends a round when the queue empties, with nothing remaining', () => {
    let run = startRun([q(0, 3), q(1, 3), q(2, 3), q(3, 3), q(4, 3)]);
    run = answer(run, Rating.Good);
    expect(roundEnded(run)).toBe(false);
    run = answer(run, Rating.Again);
    for (let i = 0; i < 2; i++) run = answer(run, Rating.Good);
    expect(roundEnded(run)).toBe(false);
    expect(run.queue).toHaveLength(1);
    run = answer(run, Rating.Hard);
    expect(roundEnded(run)).toBe(true);
    expect(questionsRemain(run)).toBe(false);
  });

  it('[SES-C04] keeps the displayed total at the answers plus the questions left, capped at the round size', () => {
    const small = answer(startRun([q(0, 3), q(1, 3), q(2, 3), q(3, 3)]), Rating.Again);
    expect(small.roundTotal).toBe(4);
    expect(answer(startRun(queueOf(19)), Rating.Good).roundTotal).toBe(19);
    expect(answer(startRun(queueOf(40)), Rating.Good).roundTotal).toBe(20);
  });

  it('[SES-C04] does not mutate its inputs', () => {
    const queue = queueOf(5);
    const run = startRun(queue);
    const runSnapshot = JSON.stringify(run);
    const next = answer(run, Rating.Good);
    nextRound(next);
    expect(JSON.stringify(run)).toBe(runSnapshot);
    expect(queue).toEqual(queueOf(5));
  });

  describe('[SES-15, SES-C04] skipCurrent', () => {
    it('removes the head and leaves the round counts alone', () => {
      const run = startRun(queueOf(4));
      const next = skipCurrent(run);
      expect(ids(next)).toEqual(['1', '2', '3']);
      expect(next.answered).toBe(1);
      expect(next.answeredInRound).toBe(0);
      expect(next.correctInRound).toBe(0);
      expect(next.asks).toEqual({ 'country:c0': 1 });
      expect(next.roundTotal).toBe(3);
    });

    it('does not move the round towards SESSION_ROUND_SIZE', () => {
      let run = startRun(queueOf(SESSION_ROUND_SIZE + 5));
      for (let i = 0; i < SESSION_ROUND_SIZE; i++) run = skipCurrent(run);
      expect(run.answeredInRound).toBe(0);
      expect(roundEnded(run)).toBe(false);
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

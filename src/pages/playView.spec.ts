import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { FIVE_TAPS_ROUNDS, type FiveTapsRound } from '../engine/games';
import type { ExerciseResult } from '../exercises/types';
import {
  fiveTapsReducer,
  GAMES,
  initialFiveTaps,
  parseSeed,
  pointsSoFar,
  roundHeader,
  roundsPoints,
} from './playView';

const rounds: FiveTapsRound[] = FIVE_TAPS_ROUNDS.map((round, i) => ({ itemId: `place:p${i}`, ...round }));
const tap = (maptapScore: number): ExerciseResult => ({
  rating: Rating.Good,
  correct: true,
  timeMs: 1000,
  km: 10,
  maptapScore,
});

describe('[GAM-C04] the games listed', () => {
  it('lists Five Taps at /play/five-taps', () => {
    expect(GAMES.map(({ id, name, path }) => ({ id, name, path }))).toEqual([
      { id: 'five-taps', name: 'Five Taps', path: '/play/five-taps' },
    ]);
  });
});

describe('[GAM-C04, GAM-03] the round header', () => {
  it('names the round, its difficulty and multiplier', () => {
    const state = initialFiveTaps(rounds);
    expect(roundHeader(state)).toBe('Round 1 of 5 · easy · ×1');
    expect(roundHeader({ ...state, current: 2 })).toBe('Round 3 of 5 · medium · ×2');
    expect(roundHeader({ ...state, current: 4 })).toBe('Round 5 of 5 · hard · ×3');
  });
});

describe('[GAM-C04, GAM-04, GAM-05] the game reducer', () => {
  it('goes through five rounds, each answered then moved on from, scoring points times multiplier', () => {
    let state = initialFiveTaps(rounds);
    const scores = [100, 81, 81, 0, 100];
    scores.forEach((score, i) => {
      expect(state.current).toBe(i);
      state = fiveTapsReducer(state, { type: 'answered', result: tap(score) });
      expect(roundsPoints(state)[i]).toBe(score * rounds[i]!.multiplier);
      state = fiveTapsReducer(state, { type: 'next' });
    });
    expect(state.current).toBe(5);
    expect(roundsPoints(state)).toEqual([100, 81, 162, 0, 300]);
    expect(pointsSoFar(state)).toBe(643);
  });

  it('keeps the first answer of a round, and ignores Next before an answer', () => {
    const start = initialFiveTaps(rounds);
    expect(fiveTapsReducer(start, { type: 'next' })).toBe(start);
    const answered = fiveTapsReducer(start, { type: 'answered', result: tap(50) });
    expect(fiveTapsReducer(answered, { type: 'answered', result: tap(99) })).toBe(answered);
  });
});

describe('[GAM-C04] the dev seed', () => {
  it.each([
    ['?seed=0', 0],
    ['?seed=42', 42],
    ['?seed=4294967295', 4294967295],
    ['?seed=4294967296', null],
    ['?seed=-1', null],
    ['?seed=1.5', null],
    ['?seed=abc', null],
    ['', null],
  ])('%s is %s', (search, seed) => {
    expect(parseSeed(search)).toBe(seed);
  });
});

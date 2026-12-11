// Plain helpers for the Play pages, kept out of the components so they can be unit-tested (GAM-C04).

import { gameTotal, roundPoints, type FiveTapsRound } from '../engine/games';
import type { ExerciseResult } from '../exercises/types';

/** The games the Play page lists. */
export const GAMES = [
  {
    id: 'five-taps',
    name: 'Five Taps',
    blurb:
      'Five places, from easy to hard: press and hold where each is on the bare globe. The later rounds count double and triple, for up to 1000 points.',
    path: '/play/five-taps',
  },
] as const;

/** A game of Five Taps: its rounds, each answered round's result, and the round shown (5: the breakdown). */
export interface FiveTapsState {
  rounds: readonly FiveTapsRound[];
  results: readonly ExerciseResult[];
  current: number;
}

export type FiveTapsAction = { type: 'answered'; result: ExerciseResult } | { type: 'next' };

export const initialFiveTaps = (rounds: readonly FiveTapsRound[]): FiveTapsState => ({
  rounds,
  results: [],
  current: 0,
});

/** An answer is kept once per round, and Next moves on only after it. */
export function fiveTapsReducer(state: FiveTapsState, action: FiveTapsAction): FiveTapsState {
  switch (action.type) {
    case 'answered':
      if (state.results.length > state.current) return state;
      return { ...state, results: [...state.results, action.result] };
    case 'next':
      if (state.results.length <= state.current) return state;
      return { ...state, current: state.current + 1 };
  }
}

/** The points of each answered round: maptap's score times the round's multiplier. */
export function roundsPoints(state: FiveTapsState): number[] {
  return state.results.map((result, i) => roundPoints(result.maptapScore ?? 0, state.rounds[i]!.multiplier));
}

/** The points of the answered rounds so far. */
export const pointsSoFar = (state: FiveTapsState): number => gameTotal(roundsPoints(state));

/** "Round 3 of 5 · medium · ×2". */
export const roundHeader = (state: FiveTapsState): string => {
  const { difficulty, multiplier } = state.rounds[state.current]!;
  return `Round ${state.current + 1} of ${state.rounds.length} · ${difficulty} · ×${multiplier}`;
};

/**
 * `?seed=<n>` of a page's query string: an integer, 0 ≤ n < 2^32, else null. Dev builds use it to
 * fix the first game, for e2e.
 */
export function parseSeed(search: string): number | null {
  const text = new URLSearchParams(search).get('seed');
  if (text === null || !/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n < 2 ** 32 ? n : null;
}

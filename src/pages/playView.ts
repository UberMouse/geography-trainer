// Plain helpers for the Play pages, kept out of the components so they can be unit-tested (GAM-C04).

import { Rating } from 'ts-fsrs';
import { itemState, type Curriculum } from '../engine/curriculum';
import { gameTotal, roundPoints, type FiveTapsRound } from '../engine/games';
import { createProgress, flagNew, isIntroduced, type ItemProgress } from '../engine/srs';
import type { ExerciseResult } from '../exercises/types';
import type { AnswerEntry } from '../storage/repo';
import { childRows } from './drillView';
import { answerEntry } from './answers';

/** The games the Play page lists. */
export const GAMES = [
  {
    id: 'five-taps',
    name: 'Five Taps',
    blurb:
      'Five places, from easy to hard: press and hold where each is on the bare globe. The later rounds count double and triple, for up to 1000 points.',
    path: '/play/five-taps',
  },
  {
    id: 'hot-and-cold',
    name: 'Hot & Cold',
    blurb:
      "A country or territory is hidden. Type a guess and the globe colours it by how far its border is from the hidden one's: the hotter, the closer.",
    path: '/play/hot-and-cold',
  },
] as const;

/** What flagging a place did: a miss logged for review, or a move to the front of the new items. */
export type FlagKind = 'review' | 'new';

/**
 * A game of Five Taps: its rounds, each answered round's result, the round shown (5: the
 * breakdown), and the places flagged in the game, by what the flag did.
 */
export interface FiveTapsState {
  rounds: readonly FiveTapsRound[];
  results: readonly ExerciseResult[];
  current: number;
  flagged: Readonly<Record<string, FlagKind>>;
}

export type FiveTapsAction =
  | { type: 'answered'; result: ExerciseResult }
  | { type: 'next' }
  | { type: 'flagged'; itemId: string; kind: FlagKind };

export const initialFiveTaps = (rounds: readonly FiveTapsRound[]): FiveTapsState => ({
  rounds,
  results: [],
  current: 0,
  flagged: {},
});

/** An answer is kept once per round, Next moves on only after it, and a place is flagged once. */
export function fiveTapsReducer(state: FiveTapsState, action: FiveTapsAction): FiveTapsState {
  switch (action.type) {
    case 'answered':
      if (state.results.length > state.current) return state;
      return { ...state, results: [...state.results, action.result] };
    case 'next':
      if (state.results.length <= state.current) return state;
      return { ...state, current: state.current + 1 };
    case 'flagged':
      if (action.itemId in state.flagged) return state;
      return { ...state, flagged: { ...state.flagged, [action.itemId]: action.kind } };
  }
}

/** The points of each answered round: maptap's score times the round's multiplier. */
export function roundsPoints(state: FiveTapsState): number[] {
  return state.results.map((result, i) =>
    roundPoints(result.maptapScore ?? 0, state.rounds[i]!.multiplier),
  );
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

/**
 * A game's seed: uniform in [0, 2^32) from `random`, or the query string's `?seed=` when `useQuery`
 * (dev builds, a game's first load, for e2e). A retry or a new game draws afresh.
 */
export const gameSeed = (search: string, useQuery: boolean, random: () => number): number =>
  (useQuery ? parseSeed(search) : null) ?? Math.floor(random() * 2 ** 32);

export const FLAG_LABEL = "I didn't know it";
export const FLAGGED_LABEL = 'Flagged for study';
export const FLAG_REVIEW_TEXT = 'It comes back for review in 2 hours.';
export const FLAG_NEW_TEXT = "It's next among your new items.";

/** What flagging a round's place does (GAM-08): nothing while it is locked, else a miss or a move to the front of the new items. */
export type FlagStatus = { kind: 'locked'; reason: string } | { kind: FlagKind };

/**
 * A locked place gives what unlocks it, as its row on Progress says (SCR-C09); an introduced one is
 * flagged as a miss; any other as a new item. `names` maps item ids to display names.
 */
export function flagStatus(
  curriculum: Curriculum,
  progress: Record<string, ItemProgress>,
  itemId: string,
  names: ReadonlyMap<string, string>,
): FlagStatus {
  if (itemState(curriculum, progress, itemId) === 'locked') {
    const parent = curriculum.items.get(itemId)!.parent!;
    const row = childRows(curriculum, progress, parent, names).find((r) => r.itemId === itemId);
    return { kind: 'locked', reason: row?.unlockText ?? '' };
  }
  const own = progress[itemId];
  return own && isIntroduced(own) ? { kind: 'review' } : { kind: 'new' };
}

/**
 * The flag of an unlocked place (GRD-31, CUR-27): an introduced place gets Again at its current
 * rung, logged as a flag; any other goes to the front of the new items, with no answer.
 */
export function flagEntry(
  before: ItemProgress | undefined,
  itemId: string,
  round: Pick<ExerciseResult, 'timeMs' | 'km' | 'maptapScore'>,
  now: Date,
  tzOffsetMinutes: number,
): { after: ItemProgress; entry: AnswerEntry } {
  if (before && isIntroduced(before)) {
    const { after, entry } = answerEntry(
      before,
      { itemId, rung: before.rung },
      { ...round, rating: Rating.Again, correct: false },
      now,
      tzOffsetMinutes,
    );
    return { after, entry: { ...entry, answer: { ...entry.answer, flag: true } } };
  }
  const after = flagNew(before ?? createProgress(itemId, now), now);
  return { after, entry: { progress: after } };
}

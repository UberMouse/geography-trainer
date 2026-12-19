// The games: Five Taps' places and scoring (GAM-C01, GAM-C02) and Hot & Cold's hidden country
// (GAM-C06). Pure: randomness comes in as an Rng.

import type { Curriculum } from './curriculum';
import type { Rng } from './rng';

export type GameDifficulty = 'easy' | 'medium' | 'hard';

/** The maptap levels (a place item's `difficulty`) each game difficulty draws from. */
export const GAME_DIFFICULTY_LEVELS: Readonly<Record<GameDifficulty, readonly number[]>> = {
  easy: [1, 2],
  medium: [3],
  hard: [4, 5, 6, 7, 8],
};

/** A game's rounds in order: the difficulty of the place asked and the multiplier its score counts. */
export const FIVE_TAPS_ROUNDS: readonly {
  readonly difficulty: GameDifficulty;
  readonly multiplier: number;
}[] = [
  { difficulty: 'easy', multiplier: 1 },
  { difficulty: 'easy', multiplier: 1 },
  { difficulty: 'medium', multiplier: 2 },
  { difficulty: 'hard', multiplier: 3 },
  { difficulty: 'hard', multiplier: 3 },
];

/** The most a game can score: 100 times the sum of the multipliers. */
export const FIVE_TAPS_MAX_POINTS = 1000;

export interface FiveTapsRound {
  itemId: string;
  difficulty: GameDifficulty;
  multiplier: number;
}

/**
 * A game's five places: for each round the place items of its difficulty not yet drawn, in
 * curriculum order, one picked with a single `rng()` call. Reads no progress. Throws when a pool is empty.
 */
export function pickFiveTaps(curriculum: Curriculum, rng: Rng): FiveTapsRound[] {
  const places = [...curriculum.items.values()].filter((item) => item.tier === 'place');
  const drawn = new Set<string>();
  return FIVE_TAPS_ROUNDS.map(({ difficulty, multiplier }) => {
    const levels = GAME_DIFFICULTY_LEVELS[difficulty];
    const pool = places.filter((item) => levels.includes(item.difficulty) && !drawn.has(item.id));
    if (pool.length === 0) throw new Error(`No ${difficulty} place left to draw`);
    const item = pool[Math.floor(rng() * pool.length)]!;
    drawn.add(item.id);
    return { itemId: item.id, difficulty, multiplier };
  });
}

/** A round's points: its maptap score times its multiplier. */
export function roundPoints(score: number, multiplier: number): number {
  return score * multiplier;
}

/** A game's total: the sum of its rounds' points. */
export function gameTotal(points: readonly number[]): number {
  return points.reduce((sum, p) => sum + p, 0);
}

/** Hot & Cold's hidden country: one of `ids`, each as likely as any, from a single `rng()` call. Throws when `ids` is empty. */
export function pickHotColdTarget(ids: readonly string[], rng: Rng): string {
  if (ids.length === 0) throw new Error('No country to hide');
  return ids[Math.floor(rng() * ids.length)]!;
}

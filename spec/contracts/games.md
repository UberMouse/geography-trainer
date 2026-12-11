# Games contracts (GAM)

The game engine (`src/engine/games.ts`, pure: no React, DOM, storage or maps; randomness comes
in as an `Rng`), and the Play pages' helpers (`src/pages/playView.ts`).

### GAM-C01 Five Taps constants
Up: GAM-02, GAM-04, GAM-05

| Constant | Value | Lives in |
|---|---|---|
| `GAME_DIFFICULTY_LEVELS` | `easy`: levels 1–2; `medium`: 3; `hard`: 4–8 (a place item's `difficulty`, its maptap `level`, CUR-C03) | `src/engine/games.ts` |
| `FIVE_TAPS_ROUNDS` | `[{ easy, ×1 }, { easy, ×1 }, { medium, ×2 }, { hard, ×3 }, { hard, ×3 }]`, in round order | `src/engine/games.ts` |
| `FIVE_TAPS_MAX_POINTS` | 1000 (100 × the sum of the multipliers) | `src/engine/games.ts` |

A test pins `FIVE_TAPS_MAX_POINTS` to `100 ×` the sum of `FIVE_TAPS_ROUNDS`' multipliers, and checks that
each difficulty has, in the committed data, more place items than `FIVE_TAPS_ROUNDS` asks of it.

### GAM-C02 Drawing and scoring a game
Up: GAM-02, GAM-04, GAM-05

```ts
type GameDifficulty = 'easy' | 'medium' | 'hard';
interface FiveTapsRound { itemId: string; difficulty: GameDifficulty; multiplier: number }
pickFiveTaps(curriculum: Curriculum, rng: Rng): FiveTapsRound[]
roundPoints(score: number, multiplier: number): number   // score × multiplier
gameTotal(points: readonly number[]): number             // their sum
```

- `pickFiveTaps`: for each of `FIVE_TAPS_ROUNDS` in order, the pool is the `tier: 'place'` items of
  `curriculum.items`, in `items` order, whose `difficulty` is in the round's levels and that
  are not already drawn. The round's item is `pool[Math.floor(rng() * pool.length)]`, one `rng()` call
  per round. It reads no progress, no lock state and no place-type filter. It throws an `Error` when
  a pool is empty.
- A round's score is the reveal's `maptapScore` (EXR-C02, GRD-C05).
- Pure and deterministic for a given `rng`.

### GAM-C03 The flag
Up: GAM-08, GRD-31, CUR-27

In `src/pages/playView.ts`:

```ts
type FlagStatus = { kind: 'locked'; reason: string } | { kind: 'review' } | { kind: 'new' };
flagStatus(curriculum, progress: Record<string, ItemProgress>, itemId: string, names: ReadonlyMap<string, string>): FlagStatus
flagEntry(before: ItemProgress | undefined, itemId: string, round: ExerciseResult, now: Date,
          tzOffsetMinutes: number): { after: ItemProgress; entry: AnswerEntry }
```

- `flagStatus`: `locked` when `itemState` (CUR-C07) is `locked`. Its `reason` is the `unlockText` of
  the item's row in `childRows(curriculum, progress, item.parent, names)` (SCR-C09). Otherwise it is
  `review` when the item's progress `isIntroduced` (GRD-C08), else `new`.
- `flagEntry` for an introduced item is `answerEntry(before, { itemId, rung: before.rung },
  { ...round, rating: Again, correct: false }, now, tzOffsetMinutes)` (SES-C06), with
  `entry.answer.flag = true`. So it uses `applyAnswer`'s Again at the item's current rung, with the
  round's `timeMs`, `km` and `maptapScore`. For an item not introduced it is
  `after = flagNew(before ?? createProgress(itemId, now), now)` (GRD-C08) and `entry = { progress: after }`, with no
  answer. The page calls it only when `flagStatus` is not `locked`, pushes `entry` onto
  `progressStore.answers` (STO-C07), and keeps `after` in its own progress map.

| Wording (paraphrase allowed in the spec, exact in code) | Value |
|---|---|
| `FLAG_LABEL` | `I didn't know it` |
| `FLAGGED_LABEL` | `Flagged for study` |
| `FLAG_REVIEW_TEXT` | `It comes back for review in 2 hours.` |
| `FLAG_NEW_TEXT` | `It's next among your new items.` |
| locked | the button disabled, with `Locked: <reason>` beside it |

### GAM-C04 The Play pages
Up: GAM-01, GAM-03, GAM-04, GAM-05, GAM-06, GAM-09

- `GAMES` (`src/pages/playView.ts`): `[{ id: 'five-taps', name: 'Five Taps', blurb, path: '/play/five-taps' }]`.
  `src/pages/Play.tsx` (`/play`) has the heading `Play`, sets the title `Play`, and shows one card per game with a
  link to its `path`. It sets nothing on the globe.
- `src/pages/FiveTaps.tsx` (`/play/five-taps`) has the heading and title `Five Taps`. Each game loads with
  `useLoaded('five-taps#<game number>', …)`:
  1. `loadWorldData()`, so each game reads progress afresh, flags included.
  2. `pickFiveTaps(curriculum, mulberry32(seed))`.
  3. The regions of `countriesNeedingRegions(curriculum, ids)` (SES-C07).
  4. The five `buildExerciseItem`s.

  A failed load shows `WORLD_LOAD_FAILURE` with Retry, and a retry draws again. `seed` is uniform in
  `[0, 2^32)` per game. In dev builds only, `?seed=<n>` (an integer, `0 ≤ n < 2^32`) fixes the first
  game's seed, for e2e.
- The game lives only in React state (`fiveTapsReducer` in `playView.ts`: the rounds, each round's
  `ExerciseResult`, the current round 0–4 or 5 for the breakdown, and the flags given). It is never
  written to `sessionStorage`, `localStorage` or IndexedDB.
- Each round is a `QuestionFrame` with `testId="game-question"`, rung 3, `position` = the round
  index, `opening` true and `verdict={false}`, so the round's reveal has no verdict line (GAM-04).
  The game's runner is keyed by game number, so Play again remounts
  everything. The reveal's `note` holds the points line (`<score> × <multiplier> = <points>`, the
  total so far) and the flag control.
- The header reads `Round <n> of 5 · <difficulty> · ×<multiplier>`, with a link to `/play` beside it.
  The breakdown's heading names the total out of `FIVE_TAPS_MAX_POINTS`. Its rows are
  `data-testid="game-round"`, and a Play again button follows them.
- `QuestionFrame` (`src/pages/QuestionFrame.tsx`) takes `opening?: boolean`, defaulting to `position === 0`,
  and `verdict?: boolean`, defaulting to true, which it passes through to `Exercise` (EXR-C07).

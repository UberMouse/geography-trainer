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
flagEntry(before: ItemProgress | undefined, itemId: string, round: Pick<ExerciseResult, 'timeMs' | 'km' | 'maptapScore'>,
          now: Date, tzOffsetMinutes: number): { after: ItemProgress; entry: AnswerEntry }
```

- `flagStatus`: `locked` when `itemState` (CUR-C07) is `locked`. Its `reason` is the `unlockText` of
  the item's row in `childRows(curriculum, progress, item.parent, names)` (SCR-C09). Otherwise it is
  `review` when the item's progress `isIntroduced` (GRD-C08), else `new`. A country item is never
  `locked` (its `parent` is null, CUR-C07), so a country's status is `review` or `new`.
- `flagEntry` for an introduced item is `answerEntry(before, { itemId, rung: before.rung },
  { ...round, rating: Again, correct: false }, now, tzOffsetMinutes)` (SES-C06), with
  `entry.answer.flag = true`. So it uses `applyAnswer`'s Again at the item's current rung, with the
  round's `timeMs`, `km` and `maptapScore`. Hot & Cold passes `{ timeMs: 0 }`: its answer has `timeMs` 0
  and no `km` or `maptapScore`. For an item not introduced it is
  `after = flagNew(before ?? createProgress(itemId, now), now)` (GRD-C08) and `entry = { progress: after }`, with no
  answer. The page calls it only when `flagStatus` is not `locked`, pushes `entry` onto
  `progressStore.answers` (STO-C07), and keeps `after` in its own progress map.
- `FlagControl` (`src/pages/FlagControl.tsx`) is the control both games render.

| Wording (paraphrase allowed in the spec, exact in code) | Value |
|---|---|
| `FLAG_LABEL` | `I didn't know it` |
| `FLAGGED_LABEL` | `Flagged for study` |
| `FLAG_REVIEW_TEXT` | `It comes back for review in 2 hours.` |
| `FLAG_NEW_TEXT` | `It's next among your new items.` |
| locked | the button disabled, with `Locked: <reason>` beside it |

### GAM-C04 The Play pages
Up: GAM-01, GAM-03, GAM-04, GAM-05, GAM-06, GAM-09

- `GAMES` (`src/pages/playView.ts`): `[{ id: 'five-taps', name: 'Five Taps', blurb, path: '/play/five-taps' },
  { id: 'hot-and-cold', name: 'Hot & Cold', blurb, path: '/play/hot-and-cold' }]`, in that order. Hot & Cold's blurb is
  `A country or territory is hidden. Type a guess and the globe colours it by how far its border is from the hidden one's: the hotter, the closer.`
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
  The breakdown's heading names the total out of `FIVE_TAPS_MAX_POINTS`. It is an `EndHeading` (below). Its rows are
  `data-testid="game-round"`, and a Play again button follows them.
- `QuestionFrame` (`src/pages/QuestionFrame.tsx`) takes `opening?: boolean`, defaulting to `position === 0`,
  `verdict?: boolean`, defaulting to true, and `revealCountries?: CountryFeature[]`, which it passes through
  to `Exercise` (EXR-C07). Five Taps passes `revealCountries` = the loaded `countries.features`, the same
  array for every round of a game (GAM-04); study and placement pass none.

### GAM-C05 Hot & Cold constants
Up: GAM-12, GAM-13, GAM-15

| Constant | Value | Lives in |
|---|---|---|
| `HOT_COLD_BANDS` | `[{ below: 250, colour: '#e31a1c' }, { below: 1000, colour: '#fc4e2a' }, { below: 2500, colour: '#fd8d3c' }, { below: 5000, colour: '#feb24c' }, { below: 10000, colour: '#fed976' }, { below: Infinity, colour: '#ffffb2' }]`, km, for a distance above 0 (ColorBrewer YlOrRd, 7 classes) | `src/pages/hotColdView.ts` |
| `HOT_COLD_TOUCHING` | `#b10026`, a distance of 0 | `src/pages/hotColdView.ts` |
| `HOT_COLD_TARGET` | `#22b8cf`, the hidden country once the game ends | `src/pages/hotColdView.ts` |
| `HOT_COLD_TOUCH_KM` | 1 km: a border distance below it is 0 | `src/pages/hotColdView.ts` |
| `HOT_COLD_FILL_OPACITY` | 0.8 | `src/pages/hotColdView.ts` |
| `HOT_COLD_VIEW_KM` | 4000 km: a guess's camera is `{ kind: 'span', at: answerPoint(f), km: max(HOT_COLD_VIEW_KM, 1.5 × featureSpanKm(f)) }` | `src/pages/hotColdView.ts` |
| `HOT_COLD_DOT_SPAN_KM` | 100 km: a drawn country that is `pointOnly` or whose `featureSpanKm` is below it also has a dot at its `answerPoint` | `src/pages/hotColdView.ts` |

`hotColdColour(km)` is `HOT_COLD_TOUCHING` at 0, else the first band whose `below` is above `km`.
The legend's `HOT_COLD_TOUCHING` segment is labelled `touching` under it, and the others' labels are `250`, `1,000`, `2,500`, `5,000`, `10,000 km` at the band boundaries,
captioned `Border to border, from the hidden country`, and a `HOT_COLD_TARGET` swatch reads
`The hidden country`. A test pins each band's edges, both sides.

### GAM-C06 Drawing the hidden country
Up: GAM-10

```ts
pickHotColdTarget(ids: readonly string[], rng: Rng): string   // ids[Math.floor(rng() * ids.length)]
```

In `src/engine/games.ts`; one `rng()` call; throws an `Error` when `ids` is empty. The page passes the
item ids of `matchableCountries(countries)` (EXR-C10), in the data's order: every country and territory (the count is DAT-C20's). A test checks
the committed data has that many and that seed 24 hides `country:germany`.

### GAM-C07 A game of Hot & Cold
Up: GAM-11, GAM-12, GAM-14, GAM-16, GAM-17

In `src/pages/hotColdView.ts`:

```ts
interface HotColdGuess { id: string; km: number }
interface HotColdState { targetId: string; guesses: readonly HotColdGuess[]; over: null | 'won' | 'gaveUp';
                         flagged: Readonly<Record<string, FlagKind>> }
type HotColdAction = { type: 'guessed'; id: string; km: number } | { type: 'gaveUp' }
                   | { type: 'flagged'; itemId: string; kind: FlagKind };
hotColdReducer(state, action): HotColdState
byDistance(state): HotColdGuess[]          // km ascending, then guess order
hotColdKmText(km): string                  // 'touching' at 0, else `${Math.round(km).toLocaleString('en')} km`
guessKm(targetId, target, id, guess): number   // 0 when id === targetId, else borderDistanceKm (GLB-C21), 0 below HOT_COLD_TOUCH_KM
```

- `guessed` is ignored once `over` is set or when `id` is already guessed; it appends, and sets
  `over: 'won'` when `id === targetId`. `gaveUp` is ignored once `over` is set. `flagged` is ignored
  unless `over` is set, or when the item is already flagged.
- The page computes `km` before dispatching; the reducer never measures.
- The game lives only in React state, never in `sessionStorage`, `localStorage` or IndexedDB.

Also in `src/pages/hotColdView.ts`, the page's pure rules for which country the globe names (GAM-C08):

```ts
countsAs(state, id: string | null): id is string                       // a guess, or once over the target
shownCountry(state, rowHovered, globeHovered, selected): string | null  // hovered ?? selected, each only if it counts
hotColdMarkerText(state, id, nameOf): string                            // `<name> · <km text>`, or `<name> · the hidden country`
```

`state` is the `targetId`, `guesses` and `over` of a `HotColdState`; `hovered` is `rowHovered`
when it counts, else `globeHovered`; `shownCountry` is `hovered` when it counts, else `selected`
when it counts, else `null`.

### GAM-C08 The Hot & Cold page
Up: GAM-10, GAM-11, GAM-13, GAM-14, GAM-15, GAM-16, GAM-17, GAM-18

`src/pages/HotCold.tsx` (`/play/hot-and-cold`) has the heading and title `Hot & Cold`. Each game loads with
`useLoaded('hot-and-cold#<game number>', …)`: `loadWorldData()`, then `pickHotColdTarget` with
`mulberry32(seed)`, the seed as in GAM-C04 (`?seed=` in dev builds, the first game's first load
only). A failed load shows `WORLD_LOAD_FAILURE` with Retry, which draws again. The runner is keyed by
game number. In dev builds the game's container has `data-target` = the hidden item id.

The globe: `useGlobe({ mode, markers, onHover, onSelect })` with a progress mode (GLB-C09) whose
`features` are every country's and territory's features (as the Progress page's countries view passes them), so
`gt-progress-borders` draws every border; `fills` hold the guesses' colours from `hotColdColour` and,
once over, the target's `HOT_COLD_TARGET`. `onHover` and `onSelect` may report an unguessed country's
id: the page shows nothing for it (GAM-15). Names are display names (`countryDisplayName`), as in the
list, the line after a guess, the marker and the end; `fillOpacity` `HOT_COLD_FILL_OPACITY`; `dots` one per
filled country that GAM-C05 says gets one, its `id` the country's feature id (as the Progress page's dots are, so `onHover` and `onSelect` report a dot and a feature alike by feature id) and its `colour` the country's fill.

The page keeps two ids, each kept only when it is a guess or, once over, the target (any other id
counts as none):
- `hovered`: the list row the pointer rests on or that has focus, which clears when the pointer
  leaves the row or the row loses focus (or the rows go, at the end); else the last `onHover` id.
- `selected`: set by a counted guess (that guess), `onSelect` (`null` or an unguessed id clears
  it), a pressed row, and the end (the target).

The shown country is `hovered ?? selected`. `emphasis` is it, and there is one name marker at most, on it,
at `answerPoint`, text `<name> · <hotColdKmText(km)>`, or `<name> · the hidden country` for the target.
The camera goes to `{ kind: 'world' }` on load, and per GAM-C05 to a country when a guess of it is
counted, when its row is pressed, and to the target at the end. Pointing, tapping and the rows work
the same after the end.

The field and the `Did you mean` list are the name card's (EXR-C11), the one `CountryNameForm`
(`src/exercises/CountryNameForm.tsx`): `autoComplete="off"`, `autoCorrect="off"`,
`autoCapitalize="words"`, `spellCheck={false}`, `enterKeyHint="go"`, scrolled into view when focused.
The field is labelled `Country or territory`; the submit button `Guess`, beside it `Give up`. Rows are
`data-testid="hot-cold-guess"`; the latest row has `data-latest`. The end's rows are
`data-testid="hot-cold-end-row"`: the hidden country's first (its colour, name and `the hidden country`), then
every other guess in `byDistance` order (colour, name, distance), the hidden country never twice; each
has a `FlagControl`; `Play again` follows. The heading is an `EndHeading` (below).

A game's end heading is `EndHeading` (`src/components/EndHeading.tsx`), a level-2 `Title` that takes focus when
the game ends (`useFocusOnChange`'s `endRef`, `tabIndex={-1}`) and, like the session summary's and the
placement summary's heading, shows no focus outline: the `session-summary` class.

| Wording | Value |
|---|---|
| header | `Guesses: <n>`, with a link `Back to Play` to `/play` |
| no match | `No country or territory is called that.` |
| repeat | `You already guessed <name>.` |
| did you mean | `Did you mean:` and a button per country |
| after a guess | `<name>: <dist>.`; from the second, followed by ` As close as <best name> (<dist>).` when its `hotColdKmText` is the closest earlier guess's, else ` Closer than any guess before.` or ` Not as close as <best name> (<dist>).` |
| win heading | `Found in <n> guesses` (`1 guess`) |
| give-up heading | `It was <name>` |

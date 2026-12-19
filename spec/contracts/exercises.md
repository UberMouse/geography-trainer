# Exercises: contracts (EXR)

The modules under `src/exercises/` and the camera distances they use. Everything here except the
React components is pure: given the same item, rung, tap and seed it returns the same data, and it
fetches nothing.

### EXR-C01 `buildExerciseItem` and `ExerciseItem`
Up: EXR-02, EXR-03, EXR-12, EXR-20, EXR-21, EXR-22, EXR-24

`buildExerciseItem(itemId: string, data: ExerciseData): ExerciseItem` in `src/exercises/item.ts`.
`ExerciseData` is `{ countries: CountriesData; places: Place[]; regions?: RegionsData }`, where
`regions` is the item's country's, when it has them. It throws for every case in EXR-22.

| Field | Type | Holds |
|---|---|---|
| `id` | string | the namespaced item id: `country:<id>`, `region:<country>.<id>` or `place:<id>` |
| `tier` | `'country' \| 'region' \| 'place'` | from the id's prefix |
| `name` | string | the feature's or place's name |
| `label` | string | what a tap prompt and a wrong verdict call it (EXR-24): `name` for a country or place, `<region name>, <country name>` for a region |
| `countryName` | string | the owning country's name (the country's own for a country) |
| `countryId` | string | the owning country's namespaced id (`country:<id>`) |
| `target` | `TapTarget` | `{ feature, answer, alsoInside? }` for a country or region (`answer` is `answerPoint(feature)`; `alsoInside` lists same-named sibling regions, only when there are any), `{ point }` for a place |
| `candidates` | `Candidate[]` | the wrong-option pool (GRD-25), from `countryCandidates`, `regionCandidates` or `placeCandidates` in `src/engine/distractors.ts`; may be empty for a region |
| `frame` | `AreaFeature` | the owning country's main part (`mainPart`) |
| `outsideFrame` | boolean | `!frameTest(frame)(answer point)`; always false for a country |
| `highlightMode` | `GlobeMode` | L1's: `highlight` with target `{kind:'country', feature, countries}`, `{kind:'region', feature, country, regions}` or `{kind:'place', place, country, regions?}` (`regions` undefined for a country without a regions tier) |
| `bordersMode` | `GlobeMode` | L2's: `{kind:'countryBorders', countries}` for a country, else `{kind:'regionBorders', country, regions?}` |
| `bareMode` | `GlobeMode` | L3's: `{kind:'regionBorders', country}` (no `regions`, so the country's outline alone) for a region, else `{kind:'bare'}`, the same object for every item |
| `pointOnly` | boolean | the country (or the place's country) has `pointOnly: true`; always false for a region |

`distinctCandidates` is re-exported from `src/engine/distractors.ts`.

### EXR-C02 `ExerciseResult`, `choiceResult` and `tapResult`
Up: EXR-18, EXR-19

What an answered question reports to the page, which hands it to the scheduler. In
`src/exercises/types.ts` and `src/exercises/result.ts`.

| Field | Type | Holds |
|---|---|---|
| `rating` | `Grade` (ts-fsrs) | Again, Hard, Good or Easy |
| `correct` | boolean | a choice: the item was chosen; a tap: `isPass(rating)` (Good or Easy) |
| `timeMs` | number | from the question's first render to the answer, ≥ 0 |
| `km` | number? | taps only: `kmFromAnswer` for a place, `kmOutsideBorder` (0 inside) for a country or region, from `measureTap` |
| `maptapScore` | number? | taps only: `maptapScore(kmFromAnswer, inside)` |

- `choiceResult(item, chosenId, timeMs)`: `rating` is `gradeMultipleChoice(chosenId === item.id, timeMs)`; no `km` or `maptapScore`.
- `tapResult(item, tap: LngLat, timeMs)`: `rating` is `gradeTap({ tier, ...measureTap(item.target, tap) })`.

### EXR-C03 The question's globe, as data
Up: EXR-01, EXR-02, EXR-08, EXR-09, EXR-10, EXR-15, EXR-16, EXR-24, GAM-04

Pure functions in `src/exercises/questionGlobe.ts`; `useQuestionGlobe` hands their output to the
shared globe (`useGlobe`, `moveCamera` in `src/maps/globeContext.ts`).

| Function | Returns |
|---|---|
| `questionMode(item, rung)` | `item.highlightMode` (L1), `item.bordersMode` (L2), or `item.bareMode` (L3), the same object every call so the globe does not redraw |
| `questionCamera(item, rung, opening = false)` | a `CameraMove`, per EXR-09 and EXR-10: `fit` (a feature), `span` (the neighbourhood of a point, or an area in its surroundings, EXR-C06), `world` (optionally `at`), or `zoomOut` (`km` `CONTINENT_VIEW_KM`). `zoomOut` is for an open-view question (a country at L2 or L3, or a place at L3) that does not open a page; one that does gets `world` with no `at`. A region at L3 gets exactly its L2 move, `opening` or not |
| `questionReveal(item, tap?)` | `{ target: {kind:'area', feature} \| {kind:'point', at}, tap?: { at: tap, answer: targetPoint(target) } }` |
| `revealCamera(item, tap)` | `pair` (`a: tap`, `b: answer`, `feature` for an area target), or `world` centred on the midpoint or the answer, per EXR-16 |
| `questionMarkers(item, answered)` | unanswered: `[]`; answered: `[{kind:'name', at: targetPoint(target), text: item.name}]` (the name, not the label) |

- The question's camera move runs once, as the question mounts.
- The reveal's camera move runs once, when a held tap is revealed, and starts at the first moment
  when both hold:
  - no pointer is down (the press that answered has been released, or none was down);
  - the globe is not being moved by the learner: a drag made after the hold has ended counts,
    glide included, even one the globe has yet to draw.
- A press or drag that comes while the reveal waits makes it wait again. A flight started under a
  held pointer or a drag is cut short.
- A choice reveals no tap, so it moves nothing.

`useQuestionGlobe` hands the globe the page's `onTap` and `onHold` only while the question is unanswered. With `revealCountries`
(EXR-C07), once answered the globe's mode is `{ kind: 'countryBorders', countries: revealCountries }`,
the same object for the same array, instead of `questionMode(item, rung)`; until then, and without it,
the mode is `questionMode`'s.

### EXR-C04 `buildChoices`
Up: EXR-04

`buildChoices(item: ExerciseItem, rng: Rng): Choice[]` in `src/exercises/options.ts`, `Choice` being
`{ id, name }`. It picks up to `DISTRACTORS` (GRD-C10)
wrong options from `item.candidates` near the target point with `pickDistractors`, then shuffles
them with the item using `multipleChoice`, both from `rng`. The exercise seeds `rng` with
`mulberry32(seed)`, so one seed gives one set of options in one order.

### EXR-C05 The reveal's wording
Up: EXR-13, EXR-14, GAM-04

In `src/exercises/result.ts`.

`verdictText({ correct, rating })` returns `{ text, tone }`:

| correct | rating | text (paraphrased) | tone |
|---|---|---|---|
| true | Easy | correct, spot on | `right` |
| true | Hard | correct, slow | `right` |
| true | Good | correct | `right` |
| false | Hard | incorrect, near miss | `near` |
| false | Again | incorrect | `wrong` |

`Reveal.tsx` colours the tones green (`right`), yellow (`near`) and red (`wrong`). It takes
`verdict?: boolean`, default true; false leaves out the verdict line (GAM-04), and the distance,
maptap's score and the rest of the reveal stay. Given `revealCountries` (EXR-C07), a tap's reveal
adds, in its status region on its own line after the distance and score, `tapCountryText(revealCountries, at)`:
`Your tap: <name>`, the `properties.name` (the display name, as loaded) of the country whose id
`featureAt(revealCountries, at)` returns (the first feature whose polygons hold the held point, GLB-C11),
or `Your tap: in the sea` when none does. `tapCountryText` lives in
`src/exercises/result.ts`.

`formatKm(km)` rounds to one decimal first; under 10 it shows that one decimal, else whole km
with `en` thousands separators. `distanceText(tier, km)` is `<formatKm> km away` for a place, and
for a country or region "inside the border" at exactly 0, else `<formatKm> km outside the border`.

`RATING_LABEL` names each `Grade` for the playground: Again, Hard, Good, Easy.

### EXR-C06 Camera distances
Up: EXR-09, EXR-10, EXR-16

| Constant | Value | Lives in | Is |
|---|---|---|---|
| `REVEAL_WORLD_KM` | 5,000 km | `src/exercises/questionGlobe.ts` | beyond this tap-to-answer distance the reveal shows the whole globe instead of framing both |
| `REVEAL_FAR_SIDE_KM` | 9,000 km | `src/exercises/questionGlobe.ts` | beyond this the whole globe centres on the answer point, not halfway |
| `L1_CONTEXT_SCALE` | 2.5 | `src/exercises/questionGlobe.ts` | an L1 area's view is this many times its main part's span, so the main part takes about 2/5 of the shorter side |
| `REGION_CONTEXT_MIN_KM` | 300 km | `src/exercises/questionGlobe.ts` | the narrowest view an L1 region gets; an L1 country's is `NEIGHBOURHOOD_VIEW_KM` |
| `L1_CONTEXT_MAX_SCALE` | 10 | `src/exercises/questionGlobe.ts` | an L1 area's view is never more than this many times its main part's span, so a tiny one (Monaco, a city district) still takes about a tenth of the shorter side |
| `CONTINENT_VIEW_KM` | 7,500 km | `src/exercises/questionGlobe.ts` | the continent view (EXR-09): an open-view question (EXR-10) eases out to about this many km across the globe's shorter side, around the centre it finds, when it shows less |

A question's `span` move shows `NEIGHBOURHOOD_VIEW_KM` (GLB-C13) around a place or a point-only
country. An L1 country or region with an area (its `target.feature`) gets
`{ kind: 'span', at: boundsCentre(featureBounds(feature)), km }` with
`km = max(L1_CONTEXT_SCALE · s, min(floor, L1_CONTEXT_MAX_SCALE · s))`, `s` being
`featureSpanKm(feature)` and the floor `NEIGHBOURHOOD_VIEW_KM` for a country and
`REGION_CONTEXT_MIN_KM` for a region. A `km` wider than
the globe can show ends at the whole sphere, since the globe's zoom never goes below its fitted
minimum (GLB-C14). Both reveal limits compare `distanceKm(tap, answer point)` with `>`, so a distance equal to the
limit is the nearer case.

### EXR-C07 The `Exercise` component
Up: EXR-06, EXR-07, EXR-10, EXR-17, EXR-18, GAM-03, GAM-04

`src/exercises/Exercise.tsx` (default export) takes `ExerciseProps` (`src/exercises/types.ts`) plus
`note?: ReactNode`:

| Prop | Is |
|---|---|
| `item: ExerciseItem` | what is asked |
| `rung: 1 \| 2 \| 3` | L1 renders `HighlightExercise`, L2 and L3 `TapExercise`; a name question renders `NameExercise` instead (EXR-C12) |
| `seed: number` | seeds the options (`mulberry32(seed)`); a number, so React's double-run initialiser picks the same options |
| `onAnswer(result)` | called exactly once per question, when it is answered |
| `onNext()` | called when the learner presses Next after the reveal, or Space or Enter (below) |
| `opening?: boolean` | an L3 country or place then starts from the whole world (an L3 region makes its own move, EXR-10): a page's first question, and every Five Taps round (GAM-03) |
| `verdict?: boolean` | passed to the reveal (EXR-C05): default true; false leaves out its verdict line, as in a game round (GAM-04) |
| `revealCountries?: CountryFeature[]` | L2 and L3 only: once a tap is answered, the globe draws every one of their borders (EXR-C03) and the reveal names the tap's country (EXR-C05), as in a game round (GAM-04); without it the reveal is as before |
| `note?` | a line shown above Next once answered |

It remounts (a fresh timer, no pin, no reveal, the question's camera move) when `item.id` or
`rung` changes. The same item at the same rung again does not, so the caller keys each new
question (a session keys by question index). The timer starts at the first render's commit
(`performance.now()`).

While answered, the reveal listens to `keydown` on `document`. A `' '` or `'Enter'` key calls
latest `onNext()` once and prevents the key's default (Space would scroll), unless `event.repeat` is
true, Ctrl, Alt or Meta is held, or `event.target` is inside a `button`, `a[href]`, `input`,
`textarea`, `select` or `[contenteditable]` element, which keep the key for themselves (on the
Next button itself, that is Next). The listener goes with the reveal, so an unanswered question
ignores both keys.

### EXR-C08 A country's name in running text
Up: EXR-03

`countryInText(countryId: string, name: string): string` in `src/exercises/item.ts` is how the L1
region prompt names the country after "of": `the <name>` when the country's namespaced id is in
`COUNTRIES_WITH_THE`, else `<name>`. A label (`Texas, United States`) never takes the article.

| Constant | Value | Lives in |
|---|---|---|
| `COUNTRIES_WITH_THE` | `country:democratic-republic-of-the-congo`, `country:netherlands`, `country:philippines`, `country:united-states` | `src/exercises/item.ts` |

The value is the regions-tier countries (`hasRegions`) whose name takes "the" in English prose.

### EXR-C09 `TapExercise`
Up: EXR-07, EXR-08

`src/exercises/TapExercise.tsx` (L2 and L3) has the prompt, the hint and the reveal, and no
button of its own. It hands the globe (through `useQuestionGlobe`, EXR-C03):

- `onHold(at)`: answers with `tapResult(item, at, timeMs)` (EXR-C02);
- `onTap()`: shows the hint, `HOLD_HINT`, under the prompt until the question is answered.

| Constant | Value | Lives in |
|---|---|---|
| `HOLD_HINT` | `Press and hold on the globe to answer.` | `src/exercises/holdHint.ts` (a plain module, so the e2e specs can import it without React) |

### EXR-C10 `matchCountryName`
Up: EXR-26, EXR-28

`matchCountryName(text: string, countries: readonly { id: string; name: string }[]): NameMatch` in
`src/engine/countryNames.ts` (pure; `countries` are the loaded `Country`s, `name` their display
name, STO-C10):

```ts
type NameMatch =
  | { kind: 'empty' }                             // nothing but spaces
  | { kind: 'exact'; countryId: string }
  | { kind: 'suggest'; countryIds: string[] }     // 1..MATCH_MAX_SUGGESTIONS, sorted by name
  | { kind: 'none' };
```

`normalizeName(s)`: NFD, combining marks removed, lower case; `&` becomes ` and `; apostrophes
(`'`, `’`, `ʼ`) are removed, so "Côte d'Ivoire" and "cote divoire" are one form; every other
character that is not a letter, a digit or a space becomes a space; spaces collapsed and trimmed; a leading
`the ` dropped; a word `st` becomes `saint`.

A country's *forms* are the normalized `name`; the normalized `name` with a trailing bracketed part
(` (…)`) removed; and the normalized entries of `COUNTRY_ALIASES[id]`. The text is matched in this
order, the first step that applies deciding the result:

1. If its normalized form is a key of `SHARED_NAMES` (normalized), it is never exact: its
   countries are `suggest`ed, by `name`.
2. Otherwise, if its normalized form equals one form of exactly one country, the result is `exact`.
3. Otherwise, with `n` the normalized text's length, the allowed edits are 0 when `n < 4`, 1 when
   `4 ≤ n < 8`, else 2. Each country's distance is the least optimal-string-alignment distance
   (insertions, deletions, substitutions, adjacent transpositions) from the text to its forms. The
   countries at the least distance, when it is within the allowed edits, are `suggest`ed (at most
   `MATCH_MAX_SUGGESTIONS`, by `name`); else the result is `none`.

Two countries sharing an exact form is a data error: the function throws naming the form.

| Constant | Value | Lives in |
|---|---|---|
| `MATCH_MAX_SUGGESTIONS` | 3 | `src/engine/countryNames.ts` |
| `COUNTRY_ALIASES` | the table below, keyed by country item id | `src/engine/countryNames.ts` |
| `SHARED_NAMES` | `Congo` → `country:democratic-republic-of-the-congo`, `country:republic-of-the-congo`; `Korea` → `country:north-korea`, `country:south-korea`; `Virgin Islands` → `country:british-virgin-islands`, `country:us-virgin-islands` | `src/engine/countryNames.ts` |

| Country (id) | Also known as |
|---|---|
| `country:united-states` | USA, US, America, United States of America |
| `country:united-kingdom` | UK |
| `country:cote-d-ivoire` | Ivory Coast |
| `country:czechia` | Czech Republic |
| `country:turkiye` | Turkey |
| `country:eswatini` | Swaziland |
| `country:timor-leste` | East Timor |
| `country:myanmar` | Burma |
| `country:naoero` | Nauru |
| `country:democratic-republic-of-the-congo` | DRC, DR Congo, Congo-Kinshasa |
| `country:republic-of-the-congo` | Congo-Brazzaville |
| `country:cape-verde` | Cabo Verde |
| `country:north-macedonia` | Macedonia |
| `country:federated-states-of-micronesia` | Micronesia |
| `country:vatican-city` | Vatican, Holy See |
| `country:united-arab-emirates` | UAE |
| `country:bosnia-and-herzegovina` | Bosnia |
| `country:south-korea` | Republic of Korea |
| `country:north-korea` | DPRK |
| `country:netherlands` | Holland |
| `country:turks-and-caicos` | Turks and Caicos Islands |
| `country:us-virgin-islands` | United States Virgin Islands |
| `country:falkland-islands` | Falklands |
| `country:south-georgia` | South Georgia and the South Sandwich Islands |
| `country:pitcairn-islands` | Pitcairn |
| `country:midway-atoll` | Midway |
| `country:northern-mariana-islands` | Northern Marianas |
| `country:russia` | Russian Federation |
| `country:vietnam` | Viet Nam |
| `country:laos` | Lao |
| `country:palestine` | State of Palestine |
| `country:sao-tome-and-principe` | Sao Tome |

A test checks every key, and every country `SHARED_NAMES` lists, is a country in the committed
data, and that no `SHARED_NAMES` key is a form of any country.

### EXR-C11 `NameExercise` and its result
Up: EXR-27, EXR-28, EXR-29, EXR-30, EXR-32, GRD-29

`src/exercises/NameExercise.tsx` takes the country's `ExerciseItem` (EXR-C12), the countries for the
matcher and the same `onAnswer`/`onNext`/`opening` as `Exercise` (EXR-C07). It sets the globe and
camera as L1 does (`questionMode(item, 1)`, `questionCamera(item, 1, opening)`) and reveals as L1
(`questionReveal(item)`, no tap).

A submission runs `matchCountryName`: `empty` does nothing; `exact` answers
`nameResult(item, countryId, timeMs)`; `suggest` shows the countries' names as buttons, and a
pick answers `nameResult(item, pickedId, timeMs)`; `none` shows the no-match line. A change to the
text clears the suggestions and the line. "I don't know" answers `nameResult(item, null, timeMs)`.
`timeMs` runs from the first render's commit to the answer.

`nameResult(item, chosenId: string | null, timeMs)` in `src/exercises/result.ts`: `correct` is
`chosenId === item.id`, `rating` is `gradeName(correct, timeMs)` (GRD-C13), with no `km` or
`maptapScore`. The reveal names the country chosen when it is another, by its display name.

The field has `autoComplete="off"`, `autoCorrect="off"`, `autoCapitalize="words"`,
`spellCheck={false}` and `enterKeyHint="go"`; it is focused on mount and scrolled into view
(`block: 'nearest'`) when focused. Once answered the field and its buttons are disabled and Next
takes focus. The Next button ignores a `keydown` whose `repeat` is true, so the held Enter that
answered never presses it.

### EXR-C12 A name question's exercise item
Up: EXR-27, SES-32

`exerciseItemIdOf(itemId)` in `src/exercises/item.ts`: `nameCountryId(itemId)` (CUR-C09) for a
name item id, else `itemId`. The Session page and the playground build the question's item with
`buildExerciseItem(exerciseItemIdOf(id), …)` and render `NameExercise` when `isNameItemId(id)`.
`questionSeed` (SES-C06) keys by the question's own item id.

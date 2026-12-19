# The spec

`spec/` says what Geography Trainer does. It is the source of truth: to change behaviour, edit the
spec first, then make the code and its tagged test follow. `npm run spec:check` (part of
`npm run verify`) holds the spec and the tests to each other.

It describes the app **as built**. Where the code and the old plan (`docs/history/plan.md`)
disagree, the spec follows the code, and the plan is history.

## Tiers

| Tier | Where | IDs | Holds |
|---|---|---|---|
| L0 product | `00-product.md` | `PRD-01` | What the app is for and the promises it keeps: who it's for, the journeys, invariants (no backend, non-commercial, credits). Prose, no scenarios. |
| L1 features | `features/<area>.md` | `SES-03` | Behaviour per area, as Given/When/Then scenarios. What a learner (or the build script) sees happen. |
| L2 contracts | `contracts/<area>.md` | `SES-C03` | Module contracts: the functions other code relies on, their inputs and outputs, **every constant's value**, data-file formats, the storage schema and the export file. |

Each L1 scenario links up to the L0 item(s) it serves; each L2 entry links up to the L1
scenario(s) it makes possible. Every L0 item has at least one scenario under it.

Areas and their ID prefixes:

| File | Prefix | Covers |
|---|---|---|
| `curriculum.md` | `CUR` | the country → regions → places tree, unlocking, new-item order, difficulty bands |
| `grading.md` | `GRD` | the exercise ladder, mastery, tap and choice grading, FSRS ratings and scheduling, distractors, maptap score |
| `placement.md` | `PLC` | the placement test and test-out: ability estimate, stopping, seeding |
| `session.md` | `SES` | building a session, running it, resume after reload, the counter, the summary |
| `exercises.md` | `EXR` | the three exercise types on screen, the reveal, camera moves per question |
| `games.md` | `GAM` | the Play page and its games (Five Taps, Hot & Cold): rounds, scoring, the end-of-game breakdown, and flagging a place for study from a game |
| `globe.md` | `GLB` | the one globe: imagery, layer modes, gestures, the camera, spherical maths |
| `shell.md` | `SHL` | the app shell: layout, the pages and their paths, app bar, footer, focus on a new page, tab titles, the sub-path |
| `screens.md` | `SCR` | Home, Progress and its drill-down, Settings, Credits, the dev playground |
| `storage.md` | `STO` | IndexedDB, saving, export and import, reset, the loaded data files |
| `data-pipeline.md` | `DAT` | `npm run build:data`: fetching maptap's list, matching, regions, emitting `public/data/` |
| `facts.md` | `FCT` | the fact card on the reveal and the Progress pages, and `npm run build:facts`: matching to Wikidata, flags, the Factbook, emitting `public/facts/` |
| `tooling.md` | `TLG` | the spec checker itself, `npm run verify` around it, and the e2e runner |

A contract file can be split further (`contracts/engine-srs.md`) but keeps its area's prefix.

Every spec file's first `# ` heading names its prefix as the first word inside brackets
(`# Session (SES)`, and `# Geography Trainer: product (PRD)` for `00-product.md`): the checker
reads the file's prefix from it (TLG-C05).

## An L1 scenario

````markdown
### SES-01 Due reviews come first, then new items
Up: PRD-06, PRD-04

```gherkin
Scenario: due reviews come first
  Given 3 reviews are due
    And 10 new items are unlocked
  When a session is built
  Then the first 3 items are the reviews
```
````

- The heading starts with the ID, then a short name. IDs are never reused or renumbered; a
  removed scenario's ID is retired and listed under *Retired IDs* below.
- `Up:` names the parent ID(s), comma-separated.
- The body is one ```` ```gherkin ```` block with one `Scenario:`, or several when they are
  facets of one rule. Prose goes before the block, for context (a *Why:* line is welcome); text
  after it is an error.
- **A table of cases is one `Scenario Outline:` with an `Examples:` table**, not one scenario per
  case:

  ```gherkin
  Scenario Outline: place taps are graded by distance
    Given a place question
    When the tap lands <km> km from the answer point
    Then the rating is <rating>
    Examples:
      | km  | rating |
      | 24  | Easy   |
      | 74  | Good   |
  ```
- **UI is behaviour only.** Say what appears and when ("the reveal names the place and says how
  far off the tap was"), and paraphrase on-screen wording rather than quoting it. Layout is in
  the spec only where it is a rule (the phone stacking, 16px gutters, no sideways scroll).
- Scenarios describe what is observable (by a learner, through the engine's API, or in the
  output files), not how the code is arranged.
- **A constant is named, not restated.** An L1 scenario refers to a value through its contract
  entry ("the daily limit, SES-C01"; "the answer gap, GRD-C06"). It may use the number in an
  Examples row where the number is the point of the example, and then names the contract. A
  term is defined once, in the entry that owns it, and other entries use it by name.
- **A *Why:* line gives the reason, not the history.** Git holds the history; the entry says
  what is true now and why.

## An L2 contract entry

```markdown
### GRD-C02 Multiple-choice speed thresholds
Up: GRD-02

| Constant | Value | Rule |
|---|---|---|
| `MC_FAST_MS` | 4,000 ms | a correct answer with `timeMs < MC_FAST_MS` is Easy |
| `MC_SLOW_MS` | 12,000 ms | a correct answer with `timeMs > MC_SLOW_MS` is Hard |

Live in `src/engine/config.ts`.
```

Free-form: signatures, tables, JSON shapes. **The spec states the value; a test tagged with the
entry's ID pins the code to it**, so changing a number starts here and a test fails until the
code follows. Say where the value lives in the code.

## Tracing to tests

Every test cites the ID(s) it verifies in square brackets in its title, or in a `describe`
title around it, which covers every test inside:

```ts
describe('[GRD-04] place taps', () => {
  it.each(cases)('rates a %d km tap %s', …);
});
test('[SES-03, SES-05] a session from Home', async ({ page }) => …);
```

Tests cite L1 or L2 IDs, never L0.

An entry that no test can reasonably check says how it *is* checked, on a line after `Up:`:

```
Verified: manual — the globe stays smooth while dragging; checked on a phone
```

The kinds are `manual`, `typecheck`, `lint` and `build:data`, each followed by a reason. Use it
sparingly: if a test could check it, write the test.

## `npm run spec:check`

Fails when:

- an ID is duplicated, or has the wrong shape for its file (`PRD-` only in `00-product.md`,
  `-C` IDs only in `contracts/`), or a prefix other than its file's (TLG-16, TLG-C05), or the
  file's title names no prefix;
- an ID listed under *Retired IDs* is an entry again, or a test cites it (TLG-16);
- an L1 entry has text after its first gherkin block, outside another one (TLG-16);
- an L1 or L2 entry has no `Up:`, or names a parent that doesn't exist or isn't one tier up;
- an L0 item has no scenario under it;
- an L1 entry has no ```` ```gherkin ```` block with a `Scenario`;
- an L1 or L2 entry is cited by no test and has no valid `Verified:` line;
- a test cites no ID, or an ID that doesn't exist, or an L0 ID.

`npm run spec:check -- --quiet` prints the summary and a count per kind of error.

## Changing behaviour

1. Edit the spec: change a scenario or contract value, or add one with a new ID.
2. Run `/sdd-loop`; the spec diff becomes the acceptance criteria.
3. The change lands with its tests citing the new or changed IDs, and `spec:check` green.

## Editorial change

A change to the spec's wording, structure or tables that changes no behaviour (a tidy-up, a
clearer sentence, a table instead of a long cell, a *Why:* rewritten) is not a behaviour change.
It lands as `docs(spec): … No behaviour change.`, with no test or code changes, and `spec:check`
green. It may move an entry within its file, or fold a contract file into another of the same
prefix. It never changes a constant's value, and it never retires, renumbers or re-prefixes an ID:
that is a behaviour change, or a structural change of its own that updates every test title citing
the ID in the same commit, and lists a retired ID below.

## Retired IDs

An ID that once named an entry and no longer does is never used again, and no test cites it.
Each item is the ID in backticks, then where its entry went.

- `CUR-02` — merged into DAT-21 (the regions tier)
- `CUR-13` — merged into GRD-15 (mastery)
- `CUR-C02` — merged into GRD-C06 (mastery days)
- `EXR-05` — merged into GRD-24 and GRD-25 (wrong-option pools)
- `GLB-08` — merged into STO-18 (region-file loading)
- `GLB-29` — moved to SHL-01 (the app shell area)
- `GLB-30` — moved to SHL-02 (the app shell area)
- `GLB-31` — moved to SHL-03 (the app shell area)
- `GLB-32` — moved to SHL-04 (the app shell area)
- `GLB-33` — moved to SHL-05 (the app shell area)
- `GLB-34` — merged into STO-03 and STO-04 (the save banner)
- `GLB-35` — moved to SHL-09 (the app shell area)
- `GLB-36` — moved to SHL-06 (the app shell area)
- `GLB-37` — moved to SHL-07 (the app shell area)
- `GLB-38` — moved to SHL-08 (the app shell area)
- `GLB-C16` — moved to SHL-C01 (the app shell area)
- `GLB-C17` — moved to SHL-C02 (the app shell area)
- `GLB-C18` — moved to SHL-C03 (the app shell area)
- `SES-12` — retired with the per-session ask cap (SES-11 replaced it)

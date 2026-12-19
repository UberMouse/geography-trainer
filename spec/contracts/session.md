# Session contracts (SES)

The session engine (`src/engine/session.ts`, `sessionRun.ts`, `today.ts`), the Session page's
helpers (`src/pages/sessionView.ts`) and the saved run (`src/storage/sessionRunStore.ts`).

### SES-C01 Session constants
Up: SES-03, SES-07

| Constant | Value | Unit | Meaning |
|---|---|---|---|
| `DAILY_NEW_CAP` | 15 | items per local day | the default daily limit of new items (a device setting overrides it) |
| `SESSION_MAX_RUN` | 2 | questions | the longest run of one rung a session aims for |

All live in `src/engine/config.ts`.

### SES-C02 Building the queue
Up: SES-01, SES-02, SES-03, SES-04, SES-05, SES-06, SES-07, SES-11, SES-30, SES-33

```ts
interface SessionQuestion { itemId: string; rung: 1 | 2 | 3 }
interface SessionInput {
  curriculum: Curriculum;
  progress: Readonly<Record<string, ItemProgress>>;
  now: Date;
  introducedToday: number;              // progress rows whose introducedAt is on today's local day
  dailyCap?: number;                    // default DAILY_NEW_CAP; caps new items only
  placeTypes?: ReadonlySet<string>;     // maptap types to keep; undefined keeps all
  rng?: () => number;                   // accepted, unused: the queue is deterministic
}
buildSession(input: SessionInput): SessionQuestion[]
dueQuestions(input: Pick<SessionInput, 'curriculum' | 'progress' | 'now' | 'placeTypes'>): SessionQuestion[]
```

- `dueQuestions`: unlocked items with an answered card (`isIntroduced`) whose `nextDue` (GRD-C08:
  the current card's due time, held back until `ANSWER_GAP_MS` after the last counted answer) is
  at or before `now`, at `dueRung` (the current rung), ordered by `nextDue` then item id.
- `buildSession`: `dueQuestions`, then `newItems` (no progress, or never answered) in `newItems`'
  order (CUR-C06: flagged items first), the first `max(0, dailyCap - introducedToday)`, each at its progress's rung or L1 without
  progress. Then interleaved:
  - the target longest run is `max(SESSION_MAX_RUN, ceil(cMax / (n - cMax + 1)))`, where `n` is the
    queue length and `cMax` the count of the commonest rung;
  - each pick is the highest-priority remaining question that keeps the run within the target and
    leaves a remainder that can still meet it; failing that, the first within the target; failing
    that, the first.
- Name cards (CUR-C09) and their countries are *partners*. `dueQuestions` and the new items both
  leave out an item whose partner's latest `last_review` (any card) is less than `ANSWER_GAP_MS`
  before `now`; and the queue keeps only the first, in the order above, of a partner pair, before
  interleaving. A name card's question is at rung 1.
- The interleave counts runs by exercise type, `name` for a name item, else the rung, where it
  says "rung" above.
- Pure and deterministic: no clock, no randomness, inputs not mutated.

### SES-C03 Today's numbers
Up: SES-08, SES-09, SES-30

```ts
introducedToday(curriculum, progress, now: Date, tzOffsetMinutes: number): number
todayNumbers(curriculum, progress, now: Date, tzOffsetMinutes: number, dailyCap = DAILY_NEW_CAP): {
  due: number;            // dueQuestions(...) after the partner rule keeps the first of each pair (SES-C02), so it matches the reviews a session asks
  newToday: number;       // introducedToday(...)
  dailyCap: number;
  learning: number;       // studied (isStudied) and not learned; name items skipped
  learned: number;        // learned (isLearned: mastered and not relearning, GRD-C08); name items skipped
  sessionLength: number;  // buildSession({ ..., introducedToday: newToday, dailyCap }).length
}
```

- `tzOffsetMinutes` is minutes **east** of UTC (`-new Date().getTimezoneOffset()`); the local day is
  `localDayKey(now, tzOffsetMinutes)`, a `YYYY-MM-DD` string.
- Only ids in `curriculum.items` are counted. No place-type filter is applied. `due`, `newToday` and
  `sessionLength` count name items; `learning` and `learned` do not.
- Pure; `src/engine/today.ts`.

### SES-C04 The session run
Up: SES-11, SES-13, SES-14, SES-15

```ts
interface SessionRun {
  queue: readonly SessionQuestion[];   // still to ask; the head is the current question
  answered: number;                    // answers and skips in the whole session
  graded: number;                      // graded answers (not skips) in the whole session
  correct: number;                     // graded answers that were correct
  asks: Readonly<Record<string, number>>;  // answers and skips per item id this session
  itemTotal: number;                   // distinct items the session started with
}
interface RunAnswer { correct: boolean }

startRun(questions): SessionRun
answerCurrent(run, answer: RunAnswer): SessionRun
skipCurrent(run): SessionRun
questionsRemain(run): boolean         // queue not empty; false is the session's end and summary
itemsDone(run): number                // itemTotal - distinct item ids in queue; never decreases
```

- `answerCurrent` drops the head and never queues it again, at any rating; it adds to
  `answered`, `graded`, `correct` (when correct) and `asks`.
- There is no break before the queue is empty (SES-13): no round size, no Keep going.
- `skipCurrent` drops the head too; it adds to `answered` and `asks` only.
- Both throw `No current question` on an empty queue. Every function is pure and returns a new run.
- `answered` keys the exercise on screen, so a skip still remounts it.

### SES-C05 The saved run
Up: SES-23, SES-24, SES-25, SES-26, SES-27, SES-28

The run in progress is kept in the tab's `sessionStorage` under the key
`geography-trainer:session-run`, as JSON:

```json
{ "dayKey": "2026-03-01", "run": { "queue": [{ "itemId": "country:peru", "rung": 1 }],
  "answered": 1, "graded": 1, "correct": 1,
  "asks": { "country:france": 1 }, "itemTotal": 2 },
  "mastered": ["country:france"], "testable": ["country:france"] }
```

```ts
interface SavedSession { run: SessionRun; mastered: readonly string[]; testable: readonly string[] }

saveSessionRun(dayKey, run, mastered, testable): void
parseSavedRun(text, dayKey, progress, isKnown): SavedSession | null
loadSessionRun(dayKey, progress, isKnown): SavedSession | null
```

`mastered` is the ids of the items that passed from not mastered to mastered in the session, in
answer order; `testable` is those of them whose unlock line links to a test-out, as judged when
each was mastered. They are what the summary's unlock lines and Test out links are drawn from. A
country mastered while its gate (CUR-21) was shut is judged again after each later answer in the
session, and joins `testable` (after the ids already in it) once its gate opens. When the Session
page resumes a saved run, it keeps in `testable` only the ids for which
`showsTestOutLink(curriculum, progress, finishedTests, id)` still holds (PLC-C07), so a test-out
finished since is not offered again (SES-27).

**When it is written**

- After every answer or skip, as already answered, with that answer's mastery included.
- As soon as the page builds a new session, before its first answer, so leaving at its first
  question keeps it too (SES-28).
- Again, as resumed, when the Session page mounts on a resumed run.
- Leaving the Session page does not remove it (SES-27): the run survives a reload and a visit to
  another page, and reloading or reopening the same summary twice shows it twice. A saved run that
  cannot carry on is not removed either: it is ignored, and the fresh session's first write
  replaces it.

**Who clears it** (`clearSessionRun`, or `clearFinishedSessionRun` where named)

- A successful reset or import in this tab (the progress store, STO-C07; STO-09, STO-14).
- Home's Start (SCR-C06).
- The test result screen's Start studying, when the kept run's queue is empty
  (`clearFinishedSessionRun`, PLC-C10).

**`parseSavedRun(text, dayKey, progress, isKnown)` returns null when**

| Condition | Null when |
|---|---|
| the text | it is null or not JSON |
| the day | the saved `dayKey` differs from `dayKey` |
| a count (`answered`, `graded`, `correct`, `itemTotal`, each value of `asks`) | it is missing or not a non-negative integer (so a file saved with the older `answeredInRound`, `correctInRound` and `roundTotal` is not valid, and a fresh session is built, SES-26) |
| the queue | a question's rung is not 1, 2 or 3, or the queue is empty and `run.answered` is 0 |
| a queued question | it is unanswerable: `isKnown(itemId)` is false; or the item has progress but no card at that rung, or the rung is above its `highestRung`; or it has no progress and the rung is not 1 |
| `mastered` or `testable` | present but not an array of strings, or `mastered` holds an id `isKnown` rejects, or `testable` holds an id not in `mastered` (a missing one reads as `[]`) |
| an empty queue | an id in `run.asks` has no progress |

Otherwise it returns the run, with these rules:

- An empty queue with `run.answered` above 0 is the last summary of the day: it is returned, and
  the page shows that summary rather than "nothing to study".
- A `mastered` id whose progress is missing or not `isMastered` (its answer was not saved before
  the reload) is left out of `mastered` and of `testable`; the rest of the run is returned.
- With an empty queue the page also builds a fresh session instead, when `dueQuestions`
  (curriculum, progress, now) holds any question. With no queued question to check against, this
  notices that a new item's answer could not be recorded (SES-15), that a review has come due
  since (an item the session asked waits `ANSWER_GAP_MS` after its answer, GRD-C06, or its answer
  was lost in a reload before it was saved), and most resets and imports in another tab. New
  items do not count, including those the session unlocked, so the summary keeps its unlock
  lines. `dueQuestions` is only consulted when the queue is empty.

`loadSessionRun`, `saveSessionRun` and `clearSessionRun` swallow storage errors: a load that
throws is null, a save or clear that throws does nothing.

### SES-C06 Recording an answer and seeding its exercise
Up: SES-16, SES-17

In `src/pages/answers.ts` (which imports storage types only, no storage module):

```ts
answerEntry(before: ItemProgress | undefined, question, result: ExerciseResult, now: Date,
            tzOffsetMinutes: number): { after: ItemProgress; entry: AnswerEntry }
questionSeed(itemId: string, position: number, salt: number): number
```

- For a name item, `answerEntry` applies the rating with `applyNameAnswer` (GRD-C08) at rung 1;
  the rest of this entry holds for it as for any item.
- `answerEntry` applies the rating to `before` (or `createProgress(itemId, now)`) at the asked rung,
  scheduled at the later of `now` and that card's `last_review`; `entry.progress` is `after`, and
  `entry.answer` carries `itemId, rung, rating, correct, timeMs, km?, maptapScore?`, `at` = `now`
  in epoch ms and `dayKey` = `localDayKey(now, tzOffsetMinutes)`, which `applyAnswer` gets too.
- `questionSeed` is 32-bit FNV-1a (offset basis `0x811c9dc5`, prime `0x01000193`) of
  `` `${salt}:${itemId}:${position}` ``, as an unsigned integer: `questionSeed('country:france', 3, 7)`
  is `49630588`. The page picks `salt` once per visit, uniformly in `[0, 2^32)`, and passes
  `run.answered` as the position.

### SES-C07 The page's view helpers
Up: SES-10, SES-14, SES-21, SES-23, SES-25, SES-31

- `questionHeader(run)`: the question number `graded + 1`, then `itemsDone(run)` of
  `itemTotal` done.
- `countriesNeedingRegions(curriculum, itemIds)`: the bare ids of the countries owning a region
  or a place under a region among `itemIds`, once each in first-seen order. At session load
  the page passes the queued questions' item ids and, for a resumed session, its `mastered` ids, so
  a mastered region's unlock line can name it; only these region files are loaded. Throws
  `Unknown item` for an id not in the curriculum, which fails the load (with Retry).
- `unlockLines(curriculum, progress, masteredIds, nameOf)`: for each distinct mastered id that
  unlocks a tier (`unlockedBy`), `{ id, text }`, the text naming the item, the unlocked tier, and
  for a region its country. For a country whose `gateOpen` (CUR-C08) is false in `progress`, the
  text instead names the gate's count and `masteredCountryCount`, and the item is not `testable`.
  For a region whose mastery opened its country's regions with no children (CUR-C06: the country
  is mastered with `gateOpen`, and every sibling region with children is now mastered), the text
  also says those regions of the country are open.
- `gateOpenedLines(curriculum, progress, masteredIds)`: one `{ id: 'gate:<count>', text, opened }`
  per gate count (60, 150) that `masteredCountryCount(progress)` reaches while the count before
  the session (it, less the country ids in `masteredIds`) is below it. `opened` is how many mastered
  countries of that wave it opened; the text names the count and, when `opened` is above 0, that
  number, and with `opened` 0 says instead that that wave's countries open as each is mastered.
  Shown after the unlock lines. The summary's "next session" sentence counts a gate line only
  when its `opened` is above 0.
- `nameLines(masteredIds, nameOf)`: one `{ id: 'names', text }` naming, in answer order, the
  distinct country ids among `masteredIds`, saying they can now be named from the globe; `[]` when
  there are none. Shown after the gate lines; it does not count toward the "next session" sentence.
- `withMastered(mastery, itemId, testOut)`: `mastery` (`{ mastered, testable }`, a `SessionMastery`)
  with `itemId` appended to `mastered`, and to `testable` when `testOut`; the page's bookkeeping
  for SES-C05's two lists.
- `withGateRecheck(mastery, isTestable)`: `mastery` with each country id in `mastered` that is not in
  `testable` and for which `isTestable(id)` is true appended to `testable`, in `mastered` order;
  the same object when none is. The page calls it after every answer with `showsTestOutLink`
  (PLC-C07) on the progress after that answer.
- `masteryAfterAnswer(mastery, itemId, before, after, isTestable)`: the page's whole mastery
  bookkeeping for one answer, with `before` the item's progress before it (`undefined` for a first
  answer) and `after` its progress after. When `after` is mastered (`isMastered`) and `before` was
  not, `itemId` is added by `withMastered`, as testable when `isTestable(itemId)`; then
  `withGateRecheck(…, isTestable)` runs on the result. `isTestable` is asked at most once per item,
  and a throw from it counts as not testable. All in `src/pages/sessionView.ts`.

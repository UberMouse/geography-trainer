# Storage contracts (STO)

The IndexedDB schema, the export file, the device settings, and the modules other code relies on
to save and read progress. Only `src/storage/` imports Dexie.

### STO-C01 The IndexedDB schema
Up: STO-01, STO-16, STO-21, STO-22, STO-24

Database `geography-trainer` (`DB_NAME`, `src/storage/db.ts`), opened by `GeographyDb`.

| Dexie version | Tables (primary key) | Change |
|---|---|---|
| 1 | `progress` (`itemId`), `answers` (`++id`, auto-increment) | first layout |
| 2 | `progress` (`itemId`), `answers` (`++id`), `meta` (`key`) | adds the key-value table; rows of the other two are kept as they are, no upgrade function |
| 3 | as version 2 | no schema change; its upgrade function runs every `progress` row through `creditSeedTestDay` (STO-C13) and writes back the rows it changes |

The current version is **3**. A schema change adds a version with a migration (CLAUDE.md).

- `progress` rows are the engine's `ItemProgress` (GRD-C07), stored as is. A row saved before
  ladder counts has no `ladder` and is read as an empty run; no upgrade function adds one.
  A `progress` row may carry `flaggedAt` (GRD-C07). It is not indexed, so the version stays 3,
  with no upgrade function.
- `answers` rows are `AnswerRow` (STO-C02).
- `meta` rows are `{ key: string, value: unknown }`: a finished-placement marker (key
  `placement:…`, value `true`; key shapes are the placement area's `isPlacementKey`) or a setting
  (key `setting:…`, STO-C05).

### STO-C02 An answer row
Up: STO-01, STO-08, STO-24

```ts
interface AnswerRow {
  id: number;          // assigned by the database (auto-increment), from 1
  itemId: string;      // e.g. "country:france"
  rung: 1 | 2 | 3;
  rating: 1 | 2 | 3 | 4; // ts-fsrs Grade: Again, Hard, Good, Easy
  correct: boolean;
  timeMs: number;      // answer time
  km?: number;         // tap distance; absent for a choice answer
  maptapScore?: number;
  flag?: true;         // the miss a game's flag recorded (GRD-31); absent on every other answer
  at: number;          // epoch ms
  dayKey: string;      // the learner's local day, YYYY-MM-DD
}
```

`NewAnswer` is `AnswerRow` without `id`. Lives in `src/storage/db.ts`.

### STO-C03 The export file
Up: STO-07, STO-08, STO-09

The file is JSON (`ProgressFile`, `src/storage/progressFile.ts`):

```json
{
  "format": "geography-trainer-progress",
  "version": 3,
  "exportedAt": "2026-03-04T10:00:00.000Z",
  "progress": [ ItemProgress, … ],
  "answers": [ AnswerRow, … ],
  "placementsDone": [ "placement:countries", "placement:country:peru", "placement:region:us.tx" ]
}
```

| Field | Value |
|---|---|
| `format` | `FILE_FORMAT` = `"geography-trainer-progress"` |
| `version` | `FILE_VERSION` = `3` |
| `exportedAt` | `now.toISOString()` of the export |
| `progress` | every `progress` row, in primary-key order |
| `answers` | every `answers` row with its `id`, in id order; optional `km`/`maptapScore` kept when present |
| `placementsDone` | the `meta` keys starting `placement:` that pass `isPlacementKey`, in key order |

No `setting:` row is ever written to the file. Versions 1 and 2 are the four-rung ladder's files.

### STO-C04 Import validation
Up: STO-10, STO-11, STO-13, STO-22, STO-23, STO-24

`validateProgressFile(parsed: unknown): ProgressFile` (`src/storage/progressFile.ts`) returns the
same object typed, or throws an `Error` naming the first problem (`progress[0].rung is not 1-3`).
Pure. The checks, in order: the file is an object; `format`; `version` (an integer 1–2 throws the
older-version message, anything else not 3 throws `Unsupported version: <v>`); `exportedAt`;
`progress` and `answers` are arrays; `placementsDone`; each progress row; each answer; unique keys.

| Value | Rule |
|---|---|
| epoch-ms field (`due`, `last_review`, `introducedAt`, `flaggedAt`, `ladder.at`, `at`, `Date.parse(exportedAt)`) | a safe integer from 0 to `MAX_EPOCH_MS` = `Date.UTC(9999, 11, 31)` |
| `rung`, `highestRung`, answer `rung`, card key | an integer 1–3; card keys written exactly (`"1"`, not `"01"`) |
| `rung` | ≤ `highestRung`, and `cards` has a card for it |
| answer `rating` | an integer 1–4 |
| answer `id` | a safe integer from 1 to `MAX_ANSWER_ID` = 2^52 |
| card `scheduled_days`, `learning_steps`, `reps`, `lapses` | integers ≥ 0 |
| card `state` | an integer 0–3 |
| card `stability`, `difficulty` | finite numbers; unless all-zero on a New card (`state` 0), stability ≥ ts-fsrs `S_MIN` (0.001) and difficulty ≥ 1 |
| `l3PassDays` | distinct real calendar days `YYYY-MM-DD`; non-empty only when `highestRung` is 3 |
| `ladder` | absent, or an object (not `null`, not an array) whose `at` is epoch ms and whose `passes`, `easy` and `misses` are integers ≥ 0, with `passes` < `LADDER_CLIMB_PASSES`, `misses` < `LADDER_DROP_MISSES`, `easy` ≤ `passes`, and not both `passes` and `misses` above 0; the message names `progress[<i>].ladder`. No check against the row's other fields |
| `inL3Lapse`, `correct` | booleans |
| `l3Relearn` | absent, or a boolean |
| `introducedAt` | epoch ms or `null` |
| `flaggedAt` | absent, or epoch ms |
| `timeMs`, `km`, `maptapScore` | finite numbers (`km`, `maptapScore` may be absent) |
| answer `flag` | absent, or `true` |
| `dayKey` | a real calendar day `YYYY-MM-DD` |
| `placementsDone` | an array of distinct `isPlacementKey` strings |
| `progress[].itemId`, `answers[].id` | unique within the file |

Item ids are not checked against the curriculum: an unknown id imports as is. A progress row whose
`itemId` starts `name:` must also have `rung` and `highestRung` 1, no card but `"1"`, empty
`l3PassDays`, `inL3Lapse` false, and no `ladder` or `l3Relearn`; the message names the field. An
answer with a `name:` id must have `rung` 1. `FILE_VERSION` stays 3.

### STO-C05 The daily new-item limit
Up: STO-15

| Name | Value | Lives in |
|---|---|---|
| `DAILY_NEW_CAP_KEY` | `"setting:dailyNewCap"` (a `meta` row) | `src/storage/settings.ts` |
| `DAILY_NEW_CAP_MIN` | 5 | `src/storage/settings.ts` |
| `DAILY_NEW_CAP_MAX` | 50 | `src/storage/settings.ts` |

`isValidDailyNewCap(v)`: `v` is a number, an integer, and 5 ≤ v ≤ 50.
`dailyNewCapOrDefault(stored)`: `stored` when valid, else the default `DAILY_NEW_CAP` (SES-C01).
Both pure.

### STO-C06 The save queue
Up: STO-01, STO-02, STO-03

`createSaveQueue<T>(write: (entry: T) => Promise<void>): SaveQueue<T>` (`src/storage/saveQueue.ts`),
plain TypeScript.

| Member | Contract |
|---|---|
| `push(entry)` | appends; written in its turn, never while `failed` |
| `retry()` | when `failed`, writes again from the first unsaved entry, stopping at the next failure; resolves when idle. A no-op when not failed; returns the running drain while one runs |
| `getState()` | `{ unsaved, failed }`: `unsaved` counts entries not yet written, the one in flight included. A new object only on a real change (suits `useSyncExternalStore`) |
| `whenSettled()` | resolves once no write runs and nothing is unsaved or the queue is `failed`; works detached |
| `unsavedEntries()` | a copy of the unsaved entries, in push order |
| `discard()` | drops every unsaved entry, state `{0, false}`; throws while a write runs |
| `restore(entries, failed)` | puts `entries` back ahead of the unsaved ones (behind one in flight); `failed` becomes `failed \|\| state.failed`; writes at once unless failed |
| `subscribe(listener)` | calls `listener` after each state change; returns unsubscribe. A throwing listener is logged and never stops the queue |

One write at a time; `failed` clears only when the entry that failed is written.

### STO-C07 The progress store
Up: STO-05, STO-06, STO-07, STO-09, STO-12, STO-14

`createProgressStore(repo: ProgressRepo): ProgressStore` (`src/storage/progressStore.ts`); the app
uses the singleton `progressStore` on the app repo. It is the pages' only door to storage.

| Member | Contract |
|---|---|
| `answers` | the app-wide `SaveQueue<AnswerEntry>` writing through `repo.recordAnswer` |
| `loadProgress()` | after the queue settled and in-flight writes settled: stored rows, with every unsaved entry's progress laid over them |
| `loadSettings()`, `loadFinishedTests()` | after the same waits; the tests as a `Set` of marker keys |
| `seedProgress(rows)`, `saveDailyNewCap(v)`, `finishPlacement(key, rows)` | tracked writes: each runs after the queue settled and the writes registered before it settled, and is registered from the call, so later reads and writes wait for it. They reject when the repo does |
| `resetProgress()`, `importProgress(parsed)` | tracked writes that, just before writing, take and discard the unsaved entries; on failure the entries are restored with their failed flag. Once the write succeeds they call `clearSessionRun()` (SES-C05), so the tab's kept session goes with the progress it was built from; a failed or rejected one leaves it. `importProgress` validates first and throws without touching the queue |
| `exportProgress(now)` | retries a failed queue once, waits as above, then `repo.exportProgress(now)` |

A failed tracked write never makes a later read reject.

### STO-C08 The progress repo
Up: STO-01, STO-06, STO-08, STO-09, STO-14, STO-16, STO-21, STO-24

`createRepo(name = DB_NAME): ProgressRepo` (`src/storage/repo.ts`), the only module that reads
and writes IndexedDB; `repo` is the app's.

| Member | Transaction | Contract |
|---|---|---|
| `loadProgress()` | – | every progress row by item id; `{}` when empty |
| `recordAnswer({progress, answer?})` | rw progress, answers | puts the progress row, and adds the answer row when the entry has one (a flag on a new item has none, GAM-C03) |
| `seedProgress(rows)` | rw progress | adds the rows whose item has no stored row |
| `loadSettings()` | – | `{ dailyNewCap: dailyNewCapOrDefault(stored) }` |
| `saveDailyNewCap(v)` | – | throws without writing unless `isValidDailyNewCap(v)` |
| `loadFinishedTests()` | – | `placement:` keys passing `isPlacementKey`, in key order |
| `finishPlacement(key, rows)` | rw progress, meta | throws without writing on a bad key; adds absent rows and puts `{key, value: true}`, both or neither |
| `resetProgress()` | rw progress, answers, meta | clears progress and answers, deletes `placement:` keys; settings kept |
| `exportProgress(now)` | r progress, answers, meta | the STO-C03 file |
| `importProgress(parsed)` | rw progress, answers, meta | validates (STO-C04) first; then clears as reset does and bulk-adds the file's rows, each progress row through `creditSeedTestDay` (STO-C13), and markers |
| `close()` | – | closes the database |

`AnswerEntry` is `{ progress: ItemProgress; answer?: NewAnswer }`.

### STO-C09 Started items per tier
Up: STO-09

`startedByTier(progress: Iterable<ItemProgress>): { countries, regions, places }`
(`src/storage/progressFile.ts`), pure: counts the rows the engine's `isStudied` accepts, by the
item id's prefix `country:`, `region:` or `place:`; other prefixes are ignored. A placement seed
that was never answered is not counted. Settings uses it to compare the stored progress with an
import file's before replacing.

### STO-C12 The test-only progress import at start
Up: STO-09

Dev builds only (`import.meta.env.DEV`), so the e2e specs can start a test with stored progress
in one page load instead of going through Settings. `src/main.tsx`, before the app first renders:
when `window.__importProgress` holds a parsed progress file (STO-C03), it is deleted from
`window` and passed to `progressStore.importProgress` (STO-C07), and the app renders once that
settles. An import that rejects (a file that fails validation, or a failed write) is logged with
`console.error` and the app renders with the progress it had. Without the global the app starts as
it always does. Production builds never read it. `e2e/sessionHelpers.ts` sets it with an init
script that sets it only on the test's first page load (a `sessionStorage` flag marks it done), so
a reload in the test keeps the progress made since.

### STO-C13 Crediting a likely-known seed's test day
Up: STO-21

`creditSavedSeed(row: ItemProgress): ItemProgress` (`src/storage/db.ts`) is the engine's
`creditSeedTestDay` (GRD-C08) with `dayKeyOf(ms) = localDayKey(new Date(ms), -new Date(ms).getTimezoneOffset())`:
the browser's local day at the seed card's last review, in the offset that held at that instant.
The version-3 upgrade (STO-C01) and `importProgress` (STO-C08) both use it. A row it leaves alone
is written exactly as it was.

## Data files

How the app loads the generated files in `public/data/` (their formats are the data pipeline's
contracts).

### STO-C10 Data file paths
Up: STO-17, STO-18, EXR-25, SCR-32

Every path is fetched as `dataUrl(path)` = `import.meta.env.BASE_URL + path` (`src/data/fetchJson.ts`),
so the site works from a sub-path.

| Loader (`src/data/loaders.ts`) | File | Topology object | Returns |
|---|---|---|---|
| `loadCountries()` | `data/countries.topo.json` | `countries` | `{ features: CountryFeature[], countries: Country[] }` |
| `loadPlaces()` | `data/places.json` | – | `Place[]` as stored |
| `loadRegions(countryId)` | `data/regions/<countryId>.topo.json` | `regions` | `{ features: RegionFeature[], regions: Region[] }` |

- A country's `id` is the feature id; `Country` is `{ id, name, places, hasRegions, regions }` from its
  properties, `regions` being `[]` for a country without the property.
- A country's name, as `Country.name` and as its feature's `properties.name`, is its display
  name, `countryDisplayName(properties)`: `<name> (<note>)` when it has a `note`; else
  `<name> (<short>)` when it has a `sovereign`, `<short>` being `SOVEREIGN_SHORT[sovereign]` or
  else the sovereign as written; else `<name>` alone. So every screen names it the same way
  (EXR-25, SCR-32). The feature's `sovereign` and `note` properties are kept as loaded.

  | Sovereign | `SOVEREIGN_SHORT` (`src/data/loaders.ts`) |
  |---|---|
  | `United Kingdom` | `UK` |
  | `United States` | `US` |
- A region's `id` is the feature id (`<country>.<region>`); `Region` is `{ id, name, country: countryId, places }`.
- `loadRegions` first loads the countries; it throws `Unknown country "<id>"` or
  `Country "<id>" has no regions tier` before fetching anything else.
- Each feature goes through `ensureArea` (globe contracts). A country whose feature it replaced
  gets `properties.pointOnly = true`; the others have no `pointOnly` key. Regions are not marked.

### STO-C11 The fetch cache
Up: STO-17, STO-19

`src/data/fetchJson.ts`, one module-wide cache for the page's lifetime.

| Function | Contract |
|---|---|
| `once(key, load)` | runs `load` once per key and returns the same promise to every caller; a rejected promise is dropped from the cache, so the next call runs `load` again |
| `fetchJsonOnce<T>(url)` | `once(url, …)`: `fetch(url)`, then `res.json()`; on a non-OK response rejects with `Failed to load <url>: HTTP <status>` |
| `clearDataCache()` | empties the cache (for specs) |

The loaders cache their built result too: `once('countries', …)` and `once('regions:<countryId>', …)`.

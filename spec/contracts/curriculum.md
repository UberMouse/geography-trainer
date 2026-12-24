# Curriculum contracts (CUR)

`src/engine/curriculum.ts` and the constants it reads. Mastery itself (`isMastered`) is the
grading area's (GRD-C06, GRD-C08). The module is pure: it imports
nothing from React, the DOM, storage or maps, and every function returns the same output for the
same input.

### CUR-C01 Regions-tier thresholds
Up: DAT-21

| Constant | Value | Meaning |
|---|---|---|
| `REGIONS_TIER_MIN_REGIONS` | 4 | regions that hold at least one place |
| `REGIONS_TIER_MIN_PLACES` | 15 | places in the country |

Both must be met (`>=`). Live in `src/engine/config.ts`. Applied when the data is generated, by
`hasRegionsTier(regionsWithPlaces, places)` in `scripts/build-data/assign-regions.ts`; the result
is each country's `hasRegions` property in `public/data/countries.topo.json`, which the app reads
as given.

### CUR-C03 Difficulty bands
Up: CUR-20

| Constant | Value |
|---|---|
| `DIFFICULTY_LEVELS` | 8 bands |
| `DIFFICULTY_MEAN_LEVEL_WEIGHT` | 0.4 |

Live in `src/engine/config.ts`.
`bandDifficulty(stats: ReadonlyMap<id, { count, meanLevel }>): Map<id, number>`:

- score = `-ln(count) + DIFFICULTY_MEAN_LEVEL_WEIGHT * meanLevel`; sorted ascending, ties by id.
- band of the item at rank `i` (0-based) of `n` = `1 + floor(i * DIFFICULTY_LEVELS / n)`, so
  bands run 1..8 and are as equal as `n` allows (with `n < 8` some bands are empty).
- `count === 0` gives `Infinity`, and the item takes no rank.

`buildCurriculum` bands every country against all countries and each country's regions against
each other, with `count` and `meanLevel` over the item's own places. A region with no places takes
no rank, and its `difficulty` is `DIFFICULTY_LEVELS` (8). A place's `difficulty` is its `level`
(maptap's `difficultyLevel`, 1–8).

### CUR-C04 Item ids and the item shape
Up: CUR-03, CUR-05

Ids are namespaced by tier, so a place and a country with the same data id never collide:
`countryItemId(id)` = `country:<id>`, `regionItemId(id)` = `region:<id>`,
`placeItemId(id)` = `place:<id>`. `regionCountryKey(regionId)` is the data id of a region's country:
the text of a region's data id (`<country>.<region>`) before its first `.`, the whole id when it has none.

```ts
type Tier = 'country' | 'region' | 'place';
type ItemTier = Tier | 'name';    // CUR-C09
interface CurriculumItem {
  id: string;                     // namespaced
  tier: ItemTier;
  parent: string | null;          // the item whose mastery unlocks this one; null for a country
  children: readonly string[];    // namespaced, in input order
  countryId: string;              // the owning country's item id (itself for a country)
  difficulty: number;             // CUR-C03
  center: readonly [lng, lat] | null; // spherical mean of the places; a place's own point; null with no places
  place?: Place;                  // place items only
}
interface Curriculum {
  items: ReadonlyMap<string, CurriculumItem>; // countries, then regions, then places, then name items, each in input order
  countryPlaceCount: ReadonlyMap<string, number>; // places per country item id, unfiltered
}
```

### CUR-C05 Building the tree
Up: CUR-03, CUR-06, CUR-07, CUR-20

`buildCurriculum(countries: Country[], regions: {id, country}[], places: Place[]): Curriculum`

- A place's parent is its region when its country has `hasRegions`, else its country.
- Every region passed in is an item and its country's child, in the order passed, whether or not
  it holds places; one with no places has no children and `center: null`.
- Throws an `Error` naming the id on a duplicate country, region or place id; a region or place of
  an unknown country; a place in a `hasRegions` country whose `region` is null or unknown; a place
  whose region belongs to another country.
- A `Country`'s own `places` field is not read: counts come from `places`.

`curriculumRegions(countries, places): {id, country}[]` (replacing `regionsFromPlaces`): for each
`hasRegions` country, in `countries` order, first one entry per distinct region id named by its
places, in first-seen order, then every other id in the country's `regions` list (DAT-C16), in
that list's order. Places with `region: null` and countries without `hasRegions` add nothing. The
app builds its tree as `buildCurriculum(countries, curriculumRegions(countries, places), places)`.
A `Country` gains `regions: readonly string[]` (`[]` without a regions tier), read from the
countries file.

### CUR-C06 Unlocked and new items
Up: CUR-01, CUR-08, CUR-09, CUR-10, CUR-11, CUR-12, CUR-18, CUR-19, CUR-22, CUR-24, CUR-27

```ts
interface UnlockOptions { placeTypes?: ReadonlySet<string> } // undefined: every type
unlockedItems(curriculum, progress: Record<itemId, ItemProgress>, opts?): CurriculumItem[]
newItems(curriculum, progress, opts?): CurriculumItem[]
```

- `unlockedItems`, for a name item (CUR-C09): unlocked when it is `isIntroduced`, or its country
  `isMastered`, with no gate; kept by any `placeTypes`. The rules below are for the other tiers.
- `unlockedItems`: in `items` order, the items for which one of these holds:
  - its parent is null;
  - it is itself `isIntroduced` (GRD-C08), whatever its parent;
  - its parent is a region that `isMastered` (GRD-C08);
  - its parent is a country that `isMastered` and `gateOpen` holds for it (CUR-C08) and, for a
    region with no children, every sibling region that has children `isMastered`.

  `isMastered` counts a placement review seed never answered (`isUnconfirmedSeed`). Only the direct
  parent and the siblings are checked. With `placeTypes`, places of other types and regions with
  no child of those types (so every region with no children) are dropped; countries are always
  kept.
- `newItems`: `unlockedItems` without the ones that are `isIntroduced` (some card has
  `reps > 0`), in this order:
  1. the items whose progress has a `flaggedAt` (GRD-C07), latest `flaggedAt` first, ties by id;
  2. then the rest by `difficulty` ascending, plus `DEEPER_TIER_ORDER_OFFSET` for a place or a name
     item, and for a region whose country is not `isEarlyCountry` (the item's own `difficulty` is
     unchanged). For detached regions (SCR-C08) with places, cap the resulting sort key at
     `DEEPER_TIER_ORDER_OFFSET`;
  3. then `countryPlaceCount` of the owning country descending;
  4. then id ascending.

### CUR-C07 States and counts
Up: CUR-14, CUR-15, CUR-16, CUR-17

```ts
type ItemState = 'locked' | 'new' | 'learning' | 'mastered';
itemState(curriculum, progress, itemId): ItemState
subtreeProgress(curriculum, progress, itemId): { total, mastered, learning, unlocked }
masteredShare(s): number                       // mastered / total, 0 when total is 0
tierCounts(curriculum, progress): Record<Tier, { total, learning, learned }>
unlockedBy(curriculum, itemId): { tier: 'region' | 'place'; childIds: string[] } | null
```

- Unlocking (CUR-C06, CUR-C08) and what mastering an item unlocks read `isMastered`, never
  `isLearned`: a relearning item keeps open what it opened.
- `itemState`: `locked` when the item is not unlocked by `unlockedItems`' rule (CUR-C06, without
  a place-type filter); else `mastered` (`isLearned`, GRD-C08: mastered and not relearning),
  `learning` (`isStudied`: `introducedAt` set, or a card with `reps > 1`), or `new`.
- `subtreeProgress` counts descendants only, each by its `itemState`; `unlocked` is every state but `locked`.
- `itemState` of a name item is `locked`, `new` or `learning`, never `mastered`.
- `tierCounts` skips name items; its keys stay the three `Tier`s.
- `tierCounts`: `learned` is `isLearned`, `learning` is studied and not `isLearned`; ids not in
  `items` are ignored. It does not look at lock state.
- `unlockedBy`: the item's children and the tier of the first; null when it has none.
- `itemState`, `subtreeProgress` and `unlockedBy` throw an `Error` for an id not in `items`.

### CUR-C08 The deeper-tier gate
Up: CUR-19, CUR-21, CUR-22

| Constant | Value | Meaning |
|---|---|---|
| `GATE_EARLY_COUNTRIES` | 8 | the countries with the most places (`countryPlaceCount`, unfiltered; ties by id), whose children open once the country itself is mastered |
| `GATE_WAVE1_MIN_PLACES` | 50 | a country with at least this many places (`countryPlaceCount`, unfiltered) is in the first wave |
| `GATE_WAVE1_MASTERED_COUNTRIES` | 60 | mastered countries that open a first-wave country's children |
| `GATE_WAVE2_MASTERED_COUNTRIES` | 150 | mastered countries that open every other country's children |
| `DEEPER_TIER_ORDER_OFFSET` | 3 | bands added to a place's difficulty, and to a region's outside the early countries, when ordering new items |

Live in `src/engine/config.ts`. In `src/engine/curriculum.ts`:

```ts
masteredCountryCount(curriculum, progress): number        // country items that isMastered; ids not in items ignored
isEarlyCountry(curriculum, countryItemId): boolean        // among the GATE_EARLY_COUNTRIES with the most places
countryGate(curriculum, countryItemId): number            // 0 for an early country, else 60 when countryPlaceCount >= 50, else 150
gateOpen(curriculum, progress, countryItemId): boolean    // masteredCountryCount >= countryGate
```

`isEarlyCountry`, `countryGate` and `gateOpen` throw an `Error` for an id that is not a country item.

### CUR-C09 Name items
Up: CUR-25, CUR-26, GRD-30, SES-30

`nameItemId(id)` = `name:<id>`; `isNameItemId(id)` is true for the `name:` prefix;
`nameCountryId(nameId)` is the country's item id, `country:<id>`. `buildCurriculum` adds one item
per country, after the places, in country order:

```ts
{ id: 'name:<id>', tier: 'name', parent: 'country:<id>', children: [], countryId: 'country:<id>',
  difficulty: /* the country's */, center: /* the country's */ }
```

The name item is not in its country's `children`, so `subtreeProgress`, `unlockedBy`, the deeper-tier
gate, placement and test-out never see it. In `src/engine/curriculum.ts`.

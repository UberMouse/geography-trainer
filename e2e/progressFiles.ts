import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { GATE_WAVE1_MASTERED_COUNTRIES } from '../src/engine/config';
import { buildCurriculum, countryItemId, curriculumRegions } from '../src/engine/curriculum';
import type { Country, Place } from '../src/engine/types';
import { FILE_FORMAT, FILE_VERSION } from '../src/storage/progressFile';
import { DAY } from './common';

// Progress files in the export format Settings imports, for the specs that start from stored progress.

/** A progress row at `rung` with one card, last reviewed 5 days ago and due `dueInDays` from now. */
export function progressRow(
  itemId: string,
  rung: number,
  {
    dueInDays,
    l3PassDays = [],
    introducedAt,
  }: { dueInDays: number; l3PassDays?: string[]; introducedAt: number | null },
) {
  const now = Date.now();
  const card = {
    due: now + dueInDays * DAY,
    stability: 30,
    difficulty: 5,
    scheduled_days: 30,
    learning_steps: 0,
    reps: 4,
    lapses: 0,
    state: 2,
    last_review: now - 5 * DAY,
  };
  return {
    itemId,
    rung,
    highestRung: rung,
    cards: { [rung]: card },
    l3PassDays,
    inL3Lapse: false,
    introducedAt,
  };
}

/** A progress file in the export format Settings imports, holding `progress` and nothing else. */
export async function writeProgressFile(path: string, progress: ReturnType<typeof progressRow>[]) {
  const file = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    exportedAt: new Date().toISOString(),
    progress,
    answers: [],
    placementsDone: [],
  };
  await writeFile(path, JSON.stringify(file));
}

/** A mastered row: L3 passed on two different days, introduced long ago, next due in 30 days. */
export const masteredRow = (itemId: string) =>
  progressRow(itemId, 3, {
    dueInDays: 30,
    l3PassDays: ['2026-01-10', '2026-01-20'],
    introducedAt: Date.now() - 60 * DAY,
  });

/** The committed countries' ids, fewest places first (ties by id). */
const COUNTRIES_BY_PLACES: string[] = (
  JSON.parse(
    readFileSync(new URL('../public/data/countries.topo.json', import.meta.url), 'utf8'),
  ) as {
    objects: { countries: { geometries: { id: string; properties: { places: number } }[] } };
  }
).objects.countries.geometries
  .map((g) => ({ id: g.id, places: g.properties.places }))
  .sort((a, b) => a.places - b.places || (a.id < b.id ? -1 : 1))
  .map((c) => c.id);

/**
 * Mastered rows, not due, for the `n` countries with the fewest places (none of them the United
 * States or Germany). They have far fewer than GATE_WAVE1_MIN_PLACES places, so their own gate
 * (CUR-21) stays shut, and with Germany (a first-wave country, not one of the early eight)
 * mastered too, `n` of GATE_WAVE1_MASTERED_COUNTRIES - 1 or more opens Germany's.
 */
function gateOpeningRows(n: number) {
  return COUNTRIES_BY_PLACES.filter((id) => id !== 'united-states' && id !== 'germany')
    .slice(0, n)
    .map((id) => masteredRow(`country:${id}`));
}

/**
 * A progress file whose session's first questions are the name cards of `countryIds`, in this
 * order (most overdue first): each country is mastered and not due, its name card due, and every
 * other country is introduced and not due. Use countries whose own gate stays shut (CUR-21), so
 * nothing but the name cards is due or new.
 */
export async function writeDueNameCards(path: string, countryIds: readonly string[]) {
  const old = Date.now() - 60 * DAY;
  const mastered = countryIds.map((id) => `country:${id}`);
  await writeProgressFile(path, [
    ...mastered.map(masteredRow),
    ...introducedRows(COUNTRIES_BY_PLACES, new Set(mastered)),
    ...countryIds.map((id, i) =>
      progressRow(`name:${id}`, 1, { dueInDays: i - countryIds.length, introducedAt: old }),
    ),
  ]);
}

/** Rows introduced long ago and not due, at L1, for every country not in `skip`. */
const introducedRows = (countryIds: readonly string[], skip: ReadonlySet<string>) =>
  countryIds
    .map((id) => `country:${id}`)
    .filter((itemId) => !skip.has(itemId))
    .map((itemId) =>
      progressRow(itemId, 1, { dueInDays: 30, introducedAt: Date.now() - 60 * DAY }),
    );

/** A progress file in which `country:united-states` is mastered (L3 passed on two different days)
 * and nothing else is stored. It is one of the early countries (CUR-21), so its regions are open. */
export async function writeMasteredUnitedStates(path: string) {
  await writeProgressFile(path, [masteredRow('country:united-states')]);
}

/** `writeMasteredUnitedStates` with GATE_WAVE1_MASTERED_COUNTRIES countries mastered in all. */
export async function writeMasteredUnitedStatesGateOpen(path: string) {
  await writeProgressFile(path, [
    masteredRow('country:united-states'),
    ...gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES - 1),
  ]);
}

/** A progress file in which `country:china` is mastered and nothing else is stored. It is one of
 * the early countries (CUR-21), so its regions that hold places are open. */
export async function writeMasteredChina(path: string) {
  await writeProgressFile(path, [masteredRow('country:china')]);
}

/** A progress file in which `country:germany` is mastered and nothing else is stored: the only
 * mastered country, so its regions wait for the gate (CUR-21). */
export async function writeMasteredGermany(path: string) {
  await writeProgressFile(path, [masteredRow('country:germany')]);
}

/**
 * A progress file with Germany mastered and its gate (CUR-21) open, GATE_WAVE1_MASTERED_COUNTRIES
 * countries mastered in all, and every other country introduced long ago and not due: no new
 * country is left, so the new items are Germany's regions.
 */
export async function writeMasteredGermanyNoNewCountry(path: string) {
  const mastered = [
    masteredRow('country:germany'),
    ...gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES - 1),
  ];
  const introduced = introducedRows(COUNTRIES_BY_PLACES, new Set(mastered.map((r) => r.itemId)));
  await writeProgressFile(path, [...mastered, ...introduced]);
}

/** The committed countries of difficulty band 1 (CUR-C03), as the app's curriculum bands them. */
function band1Countries(): string[] {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'));
  const topo = read('countries.topo.json') as {
    objects: {
      countries: {
        geometries: {
          id: string;
          properties: Omit<Country, 'id' | 'regions'> & { regions?: string[] };
        }[];
      };
    };
  };
  const countries = topo.objects.countries.geometries.map((g): Country => ({
    ...g.properties,
    id: g.id,
    regions: g.properties.regions ?? [],
  }));
  const places = read('places.json') as Place[];
  const curriculum = buildCurriculum(countries, curriculumRegions(countries, places), places);
  return countries
    .filter((c) => curriculum.items.get(countryItemId(c.id))!.difficulty === 1)
    .map((c) => c.id);
}

/**
 * A progress file with the United States, one of the early countries (CUR-21), mastered and the
 * only mastered country, and every other country of difficulty band 1 introduced long ago and not
 * due: no new band-1 country is left.
 */
export async function writeMasteredUnitedStatesNoNewBand1(path: string) {
  const introduced = introducedRows(band1Countries(), new Set(['country:united-states']));
  await writeProgressFile(path, [masteredRow('country:united-states'), ...introduced]);
}

/** Countries introduced today in `writeUnitedStatesOnePassFromMastery`, so no new item is due.
 * Not Germany, which the Germany fixtures store a row of their own for. */
const INTRODUCED_TODAY = [
  'thailand',
  'france',
  'spain',
  'italy',
  'japan',
  'china',
  'india',
  'brazil',
  'canada',
  'mexico',
  'australia',
  'egypt',
  'kenya',
  'peru',
  'chile',
];

/** Rows for the countries introduced today, none due: they use up today's new-item slots. */
const introducedTodayRows = () =>
  INTRODUCED_TODAY.map((id) =>
    progressRow(`country:${id}`, 1, { dueInDays: 30, introducedAt: Date.now() }),
  );

/**
 * A progress file whose session's first three questions are, in this order (most overdue first): `country:norway` due at L1, `country:sweden` at L2, `country:portugal` at L3. Today's
 * 15 new items are used up by other countries, so nothing new is asked.
 */
export async function writeOneDueAtEachRung(path: string) {
  const old = Date.now() - 60 * DAY;
  await writeProgressFile(path, [
    progressRow('country:norway', 1, { dueInDays: -3, introducedAt: old }),
    progressRow('country:sweden', 2, { dueInDays: -2, introducedAt: old }),
    progressRow('country:portugal', 3, { dueInDays: -1, introducedAt: old }),
    ...introducedTodayRows(),
  ]);
}

/** A progress file whose session is one question: `country:argentina`, due at L1 (a choice).
 * Today's 15 new items are used up by countries that are not yet due. */
export async function writeOneCountryDueAtL1(path: string) {
  await writeProgressFile(path, [
    progressRow('country:argentina', 1, { dueInDays: -1, introducedAt: Date.now() - 60 * DAY }),
    ...introducedTodayRows(),
  ]);
}

/** A progress file whose session's first question is `country:argentina`, due at L3 (a tap). */
export async function writeOneCountryDueAtL3(path: string) {
  await writeProgressFile(path, [
    progressRow('country:argentina', 3, { dueInDays: -1, introducedAt: Date.now() - 60 * DAY }),
    ...introducedTodayRows(),
  ]);
}

/**
 * A progress file whose session is one question: `country:united-states` due at L3, one pass on
 * another day from mastery. Today's 15 new items are used up by countries that are not yet due.
 * GATE_WAVE1_MASTERED_COUNTRIES other countries are mastered and not due; the United States is
 * an early country (CUR-21), so its gate is open when it is mastered either way.
 */
export async function writeUnitedStatesOnePassFromMastery(path: string) {
  await writeProgressFile(path, [
    progressRow('country:united-states', 3, {
      dueInDays: -1,
      l3PassDays: ['2026-01-10'],
      introducedAt: Date.now() - 60 * DAY,
    }),
    ...gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES),
    ...introducedTodayRows(),
  ]);
}

/**
 * A progress file whose session is two questions: `region:germany.bayern` due at L3, one pass
 * from mastery, then `country:argentina` due at L3 (a country elsewhere). Germany is mastered
 * with its gate (CUR-21) shut, so of its regions only Bayern, already answered, is unlocked
 * (CUR-22). Today's 15 new items are used up by other countries.
 */
export async function writeBayernOnePassFromMastery(path: string) {
  await writeProgressFile(path, [
    progressRow('country:germany', 3, {
      dueInDays: 30,
      l3PassDays: ['2026-01-10', '2026-01-20'],
      introducedAt: Date.now() - 60 * DAY,
    }),
    progressRow('region:germany.bayern', 3, {
      dueInDays: -2,
      l3PassDays: ['2026-01-10'],
      introducedAt: Date.now() - 60 * DAY,
    }),
    progressRow('country:argentina', 3, {
      dueInDays: -1,
      l3PassDays: ['2026-01-10'],
      introducedAt: Date.now() - 60 * DAY,
    }),
    ...introducedTodayRows(),
  ]);
}

/**
 * A progress file whose session is two questions, both due at L3 and one pass from mastery:
 * `country:germany`, due 2 days ago so asked first, then `secondId`, the country with the
 * (GATE_WAVE1_MASTERED_COUNTRIES - 1)th fewest places, due 1 day ago.
 * GATE_WAVE1_MASTERED_COUNTRIES - 2 other countries are mastered and not due, so Germany's gate
 * (CUR-21) is still shut when it is mastered and opens with the second answer.
 * Today's 15 new items are used up by countries that are not yet due.
 */
export async function writeGermanyThenGateOpener(path: string): Promise<{ secondId: string }> {
  const onePass = (itemId: string, dueInDays: number) =>
    progressRow(itemId, 3, {
      dueInDays,
      l3PassDays: ['2026-01-10'],
      introducedAt: Date.now() - 60 * DAY,
    });
  const rows = gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES - 1);
  const secondId = rows.pop()!.itemId;
  await writeProgressFile(path, [
    onePass('country:germany', -2),
    onePass(secondId, -1),
    ...rows,
    ...introducedTodayRows(),
  ]);
  return { secondId };
}

/** The countries the seeded finished session asked besides the United States, with the rung each was at. */
export const ASKED = [
  { id: 'afghanistan', rung: 2 },
  { id: 'algeria', rung: 3 },
  { id: 'angola', rung: 2 },
] as const;

/**
 * A progress file for a finished session (`seedFinishedSessionRun`): `country:united-states`
 * mastered and the `ASKED` countries answered, so none is due again. Today's 15 new items are used
 * up by countries that are not yet due. GATE_WAVE1_MASTERED_COUNTRIES other countries are mastered
 * and not due, so the United States' gate (CUR-21) was open before the session.
 */
export async function writeMasteredUnitedStatesFinishedSession(path: string) {
  await writeProgressFile(path, [
    masteredRow('country:united-states'),
    ...gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES),
    ...ASKED.map(({ id, rung }) =>
      progressRow(`country:${id}`, rung, { dueInDays: 3, introducedAt: Date.now() - 60 * DAY }),
    ),
    ...introducedTodayRows(),
  ]);
}

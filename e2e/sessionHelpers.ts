import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { GATE_WAVE1_MASTERED_COUNTRIES, MC_FAST_MS } from '../src/engine/config';
import { buildCurriculum, countryItemId, curriculumRegions } from '../src/engine/curriculum';
import type { Country, Place } from '../src/engine/types';
import { HOLD_MS } from '../src/maps/globeOptions';
import { globeHooked, hook, type LngLat } from './globeHook';
import { pointer } from './press';
import { advanceClock, expect, type ConsoleMessage, type Page } from './test';

// Shared by the Session and Home specs: answering questions the way a learner would.

export const WAIT = { timeout: 30_000 };

export const question = (page: Page, testId = 'session-question') => page.getByTestId(testId);
export const summary = (page: Page) => page.getByRole('heading', { name: /^Session done:/ });

export async function tap(page: Page, isMobile: boolean, x: number, y: number) {
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

export interface Question {
  itemId: string;
  name: string;
  rung: number;
  /** The target's answer point (a place's point), from the dev build's `data-answer`. */
  answer: LngLat;
}

/** What the current question is, once it has rendered. */
export async function current(page: Page, testId = 'session-question'): Promise<Question> {
  const el = question(page, testId);
  await expect(el).toBeVisible(WAIT);
  const [lng, lat] = (await el.getAttribute('data-answer'))!.split(',').map(Number);
  return {
    itemId: (await el.getAttribute('data-item-id'))!,
    name: (await el.getAttribute('data-item-name'))!,
    rung: Number(await el.getAttribute('data-rung')),
    answer: [lng!, lat!],
  };
}

/** The zoom a tap is aimed at: about a km a pixel, so a tap lands inside a small target. */
export const AIM_ZOOM = 6;

/**
 * Taps `at` on the app's globe, aimed with the test hook: the camera first jumps there (stopping
 * any flight), so the point faces the viewer, then the tap lands where the hook projects it.
 */
export async function tapGlobe(page: Page, isMobile: boolean, at: LngLat) {
  await globeHooked(page);
  await hook.jumpTo(page, at, AIM_ZOOM);
  const { x, y } = await hook.project(page, at);
  await tap(page, isMobile, x, y);
}

/**
 * Presses and holds `at` on the app's globe, aimed as `tapGlobe` is, until the hold has filled and
 * answered (GLB-C20), then lets go. The ring is in the page from the press (hidden for the first HOLD_RING_DELAY_MS) and goes when
 * the hold fires, so the helper waits for both (on a loaded machine a timed wait can let go first). Only a
 * globe that takes holds can be held: a press that starts no ring fails here.
 */
export async function holdGlobe(page: Page, isMobile: boolean, at: LngLat) {
  await globeHooked(page);
  await hook.jumpTo(page, at, AIM_ZOOM);
  const { x, y } = await hook.project(page, at);
  const finger = await pointer(page, isMobile);
  await finger.down(x, y);
  const ring = page.getByTestId('hold-ring');
  await expect(ring).toBeAttached();
  await expect(ring).toHaveCount(0, { timeout: HOLD_MS * 10 });
  await finger.up();
}

/** The point opposite `at` on the Earth: as far off as a tap can be. */
export const antipode = ([lng, lat]: LngLat): LngLat => [lng > 0 ? lng - 180 : lng + 180, -lat];

/**
 * Answers the current question correctly: the named option for the choice question (L1) or a hold
 * on the answer point (L2, L3). With `miss` it answers wrongly: another option (L1) or a hold at
 * the answer point's antipode. Then waits for the reveal. With `slow`, an L1 answer waits out
 * MC_FAST_MS first, so a right one is Good (a faster one is Easy).
 */
export async function answer(page: Page, isMobile: boolean, q: Question, { miss = false, slow = false } = {}) {
  if (q.rung === 1) {
    // A learner thinking it over: the page's clock moves on, no real waiting.
    if (slow) await advanceClock(page, MC_FAST_MS + 250);
    const group = page.getByRole('group', { name: 'Options' });
    const name = miss
      ? (await group.getByRole('button').allInnerTexts()).map((n) => n.trim()).find((n) => n !== q.name)!
      : q.name;
    await group.getByRole('button', { name, exact: true }).click();
  } else {
    await holdGlobe(page, isMobile, miss ? antipode(q.answer) : q.answer);
  }
  await expect(page.getByRole('status')).toContainText(/Correct|Incorrect/);
}

export const next = (page: Page) => page.getByRole('button', { name: 'Next' }).click();

const IMPORTED_FLAG = 'e2e-progress-imported';

/**
 * Has the app import `parsed` (a progress file's contents) before it first renders (STO-C12), on
 * the test's first page load only: a reload keeps the progress made since.
 */
export async function importAtStart(page: Page, parsed: unknown) {
  await page.addInitScript(
    ([flag, file]) => {
      const g = globalThis as unknown as {
        sessionStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void };
        __importProgress?: unknown;
      };
      if (g.sessionStorage.getItem(flag)) return;
      g.sessionStorage.setItem(flag, '1');
      g.__importProgress = file;
    },
    [IMPORTED_FLAG, parsed] as const,
  );
}

/**
 * Starts the test on `url` with the progress file at `path` stored, in one page load. On Home it
 * waits for the numbers; elsewhere the caller waits for what it came for.
 */
export async function startWithProgress(page: Page, path: string, url = '/') {
  await importAtStart(page, JSON.parse(readFileSync(path, 'utf8')));
  // src/main.tsx logs this and renders anyway when the import fails.
  let failed = false;
  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() === 'error' && msg.text().includes('Importing the progress at start failed'))
      failed = true;
  };
  page.on('console', onConsole);
  try {
    await page.goto(url);
    // The app renders only once the boot import settles.
    await expect(
      page.locator('#root > *').first(),
      `the app rendered after the boot import of ${path}`,
    ).toBeAttached(WAIT);
  } finally {
    page.off('console', onConsole);
  }
  if (failed) throw new Error(`The boot import of the progress file ${path} failed`);
  if (url === '/') await expect(page.getByTestId('today-new')).toBeVisible(WAIT);
}

const DAY = 24 * 60 * 60 * 1000;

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
    format: 'geography-trainer-progress',
    version: 3,
    exportedAt: new Date().toISOString(),
    progress,
    answers: [],
    placementsDone: [],
  };
  await writeFile(path, JSON.stringify(file));
}

/** A mastered row: L3 passed on two different days, introduced long ago, next due in 30 days. */
const masteredRow = (itemId: string) =>
  progressRow(itemId, 3, {
    dueInDays: 30,
    l3PassDays: ['2026-01-10', '2026-01-20'],
    introducedAt: Date.now() - 60 * DAY,
  });

/** The committed countries' ids, fewest places first (ties by id). */
const COUNTRIES_BY_PLACES: string[] = (
  JSON.parse(readFileSync(new URL('../public/data/countries.topo.json', import.meta.url), 'utf8')) as {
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

/** The name question's text field, and the countries "did you mean" offers back. */
export const nameField = (page: Page) => page.getByRole('textbox', { name: 'Country name' });
export const didYouMean = (page: Page) =>
  page.getByRole('group', { name: 'Did you mean' }).getByRole('button');

/** Rows introduced long ago and not due, at L1, for every country not in `skip`. */
const introducedRows = (countryIds: readonly string[], skip: ReadonlySet<string>) =>
  countryIds
    .map((id) => `country:${id}`)
    .filter((itemId) => !skip.has(itemId))
    .map((itemId) => progressRow(itemId, 1, { dueInDays: 30, introducedAt: Date.now() - 60 * DAY }));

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
  const mastered = [masteredRow('country:germany'), ...gateOpeningRows(GATE_WAVE1_MASTERED_COUNTRIES - 1)];
  const introduced = introducedRows(COUNTRIES_BY_PLACES, new Set(mastered.map((r) => r.itemId)));
  await writeProgressFile(path, [...mastered, ...introduced]);
}

/** The committed countries of difficulty band 1 (CUR-C03), as the app's curriculum bands them. */
function band1Countries(): string[] {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'));
  const topo = read('countries.topo.json') as {
    objects: { countries: { geometries: { id: string; properties: Omit<Country, 'id' | 'regions'> & { regions?: string[] } }[] } };
  };
  const countries = topo.objects.countries.geometries.map(
    (g): Country => ({ ...g.properties, id: g.id, regions: g.properties.regions ?? [] }),
  );
  const places = read('places.json') as Place[];
  const curriculum = buildCurriculum(countries, curriculumRegions(countries, places), places);
  return countries.filter((c) => curriculum.items.get(countryItemId(c.id))!.difficulty === 1).map((c) => c.id);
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
  INTRODUCED_TODAY.map((id) => progressRow(`country:${id}`, 1, { dueInDays: 30, introducedAt: Date.now() }));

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
    progressRow(itemId, 3, { dueInDays, l3PassDays: ['2026-01-10'], introducedAt: Date.now() - 60 * DAY });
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
const ASKED = [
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

/**
 * Saves (SES-C05) the run of a session that just ended at its summary, 4 of 4 right, with
 * nothing left to ask and the United States unlocked by it. The page must already be on the app's
 * origin, and the session not yet open: the Session page reads this once, as it mounts.
 */
export async function seedFinishedSessionRun(page: Page) {
  const run = {
    queue: [],
    answered: 4,
    graded: 4,
    correct: 4,
    asks: Object.fromEntries(
      ['united-states', ...ASKED.map(({ id }) => id)].map((id) => [`country:${id}`, 1]),
    ),
    itemTotal: ASKED.length + 1,
  };
  await saveSessionRun(page, { run, mastered: ['country:united-states'], testable: ['country:united-states'] });
}

/**
 * Saves (SES-C05) the run of a session of 21 questions with 20 answered (15 right) and
 * `country:argentina` the last one to ask (due at L1: `writeOneCountryDueAtL1`). The page must
 * already be on the app's origin, and the session not yet open. `asks` lists only the country
 * still queued, so after its answer a reload finds progress for every item asked.
 */
export async function seedRunAtLastQuestion(page: Page) {
  const run = {
    queue: [{ itemId: 'country:argentina', rung: 1 }],
    answered: 20,
    graded: 20,
    correct: 15,
    asks: { 'country:argentina': 0 },
    itemTotal: 21,
  };
  await saveSessionRun(page, { run, mastered: [], testable: [] });
}

/** Stores `saved` as the tab's kept session for today. The local day is worked out in the page, as the app does. */
async function saveSessionRun(page: Page, saved: object) {
  await page.evaluate((value) => {
    const now = new Date();
    const dayKey = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    sessionStorage.setItem('geography-trainer:session-run', JSON.stringify({ dayKey, ...value }));
  }, saved);
}

/** Every row of the progress and answers stores of the app's database. */
export async function stored(page: Page) {
  return page.evaluate(async () => {
    const g = globalThis as unknown as {
      indexedDB: {
        databases(): Promise<{ name: string }[]>;
        open(name: string): {
          result: {
            transaction(stores: string[]): {
              objectStore(name: string): { getAll(): { result: unknown; onsuccess: () => void } };
            };
            close(): void;
          };
          onsuccess: () => void;
        };
      };
    };
    const name = (await g.indexedDB.databases())[0]!.name;
    const open = g.indexedDB.open(name);
    const db = await new Promise<typeof open.result>((done) => {
      open.onsuccess = () => done(open.result);
    });
    const all = async (store: string) => {
      const request = db.transaction([store]).objectStore(store).getAll();
      await new Promise<void>((done) => {
        request.onsuccess = () => done();
      });
      return request.result;
    };
    const rows = { progress: await all('progress'), answers: await all('answers') };
    db.close();
    return JSON.stringify(rows);
  });
}

import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NeAdmin1, NeUnit } from '../lib/natural-earth';
import { type BuildOptions, buildFacts, reportLines } from './build';
import type { CountryFacts, FlagCredit, RegionFacts } from './emit';
import { FACTBOOK_TREE_URL, factbookFileUrl } from './factbook';
import { type FixtureCountry, writeDataDir } from './fixtures/place-data';
import type { FactsHttp } from './http';
import { COUNTRY_WIKIDATA, FACTBOOK_CODE } from './tables';
import { WIKIDATA_SPARQL_URL } from './wikidata';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const FRANCE_THUMB =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag_of_France.svg/250px-Flag_of_France.svg.png';
type Pages = Record<string, { imageinfo?: Array<Record<string, unknown>> }>;

// England is its one unit's item; France the table's, though its unit names another; Germany's
// regions match one row (Bayern), two rows located in two common items (Elsass), and none.
const COUNTRIES: FixtureCountry[] = [
  { id: 'england', name: 'England', ne: ['ENG'], at: [0, 52] },
  { id: 'france', name: 'France', ne: ['FRA'], at: [2, 46] },
  {
    id: 'germany',
    name: 'Germany',
    ne: ['DEU'],
    at: [10, 52],
    regions: [
      { id: 'germany.bayern', name: 'Bayern', at: [11, 49] },
      { id: 'germany.elsass', name: 'Elsass', at: [7, 48] },
      { id: 'germany.empty', name: 'Empty', at: [20, 49] },
    ],
  },
  // Every other table country, with the territory that shows a display name.
  ...Object.keys(COUNTRY_WIKIDATA)
    .filter((id) => id !== 'france')
    .map((id, i) => ({
      id,
      name: id === 'saint-helena' ? 'Saint Helena' : id,
      ne: [],
      at: [-170 + 4 * i, -60] as [number, number],
      ...(id === 'saint-helena' ? { sovereign: 'United Kingdom' } : {}),
    })),
];
const NE: BuildOptions['ne'] = {
  mapUnits: [
    { code: 'ENG', wikidata: 'Q21' },
    { code: 'FRA', wikidata: 'Q90' },
    { code: 'DEU', wikidata: 'Q183' },
  ] as NeUnit[],
  admin1: [
    { label: [11, 49], wikidata: 'Q980' },
    { label: [7.5, 48.5], wikidata: 'Q12717' },
    { label: [6.5, 47.5], wikidata: 'Q12722' },
    { label: [20, 49] },
  ] as NeAdmin1[],
};

const binding = (item: string, prop: string, value: Record<string, string>) => ({
  item: { type: 'uri', value: `http://www.wikidata.org/entity/${item}` },
  prop: { type: 'literal', value: prop },
  value,
});

/** `value` with each `from` file name, plain or URI-encoded, replaced by its `to`. */
function renamed<T>(value: T, renames: Record<string, string>): T {
  const encode = (name: string) =>
    encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29');
  let json = JSON.stringify(value);
  for (const [from, to] of Object.entries(renames)) {
    json = json.replaceAll(from, to).replaceAll(encode(from), encode(to));
  }
  return JSON.parse(json) as T;
}

/**
 * Answers every request from the fixtures, recording each; `editPages` changes Commons' answer,
 * and `renames` renames flag files in the Wikidata and Commons answers.
 */
function fakeHttp(
  fail?: string,
  editPages?: (pages: Pages) => void,
  renames: Record<string, string> = {},
): FactsHttp & { requests: string[]; queries: string[] } {
  const requests: string[] = [];
  const queries: string[] = [];
  const answer = <T>(url: string, value: () => T): Promise<T> => {
    requests.push(url);
    if (fail && url.startsWith(fail)) return Promise.reject(new Error(`fetching ${url}: HTTP 503`));
    return Promise.resolve(value());
  };
  return {
    requests,
    queries,
    postForm: (url, form) => {
      queries.push(form.query!);
      return answer(url, () => {
        if (form.query!.includes('p:P131')) return fixture('wikidata-located-in.json');
        const facts = fixture('wikidata-facts.json') as { results: { bindings: unknown[] } };
        facts.results.bindings.push(
          binding('Q34497', 'P41', {
            type: 'uri',
            value:
              'http://commons.wikimedia.org/wiki/Special:FilePath/Flag%20of%20Saint%20Helena.svg',
          }),
          // FR names France's file, but FACTBOOK_CODE gives Saint Helena sh, which the archive lacks.
          binding('Q34497', 'P901', { type: 'literal', value: 'FR' }),
        );
        return renamed(facts, renames);
      });
    },
    getJson: (url) =>
      answer(url, () => {
        if (url === FACTBOOK_TREE_URL) return fixture('factbook-tree.json');
        const licences = fixture('commons-licences.json') as { query: { pages: Pages } };
        licences.query.pages['5'] = {
          title: 'File:Flag of Saint Helena.svg',
          imageinfo: [
            {
              extmetadata: { LicenseShortName: { value: 'CC BY-SA 3.0' } },
              thumburl: 'https://thumb.wikimedia.org/250px-Flag_of_Saint_Helena.svg.png',
            },
          ],
        } as Pages[string];
        editPages?.(licences.query.pages);
        return renamed(licences, renames);
      }),
    getCached: (url) =>
      answer(url, () =>
        url === factbookFileUrl('europe/fr.json')
          ? Buffer.from(JSON.stringify(fixture('factbook-fr.json')))
          : PNG,
      ),
  };
}

let root: string;
let dataDir: string;
let factsDir: string;
const options = (http: FactsHttp): BuildOptions => ({
  dataDir,
  factsDir,
  stagingParent: join(root, 'cache'),
  http,
  ne: NE,
  tables: { countries: COUNTRY_WIKIDATA, regions: {}, factbook: FACTBOOK_CODE },
  now: new Date('2026-12-19T10:00:00Z'),
});
/** `base` with its region table replaced. */
const withRegionTable = (
  base: BuildOptions,
  regions: BuildOptions['tables']['regions'],
): BuildOptions => ({ ...base, tables: { ...base.tables, regions } });
const readJson = async <T>(path: string): Promise<T> =>
  JSON.parse(await readFile(join(factsDir, path), 'utf8')) as T;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'build-facts-'));
  dataDir = join(root, 'data');
  factsDir = join(root, 'facts');
  await writeDataDir(dataDir, COUNTRIES);
  await mkdir(join(root, 'cache'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('[FCT-09] the facts build reads the committed place data', () => {
  it('writes one entry per country and a region facts file per regions-tier country, and leaves the data alone', async () => {
    const before = await readFile(join(dataDir, 'countries.topo.json'), 'utf8');
    const http = fakeHttp();
    const result = await buildFacts(options(http));
    expect(result.problems).toEqual([]);

    const countries = await readJson<CountryFacts[]>('countries.json');
    expect(countries.map((c) => c.id)).toEqual(COUNTRIES.map((c) => c.id).sort());
    expect(await readdir(join(factsDir, 'regions'))).toEqual(['germany.json']);
    expect((await readJson<RegionFacts[]>('regions/germany.json')).map((r) => r.id)).toEqual([
      'germany.bayern',
      'germany.elsass',
      'germany.empty',
    ]);

    expect(await readFile(join(dataDir, 'countries.topo.json'), 'utf8')).toBe(before);
    expect((await readdir(dataDir)).sort()).toEqual(['countries.topo.json', 'regions']);
    const hosts = new Set(http.requests.map((u) => new URL(u).host));
    expect([...hosts].sort()).toEqual([
      'api.github.com',
      'commons.wikimedia.org',
      'query.wikidata.org',
      'raw.githubusercontent.com',
      'thumb.wikimedia.org',
      'upload.wikimedia.org',
    ]);
  });
});

describe('[FCT-10, FCT-11, FCT-12] the facts of each item', () => {
  it('matches the items, takes their facts and keeps the flags their licences allow', async () => {
    const result = await buildFacts(options(fakeHttp()));
    expect(result.problems).toEqual([]);
    const countries = new Map(
      (await readJson<CountryFacts[]>('countries.json')).map((c) => [c.id, c]),
    );
    expect(countries.get('france')).toEqual({
      id: 'france',
      wikidata: 'Q142',
      flag: 'flags/france.png',
      capitals: ['Paris'],
      currencies: ['CFP Franc', 'euro'],
      languages: ['French'],
      industries:
        'machinery, chemicals, automobiles, metallurgy, aircraft, electronics, textiles, food processing, tourism',
      exports: 'aircraft, cars, packaged medicine, gas turbines, vehicle parts/accessories (2023)',
      resources: expect.stringMatching(/^metropolitan France: coal, .*, clay$/),
    });
    // No Factbook entry, and an unknown flag licence: nothing borrowed from anywhere.
    expect(countries.get('england')).toEqual({
      id: 'england',
      wikidata: 'Q21',
      flag: null,
      capitals: ['London'],
      currencies: ['pound sterling'],
      languages: ['English'],
      industries: null,
      exports: null,
      resources: null,
    });
    expect(countries.get('germany')).toMatchObject({ wikidata: 'Q183', capitals: [], flag: null });

    // A region keeps only its capitals; Bavaria's flag is the first of its two by file name.
    expect(await readJson('regions/germany.json')).toEqual([
      {
        id: 'germany.bayern',
        wikidata: 'Q980',
        flag: 'flags/germany.bayern.png',
        capitals: ['Munich'],
      },
      { id: 'germany.elsass', wikidata: null, flag: null, capitals: [] },
      { id: 'germany.empty', wikidata: null, flag: null, capitals: [] },
    ]);

    expect(await readJson<FlagCredit[]>('flags.json')).toEqual([
      {
        file: 'flags/france.png',
        name: 'France',
        commons: 'Flag of France.svg',
        licence: 'Public domain',
        artist: 'Original: Unknown Vector: SKopp',
      },
      {
        file: 'flags/germany.bayern.png',
        name: 'Bayern, Germany',
        commons: 'Flag of Bavaria (lozengy).svg',
        licence: 'Public domain',
        artist: 'diese Datei: Jwnabd',
      },
      {
        file: 'flags/saint-helena.png',
        name: 'Saint Helena (UK)',
        commons: 'Flag of Saint Helena.svg',
        licence: 'CC BY-SA 3.0',
        artist: null,
      },
    ]);
    expect([...(await readFile(join(factsDir, 'flags', 'france.png')))]).toEqual([...PNG]);
    expect((await readdir(join(factsDir, 'flags'))).sort()).toEqual([
      'france.png',
      'germany.bayern.png',
      'saint-helena.png',
    ]);

    expect(result.byTable).toEqual(Object.keys(COUNTRY_WIKIDATA).sort());
    expect(result.manifest.regionsWithoutItem).toEqual([
      {
        id: 'germany.elsass',
        reason: 'rows Q12717, Q12722 are all located in several items: Q18677983, Q2982948',
      },
      {
        id: 'germany.empty',
        reason: 'its one admin-1 row has no Wikidata id',
      },
    ]);
    expect(result.manifest.flagsLeftOut).toEqual([
      { id: 'england', commons: 'Flag of England.svg', licence: null },
    ]);
  });

  it('[FCT-C01, FCT-C05] downloads each kept flag from its Commons thumbnail URL, as given', async () => {
    const http = fakeHttp();
    await buildFacts(options(http));
    const downloads = http.requests.filter((u) => u.endsWith('.png'));
    expect(downloads.sort()).toEqual([
      'https://thumb.wikimedia.org/250px-Flag_of_Saint_Helena.svg.png',
      FRANCE_THUMB,
      'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Flag_of_Bavaria_%28lozengy%29.svg/250px-Flag_of_Bavaria_%28lozengy%29.svg.png',
    ]);
    expect(http.requests.join('\n')).not.toContain('Special:FilePath');
  });

  it('[FCT-C05] leaves out a flag with a licence but no thumbnail URL, and reports it', async () => {
    const result = await buildFacts(
      options(fakeHttp(undefined, (pages) => delete pages['60739584']!.imageinfo![0]!.thumburl)),
    );
    expect(result.problems).toEqual([]);
    expect(result.manifest.flagsLeftOut).toEqual([
      { id: 'england', commons: 'Flag of England.svg', licence: null },
      { id: 'france', commons: 'Flag of France.svg', licence: 'Public domain' },
    ]);
    expect(result.flagReasons).toEqual(new Map([['france', 'no thumbnail']]));
    expect(reportLines(result, factsDir)).toContain(
      'flags left out (2):\n  england: Flag of England.svg, licence unknown\n  france: Flag of France.svg, licence Public domain, no thumbnail',
    );
    const countries = await readJson<CountryFacts[]>('countries.json');
    expect(countries.find((c) => c.id === 'france')!.flag).toBeNull();
    expect((await readJson<FlagCredit[]>('flags.json')).map((f) => f.file)).not.toContain(
      'flags/france.png',
    );
  });

  it('[FCT-12, FCT-C05] leaves out a GIF or JPEG flag without fetching it, and keeps an .Svg', async () => {
    const http = fakeHttp(undefined, undefined, {
      'Flag of Saint Helena.svg': 'Flag of Saint Helena.gif',
      'Flag of France.svg': 'Flag of France.JPG',
      'Flag of Bavaria (lozengy).svg': 'Flag of Bavaria (lozengy).Svg',
    });
    const result = await buildFacts(options(http));
    expect(result.problems).toEqual([]);
    expect(result.manifest.flagsLeftOut).toEqual([
      { id: 'england', commons: 'Flag of England.svg', licence: null },
      { id: 'france', commons: 'Flag of France.JPG', licence: 'Public domain' },
      { id: 'saint-helena', commons: 'Flag of Saint Helena.gif', licence: 'CC BY-SA 3.0' },
    ]);
    expect(reportLines(result, factsDir)).toContain(
      'flags left out (3):\n  england: Flag of England.svg, licence unknown\n  france: Flag of France.JPG, licence Public domain, not an SVG or PNG\n  saint-helena: Flag of Saint Helena.gif, licence CC BY-SA 3.0, not an SVG or PNG',
    );
    expect(http.requests.filter((u) => u.endsWith('.png'))).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Flag_of_Bavaria_%28lozengy%29.svg/250px-Flag_of_Bavaria_%28lozengy%29.svg.png',
    ]);
    expect(await readJson<FlagCredit[]>('flags.json')).toEqual([
      expect.objectContaining({
        file: 'flags/germany.bayern.png',
        commons: 'Flag of Bavaria (lozengy).Svg',
      }),
    ]);
  });

  it('[FCT-C01] fails naming a thumbnail URL on another host, and leaves public/facts/ unchanged', async () => {
    const foreign = 'https://evil.example/250px-Flag_of_France.svg.png';
    await mkdir(factsDir);
    await writeFile(join(factsDir, 'SOURCE.md'), 'committed');
    await expect(
      buildFacts(
        options(
          fakeHttp(undefined, (pages) => (pages['60739584']!.imageinfo![0]!.thumburl = foreign)),
        ),
      ),
    ).rejects.toThrow(`flag URL ${foreign} is not https://`);
    expect(await readdir(factsDir)).toEqual(['SOURCE.md']);
  });

  it('asks Wikidata for the countries’ and matched regions’ items, and P131 only for several-row regions', async () => {
    const http = fakeHttp();
    await buildFacts(options(http));
    const [located, facts] = http.queries;
    expect(located).toContain('VALUES ?item { wd:Q12717 wd:Q12722 }');
    expect(located).toContain('p:P131');
    expect(facts).toContain('wd:Q142 ');
    expect(facts).toContain('wd:Q980 ');
    expect(facts).not.toContain('wd:Q90 ');
    expect(facts).not.toContain('wd:Q12717');
  });

  it('[FCT-C03] takes a region row whose wikidataid is not an item id as having none, and reports it', async () => {
    const http = fakeHttp();
    const admin1 = [...NE.admin1, { label: [20, 49], wikidata: 'Q1 } #' }] as NeAdmin1[];
    const result = await buildFacts({ ...options(http), ne: { ...NE, admin1 } });
    expect(result.malformedRowIds).toEqual(['Q1 } #']);
    expect(result.manifest.regionsWithoutItem).toContainEqual({
      id: 'germany.empty',
      reason: 'none of its 2 admin-1 rows has a Wikidata id',
    });
    expect(http.queries.join('\n')).not.toContain('Q1 }');
  });

  it('[FCT-C02] takes a listed region’s item from the region table, whatever its rows say, with no P131 lookup', async () => {
    const http = fakeHttp();
    const regionTable = { 'germany.elsass': 'Q999', 'germany.bayern': 'Q1980' };
    const result = await buildFacts(withRegionTable(options(http), regionTable));
    expect(result.problems).toEqual([]);
    expect(result.regionsByTable).toEqual(['germany.bayern', 'germany.elsass']);
    expect(
      (await readJson<RegionFacts[]>('regions/germany.json')).map((r) => [r.id, r.wikidata]),
    ).toEqual([
      ['germany.bayern', 'Q1980'],
      ['germany.elsass', 'Q999'],
      ['germany.empty', null],
    ]);
    expect(result.manifest.regionsWithoutItem.map((r) => r.id)).toEqual(['germany.empty']);
    expect(http.queries.join('\n')).not.toContain('p:P131');
    expect(http.queries.at(-1)).toContain('wd:Q999 ');
    expect(reportLines(result, factsDir)).toContain(
      'regions matched by REGION_WIKIDATA (2): germany.bayern, germany.elsass',
    );
  });

  it('[FCT-10, FCT-C02] gives a region the table gives none no item, whatever its rows say, and leaves its rows out of the sharing', async () => {
    // Empty's one row carries Bayern's item too: they would share it, but the table gives Bayern none.
    const admin1 = NE.admin1.map<NeAdmin1>((row) =>
      row.wikidata ? row : { ...row, wikidata: 'Q980' },
    );
    const result = await buildFacts({
      ...withRegionTable(options(fakeHttp()), { 'germany.bayern': null }),
      ne: { ...NE, admin1 },
    });
    expect(result.problems).toEqual([]);
    expect(result.regionsByTable).toEqual([]);
    expect(
      (await readJson<RegionFacts[]>('regions/germany.json')).map((r) => [r.id, r.wikidata]),
    ).toEqual([
      ['germany.bayern', null],
      ['germany.elsass', null],
      ['germany.empty', 'Q980'],
    ]);
    expect(result.manifest.regionsWithoutItem).toContainEqual({
      id: 'germany.bayern',
      reason: 'the region table gives none',
    });
    expect(reportLines(result, factsDir)).toContain('regions matched by REGION_WIKIDATA (0): ');
  });

  it('[FCT-C02] fails naming a region table key that names no region, and leaves public/facts/ unchanged', async () => {
    await mkdir(factsDir);
    await writeFile(join(factsDir, 'SOURCE.md'), 'committed');
    const http = fakeHttp();
    await expect(
      buildFacts(withRegionTable(options(http), { 'germany.gone': 'Q1' })),
    ).rejects.toThrow('REGION_WIKIDATA names no such region: germany.gone');
    expect(await readdir(factsDir)).toEqual(['SOURCE.md']);
    expect(http.requests).toEqual([]);
  });

  it('takes the Factbook entry from FACTBOOK_CODE over the FIPS code', async () => {
    const result = await buildFacts(options(fakeHttp()));
    expect(result.manifest.withoutFactbook).toContain('saint-helena');
    expect(result.manifest.withoutFactbook).not.toContain('france');
    expect(result.manifest.counts.withFactbook).toBe(1);
  });
});

describe('[FCT-14] the output is ordered', () => {
  it('rebuilds byte for byte the same', async () => {
    await buildFacts(options(fakeHttp()));
    const first = await readFile(join(factsDir, 'countries.json'), 'utf8');
    const firstFlags = await readFile(join(factsDir, 'flags.json'), 'utf8');
    await buildFacts(options(fakeHttp()));
    expect(await readFile(join(factsDir, 'countries.json'), 'utf8')).toBe(first);
    expect(await readFile(join(factsDir, 'flags.json'), 'utf8')).toBe(firstFlags);
  });
});

describe('[FCT-15] a failed download fails the build', () => {
  it.each([
    WIKIDATA_SPARQL_URL,
    FACTBOOK_TREE_URL,
    factbookFileUrl('europe/fr.json'),
    'https://commons.wikimedia.org/w/api.php',
    FRANCE_THUMB,
  ])('leaves public/facts/ unchanged when %s fails', async (url) => {
    await mkdir(factsDir);
    await writeFile(join(factsDir, 'SOURCE.md'), 'committed');
    await expect(buildFacts(options(fakeHttp(url)))).rejects.toThrow(`fetching ${url}`);
    expect(await readdir(factsDir)).toEqual(['SOURCE.md']);
    expect(await readdir(join(root, 'cache'))).toEqual([]);
  });
});

describe('[FCT-16] SOURCE.md and the manifest', () => {
  it('give the build time, the Factbook commit and the counts', async () => {
    await buildFacts(options(fakeHttp()));
    const source = await readFile(join(factsDir, 'SOURCE.md'), 'utf8');
    expect(source).toContain('Built: 2026-12-19T10:00:00.000Z');
    expect(source).toContain(
      'Factbook archive: factbook/factbook.json at commit 144d6977b2b01ac1cbd220de754c0a005616760b',
    );
    const manifest = await readJson<{ counts: unknown }>('manifest.json');
    expect(manifest.counts).toEqual({
      countries: COUNTRIES.length,
      regions: 3,
      regionsWithoutItem: 2,
      flags: 3,
      withFactbook: 1,
    });
    expect(source).toContain(
      `- Countries: ${COUNTRIES.length}\n- Regions: 3\n- Regions with no item: 2\n- Items with a flag: 3\n- Countries with Factbook facts: 1\n`,
    );
  });
});

describe('[FCT-17] the review report', () => {
  it('lists the table matches, regions with no item, flags left out, countries with no Factbook entry, and validation', async () => {
    const result = await buildFacts(options(fakeHttp()));
    const report = reportLines(result, factsDir).join('\n');
    expect(report).toContain(`countries matched by COUNTRY_WIKIDATA (${result.byTable.length}): `);
    expect(report).toContain('regions matched by REGION_WIKIDATA (0): \n');
    expect(report).toContain('regions with no item (2):\n  germany.elsass: rows');
    expect(report).toContain(
      'flags left out (1):\n  england: Flag of England.svg, licence unknown',
    );
    expect(report).toMatch(/countries with no Factbook entry \(\d+\): .*england/);
    expect(report).toContain(`wrote ${factsDir}, validation passed`);
    expect(report).toContain('admin-1 Wikidata ids that are not item ids, taken as none (0): \n');
    expect(reportLines({ ...result, malformedRowIds: ['Q1 } #'] }, factsDir)).toContain(
      'admin-1 Wikidata ids that are not item ids, taken as none (1): "Q1 } #"',
    );
    expect(reportLines({ ...result, problems: ['p1'] }, factsDir).at(-1)).toBe(
      `validation failed (1), ${factsDir} left unchanged:\n  p1`,
    );
  });
});

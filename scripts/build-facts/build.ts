// The facts build's stages: match items, query Wikidata, the Factbook and Commons, then publish.
import type { NeAdmin1, NeUnit } from '../lib/natural-earth';
import { compareStrings } from '../lib/normalize';
import {
  type CountryFacts,
  type FactsManifest,
  type FlagCredit,
  type RegionFacts,
  factsFiles,
  flagPath,
  publishFacts,
} from './emit';
import { FACTBOOK_COMMIT, type FactbookFacts, fetchFactbook } from './factbook';
import { fetchFlag, fetchLicences, isAllowedLicence, isSvgOrPng } from './flags';
import type { FactsHttp } from './http';
import {
  type RegionMatch,
  countryItems,
  dropSharedItems,
  matchRegion,
  regionRows,
  regionTableItems,
} from './match';
import { type PlaceCountry, readPlaceData } from './place-data';
import { validateFactsDir } from './validate';
import { P, type Statements, fetchStatements, labelsOf, valuesOf } from './wikidata';

/** The hand-kept tables the build reads (FCT-C02): `tables.ts` has the real ones. */
export interface FactsTables {
  /** `COUNTRY_WIKIDATA`: the item of each country that is not exactly one map unit with an id. */
  countries: Readonly<Record<string, string>>;
  /**
   * `REGION_WIKIDATA` (FCT-C02): a region it lists takes its item, whatever its rows say; one it
   * gives `null` has no item.
   */
  regions: Readonly<Record<string, string | null>>;
  /** `FACTBOOK_CODE`: a country's Factbook code, where its FIPS code is not it. */
  factbook: Readonly<Record<string, string>>;
}

export interface BuildOptions {
  /** The committed place data, read only. */
  dataDir: string;
  /** The facts directory to replace. */
  factsDir: string;
  /** Where the staging directory goes: same filesystem as `factsDir`, outside `public/`. */
  stagingParent: string;
  http: FactsHttp;
  ne: { mapUnits: readonly NeUnit[]; admin1: readonly NeAdmin1[] };
  tables: FactsTables;
  now: Date;
}

export interface BuildResult {
  manifest: FactsManifest;
  /** The countries whose item came from `COUNTRY_WIKIDATA`. */
  byTable: string[];
  /** The regions whose item came from the region table, sorted; not those it gives none. */
  regionsByTable: string[];
  /** The regions' admin-1 `wikidataid` values that are not item ids, taken as no id. */
  malformedRowIds: string[];
  /** Why a flag in `manifest.flagsLeftOut` was left out, by id, when not for its licence alone. */
  flagReasons: Map<string, string>;
  /** Validation problems; empty when the facts directory was replaced. */
  problems: string[];
}

const byId = <T extends { id: string }>(a: T, b: T) => compareStrings(a.id, b.id);

type Country = PlaceCountry;
type Region = NonNullable<Country['regions']>[number] & { country: Country };

/** The Wikidata item of every country and region, by id. */
function matchItems(countries: readonly Country[], options: BuildOptions) {
  const { ne, tables } = options;
  const { items, byTable } = countryItems(countries, ne.mapUnits, tables.countries);
  const regions: Region[] = countries.flatMap((c) =>
    (c.regions ?? []).map((r) => ({ ...r, country: c })),
  );
  const fromTable = regionTableItems(
    regions.map((r) => r.id),
    tables.regions,
  );
  const rowsOf = new Map(
    regions
      .filter((r) => !fromTable.has(r.id))
      .map((r) => [r.id, regionRows(r.geometry, ne.admin1)]),
  );
  const malformedRowIds = [...new Set([...rowsOf.values()].flatMap((rows) => rows.malformed))].sort(
    compareStrings,
  );
  return { items, byTable, regions, fromTable, rowsOf, malformedRowIds };
}

/** Each region's item: the table's, else matched by its rows (needs Wikidata's `locatedIn`). */
async function matchRegions(
  http: FactsHttp,
  matched: ReturnType<typeof matchItems>,
): Promise<Map<string, RegionMatch>> {
  const { items, regions, fromTable, rowsOf } = matched;
  const severalRows = [...rowsOf.values()].filter((rows) => rows.count > 1);
  const locatedIn = await fetchStatements(
    http,
    severalRows.flatMap((rows) => rows.items),
    [P.locatedIn],
  );
  const countryItemSet = new Set(items.values());
  const byRows = dropSharedItems(
    new Map(
      [...rowsOf].map(([id, rows]) => [id, matchRegion(rows, locatedIn, countryItemSet)] as const),
    ),
    fromTable,
  );
  return new Map<string, RegionMatch>(
    regions.map((r) => {
      if (!fromTable.has(r.id)) return [r.id, byRows.get(r.id)!];
      const item = fromTable.get(r.id)!;
      return [r.id, item ? { item } : { item: null, reason: 'the region table gives none' }];
    }),
  );
}

/** Each country's Factbook facts: by the table's code, else by its FIPS 10-4 codes, the first the archive has. */
async function factbookFactsOf(
  http: FactsHttp,
  countries: readonly Country[],
  items: ReadonlyMap<string, string>,
  statements: Statements,
  factbookCodes: FactsTables['factbook'],
): Promise<(id: string) => FactbookFacts | undefined> {
  const candidates = new Map(
    countries.map((c) => {
      const fromTable = factbookCodes[c.id];
      const fips = valuesOf(statements, items.get(c.id)!, P.fips).map((code) => code.toLowerCase());
      return [c.id, fromTable ? [fromTable] : fips];
    }),
  );
  const factbook = await fetchFactbook(http, [...candidates.values()].flat());
  return (id) =>
    candidates
      .get(id)!
      .map((code) => factbook.get(code))
      .find((f) => f !== undefined);
}

/**
 * Flags: the first best-ranked image by file name, kept when it is an SVG or a PNG, Commons'
 * licence allows it and Commons gives a thumbnail to fetch.
 */
async function fetchFlags(
  http: FactsHttp,
  named: ReadonlyArray<{ id: string; item: string; name: string }>,
  statements: Statements,
) {
  const flagFile = new Map(
    named.flatMap(({ id, item }) => {
      const file = valuesOf(statements, item, P.flag)[0];
      return file ? [[id, file] as const] : [];
    }),
  );
  const licences = await fetchLicences(http, [...flagFile.values()]);
  const flagImages = new Map<string, Uint8Array>();
  const flags: FlagCredit[] = [];
  const flagsLeftOut: FactsManifest['flagsLeftOut'] = [];
  const flagReasons = new Map<string, string>();
  for (const { id, name } of named) {
    const commons = flagFile.get(id);
    if (!commons) continue;
    const { licence, artist, thumbUrl } = licences.get(commons)!;
    const allowed = isAllowedLicence(licence);
    const reason = !isSvgOrPng(commons)
      ? 'not an SVG or PNG'
      : allowed && !thumbUrl
        ? 'no thumbnail'
        : null;
    if (reason) flagReasons.set(id, reason);
    if (reason || !allowed || !thumbUrl) {
      flagsLeftOut.push({ id, commons, licence });
      continue;
    }
    flagImages.set(flagPath(id), await fetchFlag(http, thumbUrl));
    flags.push({ file: flagPath(id), name, commons, licence: licence!, artist });
  }
  return { flagImages, flags, flagsLeftOut, flagReasons };
}

export async function buildFacts(options: BuildOptions): Promise<BuildResult> {
  const { http } = options;
  const countries = await readPlaceData(options.dataDir);
  const matched = matchItems(countries, options);
  const { items, regions } = matched;
  const regionMatches = await matchRegions(http, matched);
  const regionItem = (id: string) => regionMatches.get(id)!.item;

  const allItems = [...items.values(), ...regions.flatMap((r) => regionItem(r.id) ?? [])];
  const statements = await fetchStatements(http, allItems, [
    P.capital,
    P.currency,
    P.language,
    P.flag,
    P.fips,
  ]);
  const factbookOf = await factbookFactsOf(
    http,
    countries,
    items,
    statements,
    options.tables.factbook,
  );
  const { flagImages, flags, flagsLeftOut, flagReasons } = await fetchFlags(
    http,
    [
      ...countries.map((c) => ({ id: c.id, item: items.get(c.id)!, name: c.name })),
      ...regions.flatMap((r) => {
        const item = regionItem(r.id);
        return item ? [{ id: r.id, item, name: `${r.name}, ${r.country.name}` }] : [];
      }),
    ],
    statements,
  );
  const flagOf = (id: string) => (flagImages.has(flagPath(id)) ? flagPath(id) : null);

  const countryEntries: CountryFacts[] = countries.map((c) => {
    const item = items.get(c.id)!;
    const fb = factbookOf(c.id);
    return {
      id: c.id,
      wikidata: item,
      flag: flagOf(c.id),
      capitals: labelsOf(statements, item, P.capital),
      currencies: labelsOf(statements, item, P.currency),
      languages: labelsOf(statements, item, P.language),
      industries: fb?.industries ?? null,
      exports: fb?.exports ?? null,
      resources: fb?.resources ?? null,
    };
  });
  const regionEntries = new Map<string, RegionFacts[]>();
  for (const c of countries) {
    if (!c.regions) continue;
    regionEntries.set(
      c.id,
      c.regions.map((r) => {
        const item = regionItem(r.id);
        return {
          id: r.id,
          wikidata: item,
          flag: flagOf(r.id),
          capitals: item ? labelsOf(statements, item, P.capital) : [],
        };
      }),
    );
  }

  const regionsWithoutItem = regions
    .flatMap((r) => {
      const match = regionMatches.get(r.id)!;
      return match.item === null ? [{ id: r.id, reason: match.reason }] : [];
    })
    .sort(byId);
  const withoutFactbook = countries
    .filter((c) => !factbookOf(c.id))
    .map((c) => c.id)
    .sort(compareStrings);
  const manifest: FactsManifest = {
    builtAt: options.now.toISOString(),
    factbookCommit: FACTBOOK_COMMIT,
    counts: {
      countries: countryEntries.length,
      regions: regions.length,
      regionsWithoutItem: regionsWithoutItem.length,
      flags: flags.length,
      withFactbook: countries.length - withoutFactbook.length,
    },
    regionsWithoutItem,
    flagsLeftOut: flagsLeftOut.sort(byId),
    withoutFactbook,
  };

  const files = factsFiles({
    countries: countryEntries,
    regions: regionEntries,
    flagImages,
    flags,
    manifest,
  });
  const problems = await publishFacts(options.factsDir, options.stagingParent, files, (dir) =>
    validateFactsDir(dir, options.dataDir),
  );
  return {
    manifest,
    byTable: matched.byTable,
    regionsByTable: [...matched.fromTable].flatMap(([id, item]) => (item ? [id] : [])),
    malformedRowIds: matched.malformedRowIds,
    flagReasons,
    problems,
  };
}

/** What a reviewer reads after a build (FCT-17). */
export function reportLines(result: BuildResult, factsDir: string): string[] {
  const { manifest: m, byTable, regionsByTable, malformedRowIds, flagReasons, problems } = result;
  const c = m.counts;
  const list = (items: string[]) => (items.length > 0 ? `\n  ${items.join('\n  ')}` : '');
  return [
    `countries: ${c.countries}, regions: ${c.regions}, flags: ${c.flags}, with Factbook facts: ${c.withFactbook}`,
    `countries matched by COUNTRY_WIKIDATA (${byTable.length}): ${byTable.join(', ')}`,
    `regions matched by REGION_WIKIDATA (${regionsByTable.length}): ${regionsByTable.join(', ')}`,
    `admin-1 Wikidata ids that are not item ids, taken as none (${malformedRowIds.length}): ${malformedRowIds.map((id) => JSON.stringify(id)).join(', ')}`,
    `regions with no item (${m.regionsWithoutItem.length}):${list(m.regionsWithoutItem.map((r) => `${r.id}: ${r.reason}`))}`,
    `flags left out (${m.flagsLeftOut.length}):${list(m.flagsLeftOut.map((f) => `${f.id}: ${f.commons}, licence ${f.licence ?? 'unknown'}${flagReasons.has(f.id) ? `, ${flagReasons.get(f.id)}` : ''}`))}`,
    `countries with no Factbook entry (${m.withoutFactbook.length}): ${m.withoutFactbook.join(', ')}`,
    problems.length > 0
      ? `validation failed (${problems.length}), ${factsDir} left unchanged:${list(problems)}`
      : `wrote ${factsDir}, validation passed`,
  ];
}

// The data build's stages: match countries, build regions, assign places, shape, then publish.
import {
  type Assignment,
  type DroppedRow,
  DISSOLVE_BY_REGION,
  type Region,
  adminDisagrees,
  admin1Rows,
  assignRegion,
  applyRegionNameOverrides,
  assertNoDissolvedOverrides,
  assertOverridesReachRegions,
  assertDistinctRegionNames,
  buildRegions,
  hasRegionsTier,
} from './assign-regions';
import { CONTAINMENT_TOLERANCE_KM, checkContainment } from './containment';
import {
  type MatchedCountry,
  isBorderName,
  matchCountries,
  resolveBorderCountry,
} from './country-match';
import {
  type DataOut,
  type Manifest,
  countryProperties,
  type PlaceOut,
  type ShapeOut,
  type Topology,
  toTopology,
  publishData,
} from './emit';
import { MAPTAP_URL, type MaptapEntry, type MaptapList } from './fetch-maptap';
import { hitAreas, unclaimedLand } from './hit-areas';
import {
  BORDER_NAME_ALIASES,
  BOUNDARY_NOTE,
  COUNTRY_NOTES,
  CONTAINMENT_ALLOW_LIST,
  OVERRIDES,
  REGION_NAME_OVERRIDES,
  SOVEREIGN_NAMES,
  SOVEREIGN_OVERRIDES,
  TERRITORY_MOVES,
} from './overrides';
import { applyTerritoryMoves } from './territory';
import { validateDataDir } from './validate';
import { NE_FILES, NE_VERSION, type NaturalEarth } from '../lib/natural-earth';
import { compareStrings } from '../lib/normalize';

export interface BuildOptions {
  maptap: MaptapList;
  ne: NaturalEarth;
  fetchedAt: Date;
}

/** What `buildData` made: the report to print, and the files to publish once it is out. */
export interface Built {
  report: BuildReport;
  data: DataOut;
}

/** What a reviewer reads after a build (DAT-28), and what the build decided. */
export interface BuildReport {
  manifest: Manifest;
  /** How many countries were kept. */
  countriesKept: number;
  /** Each border place and the country it went to, as `id (name) → country`. */
  border: string[];
  /** Each country that belongs to another state, by id. */
  sovereigns: Array<{ id: string; sovereign: string }>;
  /** Each country with a note, by id. */
  notes: Array<{ id: string; note: string }>;
  mismatches: string[];
  snapped: string[];
  slivers: Array<{ move: string; row: string; part: string; share: number; km2: number }>;
  /** Each country given a hit area, with the reef lines it took. */
  hitAreas: Array<{ id: string; reefs: number }>;
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
const byId = <T extends { id: string }>(a: T, b: T) => compareStrings(a.id, b.id);

interface Kept {
  entry: MaptapEntry;
  country: MatchedCountry;
}

/** Each active place: excluded, a border place resolved to a polygon country, or its country. */
function keepPlaces(
  active: readonly MaptapEntry[],
  matched: readonly MatchedCountry[],
  exclusionReason: ReadonlyMap<string, string>,
) {
  const countryByName = new Map(matched.map((c) => [c.name, c]));
  const kept: Kept[] = [];
  const excluded: Manifest['excluded'] = [];
  const border: string[] = [];
  for (const entry of [...active].sort(byId)) {
    const reason = exclusionReason.get(entry.country);
    if (reason) {
      excluded.push({ id: entry.id, name: entry.name, country: entry.country, reason });
    } else if (isBorderName(entry.country)) {
      const country = resolveBorderCountry(
        [...matched],
        entry.country,
        entry.lng,
        entry.lat,
        BORDER_NAME_ALIASES,
      );
      border.push(`${entry.id} (${entry.country}) → ${country.id}`);
      kept.push({ entry, country });
    } else {
      kept.push({ entry, country: countryByName.get(entry.country)! });
    }
  }
  return { kept, excluded, border };
}

/** Every country's regions, from its admin-1 rows. */
function countryRegions(
  matched: readonly MatchedCountry[],
  admin1: Parameters<typeof admin1Rows>[1],
) {
  const regionsByCountry = new Map<string, Region[]>();
  const droppedAdmin1: DroppedRow[] = [];
  const namedAdmin1 = applyRegionNameOverrides(admin1, REGION_NAME_OVERRIDES);
  for (const country of matched) {
    if (!country.area) continue;
    const { rows, dropped } = admin1Rows(country, namedAdmin1, [...matched]);
    droppedAdmin1.push(...dropped);
    if (rows.length > 0) {
      const dissolve = DISSOLVE_BY_REGION.has(country.id);
      if (dissolve) assertNoDissolvedOverrides(country.id, rows, REGION_NAME_OVERRIDES);
      regionsByCountry.set(country.id, buildRegions(country.id, rows, dissolve));
    }
  }
  assertOverridesReachRegions(REGION_NAME_OVERRIDES, regionsByCountry);
  return { regionsByCountry, droppedAdmin1 };
}

/** The region of each place in a country with regions, with the places the admin disagrees on. */
function assignPlaces(kept: readonly Kept[], regionsByCountry: ReadonlyMap<string, Region[]>) {
  const assignments = new Map<string, Assignment>();
  const mismatches: string[] = [];
  const snapped: string[] = [];
  for (const { entry, country } of kept) {
    const regions = regionsByCountry.get(country.id);
    if (!regions) {
      if (entry.admin)
        mismatches.push(
          `${entry.id}: admin "${entry.admin}" but ${country.id} has no admin-1 regions`,
        );
      continue;
    }
    const a = assignRegion(regions, entry.lng, entry.lat, entry.admin);
    assignments.set(entry.id, a);
    if (adminDisagrees(a, entry.admin)) {
      mismatches.push(
        `${entry.id}: admin "${entry.admin}" → ${a.adminMatches.length > 0 ? a.region.id : 'no region'}, point in ${a.inside?.id ?? 'none'}`,
      );
    }
    if (a.how === 'snapped')
      snapped.push(`${entry.id} → ${a.region.id} (${a.snappedKm!.toFixed(1)} km)`);
  }
  return { assignments, mismatches, snapped };
}

/** The places in each country and region, and the countries that get a regions tier. */
function tiers(
  kept: readonly Kept[],
  assignments: ReadonlyMap<string, Assignment>,
  regionsByCountry: ReadonlyMap<string, Region[]>,
) {
  const placesPerCountry = new Map<string, number>();
  const placesPerRegion = new Map<string, number>();
  for (const { entry, country } of kept) {
    placesPerCountry.set(country.id, (placesPerCountry.get(country.id) ?? 0) + 1);
    const region = assignments.get(entry.id)?.region;
    if (region) placesPerRegion.set(region.id, (placesPerRegion.get(region.id) ?? 0) + 1);
  }
  const tier = new Set(
    [...regionsByCountry]
      .filter(([id, regions]) =>
        hasRegionsTier(
          regions.filter((r) => placesPerRegion.has(r.id)).length,
          placesPerCountry.get(id) ?? 0,
        ),
      )
      .map(([id]) => id),
  );
  // Only regions that ship need distinct names; a country without a tier may repeat them.
  for (const id of tier) assertDistinctRegionNames(id, regionsByCountry.get(id)!);
  return { placesPerCountry, placesPerRegion, tier };
}

/** The matched countries' shapes, then every regions-tier country's regions, as topologies. */
async function buildShapes(
  matched: readonly MatchedCountry[],
  hits: ReturnType<typeof hitAreas>,
  regionsByCountry: ReadonlyMap<string, Region[]>,
  { placesPerCountry, placesPerRegion, tier }: ReturnType<typeof tiers>,
) {
  const countryShapes: ShapeOut[] = matched.map((c) => ({
    id: c.id,
    areas: c.area ? [hits.areas.get(c.id) ?? c.area] : [],
    ...(c.point ? { point: [c.point.lng, c.point.lat] as [number, number] } : {}),
    properties: countryProperties(
      {
        name: c.name,
        ne: c.ne,
        places: placesPerCountry.get(c.id) ?? 0,
        ...(c.point ? { radiusKm: c.point.radiusKm } : {}),
        sovereign: c.sovereign ?? undefined,
        note: COUNTRY_NOTES[c.name],
      },
      tier.has(c.id) ? regionsByCountry.get(c.id)!.map((r) => r.id) : undefined,
    ),
  }));
  const countries = await toTopology('countries', countryShapes, { small: true });
  const regions = new Map<string, Topology>();
  for (const countryId of [...tier].sort(compareStrings)) {
    const shapes = regionsByCountry.get(countryId)!.map((r) => ({
      id: r.id,
      areas: r.units.map((u) => u.row.geometry),
      properties: { name: r.name, places: placesPerRegion.get(r.id) ?? 0 },
    }));
    regions.set(countryId, await toTopology('regions', shapes));
  }
  return { countries, regions };
}

export async function buildData(options: BuildOptions): Promise<Built> {
  const { maptap, ne } = options;
  const names = maptap.active.map((e) => e.country);
  const match = matchCountries(
    names.filter((n) => !isBorderName(n)),
    ne.mapUnits,
    ne.mapSubunits,
    OVERRIDES,
    { overrides: SOVEREIGN_OVERRIDES, names: SOVEREIGN_NAMES, notes: COUNTRY_NOTES },
  );
  const moved = applyTerritoryMoves(match.countries, ne.admin1, ne.disputedAreas, TERRITORY_MOVES);
  const matched = moved.countries;
  const exclusionReason = new Map(match.excluded.map((e) => [e.name, e.reason]));
  const { kept, excluded, border } = keepPlaces(maptap.active, matched, exclusionReason);

  const { regionsByCountry, droppedAdmin1 } = countryRegions(matched, moved.admin1);
  const { assignments, mismatches, snapped } = assignPlaces(kept, regionsByCountry);
  const tally = tiers(kept, assignments, regionsByCountry);
  const { tier } = tally;

  const places: PlaceOut[] = kept.map(({ entry, country }) => ({
    id: entry.id,
    name: entry.name,
    country: country.id,
    region: tier.has(country.id) ? assignments.get(entry.id)!.region.id : null,
    lat: round4(entry.lat),
    lng: round4(entry.lng),
    type: entry.type,
    level: entry.difficultyLevel,
    ...(typeof entry.population === 'number' ? { pop: entry.population } : {}),
  }));

  // NE land no country is made of (the islands behind the point-only countries) still blocks.
  const hits = hitAreas(matched, ne.reefs, unclaimedLand(matched, ne.mapUnits, ne.mapSubunits));
  const { countries, regions } = await buildShapes(matched, hits, regionsByCountry, tally);
  const containment = checkContainment(
    places,
    countries,
    Object.fromEntries(regions),
    CONTAINMENT_ALLOW_LIST,
  );

  const count = (how: (c: MatchedCountry) => boolean) => matched.filter(how).length;
  const manifest: Manifest = {
    source: MAPTAP_URL,
    naturalEarth: {
      version: NE_VERSION,
      files: Object.values(NE_FILES).map((f) => `${f}.geojson`),
    },
    counts: {
      total: maptap.total,
      active: maptap.active.length,
      kept: places.length,
      excluded: excluded.length,
    },
    excluded,
    countries: {
      byName: count((c) => c.how === 'name'),
      byOverride: count((c) => c.how === 'override' && !c.point),
      pointOnly: count((c) => c.point !== null),
      excludedNames: match.excluded.map((e) => e.name),
    },
    regionsTierCountries: [...tier].sort(compareStrings),
    outsideTolerance: containment.outside,
    droppedAdmin1: droppedAdmin1.sort(
      (a, b) => compareStrings(a.code, b.code) || compareStrings(a.country, b.country),
    ),
  };

  const report: BuildReport = {
    manifest,
    countriesKept: matched.length,
    border,
    sovereigns: matched
      .filter((c) => c.sovereign !== null)
      .sort(byId)
      .map((c) => ({ id: c.id, sovereign: c.sovereign! })),
    notes: matched
      .filter((c) => COUNTRY_NOTES[c.name] !== undefined)
      .sort(byId)
      .map((c) => ({ id: c.id, note: COUNTRY_NOTES[c.name]! })),
    mismatches,
    snapped,
    slivers: moved.slivers,
    hitAreas: [...hits.areas.keys()].map((id) => ({ id, reefs: hits.reefs.get(id) ?? 0 })),
  };
  const sourceMd = sourceMarkdown(manifest, options.fetchedAt);
  return { report, data: { places, countries, regions, manifest, sourceMd } };
}

/**
 * Replaces `outDir` with the built files when they validate, and returns the problems otherwise.
 * `stagingParent` is on the same filesystem as `outDir`, outside `public/`.
 */
export function publishBuilt(
  data: DataOut,
  outDir: string,
  stagingParent: string,
): Promise<string[]> {
  return publishData(outDir, stagingParent, data, (dir) => validateDataDir(dir));
}

/** What a reviewer reads after a build (DAT-28). */
export function reportLines(result: BuildReport): string[] {
  const { manifest: m } = result;
  const { counts, countries: c } = m;
  const list = (items: string[]) => `\n  ${items.join('\n  ')}`;
  return [
    `places: total ${counts.total}, active ${counts.active}, kept ${counts.kept}, excluded ${counts.excluded}`,
    ...m.excluded.map((e) => `  excluded ${e.id} (${e.country}): ${e.reason}`),
    `countries: ${result.countriesKept} kept (by name ${c.byName}, by override ${c.byOverride}, point-only ${c.pointOnly}), excluded: ${c.excludedNames.join(', ')}`,
    `border places (${result.border.length}):${list(result.border)}`,
    `regions tier (${m.regionsTierCountries.length}): ${m.regionsTierCountries.join(', ')}`,
    `sovereigns (${result.sovereigns.length}): ${result.sovereigns.map((s) => `${s.id} → ${s.sovereign}`).join(', ')}`,
    `notes: ${result.notes.map((n) => `${n.id}: ${n.note}`).join(', ')}`,
    `admin mismatches (${result.mismatches.length}):${list(result.mismatches)}`,
    `snapped points (${result.snapped.length}):${list(result.snapped)}`,
    `admin-1 rows dropped, label point in another country (${m.droppedAdmin1.length}):${list(m.droppedAdmin1.map((d) => `${d.code} ${d.name} (${d.country}): label in ${d.labelIn}`))}`,
    `boundaries: ${BOUNDARY_NOTE}`,
    `territory-move slivers and covered rows (${result.slivers.length}):${list(result.slivers.map((s) => `${s.move}: ${s.row}, ${s.part}, ${(s.share * 100).toFixed(3)}% of the row, ${s.km2.toFixed(1)} km²`))}`,
    `beyond ${CONTAINMENT_TOLERANCE_KM} km of country or region, allow-listed (${m.outsideTolerance.length}):${list(m.outsideTolerance.map((o) => `${o.id} (${o.region ?? o.country}) ${o.km} km: ${o.reason}`))}`,
    `hit areas (${result.hitAreas.length}): ${result.hitAreas.map((h) => `${h.id} (${h.reefs} reefs)`).join(', ')}`,
  ];
}

/** How the publish ended (DAT-28): validation passed, or each problem it found. */
export function outcomeLines(problems: string[], outDir: string): string[] {
  return problems.length > 0
    ? [
        `validation failed (${problems.length}), ${outDir} left unchanged:`,
        ...problems.map((p) => `  ${p}`),
      ]
    : [`wrote ${outDir}, validation passed`];
}

function sourceMarkdown(manifest: Manifest, fetchedAt: Date): string {
  const { counts, countries, naturalEarth } = manifest;
  const reasons = new Map<string, number>();
  for (const e of manifest.excluded) reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
  return [
    '# Data source',
    '',
    'Generated by `npm run build:data` (`scripts/build-data/`). Do not edit by hand.',
    '',
    `- Fetched: ${fetchedAt.toISOString()}`,
    `- Place list: ${manifest.source}`,
    `- Boundaries: Natural Earth ${naturalEarth.version}, ${naturalEarth.files.join(', ')}`,
    '',
    'Place list courtesy of MapTap.gg',
    '',
    'Boundaries: Natural Earth (public domain)',
    '',
    `Boundary decisions: ${BOUNDARY_NOTE}.`,
    '',
    '## Counts',
    '',
    `- Entries: ${counts.total}`,
    `- Active: ${counts.active}`,
    `- Kept: ${counts.kept}`,
    `- Excluded: ${counts.excluded}`,
    ...[...reasons].map(([reason, n]) => `  - ${reason}: ${n}`),
    `- Countries: ${countries.byName + countries.byOverride + countries.pointOnly} (by name ${countries.byName}, by override ${countries.byOverride}, point-only ${countries.pointOnly})`,
    `- Regions-tier countries: ${manifest.regionsTierCountries.length}`,
    '',
    '## Excluded places',
    '',
    ...manifest.excluded.map((e) => `- \`${e.id}\` ${e.name} (${e.country}): ${e.reason}`),
    '',
  ].join('\n');
}

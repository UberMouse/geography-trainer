// Which Wikidata item each country and region is (FCT-C02, FCT-C03).
import type { Geometry } from 'geojson';
import { areaContains, bboxOf } from '../build-data/geo';
import type { NeAdmin1, NeUnit } from '../build-data/natural-earth';
import { compareStrings } from '../build-data/normalize';
import { P, type Statements, isItemId, valuesOf } from './wikidata';

export interface CountryItems {
  /** The item of every country, by country id. */
  items: Map<string, string>;
  /** The countries whose item came from the table, sorted. */
  byTable: string[];
}

/**
 * A country listed in `table` takes the table's item; any other takes the Wikidata id of its one
 * Natural Earth map unit. Fails naming every country left without an item, every country whose
 * unit's id is not an item id, and every table key that names no country.
 */
export function countryItems(
  countries: ReadonlyArray<{ id: string; ne: readonly string[] }>,
  mapUnits: readonly NeUnit[],
  table: Readonly<Record<string, string>>,
): CountryItems {
  const unitItem = new Map(mapUnits.map((u) => [u.code, u.wikidata]));
  const items = new Map<string, string>();
  const byTable: string[] = [];
  const missing: string[] = [];
  const malformed: string[] = [];
  for (const { id, ne } of countries) {
    const fromTable = table[id];
    const fromUnit = ne.length === 1 ? unitItem.get(ne[0]!) : undefined;
    if (fromTable) {
      items.set(id, fromTable);
      byTable.push(id);
    } else if (fromUnit && !isItemId(fromUnit)) {
      malformed.push(`${id} (ne: ${ne[0]!}): ${JSON.stringify(fromUnit)}`);
    } else if (fromUnit) {
      items.set(id, fromUnit);
    } else {
      missing.push(`${id} (ne: ${ne.join(', ') || 'none'})`);
    }
  }
  const ids = new Set(countries.map((c) => c.id));
  const stale = Object.keys(table).filter((id) => !ids.has(id));
  const problems = [
    ...(missing.length > 0
      ? [`no Wikidata item for ${missing.join(', ')}: add them to COUNTRY_WIKIDATA`]
      : []),
    ...(malformed.length > 0
      ? [`Natural Earth WIKIDATAID is not an item id for ${malformed.join(', ')}`]
      : []),
    ...(stale.length > 0 ? [`COUNTRY_WIKIDATA names no such country: ${stale.join(', ')}`] : []),
  ];
  if (problems.length > 0) throw new Error(problems.join('; '));
  return { items, byTable: byTable.sort(compareStrings) };
}

/** The ids holding each item, in the order given, from `[id, item]` pairs. */
function holders(pairs: Iterable<readonly [string, string]>): Map<string, string[]> {
  const byItem = new Map<string, string[]>();
  for (const [id, item] of pairs) byItem.set(item, [...(byItem.get(item) ?? []), id]);
  return byItem;
}

/**
 * The item of each region `table` lists, by region id; `null` where the table gives it none. Fails
 * naming every table key that names no region, every table value that is neither `null` nor an
 * item id, and every item given to several regions.
 */
export function regionTableItems(
  regionIds: readonly string[],
  table: Readonly<Record<string, string | null>>,
): Map<string, string | null> {
  const ids = new Set(regionIds);
  const entries = Object.entries(table).sort(([a], [b]) => compareStrings(a, b));
  const stale = entries.filter(([id]) => !ids.has(id)).map(([id]) => id);
  const malformed = entries
    .filter(([, item]) => item !== null && !isItemId(item))
    .map(([id, item]) => `${id}: ${JSON.stringify(item)}`);
  const shared = [...holders(withItems(entries))]
    .filter(([, regions]) => regions.length > 1)
    .map(([item, regions]) => `${item} (${regions.join(', ')})`);
  const problems = [
    ...(stale.length > 0 ? [`REGION_WIKIDATA names no such region: ${stale.join(', ')}`] : []),
    ...(malformed.length > 0
      ? [`REGION_WIKIDATA value is not an item id for ${malformed.join(', ')}`]
      : []),
    ...(shared.length > 0
      ? [`REGION_WIKIDATA gives one item to several regions: ${shared.join(', ')}`]
      : []),
  ];
  if (problems.length > 0) throw new Error(problems.join('; '));
  return new Map(entries);
}

/** The `[id, item]` pairs that have an item. */
function withItems(pairs: Iterable<readonly [string, string | null]>): Array<[string, string]> {
  return [...pairs].flatMap(([id, item]) =>
    item === null ? [] : [[id, item] as [string, string]],
  );
}

/** The admin-1 rows whose label points lie in a region (FCT-C03). */
export interface RegionRows {
  /** How many rows, those sharing a Wikidata id counted once. */
  count: number;
  /** The rows' Wikidata ids, sorted. */
  items: string[];
  /** The rows' `wikidataid` values that are not item ids, sorted; such a row counts as having none. */
  malformed: string[];
}

/** The admin-1 rows, of any country, whose label points lie in `geometry`. */
export function regionRows(geometry: Geometry | null, admin1: readonly NeAdmin1[]): RegionRows {
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') {
    return { count: 0, items: [], malformed: [] };
  }
  const box = bboxOf(geometry);
  const inside = admin1.filter((row) => areaContains(geometry, box, row.label[0], row.label[1]));
  const ids = inside.flatMap((row) => (row.wikidata ? [row.wikidata] : []));
  const items = [...new Set(ids.filter(isItemId))].sort(compareStrings);
  const malformed = [...new Set(ids.filter((id) => !isItemId(id)))].sort(compareStrings);
  const idLess = inside.filter((row) => !row.wikidata || !isItemId(row.wikidata)).length;
  return { count: items.length + idLess, items, malformed };
}

export type RegionMatch = { item: string } | { item: null; reason: string };

/**
 * One row: its item, none when it has no id or its item is one of `countryItems`. Several: the
 * one item that every row with an id is located in (P131), when there is exactly one; never one
 * row's own item, never one of `countryItems`.
 */
export function matchRegion(
  rows: RegionRows,
  locatedIn: Statements,
  countryItems: ReadonlySet<string>,
): RegionMatch {
  if (rows.count === 0) {
    return { item: null, reason: 'no admin-1 row has its label point inside' };
  }
  if (rows.items.length === 0) {
    const reason =
      rows.count === 1
        ? 'its one admin-1 row has no Wikidata id'
        : `none of its ${rows.count} admin-1 rows has a Wikidata id`;
    return { item: null, reason };
  }
  if (rows.count === 1) {
    const item = rows.items[0]!;
    return countryItems.has(item)
      ? { item: null, reason: `its one admin-1 row's item ${item} is a country's` }
      : { item };
  }
  const [first, ...rest] = rows.items.map((q) => new Set(valuesOf(locatedIn, q, P.locatedIn)));
  const shared = [...first!].filter((x) => rest.every((s) => s.has(x))).sort(compareStrings);
  const common = shared.filter((x) => !countryItems.has(x));
  if (common.length === 1) return { item: common[0]! };
  const ids = rows.items.join(', ');
  const countries = shared.filter((x) => countryItems.has(x));
  return {
    item: null,
    reason:
      common.length > 0
        ? `rows ${ids} are all located in several items: ${common.join(', ')}`
        : countries.length > 0
          ? `rows ${ids} are located in no common item but a country's: ${countries.join(', ')}`
          : `rows ${ids} are located in no common item`,
  };
}

/**
 * `byRows` (the regions matched by their rows) with every item that more than one of them has, or
 * that `fromTable` gives to a region, taken from all of them, each reported as sharing it.
 */
export function dropSharedItems(
  byRows: ReadonlyMap<string, RegionMatch>,
  fromTable: ReadonlyMap<string, string | null>,
): Map<string, RegionMatch> {
  const rowPairs = [...byRows].map(([id, m]) => [id, m.item] as const);
  const byItem = holders(withItems([...rowPairs, ...fromTable]));
  return new Map(
    [...byRows].map(([id, match]): [string, RegionMatch] => {
      if (!match.item) return [id, match];
      const others = byItem
        .get(match.item)!
        .filter((other) => other !== id)
        .sort(compareStrings);
      return others.length === 0
        ? [id, match]
        : [id, { item: null, reason: `shares ${match.item} with ${others.join(', ')}` }];
    }),
  );
}

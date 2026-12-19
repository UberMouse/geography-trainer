// Which Wikidata item each country and region is (FCT-C02, FCT-C03).
import type { Geometry } from 'geojson';
import { areaContains, bboxOf } from '../build-data/geo';
import type { NeAdmin1, NeUnit } from '../build-data/natural-earth';
import { compareStrings } from '../build-data/normalize';
import { P, type Statements, valuesOf } from './wikidata';

export interface CountryItems {
  /** The item of every country, by country id. */
  items: Map<string, string>;
  /** The countries whose item came from the table, sorted. */
  byTable: string[];
}

/**
 * A country listed in `table` takes the table's item; any other takes the Wikidata id of its one
 * Natural Earth map unit. Fails naming every country left without an item, and every table key
 * that names no country.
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
  for (const { id, ne } of countries) {
    const fromTable = table[id];
    const fromUnit = ne.length === 1 ? unitItem.get(ne[0]!) : undefined;
    if (fromTable) {
      items.set(id, fromTable);
      byTable.push(id);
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
    ...(stale.length > 0 ? [`COUNTRY_WIKIDATA names no such country: ${stale.join(', ')}`] : []),
  ];
  if (problems.length > 0) throw new Error(problems.join('; '));
  return { items, byTable: byTable.sort(compareStrings) };
}

/** The admin-1 rows' items whose label points lie in `geometry`, sorted, rows with none left out. */
export function regionRowItems(geometry: Geometry | null, admin1: readonly NeAdmin1[]): string[] {
  if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return [];
  const box = bboxOf(geometry);
  const items = admin1.flatMap((row) =>
    row.wikidata && areaContains(geometry, box, row.label[0], row.label[1]) ? [row.wikidata] : [],
  );
  return [...new Set(items)].sort(compareStrings);
}

export type RegionMatch = { item: string } | { item: null; reason: string };

/**
 * One row: its item. Several: the one item every row's item is located in (P131), when there is
 * exactly one.
 */
export function matchRegion(rowItems: readonly string[], locatedIn: Statements): RegionMatch {
  if (rowItems.length === 0) {
    return { item: null, reason: 'no admin-1 row with a Wikidata id has its label point inside' };
  }
  if (rowItems.length === 1) return { item: rowItems[0]! };
  const [first, ...rest] = rowItems.map((q) => new Set(valuesOf(locatedIn, q, P.locatedIn)));
  const common = [...first!].filter((x) => rest.every((s) => s.has(x))).sort(compareStrings);
  if (common.length === 1) return { item: common[0]! };
  const rows = rowItems.join(', ');
  return {
    item: null,
    reason:
      common.length === 0
        ? `rows ${rows} are located in no common item`
        : `rows ${rows} are all located in several items: ${common.join(', ')}`,
  };
}

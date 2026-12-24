import { format } from 'prettier';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { geoContains } from 'd3-geo';
import {
  answerPoint,
  borderDistanceKm,
  ensureArea,
  mainPart,
  MAIN_PART_GAP_KM,
  type IdentifiedFeature,
} from '../../src/maps/geo';
import { DATA_DIR, ROOT } from '../lib/paths';

function shapes(file: string) {
  const topo: Topology = JSON.parse(readFileSync(join(DATA_DIR, file + '.topo.json'), 'utf8'));
  return feature(topo, Object.values(topo.objects)[0] as GeometryCollection).features.map(
    (f) => ensureArea(f) as IdentifiedFeature,
  );
}

// Index the final, quantized country polygons so the world view needs no regional downloads.
export function detachedPolygons() {
  const result: Record<string, number[]> = {};
  for (const country of shapes('countries')) {
    if (!country.properties?.hasRegions || country.geometry.type !== 'MultiPolygon') continue;
    const core = mainPart(country);
    if (core === country) continue;
    const kept = new Set(
      core.geometry.type === 'Polygon' ? [core.geometry.coordinates] : core.geometry.coordinates,
    );
    const regions = shapes('regions/' + country.id);
    const detached = new Set(regions.filter((r) => borderDistanceKm(core, r) >= MAIN_PART_GAP_KM));
    country.geometry.coordinates.forEach((coordinates, i) => {
      if (kept.has(coordinates)) return;
      const part = { ...country, geometry: { type: 'Polygon' as const, coordinates } };
      const point = answerPoint(part);
      // Independently simplified coastlines sometimes miss a tiny island's interior point.
      const owner =
        regions.find((r) => geoContains(r, point)) ??
        regions.find((r) => borderDistanceKm(part, r) < 1);
      if (owner && detached.has(owner)) (result[owner.id] ??= []).push(i);
    });
  }
  return result;
}

export async function writeDetachedPolygons() {
  writeFileSync(
    join(ROOT, 'src/engine/detached.json'),
    await format(JSON.stringify(detachedPolygons()), { parser: 'json', printWidth: 100 }),
  );
}

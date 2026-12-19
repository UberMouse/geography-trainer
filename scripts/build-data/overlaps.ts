// The hit-area overlap check (DAT-25, DAT-33): no country's shape overlaps another's.
import { featureCollection } from '@turf/helpers';
import intersect from '@turf/intersect';
import { geoArea, geoBounds } from 'd3-geo';
import type { MultiPolygon, Polygon } from 'geojson';
import { mainPart, type AreaFeature } from '../../src/maps/geo';
import type { Topology } from './emit';
import { featuresById } from './containment';

/** Approximate km² of a polygon (planar, each ring scaled at its first point's latitude). */
function planarKm2(geometry: Polygon | MultiPolygon): number {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  for (const rings of polygons) {
    rings.forEach((ring, k) => {
      let sum = 0;
      for (let i = 1; i < ring.length; i++) {
        sum += ring[i - 1]![0]! * ring[i]![1]! - ring[i]![0]! * ring[i - 1]![1]!;
      }
      const km2 = (Math.abs(sum) / 2) * 111.19 ** 2 * Math.cos((ring[0]![1]! * Math.PI) / 180);
      total += k === 0 ? km2 : -km2;
    });
  }
  return total;
}

/** One line per pair of countries whose polygons overlap by more than `maxKm2` (approximate, planar). */
export function checkHitOverlaps(countries: Topology, maxKm2: number): string[] {
  const polygons = [...featuresById(countries, 'countries')]
    .filter(([, f]) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon')
    .map(
      ([id, f]) =>
        ({ type: 'Feature', id, properties: {}, geometry: f.geometry }) as AreaFeature & {
          id: string;
        },
    );
  const box = new Map(polygons.map((f) => [f, geoBounds(f)]));
  type Country = (typeof polygons)[number];
  const meets = (a: Country, b: Country) => {
    const [[aw, as], [ae, an]] = box.get(a)!;
    const [[bw, bs], [be, bn]] = box.get(b)!;
    // A box that crosses ±180° (west > east) is taken as meeting anything at its latitudes.
    const lngs = aw > ae || bw > be || (aw <= be && bw <= ae);
    return lngs && as <= bn && bs <= an;
  };
  // Every hit area's main part is under 30 000 km² (the Bahamas', the largest, is about 18 000):
  // pairs with such a country, against every country, cover them all.
  const smallish = new Set(polygons.filter((f) => geoArea(mainPart(f)) * 6371 ** 2 < 30_000));
  const problems: string[] = [];
  for (const [i, a] of polygons.entries()) {
    for (const b of polygons.slice(i + 1)) {
      if (!(smallish.has(a) || smallish.has(b)) || !meets(a, b)) continue;
      const shared = intersect(featureCollection([a, b]));
      const km2 = shared ? planarKm2(shared.geometry) : 0;
      if (km2 > maxKm2) {
        problems.push(`hit areas overlap: ${a.id} × ${b.id}: ${km2.toFixed(2)} km²`);
      }
    }
  }
  return problems;
}

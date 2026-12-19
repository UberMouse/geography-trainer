// A tiny public/data/ for the build-facts specs: squares 2° across, centred on the given points.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TopoGeometry, Topology } from '../../build-data/emit';

export interface Shape {
  id: string;
  at: [lng: number, lat: number];
  properties: Record<string, unknown>;
}

export function squaresTopology(object: string, shapes: readonly Shape[]): Topology {
  const arcs = shapes.map(({ at: [x, y] }) => [
    [x - 1, y - 1],
    [x + 1, y - 1],
    [x + 1, y + 1],
    [x - 1, y + 1],
    [x - 1, y - 1],
  ]);
  const geometries: TopoGeometry[] = shapes.map((s, i) => ({
    type: 'Polygon',
    id: s.id,
    properties: s.properties,
    arcs: [[i]],
  }));
  return {
    type: 'Topology',
    arcs,
    objects: { [object]: { type: 'GeometryCollection', geometries } },
  };
}

export interface FixtureCountry {
  id: string;
  name: string;
  ne: string[];
  sovereign?: string;
  at: [number, number];
  regions?: Array<{ id: string; name: string; at: [number, number] }>;
}

/** Writes `countries.topo.json` and a region file for each country with regions into `dir`. */
export async function writeDataDir(
  dir: string,
  countries: readonly FixtureCountry[],
): Promise<void> {
  await mkdir(join(dir, 'regions'), { recursive: true });
  const shapes = countries.map((c) => ({
    id: c.id,
    at: c.at,
    properties: {
      name: c.name,
      ne: c.ne,
      places: 1,
      hasRegions: c.regions !== undefined,
      ...(c.regions ? { regions: c.regions.map((r) => r.id) } : {}),
      ...(c.sovereign ? { sovereign: c.sovereign } : {}),
    },
  }));
  await writeFile(
    join(dir, 'countries.topo.json'),
    JSON.stringify(squaresTopology('countries', shapes)),
  );
  for (const c of countries) {
    if (!c.regions) continue;
    const regions = c.regions.map((r) => ({
      id: r.id,
      at: r.at,
      properties: { name: r.name, places: 1 },
    }));
    await writeFile(
      join(dir, 'regions', `${c.id}.topo.json`),
      JSON.stringify(squaresTopology('regions', regions)),
    );
  }
}

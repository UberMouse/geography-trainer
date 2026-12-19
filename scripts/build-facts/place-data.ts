// The committed place data the facts are built for: public/data/'s countries and region files.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Geometry } from 'geojson';
import { countryDisplayName, type CountryProps } from '../../src/data/loaders';
import { featuresById } from '../build-data/containment';
import type { Topology } from '../build-data/emit';

export interface PlaceRegion {
  id: string;
  name: string;
  geometry: Geometry | null;
}

export interface PlaceCountry {
  id: string;
  /** The display name (STO-C10). */
  name: string;
  ne: string[];
  /** The regions of a regions-tier country, in its region file's order; absent on the rest. */
  regions?: PlaceRegion[];
}

/** The country and region ids, regions by country, for validation. */
export interface PlaceIds {
  countries: string[];
  regions: Record<string, string[]>;
}

async function readTopology(path: string): Promise<Topology> {
  return JSON.parse(await readFile(path, 'utf8')) as Topology;
}

const geometriesOf = (topology: Topology, object: string) =>
  topology.objects[object]?.geometries ?? [];

/** The ids in `countries.topo.json` and in each regions-tier country's region file. */
export async function readPlaceIds(dataDir: string): Promise<PlaceIds> {
  const countries = geometriesOf(
    await readTopology(join(dataDir, 'countries.topo.json')),
    'countries',
  );
  const regions: Record<string, string[]> = {};
  for (const country of countries.filter((g) => g.properties.hasRegions === true)) {
    const topology = await readTopology(join(dataDir, 'regions', `${country.id}.topo.json`));
    regions[country.id] = geometriesOf(topology, 'regions').map((g) => g.id);
  }
  return { countries: countries.map((g) => g.id), regions };
}

/** Every country, with its display name and `ne` units, and the decoded regions of a regions-tier one. */
export async function readPlaceData(dataDir: string): Promise<PlaceCountry[]> {
  const topology = await readTopology(join(dataDir, 'countries.topo.json'));
  const countries: PlaceCountry[] = [];
  for (const g of geometriesOf(topology, 'countries')) {
    const props = g.properties as CountryProps & { ne?: string[] };
    const country: PlaceCountry = { id: g.id, name: countryDisplayName(props), ne: props.ne ?? [] };
    if (props.hasRegions) {
      const regions = await readTopology(join(dataDir, 'regions', `${g.id}.topo.json`));
      const features = featuresById(regions, 'regions');
      country.regions = geometriesOf(regions, 'regions').map((r) => ({
        id: r.id,
        name: String(r.properties.name),
        geometry: features.get(r.id)?.geometry ?? null,
      }));
    }
    countries.push(country);
  }
  return countries;
}

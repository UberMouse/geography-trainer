import { feature } from 'topojson-client';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Country, Place, Region } from '../engine/types';
import { ensureArea } from '../maps/geo';
import { dataUrl, fetchJsonOnce, once } from './fetchJson';

export type CountryProps = {
  name: string;
  places: number;
  hasRegions: boolean;
  /** Every region id of a regions-tier country; absent on the rest. */
  regions?: string[];
  /**
   * No area of its own (stored as a point, or with zero area), so its outline is just a disc: set
   * by `loadCountries`, absent on the rest.
   */
  pointOnly?: boolean;
  /** The state a territory belongs to (its name, as written in the data); absent on the rest. */
  sovereign?: string;
  /** What the country covers beyond itself (only the United Kingdom has one); absent on the rest. */
  note?: string;
};
export type RegionProps = { name: string; places: number };

export type CountryFeature = Feature<Polygon | MultiPolygon, CountryProps> & { id: string };
export type RegionFeature = Feature<Polygon | MultiPolygon, RegionProps> & { id: string };

export interface CountriesData {
  features: CountryFeature[];
  countries: Country[];
}

export interface RegionsData {
  features: RegionFeature[];
  regions: Region[];
}

/** The object's features, each with an area (`ensureArea`): a few tiny ones are stored as points. */
function featuresOf<F>(topo: Topology, objectName: string, markPoints = false): F[] {
  const object = topo.objects[objectName] as GeometryCollection;
  return feature(topo, object).features.map((f) => {
    const withArea = ensureArea(f);
    // `ensureArea` returns the same feature unless it had no area and drew a disc instead.
    const pointOnly = markPoints && withArea !== f;
    return pointOnly
      ? { ...withArea, properties: { ...withArea.properties, pointOnly } }
      : withArea;
  }) as F[];
}

/** The short form of a sovereign's name in a territory's display name; any other is written as is. */
export const SOVEREIGN_SHORT: Readonly<Record<string, string>> = {
  'United Kingdom': 'UK',
  'United States': 'US',
};

/** A country's name as the app shows it: with its note, else its sovereign, in brackets. */
export function countryDisplayName({ name, note, sovereign }: CountryProps): string {
  if (note) return `${name} (${note})`;
  if (sovereign) return `${name} (${SOVEREIGN_SHORT[sovereign] ?? sovereign})`;
  return name;
}

/** Every country's feature (id = maptap country id) and engine `Country`, from the countries topology. */
export function loadCountries(): Promise<CountriesData> {
  return once('countries', async () => {
    const topo = await fetchJsonOnce<Topology>(dataUrl('data/countries.topo.json'));
    // The one place a country's display name is set, so every screen names it the same way.
    const features = featuresOf<CountryFeature>(topo, 'countries', true).map((f) => ({
      ...f,
      properties: { ...f.properties, name: countryDisplayName(f.properties) },
    }));
    const countries = features.map((f) => ({
      id: f.id,
      name: f.properties.name,
      places: f.properties.places,
      hasRegions: f.properties.hasRegions,
      regions: f.properties.regions ?? [],
    }));
    return { features, countries };
  });
}

/** The flat place list. */
export function loadPlaces(): Promise<Place[]> {
  return fetchJsonOnce<Place[]>(dataUrl('data/places.json'));
}

/**
 * One country's region features (id `<country>.<region>`) and engine `Region`s, fetched on demand.
 * Rejects without fetching when the country has no regions tier.
 */
export async function loadRegions(countryId: string): Promise<RegionsData> {
  const { countries } = await loadCountries();
  const country = countries.find((c) => c.id === countryId);
  if (!country) throw new Error(`Unknown country "${countryId}"`);
  if (!country.hasRegions) throw new Error(`Country "${countryId}" has no regions tier`);
  return once(`regions:${countryId}`, async () => {
    const topo = await fetchJsonOnce<Topology>(dataUrl(`data/regions/${countryId}.topo.json`));
    const features = featuresOf<RegionFeature>(topo, 'regions');
    const regions = features.map((f) => ({
      id: f.id,
      name: f.properties.name,
      country: countryId,
      places: f.properties.places,
    }));
    return { features, regions };
  });
}

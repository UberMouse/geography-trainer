import { dataUrl, fetchJsonOnce, once } from '../data/fetchJson';

/** A country's entry in `facts/countries.json` (FCT-C06). */
export interface CountryFacts {
  id: string;
  wikidata: string;
  flag: string | null;
  capitals: string[];
  currencies: string[];
  languages: string[];
  industries: string | null;
  exports: string | null;
  resources: string | null;
}

/** A region's entry in `facts/regions/<country id>.json` (FCT-C06). */
export interface RegionFacts {
  id: string;
  wikidata: string | null;
  flag: string | null;
  capitals: string[];
}

/** A flag file's entry in `facts/flags.json` (FCT-C06). */
export interface FlagCredit {
  file: string;
  name: string;
  commons: string;
  licence: string;
  artist: string | null;
}

const byId = <T extends { id: string }>(entries: T[]): ReadonlyMap<string, T> =>
  new Map(entries.map((e) => [e.id, e]));

/** Every country's facts, by country id. */
export function loadCountryFacts(): Promise<ReadonlyMap<string, CountryFacts>> {
  return once('facts:countries', async () =>
    byId(await fetchJsonOnce<CountryFacts[]>(dataUrl('facts/countries.json'))),
  );
}

/** The facts of one regions-tier country's regions, by region id (`france.alsace`). */
export function loadRegionFacts(countryId: string): Promise<ReadonlyMap<string, RegionFacts>> {
  return once(`facts:regions:${countryId}`, async () =>
    byId(await fetchJsonOnce<RegionFacts[]>(dataUrl(`facts/regions/${countryId}.json`))),
  );
}

/** Every flag's credit, in the file's order, for the Credits page. */
export function loadFlagCredits(): Promise<FlagCredit[]> {
  return once('facts:flags', () => fetchJsonOnce<FlagCredit[]>(dataUrl('facts/flags.json')));
}

/** The URL of a flag file, given its path under `facts/` as the facts files hold it. */
export function flagSrc(flag: string): string {
  return dataUrl(`facts/${flag}`);
}

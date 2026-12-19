// Checks a facts directory against the place data. Offline: it reads only local files.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { compareStrings } from '../lib/normalize';
import type { CountryFacts, FlagCredit, RegionFacts } from './emit';
import { flagPath } from './emit';
import { isAllowedLicence } from './flags';
import { type PlaceIds, readPlaceIds } from './place-data';

export const MAX_FLAG_BYTES = 100_000;
export const MAX_FLAGS_BYTES = 25_000_000;

export interface FactsFiles {
  countries: CountryFacts[];
  /** Region entries by country id, from `regions/<country id>.json`. */
  regions: Record<string, RegionFacts[]>;
  flags: FlagCredit[];
  /** The size in bytes of every file under `flags/`, by its path (`flags/<name>`). */
  flagSizes: Record<string, number>;
}

function duplicates(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** Every problem found, as one line each; empty when the facts are consistent with the data. */
export function validateFacts(files: FactsFiles, data: PlaceIds): string[] {
  const problems: string[] = [];
  const entries: Array<{ id: string; flag: string | null; where: string }> = [];

  const countryIds = new Set(data.countries);
  for (const id of data.countries) {
    if (!files.countries.some((c) => c.id === id)) problems.push(`country ${id} has no entry`);
  }
  for (const c of files.countries) {
    if (!countryIds.has(c.id)) problems.push(`countries.json: ${c.id} is no country`);
    entries.push({ id: c.id, flag: c.flag, where: 'countries.json' });
  }

  for (const countryId of Object.keys(data.regions)) {
    if (!files.regions[countryId]) {
      problems.push(`regions-tier country ${countryId} has no region facts file`);
    }
  }
  for (const [countryId, regions] of Object.entries(files.regions)) {
    const where = `regions/${countryId}.json`;
    const regionIds = data.regions[countryId];
    if (!regionIds) {
      problems.push(`${where}: ${countryId} is no regions-tier country`);
      continue;
    }
    for (const id of regionIds) {
      if (!regions.some((r) => r.id === id)) problems.push(`region ${id} has no entry`);
    }
    for (const r of regions) {
      if (!regionIds.includes(r.id))
        problems.push(`${where}: ${r.id} is no region of ${countryId}`);
      entries.push({ id: r.id, flag: r.flag, where });
    }
  }

  for (const id of duplicates(entries.map((e) => e.id))) problems.push(`duplicate entry id ${id}`);

  // A region's item is never a country's, nor another region's.
  const countryOfItem = new Map(files.countries.map((c) => [c.wikidata, c.id]));
  const regionsOfItem = new Map<string, string[]>();
  for (const [countryId, regions] of Object.entries(files.regions)) {
    for (const r of regions) {
      if (r.wikidata === null) continue;
      const country = countryOfItem.get(r.wikidata);
      if (country !== undefined) {
        problems.push(
          `regions/${countryId}.json: ${r.id}'s item ${r.wikidata} is country ${country}'s item`,
        );
      }
      regionsOfItem.set(r.wikidata, [...(regionsOfItem.get(r.wikidata) ?? []), r.id]);
    }
  }
  for (const [item, ids] of regionsOfItem) {
    if (ids.length > 1) problems.push(`regions ${ids.join(', ')} share the item ${item}`);
  }

  const named = new Set<string>();
  for (const { id, flag, where } of entries) {
    if (flag === null) continue;
    named.add(flag);
    if (flag !== flagPath(id))
      problems.push(`${where}: ${id}'s flag is ${flag}, not ${flagPath(id)}`);
    if (files.flagSizes[flag] === undefined) {
      problems.push(`${where}: ${id}'s flag ${flag} is not there`);
    }
  }

  const credited = new Set(files.flags.map((f) => f.file));
  for (const file of duplicates(files.flags.map((f) => f.file))) {
    problems.push(`flags.json: duplicate file ${file}`);
  }
  for (const credit of files.flags) {
    if (files.flagSizes[credit.file] === undefined) {
      problems.push(`flags.json: ${credit.file} is not there`);
    }
    if (!isAllowedLicence(credit.licence)) {
      problems.push(
        `flags.json: ${credit.file} has licence "${credit.licence}", which is not allowed`,
      );
    }
  }

  let total = 0;
  for (const [path, bytes] of Object.entries(files.flagSizes)) {
    total += bytes;
    if (!named.has(path)) problems.push(`${path} has no entry`);
    if (!credited.has(path)) problems.push(`${path} has no flags.json entry`);
    if (bytes > MAX_FLAG_BYTES) {
      problems.push(`${path} is ${bytes} bytes, over the ${MAX_FLAG_BYTES} byte limit`);
    }
  }
  if (total > MAX_FLAGS_BYTES) {
    problems.push(`the flags are ${total} bytes together, over the ${MAX_FLAGS_BYTES} byte limit`);
  }
  return problems;
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

/** Reads a facts directory (public/facts/ layout); fails when it is missing. */
async function readFactsDir(dir: string): Promise<FactsFiles> {
  const list = (sub: string) => readdir(join(dir, sub)).catch(() => [] as string[]);
  const regions: Record<string, RegionFacts[]> = {};
  for (const file of (await list('regions'))
    .filter((f) => f.endsWith('.json'))
    .sort(compareStrings)) {
    regions[file.slice(0, -'.json'.length)] = await readJson(join(dir, 'regions', file));
  }
  const flagSizes: Record<string, number> = {};
  for (const file of (await list('flags')).sort(compareStrings)) {
    flagSizes[`flags/${file}`] = (await stat(join(dir, 'flags', file))).size;
  }
  return {
    countries: await readJson(join(dir, 'countries.json')),
    regions,
    flags: await readJson(join(dir, 'flags.json')),
    flagSizes,
  };
}

/** `validateFacts` over a facts directory and a data directory; fails when either is missing. */
export async function validateFactsDir(factsDir: string, dataDir: string): Promise<string[]> {
  await stat(factsDir);
  return validateFacts(await readFactsDir(factsDir), await readPlaceIds(dataDir));
}

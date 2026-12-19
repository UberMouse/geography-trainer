import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CountryFacts, RegionFacts } from './emit';
import { FLAG_WIDTH } from './flags';
import { validateFactsDir } from './validate';

const factsDir = fileURLToPath(new URL('../../public/facts', import.meta.url));
const dataDir = fileURLToPath(new URL('../../public/data', import.meta.url));

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

function country(id: string): CountryFacts {
  const found = readJson<CountryFacts[]>(`${factsDir}/countries.json`).find((c) => c.id === id);
  if (!found) throw new Error(`countries.json has no ${id}`);
  return found;
}

function region(countryId: string, id: string): RegionFacts {
  const found = readJson<RegionFacts[]>(`${factsDir}/regions/${countryId}.json`).find(
    (r) => r.id === id,
  );
  if (!found) throw new Error(`regions/${countryId}.json has no ${id}`);
  return found;
}

/** A PNG's width, from its IHDR chunk (bytes 16–19, big-endian). */
function pngWidth(bytes: Buffer): number {
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return bytes.readUInt32BE(16);
}

// The committed facts against the committed place data: a hand edit or a stale file fails here,
// and so does a missing facts directory (no skip).
describe('[FCT-18] public/facts', () => {
  it('passes validation', async () => {
    expect(
      existsSync(`${factsDir}/countries.json`),
      `${factsDir}/countries.json is missing: run npm run build:facts and commit public/facts`,
    ).toBe(true);
    expect(await validateFactsDir(factsDir, dataDir)).toEqual([]);
  });

  it('a missing facts directory fails rather than being skipped', async () => {
    await expect(validateFactsDir(`${factsDir}-missing`, dataDir)).rejects.toThrow();
  });

  it('France: Paris, the euro, French, a flag and its Factbook facts', () => {
    const france = country('france');
    expect(france.capitals).toEqual(['Paris']);
    expect(france.currencies).toContain('euro');
    expect(france.languages).toEqual(['French']);
    expect(france.flag).not.toBeNull();
    expect(france.industries).toBeTruthy();
    expect(france.exports).toBeTruthy();
    expect(france.resources).toBeTruthy();
  });

  it("Germany's flag is a PNG of the contract's width", () => {
    const { flag } = country('germany');
    expect(flag).not.toBeNull();
    expect(pngWidth(readFileSync(`${factsDir}/${flag}`))).toBe(FLAG_WIDTH);
  });

  it('Bavaria: Munich and a flag', () => {
    const bavaria = region('germany', 'germany.bayern');
    expect(bavaria.capitals).toEqual(['Munich']);
    expect(bavaria.flag).not.toBeNull();
  });

  it('England: a flag and no Factbook facts', () => {
    const england = country('england');
    expect(england.flag).not.toBeNull();
    expect(england.industries).toBeNull();
    expect(england.exports).toBeNull();
    expect(england.resources).toBeNull();
  });
});

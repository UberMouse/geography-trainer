// Test data for the deeper-tier gate (CUR-21): countries that exist only to be counted as mastered,
// or to be a fixture's early countries.

import { DIFFICULTY_LEVELS, GATE_EARLY_COUNTRIES, GATE_WAVE2_MASTERED_COUNTRIES } from './config';
import { countryItemId } from './curriculum';
import type { ItemProgress, ProgressMap } from './srs';
import type { Country, Place } from './types';

/**
 * `n` countries with no places (`filler-000`, `filler-001`, ...). With no places they have no
 * children, no band (Infinity difficulty) and no effect on any other country's band or place
 * count, so adding them to a curriculum changes nothing but what `masteredCountryCount` can reach.
 * The default opens every gate.
 */
export const gateFillers = (n: number = GATE_WAVE2_MASTERED_COUNTRIES): Country[] =>
  Array.from({ length: n }, (_, i) => {
    const id = `filler-${String(i).padStart(3, '0')}`;
    return { id, name: id, places: 0, hasRegions: false, regions: [] };
  });

/** `progress` plus every country of `fillers` mastered, each a copy of `mastered` (a mastered
 * row) under the filler's item id. */
export function withFillersMastered(
  progress: ProgressMap,
  mastered: ItemProgress,
  fillers: readonly Country[] = gateFillers(),
): Record<string, ItemProgress> {
  const out: Record<string, ItemProgress> = { ...progress };
  for (const c of fillers) out[countryItemId(c.id)] = { ...mastered, itemId: countryItemId(c.id) };
  return out;
}

/**
 * GATE_EARLY_COUNTRIES countries (`early-0`, `early-1`, ...) with `perCountry` places each (no
 * regions tier, places at level DIFFICULTY_LEVELS), and those places. Given more places than any
 * other country of a fixture, they are its early countries (CUR-21), so the others keep a gate.
 */
export function earlyCountries(perCountry: number): { countries: Country[]; places: Place[] } {
  const countries = Array.from({ length: GATE_EARLY_COUNTRIES }, (_, i): Country => {
    const id = `early-${i}`;
    return { id, name: id, places: perCountry, hasRegions: false, regions: [] };
  });
  const places = countries.flatMap((c) =>
    Array.from({ length: perCountry }, (_, i): Place => ({
      id: `${c.id}-${i}`,
      name: `${c.id}-${i}`,
      country: c.id,
      region: null,
      lat: 0,
      lng: 0,
      type: 'city',
      level: DIFFICULTY_LEVELS,
    })),
  );
  return { countries, places };
}

import { describe, expect, it } from 'vitest';
import { type BuildReport, outcomeLines, reportLines } from './build';
import { BOUNDARY_NOTE } from './overrides';
import { CONTAINMENT_TOLERANCE_KM } from './containment';

const report = (): BuildReport => ({
  manifest: {
    source: 'https://maptap.test/list.js',
    naturalEarth: { version: 'v0', files: [] },
    counts: { total: 12, active: 10, kept: 9, excluded: 1 },
    excluded: [{ id: 'p9', name: 'Nowhere', country: 'Atlantis', reason: 'not a country' }],
    countries: { byName: 4, byOverride: 2, pointOnly: 1, excludedNames: ['Atlantis'] },
    regionsTierCountries: ['france', 'germany'],
    outsideTolerance: [
      { id: 'p7', country: 'spain', region: 'spain.cadiz', km: 14.5, reason: 'on the coast' },
    ],
    droppedAdmin1: [{ code: 'FR-X', name: 'Xland', country: 'france', labelIn: 'spain' }],
  },
  countriesKept: 7,
  border: ['p3 (Border) → france'],
  sovereigns: [{ id: 'guadeloupe', sovereign: 'france' }],
  notes: [{ id: 'kosovo', note: 'disputed' }],
  mismatches: ['p4: admin "Bavaria" → germany.bayern, point in none'],
  snapped: ['p5 → france.corse (2.5 km)'],
  slivers: [{ move: 'move-1', row: 'row-1', part: 'part-1', share: 0.0123, km2: 4.56 }],
  hitAreas: [{ id: 'tuvalu', reefs: 3 }],
});

describe('[DAT-28] the build report', () => {
  it('prints what a reviewer should look at', () => {
    expect(reportLines(report())).toEqual([
      'places: total 12, active 10, kept 9, excluded 1',
      '  excluded p9 (Atlantis): not a country',
      'countries: 7 kept (by name 4, by override 2, point-only 1), excluded: Atlantis',
      'border places (1):\n  p3 (Border) → france',
      'regions tier (2): france, germany',
      'sovereigns (1): guadeloupe → france',
      'notes: kosovo: disputed',
      'admin mismatches (1):\n  p4: admin "Bavaria" → germany.bayern, point in none',
      'snapped points (1):\n  p5 → france.corse (2.5 km)',
      'admin-1 rows dropped, label point in another country (1):\n  FR-X Xland (france): label in spain',
      `boundaries: ${BOUNDARY_NOTE}`,
      'territory-move slivers and covered rows (1):\n  move-1: row-1, part-1, 1.230% of the row, 4.6 km²',
      `beyond ${CONTAINMENT_TOLERANCE_KM} km of country or region, allow-listed (1):\n  p7 (spain.cadiz) 14.5 km: on the coast`,
      'hit areas (1): tuvalu (3 reefs)',
    ]);
  });

  it('says after publishing whether validation passed, or each problem it found', () => {
    expect(outcomeLines([], '/out')).toEqual(['wrote /out, validation passed']);
    expect(outcomeLines(['places.json: a is not b', 'regions: c'], '/out')).toEqual([
      'validation failed (2), /out left unchanged:',
      '  places.json: a is not b',
      '  regions: c',
    ]);
  });
});

import { Rating } from 'ts-fsrs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import realCountries from '../../public/data/countries.topo.json';
import { clearDataCache } from '../data/fetchJson';
import { loadCountries, type CountryFeature } from '../data/loaders';
import { ALPHA_REGIONS, DATA, DATA_WITH_ALPHA } from './fixtures';
import { buildExerciseItem } from './item';
import {
  choiceResult,
  distanceText,
  formatKm,
  nameResult,
  RATING_LABEL,
  tapCountryText,
  tapResult,
  verdictText,
} from './result';

const KM_PER_DEG = (Math.PI * 6371) / 180;

describe('[EXR-18, EXR-C02] choiceResult', () => {
  const item = buildExerciseItem('country:beta', DATA);

  it('is correct when the item is chosen, graded by speed', () => {
    expect(choiceResult(item, 'country:beta', 1000)).toEqual({
      rating: Rating.Easy,
      correct: true,
      timeMs: 1000,
    });
    expect(choiceResult(item, 'country:beta', 20_000).rating).toBe(Rating.Hard);
  });

  it('is incorrect (Again) for another option, with no km or score', () => {
    expect(choiceResult(item, 'country:alpha', 1000)).toEqual({
      rating: Rating.Again,
      correct: false,
      timeMs: 1000,
    });
  });
});

describe('[EXR-19, EXR-C02] tapResult on a country', () => {
  const item = buildExerciseItem('country:beta', DATA);

  it('is correct inside, 0 km off, maptap 100', () => {
    expect(tapResult(item, [25, 45], 500)).toEqual({
      rating: Rating.Easy,
      correct: true,
      timeMs: 500,
      km: 0,
      maptapScore: 100,
    });
  });

  it('is an incorrect Hard for a near miss, with km to the border', () => {
    // 1° east of the east border at 45°N: ~79 km, inside the 150 km near miss.
    const r = tapResult(item, [31, 45], 500);
    expect(r).toMatchObject({ rating: Rating.Hard, correct: false });
    expect(r.km).toBeCloseTo(KM_PER_DEG * Math.cos((45 * Math.PI) / 180), -1);
    expect(r.maptapScore).toBeLessThan(100);
  });

  it('is an incorrect Again far away', () => {
    expect(tapResult(item, [-100, 0], 500)).toMatchObject({ rating: Rating.Again, correct: false });
  });
});

describe('[EXR-19, EXR-C02] tapResult on a place', () => {
  const item = buildExerciseItem('place:b1', DATA);

  it('measures km from the point', () => {
    const r = tapResult(item, [22, 45.5], 500);
    expect(r.km).toBeCloseTo(KM_PER_DEG * 0.5, 0);
    expect(r).toMatchObject({ rating: Rating.Good, correct: true });
    // round(100 · exp(-3.5 · 55.6 / 16250)) = round(98.8)
    expect(r.maptapScore).toBe(99);
  });
});

describe('[EXR-21, EXR-C02] tapResult on a region with a same-named sibling', () => {
  const twinned = ALPHA_REGIONS.features.map((f) =>
    f.id === 'alpha.south' ? { ...f, properties: { ...f.properties, name: 'North' } } : f,
  );
  const regions = { ...ALPHA_REGIONS, features: twinned };

  it('counts a tap inside the sibling as inside: 0 km off, maptap 100, correct', () => {
    const item = buildExerciseItem('region:alpha.north', { ...DATA_WITH_ALPHA, regions });
    expect(tapResult(item, [5, 42], 500)).toMatchObject({ correct: true, km: 0, maptapScore: 100 });
  });

  it('measures the same tap as outside when the sibling has another name', () => {
    const item = buildExerciseItem('region:alpha.north', DATA_WITH_ALPHA);
    const r = tapResult(item, [5, 42], 500);
    expect(r.km).toBeGreaterThan(0);
    expect(r.maptapScore).toBeLessThan(100);
  });
});

describe('[EXR-C05] RATING_LABEL', () => {
  it('names each rating for the playground', () => {
    expect(RATING_LABEL).toEqual({
      [Rating.Again]: 'Again',
      [Rating.Hard]: 'Hard',
      [Rating.Good]: 'Good',
      [Rating.Easy]: 'Easy',
    });
  });
});

describe('[EXR-13, EXR-C05] verdictText', () => {
  it("words each outcome without the scheduler's ratings", () => {
    expect(verdictText({ correct: true, rating: Rating.Easy })).toEqual({
      text: 'Correct · spot on',
      tone: 'right',
    });
    expect(verdictText({ correct: true, rating: Rating.Good })).toEqual({
      text: 'Correct',
      tone: 'right',
    });
    expect(verdictText({ correct: true, rating: Rating.Hard })).toEqual({
      text: 'Correct · slow',
      tone: 'right',
    });
    expect(verdictText({ correct: false, rating: Rating.Hard })).toEqual({
      text: 'Incorrect · near miss',
      tone: 'near',
    });
    expect(verdictText({ correct: false, rating: Rating.Again })).toEqual({
      text: 'Incorrect',
      tone: 'wrong',
    });
  });
});

describe('[EXR-14, EXR-C05] distanceText', () => {
  it('says inside or how far outside the border for countries and regions, and how far away for places', () => {
    expect(distanceText('country', 0)).toBe('inside the border');
    expect(distanceText('region', 4.06)).toBe('4.1 km outside the border');
    expect(distanceText('country', 18840.4)).toBe('18,840 km outside the border');
    expect(distanceText('place', 0)).toBe('0.0 km away');
    expect(distanceText('place', 21)).toBe('21 km away');
  });
});

describe('[EXR-14, EXR-C05] formatKm', () => {
  it('rounds to one decimal before choosing the format', () => {
    expect(formatKm(9.97)).toBe('10');
    expect(formatKm(9.94)).toBe('9.9');
    expect(formatKm(0)).toBe('0.0');
    expect(formatKm(1234.4)).toBe('1,234');
  });
});

describe('[EXR-C11, GRD-29] nameResult', () => {
  const item = buildExerciseItem('country:beta', DATA);

  it('is correct when the item is the one named, graded by speed, with no km or score', () => {
    expect(nameResult(item, 'country:beta', 1000)).toEqual({
      rating: Rating.Easy,
      correct: true,
      timeMs: 1000,
    });
    expect(nameResult(item, 'country:beta', 10_000).rating).toBe(Rating.Good);
    expect(nameResult(item, 'country:beta', 25_000).rating).toBe(Rating.Hard);
  });

  it('is incorrect (Again) for another country or for giving up (null)', () => {
    expect(nameResult(item, 'country:alpha', 1000)).toEqual({
      rating: Rating.Again,
      correct: false,
      timeMs: 1000,
    });
    expect(nameResult(item, null, 1000)).toEqual({
      rating: Rating.Again,
      correct: false,
      timeMs: 1000,
    });
  });
});

describe('[EXR-C05, GAM-04] tapCountryText on the committed country data', () => {
  let countries: CountryFeature[];
  beforeAll(async () => {
    clearDataCache();
    vi.stubGlobal('fetch', async () => Response.json(realCountries));
    try {
      countries = (await loadCountries()).features;
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the country holding the point', () => {
    expect(tapCountryText(countries, [19.1, 52.1])).toBe('Your tap: Poland');
  });

  it('says "in the sea" where no country holds the point', () => {
    expect(tapCountryText(countries, [-30, 30])).toBe('Your tap: in the sea');
  });

  it('uses the display name as loaded: a territory with its sovereign in brackets', () => {
    expect(tapCountryText(countries, [-64.75, 32.3])).toBe('Your tap: Bermuda (UK)');
  });
});

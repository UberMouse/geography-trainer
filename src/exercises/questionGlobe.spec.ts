import { describe, expect, it } from 'vitest';
import { boundsCentre, featureBounds, featureSpanKm, NEIGHBOURHOOD_VIEW_KM } from '../maps/camera';
import { answerPoint, midpoint, type LngLat } from '../maps/geo';
import { ALPHA_REGIONS, COUNTRIES, DATA, DATA_WITH_ALPHA } from './fixtures';
import { buildExerciseItem } from './item';
import type { ExerciseItem } from './types';
import {
  answeredMode,
  CONTINENT_VIEW_KM,
  questionCamera,
  questionMarkers,
  questionMode,
  questionReveal,
  L1_CONTEXT_MAX_SCALE,
  L1_CONTEXT_SCALE,
  REGION_CONTEXT_MIN_KM,
  REVEAL_FAR_SIDE_KM,
  REVEAL_WORLD_KM,
  revealCamera,
} from './questionGlobe';

/** An area item's feature and answer point. */
function area(item: ExerciseItem) {
  if (!('feature' in item.target)) throw new Error(`${item.id} is not an area`);
  return item.target;
}

const country = buildExerciseItem('country:alpha', DATA);
const region = buildExerciseItem('region:alpha.north', DATA_WITH_ALPHA);
const place = buildExerciseItem('place:n1', DATA_WITH_ALPHA);

/** The same data with Beta marked point-only, as `loadCountries` marks a country with no area. */
const pointOnlyData = {
  ...DATA,
  countries: {
    ...COUNTRIES,
    features: COUNTRIES.features.map((f) =>
      f.id === 'beta' ? { ...f, properties: { ...f.properties, pointOnly: true } } : f,
    ),
  },
};
const pointOnlyCountry = buildExerciseItem('country:beta', pointOnlyData);
const pointOnlyPlace = buildExerciseItem('place:b1', pointOnlyData);

describe('questionMode', () => {
  it('[EXR-01] highlights at L1, draws the borders at L2 and is bare at L3', () => {
    expect(questionMode(country, 1)).toBe(country.highlightMode);
    expect(questionMode(country, 2)).toBe(country.bordersMode);
    expect(questionMode(country, 3)).toEqual({ kind: 'bare' });
    expect(questionMode(place, 3)).toEqual({ kind: 'bare' });
  });

  it('[EXR-01, EXR-02] a region: highlighted at L1, its borders at L2, its country’s outline alone at L3', () => {
    expect(questionMode(region, 1)).toBe(region.highlightMode);
    expect(questionMode(region, 2)).toBe(region.bordersMode);
    expect(questionMode(region, 3)).toBe(region.bareMode);
    expect(region.bareMode).toEqual({ kind: 'regionBorders', country: COUNTRIES.features[0] });
    expect(region.bareMode).not.toHaveProperty('regions');
  });

  it('[EXR-C03] gives the same mode every time, so the globe does not redraw', () => {
    expect(questionMode(country, 3)).toBe(questionMode(place, 3));
    expect(questionMode(region, 3)).toBe(questionMode(region, 3));
  });
});

describe('[EXR-09, EXR-C03] questionCamera', () => {
  /** The L1 camera for an item: a span centred on its main part's bounds, `km` across. */
  const context = (item: ExerciseItem, km: number) => ({
    kind: 'span',
    at: boundsCentre(featureBounds(area(item).feature)),
    km,
  });

  it('L1: a large country is shown in its surroundings, L1_CONTEXT_SCALE times its span', () => {
    const km = L1_CONTEXT_SCALE * featureSpanKm(area(country).feature);
    expect(km).toBeGreaterThan(NEIGHBOURHOOD_VIEW_KM);
    expect(questionCamera(country, 1)).toEqual(context(country, km));
  });

  it('L1: a small country gets at least the neighbourhood', () => {
    const square = [
      [20, 40],
      [20, 41],
      [21, 41],
      [21, 40],
      [20, 40],
    ];
    const tiny = buildExerciseItem('country:beta', {
      ...DATA,
      countries: {
        ...COUNTRIES,
        features: COUNTRIES.features.map((f) =>
          f.id === 'beta'
            ? { ...f, geometry: { type: 'Polygon' as const, coordinates: [square] } }
            : f,
        ),
      },
    });
    expect(L1_CONTEXT_SCALE * featureSpanKm(area(tiny).feature)).toBeLessThan(
      NEIGHBOURHOOD_VIEW_KM,
    );
    expect(questionCamera(tiny, 1)).toEqual(context(tiny, NEIGHBOURHOOD_VIEW_KM));
  });

  it('[EXR-09, EXR-C06] L1: a tiny country is capped at L1_CONTEXT_MAX_SCALE times its span', () => {
    const square = [
      [20, 40],
      [20, 40.1],
      [20.1, 40.1],
      [20.1, 40],
      [20, 40],
    ];
    const tiny = buildExerciseItem('country:beta', {
      ...DATA,
      countries: {
        ...COUNTRIES,
        features: COUNTRIES.features.map((f) =>
          f.id === 'beta'
            ? { ...f, geometry: { type: 'Polygon' as const, coordinates: [square] } }
            : f,
        ),
      },
    });
    const span = featureSpanKm(area(tiny).feature);
    expect(L1_CONTEXT_MAX_SCALE * span).toBeLessThan(NEIGHBOURHOOD_VIEW_KM);
    expect(questionCamera(tiny, 1)).toEqual(context(tiny, L1_CONTEXT_MAX_SCALE * span));
  });

  it('L1: a large region is shown in its surroundings', () => {
    const km = L1_CONTEXT_SCALE * featureSpanKm(area(region).feature);
    expect(km).toBeGreaterThan(REGION_CONTEXT_MIN_KM);
    expect(questionCamera(region, 1)).toEqual(context(region, km));
  });

  it('L1: a small region gets at least REGION_CONTEXT_MIN_KM', () => {
    const small = buildExerciseItem('region:alpha.empty', DATA_WITH_ALPHA);
    expect(L1_CONTEXT_SCALE * featureSpanKm(area(small).feature)).toBeLessThan(
      REGION_CONTEXT_MIN_KM,
    );
    expect(questionCamera(small, 1)).toEqual(context(small, REGION_CONTEXT_MIN_KM));
  });

  it('[EXR-09, EXR-C06] L1: a tiny region is capped at L1_CONTEXT_MAX_SCALE times its span', () => {
    const square = [
      [0, 40],
      [0, 40.05],
      [0.05, 40.05],
      [0.05, 40],
      [0, 40],
    ];
    const tiny = buildExerciseItem('region:alpha.empty', {
      ...DATA_WITH_ALPHA,
      regions: {
        ...ALPHA_REGIONS,
        features: ALPHA_REGIONS.features.map((f) =>
          f.id === 'alpha.empty'
            ? { ...f, geometry: { type: 'Polygon' as const, coordinates: [square] } }
            : f,
        ),
      },
    });
    const span = featureSpanKm(area(tiny).feature);
    expect(L1_CONTEXT_MAX_SCALE * span).toBeLessThan(REGION_CONTEXT_MIN_KM);
    expect(questionCamera(tiny, 1)).toEqual(context(tiny, L1_CONTEXT_MAX_SCALE * span));
  });

  it('L1: a region outside its country’s main part follows the same rule on its own feature', () => {
    const isle = buildExerciseItem('region:alpha.isle', DATA_WITH_ALPHA);
    expect(isle.outsideFrame).toBe(true);
    const s = featureSpanKm(area(isle).feature);
    const km = Math.max(
      L1_CONTEXT_SCALE * s,
      Math.min(REGION_CONTEXT_MIN_KM, L1_CONTEXT_MAX_SCALE * s),
    );
    expect(questionCamera(isle, 1)).toEqual(context(isle, km));
  });

  it('[EXR-C06] pins L1_CONTEXT_SCALE, L1_CONTEXT_MAX_SCALE and REGION_CONTEXT_MIN_KM', () => {
    expect(L1_CONTEXT_SCALE).toBe(2.5);
    expect(L1_CONTEXT_MAX_SCALE).toBe(10);
    expect(REGION_CONTEXT_MIN_KM).toBe(300);
  });

  it('L1: flies to the neighbourhood of a place or a point-only country', () => {
    expect(questionCamera(place, 1)).toEqual({
      kind: 'span',
      at: [2, 47],
      km: NEIGHBOURHOOD_VIEW_KM,
    });
    expect(questionCamera(pointOnlyCountry, 1)).toEqual({
      kind: 'span',
      at: area(pointOnlyCountry).answer,
      km: NEIGHBOURHOOD_VIEW_KM,
    });
  });

  it('[EXR-09, EXR-10] L2: eases a country out to the continent view, and fits a region’s or place’s country', () => {
    expect(questionCamera(country, 2)).toEqual({ kind: 'zoomOut', km: CONTINENT_VIEW_KM });
    expect(questionCamera(region, 2)).toEqual({ kind: 'fit', feature: region.frame });
    expect(questionCamera(place, 2)).toEqual({ kind: 'fit', feature: place.frame });
  });

  it('L2: shows the whole world, centred between frame and target, for one outside the frame', () => {
    const isle = buildExerciseItem('region:alpha.isle', DATA_WITH_ALPHA);
    const islePlace = buildExerciseItem('place:i1', DATA_WITH_ALPHA);
    expect(questionCamera(isle, 2)).toEqual({
      kind: 'world',
      at: midpoint(answerPoint(isle.frame), area(isle).answer),
    });
    expect(questionCamera(islePlace, 2)).toEqual({
      kind: 'world',
      at: midpoint(answerPoint(islePlace.frame), [55.5, -21]),
    });
    // L2 still draws its country's region borders.
    expect(questionMode(isle, 2)).toBe(isle.bordersMode);
    expect(isle.bordersMode).toMatchObject({ kind: 'regionBorders' });
  });

  it('L2: flies to the neighbourhood of a point-only country for its place', () => {
    expect(questionCamera(pointOnlyPlace, 2)).toEqual({
      kind: 'span',
      at: answerPoint(pointOnlyPlace.frame),
      km: NEIGHBOURHOOD_VIEW_KM,
    });
    // A point-only country itself is a country question: out to the continent view.
    expect(questionCamera(pointOnlyCountry, 2)).toEqual({ kind: 'zoomOut', km: CONTINENT_VIEW_KM });
  });

  it('[EXR-09] L3: a region gets exactly its L2 move, opening or not', () => {
    const isle = buildExerciseItem('region:alpha.isle', DATA_WITH_ALPHA);
    expect(isle.outsideFrame).toBe(true);
    for (const r of [region, isle]) {
      expect(questionCamera(r, 3)).toEqual(questionCamera(r, 2));
      expect(questionCamera(r, 3, true)).toEqual(questionCamera(r, 2));
    }
    expect(questionCamera(region, 3)).toEqual({ kind: 'fit', feature: region.frame });
    expect(questionCamera(isle, 3)).toEqual({
      kind: 'world',
      at: midpoint(answerPoint(isle.frame), area(isle).answer),
    });
  });

  it('[EXR-10] an open-view question eases out to the continent view, unless it opens a page', () => {
    const zoomOut = { kind: 'zoomOut', km: CONTINENT_VIEW_KM };
    for (const [item, rung] of [
      [country, 2],
      [pointOnlyCountry, 2],
      [country, 3],
      [pointOnlyCountry, 3],
      [place, 3],
    ] as const) {
      expect(questionCamera(item, rung, false), `${item.id} at L${rung}`).toEqual(zoomOut);
      expect(questionCamera(item, rung, true), `${item.id} at L${rung} opening`).toEqual({
        kind: 'world',
      });
    }
  });

  it('[EXR-C06] CONTINENT_VIEW_KM is 7,500 km', () => {
    expect(CONTINENT_VIEW_KM).toBe(7_500);
  });

  it('[EXR-10] L1 and L2 make their own move when they open a page', () => {
    expect(questionCamera(region, 1, true)).toEqual(questionCamera(region, 1));
    expect(questionCamera(region, 2, true)).toEqual(questionCamera(region, 2));
  });

  it('[EXR-10] L3: a region opening a page does not start from the whole world', () => {
    expect(questionCamera(region, 3, true)).not.toEqual({ kind: 'world' });
  });
});

describe('[EXR-15, EXR-C03] questionReveal', () => {
  it('outlines an area target, with the tap and its answer point for a tap', () => {
    const tap: LngLat = [3, 44];
    expect(questionReveal(region, tap)).toEqual({
      target: { kind: 'area', feature: area(region).feature },
      tap: { at: tap, answer: area(region).answer },
    });
  });

  it('dots a place target at its point', () => {
    expect(questionReveal(place, [0, 0])).toEqual({
      target: { kind: 'point', at: [2, 47] },
      tap: { at: [0, 0], answer: [2, 47] },
    });
  });

  it('has no tap for a multiple-choice answer', () => {
    const reveal = questionReveal(country);
    expect(reveal.target.kind).toBe('area');
    expect(reveal).not.toHaveProperty('tap');
  });
});

describe('[EXR-16, EXR-C03] revealCamera', () => {
  it('frames the tap and the answer point together for a place', () => {
    expect(revealCamera(place, [10, 40])).toEqual({ kind: 'pair', a: [10, 40], b: [2, 47] });
  });

  it('frames the outline too for a country or region, so it shows whole', () => {
    if (!('feature' in country.target)) throw new Error('the fixture country has an outline');
    const { feature } = country.target;
    const [lng, lat] = answerPoint(feature);
    const tap: LngLat = [lng + 3, lat];
    expect(revealCamera(country, tap)).toEqual({ kind: 'pair', a: tap, b: [lng, lat], feature });
  });

  it('shows the whole globe for a far miss: halfway between, or on the answer when nearly opposite', () => {
    // [2, 47] to [60, 20]: about 5,300 km.
    expect(revealCamera(place, [60, 20])).toEqual({
      kind: 'world',
      at: midpoint([60, 20], [2, 47]),
    });
    expect(revealCamera(place, [-170, -40])).toEqual({ kind: 'world', at: [2, 47] });
  });
});

describe('[EXR-C06] camera distances', () => {
  it('the reveal shows the world beyond 5,000 km, on the answer beyond 9,000', () => {
    expect(REVEAL_WORLD_KM).toBe(5_000);
    expect(REVEAL_FAR_SIDE_KM).toBe(9_000);
  });
});

describe('[EXR-C03] questionMarkers', () => {
  it('[EXR-07, EXR-08] has no marker while unanswered', () => {
    expect(questionMarkers(place, false)).toEqual([]);
  });

  it('[EXR-24] names a region by its name alone, not its label', () => {
    expect(region.label).not.toBe(region.name);
    expect(questionMarkers(region, true)).toEqual([
      { kind: 'name', at: area(region).answer, text: region.name },
    ]);
  });

  it('[EXR-15] names the target at its answer point once answered, and nothing else', () => {
    expect(questionMarkers(place, true)).toEqual([{ kind: 'name', at: [2, 47], text: 'N1' }]);
    expect(questionMarkers(country, true)).toEqual([
      { kind: 'name', at: answerPoint(COUNTRIES.features[0]!), text: 'Alpha' },
    ]);
  });
});

describe('[EXR-C03] answeredMode', () => {
  const item = buildExerciseItem('country:beta', DATA);
  const countries = DATA.countries.features;

  it('is the countries borders, the same object for the same array, once answered with revealCountries', () => {
    const mode = answeredMode(item, 3, true, countries);
    expect(mode).toEqual({ kind: 'countryBorders', countries });
    expect(answeredMode(item, 3, true, countries)).toBe(mode);
  });

  it('is the question mode while unanswered, or without revealCountries', () => {
    expect(answeredMode(item, 3, false, countries)).toBe(questionMode(item, 3));
    expect(answeredMode(item, 3, true)).toBe(questionMode(item, 3));
    expect(answeredMode(item, 2, true)).toBe(item.bordersMode);
  });
});

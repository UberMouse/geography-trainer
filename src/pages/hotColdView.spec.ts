import { describe, expect, it } from 'vitest';
import realCountries from '../../public/data/countries.topo.json';
import {
  countryDisplayName,
  type CountriesData,
  type CountryFeature,
  type CountryProps,
} from '../data/loaders';
import { countryItemId } from '../engine/curriculum';
import { pickHotColdTarget } from '../engine/games';
import { mulberry32 } from '../engine/rng';
import { matchableCountries } from '../exercises/item';
import { answerPoint, type LngLat } from '../maps/geo';
import {
  afterGuessText,
  byDistance,
  countsAs,
  guessKm,
  HOT_COLD_BANDS,
  HOT_COLD_DOT_SPAN_KM,
  HOT_COLD_FILL_OPACITY,
  HOT_COLD_HIDDEN_TEXT,
  HOT_COLD_LEGEND_CAPTION,
  HOT_COLD_LEGEND_LABELS,
  HOT_COLD_LEGEND_TOUCHING,
  HOT_COLD_LEGEND_TARGET,
  HOT_COLD_NO_MATCH,
  HOT_COLD_TARGET,
  HOT_COLD_TOUCH_KM,
  HOT_COLD_TOUCHING,
  HOT_COLD_VIEW_KM,
  hotColdCamera,
  hotColdColour,
  hotColdDots,
  hotColdFills,
  hotColdKmText,
  hotColdMarkerText,
  hotColdReducer,
  initialHotCold,
  shownCountry,
  type HotColdAction,
  type HotColdState,
} from './hotColdView';

const run = (
  actions: HotColdAction[],
  from: HotColdState = initialHotCold('country:t'),
): HotColdState => actions.reduce(hotColdReducer, from);
const guessed = (id: string, km: number): HotColdAction => ({ type: 'guessed', id, km });

describe('[GAM-C05, GAM-13] the constants', () => {
  it('has the values the spec gives', () => {
    expect(HOT_COLD_BANDS).toEqual([
      { below: 250, colour: '#e31a1c' },
      { below: 1000, colour: '#fc4e2a' },
      { below: 2500, colour: '#fd8d3c' },
      { below: 5000, colour: '#feb24c' },
      { below: 10000, colour: '#fed976' },
      { below: Infinity, colour: '#ffffb2' },
    ]);
    expect(HOT_COLD_TOUCHING).toBe('#b10026');
    expect(HOT_COLD_TARGET).toBe('#22b8cf');
    expect(HOT_COLD_TOUCH_KM).toBe(1);
    expect(HOT_COLD_FILL_OPACITY).toBe(0.8);
    expect(HOT_COLD_VIEW_KM).toBe(4000);
    expect(HOT_COLD_DOT_SPAN_KM).toBe(100);
  });

  it('words the legend as the spec does', () => {
    expect(HOT_COLD_LEGEND_TOUCHING).toBe('touching');
    expect(HOT_COLD_LEGEND_LABELS).toEqual(['250', '1,000', '2,500', '5,000', '10,000 km']);
    expect(HOT_COLD_LEGEND_CAPTION).toBe('Border to border, from the hidden country');
    expect(HOT_COLD_LEGEND_TARGET).toBe('The hidden country');
  });
});

describe('[GAM-C05, GAM-13] hotColdColour', () => {
  it('is the touching colour at 0 and only there', () => {
    expect(hotColdColour(0)).toBe(HOT_COLD_TOUCHING);
    expect(hotColdColour(0.001)).toBe('#e31a1c');
  });

  it.each([
    [250, 0],
    [1000, 1],
    [2500, 2],
    [5000, 3],
    [10000, 4],
  ])('changes band at %i km: below it the band %i, from it the next', (edge, band) => {
    expect(hotColdColour(edge - 0.001)).toBe(HOT_COLD_BANDS[band]!.colour);
    expect(hotColdColour(edge)).toBe(HOT_COLD_BANDS[band + 1]!.colour);
  });

  it('keeps the last band for every farther distance', () => {
    expect(hotColdColour(10000)).toBe('#ffffb2');
    expect(hotColdColour(20000)).toBe('#ffffb2');
  });
});

describe('[GAM-C07, GAM-11, GAM-16, GAM-17] hotColdReducer', () => {
  it('appends a guess, and ends with a win on the hidden country', () => {
    const state = run([guessed('country:a', 500), guessed('country:t', 0)]);
    expect(state.guesses).toEqual([
      { id: 'country:a', km: 500 },
      { id: 'country:t', km: 0 },
    ]);
    expect(state.over).toBe('won');
  });

  it('ignores a guess already made', () => {
    const once = run([guessed('country:a', 500)]);
    expect(hotColdReducer(once, guessed('country:a', 900))).toBe(once);
  });

  it('ignores a guess once over, won or given up', () => {
    const won = run([guessed('country:t', 0)]);
    expect(hotColdReducer(won, guessed('country:a', 5))).toBe(won);
    const gaveUp = run([{ type: 'gaveUp' }]);
    expect(hotColdReducer(gaveUp, guessed('country:a', 5))).toBe(gaveUp);
  });

  it('gives up once, and not after a win', () => {
    const gaveUp = run([guessed('country:a', 5), { type: 'gaveUp' }]);
    expect(gaveUp.over).toBe('gaveUp');
    expect(hotColdReducer(gaveUp, { type: 'gaveUp' })).toBe(gaveUp);
    const won = run([guessed('country:t', 0)]);
    expect(hotColdReducer(won, { type: 'gaveUp' })).toBe(won);
    expect(won.over).toBe('won');
  });

  it('flags only once the game is over, and once per item', () => {
    const running = run([guessed('country:a', 5)]);
    expect(hotColdReducer(running, { type: 'flagged', itemId: 'country:a', kind: 'new' })).toBe(
      running,
    );
    const over = run([{ type: 'gaveUp' }], running);
    const flagged = hotColdReducer(over, { type: 'flagged', itemId: 'country:a', kind: 'review' });
    expect(flagged.flagged).toEqual({ 'country:a': 'review' });
    expect(hotColdReducer(flagged, { type: 'flagged', itemId: 'country:a', kind: 'new' })).toBe(
      flagged,
    );
    expect(
      hotColdReducer(flagged, { type: 'flagged', itemId: 'country:t', kind: 'new' }).flagged,
    ).toEqual({
      'country:a': 'review',
      'country:t': 'new',
    });
  });
});

describe('[GAM-C07, GAM-14] byDistance', () => {
  it('lists the closest first, and guesses at one distance in the order they were made', () => {
    const state = run([
      guessed('country:j', 7800),
      guessed('country:p', 0),
      guessed('country:s', 670),
      guessed('country:q', 0),
    ]);
    expect(byDistance(state).map((g) => g.id)).toEqual([
      'country:p',
      'country:q',
      'country:s',
      'country:j',
    ]);
    expect(state.guesses.map((g) => g.id)).toEqual([
      'country:j',
      'country:p',
      'country:s',
      'country:q',
    ]);
  });
});

describe('[GAM-C07, GAM-14] hotColdKmText', () => {
  it('says touching at 0, else whole km with en grouping', () => {
    expect(hotColdKmText(0)).toBe('touching');
    expect(hotColdKmText(1234.4)).toBe('1,234 km');
    expect(hotColdKmText(17170.6)).toBe('17,171 km');
    expect(hotColdKmText(670)).toBe('670 km');
  });

  it('rounds to whole km, so 1.4 km reads 1 km', () => {
    expect(hotColdKmText(1.4)).toBe('1 km');
    expect(hotColdKmText(0.4)).toBe('0 km');
  });
});

describe('[GAM-14, GAM-C08] afterGuessText', () => {
  const name = (id: string) => id.replace('country:', '').toUpperCase();
  const line = (...guesses: [string, number][]) =>
    afterGuessText(
      guesses.map(([id, km]) => ({ id: `country:${id}`, km })),
      name,
    );

  it('names the first guess with its distance and nothing more', () => {
    expect(line(['a', 1500])).toBe('A: 1,500 km.');
    expect(line(['p', 0])).toBe('P: touching.');
  });

  it('says a guess closer than every guess before it is', () => {
    expect(line(['a', 1500], ['b', 900])).toBe('B: 900 km. Closer than any guess before.');
    expect(line(['a', 1500], ['b', 900], ['c', 0])).toBe(
      'C: touching. Closer than any guess before.',
    );
  });

  it('names the closest guess so far when the guess is farther', () => {
    expect(line(['a', 900], ['b', 1500])).toBe('B: 1,500 km. Not as close as A (900 km).');
    expect(line(['a', 1500], ['b', 100], ['c', 100], ['d', 700])).toBe(
      'D: 700 km. Not as close as B (100 km).',
    );
  });

  it('says a guess shown at the same distance as the closest so far is as close as it', () => {
    expect(line(['p', 0], ['a', 0])).toBe('A: touching. As close as P (touching).');
    expect(line(['a', 669.6], ['b', 670.4])).toBe('B: 670 km. As close as A (670 km).');
    expect(line(['a', 1500], ['b', 900], ['c', 900])).toBe('C: 900 km. As close as B (900 km).');
  });
});

/** A clockwise box feature of a country, from west, south, east, north. */
const box = (
  id: string,
  [w, s, e, n]: [number, number, number, number],
  props: Partial<CountryProps> = {},
): CountryFeature => ({
  type: 'Feature',
  id,
  properties: { name: id, places: 0, hasRegions: false, ...props },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [w, s],
        [w, n],
        [e, n],
        [e, s],
        [w, s],
      ] as LngLat[],
    ],
  },
});

describe('[GAM-C07, GAM-12] guessKm', () => {
  const target = box('t', [0, 0, 1, 1]);

  it('is 0 for the hidden country itself, whatever shape is given', () => {
    expect(guessKm('country:t', target, 'country:t', box('far', [100, 50, 101, 51]))).toBe(0);
  });

  it('is the border distance, and 0 below HOT_COLD_TOUCH_KM', () => {
    // 0.005 degrees of longitude at the equator is about 0.56 km: touching; 0.05 is about 5.6 km.
    expect(guessKm('country:t', target, 'country:n', box('n', [1.005, 0, 2, 1]))).toBe(0);
    const km = guessKm('country:t', target, 'country:m', box('m', [1.05, 0, 2, 1]));
    expect(km).toBeGreaterThan(5);
    expect(km).toBeLessThan(6);
  });

  it('is 0 for shapes that touch or overlap', () => {
    expect(guessKm('country:t', target, 'country:s', box('s', [1, 0, 2, 1]))).toBe(0);
    expect(guessKm('country:t', target, 'country:o', box('o', [0.5, 0.5, 2, 2]))).toBe(0);
  });

  it('is exactly HOT_COLD_TOUCH_KM, not touching, just past it', () => {
    // 1 km along the equator is about 0.008993 degrees.
    const justOver = guessKm(
      'country:t',
      target,
      'country:k',
      box('k', [1 + 1.01 / 111.195, 0, 2, 1]),
    );
    expect(justOver).toBeGreaterThanOrEqual(HOT_COLD_TOUCH_KM);
  });
});

describe('[GAM-C08, GAM-13, GAM-16] what is drawn', () => {
  const features = [
    box('t', [0, 0, 10, 10]),
    box('big', [20, 0, 40, 20]),
    box('narrow', [50, 0, 50.5, 0.5]),
    box('disc', [60, 0, 60.01, 0.01], { pointOnly: true }),
  ];
  const featureOf = (itemId: string) => features.find((f) => countryItemId(f.id) === itemId)!;
  const state = (over: HotColdState['over'], ...guesses: [string, number][]) => ({
    targetId: 'country:t',
    guesses: guesses.map(([id, km]) => ({ id: `country:${id}`, km })),
    over,
  });

  it('fills each guess by its distance, keyed by feature id, and the hidden country only once over', () => {
    expect(hotColdFills(state(null, ['big', 0], ['narrow', 300]), featureOf)).toEqual({
      big: HOT_COLD_TOUCHING,
      narrow: '#fc4e2a',
    });
    expect(hotColdFills(state('gaveUp', ['big', 0]), featureOf)).toEqual({
      big: HOT_COLD_TOUCHING,
      t: HOT_COLD_TARGET,
    });
  });

  it('fills a won hidden country in the target colour, not by its distance of 0', () => {
    expect(hotColdFills(state('won', ['big', 0], ['t', 0]), featureOf)).toEqual({
      big: HOT_COLD_TOUCHING,
      t: HOT_COLD_TARGET,
    });
  });

  it('adds a dot, in the fill colour at the answer point with its feature id, for point-only and narrow countries only', () => {
    const drawn = state(null, ['big', 0], ['narrow', 300], ['disc', 12000]);
    const fills = hotColdFills(drawn, featureOf);
    expect(hotColdDots(drawn, fills, featureOf)).toEqual([
      { id: 'narrow', at: answerPoint(featureOf('country:narrow')), colour: '#fc4e2a' },
      { id: 'disc', at: answerPoint(featureOf('country:disc')), colour: '#ffffb2' },
    ]);
  });

  it('gives the hidden country a dot in its colour once over, when it is small, and once only when it was guessed', () => {
    const small = box('s', [0, 0, 0.5, 0.5]);
    const of = (id: string) => (id === 'country:s' ? small : featureOf(id));
    const gaveUp = { targetId: 'country:s', guesses: [], over: 'gaveUp' as const };
    expect(hotColdDots(gaveUp, hotColdFills(gaveUp, of), of)).toEqual([
      { id: 's', at: answerPoint(small), colour: HOT_COLD_TARGET },
    ]);
    const won = {
      targetId: 'country:s',
      guesses: [{ id: 'country:s', km: 0 }],
      over: 'won' as const,
    };
    expect(hotColdDots(won, hotColdFills(won, of), of)).toHaveLength(1);
  });
});

describe('[GAM-C05, GAM-13] hotColdCamera', () => {
  it('shows at least 4,000 km around a small country, centred on its answer point', () => {
    const small = box('s', [0, 0, 1, 1]);
    expect(hotColdCamera(small)).toEqual({
      kind: 'span',
      at: answerPoint(small),
      km: HOT_COLD_VIEW_KM,
    });
  });

  it('shows 1.5 times a big country’s span, so all of it', () => {
    const move = hotColdCamera(box('b', [0, 0, 60, 10]));
    expect(move.kind === 'span' && move.km).toBeGreaterThan(HOT_COLD_VIEW_KM);
  });
});

describe('[GAM-10, GAM-C06] the hidden country drawn from the committed data', () => {
  const geometries = (
    realCountries as unknown as {
      objects: { countries: { geometries: { id: string; properties: CountryProps }[] } };
    }
  ).objects.countries.geometries;
  const countries = {
    countries: geometries.map((g) => ({ id: g.id, name: countryDisplayName(g.properties) })),
  } as unknown as CountriesData;
  const ids = matchableCountries(countries).map((c) => c.id);

  it('has 242 countries and territories, in the data’s order', () => {
    expect(ids).toHaveLength(242);
    expect(ids).toEqual(geometries.map((g) => countryItemId(g.id)));
  });

  it('hides Germany for seed 24', () => {
    expect(pickHotColdTarget(ids, mulberry32(24))).toBe('country:germany');
  });
});

describe('[GAM-C08, GAM-15] which country the globe names', () => {
  const nameOf = (id: string) => id.toUpperCase();
  const running = {
    targetId: 'T',
    guesses: [
      { id: 'A', km: 1500 },
      { id: 'B', km: 300 },
    ],
    over: null,
  };
  const over = { ...running, over: 'gaveUp' as const };

  it('counts a guess, and the hidden country only once over; nothing else, nor null', () => {
    expect(countsAs(running, 'A')).toBe(true);
    expect(countsAs(running, 'T')).toBe(false);
    expect(countsAs(over, 'T')).toBe(true);
    expect(countsAs(over, 'Z')).toBe(false);
    expect(countsAs(over, null)).toBe(false);
  });

  it('shows the hovered row, else the globe hover, else the selection, each only when it counts', () => {
    expect(shownCountry(running, 'A', 'B', 'B')).toBe('A');
    expect(shownCountry(running, null, 'B', 'A')).toBe('B');
    expect(shownCountry(running, 'T', 'B', null)).toBe('B');
    expect(shownCountry(running, null, null, 'A')).toBe('A');
    expect(shownCountry(running, null, 'Z', 'A')).toBe('A');
    expect(shownCountry(running, null, 'Z', 'Y')).toBeNull();
    expect(shownCountry(running, null, null, 'T')).toBeNull();
    expect(shownCountry(over, null, null, 'T')).toBe('T');
  });

  it('words the marker with the guess distance, or the hidden country once over', () => {
    expect(hotColdMarkerText(running, 'A', nameOf)).toBe('A · 1,500 km');
    expect(hotColdMarkerText(running, 'B', nameOf)).toBe('B · 300 km');
    expect(hotColdMarkerText(over, 'T', nameOf)).toBe(`T · ${HOT_COLD_HIDDEN_TEXT}`);
    expect(
      hotColdMarkerText({ ...over, guesses: [{ id: 'T', km: 0 }], over: 'won' }, 'T', nameOf),
    ).toBe('T · the hidden country');
  });

  it('has the spec wording for the hidden country and for no match', () => {
    expect(HOT_COLD_HIDDEN_TEXT).toBe('the hidden country');
    expect(HOT_COLD_NO_MATCH).toBe('No country or territory is called that.');
  });
});

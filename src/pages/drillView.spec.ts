import { describe, expect, it } from 'vitest';
import { GATE_WAVE2_MASTERED_COUNTRIES } from '../engine/config';
import {
  buildCurriculum,
  countryItemId,
  curriculumRegions,
  itemKey,
  placeItemId,
  regionItemId,
  unlockedBy,
} from '../engine/curriculum';
import type { ItemProgress } from '../engine/srs';
import { earlyCountries, gateFillers, withFillersMastered } from '../engine/gateFixtures';
import type { Country, Place } from '../engine/types';
import type { AreaFeature } from '../maps/geo';
import type { CountryFeature, RegionFeature, RegionsData } from '../data/loaders';
import {
  childRows,
  drillGlobe,
  itemNames,
  noChildrenText,
  resolveDrillRoute,
  sortOffMap,
  splitByFrame,
} from './drillView';
import { drillMode } from './progressGlobe';
import { PROGRESS_COLOURS, itemLook } from './progressView';
import { showsTestOutLink, testOutLabel, testOutPath } from './testOutView';

const countries: Country[] = [
  { id: 'fr', name: 'France', places: 2, hasRegions: true, regions: [] },
  { id: 'de', name: 'Germany', places: 1, hasRegions: true, regions: [] },
  { id: 'sg', name: 'Singapore', places: 1, hasRegions: false, regions: [] },
  { id: 'nowhere', name: 'Nowhere', places: 0, hasRegions: false, regions: [] },
];
const place = (id: string, country: string, region: string | null): Place => ({
  id,
  name: id.toUpperCase(),
  country,
  region,
  lat: 0,
  lng: 0,
  type: 'city',
  level: 1,
});
const places = [
  place('paris', 'fr', 'fr.idf'),
  place('lyon', 'fr', 'fr.ara'),
  place('berlin', 'de', 'de.be'),
  place('changi', 'sg', null),
];
const regions = [
  { id: 'fr.idf', country: 'fr' },
  { id: 'fr.ara', country: 'fr' },
  { id: 'de.be', country: 'de' },
];
// The fillers (placeless countries) are in the curriculum only, so `opened` can open every gate;
// so are the early countries (CUR-21), so that France, Germany and Singapore each keep a gate.
const fillers = gateFillers();
const early = earlyCountries(3);
const curriculum = buildCurriculum([...countries, ...early.countries, ...fillers], regions, [
  ...places,
  ...early.places,
]);

// Mastered: L3 passed on two different days.
const mastered = (itemId: string): ItemProgress =>
  ({
    itemId,
    rung: 3,
    highestRung: 3,
    cards: {},
    l3PassDays: ['2026-01-10', '2026-01-20'],
    inL3Lapse: false,
    introducedAt: 1,
  }) as unknown as ItemProgress;

/** `progress` with every filler mastered: every gate (CUR-21) is open. */
const opened = (progress: Record<string, ItemProgress>) =>
  withFillersMastered(progress, mastered('country:filler'), fillers);

describe('[SCR-13, SCR-C09] resolveDrillRoute', () => {
  const resolve = (c: string, r?: string) => resolveDrillRoute(curriculum, countries, c, r);

  it('resolves a known country, with whether it has a regions tier', () => {
    expect(resolve('fr')).toEqual({ kind: 'country', countryId: 'fr', hasRegions: true });
    expect(resolve('sg')).toEqual({ kind: 'country', countryId: 'sg', hasRegions: false });
  });

  it('resolves a country with no places', () => {
    expect(resolve('nowhere')).toMatchObject({ kind: 'country' });
  });

  it('sends an unknown country back to Progress', () => {
    expect(resolve('atlantis')).toEqual({ kind: 'not-found', back: '/progress' });
    expect(resolve('atlantis', 'fr.idf')).toEqual({ kind: 'not-found', back: '/progress' });
  });

  it('resolves a region of the country by its full id', () => {
    expect(resolve('fr', 'fr.idf')).toEqual({
      kind: 'region',
      countryId: 'fr',
      regionId: 'fr.idf',
    });
  });

  it('sends a region of another country back to the country', () => {
    expect(resolve('fr', 'de.be')).toEqual({ kind: 'not-found', back: '/progress/fr' });
  });

  it('sends an unknown region back to the country', () => {
    expect(resolve('fr', 'fr.nope')).toEqual({ kind: 'not-found', back: '/progress/fr' });
  });

  it('sends a region URL under a country without a regions tier back to the country', () => {
    expect(resolve('sg', 'sg.x')).toEqual({ kind: 'not-found', back: '/progress/sg' });
  });

  it('does not take a place id for a region id', () => {
    expect(resolve('sg', 'changi')).toEqual({ kind: 'not-found', back: '/progress/sg' });
  });
});

describe('[SCR-14, SCR-C09] childRows', () => {
  const names = new Map([
    [countryItemId('fr'), 'France'],
    [countryItemId('de'), 'Germany'],
    [regionItemId('fr.idf'), 'Ile-de-France'],
    [regionItemId('fr.ara'), 'Auvergne'],
    [placeItemId('paris'), 'Paris'],
  ]);

  // France has 2 places, so its gate is GATE_WAVE2_MASTERED_COUNTRIES.
  const gateText = (name: string, soFar: number) =>
    `Opens once you've mastered ${name} and ${GATE_WAVE2_MASTERED_COUNTRIES} countries in all, ${soFar} so far`;
  // An answered row that is not mastered: `isIntroduced`.
  const answered = (itemId: string) =>
    ({ ...mastered(itemId), l3PassDays: [], cards: { 1: { reps: 1 } } }) as unknown as ItemProgress;

  it('lists a locked country’s regions with what unlocks them and a link each', () => {
    const rows = childRows(curriculum, opened({}), countryItemId('fr'), names);
    expect(rows.map((r) => [r.name, r.state, r.stateLabel, r.unlockText, r.href])).toEqual([
      ['Auvergne', 'locked', 'Locked', 'Master France to unlock', '/progress/fr/fr.ara'],
      ['Ile-de-France', 'locked', 'Locked', 'Master France to unlock', '/progress/fr/fr.idf'],
    ]);
  });

  it('names the gate’s count too when the gate also holds a country that is not mastered', () => {
    const progress = { [countryItemId('de')]: mastered(countryItemId('de')) };
    const rows = childRows(curriculum, progress, countryItemId('fr'), names);
    expect(rows.map((r) => [r.state, r.unlockText])).toEqual([
      ['locked', gateText('France', 1)],
      ['locked', gateText('France', 1)],
    ]);
  });

  it('names the gate’s count too on a never-answered region of a mastered country whose gate is shut', () => {
    const fr = countryItemId('fr');
    const [row] = childRows(curriculum, { [fr]: mastered(fr) }, regionItemId('fr.idf'), names);
    expect(row).toMatchObject({ state: 'locked', unlockText: gateText('Ile-de-France', 1) });
  });

  it('names only the region once it has been answered, though its country’s gate is shut', () => {
    const fr = countryItemId('fr');
    const idf = regionItemId('fr.idf');
    const progress = { [fr]: mastered(fr), [idf]: answered(idf) };
    const [row] = childRows(curriculum, progress, idf, names);
    expect(row).toMatchObject({ state: 'locked', unlockText: 'Master Ile-de-France to unlock' });
  });

  it('shows the regions as new, with no unlock text, once the country is mastered', () => {
    const progress = opened({ [countryItemId('fr')]: mastered(countryItemId('fr')) });
    const rows = childRows(curriculum, progress, countryItemId('fr'), names);
    expect(rows.map((r) => [r.state, r.unlockText])).toEqual([
      ['new', null],
      ['new', null],
    ]);
  });

  it('holds a mastered country’s unanswered children behind its gate, saying when they open', () => {
    const fr = countryItemId('fr');
    const ara = regionItemId('fr.ara');
    const progress = { [fr]: mastered(fr), [ara]: answered(ara) };
    const rows = childRows(curriculum, progress, fr, names);
    expect(rows.map((r) => [r.name, r.state, r.unlockText])).toEqual([
      ['Auvergne', 'learning', null],
      ['Ile-de-France', 'locked', "Opens once you've mastered 150 countries, 1 so far"],
    ]);
  });

  it('lists a region’s places without links, naming the region that unlocks them', () => {
    const [row] = childRows(curriculum, {}, regionItemId('fr.idf'), names);
    expect(row).toMatchObject({
      name: 'Paris',
      tier: 'place',
      state: 'locked',
      unlockText: 'Master Ile-de-France to unlock',
      href: null,
    });
  });

  it('lists the places of a country without a regions tier', () => {
    const sg = countryItemId('sg');
    const rows = childRows(curriculum, {}, sg, new Map([[sg, 'Singapore']]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tier: 'place',
      state: 'locked',
      unlockText: gateText('Singapore', 0),
    });
    const open = childRows(curriculum, opened({ [sg]: mastered(sg) }), sg, new Map());
    expect(open[0]).toMatchObject({ state: 'new', unlockText: null });
  });

  it('is empty for a country with no places', () => {
    expect(childRows(curriculum, {}, countryItemId('nowhere'), names)).toEqual([]);
  });
});

describe('[SCR-14, SCR-C09] childRows order', () => {
  it('sorts rows by name, whatever the curriculum order', () => {
    const names = new Map([
      [regionItemId('fr.idf'), 'Zeta'],
      [regionItemId('fr.ara'), 'alpha'],
    ]);
    const rows = childRows(curriculum, {}, countryItemId('fr'), names);
    expect(rows.map((r) => r.name)).toEqual(['alpha', 'Zeta']);
  });
});

describe('[SCR-16, SCR-C09] splitByFrame', () => {
  const square: AreaFeature = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0, 10],
          [10, 10],
          [10, 0],
          [0, 0],
        ],
      ],
    },
  };

  it('keeps points inside the fitted frame and sets outlying ones aside', () => {
    const items = [
      { id: 'in', at: [5, 5] as [number, number] },
      { id: 'far', at: [-150, 60] as [number, number] },
    ];
    const { onMap, off } = splitByFrame(square, items, (i) => i.at);
    expect(onMap.map((i) => i.id)).toEqual(['in']);
    expect(off.map((i) => i.id)).toEqual(['far']);
  });
});

describe('[SCR-15, SCR-16, SCR-17] drillGlobe', () => {
  const box = (x: number, y: number, size = 10) => ({
    type: 'Polygon' as const,
    coordinates: [
      [
        [x, y],
        [x, y + size],
        [x + size, y + size],
        [x + size, y],
        [x, y],
      ],
    ],
  });
  const outline: CountryFeature = {
    type: 'Feature',
    id: 'xx',
    properties: { name: 'Xland', places: 3 } as CountryFeature['properties'],
    geometry: box(0, 0),
  };
  const region = (id: string, name: string, x: number, y: number): RegionFeature => ({
    type: 'Feature',
    id,
    properties: { name, places: 1 },
    geometry: box(x, y, 2),
  });
  const regionData: RegionsData = {
    features: [region('xx.near', 'Near', 4, 4), region('xx.far', 'Far', -150, 60)],
    regions: [],
  };
  const at = (
    id: string,
    country: string,
    region: string | null,
    lng: number,
    lat: number,
  ): Place => ({
    ...place(id, country, region),
    lng,
    lat,
  });
  const xPlaces = [
    at('home', 'xx', 'xx.near', 5, 5),
    at('away', 'xx', 'xx.far', -150, 60),
    at('other', 'yy', null, 5, 5),
  ];

  it('a region route draws that region alone, with its places as dots and nothing off-map', () => {
    const g = drillGlobe({
      places: xPlaces,
      countryId: 'xx',
      outline,
      regions: regionData,
      route: { kind: 'region', regionId: 'xx.far' },
    });
    expect(g.features.map((f) => f.id)).toEqual(['xx.far']);
    expect(g.dots).toEqual([{ id: 'away', name: 'AWAY', at: [-150, 60] }]);
    expect(g.offMap).toEqual([]);
  });

  it('a country with regions draws its on-frame regions, no dots, and names the off-frame ones', () => {
    const g = drillGlobe({
      places: xPlaces,
      countryId: 'xx',
      outline,
      regions: regionData,
      route: { kind: 'country' },
    });
    expect(g.features.map((f) => f.id)).toEqual(['xx.near']);
    expect(g.dots).toEqual([]);
    expect(g.offMap).toEqual([{ id: 'xx.far', name: 'Far', isRegion: true }]);
  });

  it('a country without regions draws its outline and on-frame places, and names the off-frame ones', () => {
    const g = drillGlobe({
      places: xPlaces,
      countryId: 'xx',
      outline,
      regions: null,
      route: { kind: 'country' },
    });
    expect(g.features).toEqual([outline]);
    expect(g.dots).toEqual([{ id: 'home', name: 'HOME', at: [5, 5] }]);
    expect(g.offMap).toEqual([{ id: 'away', name: 'AWAY', isRegion: false }]);
  });
});

describe('[SCR-16, SCR-C09] sortOffMap', () => {
  it('sorts regions and places together by name', () => {
    const entries = [
      { id: 'b', name: 'Navassa Island', isRegion: false },
      { id: 'a', name: 'Alaska', isRegion: true },
      { id: 'c', name: 'Gibraltar', isRegion: false },
    ];
    expect(sortOffMap(entries).map((e) => e.name)).toEqual([
      'Alaska',
      'Gibraltar',
      'Navassa Island',
    ]);
    expect(entries[0]?.name).toBe('Navassa Island');
  });
});

describe('[SCR-18, SCR-C09] the test-out link', () => {
  const fr = countryItemId('fr');
  const idf = regionItemId('fr.idf');
  const shows = (progress: Record<string, ItemProgress>, finished: string[] = [], itemId = fr) =>
    showsTestOutLink(curriculum, progress, new Set(finished), itemId);
  /** The link's tier, as the drill page words it: the plural of the child tier. */
  const linkTier = (itemId: string) => `${unlockedBy(curriculum, itemId)!.tier}s`;

  it('shows on a mastered item none of whose children is studied', () => {
    expect(shows(opened({ [fr]: mastered(fr) }))).toBe(true);
    expect(shows({ [idf]: mastered(idf) }, [], idf)).toBe(true);
  });

  it('hides on a mastered country whose gate is shut', () => {
    expect(shows({ [fr]: mastered(fr) })).toBe(false);
  });

  it('hides once the item’s test-out is finished', () => {
    expect(shows({ [fr]: mastered(fr) }, ['placement:country:fr'])).toBe(false);
  });

  it('does not show on an item that is not mastered', () => {
    expect(shows({})).toBe(false);
  });

  it('names the item and the child tier, and opens the item’s test-out page', () => {
    expect(linkTier(fr)).toBe('regions');
    expect(linkTier(countryItemId('sg'))).toBe('places');
    expect(testOutLabel('France', 'regions')).toBe("Test out of France's regions");
    expect(testOutPath(fr)).toBe('/placement/fr');
    expect(testOutPath(idf)).toBe('/placement/fr/fr.idf');
  });
});

describe('[SCR-13, SCR-14, SCR-15, SCR-C08, SCR-C09] a region with no places', () => {
  // China, a gated country (the early countries hold more places), with Guangdong and Beijing
  // holding places and Wan Chai none (CUR-23).
  const cnCountry: Country = {
    id: 'cn',
    name: 'China',
    places: 2,
    hasRegions: true,
    regions: ['cn.wc'],
  };
  const cnPlaces = [place('canton', 'cn', 'cn.gd'), place('peking', 'cn', 'cn.bj')];
  const cn = buildCurriculum(
    [cnCountry, ...early.countries, ...fillers],
    curriculumRegions([cnCountry], cnPlaces),
    [...cnPlaces, ...early.places],
  );
  const china = countryItemId('cn');
  const gd = regionItemId('cn.gd');
  const bj = regionItemId('cn.bj');
  const wc = regionItemId('cn.wc');
  const names = new Map([
    [china, 'China'],
    [gd, 'Guangdong'],
    [bj, 'Beijing'],
    [wc, 'Wan Chai'],
  ]);
  const rowOf = (progress: Record<string, ItemProgress>, id: string) =>
    childRows(cn, progress, china, names).find((r) => r.itemId === id);
  const regionFeature: RegionFeature = {
    type: 'Feature',
    id: '',
    properties: { name: '', places: 0 },
    geometry: { type: 'Polygon', coordinates: [] },
  };
  // An answered row that is not mastered: `isIntroduced`.
  const answered = (itemId: string) =>
    ({ ...mastered(itemId), l3PassDays: [], cards: { 1: { reps: 1 } } }) as unknown as ItemProgress;

  it('resolves to the region’s page, which has no rows and says there are no places to learn', () => {
    expect(resolveDrillRoute(cn, [cnCountry], 'cn', 'cn.wc')).toEqual({
      kind: 'region',
      countryId: 'cn',
      regionId: 'cn.wc',
    });
    expect(childRows(cn, {}, wc, names)).toEqual([]);
    expect(noChildrenText('region')).toBe('No places to learn here.');
    expect(noChildrenText('country')).toBe('No regions or places to learn here.');
  });

  it('is listed under its country, with a link', () => {
    expect(rowOf({}, wc)).toMatchObject({
      name: 'Wan Chai',
      tier: 'region',
      href: '/progress/cn/cn.wc',
    });
  });

  it('names the country while it is not mastered, and the gate while it is shut', () => {
    expect(rowOf(opened({}), wc)).toMatchObject({
      state: 'locked',
      unlockText: 'Master China to unlock',
    });
    expect(rowOf({ [china]: mastered(china) }, wc)).toMatchObject({
      state: 'locked',
      unlockText: "Opens once you've mastered 150 countries, 1 so far",
    });
  });

  it('counts the country’s regions with places once the gate is open, until they are all mastered', () => {
    const progress = opened({ [china]: mastered(china) });
    expect(rowOf(progress, wc)).toMatchObject({
      state: 'locked',
      unlockText: "Opens once you've mastered China's 2 regions with places, 0 so far",
    });
    expect(rowOf(progress, gd)).toMatchObject({ state: 'new', unlockText: null });
    expect(rowOf({ ...progress, [gd]: mastered(gd) }, wc)).toMatchObject({
      unlockText: "Opens once you've mastered China's 2 regions with places, 1 so far",
    });
    expect(rowOf({ ...progress, [gd]: mastered(gd), [bj]: mastered(bj) }, wc)).toMatchObject({
      state: 'new',
      unlockText: null,
    });
    expect(rowOf({ ...progress, [wc]: answered(wc) }, wc)).toMatchObject({
      state: 'learning',
      unlockText: null,
    });
  });

  it('fills every region of the country on its globe, the one with no places too', () => {
    const progress = opened({ [china]: mastered(china) });
    const features = [gd, bj, wc].map((id) => ({ ...regionFeature, id: itemKey(id) }));
    const mode = drillMode(
      features,
      (id) => itemLook(cn, progress, regionItemId(id)).fill,
      [],
      () => null,
    );
    expect(mode.kind === 'progress' && mode.fills).toEqual({
      'cn.gd': PROGRESS_COLOURS.new,
      'cn.bj': PROGRESS_COLOURS.new,
      'cn.wc': PROGRESS_COLOURS.locked,
    });
  });
});

describe('[SCR-C09] itemNames', () => {
  it('names every country, every region of the given owners and every place by item id', () => {
    const owner = { regions: [{ id: 'fr.idf', name: 'Ile-de-France' }] } as unknown as RegionsData;
    const names = itemNames(countries, [owner], places);
    expect(names.get('country:fr')).toBe('France');
    expect(names.get('region:fr.idf')).toBe('Ile-de-France');
    expect(names.get('place:paris')).toBe('PARIS');
    expect(names.size).toBe(countries.length + 1 + places.length);
    expect(itemNames(countries, [], []).size).toBe(countries.length);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDataCache } from '../data/fetchJson';
import { loadFactCard } from './loadFactCard';
import { flagSrc, loadCountryFacts, loadFlagCredits, loadRegionFacts } from './loaders';

// The place data's display names; the facts files come through the stubbed fetch.
vi.mock('../data/loaders', () => ({
  loadCountries: () =>
    Promise.resolve({
      countries: [
        { id: 'france', name: 'France' },
        { id: 'jersey', name: 'Jersey (UK)' },
      ],
    }),
  loadRegions: (countryId: string) =>
    Promise.resolve({ regions: [{ id: `${countryId}.bayern`, name: 'Bavaria' }] }),
}));

const france = {
  id: 'france',
  wikidata: 'Q142',
  flag: 'flags/france.png',
  capitals: ['Paris'],
  currencies: ['euro'],
  languages: ['French'],
  industries: null,
  exports: null,
  resources: null,
};
const jersey = { ...france, id: 'jersey', flag: 'flags/jersey.png', capitals: ['Saint Helier'] };
const bayern = { id: 'germany.bayern', wikidata: 'Q980', flag: null, capitals: ['Munich'] };
const flags = [
  {
    file: 'flags/france.png',
    name: 'France',
    commons: 'Flag of France.svg',
    licence: 'Public domain',
    artist: null,
  },
];

const files: Record<string, unknown> = {
  '/facts/countries.json': [france, jersey],
  '/facts/regions/germany.json': [bayern],
  '/facts/regions/italy.json': [],
  '/facts/flags.json': flags,
};

let fetchMock: ReturnType<typeof vi.fn>;
const failing = new Set<string>();
const fetched = () => fetchMock.mock.calls.map(([url]) => url as string);

beforeEach(() => {
  clearDataCache();
  failing.clear();
  fetchMock = vi.fn(async (url: string) => {
    if (failing.has(url)) return new Response('boom', { status: 503 });
    const body = files[url];
    return body === undefined ? new Response('', { status: 404 }) : Response.json(body);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('[FCT-C08] facts loaders', () => {
  it('[FCT-07] loadCountryFacts maps the countries by id and fetches the file once', async () => {
    const [a, b] = await Promise.all([loadCountryFacts(), loadCountryFacts()]);
    expect(a).toBe(b);
    expect(a.get('france')).toEqual(france);
    expect(await loadCountryFacts()).toBe(a);
    expect(fetched()).toEqual(['/facts/countries.json']);
  });

  it('[FCT-07] loadRegionFacts fetches only that country’s region file, once', async () => {
    const [a, b] = await Promise.all([loadRegionFacts('germany'), loadRegionFacts('germany')]);
    expect(a).toBe(b);
    expect(a.get('germany.bayern')).toEqual(bayern);
    expect(fetched()).toEqual(['/facts/regions/germany.json']);
  });

  it('[SCR-27] loadFlagCredits returns flags.json as stored, fetched once', async () => {
    expect(await loadFlagCredits()).toEqual(flags);
    await loadFlagCredits();
    expect(fetched()).toEqual(['/facts/flags.json']);
  });

  it('[FCT-07] fetches under the site’s base path', async () => {
    vi.stubEnv('BASE_URL', '/geo/');
    await loadCountryFacts().catch(() => {});
    await loadRegionFacts('germany').catch(() => {});
    await loadFlagCredits().catch(() => {});
    expect(fetched()).toEqual([
      '/geo/facts/countries.json',
      '/geo/facts/regions/germany.json',
      '/geo/facts/flags.json',
    ]);
    expect(flagSrc('flags/france.png')).toBe('/geo/facts/flags/france.png');
  });

  it('[FCT-06] a failed load is not kept: the next call tries again', async () => {
    failing.add('/facts/countries.json');
    await expect(loadCountryFacts()).rejects.toThrow(/HTTP 503/);
    failing.clear();
    expect((await loadCountryFacts()).get('france')).toEqual(france);
    expect(fetched()).toEqual(['/facts/countries.json', '/facts/countries.json']);
  });
});

describe('[FCT-C09] loadFactCard', () => {
  it('[FCT-01, FCT-02] a country item’s card, under its display name', async () => {
    expect(await loadFactCard('country:jersey')).toMatchObject({
      name: 'Jersey (UK)',
      flag: '/facts/flags/jersey.png',
      lines: [
        { label: 'Capital', value: 'Saint Helier' },
        { label: 'Currency', value: 'euro' },
        { label: 'Language', value: 'French' },
      ],
    });
  });

  it('[FCT-01] a name item shows its country’s card', async () => {
    expect(await loadFactCard('name:france')).toEqual(await loadFactCard('country:france'));
  });

  it('[FCT-04, FCT-07] a region item’s card loads its country’s region file and no other', async () => {
    expect(await loadFactCard('region:germany.bayern')).toMatchObject({
      name: 'Bavaria',
      flag: null,
      lines: [{ label: 'Capital', value: 'Munich' }],
    });
    expect(fetched()).toEqual(['/facts/regions/germany.json']);
  });

  it('[FCT-01] a place item has no card and fetches nothing', async () => {
    expect(await loadFactCard('place:paris')).toBeNull();
    expect(fetched()).toEqual([]);
  });

  it('[FCT-C09] an id missing from its facts file has no card', async () => {
    expect(await loadFactCard('country:atlantis')).toBeNull();
    expect(await loadFactCard('region:italy.bayern')).toBeNull();
  });

  it('[FCT-06] rejects when the facts fail to load, and loads them on the next try', async () => {
    failing.add('/facts/countries.json');
    await expect(loadFactCard('country:france')).rejects.toThrow();
    failing.clear();
    expect(await loadFactCard('country:france')).not.toBeNull();
  });
});

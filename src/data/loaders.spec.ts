import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { clearDataCache } from './fetchJson';
import { loadCountries, loadPlaces, loadRegions, SOVEREIGN_SHORT } from './loaders';

/** A one-polygon topology whose single geometry is a clockwise 2 x 2 degree square. */
function topology(objectName: string, id: string, properties: object) {
  return {
    type: 'Topology',
    arcs: [
      [
        [0, 0],
        [0, 2],
        [2, 2],
        [2, 0],
        [0, 0],
      ],
    ],
    objects: {
      [objectName]: {
        type: 'GeometryCollection',
        geometries: [{ type: 'Polygon', id, properties, arcs: [[0]] }],
      },
    },
  };
}

const files: Record<string, unknown> = {
  '/data/countries.topo.json': topology('countries', 'france', {
    name: 'France',
    ne: ['FRA'],
    places: 5,
    hasRegions: true,
    regions: ['france.brittany'],
  }),
  '/data/places.json': [
    {
      id: 'paris',
      name: 'Paris',
      country: 'france',
      region: null,
      lat: 48.8,
      lng: 2.3,
      type: 'capital',
      level: 1,
    },
  ],
  '/data/regions/france.topo.json': topology('regions', 'france.brittany', {
    name: 'Brittany',
    places: 2,
  }),
};

let fetchMock: ReturnType<typeof vi.fn>;
const failing = new Set<string>();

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
});

describe('[STO-C10] loaders', () => {
  it('[STO-17, STO-C11] loadCountries returns features and engine Countries, fetching once', async () => {
    const [a, b] = await Promise.all([loadCountries(), loadCountries()]);
    expect(a).toBe(b);
    expect(a.features[0]).toMatchObject({
      id: 'france',
      properties: { name: 'France', places: 5 },
    });
    expect(a.countries).toEqual([
      { id: 'france', name: 'France', places: 5, hasRegions: true, regions: ['france.brittany'] },
    ]);
    await loadCountries();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/data/countries.topo.json');
  });

  it('[STO-C10] loadCountries gives a country without the regions property `regions: []`', async () => {
    const original = files['/data/countries.topo.json'];
    onTestFinished(() => {
      files['/data/countries.topo.json'] = original;
    });
    files['/data/countries.topo.json'] = topology('countries', 'saba', {
      name: 'Saba',
      places: 1,
      hasRegions: false,
    });
    const { countries } = await loadCountries();
    expect(countries).toEqual([
      { id: 'saba', name: 'Saba', places: 1, hasRegions: false, regions: [] },
    ]);
  });

  it.each([
    ['Bermuda', { sovereign: 'United Kingdom' }, 'Bermuda (UK)'],
    ['Guam', { sovereign: 'United States' }, 'Guam (US)'],
    ['Greenland', { sovereign: 'Denmark' }, 'Greenland (Denmark)'],
    [
      'United Kingdom',
      { note: 'Gibraltar and the Cyprus bases' },
      'United Kingdom (Gibraltar and the Cyprus bases)',
    ],
    ['France', {}, 'France'],
  ])('[STO-C10, EXR-25] loadCountries names %s (with %o) as %s', async (name, extra, named) => {
    const original = files['/data/countries.topo.json'];
    onTestFinished(() => {
      files['/data/countries.topo.json'] = original;
    });
    files['/data/countries.topo.json'] = topology('countries', 'x', {
      name,
      places: 1,
      hasRegions: false,
      ...extra,
    });
    const { features, countries } = await loadCountries();
    expect(countries[0]!.name).toBe(named);
    expect(features[0]!.properties.name).toBe(named);
    expect(features[0]!.properties).toMatchObject(extra);
  });

  it('[STO-C10] SOVEREIGN_SHORT shortens the United Kingdom and the United States only', () => {
    expect(SOVEREIGN_SHORT).toEqual({ 'United Kingdom': 'UK', 'United States': 'US' });
  });

  it('[STO-20] loadCountries marks a country stored as a point, and only that one', async () => {
    const topo = topology('countries', 'france', { name: 'France', places: 5, hasRegions: true });
    topo.objects.countries!.geometries.push({
      type: 'Point',
      id: 'saba',
      properties: { name: 'Saba', places: 1, hasRegions: false, radiusKm: 4 },
      coordinates: [1000, 1000],
    } as never);
    files['/data/countries.topo.json'] = {
      ...topo,
      transform: { scale: [0.01, 0.01], translate: [-63, 17] },
    };
    const { features } = await loadCountries();
    const [france, saba] = features;
    expect(saba!.properties.pointOnly).toBe(true);
    expect(saba!.geometry.type).toBe('Polygon');
    expect(france!.properties).not.toHaveProperty('pointOnly');
  });

  it('[STO-20] loadCountries marks a country stored as a zero-area polygon too', async () => {
    const topo = topology('countries', 'france', { name: 'France', places: 5, hasRegions: true });
    topo.arcs.push([
      [1000, 1000],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    topo.objects.countries!.geometries.push({
      type: 'Polygon',
      id: 'vatican-city',
      properties: { name: 'Vatican City', places: 2, hasRegions: false },
      arcs: [[1]],
    });
    files['/data/countries.topo.json'] = {
      ...topo,
      transform: { scale: [0.01, 0.01], translate: [12, 41] },
    };
    const { features } = await loadCountries();
    const [france, vatican] = features;
    expect(vatican!.properties.pointOnly).toBe(true);
    expect(france!.properties).not.toHaveProperty('pointOnly');
  });

  it('[STO-17] loadPlaces returns the flat list', async () => {
    const places = await loadPlaces();
    expect(places.map((p) => p.id)).toEqual(['paris']);
    expect(fetchMock).toHaveBeenCalledWith('/data/places.json');
  });

  it('[STO-18] loadRegions returns features and engine Regions for a country', async () => {
    const { features, regions } = await loadRegions('france');
    expect(features[0]).toMatchObject({
      id: 'france.brittany',
      properties: { name: 'Brittany', places: 2 },
    });
    expect(regions).toEqual([
      { id: 'france.brittany', name: 'Brittany', country: 'france', places: 2 },
    ]);
    expect(fetchMock).toHaveBeenCalledWith('/data/regions/france.topo.json');
  });

  it('[STO-18] loadRegions rejects for a country without regions or unknown, without fetching its file', async () => {
    files['/data/countries.topo.json'] = topology('countries', 'monaco', {
      name: 'Monaco',
      ne: ['MCO'],
      places: 1,
      hasRegions: false,
    });
    await expect(loadRegions('monaco')).rejects.toThrow(/no regions tier/);
    await expect(loadRegions('nowhere')).rejects.toThrow(/Unknown country/);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/data/countries.topo.json']);
  });

  it('[STO-19, STO-C11] rejects with the URL and status, and a failed fetch is not cached', async () => {
    failing.add('/data/places.json');
    await expect(loadPlaces()).rejects.toThrow('/data/places.json: HTTP 503');
    failing.clear();
    await expect(loadPlaces()).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

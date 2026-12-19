import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Manifest, PlaceOut, TopoGeometry, Topology } from './emit';
import {
  type DataFiles,
  MAX_COUNTRIES_BYTES,
  MAX_HIT_OVERLAP_KM2,
  MAX_REGION_FILE_BYTES,
  validateData,
  validateDataDir,
} from './validate';

// Every geometry is the same square around (0, 0), where every place sits.
const topo = (name: string, geometries: TopoGeometry[]): Topology => ({
  type: 'Topology',
  arcs: [
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ],
  ],
  objects: { [name]: { type: 'GeometryCollection', geometries } },
});
const geometry = (id: string, properties: Record<string, unknown> = {}): TopoGeometry => ({
  type: 'Polygon',
  id,
  properties,
  arcs: [[0]],
});
const place = (id: string, country: string, region: string | null): PlaceOut => ({
  id,
  name: id,
  country,
  region,
  lat: 0,
  lng: 0,
  type: 'city',
  level: 1,
});

function valid(): DataFiles {
  const manifest: Manifest = {
    source: 'https://maptap.gg/data/master_locations_v2.js',
    naturalEarth: { version: 'v5.1.2', files: [] },
    counts: { total: 4, active: 3, kept: 2, excluded: 1 },
    excluded: [{ id: 'nemo', name: 'Point Nemo', country: 'Pacific Ocean', reason: 'ocean' }],
    countries: { byName: 2, byOverride: 0, pointOnly: 0, excludedNames: ['Pacific Ocean'] },
    regionsTierCountries: ['aland'],
    outsideTolerance: [],
    droppedAdmin1: [],
  };
  return {
    places: [place('p1', 'aland', 'aland.north'), place('p2', 'bland', null)],
    countries: topo('countries', [
      geometry('aland', { hasRegions: true }),
      geometry('bland', { hasRegions: false }),
    ]),
    regions: { aland: topo('regions', [geometry('aland.north'), geometry('aland.south')]) },
    manifest,
    sizes: { 'places.json': 100, 'countries.topo.json': 100, 'regions/aland.topo.json': 100 },
  };
}

function problemsAfter(
  change: (files: DataFiles) => void,
  allowList: Record<string, string> = {},
): string[] {
  const files = valid();
  change(files);
  // The fixture's countries share one square, so the overlap check has its own tests below.
  return validateData(files, allowList, { overlaps: false });
}

describe('[DAT-25] validateData', () => {
  it('passes consistent data', () => {
    expect(validateData(valid(), {}, { overlaps: false })).toEqual([]);
  });

  describe('[DAT-25, DAT-C21] hit-area overlaps', () => {
    // Clockwise, as the build writes rings: d3 reads the other way round as the rest of the globe.
    const square = (west: number): [number, number][] => [
      [west, -0.5],
      [west, 0.5],
      [west + 1, 0.5],
      [west + 1, -0.5],
      [west, -0.5],
    ];
    // One degree squares (about 12 000 km², under the check's 30 000 km² shortcut): aland's spans
    // -0.5 to 0.5 degrees east, bland's starts at `west`.
    const overlapsWith = (west: number, options?: { overlaps?: boolean }): string[] => {
      const files = valid();
      files.countries = { ...files.countries, arcs: [square(-0.5), square(west)] };
      const [aland, bland] = files.countries.objects.countries!.geometries;
      aland!.arcs = [[0]];
      bland!.arcs = [[1]];
      return validateData(files, {}, options).filter((p) => p.startsWith('hit areas overlap'));
    };

    it('pins the limit to 0.1 km²', () => {
      expect(MAX_HIT_OVERLAP_KM2).toBe(0.1);
    });

    it('fails on two countries overlapping by more than the limit, naming the pair', () => {
      expect(overlapsWith(0)).toEqual([
        expect.stringMatching(/^hit areas overlap: aland × bland: \d+\.\d\d km²$/),
      ]);
    });

    it('passes countries that only touch or overlap by a sliver', () => {
      expect(overlapsWith(0.5)).toEqual([]);
      // 1e-6 degrees of overlap, about 0.012 km².
      expect(overlapsWith(0.5 - 1e-6)).toEqual([]);
      expect(overlapsWith(5)).toEqual([]);
    });

    it('skips the check with { overlaps: false }', () => {
      expect(overlapsWith(0, { overlaps: false })).toEqual([]);
    });
  });

  it('fails on a place whose country is not in countries.topo.json', () => {
    expect(problemsAfter((f) => (f.places[1]!.country = 'atlantis'))).toEqual([
      'place p2: country atlantis is not in countries.topo.json',
    ]);
  });

  it('fails on a sovereign that is not another country in the countries file', () => {
    const set = (sovereign: string) => (f: DataFiles) => {
      f.countries.objects.countries!.geometries[1]!.properties = { name: 'Bland', sovereign };
      f.countries.objects.countries!.geometries[0]!.properties = {
        hasRegions: true,
        name: 'Aland',
      };
    };
    expect(problemsAfter(set('Aland'))).toEqual([]);
    for (const bad of ['Atlantis', 'Bland']) {
      expect(problemsAfter(set(bad))).toEqual([
        `country bland: sovereign "${bad}" is not another country in the countries file`,
      ]);
    }
  });

  it('fails on a place in a regions-tier country with no region', () => {
    expect(problemsAfter((f) => (f.places[0]!.region = null))).toEqual([
      'place p1: regions-tier country aland but no region',
    ]);
  });

  it("fails on a region id not in that country's region file", () => {
    expect(problemsAfter((f) => (f.places[0]!.region = 'aland.west'))).toEqual([
      'place p1: region aland.west is not in regions/aland.topo.json',
    ]);
  });

  it('fails on a regions-tier country with no region file', () => {
    expect(problemsAfter((f) => delete f.regions.aland)).toEqual([
      'regions-tier country aland has no region file',
    ]);
  });

  it('fails on a region file for a country without a regions tier', () => {
    expect(
      problemsAfter((f) => (f.regions.bland = topo('regions', [geometry('bland.x')]))),
    ).toEqual(['regions/bland.topo.json: bland is not a regions-tier country']);
  });

  it('fails on a region for a country without a regions tier', () => {
    expect(problemsAfter((f) => (f.places[1]!.region = 'bland.x'))).toEqual([
      'place p2: country bland has no regions tier but region bland.x',
    ]);
  });

  it('fails on duplicate place, country and region ids', () => {
    expect(problemsAfter((f) => f.places.push(place('p1', 'bland', null)))).toContain(
      'duplicate place id p1',
    );
    expect(
      problemsAfter((f) => f.countries.objects.countries!.geometries.push(geometry('bland'))),
    ).toEqual(['duplicate country id bland']);
    expect(
      problemsAfter((f) =>
        f.regions.aland!.objects.regions!.geometries.push(geometry('aland.south')),
      ),
    ).toEqual(['duplicate region id aland.south']);
  });

  it('fails when kept + excluded is not active', () => {
    expect(problemsAfter((f) => (f.manifest.counts.active = 4))).toEqual([
      'kept (2) + excluded (1) != active (4) of 4',
    ]);
  });

  it('fails when places.json does not hold the kept count', () => {
    expect(problemsAfter((f) => f.places.pop())).toEqual([
      'places.json has 1 places, manifest says 2 kept',
    ]);
  });

  it('[DAT-C11] limits countries to 1 500 000 bytes and each region file to 600 000, places not at all', () => {
    expect(MAX_COUNTRIES_BYTES).toBe(1_500_000);
    expect(MAX_REGION_FILE_BYTES).toBe(600_000);
    expect(problemsAfter((f) => (f.sizes['places.json'] = 1e9))).toEqual([]);
  });

  it('[DAT-C11] fails when a file is over its size bound', () => {
    expect(problemsAfter((f) => (f.sizes['countries.topo.json'] = MAX_COUNTRIES_BYTES))).toEqual(
      [],
    );
    expect(
      problemsAfter((f) => (f.sizes['countries.topo.json'] = MAX_COUNTRIES_BYTES + 1)),
    ).toEqual([
      `countries.topo.json is ${MAX_COUNTRIES_BYTES + 1} bytes, over the ${MAX_COUNTRIES_BYTES} byte limit`,
    ]);
    expect(
      problemsAfter((f) => (f.sizes['regions/aland.topo.json'] = MAX_REGION_FILE_BYTES + 1)),
    ).toEqual([
      `regions/aland.topo.json is ${MAX_REGION_FILE_BYTES + 1} bytes, over the ${MAX_REGION_FILE_BYTES} byte limit`,
    ]);
  });

  it('re-checks containment against the allow-list and the manifest', () => {
    const far = (f: DataFiles) => (f.places[1]!.lng = 1.5);
    expect(problemsAfter(far)).toEqual([
      'place p2 lies 55.6 km outside bland and is not on the containment allow-list',
    ]);
    expect(problemsAfter(far, { p2: 'reef' })).toEqual([
      'manifest.json outsideTolerance does not match the containment check',
    ]);
    const listed = (f: DataFiles) => {
      far(f);
      f.manifest.outsideTolerance = [
        { id: 'p2', country: 'bland', region: null, km: 55.6, reason: 'reef' },
      ];
    };
    expect(problemsAfter(listed, { p2: 'reef' })).toEqual([]);
    expect(problemsAfter((f) => f, { p1: 'stale' })).toEqual([
      'containment allow-list entry p1 is stale: no place with that id lies beyond 10 km',
    ]);
  });
});

describe('[DAT-25] validateDataDir', () => {
  it('reads a public/data layout from disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'build-data-'));
    try {
      const files = valid();
      await mkdir(join(dir, 'regions'));
      await writeFile(join(dir, 'places.json'), JSON.stringify(files.places));
      await writeFile(join(dir, 'countries.topo.json'), JSON.stringify(files.countries));
      await writeFile(join(dir, 'regions', 'aland.topo.json'), JSON.stringify(files.regions.aland));
      await writeFile(join(dir, 'manifest.json'), JSON.stringify(files.manifest));
      expect(await validateDataDir(dir, {}, { overlaps: false })).toEqual([]);

      await writeFile(
        join(dir, 'places.json'),
        JSON.stringify([...files.places, place('p1', 'bland', null)]),
      );
      expect(await validateDataDir(dir, {}, { overlaps: false })).toContain(
        'duplicate place id p1',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

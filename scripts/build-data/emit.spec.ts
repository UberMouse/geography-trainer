import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type DataOut,
  type Manifest,
  type ShapeOut,
  type Topology,
  QUANTIZATION,
  SIMPLIFY,
  SMALL_SHAPE_KM2,
  SMALL_SIMPLIFY,
  countryProperties,
  publishData,
  toTopology,
} from './emit';
import { square } from './fixtures/geometry';
import type { Polygon } from 'geojson';

describe('[DAT-22] toTopology', () => {
  it('merges point-only shapes into the object, sorted by id, with their properties', async () => {
    const topology = await toTopology('countries', [
      { id: 'zed', areas: [square(0, 0)], properties: { name: 'Zed' } },
      { id: 'dot', areas: [], point: [5, 5], properties: { radiusKm: 4 } },
      { id: 'amy', areas: [square(2, 0), square(4, 0)], properties: { name: 'Amy' } },
    ]);
    expect(Object.keys(topology.objects)).toEqual(['countries']);
    const geometries = topology.objects.countries!.geometries;
    expect(geometries.map((g) => [g.id, g.type, g.properties])).toEqual([
      ['amy', 'MultiPolygon', { name: 'Amy' }],
      ['dot', 'Point', { radiusKm: 4 }],
      ['zed', 'Polygon', { name: 'Zed' }],
    ]);
  });

  it('fails naming a shape that comes out empty', async () => {
    await expect(
      toTopology('regions', [
        { id: 'kept', areas: [square(0, 0)], properties: {} },
        { id: 'lost', areas: [], properties: {} },
      ]),
    ).rejects.toThrow('regions: simplification lost lost');
  });
});

describe('[DAT-24] publishData', () => {
  let root: string;
  let target: string;
  let staging: string;
  const data = (marker: string): DataOut => ({
    places: [],
    countries: { type: 'Topology', objects: {} },
    regions: new Map(),
    manifest: { source: marker } as unknown as Manifest,
    sourceMd: marker,
  });
  const leftovers = async () => [
    ...(await readdir(root)).filter((f) => f !== 'data' && f !== 'staging'),
    ...(existsSync(staging) ? await readdir(staging) : []),
  ];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'publish-'));
    target = join(root, 'data');
    staging = join(root, 'staging');
    await mkdir(target);
    await writeFile(join(target, 'SOURCE.md'), 'committed');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('leaves the target byte-unchanged when validation reports problems', async () => {
    let validated = '';
    const problems = await publishData(target, staging, data('new'), async (dir) => {
      validated = await readFile(join(dir, 'SOURCE.md'), 'utf8');
      return ['bad'];
    });
    expect([problems, validated]).toEqual([['bad'], 'new']);
    expect(await readdir(target)).toEqual(['SOURCE.md']);
    expect(await readFile(join(target, 'SOURCE.md'), 'utf8')).toBe('committed');
    expect(await leftovers()).toEqual([]);
  });

  it('leaves the target unchanged and cleans up when validation throws', async () => {
    await expect(
      publishData(target, staging, data('new'), () => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    expect(await readFile(join(target, 'SOURCE.md'), 'utf8')).toBe('committed');
    expect(await leftovers()).toEqual([]);
  });

  it('replaces the target when validation passes', async () => {
    expect(await publishData(target, staging, data('new'), async () => [])).toEqual([]);
    expect(await readFile(join(target, 'SOURCE.md'), 'utf8')).toBe('new');
    expect(existsSync(join(target, 'places.json'))).toBe(true);
    expect(await leftovers()).toEqual([]);
  });

  it('creates the target when there was none', async () => {
    await rm(target, { recursive: true });
    expect(await publishData(target, staging, data('new'), async () => [])).toEqual([]);
    expect(await readFile(join(target, 'SOURCE.md'), 'utf8')).toBe('new');
    expect(await leftovers()).toEqual([]);
  });
});

describe('[DAT-C10] simplification settings', () => {
  it('keeps 27% of points, 99% of a shape under 5000 km², and quantizes at 1e5', async () => {
    expect(SIMPLIFY).toBe('27%');
    expect(SMALL_SHAPE_KM2).toBe(5000);
    expect(SMALL_SIMPLIFY).toBe('99%');
    expect(QUANTIZATION).toBe('1e5');
    const topology = await toTopology('countries', [
      { id: 'one', areas: [square(0, 0)], properties: {} },
    ]);
    const { scale } = topology.transform as { scale: [number, number] };
    expect(scale[0]).toBeCloseTo(1 / (1e5 - 1), 12);
  });
});

/** A ring of `n` points around (lng, lat), its radius (degrees) a sawtooth between r and r·(1 − teeth). */
function jagged(lng: number, lat: number, r: number, n: number, teeth: number): Polygon {
  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const radius = r * (i % 2 === 0 ? 1 : 1 - teeth);
    ring.push([lng + radius * Math.cos(a), lat + radius * Math.sin(a)]);
  }
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}

/** Planar area (square degrees) of a closed ring. */
function ringArea(ring: ReadonlyArray<readonly number[]>): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    sum += ring[i - 1]![0]! * ring[i]![1]! - ring[i]![0]! * ring[i - 1]![1]!;
  }
  return Math.abs(sum) / 2;
}

/** The area and point count of a one-ring geometry in `topology`, its arc decoded. */
function decodedRing(topology: Topology, id: string): { area: number; points: number } {
  const { scale, translate } = topology.transform as { scale: number[]; translate: number[] };
  const geometry = topology.objects.countries!.geometries.find((g) => g.id === id)!;
  const index = (geometry.arcs as number[][])[0]![0]!;
  const arc = (topology.arcs as number[][][])[index < 0 ? -1 - index : index]!;
  let x = 0;
  let y = 0;
  const ring = arc.map(([dx, dy]) => {
    x += dx!;
    y += dy!;
    return [x * scale[0]! + translate[0]!, y * scale[1]! + translate[1]!];
  });
  return { area: ringArea(ring), points: ring.length };
}

describe('[DAT-22] a small country keeps its area', () => {
  // A jagged island of about 3000 km² beside a large, much more detailed country.
  const isle = jagged(40, 0, 0.3, 400, 0.1);
  const mainland: ShapeOut = {
    id: 'mainland',
    areas: [jagged(0, 0, 5, 20000, 0.05)],
    properties: {},
  };
  const withIsle = (area: Polygon, small: boolean) =>
    toTopology('countries', [{ id: 'isle', areas: [area], properties: {} }, mainland], { small });

  it('is simplified far less than the large country beside it, keeping its area', async () => {
    const spared = decodedRing(await withIsle(isle, true), 'isle');
    const plain = decodedRing(await withIsle(isle, false), 'isle');
    const original = ringArea(isle.coordinates[0]!);
    expect(spared.points).toBeGreaterThan(4 * plain.points);
    expect(spared.area).toBeGreaterThan(0.9 * original);
    expect(spared.area).toBeGreaterThan(plain.area);
  });

  it('applies only to a shape under 5000 km²', async () => {
    // Radius 0.42° with these teeth is about 6200 km².
    const big = decodedRing(await withIsle(jagged(40, 0, 0.42, 400, 0.1), true), 'isle');
    const small = decodedRing(await withIsle(isle, true), 'isle');
    expect(big.points).toBeLessThan(small.points / 2);
  });
});

describe('[DAT-22] simplification keeps every part', () => {
  it('keeps a tiny island beside a detailed coastline', async () => {
    const ring: [number, number][] = [];
    for (let i = 0; i < 400; i++) {
      const a = (2 * Math.PI * i) / 400;
      ring.push([5 * Math.cos(a) + 0.05 * Math.sin(37 * a), 5 * Math.sin(a)]);
    }
    ring.push(ring[0]!);
    const topology = await toTopology('countries', [
      {
        id: 'isles',
        areas: [{ type: 'Polygon', coordinates: [ring] }, square(20, 0, 0.001)],
        properties: {},
      },
    ]);
    const [isles] = topology.objects.countries!.geometries;
    expect(isles!.type).toBe('MultiPolygon');
    expect((isles!.arcs as unknown[]).length).toBe(2);
  });
});

describe('[DAT-C14] the written files', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'write-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('writes the five outputs: compact JSON with a final newline, the manifest indented', async () => {
    const target = join(root, 'data');
    const regions = await toTopology('regions', [
      { id: 'aland.north', areas: [square(0, 0)], properties: { name: 'North', places: 1 } },
    ]);
    const manifest = { source: 'x', counts: { kept: 1 } } as unknown as Manifest;
    const places = [
      {
        id: 'p',
        name: 'P',
        country: 'aland',
        region: 'aland.north',
        lat: 0.5,
        lng: 0.5,
        type: 'city',
        level: 1,
      },
    ];
    const data: DataOut = {
      places,
      countries: { type: 'Topology', objects: {} },
      regions: new Map([['aland', regions]]),
      manifest,
      sourceMd: '# Data source\n',
    };
    expect(await publishData(target, join(root, 'staging'), data, async () => [])).toEqual([]);
    expect((await readdir(target)).sort()).toEqual([
      'SOURCE.md',
      'countries.topo.json',
      'manifest.json',
      'places.json',
      'regions',
    ]);
    expect(await readdir(join(target, 'regions'))).toEqual(['aland.topo.json']);
    const read = (path: string) => readFile(join(target, path), 'utf8');
    expect(await read('places.json')).toBe(`${JSON.stringify(places)}\n`);
    expect(await read('regions/aland.topo.json')).toBe(`${JSON.stringify(regions)}\n`);
    expect(await read('manifest.json')).toBe(`${JSON.stringify(manifest, null, 2)}\n`);
    expect(await read('SOURCE.md')).toBe('# Data source\n');
  });
});

describe('[DAT-21, DAT-C16] countryProperties', () => {
  const base = { name: 'China', ne: ['CHN'], places: 3 };

  it('lists every region id of a regions-tier country, sorted, those with no places too', () => {
    expect(countryProperties(base, ['zhejiang', 'hong-kong-kwun-tong', 'anhui'])).toEqual({
      ...base,
      hasRegions: true,
      regions: ['anhui', 'hong-kong-kwun-tong', 'zhejiang'],
    });
  });

  it('gives a country without a regions tier no regions key', () => {
    const props = countryProperties({ ...base, radiusKm: 4 }, undefined);
    expect(props).toEqual({ ...base, hasRegions: false, radiusKm: 4 });
    expect('regions' in props).toBe(false);
  });

  it('[DAT-34, DAT-C22] writes sovereign and note after radiusKm, in key order, only when given', () => {
    const props = countryProperties(
      { note: 'Gibraltar', sovereign: 'France', radiusKm: 4, ...base },
      ['a'],
    );
    expect(Object.keys(props)).toEqual([
      'name',
      'ne',
      'places',
      'hasRegions',
      'regions',
      'radiusKm',
      'sovereign',
      'note',
    ]);
    const plain = countryProperties(base, undefined);
    expect('sovereign' in plain || 'note' in plain).toBe(false);
  });
});

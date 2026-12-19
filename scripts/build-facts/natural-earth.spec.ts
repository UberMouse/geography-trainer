import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Feature } from 'geojson';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { square } from '../build-data/fixtures/geometry';
import { NE_FILES, NE_VERSION, loadNaturalEarth } from '../build-data/natural-earth';

const unit = (code: string, wikidata: string): Feature => ({
  type: 'Feature',
  properties: { SU_A3: code, WIKIDATAID: wikidata },
  geometry: square(0, 0),
});
const row = (code: string, wikidata: string): Feature => ({
  type: 'Feature',
  properties: { adm1_code: code, name: code, wikidataid: wikidata, longitude: 0.5, latitude: 0.25 },
  geometry: square(0, 0),
});
const collection = (features: Feature[]) => ({ type: 'FeatureCollection', features });

describe('[FCT-C01] the Natural Earth cache', () => {
  let cache: string;
  beforeEach(async () => {
    cache = await mkdtemp(join(tmpdir(), 'facts-ne-'));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(cache, { recursive: true, force: true });
  });

  it('gives the map units’ WIKIDATAID and the admin-1 rows’ wikidataid and label points, offline', async () => {
    const release = {
      [NE_FILES.mapUnits]: collection([unit('AAA', 'Q1'), unit('BBB', '')]),
      [NE_FILES.mapSubunits]: collection([]),
      [NE_FILES.admin1]: collection([row('AAA-1', 'Q11'), row('AAA-2', '')]),
      [NE_FILES.disputedAreas]: collection([]),
      [NE_FILES.reefs]: collection([]),
    };
    await mkdir(join(cache, NE_VERSION), { recursive: true });
    for (const [file, fc] of Object.entries(release)) {
      await writeFile(join(cache, NE_VERSION, `${file}.geojson`), JSON.stringify(fc));
    }
    vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in this test')));
    const ne = await loadNaturalEarth(cache);
    expect(ne.mapUnits.map((u) => [u.code, u.wikidata])).toEqual([
      ['AAA', 'Q1'],
      ['BBB', undefined],
    ]);
    expect(ne.admin1.map((r) => [r.code, r.wikidata, r.label])).toEqual([
      ['AAA-1', 'Q11', [0.5, 0.25]],
      ['AAA-2', undefined, [0.5, 0.25]],
    ]);
  });
});

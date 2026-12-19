import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type CountryFacts,
  type FlagCredit,
  type RegionFacts,
  factsFiles,
  publishFacts,
} from './emit';
import { writeDataDir } from './fixtures/place-data';
import type { PlaceIds } from './place-data';
import {
  type FactsFiles,
  MAX_FLAGS_BYTES,
  MAX_FLAG_BYTES,
  validateFacts,
  validateFactsDir,
} from './validate';

const country = (id: string, flag: string | null = null): CountryFacts => ({
  id,
  wikidata: 'Q1',
  flag,
  capitals: [],
  currencies: [],
  languages: [],
  industries: null,
  exports: null,
  resources: null,
});
const region = (id: string, flag: string | null = null): RegionFacts => ({
  id,
  wikidata: null,
  flag,
  capitals: [],
});
const credit = (file: string, licence = 'Public domain'): FlagCredit => ({
  file,
  name: file,
  commons: `${file}.svg`,
  licence,
  artist: null,
});

const DATA: PlaceIds = { countries: ['aa', 'bb'], regions: { bb: ['bb.x', 'bb.y'] } };
const good = (): FactsFiles => ({
  countries: [country('aa', 'flags/aa.png'), country('bb')],
  regions: { bb: [region('bb.x'), region('bb.y', 'flags/bb.y.png')] },
  flags: [credit('flags/aa.png'), credit('flags/bb.y.png')],
  flagSizes: { 'flags/aa.png': 10, 'flags/bb.y.png': 20 },
});

describe('[FCT-13, FCT-C07] validateFacts', () => {
  it('finds no problem in consistent facts', () => {
    expect(validateFacts(good(), DATA)).toEqual([]);
  });

  it('reports a country with no entry, and an entry with no country', () => {
    const files = good();
    files.countries = [country('bb'), country('zz')];
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining(['country aa has no entry', 'countries.json: zz is no country']),
    );
  });

  it('reports a regions-tier country with no region facts file, and a file with no such country', () => {
    const files = good();
    files.regions = { aa: [] };
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining([
        'regions-tier country bb has no region facts file',
        'regions/aa.json: aa is no regions-tier country',
      ]),
    );
  });

  it('reports a region with no entry, and an entry with no region', () => {
    const files = good();
    files.regions = { bb: [region('bb.x'), region('bb.z')] };
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining([
        'region bb.y has no entry',
        'regions/bb.json: bb.z is no region of bb',
      ]),
    );
  });

  it('reports a flag that is not there, and a flag file with no entry', () => {
    const files = good();
    files.countries = [country('aa', 'flags/aa.png'), country('bb', 'flags/bb.png')];
    files.flagSizes['flags/stray.png'] = 5;
    files.flags.push(credit('flags/stray.png'));
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining([
        "countries.json: bb's flag flags/bb.png is not there",
        'flags/stray.png has no entry',
      ]),
    );
  });

  it('reports a flag file without a flags.json entry, and a flags.json entry without its file', () => {
    const files = good();
    files.flags = [credit('flags/aa.png'), credit('flags/gone.png')];
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining([
        'flags/bb.y.png has no flags.json entry',
        'flags.json: flags/gone.png is not there',
      ]),
    );
  });

  it('[FCT-C05] passes a flag at the limit and reports one a byte over, and all flags over theirs', () => {
    expect(MAX_FLAG_BYTES).toBe(100_000);
    expect(MAX_FLAGS_BYTES).toBe(25_000_000);
    const files = good();
    files.flagSizes['flags/aa.png'] = MAX_FLAG_BYTES;
    expect(validateFacts(files, DATA)).toEqual([]);
    files.flagSizes['flags/aa.png'] = MAX_FLAG_BYTES + 1;
    expect(validateFacts(files, DATA)).toEqual([
      'flags/aa.png is 100001 bytes, over the 100000 byte limit',
    ]);

    const many = good();
    many.flagSizes['flags/aa.png'] = MAX_FLAGS_BYTES / 2;
    many.flagSizes['flags/bb.y.png'] = MAX_FLAGS_BYTES / 2;
    expect(validateFacts(many, DATA)).toContain(
      `flags/aa.png is ${MAX_FLAGS_BYTES / 2} bytes, over the 100000 byte limit`,
    );
    many.flagSizes['flags/bb.y.png'] = MAX_FLAGS_BYTES / 2 + 1;
    expect(validateFacts(many, DATA)).toContain(
      'the flags are 25000001 bytes together, over the 25000000 byte limit',
    );
  });

  it('reports a flag whose licence is not allowed', () => {
    const files = good();
    files.flags[0] = credit('flags/aa.png', 'CC BY-NC 4.0');
    expect(validateFacts(files, DATA)).toEqual([
      'flags.json: flags/aa.png has licence "CC BY-NC 4.0", which is not allowed',
    ]);
  });

  it('reports two entries that share an id', () => {
    const files = good();
    files.countries.push(country('bb'));
    expect(validateFacts(files, DATA)).toEqual(['duplicate entry id bb']);
  });

  it('reports a region whose item is a country’s item, and regions that share an item', () => {
    const files = good();
    files.countries[1] = { ...country('bb'), wikidata: 'Q2' };
    files.regions.bb = [
      { ...region('bb.x'), wikidata: 'Q2' },
      { ...region('bb.y', 'flags/bb.y.png'), wikidata: 'Q7' },
    ];
    files.regions.cc = [{ ...region('cc.z'), wikidata: 'Q7' }];
    expect(validateFacts(files, { ...DATA, regions: { ...DATA.regions, cc: ['cc.z'] } })).toEqual([
      "regions/bb.json: bb.x's item Q2 is country bb's item",
      'regions bb.y, cc.z share the item Q7',
    ]);
  });

  it('reports a flag not at flags/<id>.png', () => {
    const files = good();
    files.countries[0] = country('aa', 'flags/bb.y.png');
    expect(validateFacts(files, DATA)).toEqual(
      expect.arrayContaining(["countries.json: aa's flag is flags/bb.y.png, not flags/aa.png"]),
    );
  });
});

describe('[FCT-C07] validateFactsDir', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'facts-validate-'));
    await writeDataDir(join(root, 'data'), [
      { id: 'aa', name: 'Aa', ne: ['AAA'], at: [0, 0] },
      {
        id: 'bb',
        name: 'Bb',
        ne: ['BBB'],
        at: [10, 0],
        regions: [
          { id: 'bb.x', name: 'X', at: [10, 0] },
          { id: 'bb.y', name: 'Y', at: [12, 0] },
        ],
      },
    ]);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const writeFacts = async (dir: string, bigFlag: number) => {
    const out = good();
    const files = factsFiles({
      countries: out.countries,
      regions: new Map(Object.entries(out.regions)),
      flagImages: new Map([
        ['flags/aa.png', new Uint8Array(10)],
        ['flags/bb.y.png', new Uint8Array(bigFlag)],
      ]),
      flags: out.flags,
      manifest: {
        builtAt: '',
        factbookCommit: '',
        counts: { countries: 0, regions: 0, regionsWithoutItem: 0, flags: 0, withFactbook: 0 },
        regionsWithoutItem: [],
        flagsLeftOut: [],
        withoutFactbook: [],
      },
    });
    expect(await publishFacts(dir, root, files, async () => [])).toEqual([]);
  };

  it('reads a facts directory and the data directory, offline', async () => {
    const facts = join(root, 'facts');
    await writeFacts(facts, 20);
    expect(await validateFactsDir(facts, join(root, 'data'))).toEqual([]);
    await writeFacts(facts, MAX_FLAG_BYTES + 1);
    expect(await validateFactsDir(facts, join(root, 'data'))).toEqual([
      'flags/bb.y.png is 100001 bytes, over the 100000 byte limit',
    ]);
  });

  it('fails on a missing facts directory or data directory', async () => {
    await expect(validateFactsDir(join(root, 'none'), join(root, 'data'))).rejects.toThrow();
    await writeFacts(join(root, 'facts'), 20);
    await expect(validateFactsDir(join(root, 'facts'), join(root, 'none'))).rejects.toThrow();
  });
});

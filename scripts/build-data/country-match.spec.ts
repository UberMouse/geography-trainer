import { describe, expect, it } from 'vitest';
import { type Override, matchCountries, resolveBorderCountry, sovereignOf } from './country-match';
import { polygonCountry, unit } from './fixtures/geometry';
import { compareStrings, normalizeName, slugify } from '../lib/normalize';

const UNITS = [
  unit('CIV', "Côte d'Ivoire", [0, 0], { NAME_LONG: "Republic of Cote d'Ivoire" }),
  unit('TCA', 'Turks and Caicos Is.', [2, 0], { NAME_LONG: 'Turks and Caicos Islands' }),
  unit('GNB', 'Guinea-Bissau', [4, 0]),
  unit('TUR', 'Turkey', [6, 0]),
  unit('ENG', 'England', [8, 0], { ADMIN: 'United Kingdom', adm0: 'GBR' }),
  unit('SCT', 'Scotland', [8, 2], { ADMIN: 'United Kingdom', adm0: 'GBR' }),
  unit('GIB', 'Gibraltar', [10, 0]),
  unit('WSB', 'Akrotiri', [12, 0]),
  unit('ESB', 'Dhekelia', [14, 0]),
  unit('FXX', 'France', [16, 0], { ADMIN: 'France', adm0: 'FRA' }),
  unit('GUF', 'French Guiana', [18, 0], { ADMIN: 'France', adm0: 'FRA' }),
];
const SUBUNITS = [
  { ...unit('SHS', 'St. Helena', [20, 0], { adm0: 'SHN' }), guA3: 'SHN' },
  { ...unit('BAC', 'Ascension', [22, 0], { adm0: 'SHN' }), guA3: 'SHN' },
];

const match = (names: string[], overrides: Record<string, Override> = {}) =>
  matchCountries(names, UNITS, SUBUNITS, overrides);

describe('[DAT-C03] normalizeName and slugify', () => {
  it('transliterate the letters NFD keeps, and order strings by code unit', () => {
    expect(normalizeName('Øłđðþßæœı')).toBe('olddthssaeoei');
    expect(compareStrings('B', 'a')).toBeLessThan(0);
    expect(compareStrings('a', 'a')).toBe(0);
    expect(['b', 'É', 'a', 'Z'].sort(compareStrings)).toEqual(['Z', 'a', 'b', 'É']);
  });

  it('ignore case, diacritics, & versus and, and punctuation', () => {
    expect(normalizeName("Côte d'Ivoire")).toBe('cote d ivoire');
    expect(normalizeName('Turks & Caicos')).toBe(normalizeName('turks and caicos'));
    expect(slugify('Türkiye')).toBe('turkiye');
    expect(slugify('Georgia (Country)')).toBe('georgia-country');
    expect(slugify('Łódź Ø')).toBe('lodz-o');
  });
});

describe('matchCountries', () => {
  it('[DAT-06] matches by normalized name across diacritics and punctuation', () => {
    const { countries } = match(["Cote d'Ivoire", 'Guinea Bissau', 'Turks & Caicos Islands']);
    expect(countries.map((c) => [c.id, c.ne, c.how])).toEqual([
      ['cote-d-ivoire', ['CIV'], 'name'],
      ['guinea-bissau', ['GNB'], 'name'],
      ['turks-and-caicos-islands', ['TCA'], 'name'],
    ]);
  });

  it('[DAT-07] takes the UK nations from their own map units, not the ADMIN-level name', () => {
    const { countries } = match(['England', 'Scotland', 'United Kingdom'], {
      'United Kingdom': { kind: 'units', codes: ['GIB', 'WSB', 'ESB'] },
    });
    expect(countries.map((c) => [c.id, c.ne])).toEqual([
      ['england', ['ENG']],
      ['scotland', ['SCT']],
      ['united-kingdom', ['ESB', 'GIB', 'WSB']],
    ]);
    const uk = countries.find((c) => c.id === 'united-kingdom')!;
    expect(uk.how).toBe('override');
    expect(uk.area?.type === 'MultiPolygon' && uk.area.coordinates).toHaveLength(3);
  });

  it('[DAT-08] applies a single-unit override', () => {
    const { countries } = match(['Türkiye'], { Türkiye: { kind: 'units', codes: ['TUR'] } });
    expect(countries).toMatchObject([{ id: 'turkiye', name: 'Türkiye', ne: ['TUR'] }]);
  });

  it('[DAT-06] unions every map unit sharing an ADMIN name', () => {
    const { countries } = match(['France']);
    expect(countries[0]!.ne).toEqual(['FXX', 'GUF']);
  });

  it('[DAT-08] gives point-only countries a circle and no geometry', () => {
    const { countries } = match(['Saba'], {
      Saba: { kind: 'point', lng: -63.2, lat: 17.6, radiusKm: 4 },
    });
    expect(countries).toMatchObject([
      { id: 'saba', ne: [], area: null, point: { lng: -63.2, lat: 17.6, radiusKm: 4 } },
    ]);
  });

  it('[DAT-08] lists explicit exclusions with their reason', () => {
    const result = match(['England', 'Pacific Ocean'], {
      'Pacific Ocean': { kind: 'exclude', reason: 'open ocean' },
    });
    expect(result.countries.map((c) => c.id)).toEqual(['england']);
    expect(result.excluded).toEqual([{ name: 'Pacific Ocean', reason: 'open ocean' }]);
  });

  it('[DAT-09] fails listing every unmatched name', () => {
    expect(() => match(['England', 'Atlantis', 'Lemuria'])).toThrow(
      /2 maptap countries match no Natural Earth unit.*"Atlantis", "Lemuria"/,
    );
  });

  it('[DAT-09] fails when two countries share a unit', () => {
    expect(() =>
      match(['England', 'Albion'], { Albion: { kind: 'units', codes: ['ENG'] } }),
    ).toThrow(/"Albion" and "England" share Natural Earth unit\(s\) ENG/);
  });

  it('[DAT-08, DAT-09] lets two countries use different subunits of one geounit', () => {
    const { countries } = match(['Ascension Island', 'Saint Helena'], {
      'Ascension Island': { kind: 'units', codes: ['BAC'], subunits: true },
      'Saint Helena': { kind: 'units', codes: ['SHS'], subunits: true },
    });
    expect(countries.map((c) => c.ne)).toEqual([['BAC'], ['SHS']]);
  });

  it('[DAT-09] fails on an override naming an unknown unit', () => {
    expect(() => match(['X'], { X: { kind: 'units', codes: ['NOPE'] } })).toThrow(
      /no NE unit NOPE/,
    );
  });
});

describe('[DAT-07] a specific name beats an admin-name match', () => {
  it('leaves Tokelau to Tokelau, though its admin name is New Zealand', () => {
    const units = [
      unit('NZL', 'New Zealand', [30, 0]),
      unit('TKL', 'Tokelau', [32, 0], { ADMIN: 'New Zealand', adm0: 'NZL' }),
    ];
    const { countries } = matchCountries(['New Zealand', 'Tokelau'], units, [], {});
    expect(countries.map((c) => [c.id, c.ne])).toEqual([
      ['new-zealand', ['NZL']],
      ['tokelau', ['TKL']],
    ]);
  });
});

describe('[DAT-09] ambiguous country ids', () => {
  it('fails when two maptap names slug to the same id', () => {
    const dot = { kind: 'point', lng: 0, lat: 0, radiusKm: 1 } as const;
    expect(() => match(['Saba', 'saba'], { Saba: dot, saba: dot })).toThrow(
      '"Saba" and "saba" both slug to id "saba"',
    );
  });
});

describe('[DAT-10] resolveBorderCountry', () => {
  const a = polygonCountry('a', [0, 0]);
  const b = polygonCountry('b', [1, 0]);
  const point = {
    ...polygonCountry('p', [0, 5]),
    area: null,
    box: null,
    point: { lng: 1.5, lat: 1.5, radiusKm: 500 },
  };

  const c = polygonCountry('c', [2, 0]);
  const all = [a, b, c, point];

  it('picks the named polygon containing the point', () => {
    expect(resolveBorderCountry(all, 'a/b', 1.6, 0.5).id).toBe('b');
  });

  it('trims spaces around the slash', () => {
    expect(resolveBorderCountry(all, 'a / b', 1.6, 0.5).id).toBe('b');
  });

  it('otherwise picks the nearest named polygon', () => {
    expect(resolveBorderCountry(all, 'a/b', 1.5, 1.2).id).toBe('b');
    expect(resolveBorderCountry(all, 'a/b', -0.3, 0.5).id).toBe('a');
  });

  it('ignores an unnamed country even when its polygon holds the point', () => {
    expect(resolveBorderCountry(all, 'a/b', 2.5, 0.5).id).toBe('b');
  });

  it('maps name parts through the aliases', () => {
    expect(resolveBorderCountry(all, 'A/c', 0.5, 0.5, { A: 'a' }).id).toBe('a');
  });

  it('fails on a part that names no polygon country', () => {
    expect(() => resolveBorderCountry(all, 'a/USA', 0.5, 0.5)).toThrow(
      'border place "a/USA": "USA" names no polygon country',
    );
    expect(() => resolveBorderCountry(all, 'a/p', 0.5, 0.5)).toThrow(
      '"p" names no polygon country',
    );
  });
});

describe('[DAT-34, DAT-C22] sovereignOf', () => {
  const NAMES = { 'United States of America': 'United States' };
  const territory = (code: string, admin: string, sovereign: string) =>
    unit(code, admin, [0, 0], { ADMIN: admin, sovereign });
  const home = (code: string, sovereign: string) =>
    unit(code, sovereign, [0, 0], { ADMIN: sovereign, sovereign });

  it('names the sovereign of territories, by maptap name', () => {
    const guam = [territory('GUM', 'Guam', 'United States of America')];
    expect(sovereignOf('Guam', guam, {}, NAMES)).toBe('United States');
    expect(sovereignOf('Bermuda', [territory('BMU', 'Bermuda', 'United Kingdom')], {}, NAMES)).toBe(
      'United Kingdom',
    );
  });

  it('is null when a unit is not a territory: France and its overseas lands, England', () => {
    const france = [
      home('FXX', 'France'),
      territory('ATF', 'French Southern and Antarctic Lands', 'France'),
    ];
    expect(sovereignOf('France', france, {}, NAMES)).toBeNull();
    expect(sovereignOf('England', [home('ENG', 'United Kingdom')], {}, NAMES)).toBeNull();
  });

  it('is null when the sovereign is the country own name: the United Kingdom', () => {
    const uk = ['GIB', 'WSB', 'ESB'].map((c) => territory(c, `${c} area`, 'United Kingdom'));
    expect(sovereignOf('United Kingdom', uk, {}, NAMES)).toBeNull();
  });

  it('is null with no units', () => {
    expect(sovereignOf('Saba', [], {}, NAMES)).toBeNull();
  });

  it('fails naming the country and both sovereigns, sorted', () => {
    const mixed = [territory('AAA', 'A', 'Zedland'), territory('BBB', 'B', 'Aland')];
    expect(() => sovereignOf('Mixed', mixed, {}, NAMES)).toThrow(
      '"Mixed": map units of more than one sovereign: Aland, Zedland',
    );
  });

  it('lets an override replace what the units say, verbatim, null included', () => {
    const tokelau = [territory('TKL', 'New Zealand', 'New Zealand')];
    expect(sovereignOf('Tokelau', tokelau, {}, NAMES)).toBeNull();
    expect(sovereignOf('Tokelau', tokelau, { Tokelau: 'New Zealand' }, NAMES)).toBe('New Zealand');
    expect(sovereignOf('Saba', [], { Saba: 'Netherlands' }, NAMES)).toBe('Netherlands');
    const gaza = [territory('GAZ', 'Palestine', 'Israel')];
    expect(sovereignOf('Palestine', gaza, { Palestine: null }, NAMES)).toBeNull();
    expect(sovereignOf('Palestine', gaza, {}, NAMES)).toBe('Israel');
  });
});

describe('[DAT-34, DAT-C22] matchCountries sovereigns', () => {
  const units = [
    unit('GUM', 'Guam', [0, 0], { sovereign: 'United States of America' }),
    unit('FXX', 'France', [2, 0]),
    unit('NZL', 'New Zealand', [4, 0]),
    unit('TKL', 'Tokelau', [6, 0], { ADMIN: 'New Zealand', sovereign: 'New Zealand' }),
    unit('NLX', 'Netherlands', [8, 0]),
  ];
  const dot = { kind: 'point', lng: 0, lat: 0, radiusKm: 1 } as const;
  const sovereigns = {
    overrides: { Tokelau: 'New Zealand', Saba: 'Netherlands', Palestine: null },
    names: { 'United States of America': 'United States' },
  };
  const run = (names: string[], over: Record<string, string | null> = sovereigns.overrides) =>
    matchCountries(
      names,
      units,
      [],
      { Saba: dot, Palestine: dot },
      { ...sovereigns, overrides: over },
    );

  it('stores each country sovereign, point-only countries included', () => {
    const { countries } = run(['Guam', 'France', 'Tokelau', 'Saba', 'Palestine', 'New Zealand']);
    expect(Object.fromEntries(countries.map((c) => [c.name, c.sovereign]))).toEqual({
      Guam: 'United States',
      France: null,
      Tokelau: 'New Zealand',
      Saba: 'Netherlands',
      Palestine: null,
      'New Zealand': null,
    });
  });

  it('renames and overrides nothing by default', () => {
    const { countries } = matchCountries(['Guam'], units, [], {});
    expect(countries[0]!.sovereign).toBe('United States of America');
  });

  it('fails on a sovereign override naming no kept country', () => {
    expect(() => run(['Guam'], { Atlantis: 'Guam' })).toThrow(
      'sovereign override for "Atlantis": no kept country of that name',
    );
    expect(() => run(['Guam'], { Saba: 'Netherlands' })).toThrow(
      'sovereign override for "Saba": no kept country of that name',
    );
  });

  it('fails on a country note naming no kept country', () => {
    const withNotes = (notes: Record<string, string>) => () =>
      matchCountries(['Guam', 'Nowhere'], units, [], {}, { overrides: {}, names: {}, notes });
    expect(withNotes({ Atlantis: 'x' })).toThrow(
      'country note for "Atlantis": no kept country of that name',
    );
    expect(withNotes({ Guam: 'x' })).toThrow('1 maptap countries match no Natural Earth unit');
    expect(withNotes({ Guam: 'x' })).not.toThrow('country note for "Guam"');
    expect(withNotes({ Nowhere: 'x' })).not.toThrow('country note for "Nowhere"');
  });

  it('reports a mixed-sovereign country with the other problems, and an unmatched name once', () => {
    const mixed = [
      unit('AAA', 'A', [10, 0], { sovereign: 'Zedland' }),
      unit('BBB', 'B', [12, 0], { sovereign: 'Aland' }),
    ];
    let message = '';
    try {
      matchCountries(
        ['Mixed', 'Nowhere', 'Guam'],
        [...units, ...mixed],
        [],
        { Mixed: { kind: 'units', codes: ['AAA', 'BBB'] } },
        { overrides: { Nowhere: 'Guam' }, names: {} },
      );
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('"Mixed": map units of more than one sovereign: Aland, Zedland');
    expect(message).toContain('1 maptap countries match no Natural Earth unit');
    expect(message).not.toContain('sovereign override for "Nowhere"');
  });
});

import { describe, expect, it } from 'vitest';
import realCountries from '../../public/data/countries.topo.json';
import { countryDisplayName, type CountryProps } from '../data/loaders';
import { countryItemId } from './curriculum';
import {
  COUNTRY_ALIASES,
  MATCH_MAX_SUGGESTIONS,
  matchCountryName,
  normalizeName,
  SHARED_NAMES,
} from './countryNames';

// The committed countries, named as `loadCountries` names them (STO-C10), under their item ids.
const COUNTRIES = (
  realCountries as unknown as {
    objects: { countries: { geometries: { id: string; properties: CountryProps }[] } };
  }
).objects.countries.geometries.map((g) => ({
  id: countryItemId(g.id),
  name: countryDisplayName(g.properties),
}));

const match = (text: string) => matchCountryName(text, COUNTRIES);
const exact = (id: string) => ({ kind: 'exact', countryId: `country:${id}` });
const suggest = (...ids: string[]) => ({
  kind: 'suggest',
  countryIds: ids.map((i) => `country:${i}`),
});

describe('[EXR-26] what typed text matches', () => {
  it.each([
    ['france', exact('france')],
    ['FRANCE', exact('france')],
    ['  France  ', exact('france')],
    ['cote divoire', exact('cote-d-ivoire')],
    ['Ivory Coast', exact('cote-d-ivoire')],
    ['USA', exact('united-states')],
    ['America', exact('united-states')],
    ['Turkey', exact('turkiye')],
    ['Georgia', exact('georgia-country')],
    ['Bermuda', exact('bermuda')],
    ['Bermuda (UK)', exact('bermuda')],
    ['St Lucia', exact('saint-lucia')],
    ['Trinidad & Tobago', exact('trinidad-and-tobago')],
    ['The Gambia', exact('gambia')],
    ['Congo', suggest('democratic-republic-of-the-congo', 'republic-of-the-congo')],
    ['  KOREA ', suggest('north-korea', 'south-korea')],
    ['Virgin Islands', suggest('british-virgin-islands', 'us-virgin-islands')],
    ['Congo-Brazzaville', exact('republic-of-the-congo')],
    ['Republic of Korea', exact('south-korea')],
    ['Frnace', suggest('france')],
    ['Phillipines', suggest('philippines')],
    ['Malt', suggest('mali', 'malta')],
    ['Atlantis', { kind: 'none' }],
    ['', { kind: 'empty' }],
    ['   ', { kind: 'empty' }],
  ])('%j', (text, expected) => {
    expect(match(text)).toEqual(expected);
  });

  it('never takes a name one letter off as exact', () => {
    const aliasForms = new Set(Object.values(COUNTRY_ALIASES).flat().map(normalizeName));
    for (const c of COUNTRIES.filter((c) => normalizeName(c.name).length >= 4)) {
      const off = c.name.replace(/ \(.*\)$/, '').slice(0, -1);
      if (aliasForms.has(normalizeName(off))) continue; // e.g. "Lao" is Laos's own alias
      expect(match(off).kind, off).not.toBe('exact');
    }
  });
});

describe('[EXR-C10] normalizeName', () => {
  it('drops case, accents, punctuation, extra spaces and a leading "the", reads & and St', () => {
    expect(normalizeName("  Côte d'Ivoire ")).toBe('cote divoire');
    expect(normalizeName('The  Gambia')).toBe('gambia');
    expect(normalizeName('Trinidad&Tobago')).toBe('trinidad and tobago');
    expect(normalizeName('St. Lucia')).toBe('saint lucia');
    expect(normalizeName('Stockholm')).toBe('stockholm');
  });
});

describe('[EXR-C10] matchCountryName', () => {
  it('has the contract constants', () => {
    expect(MATCH_MAX_SUGGESTIONS).toBe(3);
  });

  it('keys every alias to a country in the committed data', () => {
    const ids = new Set<string>(COUNTRIES.map((c) => c.id));
    for (const key of Object.keys(COUNTRY_ALIASES)) expect(ids.has(key), key).toBe(true);
  });

  it('lists only countries in the committed data under keys that are no country form', () => {
    const ids = new Set<string>(COUNTRIES.map((c) => c.id));
    const forms = new Set(
      COUNTRIES.flatMap((c) => [
        c.name,
        c.name.replace(/\s*\([^()]*\)\s*$/, ''),
        ...(COUNTRY_ALIASES[c.id] ?? []),
      ]).map(normalizeName),
    );
    for (const [key, listed] of Object.entries(SHARED_NAMES)) {
      expect(forms.has(normalizeName(key)), key).toBe(false);
      for (const id of listed) expect(ids.has(id), id).toBe(true);
    }
  });

  it('is exact for every country by its own display name', () => {
    for (const c of COUNTRIES)
      expect(match(c.name), c.name).toEqual({ kind: 'exact', countryId: c.id });
  });

  it('allows no edits under 4 letters, one under 8 and two from 8', () => {
    const three = [
      { id: 'a', name: 'Abcd' },
      { id: 'b', name: 'Abcdefghij' },
      { id: 'c', name: 'Xyz' },
    ];
    expect(matchCountryName('xya', three)).toEqual({ kind: 'none' });
    expect(matchCountryName('abce', three)).toEqual({ kind: 'suggest', countryIds: ['a'] });
    expect(matchCountryName('abxdefghix', three)).toEqual({ kind: 'suggest', countryIds: ['b'] });
    expect(matchCountryName('abxdefghxx', three)).toEqual({ kind: 'none' });
    expect(matchCountryName('abxdefg', three)).toEqual({ kind: 'none' });
  });

  it('counts an adjacent swap as one edit', () => {
    expect(matchCountryName('abdc', [{ id: 'a', name: 'Abcd' }])).toEqual({
      kind: 'suggest',
      countryIds: ['a'],
    });
  });

  it('offers at most three, sorted by name', () => {
    const five = ['Malb', 'Mala', 'Male', 'Malc', 'Mald'].map((name) => ({ id: name, name }));
    expect(matchCountryName('Malz', five)).toEqual({
      kind: 'suggest',
      countryIds: ['Mala', 'Malb', 'Malc'],
    });
  });

  it('throws, naming the form, when two countries share one', () => {
    expect(() =>
      matchCountryName('x', [
        { id: 'a', name: 'Foo' },
        { id: 'b', name: 'FOO (UK)' },
      ]),
    ).toThrow(/"foo"/);
  });

  it('finds no shared form in the committed data', () => {
    expect(() => match('x')).not.toThrow();
  });

  it("reads apostrophes as nothing: Côte d'Ivoire and cote divoire are one form", () => {
    expect(match("Côte d'Ivoire")).toEqual(exact('cote-d-ivoire'));
    expect(match('Cote d’Ivoire')).toEqual(exact('cote-d-ivoire'));
    expect(match('cote divoire')).toEqual(exact('cote-d-ivoire'));
  });

  it('takes a name without its bracket as exact', () => {
    expect(match('Georgia (Country)')).toEqual(exact('georgia-country'));
  });
});

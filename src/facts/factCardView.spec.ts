import { describe, expect, it } from 'vitest';
import { factCardView, SOURCE_WIKIDATA, SOURCE_WITH_FACTBOOK } from './factCardView';
import type { CountryFacts, RegionFacts } from './loaders';

const france: CountryFacts = {
  id: 'france',
  wikidata: 'Q142',
  flag: 'flags/france.png',
  capitals: ['Paris'],
  currencies: ['CFP franc', 'euro'],
  languages: ['French'],
  industries: 'machinery, chemicals',
  exports: 'aircraft, cars (2023)',
  resources: 'coal, iron ore',
};

const bare: CountryFacts = {
  ...france,
  flag: null,
  capitals: [],
  currencies: [],
  languages: [],
  industries: null,
  exports: null,
  resources: null,
};

describe('[FCT-C09] factCardView', () => {
  it('[FCT-02] shows the flag, the name, every line in order, and the Factbook source', () => {
    expect(factCardView(france, 'France')).toEqual({
      name: 'France',
      flag: '/facts/flags/france.png',
      lines: [
        { label: 'Capital', value: 'Paris' },
        { label: 'Currencies', value: 'CFP franc, euro' },
        { label: 'Language', value: 'French' },
        { label: 'Industries', value: 'machinery, chemicals' },
        { label: 'Top exports', value: 'aircraft, cars (2023)' },
        { label: 'Natural resources', value: 'coal, iron ore' },
      ],
      source: SOURCE_WITH_FACTBOOK,
    });
  });

  it('[FCT-02] labels a line for one value or for several, keeping the file’s order', () => {
    const labels = (facts: Partial<CountryFacts>) =>
      factCardView({ ...bare, ...facts }, 'X')!.lines.map((l) => `${l.label}: ${l.value}`);
    expect(labels({ capitals: ['A'] })).toEqual(['Capital: A']);
    expect(labels({ capitals: ['C', 'A', 'B'] })).toEqual(['Capitals: C, A, B']);
    expect(labels({ currencies: ['euro'] })).toEqual(['Currency: euro']);
    expect(labels({ currencies: ['euro', 'CFP franc'] })).toEqual(['Currencies: euro, CFP franc']);
    expect(labels({ languages: ['French'] })).toEqual(['Language: French']);
    expect(labels({ languages: ['d', 'c', 'b', 'a'] })).toEqual(['Languages: d, c, b, a']);
  });

  it('[FCT-02] names the Factbook in the source only with an industries, exports or resources line', () => {
    expect(
      factCardView({ ...france, industries: null, exports: null, resources: null }, 'F')!.source,
    ).toBe(SOURCE_WIKIDATA);
    for (const field of ['industries', 'exports', 'resources'] as const) {
      expect(factCardView({ ...bare, [field]: 'x' }, 'F')!.source, field).toBe(
        SOURCE_WITH_FACTBOOK,
      );
    }
    expect(SOURCE_WIKIDATA).toBe('Facts from Wikidata');
    expect(SOURCE_WITH_FACTBOOK).toBe(
      'Facts from Wikidata and the CIA World Factbook (final edition, 2026)',
    );
  });

  it('[FCT-03] leaves out each missing fact’s line, and the flag when there is none', () => {
    const view = factCardView(
      { ...france, flag: null, currencies: [], exports: null, resources: null },
      'France',
    )!;
    expect(view.flag).toBeNull();
    expect(view.lines.map((l) => l.label)).toEqual(['Capital', 'Language', 'Industries']);
    expect(factCardView({ ...bare, flag: 'flags/x.png' }, 'X')).toEqual({
      name: 'X',
      flag: '/facts/flags/x.png',
      lines: [],
      source: SOURCE_WIKIDATA,
    });
  });

  it('[FCT-03, FCT-04] is null with no flag and no fact', () => {
    expect(factCardView(bare, 'X')).toBeNull();
    const region: RegionFacts = { id: 'france.x', wikidata: null, flag: null, capitals: [] };
    expect(factCardView(region, 'X')).toBeNull();
  });

  it('[FCT-04] a region’s card has its flag and capital and the Wikidata source', () => {
    const bayern: RegionFacts = {
      id: 'germany.bayern',
      wikidata: 'Q980',
      flag: 'flags/germany.bayern.png',
      capitals: ['Munich'],
    };
    expect(factCardView(bayern, 'Bavaria')).toEqual({
      name: 'Bavaria',
      flag: '/facts/flags/germany.bayern.png',
      lines: [{ label: 'Capital', value: 'Munich' }],
      source: SOURCE_WIKIDATA,
    });
  });
});

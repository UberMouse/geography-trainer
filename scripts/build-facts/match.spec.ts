import { describe, expect, it } from 'vitest';
import type { NeAdmin1, NeUnit } from '../build-data/natural-earth';
import { square } from '../build-data/fixtures/geometry';
import {
  type RegionRows,
  countryItems,
  dropSharedItems,
  matchRegion,
  regionRows,
  regionTableItems,
} from './match';
import { COUNTRY_WIKIDATA, FACTBOOK_CODE, REGION_WIKIDATA } from './tables';
import { P, type Statements } from './wikidata';

const unit = (code: string, wikidata?: string) =>
  ({ code, ...(wikidata ? { wikidata } : {}) }) as NeUnit;
const row = (label: [number, number], wikidata?: string) =>
  ({ label, ...(wikidata ? { wikidata } : {}) }) as NeAdmin1;
const NONE: ReadonlySet<string> = new Set();
const locatedIn = (byItem: Record<string, string[]>): Statements =>
  new Map(
    Object.entries(byItem).map(([item, xs]) => [
      item,
      new Map([[P.locatedIn, xs.map((value) => ({ value, label: null }))]]),
    ]),
  );

describe('[FCT-C02] the country tables', () => {
  it('pins COUNTRY_WIKIDATA', () => {
    expect(COUNTRY_WIKIDATA).toEqual({
      'antigua-and-barbuda': 'Q781',
      'ascension-island': 'Q46197',
      australia: 'Q408',
      belgium: 'Q31',
      bonaire: 'Q25396',
      'bosnia-and-herzegovina': 'Q225',
      china: 'Q148',
      cyprus: 'Q229',
      finland: 'Q33',
      france: 'Q142',
      'georgia-country': 'Q230',
      iraq: 'Q796',
      kazakhstan: 'Q232',
      'united-kingdom': 'Q145',
      'north-korea': 'Q423',
      norway: 'Q20',
      palestine: 'Q219060',
      'papua-new-guinea': 'Q691',
      portugal: 'Q45',
      saba: 'Q25528',
      'saint-helena': 'Q34497',
      serbia: 'Q403',
      'sint-eustatius': 'Q26180',
      somalia: 'Q1045',
      'south-korea': 'Q884',
      syria: 'Q858',
      tanzania: 'Q924',
      'tristan-da-cunha': 'Q220982',
    });
  });

  it('pins REGION_WIKIDATA', () => {
    expect(REGION_WIKIDATA).toEqual({
      'afghanistan.daykundi': 'Q181220',
      'afghanistan.panjshir': 'Q181235',
      'afghanistan.parwan': 'Q188157',
      'afghanistan.uruzgan': 'Q183028',
      'angola.cuanza-norte': 'Q216834',
      'angola.cuanza-sul': 'Q216998',
      'australia.lord-howe-island': 'Q104784',
      'austria.vorarlberg': 'Q38981',
      'england.east': 'Q48006',
      'england.east-midlands': 'Q47994',
      'england.greater-london': 'Q23939248',
      'england.north-east': 'Q47983',
      'england.north-west': 'Q47967',
      'england.south-east': 'Q48015',
      'england.south-west': 'Q48026',
      'england.west-midlands': 'Q48038',
      'england.yorkshire-and-the-humber': 'Q48063',
      'finland.brando': 'Q179706',
      'finland.kumlinge': 'Q179726',
      'finland.mariehamn': 'Q48329',
      'france.ile-de-france': 'Q13917',
      'hungary.zala': 'Q185374',
      'india.andhra-pradesh': 'Q1159',
      'india.jammu-and-kashmir': 'Q66278313',
      'india.ladakh': 'Q200667',
      'india.telangana': 'Q677037',
      'iraq.al-muthannia': 'Q212761',
      'iraq.al-qadisiyyah': 'Q62987',
      'ireland.cork-city': 'Q36647',
      'ireland.cork-county': null,
      'ireland.galway-city': 'Q133862337',
      'ireland.galway-county': null,
      'ireland.limerick-city': 'Q133315',
      'ireland.limerick-county': null,
      'ireland.north-tipperary': 'Q1076424',
      'ireland.south-tipperary': 'Q1076415',
      'ireland.waterford-city': 'Q183551',
      'ireland.waterford-county': null,
      'italy.friuli-venezia-giulia': 'Q1250',
      'italy.liguria': 'Q1256',
      'italy.trentino-alto-adige': 'Q1237',
      'morocco.laayoune-boujdour-sakia-el-hamra': 'Q818739',
      'morocco.oriental': 'Q648160',
      'papua-new-guinea.milne-bay': 'Q874962',
      'peru.lima': 'Q211795',
      'peru.lima-province': 'Q579240',
      'philippines.autonomous-region-in-muslim-mindanao-armm': 'Q13708',
      'philippines.central-visayas-region-vii': 'Q13669',
      'philippines.davao-region-xi': 'Q13694',
      'philippines.national-capital-region': 'Q13580',
      'philippines.western-visayas-region-vi': 'Q13665',
      'philippines.zamboanga-peninsula-region-ix': 'Q13682',
      'portugal.castelo-branco': 'Q273529',
      'portugal.guarda': 'Q273533',
      'russia.altay': 'Q5942',
      'russia.gorno-altay': 'Q5971',
      'uganda.kiruhura': 'Q1318865',
      'uganda.mbarara': 'Q1091595',
      'ukraine.crimea': 'Q756294',
      'ukraine.kiev': 'Q170036',
      'ukraine.kiev-city': 'Q1899',
      'yemen.amanat-al-asimah': 'Q32130189',
      'yemen.sana-a': 'Q388291',
    });
  });

  it('pins FACTBOOK_CODE', () => {
    expect(FACTBOOK_CODE).toEqual({ denmark: 'da', 'saint-helena': 'sh' });
  });

  it('fails on a table key that names no country', () => {
    expect(() =>
      countryItems([{ id: 'here', ne: ['HER'] }], [unit('HER', 'Q1')], { gone: 'Q2' }),
    ).toThrow('COUNTRY_WIKIDATA names no such country: gone');
  });
});

describe('[FCT-10, FCT-C02] a country’s item', () => {
  const units = [unit('ONE', 'Q1'), unit('TWO', 'Q2'), unit('BAR')];

  it('is the Wikidata id of its one Natural Earth unit', () => {
    const { items, byTable } = countryItems([{ id: 'one', ne: ['ONE'] }], units, {});
    expect([...items]).toEqual([['one', 'Q1']]);
    expect(byTable).toEqual([]);
  });

  it('is the table’s, whatever its units say', () => {
    const { items, byTable } = countryItems(
      [
        { id: 'one', ne: ['ONE'] },
        { id: 'pair', ne: ['ONE', 'TWO'] },
      ],
      units,
      { pair: 'Q9', one: 'Q8' },
    );
    expect([...items]).toEqual([
      ['one', 'Q8'],
      ['pair', 'Q9'],
    ]);
    expect(byTable).toEqual(['one', 'pair']);
  });

  it('fails naming every country whose unit’s Wikidata id is not an item id', () => {
    expect(() =>
      countryItems(
        [
          { id: 'one', ne: ['ONE'] },
          { id: 'odd', ne: ['ODD'] },
        ],
        [...units, unit('ODD', 'Q1 } #')],
        {},
      ),
    ).toThrow('Natural Earth WIKIDATAID is not an item id for odd (ne: ODD): "Q1 } #"');
  });

  it('fails naming every country with several units, none, or one with no Wikidata id', () => {
    expect(() =>
      countryItems(
        [
          { id: 'pair', ne: ['ONE', 'TWO'] },
          { id: 'none', ne: [] },
          { id: 'bare', ne: ['BAR'] },
          { id: 'one', ne: ['ONE'] },
        ],
        units,
        {},
      ),
    ).toThrow(
      'no Wikidata item for pair (ne: ONE, TWO), none (ne: none), bare (ne: BAR): add them to COUNTRY_WIKIDATA',
    );
  });
});

describe('[FCT-10, FCT-C02] a region the table settles', () => {
  it('takes the table’s item for each region it lists', () => {
    expect([...regionTableItems(['a.y', 'a.x', 'a.z'], { 'a.y': 'Q2', 'a.x': 'Q1' })]).toEqual([
      ['a.x', 'Q1'],
      ['a.y', 'Q2'],
    ]);
  });

  it('fails on an item it gives to several regions', () => {
    expect(() =>
      regionTableItems(['a.x', 'a.y', 'a.z'], { 'a.y': 'Q1', 'a.x': 'Q1', 'a.z': 'Q2' }),
    ).toThrow('REGION_WIKIDATA gives one item to several regions: Q1 (a.x, a.y)');
  });

  it('pins distinct items', () => {
    const items = Object.values(REGION_WIKIDATA).filter((item) => item !== null);
    expect(new Set(items).size).toBe(items.length);
  });

  it('keeps a region it gives none, which is neither malformed nor shared', () => {
    expect([
      ...regionTableItems(['a.x', 'a.y', 'a.z'], { 'a.x': null, 'a.y': null, 'a.z': 'Q1' }),
    ]).toEqual([
      ['a.x', null],
      ['a.y', null],
      ['a.z', 'Q1'],
    ]);
  });

  it('fails on a key that names no region, and on a value that is not an item id', () => {
    expect(() => regionTableItems(['a.x'], { 'a.gone': 'Q1', 'a.x': 'Q1' })).toThrow(
      'REGION_WIKIDATA names no such region: a.gone',
    );
    expect(() => regionTableItems(['a.x'], { 'a.x': 'Q1 } #' })).toThrow(
      'REGION_WIKIDATA value is not an item id for a.x: "Q1 } #"',
    );
  });
});

describe('[FCT-10, FCT-C03] a region’s item', () => {
  const region = square(0, 0, 2);
  const rows = [
    row([0.5, 0.5], 'Q11'),
    row([1.5, 1.5], 'Q12'),
    row([1.2, 1.2], 'Q12'),
    row([1, 1]),
    row([0.8, 0.8], 'Q1 } #'),
    row([5, 5], 'Q99'),
  ];
  const rowsOf = (count: number, items: string[]): RegionRows => ({ count, items, malformed: [] });

  it('takes the rows, of any country, whose label points lie in the region, rows sharing an id counted once', () => {
    expect(regionRows(region, rows)).toEqual({
      count: 4,
      items: ['Q11', 'Q12'],
      malformed: ['Q1 } #'],
    });
    expect(regionRows(null, rows)).toEqual({ count: 0, items: [], malformed: [] });
  });

  it('counts a row whose wikidataid is not an item id as a row with none, and names the id', () => {
    expect(regionRows(region, [row([0.5, 0.5], 'Q11'), row([1, 1], 'Q1 } #')])).toEqual({
      count: 2,
      items: ['Q11'],
      malformed: ['Q1 } #'],
    });
    expect(regionRows(region, [row([1, 1], 'Q1 } #')])).toEqual({
      count: 1,
      items: [],
      malformed: ['Q1 } #'],
    });
  });

  it('is the item of its one row, or none when that row has no id', () => {
    expect(matchRegion(rowsOf(1, ['Q11']), new Map(), NONE)).toEqual({ item: 'Q11' });
    expect(matchRegion(rowsOf(1, []), new Map(), NONE)).toEqual({
      item: null,
      reason: 'its one admin-1 row has no Wikidata id',
    });
  });

  it('is the one item every row is located in (P131), for several rows', () => {
    const statements = locatedIn({ Q11: ['Q1', 'Q50'], Q12: ['Q50', 'Q2'] });
    expect(matchRegion(rowsOf(2, ['Q11', 'Q12']), statements, NONE)).toEqual({ item: 'Q50' });
  });

  it('is never one row’s own item when only one of several rows has an id', () => {
    const several = regionRows(region, [row([0.5, 0.5], 'Q11'), row([1, 1])]);
    expect(several).toEqual(rowsOf(2, ['Q11']));
    expect(matchRegion(several, locatedIn({ Q11: ['Q50'] }), NONE)).toEqual({ item: 'Q50' });
    expect(matchRegion(several, locatedIn({ Q11: ['Q5', 'Q7'] }), NONE)).toEqual({
      item: null,
      reason: 'rows Q11 are all located in several items: Q5, Q7',
    });
    expect(matchRegion(several, new Map(), NONE)).toEqual({
      item: null,
      reason: 'rows Q11 are located in no common item',
    });
  });

  it('is none, with a reason, when no row, no row with an id, no common item or several match', () => {
    expect(matchRegion(rowsOf(0, []), new Map(), NONE)).toEqual({
      item: null,
      reason: 'no admin-1 row has its label point inside',
    });
    expect(matchRegion(rowsOf(3, []), new Map(), NONE)).toEqual({
      item: null,
      reason: 'none of its 3 admin-1 rows has a Wikidata id',
    });
    expect(
      matchRegion(rowsOf(2, ['Q11', 'Q12']), locatedIn({ Q11: ['Q1'], Q12: ['Q2'] }), NONE),
    ).toEqual({
      item: null,
      reason: 'rows Q11, Q12 are located in no common item',
    });
    expect(
      matchRegion(
        rowsOf(2, ['Q11', 'Q12']),
        locatedIn({ Q11: ['Q7', 'Q5'], Q12: ['Q5', 'Q7'] }),
        NONE,
      ),
    ).toEqual({ item: null, reason: 'rows Q11, Q12 are all located in several items: Q5, Q7' });
  });
});

describe('[FCT-10, FCT-C03] a region never takes its country’s item or another region’s', () => {
  const region = square(0, 0, 2);
  const rowsOf = (count: number, items: string[]): RegionRows => ({ count, items, malformed: [] });

  it('never takes a country’s item as its one row’s item', () => {
    expect(matchRegion(rowsOf(1, ['Q916']), new Map(), new Set(['Q916']))).toEqual({
      item: null,
      reason: "its one admin-1 row's item Q916 is a country's",
    });
    expect(matchRegion(rowsOf(1, ['Q11']), new Map(), new Set(['Q916']))).toEqual({ item: 'Q11' });
  });

  it('never takes a country’s item as the several rows’ common parent', () => {
    const rows = rowsOf(2, ['Q11', 'Q12']);
    const countries = new Set(['Q916']);
    expect(matchRegion(rows, locatedIn({ Q11: ['Q916'], Q12: ['Q916'] }), countries)).toEqual({
      item: null,
      reason: "rows Q11, Q12 are located in no common item but a country's: Q916",
    });
    expect(
      matchRegion(rows, locatedIn({ Q11: ['Q916', 'Q50'], Q12: ['Q50', 'Q916'] }), countries),
    ).toEqual({ item: 'Q50' });
    // Its own row beside an id-less one: the row's only parent is the country.
    const ownRow = regionRows(region, [row([0.5, 0.5], 'Q11'), row([1, 1])]);
    expect(matchRegion(ownRow, locatedIn({ Q11: ['Q916'] }), countries)).toMatchObject({
      item: null,
    });
  });

  it('leaves every region that a row match gives one item to with none, reporting the others', () => {
    const byRows = new Map([
      ['u.kiev', { item: 'Q1899' }],
      ['u.kiev-city', { item: 'Q1899' }],
      ['u.lviv', { item: 'Q36036' }],
      ['u.none', { item: null, reason: 'r' }],
    ] as const);
    expect([...dropSharedItems(byRows, new Map())]).toEqual([
      ['u.kiev', { item: null, reason: 'shares Q1899 with u.kiev-city' }],
      ['u.kiev-city', { item: null, reason: 'shares Q1899 with u.kiev' }],
      ['u.lviv', { item: 'Q36036' }],
      ['u.none', { item: null, reason: 'r' }],
    ]);
  });

  it('counts no item for a region the table gives none', () => {
    const byRows = new Map([['a.x', { item: 'Q5' }]] as const);
    expect([...dropSharedItems(byRows, new Map([['a.t', null]]))]).toEqual([
      ['a.x', { item: 'Q5' }],
    ]);
  });

  it('leaves a region matched by its rows to an item the table gives another region with none', () => {
    const byRows = new Map([['a.x', { item: 'Q5' }]] as const);
    expect([...dropSharedItems(byRows, new Map([['a.t', 'Q5']]))]).toEqual([
      ['a.x', { item: null, reason: 'shares Q5 with a.t' }],
    ]);
  });
});

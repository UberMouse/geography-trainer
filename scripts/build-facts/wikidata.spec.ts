import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FactsHttp } from './http';
import {
  P,
  type Statements,
  WIKIDATA_BATCH,
  WIKIDATA_SPARQL_URL,
  addStatements,
  fetchStatements,
  labelsOf,
  statementsQuery,
  valuesOf,
} from './wikidata';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

/** France (Q142), Bavaria (Q980) and England (Q21): capitals, currencies, languages, flags, FIPS. */
const facts = (): Statements => {
  const statements: Statements = new Map();
  addStatements(statements, fixture('wikidata-facts.json'));
  return statements;
};

describe('[FCT-C01] the Wikidata query', () => {
  it('POSTs a query form to the SPARQL endpoint, 200 items per request', async () => {
    expect(WIKIDATA_SPARQL_URL).toBe('https://query.wikidata.org/sparql');
    expect(WIKIDATA_BATCH).toBe(200);
    const calls: Array<{ url: string; query: string; accept: string }> = [];
    const http = {
      postForm: (url: string, form: Record<string, string>, accept: string) => {
        calls.push({ url, query: form.query!, accept });
        return Promise.resolve({ results: { bindings: [] } });
      },
    } as unknown as FactsHttp;
    const items = Array.from({ length: 401 }, (_, i) => `Q${i + 1}`);
    await fetchStatements(http, items, [P.capital]);
    expect(calls.map((c) => [c.url, c.accept])).toEqual(
      Array(3).fill([WIKIDATA_SPARQL_URL, 'application/sparql-results+json']),
    );
    const counts = calls.map((c) => c.query.match(/wd:Q\d+/g)!.length);
    expect(counts).toEqual([200, 200, 1]);
  });
});

describe('[FCT-C03, FCT-11] the facts taken from Wikidata', () => {
  it('pins the properties', () => {
    expect(P).toEqual({
      capital: 'P36',
      currency: 'P38',
      language: 'P37',
      flag: 'P41',
      fips: 'P901',
      locatedIn: 'P131',
    });
  });

  it('asks only for best-ranked statements with no P582 end time, with English labels', () => {
    const query = statementsQuery(['Q142'], [P.capital, P.flag]);
    expect(query).toContain('VALUES ?item { wd:Q142 }');
    for (const p of ['P36', 'P41']) {
      expect(query).toContain(
        `{ ?item p:${p} ?st . ?st ps:${p} ?value ; a wikibase:BestRank . FILTER NOT EXISTS { ?st pq:P582 ?end } BIND("${p}" AS ?prop) }`,
      );
    }
    expect(query).toContain('OPTIONAL { ?value rdfs:label ?label . FILTER(LANG(?label) = "en") }');
  });

  it('never puts anything but an item id in the query text, failing naming it', async () => {
    expect(() => statementsQuery(['Q142', 'Q1 } #'], [P.capital])).toThrow(
      'not a Wikidata item id: "Q1 } #"',
    );
    const queries: string[] = [];
    const http = {
      postForm: (_: string, form: Record<string, string>) => (
        queries.push(form.query!),
        Promise.resolve({ results: { bindings: [] } })
      ),
    } as unknown as FactsHttp;
    await expect(fetchStatements(http, ['Q1 } #'], [P.capital])).rejects.toThrow('"Q1 } #"');
    expect(queries).toEqual([]);
  });

  it('reads the English labels of the values, de-duplicated and sorted by code unit', () => {
    const statements = facts();
    expect(labelsOf(statements, 'Q142', P.capital)).toEqual(['Paris']);
    expect(labelsOf(statements, 'Q142', P.currency)).toEqual(['CFP Franc', 'euro']);
    expect(labelsOf(statements, 'Q142', P.language)).toEqual(['French']);
    expect(labelsOf(statements, 'Q980', P.capital)).toEqual(['Munich']);
    expect(labelsOf(statements, 'Q21', P.currency)).toEqual(['pound sterling']);
  });

  it('drops a value with no English label', () => {
    const statements: Statements = new Map();
    addStatements(statements, {
      results: {
        bindings: [
          {
            item: { type: 'uri', value: 'http://www.wikidata.org/entity/Q1' },
            prop: { type: 'literal', value: 'P36' },
            value: { type: 'uri', value: 'http://www.wikidata.org/entity/Q2' },
          },
          {
            item: { type: 'uri', value: 'http://www.wikidata.org/entity/Q1' },
            prop: { type: 'literal', value: 'P36' },
            value: { type: 'uri', value: 'http://www.wikidata.org/entity/Q3' },
            label: { type: 'literal', value: 'Town', 'xml:lang': 'en' },
          },
          {
            item: { type: 'uri', value: 'http://www.wikidata.org/entity/Q1' },
            prop: { type: 'literal', value: 'P36' },
            value: { type: 'uri', value: 'http://www.wikidata.org/entity/Q3' },
            label: { type: 'literal', value: 'Town', 'xml:lang': 'en' },
          },
        ],
      },
    });
    expect(labelsOf(statements, 'Q1', P.capital)).toEqual(['Town']);
    expect(valuesOf(statements, 'Q1', P.capital)).toEqual(['Q2', 'Q3']);
  });

  it('reads flag images as Commons file names, and FIPS codes and P131 items as they are', () => {
    const statements = facts();
    expect(valuesOf(statements, 'Q980', P.flag)).toEqual([
      'Flag of Bavaria (lozengy).svg',
      'Flag of Bavaria (striped).svg',
    ]);
    expect(valuesOf(statements, 'Q142', P.fips)).toEqual(['FR']);
    addStatements(statements, fixture('wikidata-located-in.json'));
    expect(valuesOf(statements, 'Q12722', P.locatedIn)).toEqual(['Q142', 'Q18677983', 'Q2982948']);
  });

  it('has nothing for an item or property the answer does not name', () => {
    expect(labelsOf(facts(), 'Q999', P.capital)).toEqual([]);
    expect(valuesOf(facts(), 'Q21', P.fips)).toEqual([]);
  });
});

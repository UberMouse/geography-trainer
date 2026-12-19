// Wikidata statements through the SPARQL endpoint: best-ranked values with no end time.
import { compareStrings } from '../build-data/normalize';
import type { FactsHttp } from './http';

export const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';
export const WIKIDATA_BATCH = 200;
const SPARQL_JSON = 'application/sparql-results+json';

export const P = {
  capital: 'P36',
  currency: 'P38',
  language: 'P37',
  flag: 'P41',
  fips: 'P901',
  locatedIn: 'P131',
} as const;

const ENTITY = 'http://www.wikidata.org/entity/';
const COMMONS_FILE = 'http://commons.wikimedia.org/wiki/Special:FilePath/';

/**
 * One statement's value: an item's id (`Q…`), a Commons file name, or a literal, with the
 * value's English label when it has one.
 */
export interface WikidataValue {
  value: string;
  label: string | null;
}

/** Values by property by item. */
export type Statements = Map<string, Map<string, WikidataValue[]>>;

/** A Wikidata item id: `Q` and digits, nothing else. */
export const isItemId = (id: string): boolean => /^Q\d+$/.test(id);

/**
 * Asks for every value of `props` on `items` taken from a best-ranked statement (what `wdt:`
 * holds) that has no P582 end time, with each value's English label. Throws on an item that is
 * not an item id, so nothing else reaches the query text.
 */
export function statementsQuery(items: readonly string[], props: readonly string[]): string {
  const bad = items.find((q) => !isItemId(q));
  if (bad !== undefined) throw new Error(`not a Wikidata item id: ${JSON.stringify(bad)}`);
  const branches = props.map(
    (p) =>
      `{ ?item p:${p} ?st . ?st ps:${p} ?value ; a wikibase:BestRank . FILTER NOT EXISTS { ?st pq:P582 ?end } BIND("${p}" AS ?prop) }`,
  );
  return [
    'SELECT ?item ?prop ?value ?label WHERE {',
    `  VALUES ?item { ${items.map((q) => `wd:${q}`).join(' ')} }`,
    `  ${branches.join('\n  UNION ')}`,
    '  OPTIONAL { ?value rdfs:label ?label . FILTER(LANG(?label) = "en") }',
    '}',
  ].join('\n');
}

interface Binding {
  type: string;
  value: string;
}

function valueOf(binding: Binding): string {
  if (binding.type === 'uri' && binding.value.startsWith(ENTITY)) {
    return binding.value.slice(ENTITY.length);
  }
  if (binding.type === 'uri' && binding.value.startsWith(COMMONS_FILE)) {
    return decodeURIComponent(binding.value.slice(COMMONS_FILE.length));
  }
  return binding.value;
}

/** Adds the rows of a SPARQL JSON answer to `statements`. */
export function addStatements(statements: Statements, answer: unknown): void {
  const rows = (answer as { results?: { bindings?: Array<Record<string, Binding>> } }).results
    ?.bindings;
  if (!Array.isArray(rows)) throw new Error('Wikidata answer has no results.bindings');
  for (const row of rows) {
    if (!row.item || !row.prop || !row.value) continue;
    const item = valueOf(row.item);
    const byProp = statements.get(item) ?? new Map<string, WikidataValue[]>();
    statements.set(item, byProp);
    const values = byProp.get(row.prop.value) ?? [];
    byProp.set(row.prop.value, values);
    values.push({ value: valueOf(row.value), label: row.label?.value ?? null });
  }
}

/** `statementsQuery` over every item, `WIKIDATA_BATCH` items per request. */
export async function fetchStatements(
  http: FactsHttp,
  items: readonly string[],
  props: readonly string[],
): Promise<Statements> {
  const statements: Statements = new Map();
  const unique = [...new Set(items)].sort(compareStrings);
  for (let i = 0; i < unique.length; i += WIKIDATA_BATCH) {
    const query = statementsQuery(unique.slice(i, i + WIKIDATA_BATCH), props);
    addStatements(statements, await http.postForm(WIKIDATA_SPARQL_URL, { query }, SPARQL_JSON));
  }
  return statements;
}

const sortedUnique = (values: Iterable<string>) => [...new Set(values)].sort(compareStrings);

/** The English labels of the item's values of `prop`, de-duplicated and sorted; unlabelled ones dropped. */
export function labelsOf(statements: Statements, item: string, prop: string): string[] {
  const values = statements.get(item)?.get(prop) ?? [];
  return sortedUnique(values.flatMap((v) => (v.label === null ? [] : [v.label])));
}

/** The item's values of `prop` themselves, de-duplicated and sorted. */
export function valuesOf(statements: Statements, item: string, prop: string): string[] {
  return sortedUnique((statements.get(item)?.get(prop) ?? []).map((v) => v.value));
}

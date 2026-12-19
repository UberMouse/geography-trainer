import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FACTBOOK_COMMIT,
  FACTBOOK_TREE_URL,
  factbookFacts,
  factbookFileUrl,
  factbookFiles,
  fetchFactbook,
} from './factbook';
import { plainText } from '../lib/plain-text';
import type { FactsHttp } from './http';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('[FCT-C01] the Factbook archive', () => {
  it('pins the factbook.json commit, its file list and file URLs', () => {
    expect(FACTBOOK_COMMIT).toBe('144d6977b2b01ac1cbd220de754c0a005616760b');
    expect(FACTBOOK_TREE_URL).toBe(
      'https://api.github.com/repos/factbook/factbook.json/git/trees/144d6977b2b01ac1cbd220de754c0a005616760b?recursive=1',
    );
    expect(factbookFileUrl('europe/fr.json')).toBe(
      'https://raw.githubusercontent.com/factbook/factbook.json/144d6977b2b01ac1cbd220de754c0a005616760b/europe/fr.json',
    );
  });

  it('lists only <folder>/<gec>.json files, by their two-letter code', () => {
    expect([...factbookFiles(fixture('factbook-tree.json'))]).toEqual([
      ['fr', 'europe/fr.json'],
      ['gm', 'europe/gm.json'],
      ['uk', 'europe/uk.json'],
    ]);
  });

  it('fails on a truncated file list', () => {
    expect(() => factbookFiles({ truncated: true, tree: [] })).toThrow('truncated');
  });
});

describe('[FCT-C04, FCT-11] the facts taken from the Factbook', () => {
  it('plain-texts HTML: tags removed, entities decoded, whitespace collapsed, trimmed', () => {
    expect(plainText('  <em>a</em> &amp; b&nbsp;&lt;c&gt;\n\t&quot;d&quot; &#39;e&#39;  ')).toBe(
      'a & b <c> "d" \'e\'',
    );
    expect(plainText('&amp;lt;')).toBe('&lt;');
  });

  it('reads Industries, Exports - commodities and Natural resources as plain text', () => {
    expect(factbookFacts(fixture('factbook-fr.json'))).toEqual({
      industries:
        'machinery, chemicals, automobiles, metallurgy, aircraft, electronics, textiles, food processing, tourism',
      exports: 'aircraft, cars, packaged medicine, gas turbines, vehicle parts/accessories (2023)',
      resources:
        'metropolitan France: coal, iron ore, bauxite, zinc, uranium, antimony, arsenic, potash, feldspar, fluorspar, gypsum, timber, arable land, fish; French Guiana: gold deposits, petroleum, kaolin, niobium, tantalum, clay',
    });
  });

  it('gives null for a field that is missing or plain-texts to nothing', () => {
    expect(factbookFacts({ Economy: { Industries: { text: ' <p></p> ' } } })).toEqual({
      industries: null,
      exports: null,
      resources: null,
    });
  });

  it('fetches only the files the archive has for the codes asked', async () => {
    const urls: string[] = [];
    const http = {
      getJson: (url: string) => (urls.push(url), Promise.resolve(fixture('factbook-tree.json'))),
      getCached: (url: string) => (
        urls.push(url),
        Promise.resolve(Buffer.from(JSON.stringify(fixture('factbook-fr.json'))))
      ),
    } as unknown as FactsHttp;
    const facts = await fetchFactbook(http, ['fr', 'zz', 'fr']);
    expect([...facts.keys()]).toEqual(['fr']);
    expect(urls).toEqual([FACTBOOK_TREE_URL, factbookFileUrl('europe/fr.json')]);
  });
});

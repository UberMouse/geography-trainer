import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { commonsFileUrl, creditedFlags, DEPENDENCY_CREDITS, FACTS_LINKS } from './credits';

describe('[SCR-28, SCR-C12] DEPENDENCY_CREDITS', () => {
  it('lists every runtime dependency in package.json', () => {
    const listed = DEPENDENCY_CREDITS.map((c) => c.name);
    expect(Object.keys(pkg.dependencies).filter((name) => !listed.includes(name))).toEqual([]);
  });

  it('gives each entry a licence and an https link', () => {
    for (const c of DEPENDENCY_CREDITS) {
      expect(c.licence, c.name).not.toBe('');
      expect(c.url, c.name).toMatch(/^https:\/\//);
    }
  });
});

describe('[SCR-27, SCR-C14] the facts credits', () => {
  it('links Wikidata, the Factbook archive and Commons', () => {
    expect(FACTS_LINKS).toEqual({
      wikidata: 'https://www.wikidata.org/',
      factbook: 'https://github.com/factbook/factbook.json',
      commons: 'https://commons.wikimedia.org/',
    });
  });

  it('links a flag’s Commons page with spaces as _, URI-encoded', () => {
    expect(commonsFileUrl('Bandera de la Provincia de Córdoba 2014.svg')).toBe(
      'https://commons.wikimedia.org/wiki/File:Bandera_de_la_Provincia_de_C%C3%B3rdoba_2014.svg',
    );
  });

  it('lists the CC BY and CC BY-SA flags in the file’s order, and no public-domain or CC0 one', () => {
    const flag = (file: string, licence: string, artist: string | null = 'A. Painter') => ({
      file,
      name: `Place ${file}`,
      commons: `Flag ${file}.svg`,
      licence,
      artist,
    });
    const lines = creditedFlags([
      flag('b', 'CC BY-SA 3.0'),
      flag('a', 'Public domain'),
      flag('c', 'CC0'),
      flag('d', 'CC BY 4.0', null),
      flag('e', 'cc by-sa 2.5 '),
      flag('f', 'CC BY'),
    ]);
    expect(lines).toEqual([
      {
        file: 'b',
        text: 'Place b: A. Painter, CC BY-SA 3.0',
        url: 'https://commons.wikimedia.org/wiki/File:Flag_b.svg',
      },
      {
        file: 'd',
        text: 'Place d: unknown author, CC BY 4.0',
        url: 'https://commons.wikimedia.org/wiki/File:Flag_d.svg',
      },
      {
        file: 'e',
        text: 'Place e: A. Painter, cc by-sa 2.5 ',
        url: 'https://commons.wikimedia.org/wiki/File:Flag_e.svg',
      },
      {
        file: 'f',
        text: 'Place f: A. Painter, CC BY',
        url: 'https://commons.wikimedia.org/wiki/File:Flag_f.svg',
      },
    ]);
  });
});

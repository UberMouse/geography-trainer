import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_LICENCE,
  FLAG_WIDTH,
  LICENCE_BATCH,
  fetchLicences,
  flagUrl,
  isAllowedLicence,
  licenceUrl,
  parseLicences,
} from './flags';
import type { FactsHttp } from './http';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('[FCT-C01, FCT-C05] Commons', () => {
  it('fetches a 320 px PNG through Special:FilePath, the file name URI-encoded', () => {
    expect(FLAG_WIDTH).toBe(320);
    expect(flagUrl('Flag of Bavaria (striped).svg')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Flag%20of%20Bavaria%20(striped).svg?width=320',
    );
  });

  it('asks imageinfo for LicenseShortName and Artist, 50 files per request', async () => {
    expect(LICENCE_BATCH).toBe(50);
    expect(licenceUrl(['Flag of France.svg', 'A&B.png'])).toBe(
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=LicenseShortName|Artist&redirects=1&titles=File:Flag%20of%20France.svg|File:A%26B.png',
    );
    const urls: string[] = [];
    const http = {
      getJson: (url: string) => (urls.push(url), Promise.resolve({ query: { pages: {} } })),
    } as unknown as FactsHttp;
    await fetchLicences(
      http,
      Array.from({ length: 101 }, (_, i) => `f${String(i).padStart(3, '0')}.svg`),
    );
    expect(urls.map((u) => u.split('titles=')[1]!.split('|').length)).toEqual([50, 50, 1]);
  });

  it('allows public domain, CC0, CC BY and CC BY-SA, case-insensitively, trimmed', () => {
    expect(ALLOWED_LICENCE.map(String)).toEqual([
      '/^Public domain$/i',
      '/^CC0( 1\\.0)?$/i',
      '/^CC BY( \\d(\\.\\d)?)?$/i',
      '/^CC BY-SA( \\d(\\.\\d)?)?$/i',
    ]);
    for (const ok of [
      'Public domain',
      'public domain ',
      'CC0',
      'CC0 1.0',
      'CC BY',
      'CC BY 4.0',
      'cc by-sa 3.0',
      'CC BY-SA 2',
    ]) {
      expect(isAllowedLicence(ok), ok).toBe(true);
    }
    for (const no of [null, '', 'CC BY-NC 4.0', 'GFDL', 'CC BY-SA 4.0 international', 'Fair use']) {
      expect(isAllowedLicence(no), String(no)).toBe(false);
    }
  });
});

describe('[FCT-12, FCT-C05] a flag’s licence and author', () => {
  it('reads each file’s licence and its author as plain text', () => {
    const licences = parseLicences(fixture('commons-licences.json'));
    expect(licences.get('Flag of France.svg')).toEqual({
      licence: 'Public domain',
      artist: 'Original: Unknown Vector: SKopp',
    });
    expect(licences.get('Flag of Bavaria (lozengy).svg')).toEqual({
      licence: 'Public domain',
      artist: 'diese Datei: Jwnabd',
    });
  });

  it('has an unknown licence for a file with no imageinfo or no LicenseShortName, and a null empty author', async () => {
    const answer = fixture('commons-licences.json') as {
      query: { pages: Record<string, unknown> };
    };
    answer.query.pages['7'] = {
      title: 'File:Bare.svg',
      imageinfo: [{ extmetadata: { Artist: { value: ' <span></span> ' } } }],
    };
    const http = { getJson: () => Promise.resolve(answer) } as unknown as FactsHttp;
    const licences = await fetchLicences(http, ['No such flag xyz.svg', 'Bare.svg', 'Unasked.svg']);
    expect(licences.get('No such flag xyz.svg')).toEqual({ licence: null, artist: null });
    expect(licences.get('Bare.svg')).toEqual({ licence: null, artist: null });
    expect(licences.get('Unasked.svg')).toEqual({ licence: null, artist: null });
  });

  it('follows Commons’ title normalization back to the name asked', () => {
    const licences = parseLicences({
      query: {
        normalized: [{ from: 'File:Flag_of_X.svg', to: 'File:Flag of X.svg' }],
        pages: {
          '1': {
            title: 'File:Flag of X.svg',
            imageinfo: [{ extmetadata: { LicenseShortName: { value: 'CC0' } } }],
          },
        },
      },
    });
    expect(licences.get('Flag_of_X.svg')).toEqual({ licence: 'CC0', artist: null });
  });

  it('follows a redirect, after normalization, back to the name asked', () => {
    const licences = parseLicences({
      query: {
        normalized: [{ from: 'File:Old_flag.svg', to: 'File:Old flag.svg' }],
        redirects: [{ from: 'File:Old flag.svg', to: 'File:New flag.svg' }],
        pages: {
          '1': {
            title: 'File:New flag.svg',
            imageinfo: [{ extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } } }],
          },
        },
      },
    });
    expect(licences.get('Old_flag.svg')).toEqual({ licence: 'CC BY-SA 4.0', artist: null });
    expect(licences.get('Old flag.svg')).toEqual({ licence: 'CC BY-SA 4.0', artist: null });
  });
});

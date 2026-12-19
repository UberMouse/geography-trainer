import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_LICENCE,
  FLAG_WIDTH,
  LICENCE_BATCH,
  fetchFlag,
  fetchLicences,
  isPng,
  isAllowedLicence,
  isSvgOrPng,
  licenceUrl,
  parseLicences,
} from './flags';
import type { FactsHttp } from './http';
import { CREDITED_LICENCE } from '../../src/pages/credits';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('[FCT-C01, FCT-C05] Commons', () => {
  it('asks imageinfo for LicenseShortName, Artist and a 250 px thumbnail URL, 50 files per request', async () => {
    expect(FLAG_WIDTH).toBe(250);
    expect(LICENCE_BATCH).toBe(50);
    expect(licenceUrl(['Flag of France.svg', 'A&B.png'])).toBe(
      'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata|url&iiurlwidth=250&iiextmetadatafilter=LicenseShortName|Artist&redirects=1&titles=File:Flag%20of%20France.svg|File:A%26B.png',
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

  it('downloads the PNG from the thumbnail URL as given, on thumb. or upload.wikimedia.org', async () => {
    const urls: Array<[string, string | undefined, unknown]> = [];
    const http = {
      getCached: (url: string, type?: string, isValid?: unknown) => (
        urls.push([url, type, isValid]),
        Promise.resolve(PNG)
      ),
    } as unknown as FactsHttp;
    const upload =
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag_of_France.svg/250px-Flag_of_France.svg.png';
    const thumb = 'https://thumb.wikimedia.org/x/250px-Flag.svg.png?a=1';
    expect(await fetchFlag(http, upload)).toBe(PNG);
    await fetchFlag(http, thumb);
    expect(urls).toEqual([
      [upload, 'image/png', isPng],
      [thumb, 'image/png', isPng],
    ]);
  });

  it.each([
    'https://evil.example/250px-Flag.svg.png',
    'http://upload.wikimedia.org/250px-Flag.svg.png',
    'https://upload.wikimedia.org.evil.example/250px-Flag.svg.png',
    '//upload.wikimedia.org/250px-Flag.svg.png',
  ])(
    'fails naming a thumbnail URL that is not https:// on a Wikimedia image host: %s',
    async (url) => {
      const http = { getCached: () => Promise.resolve(PNG) } as unknown as FactsHttp;
      await expect(fetchFlag(http, url)).rejects.toThrow(`flag URL ${url} is not https://`);
    },
  );

  it('[FCT-12] takes only an SVG or PNG file, by name in any case, as one Commons renders as a PNG', () => {
    for (const ok of ['Flag.svg', 'Flag.PNG', 'Flag.Svg', 'Flag.png', 'A.gif.svg']) {
      expect(isSvgOrPng(ok), ok).toBe(true);
    }
    for (const no of ['Flag.gif', 'Flag.JPG', 'Flag.jpeg', 'Flag.tif', 'Flag.svg.gif', 'svg']) {
      expect(isSvgOrPng(no), no).toBe(false);
    }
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

  it('[SCR-C14] the Credits page credits the flags under the CC BY and CC BY-SA patterns', () => {
    expect(CREDITED_LICENCE.map(String)).toEqual(ALLOWED_LICENCE.slice(2).map(String));
  });
});

describe('[FCT-12, FCT-C05] a flag’s licence and author', () => {
  it('reads each file’s licence and its author as plain text', () => {
    const licences = parseLicences(fixture('commons-licences.json'));
    expect(licences.get('Flag of France.svg')).toEqual({
      licence: 'Public domain',
      artist: 'Original: Unknown Vector: SKopp',
      thumbUrl:
        'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag_of_France.svg/250px-Flag_of_France.svg.png',
    });
    expect(licences.get('Flag of Bavaria (lozengy).svg')).toEqual({
      licence: 'Public domain',
      artist: 'diese Datei: Jwnabd',
      thumbUrl:
        'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Flag_of_Bavaria_%28lozengy%29.svg/250px-Flag_of_Bavaria_%28lozengy%29.svg.png',
    });
  });

  it('has no thumbnail URL for a file Commons gives a licence but no thumburl for', () => {
    const licences = parseLicences({
      query: {
        pages: {
          '1': {
            title: 'File:No thumb.svg',
            imageinfo: [{ extmetadata: { LicenseShortName: { value: 'CC0' } } }],
          },
        },
      },
    });
    expect(licences.get('No thumb.svg')).toEqual({ licence: 'CC0', artist: null, thumbUrl: null });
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
    const unknown = { licence: null, artist: null, thumbUrl: null };
    expect(licences.get('No such flag xyz.svg')).toEqual(unknown);
    expect(licences.get('Bare.svg')).toEqual(unknown);
    expect(licences.get('Unasked.svg')).toEqual(unknown);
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
    expect(licences.get('Flag_of_X.svg')).toEqual({ licence: 'CC0', artist: null, thumbUrl: null });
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
    const licence = { licence: 'CC BY-SA 4.0', artist: null, thumbUrl: null };
    expect(licences.get('Old_flag.svg')).toEqual(licence);
    expect(licences.get('Old flag.svg')).toEqual(licence);
  });
});

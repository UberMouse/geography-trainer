// Flag images and their licences from Wikimedia Commons.
import { chunks } from '../lib/collections';
import { compareStrings } from '../lib/normalize';
import { plainText } from '../lib/plain-text';
import type { FactsHttp } from './http';

export const FLAG_WIDTH = 250;
export const LICENCE_BATCH = 50;
export const ALLOWED_LICENCE: readonly RegExp[] = [
  /^Public domain$/i,
  /^CC0( 1\.0)?$/i,
  /^CC BY( \d(\.\d)?)?$/i,
  /^CC BY-SA( \d(\.\d)?)?$/i,
];

export function isAllowedLicence(licence: string | null): boolean {
  return licence !== null && ALLOWED_LICENCE.some((re) => re.test(licence.trim()));
}

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Whether `body` starts with the PNG signature: a saved flag that does not is fetched again. */
export const isPng = (body: Buffer): boolean =>
  body.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

/** A file Commons renders as a PNG thumbnail: an SVG or a PNG (by name, any case). */
export const isSvgOrPng = (file: string): boolean => /\.(svg|png)$/i.test(file);

/** The hosts a flag's thumbnail URL may be on. */
const FLAG_HOSTS: readonly string[] = ['thumb.wikimedia.org', 'upload.wikimedia.org'];

/** The licence, author and `FLAG_WIDTH` thumbnail URL of each file, in one imageinfo request. */
export function licenceUrl(files: readonly string[]): string {
  const titles = files.map((f) => `File:${encodeURIComponent(f)}`).join('|');
  return `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata|url&iiurlwidth=${FLAG_WIDTH}&iiextmetadatafilter=LicenseShortName|Artist&redirects=1&titles=${titles}`;
}

interface FlagLicence {
  /** `LicenseShortName`, trimmed; `null` when Commons gives none (an unknown licence). */
  licence: string | null;
  artist: string | null;
  /** Commons' PNG of the file, `FLAG_WIDTH` wide; `null` when it gives none (no flag to fetch). */
  thumbUrl: string | null;
}

const UNKNOWN: FlagLicence = { licence: null, artist: null, thumbUrl: null };

/** Each file's licence from an imageinfo answer, by file name (without `File:`). */
export function parseLicences(answer: unknown): Map<string, FlagLicence> {
  type Meta = { value?: unknown } | undefined;
  type Page = {
    title?: string;
    imageinfo?: Array<{ extmetadata?: Record<string, Meta>; thumburl?: unknown }>;
  };
  const query = (
    answer as {
      query?: {
        normalized?: Array<{ from: string; to: string }>;
        redirects?: Array<{ from: string; to: string }>;
        pages?: Record<string, Page>;
      };
    }
  ).query;
  if (!query?.pages) throw new Error('Commons answer has no query.pages');
  const byTitle = new Map<string, FlagLicence>();
  for (const page of Object.values(query.pages)) {
    if (!page.title) continue;
    const info = page.imageinfo?.[0];
    const meta = info?.extmetadata;
    const text = (m: Meta) => (typeof m?.value === 'string' ? plainText(m.value) || null : null);
    byTitle.set(page.title, {
      licence: text(meta?.LicenseShortName),
      artist: text(meta?.Artist),
      thumbUrl: typeof info?.thumburl === 'string' && info.thumburl ? info.thumburl : null,
    });
  }
  // A title asked for is normalized first, then redirected: map back through both, in reverse.
  for (const { from, to } of [...(query.redirects ?? []), ...(query.normalized ?? [])]) {
    const licence = byTitle.get(to);
    if (licence) byTitle.set(from, licence);
  }
  return new Map(
    [...byTitle].map(([title, licence]) => [title.replace(/^File:/, ''), licence] as const),
  );
}

/** The licence of every file, `LICENCE_BATCH` files per request; unknown when Commons has none. */
export async function fetchLicences(
  http: FactsHttp,
  files: readonly string[],
): Promise<Map<string, FlagLicence>> {
  const unique = [...new Set(files)].sort(compareStrings);
  const licences = new Map<string, FlagLicence>();
  for (const batch of chunks(unique, LICENCE_BATCH)) {
    const found = parseLicences(await http.getJson(licenceUrl(batch)));
    for (const file of batch) {
      licences.set(file, found.get(file) ?? UNKNOWN);
    }
  }
  return licences;
}

/**
 * The flag's PNG from its thumbnail URL, as Commons gave it; a URL that is not `https://` on
 * `FLAG_HOSTS`, or an answer that is not a PNG, fails the build.
 */
export async function fetchFlag(http: FactsHttp, thumbUrl: string): Promise<Buffer> {
  const url = URL.canParse(thumbUrl) ? new URL(thumbUrl) : null;
  if (url?.protocol !== 'https:' || !FLAG_HOSTS.includes(url.hostname)) {
    throw new Error(`flag URL ${thumbUrl} is not https:// on ${FLAG_HOSTS.join(' or ')}`);
  }
  return http.getCached(thumbUrl, 'image/png', isPng);
}

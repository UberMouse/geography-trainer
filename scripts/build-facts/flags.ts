// Flag images and their licences from Wikimedia Commons.
import { plainText } from './factbook';
import type { FactsHttp } from './http';

export const FLAG_WIDTH = 320;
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

/** A PNG of the file, `FLAG_WIDTH` wide, rendered by Commons. */
export function flagUrl(file: string): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${FLAG_WIDTH}`;
}

/** The licence and author of each file, in one imageinfo request. */
export function licenceUrl(files: readonly string[]): string {
  const titles = files.map((f) => `File:${encodeURIComponent(f)}`).join('|');
  return `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=LicenseShortName|Artist&redirects=1&titles=${titles}`;
}

export interface FlagLicence {
  /** `LicenseShortName`, trimmed; `null` when Commons gives none (an unknown licence). */
  licence: string | null;
  artist: string | null;
}

/** Each file's licence from an imageinfo answer, by file name (without `File:`). */
export function parseLicences(answer: unknown): Map<string, FlagLicence> {
  type Meta = { value?: unknown } | undefined;
  type Page = { title?: string; imageinfo?: Array<{ extmetadata?: Record<string, Meta> }> };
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
    const meta = page.imageinfo?.[0]?.extmetadata;
    const text = (m: Meta) => (typeof m?.value === 'string' ? plainText(m.value) || null : null);
    byTitle.set(page.title, { licence: text(meta?.LicenseShortName), artist: text(meta?.Artist) });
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
  const unique = [...new Set(files)].sort();
  const licences = new Map<string, FlagLicence>();
  for (let i = 0; i < unique.length; i += LICENCE_BATCH) {
    const batch = unique.slice(i, i + LICENCE_BATCH);
    const found = parseLicences(await http.getJson(licenceUrl(batch)));
    for (const file of batch) {
      licences.set(file, found.get(file) ?? { licence: null, artist: null });
    }
  }
  return licences;
}

/** The flag's PNG; an answer that is not a PNG fails the build. */
export function fetchFlag(http: FactsHttp, file: string): Promise<Buffer> {
  return http.getCached(flagUrl(file), 'image/png');
}

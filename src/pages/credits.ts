import type { FlagCredit } from '../facts/loaders';

/** A runtime dependency as the Credits page lists it. */
export interface Credit {
  name: string;
  licence: string;
  url: string;
}

/**
 * Every runtime dependency in `package.json`, with the licence its package declares and a link to
 * its project. `credits.spec.ts` fails when a dependency is missing here.
 */
export const DEPENDENCY_CREDITS: readonly Credit[] = [
  { name: '@mantine/core', licence: 'MIT', url: 'https://mantine.dev/' },
  { name: '@mantine/hooks', licence: 'MIT', url: 'https://mantine.dev/' },
  { name: 'd3-geo', licence: 'ISC', url: 'https://d3js.org/d3-geo/' },
  { name: 'dexie', licence: 'Apache-2.0', url: 'https://dexie.org' },
  { name: 'maplibre-gl', licence: 'BSD-3-Clause', url: 'https://maplibre.org/' },
  { name: 'react', licence: 'MIT', url: 'https://react.dev/' },
  { name: 'react-dom', licence: 'MIT', url: 'https://react.dev/' },
  { name: 'react-router', licence: 'MIT', url: 'https://reactrouter.com' },
  { name: 'topojson-client', licence: 'ISC', url: 'https://github.com/topojson/topojson-client' },
  { name: 'ts-fsrs', licence: 'MIT', url: 'https://github.com/open-spaced-repetition/ts-fsrs' },
];

/** The facts' sources, each with its link (SCR-C14). */
export const FACTS_LINKS = {
  wikidata: 'https://www.wikidata.org/',
  factbook: 'https://github.com/factbook/factbook.json',
  commons: 'https://commons.wikimedia.org/',
} as const;

/**
 * The flag licences that ask for credit: the CC BY and CC BY-SA patterns of the facts build's
 * `ALLOWED_LICENCE` (FCT-C05), which `scripts/build-facts/flags.spec.ts` holds them to.
 */
export const CREDITED_LICENCE: readonly RegExp[] = [
  /^CC BY( \d(\.\d)?)?$/i,
  /^CC BY-SA( \d(\.\d)?)?$/i,
];

/** A flag's Commons page: its file name with spaces as `_`, URI-encoded. */
export const commonsFileUrl = (commons: string): string =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(commons.replaceAll(' ', '_'))}`;

/** A flag as the Credits page lists it. */
export interface FlagCreditLine {
  file: string;
  text: string;
  url: string;
}

/**
 * The flags whose licence asks for credit, in the file's order, each as
 * `<name>: <artist or "unknown author">, <licence>` with its Commons page (SCR-C14).
 */
export function creditedFlags(flags: readonly FlagCredit[]): FlagCreditLine[] {
  return flags
    .filter((f) => CREDITED_LICENCE.some((re) => re.test(f.licence.trim())))
    .map((f) => ({
      file: f.file,
      text: `${f.name}: ${f.artist ?? 'unknown author'}, ${f.licence}`,
      url: commonsFileUrl(f.commons),
    }));
}

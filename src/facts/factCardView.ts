import { flagSrc, type CountryFacts, type RegionFacts } from './loaders';

export interface FactCardView {
  name: string;
  /** The flag image's src, or null when there is no flag. */
  flag: string | null;
  lines: { label: string; value: string }[];
  source: string;
}

export const SOURCE_WIKIDATA = 'Facts from Wikidata';
export const SOURCE_WITH_FACTBOOK =
  'Facts from Wikidata and the CIA World Factbook (final edition, 2026)';

/** A list fact's line: labelled for one or for several, the values joined with commas. */
const listLine = (values: readonly string[] | undefined, one: string, several: string) =>
  values && values.length > 0
    ? [{ label: values.length === 1 ? one : several, value: values.join(', ') }]
    : [];

const textLine = (value: string | null | undefined, label: string) =>
  value ? [{ label, value }] : [];

/**
 * The card of a country's or region's facts, `name` being its display name: only the lines it has
 * facts for, or null when it has neither a flag nor a line (FCT-C09).
 */
export function factCardView(
  facts: CountryFacts | RegionFacts,
  name: string,
): FactCardView | null {
  // A region has only a flag and capitals: its other lines are always left out.
  const country: Partial<Omit<CountryFacts, 'wikidata'>> = facts;
  const economy = [
    ...textLine(country.industries, 'Industries'),
    ...textLine(country.exports, 'Top exports'),
    ...textLine(country.resources, 'Natural resources'),
  ];
  const lines = [
    ...listLine(facts.capitals, 'Capital', 'Capitals'),
    ...listLine(country.currencies, 'Currency', 'Currencies'),
    ...listLine(country.languages, 'Language', 'Languages'),
    ...economy,
  ];
  if (facts.flag === null && lines.length === 0) return null;
  return {
    name,
    flag: facts.flag === null ? null : flagSrc(facts.flag),
    lines,
    source: economy.length > 0 ? SOURCE_WITH_FACTBOOK : SOURCE_WIKIDATA,
  };
}

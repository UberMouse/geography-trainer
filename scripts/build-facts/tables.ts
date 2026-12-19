// The hand-kept tables of the facts build (FCT-C02).

/**
 * Wikidata items that settle a country's item, whatever its Natural Earth units say: every country
 * that is not exactly one map unit with a Wikidata id must be here.
 */
export const COUNTRY_WIKIDATA: Readonly<Record<string, string>> = {
  'antigua-and-barbuda': 'Q781',
  'ascension-island': 'Q46197',
  australia: 'Q408',
  belgium: 'Q31',
  bonaire: 'Q25396',
  'bosnia-and-herzegovina': 'Q225',
  china: 'Q148',
  cyprus: 'Q229',
  finland: 'Q33',
  france: 'Q142',
  'georgia-country': 'Q230',
  iraq: 'Q796',
  kazakhstan: 'Q232',
  'united-kingdom': 'Q145',
  'north-korea': 'Q423',
  norway: 'Q20',
  palestine: 'Q219060',
  'papua-new-guinea': 'Q691',
  portugal: 'Q45',
  saba: 'Q25528',
  'saint-helena': 'Q34497',
  serbia: 'Q403',
  'sint-eustatius': 'Q26180',
  somalia: 'Q1045',
  'south-korea': 'Q884',
  syria: 'Q858',
  tanzania: 'Q924',
  'tristan-da-cunha': 'Q220982',
};

/** A country's Factbook file code where its item's FIPS 10-4 code does not name it. */
export const FACTBOOK_CODE: Readonly<Record<string, string>> = {
  denmark: 'da',
  'saint-helena': 'sh',
};

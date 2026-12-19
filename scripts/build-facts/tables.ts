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

/**
 * Wikidata items that settle a region's item, whatever its admin-1 rows say: regions whose rows mix
 * levels or whose label points fall outside them, each checked by hand.
 */
export const REGION_WIKIDATA: Readonly<Record<string, string>> = {
  'angola.cuanza-norte': 'Q216834',
  'australia.lord-howe-island': 'Q104784',
  'austria.vorarlberg': 'Q38981',
  'england.east': 'Q48006',
  'england.east-midlands': 'Q47994',
  'england.greater-london': 'Q23939248',
  'england.north-east': 'Q47983',
  'england.north-west': 'Q47967',
  'england.south-east': 'Q48015',
  'england.south-west': 'Q48026',
  'england.west-midlands': 'Q48038',
  'england.yorkshire-and-the-humber': 'Q48063',
  'finland.brando': 'Q179706',
  'finland.kumlinge': 'Q179726',
  'finland.mariehamn': 'Q48329',
  'france.ile-de-france': 'Q13917',
  'hungary.zala': 'Q185374',
  'india.andhra-pradesh': 'Q1159',
  'india.jammu-and-kashmir': 'Q66278313',
  'iraq.al-qadisiyyah': 'Q62987',
  'italy.friuli-venezia-giulia': 'Q1250',
  'italy.liguria': 'Q1256',
  'italy.trentino-alto-adige': 'Q1237',
  'morocco.laayoune-boujdour-sakia-el-hamra': 'Q818739',
  'morocco.oriental': 'Q648160',
  'papua-new-guinea.milne-bay': 'Q874962',
  'philippines.autonomous-region-in-muslim-mindanao-armm': 'Q13708',
  'philippines.central-visayas-region-vii': 'Q13669',
  'philippines.davao-region-xi': 'Q13694',
  'philippines.western-visayas-region-vi': 'Q13665',
  'philippines.zamboanga-peninsula-region-ix': 'Q13682',
  'portugal.guarda': 'Q273533',
  'ukraine.crimea': 'Q756294',
};

/** A country's Factbook file code where its item's FIPS 10-4 code does not name it. */
export const FACTBOOK_CODE: Readonly<Record<string, string>> = {
  denmark: 'da',
  'saint-helena': 'sh',
};

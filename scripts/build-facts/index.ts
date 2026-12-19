// `npm run build:facts`: regenerates public/facts/ from Wikidata, Commons and the Factbook archive.
import { runMain } from '../lib/main';
import { loadNaturalEarth } from '../lib/natural-earth';
import { DATA_DIR, FACTS_CACHE_DIR, FACTS_DIR, NE_CACHE_DIR, STAGING_DIR } from '../lib/paths';
import { buildFacts, reportLines } from './build';
import { createHttp } from './http';
import { COUNTRY_WIKIDATA, FACTBOOK_CODE, REGION_WIKIDATA } from './tables';

runMain(async () => {
  const result = await buildFacts({
    dataDir: DATA_DIR,
    factsDir: FACTS_DIR,
    stagingParent: STAGING_DIR,
    http: createHttp(FACTS_CACHE_DIR),
    ne: await loadNaturalEarth(NE_CACHE_DIR),
    tables: { countries: COUNTRY_WIKIDATA, regions: REGION_WIKIDATA, factbook: FACTBOOK_CODE },
    now: new Date(),
  });
  const lines = reportLines(result, FACTS_DIR);
  (result.problems.length > 0 ? console.error : console.log)(`\n${lines.join('\n')}`);
  return result.problems.length > 0 ? 1 : 0;
});

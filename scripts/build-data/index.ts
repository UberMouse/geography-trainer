// `npm run build:data`: regenerates public/data/ from maptap's V2 list and Natural Earth.
import { buildData, reportLines } from './build';
import { fetchMaptap } from './fetch-maptap';
import { runMain } from '../lib/main';
import { loadNaturalEarth } from '../lib/natural-earth';
import { DATA_DIR, NE_CACHE_DIR, STAGING_DIR } from '../lib/paths';

runMain(async () => {
  const maptap = await fetchMaptap();
  const fetchedAt = new Date();
  const ne = await loadNaturalEarth(NE_CACHE_DIR);
  const result = await buildData({
    maptap,
    ne,
    outDir: DATA_DIR,
    stagingParent: STAGING_DIR,
    fetchedAt,
  });
  (result.problems.length > 0 ? console.error : console.log)(
    `\n${reportLines(result, DATA_DIR).join('\n')}`,
  );
  return result.problems.length > 0 ? 1 : 0;
});

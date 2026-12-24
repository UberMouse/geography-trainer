// `npm run build:data`: regenerates public/data/ from maptap's V2 list and Natural Earth.
import { buildData, outcomeLines, publishBuilt, reportLines } from './build';
import { writeDetachedPolygons } from './detached';
import { fetchMaptap } from './fetch-maptap';
import { runMain } from '../lib/main';
import { loadNaturalEarth } from '../lib/natural-earth';
import { DATA_DIR, NE_CACHE_DIR, STAGING_DIR } from '../lib/paths';

runMain(async () => {
  const maptap = await fetchMaptap();
  const fetchedAt = new Date();
  const ne = await loadNaturalEarth(NE_CACHE_DIR);
  const { report, data } = await buildData({ maptap, ne, fetchedAt });
  console.log(`\n${reportLines(report).join('\n')}`);
  const problems = await publishBuilt(data, DATA_DIR, STAGING_DIR);
  if (!problems.length) await writeDetachedPolygons();
  (problems.length > 0 ? console.error : console.log)(
    `\n${outcomeLines(problems, DATA_DIR).join('\n')}`,
  );
  return problems.length > 0 ? 1 : 0;
});

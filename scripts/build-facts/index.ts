// `npm run build:facts`: regenerates public/facts/ from Wikidata, Commons and the Factbook archive.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadNaturalEarth } from '../build-data/natural-earth';
import { buildFacts, reportLines } from './build';
import { createHttp } from './http';
import { REGION_WIKIDATA } from './tables';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DATA_DIR = join(ROOT, 'public', 'data');
const FACTS_DIR = join(ROOT, 'public', 'facts');
// Gitignored, outside public/ (so a leftover is never served or built), same filesystem as FACTS_DIR.
const STAGING_DIR = join(ROOT, '.cache');

async function main(): Promise<number> {
  const ne = await loadNaturalEarth(join(ROOT, '.cache', 'natural-earth'));
  const result = await buildFacts({
    dataDir: DATA_DIR,
    factsDir: FACTS_DIR,
    stagingParent: STAGING_DIR,
    http: createHttp(join(ROOT, '.cache', 'facts')),
    ne,
    regionTable: REGION_WIKIDATA,
    now: new Date(),
  });
  const lines = reportLines(result, FACTS_DIR);
  (result.problems.length > 0 ? console.error : console.log)(`\n${lines.join('\n')}`);
  return result.problems.length > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);

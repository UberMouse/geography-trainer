// The repo's directories every build script writes to or reads from.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** ROOT without its trailing slash: what the e2e port hashes (TLG-C01) and the reporter relativises to. */
export const REPO_ROOT = ROOT.slice(0, -1);
export const DATA_DIR = join(ROOT, 'public', 'data');
export const FACTS_DIR = join(ROOT, 'public', 'facts');
/** Gitignored: download caches and the staging directories. */
export const CACHE_DIR = join(ROOT, '.cache');
export const NE_CACHE_DIR = join(CACHE_DIR, 'natural-earth');
export const FACTS_CACHE_DIR = join(CACHE_DIR, 'facts');
// Outside public/ (so a leftover is never served or built), same filesystem as DATA_DIR and FACTS_DIR.
export const STAGING_DIR = CACHE_DIR;

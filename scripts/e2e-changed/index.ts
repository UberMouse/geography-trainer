/**
 * `npm run test:e2e:changed`: the e2e tests the change needs (TLG-08), the e2e step of
 * `npm run verify`. The change is the diff from the merge-base with main (E2E_BASE overrides
 * the ref) to the working tree, untracked files included. Extra arguments go to Playwright.
 * Log lines match `^\[e2e-changed\]`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedLines, grepFor, selectE2e, type ChangedFile } from './select';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
const log = (msg: string) => console.error(`[e2e-changed] ${msg}`);

const root = git('rev-parse', '--show-toplevel');
const base = git('merge-base', 'HEAD', process.env.E2E_BASE ?? 'main');

const tracked = git('diff', '--name-only', '--no-renames', base).split('\n').filter(Boolean);
const untracked = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean);

const changes: ChangedFile[] = [
  ...tracked.map((file) => {
    const path = join(root, file);
    if (!existsSync(path)) return { file, lines: [], text: null };
    const lines = changedLines(git('diff', '-U0', '--no-renames', base, '--', file));
    return { file, lines, text: readFileSync(path, 'utf8') };
  }),
  ...untracked.map((file) => ({ file, lines: 'all' as const, text: readFileSync(join(root, file), 'utf8') })),
];

const selection = selectE2e(changes);
const args = ['test', ...process.argv.slice(2)];
if (selection.all) {
  log(`shared code changed (${selection.reason}): the whole suite`);
} else {
  log(
    selection.ids.length
      ? `@smoke plus the tests citing ${selection.ids.length} ID(s): ${selection.ids.join(' ')}`
      : 'no spec entry or e2e spec changed: the @smoke tests only',
  );
  args.push('--grep', grepFor(selection.ids));
}
const run = spawnSync('playwright', args, { stdio: 'inherit' });
process.exit(run.status ?? 1);

/**
 * `npm run test:e2e:changed`: the e2e tests the change needs (TLG-08), the e2e step of
 * `npm run verify`. The change is the diff from the merge-base with main (E2E_BASE overrides
 * the ref) to the working tree, untracked files included. Extra arguments go to Playwright.
 * Log lines match `^\[e2e-changed\]`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  changedLines,
  grepFor,
  needsLines,
  needsText,
  selectE2e,
  type ChangedFile,
  type Selection,
} from './select';

// The data files are single lines over 1 MB: never let a diff's size be what fails the gate.
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).trimEnd();
const log = (msg: string) => console.error(`[e2e-changed] ${msg}`);

function select(): Selection {
  const ref = process.env.E2E_BASE ?? 'main';
  let base: string;
  try {
    base = git('merge-base', 'HEAD', ref);
  } catch {
    return { all: true, reason: `no merge-base with ${ref}` };
  }
  const root = git('rev-parse', '--show-toplevel');
  const tracked = git('diff', '--name-only', '--no-renames', base).split('\n').filter(Boolean);
  const untracked = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean);
  // Only spec files are read by line and only spec and e2e spec files by text, so no other
  // file (the data files among them) is diffed or read.
  const read = (file: string) => (needsText(file) ? readFileSync(join(root, file), 'utf8') : '');
  const changes: ChangedFile[] = [
    ...tracked.map((file): ChangedFile => {
      if (!existsSync(join(root, file))) return { file, lines: [], text: null };
      const lines = needsLines(file)
        ? changedLines(git('diff', '-U0', '--no-renames', base, '--', file))
        : [];
      return { file, lines, text: read(file) };
    }),
    ...untracked.map((file): ChangedFile => ({ file, lines: 'all', text: read(file) })),
  ];
  return selectE2e(changes);
}

const selection = select();
const args = ['test', ...process.argv.slice(2)];
if (selection.all) {
  log(`${selection.reason}: the whole suite`);
} else {
  log(
    selection.ids.length
      ? `@smoke plus the tests citing ${selection.ids.length} ID(s): ${selection.ids.join(' ')}`
      : 'no spec entry or e2e spec changed: the @smoke tests only',
  );
  args.push('--grep', grepFor(selection.ids));
}
const run = spawnSync('playwright', args, { stdio: 'inherit' });
if (run.error) log(`could not start playwright: ${run.error.message}`);
else if (run.signal) log(`playwright was killed by ${run.signal}`);
process.exit(run.status ?? 1);

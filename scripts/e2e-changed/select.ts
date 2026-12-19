/**
 * Which e2e tests a change needs (TLG-08): the whole suite when it touches shared code or app
 * code with no spec edit, else the @smoke tests plus the tests citing the IDs it touches.
 * Pure: the CLI (index.ts) reads git.
 */
import { citedIds, findTests } from '../spec-check/tests';
import { parseSpecFile, tierOfFile } from '../spec-check/spec';

/** What every page runs on: a change here runs the whole suite. */
export const SHARED: RegExp[] = [
  /^src\/maps\//,
  /^src\/storage\//,
  /^src\/components\//,
  /^src\/data\//,
  /^src\/App\.tsx$/,
  /^src\/main\.tsx$/,
  /^src\/index\.css$/,
  /^public\//,
  /^index\.html$/,
  /^vite\.config\.ts$/,
  /^playwright\.config\.ts$/,
  /^scripts\/e2e-config\.ts$/,
  /^package\.json$/,
  /^package-lock\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^e2e\/(?!.*\.spec\.ts$)/,
];

/** Whether the selection reads a file's changed lines: only spec files'. */
export const needsLines = (file: string) => file.startsWith('spec/');
/** Whether the selection reads a file's text: spec files' and e2e specs'. */
export const needsText = (file: string) => needsLines(file) || /^e2e\/.*\.spec\.ts$/.test(file);

export interface ChangedFile {
  file: string;
  /** Lines of the file as it is now that the change adds or edits; `'all'` for a new file. */
  lines: number[] | 'all';
  /** The file's text as it is now, or null when the change deletes it. */
  text: string | null;
}

export type Selection = { all: true; reason: string } | { all: false; ids: string[] };

export function selectE2e(changes: ChangedFile[]): Selection {
  const shared = changes.find((c) => SHARED.some((re) => re.test(c.file)));
  if (shared) return { all: true, reason: `shared code changed (${shared.file})` };

  // Some app code (not a unit spec) changed and no spec file with entries did: nothing says
  // which tests it affects.
  const app = changes.find((c) => c.file.startsWith('src/') && !/\.spec\.tsx?$/.test(c.file));
  if (app && !changes.some((c) => tierOfFile(c.file) !== null)) {
    return { all: true, reason: `app code changed with no spec edit (${app.file})` };
  }

  const ids = new Set<string>();
  for (const c of changes) {
    if (c.text === null) continue;
    const tier = tierOfFile(c.file);
    if (tier !== null) {
      // The entry a changed line sits in: the last one that starts at or before it.
      const entries = parseSpecFile(c.file, c.text, tier).sort((a, b) => a.line - b.line);
      const lines = c.lines === 'all' ? entries.map((e) => e.line) : c.lines;
      for (const line of lines) {
        const entry = entries.filter((e) => e.line <= line).at(-1);
        if (entry) ids.add(entry.id);
      }
    } else if (/^e2e\/.*\.spec\.ts$/.test(c.file)) {
      for (const t of findTests(c.file, c.text)) for (const id of t.ids) ids.add(id);
    }
  }
  return { all: false, ids: [...ids].sort() };
}

/** Playwright's --grep for a selection that isn't the whole suite: @smoke, or any of the IDs. */
export function grepFor(ids: string[]): string {
  for (const id of ids) if (citedIds(`[${id}]`).length !== 1) throw new Error(`not an ID: ${id}`);
  if (ids.length === 0) return '@smoke';
  return `@smoke|\\b(${ids.join('|')})(?!\\d)`;
}

/** The new-side line numbers a `git diff -U0` adds or edits. */
export function changedLines(diff: string): number[] {
  const lines: number[] = [];
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    // A pure deletion (count 0) edits the entry it sat in: count the line it was removed after.
    if (count === 0) lines.push(Math.max(start, 1));
    for (let i = 0; i < count; i++) lines.push(start + i);
  }
  return lines;
}

import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import type { Reporter, TestCase } from '@playwright/test/reporter';

// A Playwright reporter that names the flaky tests (TLG-15, TLG-C04): the ones that failed and then
// passed on a retry. It writes one `<file>:<line> <title>` line each to `file`, at the end of the run.

/** Playwright's `retries` from E2E_RETRIES: a non-negative integer, anything else (or unset) is 0. */
export function e2eRetries(env: NodeJS.ProcessEnv): number {
  const value = env.E2E_RETRIES ?? '';
  return /^\d+$/.test(value) ? Number(value) : 0;
}

export interface FlakyReporterOptions {
  /** Where the lines go. */
  file: string;
  /** The folder the files are named relative to: the repo root. */
  root: string;
}

export default class FlakyReporter implements Reporter {
  private readonly lines: string[] = [];

  constructor(private readonly options: FlakyReporterOptions) {}

  onTestEnd(test: TestCase) {
    // `outcome()` is `flaky` only once a retry has passed, so it is true once per flaky test.
    if (test.outcome() !== 'flaky') return;
    const file = relative(this.options.root, test.location.file);
    // titlePath() is ['', project, file, ...describes, title]: the test's own title is what follows the file.
    this.lines.push(`${file}:${test.location.line} ${test.titlePath().slice(3).join(' › ')}`);
  }

  onEnd() {
    writeFileSync(this.options.file, this.lines.map((l) => `${l}\n`).join(''));
  }
}

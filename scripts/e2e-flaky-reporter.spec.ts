import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestCase } from '@playwright/test/reporter';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import FlakyReporter, { e2eRetries } from './e2e-flaky-reporter';

const ROOT = '/repo';

/** The parts of a TestCase the reporter reads. */
function fakeTest(outcome: ReturnType<TestCase['outcome']>, titles: string[], line = 7): TestCase {
  return {
    outcome: () => outcome,
    location: { file: `${ROOT}/e2e/foo.spec.ts`, line, column: 1 },
    titlePath: () => ['', 'desktop', 'e2e/foo.spec.ts', ...titles],
  } as unknown as TestCase;
}

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flaky-reporter-'));
  file = join(dir, 'flaky.txt');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs a reporter over `tests` as Playwright would, and returns what it wrote. */
function report(tests: TestCase[]) {
  const reporter = new FlakyReporter({ file, root: ROOT });
  for (const t of tests) reporter.onTestEnd(t);
  reporter.onEnd();
  return readFileSync(file, 'utf8');
}

describe('[TLG-15] [TLG-C04] the flaky-test reporter', () => {
  it('writes one <file>:<line> <title> line per flaky test, the file relative to the root', () => {
    const out = report([fakeTest('flaky', ['group', 'one'], 12), fakeTest('flaky', ['two'], 30)]);
    expect(out).toBe('e2e/foo.spec.ts:12 group › one\ne2e/foo.spec.ts:30 two\n');
  });

  it('writes nothing for passed, failed and skipped tests', () => {
    expect(
      report([
        fakeTest('expected', ['a']),
        fakeTest('unexpected', ['b']),
        fakeTest('skipped', ['c']),
      ]),
    ).toBe('');
  });
});

describe('[TLG-15] [TLG-C04] E2E_RETRIES', () => {
  it('is a non-negative integer, and anything else, or unset, is 0', () => {
    expect(e2eRetries({ E2E_RETRIES: '1' })).toBe(1);
    expect(e2eRetries({ E2E_RETRIES: '0' })).toBe(0);
    expect(e2eRetries({ E2E_RETRIES: '3' })).toBe(3);
    for (const v of [undefined, '', 'x', '-1', '1.5', ' 1'])
      expect(e2eRetries({ E2E_RETRIES: v })).toBe(0);
  });
});

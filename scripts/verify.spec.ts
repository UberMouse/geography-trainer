import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// scripts/verify.sh, run in a throwaway git repo on `main`: a stub scripts/slot.sh and a fake
// `npm` on the PATH log each call instead of running the real checks, and `FAIL_STEPS` names the
// steps the fake npm fails.

const VERIFY = fileURLToPath(new URL('./verify.sh', import.meta.url));

const SLOT_STUB = `#!/usr/bin/env bash
echo "slot $1" >> "$VERIFY_TEST_LOG"
shift
exec "$@"
`;

const NPM_STUB = `#!/usr/bin/env bash
echo "npm $*" >> "$VERIFY_TEST_LOG"
[[ " $FAIL_STEPS " == *" $3 "* ]] && exit 1
exit 0
`;

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

let dir: string;
let repo: string;
let log: string;

function sh(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

const commit = (message: string) =>
  sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qam', message]);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-spec-'));
  repo = join(dir, 'repo');
  log = join(dir, 'calls.log');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'bin'));
  copyFileSync(VERIFY, join(repo, 'scripts/verify.sh'));
  writeFileSync(join(repo, 'scripts/slot.sh'), SLOT_STUB);
  writeFileSync(join(dir, 'bin/npm'), NPM_STUB);
  for (const f of [join(repo, 'scripts/verify.sh'), join(repo, 'scripts/slot.sh'), join(dir, 'bin/npm')])
    chmodSync(f, 0o755);
  writeFileSync(join(repo, 'README'), 'a\n');
  sh('git', ['init', '-q', '-b', 'main']);
  sh('git', ['add', '-A']);
  commit('init');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs verify.sh with `args`; returns its exit code, stderr and the calls it made (then clears them). */
function verify(args: string[] = [], { fail = [], env = {} }: { fail?: string[]; env?: Record<string, string> } = {}) {
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    VERIFY_TEST_LOG: log,
    FAIL_STEPS: fail.join(' '),
    ...env,
  };
  for (const name of ['VERIFY_IN_SLOT', 'VERIFY_FORCE', 'KX_BUILD_SLOT_HELD', 'E2E_BASE'])
    if (!(name in env)) delete e[name];
  const r = spawnSync('scripts/verify.sh', args, { cwd: repo, env: e, encoding: 'utf8' });
  let calls: string[] = [];
  try {
    calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    // no calls made
  }
  rmSync(log, { force: true });
  return { status: r.status, stderr: r.stderr, calls };
}

const run = (step: string) => `npm run -s ${step}`;
const steps = (e2e: string) => ['spec:check', 'typecheck', 'lint', 'test', e2e].map(run);
const CHANGE = steps('test:e2e:changed');
const FAST = steps('test:e2e:smoke');
const FULL = steps('test:e2e');
const npmCalls = (calls: string[]) => calls.filter((c) => c.startsWith('npm '));
const forget = () => rmSync(join(repo, '.git/verify-pass'), { recursive: true, force: true });

describe('[TLG-04] verify runs spec:check first', () => {
  it('stops after a failing spec:check, before the typecheck', () => {
    const r = verify([], { fail: ['spec:check'] });
    expect(r.status).toBe(1);
    expect(npmCalls(r.calls)).toEqual([run('spec:check')]);
  });

  it('runs the checks in order, stopping at the first failure', () => {
    const r = verify([], { fail: ['lint'] });
    expect(r.status).toBe(1);
    expect(npmCalls(r.calls)).toEqual(CHANGE.slice(0, 3));
  });

  it('is what npm run verify runs, and its spec:check step is the checker', () => {
    expect(pkg.scripts.verify).toBe('scripts/verify.sh');
    // Only the await-setup wrapper (it waits for a worktree's node_modules install) may come before the checker.
    expect(pkg.scripts['spec:check']).toMatch(/^(scripts\/await-setup\.sh )?tsx scripts\/spec-check\/index\.ts$/);
  });
});

describe('[TLG-05] verify:fast runs the smoke e2e tests', () => {
  it('runs the same checks, then test:e2e:smoke', () => {
    const r = verify(['--fast']);
    expect(r.status).toBe(0);
    expect(npmCalls(r.calls)).toEqual(FAST);
  });

  it('test:e2e:smoke runs only the @smoke tests, inside a build slot', () => {
    expect(pkg.scripts['verify:fast']).toBe('scripts/verify.sh --fast');
    expect(pkg.scripts['test:e2e:smoke']).toBe('scripts/slot.sh e2e playwright test --grep @smoke');
  });
});

describe('[TLG-06] a tree that passed is not verified again', () => {
  it('skips a clean tree that passed verify:full, at every level', () => {
    expect(npmCalls(verify(['--full']).calls)).toEqual(FULL);
    for (const args of [['--full'], [], ['--fast']]) {
      const r = verify(args);
      expect(r.status).toBe(0);
      expect(r.calls).toEqual([]);
      expect(r.stderr).toMatch(/^\[verify\] tree [0-9a-f]+ already passed a full verify/m);
    }
  });

  it('lets a verify pass cover verify:fast, but not verify:full', () => {
    expect(verify().status).toBe(0);
    expect(verify(['--fast']).calls).toEqual([]);
    expect(verify().calls).toEqual([]);
    expect(npmCalls(verify(['--full']).calls)).toEqual(FULL);
  });

  it('does not let a fast pass stand in for verify', () => {
    expect(verify(['--fast']).status).toBe(0);
    expect(verify(['--fast']).calls).toEqual([]);
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
  });

  it('counts a verify pass only against the merge-base it was compared with', () => {
    const first = sh('git', ['rev-parse', 'HEAD']);
    writeFileSync(join(repo, 'README'), 'b\n');
    commit('second');
    expect(verify().status).toBe(0);
    expect(verify().calls).toEqual([]);
    // The same tree, compared with an older base (as a branch is before a fast-forward).
    expect(npmCalls(verify([], { env: { E2E_BASE: first } }).calls)).toEqual(CHANGE);
  });

  it('runs every check on a dirty tree, and does not remember that pass', () => {
    writeFileSync(join(repo, 'new-file'), 'x\n');
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
    rmSync(join(repo, 'new-file'));
    // Back to the committed tree, which no run has passed while clean.
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
  });

  it('runs every check with --force', () => {
    expect(verify().status).toBe(0);
    expect(npmCalls(verify(['--force']).calls)).toEqual(CHANGE);
  });

  it('does not remember a failed run', () => {
    expect(verify([], { fail: ['test:e2e:changed'] }).status).toBe(1);
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
  });

  it('remembers a pass per tree: a new commit is verified afresh', () => {
    expect(verify(['--full']).status).toBe(0);
    writeFileSync(join(repo, 'README'), 'b\n');
    commit('change');
    expect(npmCalls(verify(['--full']).calls)).toEqual(FULL);
  });

  it('never remembers a run without spec:check', () => {
    expect(npmCalls(verify(['--no-spec-check']).calls)).toEqual(CHANGE.slice(1));
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
  });
});

describe('[TLG-07] verify waits for one build slot', () => {
  it('takes one slot before its first check, and runs every check inside it', () => {
    expect(verify().calls).toEqual(['slot verify-change', ...CHANGE]);
    forget();
    expect(verify(['--fast']).calls).toEqual(['slot verify-fast', ...FAST]);
    expect(verify(['--full']).calls).toEqual(['slot verify-full', ...FULL]);
  });

  it('takes no slot when the tree already passed', () => {
    verify(['--full']);
    expect(verify().calls).toEqual([]);
  });
});

describe('[TLG-08] verify runs the e2e tests for the change', () => {
  it('ends npm run verify with test:e2e:changed, and npm run verify:full with test:e2e', () => {
    expect(npmCalls(verify().calls)).toEqual(CHANGE);
    expect(npmCalls(verify(['--full']).calls)).toEqual(FULL);
    expect(pkg.scripts['verify:full']).toBe('scripts/verify.sh --full');
    expect(pkg.scripts['test:e2e:changed']).toBe('scripts/slot.sh e2e tsx scripts/e2e-changed/index.ts');
    expect(pkg.scripts['test:e2e']).toBe('scripts/slot.sh e2e playwright test');
  });
});

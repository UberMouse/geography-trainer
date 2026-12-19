import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
echo "env $3 retries=\${E2E_RETRIES:-} flaky=\${E2E_FLAKY_FILE:+set}" >> "$VERIFY_TEST_LOG.env"
[[ -z "\${FLAKY_LINES:-}" || -z "\${E2E_FLAKY_FILE:-}" ]] || printf '%b' "$FLAKY_LINES" > "$E2E_FLAKY_FILE"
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
  for (const f of [
    join(repo, 'scripts/verify.sh'),
    join(repo, 'scripts/slot.sh'),
    join(dir, 'bin/npm'),
  ])
    chmodSync(f, 0o755);
  writeFileSync(join(dir, 'loadavg'), '0.50 0.40 0.30 1/200 12345\n');
  writeFileSync(join(repo, 'README'), 'a\n');
  sh('git', ['init', '-q', '-b', 'main']);
  sh('git', ['add', '-A']);
  commit('init');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** The environment verify.sh runs in: the fake npm first on the PATH, `env` on top, no inherited run state. */
function verifyEnv(fail: string[], env: Record<string, string>) {
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    VERIFY_TEST_LOG: log,
    FAIL_STEPS: fail.join(' '),
    // A quiet machine unless a test says otherwise, whatever this one's load is.
    VERIFY_LOADAVG_FILE: join(dir, 'loadavg'),
    ...env,
  };
  for (const name of ['VERIFY_IN_SLOT', 'VERIFY_FORCE', 'KX_BUILD_SLOT_HELD', 'E2E_BASE'])
    if (!(name in env)) delete e[name];
  return e;
}

/** The calls the fake npm and slot logged (then clears them). */
function takeCalls() {
  let calls: string[] = [];
  try {
    calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    // no calls made
  }
  rmSync(log, { force: true });
  return calls;
}

/** Runs verify.sh with `args`; returns its exit code, stderr and the calls it made (then clears them). */
function verify(
  args: string[] = [],
  { fail = [], env = {} }: { fail?: string[]; env?: Record<string, string> } = {},
) {
  const r = spawnSync('scripts/verify.sh', args, {
    cwd: repo,
    env: verifyEnv(fail, env),
    encoding: 'utf8',
  });
  return { status: r.status, stderr: r.stderr, calls: takeCalls() };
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
    expect(pkg.scripts['spec:check']).toMatch(
      /^(scripts\/await-setup\.sh )?tsx scripts\/spec-check\/index\.ts$/,
    );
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
    expect(pkg.scripts['test:e2e:changed']).toBe(
      'scripts/slot.sh e2e tsx scripts/e2e-changed/index.ts',
    );
    expect(pkg.scripts['test:e2e']).toBe('scripts/slot.sh e2e playwright test');
  });
});

describe('[TLG-13] [TLG-C02] verify waits for a quieter machine before its e2e step', () => {
  const busy = '12.30 9.00 5.00 3/400 999\n';
  const wait = { VERIFY_LOAD_POLL_S: '1', VERIFY_LOAD_MAX_WAIT_S: '2' };

  it('does not wait when the load is below the limit', () => {
    const r = verify();
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/waiting for load/);
  });

  it('waits, logging the load it read, then runs e2e once the load drops', async () => {
    const file = join(dir, 'loadavg');
    writeFileSync(file, busy);
    const child = spawn('scripts/verify.sh', [], {
      cwd: repo,
      env: verifyEnv([], { VERIFY_LOAD_POLL_S: '1', VERIFY_LOAD_MAX_WAIT_S: '30' }),
    });
    let stderr = '';
    // The load drops when verify says it is waiting, not on a timer, so a slow machine can't miss the wait.
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (/^\[verify\] waiting for load/m.test(stderr))
        writeFileSync(file, '1.00 2.00 3.00 1/1 1\n');
    });
    const status = await new Promise((resolve) => child.on('close', resolve));
    expect(status).toBe(0);
    expect(stderr).toMatch(/^\[verify\] waiting for load \(now 12\.30/m);
    expect(stderr).not.toMatch(/going ahead anyway/);
    expect(npmCalls(takeCalls())).toEqual(CHANGE);
  });

  it('pins the defaults: 10 load, a read every 15 s, going ahead after 900 s', () => {
    const script = readFileSync(VERIFY, 'utf8');
    expect(script).toContain('setting VERIFY_MAX_LOAD 10 ');
    expect(script).toContain('setting VERIFY_LOAD_POLL_S 15 ');
    expect(script).toContain('setting VERIFY_LOAD_MAX_WAIT_S 900 ');
  });

  it('ignores a setting that is not a positive number, logging it, and uses the default', () => {
    const cases = [
      { name: 'VERIFY_LOAD_POLL_S', value: 'abc', fallback: 15 },
      { name: 'VERIFY_LOAD_MAX_WAIT_S', value: '0', fallback: 900 },
      { name: 'VERIFY_MAX_LOAD', value: '-3', fallback: 10 },
    ];
    for (const { name, value, fallback } of cases) {
      forget();
      const r = verify([], { env: { [name]: value } });
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(
        `[verify] ignoring ${name}=${value}: not a positive number; using ${fallback}`,
      );
      expect(npmCalls(r.calls)).toEqual(CHANGE);
    }
  });

  it('goes ahead anyway after the longest wait', () => {
    writeFileSync(join(dir, 'loadavg'), busy);
    const r = verify([], { env: wait });
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/^\[verify\] waiting for load/m);
    expect(r.stderr).toMatch(
      /^\[verify\] load 12\.30 still at or above 10 after 2s; going ahead anyway/m,
    );
    expect(npmCalls(r.calls)).toEqual(CHANGE);
  });

  it('treats a load equal to the limit as busy, and honours VERIFY_MAX_LOAD', () => {
    writeFileSync(join(dir, 'loadavg'), '10.00 1 1 1/1 1\n');
    expect(verify([], { env: wait }).stderr).toMatch(/waiting for load/);
    forget();
    expect(verify([], { env: { ...wait, VERIFY_MAX_LOAD: '11' } }).stderr).not.toMatch(
      /waiting for load/,
    );
  });

  it('runs e2e at once when the load cannot be read', () => {
    const r = verify([], { env: { VERIFY_LOADAVG_FILE: join(dir, 'missing') } });
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/waiting for load/);
    expect(npmCalls(r.calls)).toEqual(CHANGE);
  });

  it('waits after the other steps and before the e2e step only', () => {
    writeFileSync(join(dir, 'loadavg'), busy);
    const { stderr } = verify([], { env: wait });
    const at = (re: RegExp) => stderr.search(re);
    expect(at(/test ok/)).toBeGreaterThan(-1);
    expect(at(/waiting for load/)).toBeGreaterThan(at(/^\[verify\] test ok/m));
    expect(at(/waiting for load/)).toBeLessThan(at(/^\[verify\] test:e2e:changed \.\.\./m));
    expect(stderr.match(/waiting for load/g)?.length).toBeGreaterThan(0);
    expect(at(/waiting for load/)).toBeGreaterThan(at(/^\[verify\] spec:check ok/m));
  });
});

describe('[TLG-15] [TLG-C04] verify retries a failed e2e test once and names it as flaky', () => {
  /** What each npm step saw of the retry settings, as the fake npm logged it (then clears it). */
  const takeEnv = () => {
    const lines = readFileSync(`${log}.env`, 'utf8').trim().split('\n');
    rmSync(`${log}.env`);
    return lines;
  };
  const flaky = { FLAKY_LINES: 'e2e/a.spec.ts:12 group › one\ne2e/b.spec.ts:3 two\n' };

  it('gives the e2e step one retry and a flaky file, and the other steps neither', () => {
    const r = verify();
    expect(r.status).toBe(0);
    expect(takeEnv()).toEqual([
      'env spec:check retries= flaky=',
      'env typecheck retries= flaky=',
      'env lint retries= flaky=',
      'env test retries= flaky=',
      'env test:e2e:changed retries=1 flaky=set',
    ]);
  });

  it('logs the flaky tests in one line after the step, and the run still passes', () => {
    const r = verify([], { env: flaky });
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(
      /^\[verify\] flaky \(passed on retry\): e2e\/a\.spec\.ts:12 group › one; e2e\/b\.spec\.ts:3 two$/m,
    );
    expect(r.stderr.search(/^\[verify\] test:e2e:changed \.\.\./m)).toBeLessThan(
      r.stderr.search(/flaky \(passed/),
    );
    expect(r.stderr.search(/flaky \(passed/)).toBeLessThan(
      r.stderr.search(/^\[verify\] test:e2e:changed ok/m),
    );
  });

  it('logs no flaky line when no test was flaky, whether the file is empty or missing', () => {
    expect(verify().stderr).not.toMatch(/flaky/);
    forget();
    expect(verify([], { env: { FLAKY_LINES: '' } }).stderr).not.toMatch(/flaky/);
  });

  it('logs the flaky tests even when the e2e step fails', () => {
    const r = verify([], { fail: ['test:e2e:changed'], env: flaky });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(
      /^\[verify\] flaky \(passed on retry\): e2e\/a\.spec\.ts:12 group › one; /m,
    );
    expect(r.stderr).toMatch(/^\[verify\] test:e2e:changed FAILED/m);
  });

  it('leaves no temporary file behind', () => {
    const tmp = join(dir, 'tmp');
    mkdirSync(tmp);
    verify([], { env: { ...flaky, TMPDIR: tmp } });
    expect(readdirSync(tmp)).toEqual([]);
  });
});

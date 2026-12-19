import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { e2eConfig } from './e2e-config';
import { e2ePort } from './e2e-port';
import { browserCheck, localBrowsersDir, missingBrowser } from './e2e-preflight';

const json = {
  browsers: [
    { name: 'chromium', revision: '1111' },
    { name: 'chromium-headless-shell', revision: '1259' },
  ],
};

const lists = (seen: string[], entries: string[]) => (dir: string) => {
  seen.push(dir);
  return entries;
};

describe('[TLG-C03] missingBrowser', () => {
  it('returns null when the folder holds the expected build', () => {
    expect(missingBrowser(json, ['ffmpeg-1', 'chromium_headless_shell-1259'])).toBeNull();
  });

  it('names the expected build and the builds the folder has', () => {
    const m = missingBrowser(json, ['chromium_headless_shell-1200', 'chromium-1111']);
    expect(m).toContain('chromium_headless_shell-1259');
    expect(m).toContain('chromium_headless_shell-1200');
    expect(m).toMatch(/Playwright version and the Nix browsers must match/);
  });
});

describe('[TLG-C03] where the browsers folder is', () => {
  it('resolves a relative path against INIT_CWD when npm set it, as Playwright does', () => {
    const seen: string[] = [];
    browserCheck(
      { PLAYWRIGHT_BROWSERS_PATH: 'browsers', INIT_CWD: '/npm/started' },
      () => json,
      lists(seen, ['chromium_headless_shell-1259']),
    );
    expect(seen).toEqual(['/npm/started/browsers']);
  });

  it('reads 0 as .local-browsers beside the installed playwright-core package', () => {
    const dir = localBrowsersDir();
    expect(basename(dir)).toBe('.local-browsers');
    expect(existsSync(`${dirname(dir)}/package.json`)).toBe(true);
    const seen: string[] = [];
    browserCheck(
      { PLAYWRIGHT_BROWSERS_PATH: '0' },
      () => json,
      lists(seen, ['chromium_headless_shell-1259']),
      localBrowsersDir,
    );
    expect(seen).toEqual([dir]);
  });
});

describe('[TLG-14] the e2e run stops early when its browser is missing', () => {
  it('throws the message when PLAYWRIGHT_BROWSERS_PATH holds the wrong build', () => {
    expect(() =>
      browserCheck(
        { PLAYWRIGHT_BROWSERS_PATH: '/nix/x' },
        () => json,
        () => ['chromium_headless_shell-1'],
      ),
    ).toThrow(/chromium_headless_shell-1259/);
  });

  it('passes when the build is there', () => {
    expect(() =>
      browserCheck(
        { PLAYWRIGHT_BROWSERS_PATH: '/nix/x' },
        () => json,
        () => ['chromium_headless_shell-1259'],
      ),
    ).not.toThrow();
  });

  it('throws the message, not the read error, when the folder does not exist', () => {
    const noDir = () => {
      throw Object.assign(new Error("ENOENT: no such file or directory, scandir '/nix/x'"), {
        code: 'ENOENT',
      });
    };
    const check = () => browserCheck({ PLAYWRIGHT_BROWSERS_PATH: '/nix/x' }, () => json, noDir);
    expect(check).toThrow(/chromium_headless_shell-1259/);
    expect(check).not.toThrow(/ENOENT/);
  });

  it('does nothing without PLAYWRIGHT_BROWSERS_PATH', () => {
    const boom = () => {
      throw new Error('should not be read');
    };
    expect(() => browserCheck({}, boom, boom)).not.toThrow();
  });
});

describe('[TLG-14, TLG-C03] the path 0 and relative paths', () => {
  it('looks in playwright-core’s .local-browsers folder for 0', () => {
    const seen: string[] = [];
    expect(() =>
      browserCheck(
        { PLAYWRIGHT_BROWSERS_PATH: '0' },
        () => json,
        lists(seen, ['chromium_headless_shell-1259']),
        () => '/repo/node_modules/playwright-core/.local-browsers',
      ),
    ).not.toThrow();
    expect(seen).toEqual(['/repo/node_modules/playwright-core/.local-browsers']);
  });

  it('names the missing build when that folder lacks it', () => {
    expect(() =>
      browserCheck(
        { PLAYWRIGHT_BROWSERS_PATH: '0' },
        () => json,
        () => [],
        () => '/x/.local-browsers',
      ),
    ).toThrow(/chromium_headless_shell-1259/);
  });

  it('skips the check for 0 when the local folder is unknown', () => {
    const boom = () => {
      throw new Error('should not be read');
    };
    expect(() => browserCheck({ PLAYWRIGHT_BROWSERS_PATH: '0' }, boom, boom)).not.toThrow();
  });

  it('resolves any other value against the working directory', () => {
    const seen: string[] = [];
    browserCheck(
      { PLAYWRIGHT_BROWSERS_PATH: 'browsers' },
      () => json,
      lists(seen, ['chromium_headless_shell-1259']),
      undefined,
      '/work/dir',
    );
    expect(seen).toEqual(['/work/dir/browsers']);
  });
});

describe('[TLG-14, TLG-C03] the unit tests never run the browser check', () => {
  it('builds the e2e config without throwing, whatever the browsers path', () => {
    expect(e2eConfig({ PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/browsers' }).projects).toHaveLength(
      2,
    );
  });
});

describe('[TLG-C01, TLG-C03] the config the unit specs build is the one Playwright runs', () => {
  it('hashes the repo root without a trailing slash into the port', () => {
    const root = dirname(dirname(fileURLToPath(import.meta.url)));
    expect(root.endsWith('/')).toBe(false);
    expect(e2eConfig({}).use?.baseURL).toBe(`http://localhost:${e2ePort(root, {})}`);
  });

  it('has playwright.config.ts run checkInstalledBrowser before it exports e2eConfig', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../playwright.config.ts', import.meta.url)),
      'utf8',
    );
    const check = source.indexOf('checkInstalledBrowser(process.env);');
    expect(check).toBeGreaterThan(-1);
    expect(source.indexOf('export default e2eConfig(process.env)')).toBeGreaterThan(check);
  });
});

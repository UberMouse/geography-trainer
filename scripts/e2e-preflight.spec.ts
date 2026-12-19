import { describe, expect, it, vi } from 'vitest';
import { browserCheck, missingBrowser } from './e2e-preflight';

const json = {
  browsers: [
    { name: 'chromium', revision: '1111' },
    { name: 'chromium-headless-shell', revision: '1259' },
  ],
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

describe('[TLG-14] the e2e run stops early when its browser is missing', () => {
  it('throws the message when PLAYWRIGHT_BROWSERS_PATH holds the wrong build', () => {
    expect(() =>
      browserCheck({ PLAYWRIGHT_BROWSERS_PATH: '/nix/x' }, () => json, () => ['chromium_headless_shell-1']),
    ).toThrow(/chromium_headless_shell-1259/);
  });

  it('passes when the build is there', () => {
    expect(() =>
      browserCheck({ PLAYWRIGHT_BROWSERS_PATH: '/nix/x' }, () => json, () => ['chromium_headless_shell-1259']),
    ).not.toThrow();
  });

  it('throws the message, not the read error, when the folder does not exist', () => {
    const noDir = () => {
      throw Object.assign(new Error("ENOENT: no such file or directory, scandir '/nix/x'"), { code: 'ENOENT' });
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
  const lists = (seen: string[], entries: string[]) => (dir: string) => {
    seen.push(dir);
    return entries;
  };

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
      browserCheck({ PLAYWRIGHT_BROWSERS_PATH: '0' }, () => json, () => [], () => '/x/.local-browsers'),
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

describe('[TLG-14] the unit tests never run the browser check', () => {
  it('loads the Playwright config without throwing under Vitest, whatever the browsers path', async () => {
    vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', '/nonexistent/browsers');
    vi.resetModules();
    try {
      await expect(import('../playwright.config')).resolves.toBeDefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

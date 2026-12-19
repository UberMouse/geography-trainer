import { describe, expect, it } from 'vitest';
import { changedLines, grepFor, selectE2e, type ChangedFile } from './select';

const SPEC = `# Session (SES)

### SES-10 First entry
Up: PRD-01

\`\`\`gherkin
Scenario: one
  When a
  Then b
\`\`\`

### SES-11 Second entry
Up: PRD-01

\`\`\`gherkin
Scenario: two
  When c
  Then d
\`\`\`
`;

const E2E = `import { test } from './test';
test.describe('[EXR-03] area', () => {
  test('[EXR-09] one', async () => {});
});
test('[GLB-01, GLB-C12] two', async () => {});
`;

const edit = (file: string, lines: number[] | 'all', text: string | null = ''): ChangedFile => ({
  file,
  lines,
  text,
});

describe('[TLG-08] verify runs the e2e tests for the change', () => {
  it.each([
    'src/maps/Globe.tsx',
    'src/storage/repo.ts',
    'src/App.tsx',
    'src/main.tsx',
    'index.html',
    'vite.config.ts',
    'playwright.config.ts',
    'scripts/e2e-config.ts',
    'package-lock.json',
    'e2e/sessionHelpers.ts',
    'e2e/fixtures/eox-tile.jpg',
    'src/components/GlobeLayout.module.css',
    'src/data/loaders.ts',
    'src/index.css',
    'public/data/places.json',
    'package.json',
    'tsconfig.app.json',
  ])('a change to shared code (%s) runs the whole suite', (file) => {
    expect(selectE2e([edit('spec/features/session.md', [3], SPEC), edit(file, [1])])).toEqual({
      all: true,
      reason: `shared code changed (${file})`,
    });
  });

  it('a deleted shared file runs the whole suite too', () => {
    expect(selectE2e([edit('src/maps/old.ts', [], null)]).all).toBe(true);
  });

  it('picks the spec entries the changed lines sit in', () => {
    expect(selectE2e([edit('spec/features/session.md', [3], SPEC)])).toEqual({
      all: false,
      ids: ['SES-10'],
    });
    expect(selectE2e([edit('spec/features/session.md', [9, 16], SPEC)])).toEqual({
      all: false,
      ids: ['SES-10', 'SES-11'],
    });
    // A line above the first entry is in none.
    expect(selectE2e([edit('spec/features/session.md', [1], SPEC)])).toEqual({
      all: false,
      ids: [],
    });
  });

  it('picks every entry of a new spec file', () => {
    expect(selectE2e([edit('spec/features/session.md', 'all', SPEC)])).toEqual({
      all: false,
      ids: ['SES-10', 'SES-11'],
    });
  });

  it('picks every ID the tests of an added or edited e2e spec cite, describes included', () => {
    expect(selectE2e([edit('e2e/area.spec.ts', [3], E2E)])).toEqual({
      all: false,
      ids: ['EXR-03', 'EXR-09', 'GLB-01', 'GLB-C12'],
    });
  });

  it('picks nothing beyond @smoke for other changes: docs, deletions', () => {
    expect(selectE2e([edit('docs/notes.md', [1]), edit('e2e/gone.spec.ts', [], null)])).toEqual({
      all: false,
      ids: [],
    });
  });

  it.each(['src/engine/srs.ts', 'src/pages/Session.tsx'])(
    'a change to app code (%s) with no spec edit runs the whole suite',
    (file) => {
      expect(selectE2e([edit('docs/notes.md', [1]), edit(file, [10])])).toEqual({
        all: true,
        reason: `app code changed with no spec edit (${file})`,
      });
      // Even beside an e2e spec edit: the IDs it cites don't cover the app change.
      expect(selectE2e([edit(file, [10]), edit('e2e/area.spec.ts', [3], E2E)]).all).toBe(true);
    },
  );

  it('a change to app code beside spec/README.md (no entries) still runs the whole suite', () => {
    expect(selectE2e([edit('src/pages/Session.tsx', [10]), edit('spec/README.md', [1])])).toEqual({
      all: true,
      reason: 'app code changed with no spec edit (src/pages/Session.tsx)',
    });
  });

  it('a change to only a unit spec does not run the whole suite', () => {
    const unit = edit('src/engine/srs.spec.ts', [1], "it('[SES-10] x', () => {});\n");
    expect(selectE2e([unit])).toEqual({ all: false, ids: [] });
    // Beside app code, the reason names the app file, not the unit spec.
    expect(selectE2e([unit, edit('src/engine/srs.ts', [2])])).toEqual({
      all: true,
      reason: 'app code changed with no spec edit (src/engine/srs.ts)',
    });
  });

  it('a change to app code with a spec edit still selects by ID', () => {
    expect(
      selectE2e([edit('src/pages/Session.tsx', [10]), edit('spec/features/session.md', [3], SPEC)]),
    ).toEqual({ all: false, ids: ['SES-10'] });
  });

  it('a change to only a .spec.tsx unit spec does not run the whole suite', () => {
    const unit = edit('src/pages/PlacementRun.spec.tsx', [1], "it('[PLC-03] x', () => {});\n");
    expect(selectE2e([unit])).toEqual({ all: false, ids: [] });
  });

  it('a change to only an e2e spec still selects by ID', () => {
    expect(selectE2e([edit('e2e/area.spec.ts', [3], E2E)]).all).toBe(false);
  });

  it('greps for @smoke, plus each ID as a whole ID', () => {
    expect(grepFor([])).toBe('@smoke');
    const re = new RegExp(grepFor(['SES-10', 'GLB-C12']));
    expect(re.test('[SES-10] a')).toBe(true);
    expect(re.test('[SES-11, GLB-C12] b')).toBe(true);
    expect(re.test('x @smoke')).toBe(true);
    expect(re.test('[SES-100] c')).toBe(false);
    expect(re.test('[SES-11] d')).toBe(false);
    expect(() => grepFor(['SES-10|.*'])).toThrow(/not an ID/);
  });

  it("reads the new side's added and edited lines from git diff -U0", () => {
    const diff = [
      'diff --git a/f b/f',
      '@@ -3 +3 @@ x',
      '-a',
      '+b',
      '@@ -10,0 +11,2 @@',
      '+c',
      '+d',
      '@@ -20,2 +21,0 @@',
      '-e',
      '-f',
    ].join('\n');
    expect(changedLines(diff)).toEqual([3, 11, 12, 21]);
  });
});

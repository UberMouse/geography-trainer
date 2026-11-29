import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import config from '../playwright.config';

const E2E = fileURLToPath(new URL('../e2e/', import.meta.url));

/** Each Playwright test in `text`: its title's source, its options' source, and its body's. */
function playwrightTests(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: { title: string; options: string; body: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'test') {
      const [title, second, third] = node.arguments;
      const fn = [second, third].find((a) => a && (ts.isArrowFunction(a) || ts.isFunctionExpression(a)));
      if (title && fn) {
        const options = second && second !== fn ? second.getText(source) : '';
        found.push({ title: title.getText(source), options, body: fn.getText(source) });
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('[TLG-10] the e2e tests are spread across workers one by one', () => {
  it('schedules every test on its own, over four workers', () => {
    expect(config.fullyParallel).toBe(true);
    expect(config.workers).toBe(4);
  });
});

describe('[TLG-09] the phone project runs the @mobile tests', () => {
  it('runs every test on desktop, and only @mobile ones on the Pixel 7', () => {
    const projects = config.projects ?? [];
    expect(projects.map((p) => p.name)).toEqual(['desktop', 'mobile']);
    const [desktop, mobile] = projects;
    expect(desktop!.grep).toBeUndefined();
    expect(mobile!.grep).toEqual(/@mobile/);
    expect(mobile!.use?.isMobile).toBe(true);
    expect(mobile!.use?.hasTouch).toBe(true);
    expect(mobile!.use?.deviceScaleFactor).toBe(1);
  });

  it('tags @mobile every test that checks something only on a phone', () => {
    // Skips unless on a phone, or branches on it: `if (isMobile`, `isMobile &&`, `isMobile ?`.
    const PHONE_ONLY = /test\.skip\(\s*!isMobile\b|\bif\s*\(\s*isMobile\b|\bisMobile\s*(&&|\?)/;
    const phoneOnly: string[] = [];
    const untagged: string[] = [];
    for (const name of readdirSync(E2E).filter((f) => f.endsWith('.spec.ts'))) {
      for (const t of playwrightTests(name, readFileSync(join(E2E, name), 'utf8'))) {
        if (!PHONE_ONLY.test(t.body)) continue;
        phoneOnly.push(t.title);
        if (!/'@mobile'/.test(t.options)) untagged.push(`${name}: ${t.title}`);
      }
    }
    expect(phoneOnly.length).toBeGreaterThan(0);
    expect(untagged).toEqual([]);
  });
});

/** What a test tagged @nogl may not do (TLG-11): read or wait for the globe, tap it, check the layout. */
const GLOBE_OR_LAYOUT = [
  'hook.',
  'globeHooked',
  'globeReady',
  'tapGlobe',
  'tapNear',
  'progressShowing',
  'answer(',
  'answerQuestions',
  'answerCurrent',
  'answerToSummary',
  'noHorizontalScroll',
  'scrollWidth',
  'boundingBox',
  'viewportSize',
  'setViewportSize',
];

/** The banned strings (and `'@smoke'`) a test's `{ options, body }` has: empty means @nogl may tag it. */
function noGlViolations(t: { options: string; body: string }) {
  const found = GLOBE_OR_LAYOUT.filter((banned) => t.body.includes(banned));
  if (/'@smoke'/.test(t.options)) found.push('@smoke');
  return found;
}

describe('[TLG-11] only tests that never look at the globe are tagged @nogl', () => {
  it('finds what a @nogl test may not do', () => {
    const [ok] = playwrightTests(
      'ok.spec.ts',
      `test('a form', { tag: '@nogl' }, async ({ page }) => { await page.goto('/settings'); });`,
    );
    const [bad] = playwrightTests(
      'bad.spec.ts',
      `test('taps', { tag: ['@nogl', '@smoke'] }, async ({ page }) => { await globeReady(page); await hook.progress(page); });`,
    );
    expect(noGlViolations(ok!)).toEqual([]);
    expect(noGlViolations(bad!)).toEqual(['hook.', 'globeReady', '@smoke']);
  });

  it('tags @nogl no test that reads the globe, taps it, checks the layout or is @smoke', () => {
    const wrong: string[] = [];
    let tagged = 0;
    for (const name of readdirSync(E2E).filter((f) => f.endsWith('.spec.ts'))) {
      for (const t of playwrightTests(name, readFileSync(join(E2E, name), 'utf8'))) {
        if (!/'@nogl'/.test(t.options)) continue;
        tagged++;
        const found = noGlViolations(t);
        if (found.length) wrong.push(`${name}: ${t.title}: ${found.join(', ')}`);
      }
    }
    expect(tagged).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { e2eConfig } from './e2e-config';

const config = e2eConfig(process.env);

const E2E = fileURLToPath(new URL('../e2e/', import.meta.url));

/**
 * The source of every `test.beforeEach` / `test.beforeAll` hook that runs for `node`: those
 * directly in each enclosing block (a `test.describe` callback) and at the file's top level.
 */
function enclosingHooks(node: ts.Node, source: ts.SourceFile) {
  const hooks: string[] = [];
  for (let up = node.parent; up; up = up.parent) {
    if (!ts.isBlock(up) && !ts.isSourceFile(up)) continue;
    for (const statement of up.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression))
        continue;
      const call = statement.expression;
      if (!/^test\.(beforeEach|beforeAll)$/.test(call.expression.getText(source))) continue;
      hooks.push(
        ...call.arguments
          .filter((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))
          .map((a) => a.getText(source)),
      );
    }
  }
  return hooks;
}

/** Each Playwright test in `text`: its title's source, its options' source, its body's, and its hooks'. */
function playwrightTests(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: { title: string; options: string; body: string; hooks: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'test') {
      const [title, second, third] = node.arguments;
      const fn = [second, third].find(
        (a) => a && (ts.isArrowFunction(a) || ts.isFunctionExpression(a)),
      );
      if (title && fn) {
        const options = second && second !== fn ? second.getText(source) : '';
        found.push({
          title: title.getText(source),
          options,
          body: fn.getText(source),
          hooks: enclosingHooks(node, source).join('\n'),
        });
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
  'scrollTop',
  'scrollHeight',
  'viewport(',
  'tap(page',
  'page.mouse',
  'page.touchscreen',
  'data-ready',
];

/** Whether a test's own options carry the @nogl tag, in any quote style. */
const hasNoGl = (options: string) => /(['"`])@nogl\1/.test(options);

/**
 * The banned strings (and `'@smoke'`) in a test's body and the hooks that run before it, as
 * `{ options, body, hooks }`: empty means @nogl may tag it.
 */
function noGlViolations(t: { options: string; body: string; hooks?: string }) {
  const text = `${t.body}\n${t.hooks ?? ''}`;
  const found = GLOBE_OR_LAYOUT.filter((banned) => text.includes(banned));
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

  it('finds a hook that checks the layout, and a @nogl outside a test own options', () => {
    const hooked = playwrightTests(
      'hooked.spec.ts',
      `test.describe('d', () => {
        test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 390, height: 400 }); });
        test('t', { tag: "@nogl" }, async ({ page }) => { expect(await el.evaluate((e) => e.scrollTop)).toBe(0); });
      });`,
    );
    expect(hooked).toHaveLength(1);
    expect(hasNoGl(hooked[0]!.options)).toBe(true);
    expect(noGlViolations(hooked[0]!)).toEqual(['setViewportSize', 'scrollTop']);

    const strays = (text: string) =>
      (text.match(/@nogl/g) ?? []).length -
      playwrightTests('x.spec.ts', text).filter((t) => hasNoGl(t.options)).length;
    expect(strays(`test('a', { tag: '@nogl' }, async () => {});`)).toBe(0);
    expect(
      strays(`test.describe('d', { tag: '@nogl' }, () => { test('a', async () => {}); });`),
    ).toBe(1);
    expect(strays(`test('a @nogl', async () => {});`)).toBe(1);
  });

  it('tags @nogl no test that reads the globe, taps it, checks the layout or is @smoke', () => {
    const wrong: string[] = [];
    const strays: string[] = [];
    let tagged = 0;
    for (const name of readdirSync(E2E).filter((f) => f.endsWith('.spec.ts'))) {
      const text = readFileSync(join(E2E, name), 'utf8');
      const tests = playwrightTests(name, text);
      // The fixture reads `testInfo.tags`, which a describe's tag or a `@nogl` in a title also sets.
      const outside =
        (text.match(/@nogl/g) ?? []).length - tests.filter((t) => hasNoGl(t.options)).length;
      if (outside !== 0) strays.push(`${name}: ${outside} @nogl outside a test's own options`);
      for (const t of tests) {
        if (!hasNoGl(t.options)) continue;
        tagged++;
        const found = noGlViolations(t);
        if (found.length) wrong.push(`${name}: ${t.title}: ${found.join(', ')}`);
      }
    }
    expect(tagged).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    expect(strays).toEqual([]);
  });
});

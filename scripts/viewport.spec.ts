import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('[EXR-31, GAM-19] the viewport', () => {
  it('resizes the layout, not just the visual viewport, when the on-screen keyboard opens', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const content = /<meta\s+name="viewport"\s+content="([^"]*)"/.exec(html)?.[1] ?? '';
    expect(content.split(/,\s*/)).toContain('interactive-widget=resizes-content');
  });
});

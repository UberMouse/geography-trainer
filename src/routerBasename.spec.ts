import { describe, expect, it } from 'vitest';
import { routerBasename } from './routerBasename';

describe('[GLB-35] the router basename', () => {
  it.each([
    ['/', '/'],
    ['/geography-trainer/', '/geography-trainer'],
  ])('is %s for the base %s', (base, basename) => {
    expect(routerBasename(base)).toBe(basename);
  });
});

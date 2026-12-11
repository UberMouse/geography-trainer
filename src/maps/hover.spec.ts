import { describe, expect, it } from 'vitest';
import { hoverStale, leavesGlobe } from './hover';

describe('[GLB-C11] hoverStale', () => {
  it('stops listening: stale', () => {
    expect(hoverStale({ hovering: true, owner: 'a' }, { hovering: false, owner: 'a' })).toBe(true);
  });

  it('another caller takes the globe with hover still on: stale', () => {
    expect(hoverStale({ hovering: true, owner: 'a' }, { hovering: true, owner: 'b' })).toBe(true);
  });

  it('the same caller with a new mode or markers: not stale', () => {
    expect(hoverStale({ hovering: true, owner: 'a' }, { hovering: true, owner: 'a' })).toBe(false);
  });
});

describe('[GLB-C11] leavesGlobe', () => {
  const inside = {};
  const container = { contains: (n: unknown) => n === inside };
  const target = (x: object) => x as EventTarget;

  it('a mouseout to a name marker inside the canvas container does not leave the globe', () => {
    expect(leavesGlobe(container, target(inside))).toBe(false);
  });

  it('a mouseout to something outside it, or to nothing, does', () => {
    expect(leavesGlobe(container, target({}))).toBe(true);
    expect(leavesGlobe(container, null)).toBe(true);
  });
});

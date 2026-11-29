import { describe, expect, it } from 'vitest';
import { createHold, holdEnds } from './hold';
import type { LngLat } from './geo';

function setup() {
  let timer: (() => void) | null = null;
  const rings: ({ x: number; y: number } | null)[] = [];
  const fired: LngLat[] = [];
  const hold = createHold({
    ms: 600,
    slop: 6,
    schedule: (fn) => {
      timer = fn;
      return () => {
        timer = null;
      };
    },
    ring: (c) => rings.push(c),
    fire: (at) => fired.push(at),
  });
  return { hold, rings, fired, elapse: () => timer?.() };
}

describe('[GLB-41, GLB-C20] hold state machine', () => {
  it('shows the ring at the press and, once the time is up, fires the press point and removes it', () => {
    const { hold, rings, fired, elapse } = setup();
    hold.start(1, 100, 200, [10, 20]);
    expect(rings).toEqual([{ x: 100, y: 200 }]);
    hold.move(1, 104, 203);
    elapse();
    expect(fired).toEqual([[10, 20]]);
    expect(rings.at(-1)).toBeNull();
    hold.up(1);
    expect(fired).toHaveLength(1);
  });

  it('a release before the time cancels: no hold, no ring', () => {
    const { hold, rings, fired, elapse } = setup();
    hold.start(1, 0, 0, [0, 0]);
    hold.up(1);
    elapse();
    expect(fired).toEqual([]);
    expect(rings.at(-1)).toBeNull();
  });

  it('a move further than the slop cancels; one within it does not', () => {
    const a = setup();
    a.hold.start(1, 0, 0, [0, 0]);
    a.hold.move(1, 6, 0);
    a.elapse();
    expect(a.fired).toHaveLength(1);
    const b = setup();
    b.hold.start(1, 0, 0, [0, 0]);
    b.hold.move(1, 4, 5);
    b.elapse();
    expect(b.fired).toEqual([]);
  });

  it('another pointer going down cancels; the held pointer going down again does not', () => {
    const a = setup();
    a.hold.start(1, 0, 0, [0, 0]);
    a.hold.move(2, 500, 500);
    a.hold.up(2);
    a.hold.down(1);
    a.elapse();
    expect(a.fired).toHaveLength(1);
    const b = setup();
    b.hold.start(1, 0, 0, [0, 0]);
    b.hold.down(2);
    b.elapse();
    expect(b.fired).toEqual([]);
    expect(b.rings.at(-1)).toBeNull();
  });

  it('cancel (pointercancel, wheel, a page that stops listening) ends it', () => {
    const { hold, rings, fired, elapse } = setup();
    hold.start(1, 0, 0, [0, 0]);
    hold.cancel();
    elapse();
    expect(fired).toEqual([]);
    expect(rings.at(-1)).toBeNull();
  });
});

describe('[GLB-41] the shown settings end a live hold', () => {
  const mode = { kind: 'bare' };
  const onHold = () => {};

  it('another page or question taking the globe (a new mode object) ends it', () => {
    expect(holdEnds({ mode, onHold }, { mode: { kind: 'bare' }, onHold })).toBe(true);
  });

  it('the page no longer listening for holds ends it', () => {
    expect(holdEnds({ mode, onHold }, { mode, onHold: undefined })).toBe(true);
  });

  it('a new onHold function with the same mode does not; the latest is called', () => {
    expect(holdEnds({ mode, onHold }, { mode, onHold: () => {} })).toBe(false);
    expect(holdEnds({ mode, onHold: undefined }, { mode, onHold })).toBe(false);
  });
});

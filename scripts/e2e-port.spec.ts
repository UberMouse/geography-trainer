import { describe, expect, it } from 'vitest';
import { E2E_PORT_BASE, E2E_PORT_SPAN, e2ePort } from './e2e-port';

describe('[TLG-C01] the e2e port constants', () => {
  it('has the contract values', () => {
    expect(E2E_PORT_BASE).toBe(5200);
    expect(E2E_PORT_SPAN).toBe(800);
  });

  it('hashes with 32-bit FNV-1a over the UTF-8 bytes', () => {
    // FNV-1a32('') = 0x811c9dc5, 'a' = 0xe40c292c.
    expect(e2ePort('', {})).toBe(E2E_PORT_BASE + (0x811c9dc5 % E2E_PORT_SPAN));
    expect(e2ePort('a', {})).toBe(E2E_PORT_BASE + (0xe40c292c % E2E_PORT_SPAN));
    // Non-ASCII goes in as UTF-8 bytes: FNV-1a32('é') over c3 a9.
    let h = 0x811c9dc5;
    for (const b of [0xc3, 0xa9]) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    expect(e2ePort('é', {})).toBe(E2E_PORT_BASE + (h % E2E_PORT_SPAN));
  });
});

describe('[TLG-12] each checkout gets its own e2e port', () => {
  it('gives the same root the same port', () => {
    expect(e2ePort('/a/b', {})).toBe(e2ePort('/a/b', {}));
  });

  it('stays within 5200-5999', () => {
    for (let i = 0; i < 500; i++) {
      const p = e2ePort(`/work/tree-${i}`, {});
      expect(p).toBeGreaterThanOrEqual(5200);
      expect(p).toBeLessThanOrEqual(5999);
    }
  });

  it('gives different roots different ports', () => {
    expect(e2ePort('/work/one', {})).not.toBe(e2ePort('/work/two', {}));
  });

  it('lets E2E_PORT win', () => {
    expect(e2ePort('/work/one', { E2E_PORT: '6123' })).toBe(6123);
  });
});

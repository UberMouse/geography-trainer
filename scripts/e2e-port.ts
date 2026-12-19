// The e2e server's port (TLG-12, TLG-C01): one per checkout, so worktrees can run the suite side
// by side. E2E_PORT wins; else E2E_PORT_BASE plus the checkout's root path hashed (32-bit FNV-1a
// over its UTF-8 bytes) modulo E2E_PORT_SPAN, so 5200-5999, clear of the dev server's 5173.

export const E2E_PORT_BASE = 5200;
export const E2E_PORT_SPAN = 800;

function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function e2ePort(
  root: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): number {
  const fixed = env.E2E_PORT;
  if (fixed) return Number(fixed);
  return E2E_PORT_BASE + (fnv1a32(root) % E2E_PORT_SPAN);
}

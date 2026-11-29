// The coarse backdrop's tiles, kept in the browser's Cache Storage (GLB-C19): a cache-first
// loader for MapLibre's `eox-backdrop` protocol, and a one-time preload of every backdrop tile.
// Only types come from MapLibre, and the browser comes in as `BackdropEnv`, so this runs (and is
// tested) without a browser.
import type { AddProtocolAction } from 'maplibre-gl';
import { BACKDROP_MAXZOOM, BACKDROP_PROTOCOL, EOX_TILES } from './globeLayers';

export const BACKDROP_CACHE = 'eox-s2cloudless-2025-backdrop-v1';
export const PRELOAD_CONCURRENCY = 4;

/** What the cache needs from the browser. */
export interface BackdropEnv {
  fetch(url: string, init: { mode: 'cors'; signal?: AbortSignal }): Promise<Response>;
  /** The browser's Cache Storage; absent where it has none (an insecure origin). */
  caches?: Pick<CacheStorage, 'open'>;
}

export const browserEnv = (): BackdropEnv => ({
  fetch: (url, init) => globalThis.fetch(url, init),
  caches: globalThis.caches,
});

/** The EOX `https` URL of one tile. */
const tileUrl = (z: number, x: number, y: number) =>
  EOX_TILES.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x));

/** Every backdrop tile, zooms 0 to `BACKDROP_MAXZOOM`, as EOX `https` URLs. */
export function backdropTileUrls(): string[] {
  const urls: string[] = [];
  for (let z = 0; z <= BACKDROP_MAXZOOM; z++) {
    const n = 2 ** z;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) urls.push(tileUrl(z, x, y));
  }
  return urls;
}

/** An `eox-backdrop://…` tile URL as the EOX `https` one it stands for. */
export const eoxUrl = (url: string) =>
  url.startsWith(`${BACKDROP_PROTOCOL}://`) ? `https${url.slice(BACKDROP_PROTOCOL.length)}` : url;

/** The cache, or undefined where the browser has none or refuses it. */
async function openCache(env: BackdropEnv): Promise<Cache | undefined> {
  try {
    return await env.caches?.open(BACKDROP_CACHE);
  } catch {
    return undefined;
  }
}

/**
 * One tile's bytes: from the cache when it is there, else fetched, and kept in the cache when
 * the answer is OK. An answer that is not OK is an error and is not kept.
 */
export async function fetchBackdropTile(
  url: string,
  env: BackdropEnv,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const cache = await openCache(env);
  const kept = await cache?.match(url).catch(() => undefined);
  if (kept) return kept.arrayBuffer();
  const response = await env.fetch(url, { mode: 'cors', signal });
  if (!response.ok) throw new Error(`EOX answered ${response.status} for ${url}`);
  // A full quota (or a refused write) only means the tile is not kept.
  if (cache) await cache.put(url, response.clone()).catch(() => {});
  return response.arrayBuffer();
}

/** The `eox-backdrop` protocol's loader, for `maplibregl.addProtocol`. */
export const backdropLoader =
  (env: BackdropEnv = browserEnv()): AddProtocolAction =>
  async (params, abortController) => ({
    data: await fetchBackdropTile(eoxUrl(params.url), env, abortController.signal),
  });

/**
 * Puts every backdrop tile the cache lacks in it, `PRELOAD_CONCURRENCY` at a time. A tile that
 * fails is left for the next visit. Nothing happens without a cache.
 */
export async function preloadBackdrop(
  env: BackdropEnv = browserEnv(),
): Promise<{ fetched: number; failed: number }> {
  const result = { fetched: 0, failed: 0 };
  const cache = await openCache(env);
  if (!cache) return result;
  const kept = new Set((await cache.keys()).map((request) => request.url));
  const missing = backdropTileUrls().filter((url) => !kept.has(url));
  let next = 0;
  const worker = async () => {
    while (next < missing.length) {
      const url = missing[next++]!;
      try {
        await fetchBackdropTile(url, env);
        result.fetched++;
      } catch {
        result.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PRELOAD_CONCURRENCY, missing.length) }, worker));
  return result;
}

/** Whether to preload: not where the browser asks to save data, nor under automation. */
export function shouldPreload(nav: {
  webdriver?: boolean;
  connection?: { saveData?: boolean };
}): boolean {
  return !nav.webdriver && !nav.connection?.saveData;
}

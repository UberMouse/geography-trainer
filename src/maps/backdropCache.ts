// The coarse backdrop's tiles, kept in the browser's Cache Storage (GLB-C19): a cache-first
// loader for MapLibre's `eox-backdrop` protocol, and a one-time preload of every backdrop tile.
// Only types come from MapLibre, and the browser comes in as `BackdropEnv`, so this runs (and is
// tested) without a browser.
import type { AddProtocolAction } from 'maplibre-gl';
import { BACKDROP_MAXZOOM, BACKDROP_PROTOCOL, EOX_TILES } from './globeLayers';

export const BACKDROP_CACHE = 'eox-s2cloudless-2025-backdrop-v1';
/** Every backdrop cache's name starts with this; one that is not `BACKDROP_CACHE` is stale. */
const CACHE_FAMILY = 'eox-s2cloudless-';
export const PRELOAD_CONCURRENCY = 4;

/** What the cache needs from the browser. */
export interface BackdropEnv {
  fetch(url: string, init: { mode: 'cors' }): Promise<Response>;
  /** The browser's Cache Storage; absent where it has none (an insecure origin). */
  caches?: Pick<CacheStorage, 'open' | 'keys' | 'delete'> | undefined;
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

interface Tile {
  bytes: ArrayBuffer;
  /** Settles once the copy is in the cache (or could not be put there). */
  kept: Promise<void>;
  /** Whether it came over the network, not from the cache. */
  fetched: boolean;
}

/** Tiles on their way, so a second ask waits on the first's fetch instead of fetching again. */
const onTheirWay = new Map<string, Promise<Tile>>();

function getTile(url: string, env: BackdropEnv): Promise<Tile> {
  const pending = onTheirWay.get(url);
  if (pending) return pending;
  const tile = (async (): Promise<Tile> => {
    const cache = await openCache(env);
    const hit = await cache?.match(url).catch(() => undefined);
    if (hit) return { bytes: await hit.arrayBuffer(), kept: Promise.resolve(), fetched: false };
    const response = await env.fetch(url, { mode: 'cors' });
    if (!response.ok) throw new Error(`EOX answered ${response.status} for ${url}`);
    // A full quota (or a refused write) only means the tile is not kept.
    const kept = cache ? cache.put(url, response.clone()).catch(() => {}) : Promise.resolve();
    return { bytes: await response.arrayBuffer(), kept, fetched: true };
  })().finally(() => onTheirWay.delete(url));
  onTheirWay.set(url, tile);
  return tile;
}

/** `promise`, or a rejection as soon as `signal` aborts (the promise itself goes on). */
function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/**
 * One tile's bytes: from the cache when it is there, else fetched (once, however many ask) and
 * kept in the cache when the answer is OK. An answer that is not OK is an error and is not
 * kept. `signal` aborts only this wait: the fetch finishes, and the tile is kept.
 */
export async function fetchBackdropTile(
  url: string,
  env: BackdropEnv,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const { bytes } = await untilAborted(getTile(url, env), signal);
  // Each asker gets its own copy: one may hand its buffer on.
  return bytes.slice(0);
}

/** The `eox-backdrop` protocol's loader, for `maplibregl.addProtocol`. */
export const backdropLoader =
  (env: BackdropEnv = browserEnv()): AddProtocolAction =>
  async (params, abortController) => ({
    data: await fetchBackdropTile(eoxUrl(params.url), env, abortController.signal),
  });

/**
 * Puts every backdrop tile the cache lacks in it, `PRELOAD_CONCURRENCY` at a time, each once
 * `idle()` resolves (the globe passes "the map is idle"). A tile that fails is left for the next
 * visit. First deletes older backdrop caches; does nothing where the cache cannot be read.
 */
export async function preloadBackdrop(
  env: BackdropEnv = browserEnv(),
  idle: () => Promise<void> = () => Promise.resolve(),
): Promise<{ fetched: number; failed: number }> {
  const result = { fetched: 0, failed: 0 };
  try {
    if (!env.caches) return result;
    for (const name of await env.caches.keys()) {
      if (name.startsWith(CACHE_FAMILY) && name !== BACKDROP_CACHE) await env.caches.delete(name);
    }
    const cache = await openCache(env);
    if (!cache) return result;
    const kept = new Set((await cache.keys()).map((request) => request.url));
    const missing = backdropTileUrls().filter((url) => !kept.has(url));
    let next = 0;
    const worker = async () => {
      while (next < missing.length) {
        await idle();
        const url = missing[next++];
        if (url === undefined) return;
        try {
          const tile = await getTile(url, env);
          await tile.kept;
          if (tile.fetched) result.fetched++;
        } catch {
          result.failed++;
        }
      }
    };
    const workers = Math.min(PRELOAD_CONCURRENCY, missing.length);
    await Promise.all(Array.from({ length: workers }, worker));
  } catch {
    // The cache could not be read or cleared: no preload this visit.
  }
  return result;
}

/** Whether to preload: not where the browser asks to save data, nor under automation. */
export function shouldPreload(nav: {
  webdriver?: boolean;
  connection?: { saveData?: boolean };
}): boolean {
  return !nav.webdriver && !nav.connection?.saveData;
}

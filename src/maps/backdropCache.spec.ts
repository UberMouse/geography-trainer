import { describe, expect, it } from 'vitest';
import {
  BACKDROP_CACHE,
  backdropLoader,
  backdropTileUrls,
  eoxUrl,
  fetchBackdropTile,
  preloadBackdrop,
  PRELOAD_CONCURRENCY,
  shouldPreload,
  type BackdropEnv,
} from './backdropCache';
import { BACKDROP_PROTOCOL, BACKDROP_TILES, EOX_TILES } from './globeLayers';

const tile = (z: number, x: number, y: number) =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`;

/** Cache Storage in memory: one cache per name. */
function memoryCaches() {
  const stores = new Map<string, Map<string, ArrayBuffer>>();
  const opened: string[] = [];
  const caches = {
    async open(name: string) {
      opened.push(name);
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        async match(url: string) {
          const body = store.get(String(url));
          return body ? new Response(body.slice(0)) : undefined;
        },
        async put(url: string, response: Response) {
          store.set(String(url), await response.arrayBuffer());
        },
        async keys() {
          return [...store.keys()].map((url) => new Request(url));
        },
      } as unknown as Cache;
    },
  };
  return { caches, stores, opened };
}

/** A fetch that answers each URL with its own bytes, or `status` where `fail` says so. */
function fakeFetch(fail: (url: string) => number | undefined = () => undefined) {
  const calls: { url: string; init: { mode: 'cors'; signal?: AbortSignal } }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetch: BackdropEnv['fetch'] = async (url, init) => {
    calls.push({ url, init });
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((done) => setTimeout(done, 0));
    inFlight--;
    const status = fail(url);
    return status ? new Response('no', { status }) : new Response(new TextEncoder().encode(url));
  };
  return { fetch, calls, maxInFlight: () => maxInFlight };
}

const text = (buffer: ArrayBuffer) => new TextDecoder().decode(buffer);

describe('[GLB-C19] the backdrop tile cache', () => {
  it('has the protocol, tile template, cache name and concurrency the spec states', () => {
    expect(BACKDROP_PROTOCOL).toBe('eox-backdrop');
    expect(BACKDROP_TILES).toBe(
      'eox-backdrop://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
    );
    expect(BACKDROP_TILES).toBe(EOX_TILES.replace('https', 'eox-backdrop'));
    expect(BACKDROP_CACHE).toBe('eox-s2cloudless-2025-backdrop-v1');
    expect(PRELOAD_CONCURRENCY).toBe(4);
  });

  it('lists every tile from zoom 0 to 4 once: 341', () => {
    const urls = backdropTileUrls();
    expect(urls).toHaveLength(341);
    expect(new Set(urls).size).toBe(341);
    expect(urls[0]).toBe(tile(0, 0, 0));
    expect(urls).toContain(tile(4, 15, 15));
    expect(urls).toContain(tile(4, 7, 9));
    expect(urls.filter((url) => url.includes('/GoogleMapsCompatible/4/'))).toHaveLength(256);
    expect(urls.some((url) => url.includes('/GoogleMapsCompatible/5/'))).toBe(false);
  });

  it('turns an eox-backdrop URL back into the EOX https one', () => {
    expect(eoxUrl(BACKDROP_TILES.replace('{z}', '4').replace('{y}', '9').replace('{x}', '7'))).toBe(
      tile(4, 7, 9),
    );
    expect(eoxUrl(tile(1, 0, 1))).toBe(tile(1, 0, 1));
  });

  it('fetches a tile it lacks, keeps it, and answers from the cache after that', async () => {
    const { caches, stores, opened } = memoryCaches();
    const net = fakeFetch();
    const env = { fetch: net.fetch, caches };
    const signal = new AbortController().signal;
    expect(text(await fetchBackdropTile(tile(4, 7, 9), env, signal))).toBe(tile(4, 7, 9));
    expect(net.calls).toEqual([{ url: tile(4, 7, 9), init: { mode: 'cors', signal } }]);
    expect(opened.every((name) => name === BACKDROP_CACHE)).toBe(true);
    expect([...stores.get(BACKDROP_CACHE)!.keys()]).toEqual([tile(4, 7, 9)]);
    expect(text(await fetchBackdropTile(tile(4, 7, 9), env))).toBe(tile(4, 7, 9));
    expect(net.calls).toHaveLength(1);
  });

  it('loads eox-backdrop URLs for MapLibre, passing its abort signal on', async () => {
    const { caches } = memoryCaches();
    const net = fakeFetch();
    const abort = new AbortController();
    const url = BACKDROP_TILES.replace('{z}', '2').replace('{y}', '1').replace('{x}', '3');
    const answer = await backdropLoader({ fetch: net.fetch, caches })(
      { url } as Parameters<ReturnType<typeof backdropLoader>>[0],
      abort,
    );
    expect(text(answer.data as ArrayBuffer)).toBe(tile(2, 3, 1));
    expect(net.calls[0]!.init.signal).toBe(abort.signal);
  });

  it('fails on an answer that is not OK, and does not keep it', async () => {
    const { caches, stores } = memoryCaches();
    const env = { fetch: fakeFetch(() => 503).fetch, caches };
    await expect(fetchBackdropTile(tile(3, 1, 1), env)).rejects.toThrow('503');
    expect(stores.get(BACKDROP_CACHE)!.size).toBe(0);
  });

  it('just fetches where the browser has no Cache Storage, or refuses it', async () => {
    for (const caches of [undefined, { open: () => Promise.reject(new Error('denied')) }]) {
      const net = fakeFetch();
      const env = { fetch: net.fetch, caches };
      await fetchBackdropTile(tile(1, 1, 0), env);
      await fetchBackdropTile(tile(1, 1, 0), env);
      expect(net.calls).toHaveLength(2);
    }
  });

  it('preloads every tile it lacks, 4 at a time, and fetches nothing once it has them all', async () => {
    const { caches, stores } = memoryCaches();
    const net = fakeFetch();
    const env = { fetch: net.fetch, caches };
    await fetchBackdropTile(tile(2, 2, 2), env);
    expect(await preloadBackdrop(env)).toEqual({ fetched: 340, failed: 0 });
    expect(net.maxInFlight()).toBe(PRELOAD_CONCURRENCY);
    expect(new Set(stores.get(BACKDROP_CACHE)!.keys())).toEqual(new Set(backdropTileUrls()));
    const before = net.calls.length;
    expect(await preloadBackdrop(env)).toEqual({ fetched: 0, failed: 0 });
    expect(net.calls).toHaveLength(before);
  });

  it('leaves a tile that fails for the next preload, which fetches only that one', async () => {
    const { caches } = memoryCaches();
    let down = true;
    const net = fakeFetch((url) => (down && url === tile(4, 3, 3) ? 500 : undefined));
    const env = { fetch: net.fetch, caches };
    expect(await preloadBackdrop(env)).toEqual({ fetched: 340, failed: 1 });
    down = false;
    expect(await preloadBackdrop(env)).toEqual({ fetched: 1, failed: 0 });
  });

  it('preloads nothing without a cache', async () => {
    const net = fakeFetch();
    expect(await preloadBackdrop({ fetch: net.fetch })).toEqual({ fetched: 0, failed: 0 });
    expect(net.calls).toHaveLength(0);
  });

  it.each([
    [{}, true],
    [{ webdriver: false, connection: { saveData: false } }, true],
    [{ webdriver: true }, false],
    [{ connection: { saveData: true } }, false],
  ])('[GLB-40] preloads for %j: %s', (nav, want) => {
    expect(shouldPreload(nav)).toBe(want);
  });
});

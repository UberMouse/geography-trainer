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

/** Cache Storage in memory: one cache per name. `putGate` holds every write until it resolves. */
function memoryCaches(putGate: Promise<void> = Promise.resolve()) {
  const stores = new Map<string, Map<string, ArrayBuffer>>();
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        async match(url: string) {
          const body = store.get(String(url));
          return body ? new Response(body.slice(0)) : undefined;
        },
        async put(url: string, response: Response) {
          const body = await response.arrayBuffer();
          await putGate;
          store.set(String(url), body);
        },
        async keys() {
          return [...store.keys()].map((url) => new Request(url));
        },
      } as unknown as Cache;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
  return { caches, stores };
}

/** A fetch that answers each URL with its own bytes once `gate` resolves, or `status` on fail. */
function fakeFetch(
  fail: (url: string) => number | undefined = () => undefined,
  gate: () => Promise<void> = () => new Promise((done) => setTimeout(done, 0)),
) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetch: BackdropEnv['fetch'] = async (url, init) => {
    expect(init).toEqual({ mode: 'cors' });
    calls.push(url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await gate();
    inFlight--;
    const status = fail(url);
    return status ? new Response('no', { status }) : new Response(new TextEncoder().encode(url));
  };
  return { fetch, calls, maxInFlight: () => maxInFlight };
}

/** A promise and the function that resolves it. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

const text = (buffer: ArrayBuffer) => new TextDecoder().decode(buffer);
const keptIn = (stores: Map<string, Map<string, ArrayBuffer>>) =>
  new Set(stores.get(BACKDROP_CACHE)?.keys() ?? []);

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
    const { caches, stores } = memoryCaches();
    const net = fakeFetch();
    const env = { fetch: net.fetch, caches };
    expect(text(await fetchBackdropTile(tile(4, 7, 9), env))).toBe(tile(4, 7, 9));
    expect(net.calls).toEqual([tile(4, 7, 9)]);
    await expect.poll(() => keptIn(stores)).toEqual(new Set([tile(4, 7, 9)]));
    expect(text(await fetchBackdropTile(tile(4, 7, 9), env))).toBe(tile(4, 7, 9));
    expect(net.calls).toHaveLength(1);
  });

  it('hands the map the bytes without waiting for the cache to keep them', async () => {
    const write = deferred();
    const { caches, stores } = memoryCaches(write.promise);
    const env = { fetch: fakeFetch().fetch, caches };
    expect(text(await fetchBackdropTile(tile(3, 2, 5), env))).toBe(tile(3, 2, 5));
    expect(keptIn(stores).size).toBe(0);
    write.resolve();
    await expect.poll(() => keptIn(stores)).toEqual(new Set([tile(3, 2, 5)]));
  });

  it('fetches a tile once however many ask for it at the same time, each getting its own copy', async () => {
    const { caches } = memoryCaches();
    const net = fakeFetch();
    const env = { fetch: net.fetch, caches };
    const [a, b] = await Promise.all([
      fetchBackdropTile(tile(4, 1, 2), env),
      fetchBackdropTile(tile(4, 1, 2), env),
    ]);
    expect(net.calls).toEqual([tile(4, 1, 2)]);
    expect(text(a)).toBe(tile(4, 1, 2));
    expect(a).not.toBe(b);
  });

  it('loads eox-backdrop URLs for MapLibre; an abort ends only the wait, and the tile is kept', async () => {
    const { caches, stores } = memoryCaches();
    const answer = deferred();
    const net = fakeFetch(undefined, () => answer.promise);
    const loader = backdropLoader({ fetch: net.fetch, caches });
    type Params = Parameters<typeof loader>[0];
    const url = (z: number, x: number, y: number) =>
      BACKDROP_TILES.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x));
    const abort = new AbortController();
    const aborted = loader({ url: url(2, 3, 1) } as Params, abort);
    abort.abort();
    await expect(aborted).rejects.toBeDefined();
    answer.resolve();
    await expect.poll(() => keptIn(stores)).toEqual(new Set([tile(2, 3, 1)]));
    const again = await loader({ url: url(2, 3, 1) } as Params, new AbortController());
    expect(text(again.data as ArrayBuffer)).toBe(tile(2, 3, 1));
    expect(net.calls).toEqual([tile(2, 3, 1)]);
  });

  it('fails on an answer that is not OK, and does not keep it', async () => {
    const { caches, stores } = memoryCaches();
    const env = { fetch: fakeFetch(() => 503).fetch, caches };
    await expect(fetchBackdropTile(tile(3, 1, 1), env)).rejects.toThrow('503');
    expect(keptIn(stores).size).toBe(0);
  });

  it('just fetches where the browser has no Cache Storage, or refuses it', async () => {
    const refusing = {
      open: () => Promise.reject(new Error('denied')),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(false),
    };
    for (const caches of [undefined, refusing]) {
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
    await expect.poll(() => keptIn(stores).size).toBe(1);
    expect(await preloadBackdrop(env)).toEqual({ fetched: 340, failed: 0 });
    expect(net.maxInFlight()).toBe(PRELOAD_CONCURRENCY);
    expect(keptIn(stores)).toEqual(new Set(backdropTileUrls()));
    const before = net.calls.length;
    expect(await preloadBackdrop(env)).toEqual({ fetched: 0, failed: 0 });
    expect(net.calls).toHaveLength(before);
  });

  it('waits for the map to be idle before each tile', async () => {
    const { caches } = memoryCaches();
    const net = fakeFetch();
    let idleCalls = 0;
    const result = await preloadBackdrop({ fetch: net.fetch, caches }, async () => {
      idleCalls++;
      // Every ask so far was made after an idle.
      expect(net.calls.length).toBeLessThan(idleCalls);
    });
    expect(result).toEqual({ fetched: 341, failed: 0 });
    expect(idleCalls).toBeGreaterThanOrEqual(341);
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

  it('deletes an older backdrop cache, and leaves caches that are not a backdrop alone', async () => {
    const { caches, stores } = memoryCaches();
    await caches.open('eox-s2cloudless-2024-backdrop-v1');
    await caches.open('something-else');
    await preloadBackdrop({ fetch: fakeFetch().fetch, caches });
    expect([...stores.keys()].sort()).toEqual([BACKDROP_CACHE, 'something-else']);
  });

  it('preloads nothing, and does not fail, without a cache or where it cannot be read', async () => {
    const net = fakeFetch();
    expect(await preloadBackdrop({ fetch: net.fetch })).toEqual({ fetched: 0, failed: 0 });
    const unreadable = {
      open: async () => ({ keys: () => Promise.reject(new Error('evicted')) }) as unknown as Cache,
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(false),
    };
    expect(await preloadBackdrop({ fetch: net.fetch, caches: unreadable })).toEqual({
      fetched: 0,
      failed: 0,
    });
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

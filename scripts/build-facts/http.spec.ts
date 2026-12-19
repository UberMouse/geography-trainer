import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FACTS_FETCH_TIMEOUT_MS, USER_AGENT, createHttp } from './http';

let cache: string;
beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'facts-cache-'));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(cache, { recursive: true, force: true });
});

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const png = (bytes: number[]) =>
  new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png' } });

describe('[FCT-C01] requests', () => {
  it('allows 60 s per request and names the build in its User-Agent', () => {
    expect(FACTS_FETCH_TIMEOUT_MS).toBe(60_000);
    expect(USER_AGENT).toBe('geography-trainer-build/1.0 (static site facts build)');
  });

  it('sends the User-Agent on every request, and POSTs a form for a query', async () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response('{"ok":1}')),
    );
    vi.stubGlobal('fetch', fetch);
    const http = createHttp(cache);
    await http.postForm('https://q.test/sparql', { query: 'SELECT 1' }, 'application/x-test');
    await http.getJson('https://api.test/list');
    const [post, get] = fetch.mock.calls.map(([, init]) => init);
    expect(post!.method).toBe('POST');
    expect(post!.body).toBe('query=SELECT+1');
    expect(post!.headers).toMatchObject({ 'User-Agent': USER_AGENT, Accept: 'application/x-test' });
    expect(get!.headers).toMatchObject({ 'User-Agent': USER_AGENT });
  });

  it('runs requests one at a time, never in parallel', async () => {
    let open = 0;
    let most = 0;
    vi.stubGlobal('fetch', async () => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      return new Response('{}');
    });
    const http = createHttp(cache);
    await Promise.all([1, 2, 3].map((n) => http.getJson(`https://api.test/${n}`)));
    expect(most).toBe(1);
  });

  it('keeps a download in the cache by its URL’s SHA-256 and reuses it on a rerun', async () => {
    const url = 'https://commons.test/flag.png';
    const fetch = vi.fn(() => Promise.resolve(png(PNG)));
    vi.stubGlobal('fetch', fetch);
    expect([...(await createHttp(cache).getCached(url, 'image/png'))]).toEqual(PNG);
    const name = createHash('sha256').update(url).digest('hex');
    expect(await readdir(cache)).toEqual([name]);
    expect([...(await readFile(join(cache, name)))]).toEqual(PNG);

    expect([...(await createHttp(cache).getCached(url, 'image/png'))]).toEqual(PNG);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('refetches a cached flag that does not start with the PNG signature', async () => {
    const url = 'https://commons.test/flag.png';
    const name = createHash('sha256').update(url).digest('hex');
    await writeFile(join(cache, name), '<html>');
    const fetch = vi.fn(() => Promise.resolve(png(PNG)));
    vi.stubGlobal('fetch', fetch);
    expect([...(await createHttp(cache).getCached(url, 'image/png'))]).toEqual(PNG);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect([...(await readFile(join(cache, name)))]).toEqual(PNG);
  });

  it('never caches a query', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetch);
    const http = createHttp(cache);
    await http.postForm('https://q.test/sparql', { query: 'q' }, 'application/json');
    await http.postForm('https://q.test/sparql', { query: 'q' }, 'application/json');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readdir(cache)).toEqual([]);
  });
});

describe('[FCT-15] a failed or stalled download fails the build', () => {
  it('fails naming the URL and the status on an HTTP error', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 503 })));
    await expect(createHttp(cache).getJson('https://api.test/list')).rejects.toThrow(
      'fetching https://api.test/list: HTTP 503',
    );
  });

  it('fails naming the URL and the limit when no complete response comes in time', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    );
    await expect(
      createHttp(cache).postForm('https://q.test/sparql', { query: 'q' }, 'application/json'),
    ).rejects.toThrow('fetching https://q.test/sparql: no complete response within 60 s');
  });

  it('[FCT-C05] fails on a 2xx flag answer that is not a PNG, and caches nothing', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('<html>', { headers: { 'Content-Type': 'text/html' } })),
    );
    await expect(
      createHttp(cache).getCached('https://commons.test/flag.png', 'image/png'),
    ).rejects.toThrow(
      'fetching https://commons.test/flag.png: Content-Type text/html, not image/png',
    );
    expect(await readdir(cache).catch(() => [])).toEqual([]);
  });

  it('goes on with the next request after one fails', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(new Response('{"n":2}'));
    vi.stubGlobal('fetch', fetch);
    const http = createHttp(cache);
    const [first, second] = await Promise.allSettled([
      http.getJson('https://api.test/1'),
      http.getJson('https://api.test/2'),
    ]);
    expect(first.status).toBe('rejected');
    expect(second).toEqual({ status: 'fulfilled', value: { n: 2 } });
  });
});

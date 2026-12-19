import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FACTS_FETCH_TIMEOUT_MS,
  MAX_RETRIES,
  USER_AGENT,
  WIKIMEDIA_HOSTS,
  WIKIMEDIA_PAUSE_MS,
  createHttp,
  retryAfterSeconds,
} from './http';
import { isPng } from './flags';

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

  it('refetches a saved file the validity callback rejects', async () => {
    const url = 'https://commons.test/flag.png';
    const name = createHash('sha256').update(url).digest('hex');
    await writeFile(join(cache, name), '<html>');
    const fetch = vi.fn(() => Promise.resolve(png(PNG)));
    vi.stubGlobal('fetch', fetch);
    expect([...(await createHttp(cache).getCached(url, 'image/png', isPng))]).toEqual(PNG);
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
  it('fails naming the URL and the status on an HTTP error, without retrying it', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('', { status: 404 })));
    vi.stubGlobal('fetch', fetch);
    await expect(createHttp(cache).getJson('https://api.test/list')).rejects.toThrow(
      'fetching https://api.test/list: HTTP 404',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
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

/** A clock that only moves when the code sleeps or a fake request takes time. */
function fakeClock() {
  const clock = { t: 0, sleeps: [] as number[] };
  return {
    clock,
    options: {
      now: () => clock.t,
      sleep: (ms: number) => {
        clock.sleeps.push(ms);
        clock.t += ms;
        return Promise.resolve();
      },
    },
  };
}

/** A fetch whose answers take `ms` each, recording when each request starts. */
function timedFetch(clock: { t: number }, answer: (url: string) => Response, ms = 100) {
  const starts: Array<[string, number]> = [];
  const fetch = vi.fn((url: string) => {
    starts.push([new URL(url).hostname, clock.t]);
    clock.t += ms;
    return Promise.resolve(answer(url));
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, starts };
}

/** A PNG for a `.png` URL, else a JSON answer. */
const byKind = (url: string) => (url.endsWith('.png') ? png(PNG) : new Response('{}'));
const slowDown = (status: number, retryAfter?: string) =>
  new Response('', {
    status,
    headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter },
  });

describe('[FCT-15, FCT-C01] the build paces its requests', () => {
  it('pauses 500 ms after a request to any Wikimedia host before the next one to any of them', async () => {
    expect(WIKIMEDIA_PAUSE_MS).toBe(500);
    expect(WIKIMEDIA_HOSTS).toEqual([
      'query.wikidata.org',
      'commons.wikimedia.org',
      'thumb.wikimedia.org',
      'upload.wikimedia.org',
    ]);
    const { clock, options } = fakeClock();
    const { starts } = timedFetch(clock, byKind);
    const http = createHttp(cache, options);
    await http.postForm('https://query.wikidata.org/sparql', { query: 'q' }, 'application/json');
    await http.getJson('https://commons.wikimedia.org/w/api.php');
    await http.getCached('https://upload.wikimedia.org/a.png', 'image/png');
    await http.getCached('https://thumb.wikimedia.org/b.png', 'image/png');
    expect(starts).toEqual([
      ['query.wikidata.org', 0],
      ['commons.wikimedia.org', 600],
      ['upload.wikimedia.org', 1200],
      ['thumb.wikimedia.org', 1800],
    ]);
    expect(clock.sleeps).toEqual([500, 500, 500]);
  });

  it('does not pace GitHub, counts its time towards the pause, and takes a cache hit as no request', async () => {
    const { clock, options } = fakeClock();
    const { starts } = timedFetch(clock, byKind);
    const cached = 'https://upload.wikimedia.org/cached.png';
    await writeFile(
      join(cache, createHash('sha256').update(cached).digest('hex')),
      Buffer.from(PNG),
    );
    const http = createHttp(cache, options);
    await http.getJson('https://commons.wikimedia.org/w/api.php');
    await http.getJson('https://api.github.com/tree');
    await http.getCached('https://raw.githubusercontent.com/f.json');
    await http.getCached(cached, 'image/png');
    await http.getJson('https://commons.wikimedia.org/w/api.php?2');
    expect(starts).toEqual([
      ['commons.wikimedia.org', 0],
      ['api.github.com', 100],
      ['raw.githubusercontent.com', 200],
      ['commons.wikimedia.org', 600],
    ]);
    expect(clock.sleeps).toEqual([300]);
  });
});

describe('[FCT-15, FCT-C01] a source that asks the build to slow down', () => {
  it('waits the Retry-After seconds, a whole number at most 300, else 30', () => {
    expect(retryAfterSeconds('7')).toBe(7);
    expect(retryAfterSeconds(' 0 ')).toBe(0);
    expect(retryAfterSeconds('300')).toBe(300);
    expect(retryAfterSeconds('301')).toBe(300);
    for (const other of [null, '', '1.5', '-1', 'soon', 'Wed, 21 Oct 2026 07:28:00 GMT']) {
      expect(retryAfterSeconds(other), String(other)).toBe(30);
    }
  });

  it('retries a 429 after its Retry-After, then takes the answer', async () => {
    const { clock, options } = fakeClock();
    const answers = [slowDown(429, '7'), new Response('{"n":1}')];
    const { starts } = timedFetch(clock, () => answers.shift()!);
    const http = createHttp(cache, options);
    expect(await http.getJson('https://commons.wikimedia.org/w/api.php')).toEqual({ n: 1 });
    expect(clock.sleeps).toEqual([7000]);
    expect(starts).toEqual([
      ['commons.wikimedia.org', 0],
      ['commons.wikimedia.org', 7100],
    ]);
  });

  it('keeps the pause after a slow-down answer whose Retry-After is shorter', async () => {
    const { clock, options } = fakeClock();
    const answers = [slowDown(503, '0'), png(PNG)];
    timedFetch(clock, () => answers.shift()!);
    await createHttp(cache, options).getCached('https://upload.wikimedia.org/a.png', 'image/png');
    expect(clock.sleeps).toEqual([0, 500]);
  });

  it('re-sends a Wikidata query after a 503, waiting 30 s when Retry-After is not a whole number, and at most 300 s', async () => {
    const { clock, options } = fakeClock();
    const answers = [slowDown(503, 'soon'), slowDown(429, '3600'), new Response('{"ok":1}')];
    const { fetch } = timedFetch(clock, () => answers.shift()!);
    const http = createHttp(cache, options);
    await http.postForm(
      'https://query.wikidata.org/sparql',
      { query: 'SELECT 1' },
      'application/json',
    );
    expect(clock.sleeps).toEqual([30_000, 300_000]);
    const inits = fetch.mock.calls.map((call) => (call as unknown as [string, RequestInit])[1]);
    expect(inits.map((init) => [init.method, init.body])).toEqual(
      Array(3).fill(['POST', 'query=SELECT+1']),
    );
  });

  it('retries a URL at most 5 times, then fails naming it, and goes on with the next request', async () => {
    expect(MAX_RETRIES).toBe(5);
    const { clock, options } = fakeClock();
    const { fetch } = timedFetch(clock, () => slowDown(429));
    const http = createHttp(cache, options);
    const url = 'https://thumb.wikimedia.org/a.png';
    await expect(http.getCached(url, 'image/png')).rejects.toThrow(`fetching ${url}: HTTP 429`);
    expect(fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
    expect(clock.sleeps).toEqual(Array(MAX_RETRIES).fill(30_000));
    expect(await readdir(cache).catch(() => [])).toEqual([]);

    // The next URL gets its own retries.
    fetch.mockClear();
    await expect(http.getJson('https://api.github.com/x')).rejects.toThrow('HTTP 429');
    expect(fetch).toHaveBeenCalledTimes(1 + MAX_RETRIES);
  });
});

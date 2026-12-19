// Requests for the facts build: one at a time, each within a time limit, paced towards Wikimedia,
// retried when a source asks the build to slow down, with a download cache.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleepFor } from 'node:timers/promises';
import { HttpStatusError, fetchWithin } from '../build-data/http';

export const FACTS_FETCH_TIMEOUT_MS = 60_000;
export const USER_AGENT = 'geography-trainer-build/1.0 (static site facts build)';
export const WIKIMEDIA_HOSTS: readonly string[] = [
  'query.wikidata.org',
  'commons.wikimedia.org',
  'thumb.wikimedia.org',
  'upload.wikimedia.org',
];
export const WIKIMEDIA_PAUSE_MS = 500;
export const MAX_RETRIES = 5;
export const RETRY_STATUSES: readonly number[] = [429, 503];
export const DEFAULT_RETRY_AFTER_S = 30;
export const MAX_RETRY_AFTER_S = 300;

export interface FactsHttp {
  /** POSTs `form` to `url` and parses the JSON answer. Never cached. */
  postForm(url: string, form: Record<string, string>, accept: string): Promise<unknown>;
  /** GETs `url` and parses the JSON answer. Never cached. */
  getJson(url: string): Promise<unknown>;
  /**
   * GETs `url`'s body, from `<cacheDir>/<SHA-256 of url>` when an earlier run saved it (for
   * `image/png`, only a saved file that starts with the PNG signature). With `contentType`, a
   * fresh answer of another type fails as an HTTP error does.
   */
  getCached(url: string, contentType?: string): Promise<Buffer>;
}

export interface HttpOptions {
  timeoutMs?: number;
  /** Milliseconds on a monotonic clock. */
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (body: Buffer) => body.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

/** The seconds a `Retry-After` header asks for: a whole number, at most the cap; else the default. */
export function retryAfterSeconds(header: string | null): number {
  const value = header?.trim() ?? '';
  return /^\d+$/.test(value) ? Math.min(Number(value), MAX_RETRY_AFTER_S) : DEFAULT_RETRY_AFTER_S;
}

/** A `FactsHttp` whose requests run one at a time, in the order they are made. */
export function createHttp(
  cacheDir: string,
  {
    timeoutMs = FACTS_FETCH_TIMEOUT_MS,
    now = () => performance.now(),
    sleep = (ms) => sleepFor(ms),
  }: HttpOptions = {},
): FactsHttp {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const headers = (accept: string) => ({ 'User-Agent': USER_AGENT, Accept: accept });

  /** When the last request to a Wikimedia host ended; `null` before the first. */
  let wikimediaEnded: number | null = null;
  /** One request: paced when it goes to Wikimedia, retried on a slow-down answer. */
  const request = async <T>(
    url: string,
    read: (response: Response) => Promise<T>,
    init: RequestInit,
  ): Promise<T> => {
    const paced = WIKIMEDIA_HOSTS.includes(new URL(url).hostname);
    for (let retry = 0; ; retry++) {
      if (paced && wikimediaEnded !== null) {
        const wait = wikimediaEnded + WIKIMEDIA_PAUSE_MS - now();
        if (wait > 0) await sleep(wait);
      }
      try {
        return await fetchWithin(url, timeoutMs, read, init).finally(() => {
          if (paced) wikimediaEnded = now();
        });
      } catch (error) {
        const slowDown =
          error instanceof HttpStatusError && RETRY_STATUSES.includes(error.response.status);
        if (!slowDown || retry === MAX_RETRIES) throw error;
        await error.response.body?.cancel().catch(() => undefined);
        await sleep(retryAfterSeconds(error.response.headers.get('retry-after')) * 1000);
      }
    }
  };

  return {
    postForm: (url, form, accept) =>
      serial(() =>
        request(url, (r) => r.json(), {
          method: 'POST',
          headers: { ...headers(accept), 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(form).toString(),
        }),
      ),
    getJson: (url) =>
      serial(() => request(url, (r) => r.json(), { headers: headers('application/json') })),
    getCached: (url, contentType) =>
      serial(async () => {
        const path = join(cacheDir, createHash('sha256').update(url).digest('hex'));
        const cached = await readFile(path).catch(() => null);
        if (cached && (contentType !== 'image/png' || isPng(cached))) return cached;
        const body = await request(
          url,
          async (r) => {
            const type = (r.headers.get('content-type') ?? '').split(';')[0]!.trim();
            if (contentType && type !== contentType) {
              throw new Error(
                `fetching ${url}: Content-Type ${type || 'missing'}, not ${contentType}`,
              );
            }
            return Buffer.from(await r.arrayBuffer());
          },
          { headers: headers(contentType ?? '*/*') },
        );
        await mkdir(cacheDir, { recursive: true });
        await writeFile(`${path}.part`, body);
        await rename(`${path}.part`, path);
        return body;
      }),
  };
}

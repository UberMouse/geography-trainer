// Requests for the facts build: one at a time, each within a time limit, with a download cache.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchWithin } from '../build-data/http';

export const FACTS_FETCH_TIMEOUT_MS = 60_000;
export const USER_AGENT = 'geography-trainer-build/1.0 (static site facts build)';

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

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (body: Buffer) => body.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

/** A `FactsHttp` whose requests run one at a time, in the order they are made. */
export function createHttp(cacheDir: string, timeoutMs = FACTS_FETCH_TIMEOUT_MS): FactsHttp {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const headers = (accept: string) => ({ 'User-Agent': USER_AGENT, Accept: accept });

  return {
    postForm: (url, form, accept) =>
      serial(() =>
        fetchWithin(url, timeoutMs, (r) => r.json(), {
          method: 'POST',
          headers: { ...headers(accept), 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(form).toString(),
        }),
      ),
    getJson: (url) =>
      serial(() =>
        fetchWithin(url, timeoutMs, (r) => r.json(), {
          headers: headers('application/json'),
        }),
      ),
    getCached: (url, contentType) =>
      serial(async () => {
        const path = join(cacheDir, createHash('sha256').update(url).digest('hex'));
        const cached = await readFile(path).catch(() => null);
        if (cached && (contentType !== 'image/png' || isPng(cached))) return cached;
        const body = await fetchWithin(
          url,
          timeoutMs,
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

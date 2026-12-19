// fetch with a deadline, so a stalled connection fails the build instead of hanging it.

/** A non-2xx answer; `response` is kept so a caller can read its status and headers. */
export class HttpStatusError extends Error {
  constructor(
    url: string,
    readonly response: Response,
  ) {
    super(`fetching ${url}: HTTP ${response.status}`);
  }
}

/**
 * Fetches `url` (with `init`, if given) and reads its body with `read`, all within `timeoutMs`;
 * fails on a non-2xx with an `HttpStatusError`.
 */
export async function fetchWithin<T>(
  url: string,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
  init: RequestInit = {},
): Promise<T> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new HttpStatusError(url, response);
    return await read(response);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error(`fetching ${url}: no complete response within ${timeoutMs / 1000} s`);
    }
    throw error;
  }
}

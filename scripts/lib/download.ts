// A download kept on disk: read when an earlier run saved it, else fetched and saved.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * The bytes at `path` when the file exists and `isValid` accepts them; otherwise what `download`
 * returns, written to `<path>.part` and renamed into place (so a stopped run leaves no half file).
 */
export async function cachedDownload(
  path: string,
  download: () => Promise<Uint8Array>,
  isValid: (body: Buffer) => boolean = () => true,
): Promise<Buffer> {
  const cached = await readFile(path).catch(() => null);
  if (cached && isValid(cached)) return cached;
  const body = Buffer.from(await download());
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.part`, body);
  await rename(`${path}.part`, path);
  return body;
}

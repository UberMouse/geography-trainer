import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedDownload } from './download';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cached-download-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('[DAT-C01, FCT-C01] cachedDownload', () => {
  it('downloads once, saves the file under its path, and reads it on the next call', async () => {
    const path = join(dir, 'a', 'b.bin');
    const download = vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3])));
    expect([...(await cachedDownload(path, download))]).toEqual([1, 2, 3]);
    expect([...(await cachedDownload(path, download))]).toEqual([1, 2, 3]);
    expect(download).toHaveBeenCalledTimes(1);
    expect(await readdir(join(dir, 'a'))).toEqual(['b.bin']);
  });

  it('downloads again when the saved file is not valid, and replaces it', async () => {
    const path = join(dir, 'c.bin');
    await writeFile(path, 'old');
    const body = await cachedDownload(
      path,
      () => Promise.resolve(new Uint8Array([9])),
      (saved) => saved.toString() !== 'old',
    );
    expect([...body]).toEqual([9]);
    expect([...(await readFile(path))]).toEqual([9]);
  });

  it('saves nothing when the download fails', async () => {
    const path = join(dir, 'd.bin');
    await expect(cachedDownload(path, () => Promise.reject(new Error('down')))).rejects.toThrow(
      'down',
    );
    expect(await readdir(dir)).toEqual([]);
  });
});

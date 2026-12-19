// Replaces a generated directory only with files that validate: staging, validation, then a swap.
import { rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Writes the files with `write` into `<stagingParent>/<prefix>-tmp-<pid>`, runs `validate` on it,
 * and only when it reports no problems swaps it in for `dir`. `stagingParent` must be on the same
 * filesystem as `dir` (so `rename` works) and outside anything served or built from it (not
 * under `public/`). On problems or an error `dir` is left as it was, and no temporary directory
 * is left behind, except when the swap fails and putting the old `dir` back fails too: then the
 * old files stay in `<stagingParent>/<prefix>-old-<pid>` and the error names it.
 */
export async function publishDir(
  dir: string,
  stagingParent: string,
  prefix: string,
  write: (dir: string) => Promise<void>,
  validate: (dir: string) => Promise<string[]>,
): Promise<string[]> {
  const staged = join(stagingParent, `${prefix}-tmp-${process.pid}`);
  const previous = join(stagingParent, `${prefix}-old-${process.pid}`);
  let keepPrevious = false;
  try {
    await write(staged);
    const problems = await validate(staged);
    if (problems.length > 0) return problems;
    const hadPrevious = await stat(dir).then(
      () => true,
      () => false,
    );
    if (hadPrevious) await rename(dir, previous);
    try {
      await rename(staged, dir);
    } catch (error) {
      if (hadPrevious) {
        try {
          await rename(previous, dir);
        } catch (restoreError) {
          keepPrevious = true;
          throw new Error(
            `replacing ${dir} failed (${String(error)}), and so did restoring it (${String(restoreError)}): the previous data is in ${previous}`,
          );
        }
      }
      throw error;
    }
    return [];
  } finally {
    await rm(staged, { recursive: true, force: true });
    if (!keepPrevious) await rm(previous, { recursive: true, force: true });
  }
}

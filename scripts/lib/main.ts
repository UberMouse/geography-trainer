// The entry boilerplate of a build script: run it, exit with its code, report a failure.

/** Runs `main`, then exits with the code it returns; a thrown error prints its message and exits 1. */
export function runMain(main: () => Promise<number>): void {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}

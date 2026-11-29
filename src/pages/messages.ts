/** The text of a thrown value: an `Error`'s message, else the value as a string. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The failure line of a page whose map data or saved progress did not load. */
export const WORLD_LOAD_FAILURE = 'Could not load the map data or your saved progress:';

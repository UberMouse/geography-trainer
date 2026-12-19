/** The text of a thrown value: an `Error`'s message, else the value as a string. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The failure line of a page whose map data or saved progress did not load. */
export const WORLD_LOAD_FAILURE = 'Could not load the map data or your saved progress:';

/** The session summary's score heading, shown when a run ends. */
export const sessionDoneText = (correct: number, graded: number): string =>
  `Session done: ${correct} of ${graded} right`;

/** The summary's closing line: the day's new questions are used up. */
export const EVERYTHING_TODAY_TEXT = 'That is everything for today.';

/** What an unknown Progress address says. */
export const NOT_FOUND_TEXT = 'There is nothing to show at this address.';

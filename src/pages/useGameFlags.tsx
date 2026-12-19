import { useState } from 'react';
import type { Curriculum } from '../engine/curriculum';
import type { ItemProgress } from '../engine/srs';
import type { ExerciseResult } from '../exercises/types';
import { progressStore } from '../storage/progressStore';
import FlagControl from './FlagControl';
import { flagEntry, flagStatus, type FlagKind } from './playView';

/** What a flag records of the round it is for: its time and, for a tap, its distance and score. */
type Round = Pick<ExerciseResult, 'timeMs' | 'km' | 'maptapScore'>;

/**
 * A game's flags (GAM-08): the learner's progress as it was when the game loaded, which a flag
 * updates, and `flagControl(itemId, result)`, the control for one item. A flag records the answer
 * `result` (a game with no tap passes none, a zero-time answer), saves it, and dispatches `flagged`.
 * `names` are display names, for a locked item's reason.
 */
export function useGameFlags({
  progress: initial,
  curriculum,
  names,
  flagged,
  dispatch,
}: {
  progress: Record<string, ItemProgress>;
  curriculum: Curriculum;
  names: ReadonlyMap<string, string>;
  flagged: Readonly<Record<string, FlagKind>>;
  dispatch: (action: { type: 'flagged'; itemId: string; kind: FlagKind }) => void;
}) {
  const [progress, setProgress] = useState(initial);
  const flag = (itemId: string, result: Round, kind: FlagKind) => {
    const now = new Date();
    const { after, entry } = flagEntry(
      progress[itemId],
      itemId,
      result,
      now,
      -now.getTimezoneOffset(),
    );
    progressStore.answers.push(entry);
    setProgress({ ...progress, [itemId]: after });
    dispatch({ type: 'flagged', itemId, kind });
  };
  return (itemId: string, result: Round = { timeMs: 0 }) => (
    <FlagControl
      status={flagStatus(curriculum, progress, itemId, names)}
      flagged={flagged[itemId]}
      onFlag={(kind) => flag(itemId, result, kind)}
    />
  );
}

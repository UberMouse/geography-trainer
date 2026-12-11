import { useEffect, useMemo } from 'react';
import type { CountryFeature } from '../data/loaders';
import type { Rung } from '../engine/srs';
import type { LngLat } from '../maps/geo';
import { moveCamera, useGlobe } from '../maps/globeContext';
import {
  answeredMode,
  questionCamera,
  questionMarkers,
  questionReveal,
  revealCamera,
} from './questionGlobe';
import { flyWhenSettled } from './flyWhenSettled';
import type { ExerciseItem } from './types';
import { useAfterPress } from './useAfterPress';

/**
 * One question on the shared globe: its mode, the reveal and the target's name once answered. The camera moves when the question starts and, after a tap's answer, to
 * frame the held point and the answer (see `questionGlobe.ts`). `onTap` and `onHold` are handed to
 * the globe until the question is answered; after that taps and holds are ignored.
 */
export function useQuestionGlobe({
  item,
  rung,
  opening,
  held = null,
  answered,
  revealCountries,
  onTap,
  onHold,
}: {
  item: ExerciseItem;
  rung: Rung;
  opening?: boolean | undefined;
  /** The point the answering hold was on (L2, L3). */
  held?: LngLat | null | undefined;
  answered: boolean;
  /** Their borders replace the question's mode once answered (EXR-C03). */
  revealCountries?: CountryFeature[] | undefined;
  onTap?: ((at: LngLat) => void) | undefined;
  onHold?: ((at: LngLat) => void) | undefined;
}) {
  const mode = answeredMode(item, rung, answered, revealCountries);
  // A tap question reveals the held point, which no longer changes once answered.
  const reveal = useMemo(
    () => (answered ? questionReveal(item, held ?? undefined) : null),
    [answered, item, held],
  );
  const markers = useMemo(() => questionMarkers(item, answered), [item, answered]);
  const camera = useGlobe({
    mode,
    reveal,
    markers,
    onTap: answered ? undefined : onTap,
    onHold: answered ? undefined : onHold,
  });

  // A question is mounted for its item and rung (see `Exercise`), so this runs as it starts.
  useEffect(() => {
    moveCamera(camera, questionCamera(item, rung, opening));
  }, [camera, item, rung, opening]);

  const { afterPress, pressed } = useAfterPress();
  const tap = reveal?.tap?.at;
  useEffect(() => {
    if (!tap) return undefined;
    return flyWhenSettled({
      afterPress,
      whenStill: camera.whenStill,
      pressed,
      fly: () => moveCamera(camera, revealCamera(item, tap)),
    });
  }, [afterPress, pressed, camera, item, tap]);
}

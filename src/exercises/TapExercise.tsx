import { Stack, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import type { LngLat } from '../maps/geo';
import { HOLD_HINT } from './holdHint';
import { tapCountryText, tapResult } from './result';
import Reveal from './Reveal';
import type { ExerciseViewProps } from './Exercise';
import { useQuestion } from './useQuestion';
import { useQuestionGlobe } from './useQuestionGlobe';

/**
 * L2 and L3: name → press and hold on the globe, with borders (L2) or bare (L3). A hold grades
 * the point; a short tap only shows `HOLD_HINT`. After the answer the globe reveals the target
 * and taps and holds are ignored.
 */
export default function TapExercise({
  item,
  rung,
  onAnswer,
  onNext,
  opening,
  note,
  verdict,
  revealCountries,
}: ExerciseViewProps & { rung: 2 | 3 }) {
  const [held, setHeld] = useState<LngLat | null>(null);
  const [hinted, setHinted] = useState(false);
  const { result, answer } = useQuestion(onAnswer);
  const tapCountry = useMemo(
    () => (revealCountries && held ? tapCountryText(revealCountries, held) : undefined),
    [revealCountries, held],
  );
  useQuestionGlobe({
    item,
    rung,
    opening,
    held,
    answered: result !== null,
    revealCountries,
    onTap: () => setHinted(true),
    onHold: (at) => {
      if (answer((timeMs) => tapResult(item, at, timeMs))) setHeld(at);
    },
  });

  return (
    <Stack gap="sm">
      <Text size="lg">
        Tap <strong>{item.label}</strong>
      </Text>
      {hinted && !result && <Text c="dimmed">{HOLD_HINT}</Text>}
      <Reveal
        item={item}
        result={result}
        onNext={onNext}
        note={note}
        verdict={verdict}
        tapCountry={tapCountry}
      />
    </Stack>
  );
}

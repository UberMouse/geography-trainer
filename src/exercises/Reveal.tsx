import { Button, Stack, Text } from '@mantine/core';
import { useEffect, useRef, type ReactNode } from 'react';
import FactCard from '../facts/FactCard';
import { isNextKey } from './nextKey';
import { distanceText, verdictText } from './result';
import type { ExerciseItem, ExerciseResult } from './types';

const TONE_COLOUR = { right: 'green', near: 'yellow', wrong: 'red' } as const;

/**
 * The reveal after an answer: the verdict in plain words (`verdictText`), a tap's distance and
 * maptap score, Next (Space and Enter too, see `isNextKey`), and the item's fact card (`FactCard`). Before the answer (`result` null) only its empty status region is there, so a screen
 * reader announces the verdict when it fills in. With `verdict` false the status region holds the distance and score line instead.
 */
export default function Reveal({
  item,
  result,
  onNext,
  note,
  verdict = true,
  tapCountry,
}: {
  item: ExerciseItem;
  result: ExerciseResult | null;
  onNext: () => void;
  /** Shown above Next once answered. */
  note?: ReactNode;
  /** False leaves out the verdict line (a game round, GAM-04): the distance and score stay. */
  verdict?: boolean | undefined;
  /** The tap's country line (`tapCountryText`, EXR-C05), on its own line after the distance and score. */
  tapCountry?: string | undefined;
}) {
  const answered = result !== null;
  // Space and Enter are Next, but only from the answer on (EXR-C07).
  // The listener is bound once per answer and calls the latest `onNext`, which is new each render.
  const latestNext = useRef(onNext);
  useEffect(() => {
    latestNext.current = onNext;
  });
  useEffect(() => {
    if (!answered) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isNextKey(event)) return;
      event.preventDefault();
      latestNext.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [answered]);

  const distanceLine = result?.km !== undefined && (
    <>
      <span data-testid="reveal-km">{distanceText(item.tier, result.km)}</span>
      {result.maptapScore !== undefined && (
        <>
          {' '}
          · maptap score <span data-testid="reveal-score">{result.maptapScore}</span>
        </>
      )}
    </>
  );

  // Without the verdict line the distance and score line is what the status region announces.
  return (
    <Stack gap="xs">
      <Text role="status">
        {result && verdict && (
          <>
            <Text span fw={700} c={TONE_COLOUR[verdictText(result).tone]}>
              {verdictText(result).text}
            </Text>
            {!result.correct && <> · it is {item.label}</>}
          </>
        )}
        {!verdict && distanceLine}
        {tapCountry && <span style={{ display: 'block' }}>{tapCountry}</span>}
      </Text>
      {verdict && distanceLine && <Text>{distanceLine}</Text>}
      {result && note}
      {result && (
        <Button
          onClick={onNext}
          // A held Enter that answered repeats onto this button once it has focus: not a press.
          onKeyDown={(event) => {
            if (event.repeat) event.preventDefault();
          }}
          autoFocus
        >
          Next
        </Button>
      )}
      {result && <FactCard itemId={item.id} />}
    </Stack>
  );
}

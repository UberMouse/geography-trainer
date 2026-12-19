import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useReducer, useRef, useState, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import {
  answerPlacement,
  finishPlacement,
  nextQuestion,
  placementCredit,
  placementSeeds,
  startPlacement,
  type PlacementItem,
  type PlacementResult,
  type PlacementState,
} from '../engine/placement';
import EndHeading from '../components/EndHeading';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import { localDayKey, seedFromPlacement, type ProgressMap } from '../engine/srs';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { placementKey } from '../storage/placementKeys';
import { progressStore } from '../storage/progressStore';
import { clearFinishedSessionRun } from '../storage/sessionRunStore';
import {
  emptyPoolText,
  initialPlacementRunState,
  NOTHING_TO_ASK_TEXT,
  placementHeader,
  placementRunReducer,
  resultLines,
  saveFailureText,
  type PlacementSaving,
  type PlacementTier,
} from './placementView';
import { errorMessage } from './messages';
import QuestionFrame from './QuestionFrame';

export interface PlacementRunProps {
  /** The items to test (see `placementPool`). */
  pool: readonly PlacementItem[];
  /** The exercise item of every pool item, built when the data loaded. */
  items: ReadonlyMap<string, ExerciseItem>;
  /** The progress the pool was drawn from: items with a row are never seeded. */
  progress: ProgressMap;
  /** The tier of the pool, for the result wording. */
  tier: PlacementTier;
  /** The page title, shown above the test. */
  heading: string;
  /** The marker scope: `COUNTRIES_SCOPE`, or the item id being tested out of. */
  scope: string;
  /** The country or region being tested out of; absent for the countries test. */
  scopeName?: string | undefined;
  /** Where the test began: its Quit link, result link and nothing-to-test link lead here, naming it. */
  back: { to: string; name: string };
}

const dayKeyOf = (now: Date) => localDayKey(now, -now.getTimezoneOffset());

/** One placement test over `pool`: the question loop, saving, and the result screen. */
export default function PlacementRun({
  pool,
  items,
  progress,
  tier,
  heading,
  scope,
  scopeName,
  back,
}: PlacementRunProps) {
  const [{ phase, failedSaves }, dispatch] = useReducer(placementRunReducer, undefined, () =>
    initialPlacementRunState(nextQuestion(startPlacement(pool, Math.random), Math.random)),
  );
  usePageTitle(heading);
  const [salt] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const finishedRef = useRef(false);
  const saveFailure = saveFailureText(failedSaves);
  // How many questions came before the one on screen: unchanged while its reveal shows.
  const position =
    phase.kind === 'asking' || phase.kind === 'revealed' ? phase.state.answers.length : 0;
  const { questionRef, endRef } = useFocusOnChange(position, phase.kind === 'ended');

  // The phase is already 'saving' when a test ends and when a retry starts.
  const save = async (result: PlacementResult) => {
    try {
      const now = new Date();
      const seeds = placementSeeds(result, progress, now, dayKeyOf(now));
      await progressStore.finishPlacement(placementKey(scope), seeds);
      dispatch({ type: 'saved' });
    } catch (error) {
      console.error('[placement] could not save results', error);
      dispatch({ type: 'saveFailed', error: errorMessage(error) });
    }
  };

  const finish = (final: PlacementState) => {
    // A second call (a fast double click) must not start another save; Try again calls `save`.
    if (finishedRef.current) return;
    finishedRef.current = true;
    const result = finishPlacement(final);
    dispatch({ type: 'end', result });
    void save(result);
  };

  if (phase.kind === 'nothing') {
    return (
      <Stack>
        <Title order={1} size="h3">
          {heading}
        </Title>
        <Text>{pool.length === 0 ? emptyPoolText(tier, scopeName) : NOTHING_TO_ASK_TEXT}</Text>
        <Anchor component={Link} to={back.to}>
          {`Back to ${back.name}`}
        </Anchor>
      </Stack>
    );
  }

  if (phase.kind === 'ended') {
    const { result, saving } = phase;
    return (
      <PlacementDone
        heading={heading}
        result={result}
        saving={saving}
        tier={tier}
        back={back}
        endRef={endRef}
        onRetry={() => {
          dispatch({ type: 'retry' });
          void save(result);
        }}
      />
    );
  }

  const { question } = phase;
  const item = items.get(question.itemId)!;
  const answered = phase.kind === 'revealed' ? phase.answered : null;
  // The state Finish now ends: the answered one while a reveal shows.
  const state = answered ?? phase.state;

  const onAnswer = (result: ExerciseResult) => {
    if (phase.kind !== 'asking') return;
    const earned = placementCredit(item.tier, result.rating, result.km);
    const after = answerPlacement(phase.state, question.itemId, earned);
    dispatch({ type: 'answer', answered: after, credit: earned });
    if (earned === 0) return;
    // A pass or a close miss is stored at once, so quitting partway keeps it.
    const now = new Date();
    const outcome = earned === 1 ? 'passed' : 'close';
    progressStore
      .seedProgress([seedFromPlacement(question.itemId, outcome, now, dayKeyOf(now))])
      .then(
        () => undefined,
        (error: unknown) => {
          console.error('[placement] could not save answer', question.itemId, error);
          dispatch({
            type: 'answerSaveFailed',
            itemId: question.itemId,
            message: errorMessage(error),
          });
        },
      );
  };

  const onNext = () => {
    if (!answered) return;
    const following = nextQuestion(answered, Math.random);
    if (following) dispatch({ type: 'next', following });
    else finish(answered);
  };

  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        {heading}
      </Title>
      <Group justify="space-between">
        <Text c="dimmed">{placementHeader(position, state.items.length)}</Text>
        <Anchor component={Link} to={back.to}>
          {`Quit to ${back.name}`}
        </Anchor>
      </Group>
      <QuestionFrame
        ref={questionRef}
        testId="placement-question"
        item={item}
        rung={3}
        position={position}
        salt={salt}
        onAnswer={onAnswer}
        onNext={onNext}
        note={
          phase.kind === 'revealed' &&
          phase.credit === 0.5 && (
            <Text c="yellow" data-testid="placement-close">
              Close: that shows you roughly know where it is.
            </Text>
          )
        }
      />
      {saveFailure !== null && <Alert color="red">{saveFailure}</Alert>}
      {state.answers.length > 0 && (
        <Button variant="default" onClick={() => finish(state)} style={{ alignSelf: 'flex-start' }}>
          Finish now
        </Button>
      )}
    </Stack>
  );
}

interface PlacementDoneProps {
  heading: string;
  result: PlacementResult;
  saving: PlacementSaving;
  tier: PlacementTier;
  back: { to: string; name: string };
  endRef: Ref<HTMLHeadingElement>;
  onRetry: () => void;
}

/** The result screen: the estimate, how saving is going (with Try again), and the way on. */
function PlacementDone({
  heading,
  result,
  saving,
  tier,
  back,
  endRef,
  onRetry,
}: PlacementDoneProps) {
  let body: ReactNode;
  if (saving.status === 'saving') body = <Text>Saving your results…</Text>;
  else if (saving.status === 'failed') {
    body = (
      <Alert color="red">
        <Stack align="flex-start" gap="xs">
          <Text>Could not save your placement results: {saving.error}</Text>
          <Button onClick={onRetry}>Try again</Button>
        </Stack>
      </Alert>
    );
  }
  return (
    <Stack align="flex-start">
      <Title order={1} size="h3">
        {heading}
      </Title>
      <EndHeading endRef={endRef}>Placement done</EndHeading>
      {resultLines(result, tier).map((line) => (
        <Text key={line}>{line}</Text>
      ))}
      {body}
      {saving.status === 'saved' && (
        <Button component={Link} to="/session" onClick={clearFinishedSessionRun}>
          Start studying
        </Button>
      )}
      <Anchor component={Link} to={back.to}>
        {`Back to ${back.name}`}
      </Anchor>
    </Stack>
  );
}

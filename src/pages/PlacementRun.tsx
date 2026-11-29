import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  answerPlacement,
  finishPlacement,
  nextQuestion,
  placementCredit,
  placementSeeds,
  startPlacement,
  type PlacementCredit,
  type PlacementItem,
  type PlacementQuestion,
  type PlacementResult,
  type PlacementState,
} from '../engine/placement';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import { localDayKey, seedFromPlacement, type ProgressMap } from '../engine/srs';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { placementKey } from '../storage/placementKeys';
import { progressStore } from '../storage/progressStore';
import {
  emptyPoolText,
  NOTHING_TO_ASK_TEXT,
  placementHeader,
  resultLines,
  saveFailureText,
  type FailedSave,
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
export default function PlacementRun({ pool, items, progress, tier, heading, scope, scopeName, back }: PlacementRunProps) {
  // The state holding the pending question, and that question; null once nothing is left to ask.
  const [asking, setAsking] = useState<{ state: PlacementState; question: PlacementQuestion } | null>(
    () => nextQuestion(startPlacement(pool, Math.random), Math.random),
  );
  // The state after the current question's answer; it replaces `asking` when the learner presses Next.
  const [answered, setAnswered] = useState<PlacementState | null>(null);
  // The credit the answer on screen earned, for the note under its reveal.
  const [credit, setCredit] = useState<PlacementCredit | null>(null);
  // Set when the test has ended: the result, and how saving its seeds is going.
  const [ended, setEnded] = useState<PlacementResult | null>(null);
  const [saving, setSaving] = useState<{ status: 'saving' | 'saved' } | { status: 'failed'; error: string }>(
    { status: 'saving' },
  );
  // Passes that failed to save as they were answered; the final save writes them again.
  const [failedSaves, setFailedSaves] = useState<FailedSave[]>([]);
  usePageTitle(heading);
  const [salt] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const finishedRef = useRef(false);
  const state = answered ?? asking?.state ?? null;
  const answeredCount = state?.answers.length ?? 0;
  const saveFailure = saveFailureText(failedSaves);
  // How many questions came before the one on screen: unchanged while its reveal shows.
  const position = asking?.state.answers.length ?? 0;
  const { questionRef, endRef } = useFocusOnChange(position, ended !== null);

  // The state is already 'saving' when a test ends and when a retry starts.
  const save = async (result: PlacementResult) => {
    try {
      const now = new Date();
      const seeds = placementSeeds(result, progress, now, dayKeyOf(now));
      await progressStore.finishPlacement(placementKey(scope), seeds);
      setSaving({ status: 'saved' });
    } catch (error) {
      console.error('[placement] could not save results', error);
      setSaving({ status: 'failed', error: errorMessage(error) });
    }
  };

  const finish = (final: PlacementState) => {
    // A second call (a fast double click) must not start another save; Try again calls `save`.
    if (finishedRef.current) return;
    finishedRef.current = true;
    const result = finishPlacement(final);
    setEnded(result);
    void save(result);
  };

  if (!ended && !asking) {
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

  if (ended) {
    const done = saving.status === 'saved';
    let body: ReactNode;
    if (saving.status === 'saving') body = <Text>Saving your results…</Text>;
    else if (saving.status === 'failed') {
      body = (
        <Alert color="red">
          <Stack align="flex-start" gap="xs">
            <Text>Could not save your placement results: {saving.error}</Text>
            <Button
              onClick={() => {
                setSaving({ status: 'saving' });
                void save(ended);
              }}
            >
              Try again
            </Button>
          </Stack>
        </Alert>
      );
    }
    return (
      <Stack align="flex-start">
        <Title order={1} size="h3">
          {heading}
        </Title>
        <Title order={2} size="h4" ref={endRef} tabIndex={-1} className="session-summary">
          Placement done
        </Title>
        {resultLines(ended, tier).map((line) => (
          <Text key={line}>{line}</Text>
        ))}
        {body}
        {done && (
          <Button component={Link} to="/session">
            Start studying
          </Button>
        )}
        <Anchor component={Link} to={back.to}>
          {`Back to ${back.name}`}
        </Anchor>
      </Stack>
    );
  }

  const { question } = asking!;
  const item = items.get(question.itemId)!;

  const onAnswer = (result: ExerciseResult) => {
    const earned = placementCredit(item.tier, result.rating, result.km);
    const after = answerPlacement(asking!.state, question.itemId, earned);
    setAnswered(after);
    setCredit(earned);
    if (earned === 0) return;
    // A pass or a close miss is stored at once, so quitting partway keeps it.
    const now = new Date();
    const outcome = earned === 1 ? 'passed' : 'close';
    progressStore.seedProgress([seedFromPlacement(question.itemId, outcome, now, dayKeyOf(now))]).then(
      () => undefined,
      (error: unknown) => {
        console.error('[placement] could not save answer', question.itemId, error);
        setFailedSaves((prev) => [...prev, { itemId: question.itemId, message: errorMessage(error) }]);
      },
    );
  };

  const onNext = () => {
    if (!answered) return;
    const following = nextQuestion(answered, Math.random);
    setAnswered(null);
    setCredit(null);
    if (following) setAsking(following);
    else finish(answered);
  };

  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        {heading}
      </Title>
      <Group justify="space-between">
        <Text c="dimmed">{placementHeader(position, state?.items.length ?? 0)}</Text>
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
          credit === 0.5 && (
            <Text c="yellow" data-testid="placement-close">
              Close: that shows you roughly know where it is.
            </Text>
          )
        }
      />
      {saveFailure !== null && <Alert color="red">{saveFailure}</Alert>}
      {answeredCount > 0 && (
        <Button variant="default" onClick={() => finish(state!)} style={{ alignSelf: 'flex-start' }}>
          Finish now
        </Button>
      )}
    </Stack>
  );
}

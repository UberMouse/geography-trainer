import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useReducer, useState, type Ref } from 'react';
import { Link } from 'react-router';
import { gateOpen, itemKey, type Curriculum } from '../engine/curriculum';
import { buildSession, type SessionQuestion } from '../engine/session';
import {
  answerCurrent,
  nextRound,
  questionsRemain,
  roundEnded,
  skipCurrent,
} from '../engine/sessionRun';
import { isMastered, localDayKey, type ItemProgress, type ProgressMap } from '../engine/srs';
import { introducedToday } from '../engine/today';
import { loadRegions, type CountriesData, type RegionsData } from '../data/loaders';
import { buildExerciseItem } from '../exercises/item';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { progressStore } from '../storage/progressStore';
import { saveSessionRun, type SavedSession } from '../storage/sessionRunStore';
import Status from './LoadStatus';
import { WORLD_LOAD_FAILURE } from './messages';
import {
  answerEntry,
  countriesNeedingRegions,
  gateOpenedLines,
  questionHeader,
  keepTestable,
  initialSessionPageState,
  keptRun,
  sessionPageReducer,
  unlockLines,
  withGateRecheck,
  withMastered,
  type RoundMastery,
  type SessionPageState,
} from './sessionView';
import QuestionFrame from './QuestionFrame';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import { useSaveQueueState } from '../components/useSaveQueueState';
import { showsTestOutLink, testOutPath } from './testOutView';
import { useLoaded } from './useLoaded';
import { loadWorldData } from './worldData';

interface SessionData {
  countries: CountriesData;
  progress: Record<string, ItemProgress>;
  /** Marker keys of the finished placement tests (see `placementKey`). */
  finishedTests: ReadonlySet<string>;
  curriculum: Curriculum;
  /** The session's first round queue, built when the data loaded (a resumed run's queue). */
  questions: SessionQuestion[];
  /** The run this tab had in progress before a reload, to carry on with; null for a new one. */
  resumed: SavedSession | null;
  /** Today's local day, which a saved run belongs to. */
  dayKey: string;
  /** The loaded regions of every country that owns a region or place question, or a resumed round's mastered item, by country id. */
  regions: ReadonlyMap<string, RegionsData>;
  /** The exercise item of every question in the first queue, by item id. */
  items: ReadonlyMap<string, ExerciseItem>;
}

const loadSessionData = async (): Promise<SessionData> => {
  const { countries, places, progress, finishedTests, curriculum, dailyNewCap } = await loadWorldData();
  const now = new Date();
  const dayKey = localDayKey(now, -now.getTimezoneOffset());
  const kept = keptRun(curriculum, progress, now);
  // A test-out finished since the round was saved is no longer offered (SES-27).
  const resumed = kept && keepTestable(kept, (id) => showsTestOutLink(curriculum, progress, finishedTests, id));
  const questions = resumed ? [...resumed.run.queue] : buildSession({
    curriculum,
    progress,
    now,
    dailyCap: dailyNewCap,
    introducedToday: introducedToday(curriculum, progress, now, -now.getTimezoneOffset()),
  });
  // Re-asks and later rounds only repeat these items, so these are all the regions a session needs,
  // plus those of a resumed round's mastered items, so a mastered region's line can name its country.
  const needed = countriesNeedingRegions(curriculum, [
    ...questions.map((question) => question.itemId),
    ...(resumed?.mastered ?? []),
  ]);
  const loaded = await Promise.all(needed.map((id) => loadRegions(id)));
  const regions = new Map(needed.map((id, i) => [id, loaded[i]!]));
  // Built here so an item the data cannot build (a place naming a region its country lacks) fails
  // the load, with Retry, rather than the render. Items are seed-free: the seed goes to `Exercise`.
  const items = new Map<string, ExerciseItem>();
  for (const { itemId } of questions) {
    if (items.has(itemId)) continue;
    const countryId = itemKey(curriculum.items.get(itemId)!.countryId);
    items.set(itemId, buildExerciseItem(itemId, { countries, places, regions: regions.get(countryId) }));
  }
  return { countries, progress, finishedTests, curriculum, questions, resumed, dayKey, regions, items };
};

/** Today's study session: countries, regions and places, in rounds, each answer saved as it is given. */
export default function Session() {
  usePageTitle('Study');
  const [data, retry] = useLoaded('session', loadSessionData);
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        Study
      </Title>
      <Status
        state={data}
        retry={retry}
        failure={WORLD_LOAD_FAILURE}
      >
        {(loaded) => <Runner data={loaded} />}
      </Status>
    </Stack>
  );
}

function Runner({ data }: { data: SessionData }) {
  const { countries, curriculum, regions, items } = data;
  const [state, dispatch] = useReducer(sessionPageReducer, null, () =>
    initialSessionPageState(data.resumed, data.questions, data.progress),
  );
  const { run, recordFailed, round } = state;
  // Leaving the page keeps the saved run (SES-27): a resumed run is written again as resumed on
  // mount, and a new session as built, so leaving at its first question keeps it (SES-28). A built
  // session with nothing to study is not written.
  useEffect(() => {
    const { dayKey, resumed, questions } = data;
    if (resumed) saveSessionRun(dayKey, resumed.run, resumed.mastered, resumed.testable);
    else if (questions.length > 0) saveSessionRun(dayKey, run, [], []);
    // Only on mount: `data` is fixed for this page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A resumed run with an empty queue is the day's last summary, not an empty session.
  const empty = data.questions.length === 0 && !data.resumed;
  const queue = progressStore.answers;
  const { unsaved } = useSaveQueueState(queue);
  // Chosen once per visit, so the same item at the same position varies its options between visits.
  const [salt] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const question = run.queue[0];
  const ended = roundEnded(run);
  // Prebuilt at load: a new item on every render would redraw the globe and move its camera again.
  // Re-asks and later rounds only repeat items of the first queue.
  const item = question ? items.get(question.itemId)! : null;
  const { questionRef, endRef } = useFocusOnChange(run.answered, ended);

  // A country's name is in `countries`; a region is only mastered after being asked or in a resumed
  // round, and either way its country's regions were loaded.
  const nameOf = (itemId: string): string => {
    const item = curriculum.items.get(itemId)!;
    const id = itemKey(itemId);
    if (item.tier === 'country') return countries.countries.find((c) => c.id === id)?.name ?? id;
    const owner = regions.get(itemKey(item.countryId));
    return owner?.regions.find((r) => r.id === id)?.name ?? id;
  };

  if (empty) {
    return (
      <Stack>
        <Text>There is nothing to study right now.</Text>
        <Anchor component={Link} to="/">
          Back to Home
        </Anchor>
      </Stack>
    );
  }

  if (ended || !question || !item) {
    return (
      <RoundSummary
        curriculum={curriculum}
        progress={state.progress}
        round={round}
        run={run}
        dayKey={data.dayKey}
        unsaved={unsaved}
        endRef={endRef}
        nameOf={nameOf}
        onKeepGoing={(next) => dispatch({ type: 'nextRound', run: next })}
      />
    );
  }

  const onAnswer = (result: ExerciseResult) => {
    // Reads this render's progress, which is current: each question takes one answer (`useQuestion`)
    // and its exercise remounts per position.
    const now = new Date();
    let after;
    let progressAfter: ProgressMap = state.progress;
    let newlyMastered = false;
    try {
      const recorded = answerEntry(
        state.progress[question.itemId],
        question,
        result,
        now,
        -now.getTimezoneOffset(),
      );
      after = recorded.after;
      queue.push(recorded.entry);
      const before = state.progress[question.itemId];
      progressAfter = { ...state.progress, [question.itemId]: after };
      if (isMastered(after) && !(before && isMastered(before))) {
        newlyMastered = true;
      }
    } catch (error) {
      console.error('[session] could not record answer', question.itemId, error);
      const skipped = skipCurrent(run);
      saveSessionRun(data.dayKey, skipped, round.mastered, round.testable);
      dispatch({ type: 'recordFailed', answeredRun: skipped });
      return;
    }
    // Judged on the progress after this answer, each item at most once; a throw counts as not testable.
    const testable = new Map<string, boolean>();
    const isTestable = (itemId: string): boolean => {
      let judged = testable.get(itemId);
      if (judged === undefined) {
        try {
          judged = showsTestOutLink(curriculum, progressAfter, data.finishedTests, itemId);
        } catch (error) {
          console.error('[session] could not check test-out', itemId, error);
          judged = false;
        }
        testable.set(itemId, judged);
      }
      return judged;
    };
    const mastered = newlyMastered ? withMastered(round, question.itemId, isTestable(question.itemId)) : round;
    // A country mastered while its gate was shut gets its Test out link once this answer opens it.
    const roundAfter = withGateRecheck(mastered, isTestable);
    const next = answerCurrent(run, { rating: result.rating, correct: result.correct, after });
    // Saved as answered, so a reload carries on after this question rather than asking it again.
    saveSessionRun(data.dayKey, next, roundAfter.mastered, roundAfter.testable);
    dispatch({ type: 'answered', progress: progressAfter, round: roundAfter, answeredRun: next });
  };

  const onNext = () => {
    dispatch({ type: 'next' });
  };

  return (
    <div data-unsaved={unsaved}>
      <Group justify="space-between" mb="xs">
        <Text c="dimmed">{questionHeader(run)}</Text>
        <Anchor component={Link} to="/">
          Back to Home
        </Anchor>
      </Group>
      <QuestionFrame
        ref={questionRef}
        testId="session-question"
        item={item}
        rung={question.rung}
        position={run.answered}
        salt={salt}
        onAnswer={onAnswer}
        onNext={onNext}
      >
        {recordFailed && (
          <Alert color="red" mt="sm">
            This answer could not be recorded, so this question is skipped for now.
          </Alert>
        )}
      </QuestionFrame>
    </div>
  );
}

interface RoundSummaryProps {
  curriculum: Curriculum;
  progress: ProgressMap;
  round: RoundMastery;
  run: SessionPageState['run'];
  dayKey: string;
  unsaved: number;
  endRef: Ref<HTMLHeadingElement>;
  nameOf: (itemId: string) => string;
  /** Called with the next round's run, once it is saved. */
  onKeepGoing: (next: SessionPageState['run']) => void;
}

/** The round's end: its score, what it unlocked, and Keep going or the day's close. */
function RoundSummary({ curriculum, progress, round, run, dayKey, unsaved, endRef, nameOf, onKeepGoing }: RoundSummaryProps) {
  const unlocks = unlockLines(curriculum, progress, round.mastered, nameOf);
  const gates = gateOpenedLines(curriculum, progress, round.mastered);
  return (
    <Stack data-unsaved={unsaved} align="flex-start">
      <Title order={2} size="h4" ref={endRef} tabIndex={-1} className="session-summary">
        Round done: {run.correctInRound} of {run.answeredInRound} right
      </Title>
      {unlocks.map((line) => (
        <Text key={line.id}>
          {line.text}
          {round.testable.includes(line.id) && (
            <>
              {' '}
              <Anchor component={Link} to={testOutPath(line.id)}>
                Test out
              </Anchor>
            </>
          )}
        </Text>
      ))}
      {gates.map((line) => (
        <Text key={line.id}>{line.text}</Text>
      ))}
      {(gates.some((line) => line.opened > 0) ||
        unlocks.some(
          (line) => curriculum.items.get(line.id)?.tier !== 'country' || gateOpen(curriculum, progress, line.id),
        )) && <Text>These join your new questions from your next session.</Text>}
      {questionsRemain(run) ? (
        <Button
          onClick={() => {
            const next = nextRound(run);
            saveSessionRun(dayKey, next, [], []);
            onKeepGoing(next);
          }}
        >
          Keep going
        </Button>
      ) : (
        <Text>That is everything for today.</Text>
      )}
      <Anchor component={Link} to="/">
        Back to Home
      </Anchor>
    </Stack>
  );
}

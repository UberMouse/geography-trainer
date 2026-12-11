import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { Link } from 'react-router';
import { loadRegions, type RegionsData } from '../data/loaders';
import { countryItemId, itemKey, placeItemId, regionItemId, type Curriculum } from '../engine/curriculum';
import { FIVE_TAPS_MAX_POINTS, pickFiveTaps, roundPoints } from '../engine/games';
import { mulberry32 } from '../engine/rng';
import type { ItemProgress } from '../engine/srs';
import { buildExerciseItem, exerciseItemIdOf } from '../exercises/item';
import { distanceText } from '../exercises/result';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { progressStore } from '../storage/progressStore';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import Status from './LoadStatus';
import { WORLD_LOAD_FAILURE } from './messages';
import {
  FLAG_LABEL,
  FLAG_NEW_TEXT,
  FLAG_REVIEW_TEXT,
  FLAGGED_LABEL,
  fiveTapsReducer,
  flagEntry,
  flagStatus,
  type FlagKind,
  type FlagStatus,
  initialFiveTaps,
  gameSeed,
  pointsSoFar,
  roundHeader,
  roundsPoints,
  type FiveTapsState,
} from './playView';
import QuestionFrame from './QuestionFrame';
import { countriesNeedingRegions } from './sessionView';
import { useLoaded } from './useLoaded';
import { loadWorldData } from './worldData';

interface GameData {
  state: FiveTapsState;
  /** The exercise item of each round, in round order. */
  items: readonly ExerciseItem[];
  curriculum: Curriculum;
  /** The learner's progress when the game loaded; a flag updates the copy the game keeps. */
  progress: Record<string, ItemProgress>;
  /** Display names of the countries, the loaded regions and the places, for a locked place's reason. */
  names: ReadonlyMap<string, string>;
}

/** `fresh`: the game's first load attempt, the only one a dev build's `?seed=` fixes. */
const loadGame = async (game: number, fresh: boolean): Promise<GameData> => {
  const seed = gameSeed(window.location.search, import.meta.env.DEV && game === 1 && fresh, Math.random);
  const { countries, places, curriculum, progress } = await loadWorldData();
  const rounds = pickFiveTaps(curriculum, mulberry32(seed));
  const needed = countriesNeedingRegions(
    curriculum,
    rounds.map((round) => round.itemId),
  );
  const loaded = await Promise.all(needed.map((id) => loadRegions(id)));
  const regions = new Map<string, RegionsData>(needed.map((id, i) => [id, loaded[i]!]));
  // Built here so data that cannot build an item fails the load, with Retry, rather than the render.
  const items = rounds.map(({ itemId }) =>
    buildExerciseItem(exerciseItemIdOf(itemId), {
      countries,
      places,
      regions: regions.get(itemKey(curriculum.items.get(itemId)!.countryId)),
    }),
  );
  const names = new Map<string, string>();
  for (const c of countries.countries) names.set(countryItemId(c.id), c.name);
  for (const owner of loaded) for (const r of owner.regions) names.set(regionItemId(r.id), r.name);
  for (const p of places) names.set(placeItemId(p.id), p.name);
  return { state: initialFiveTaps(rounds), items, curriculum, progress, names };
};

/** Five Taps: five bare-globe taps scored as maptap scores them. A game is kept nowhere. */
export default function FiveTaps() {
  usePageTitle('Five Taps');
  const [game, setGame] = useState(1);
  const retried = useRef(false);
  const [data, load] = useLoaded(`five-taps#${game}`, () => loadGame(game, !retried.current));
  const retry = () => {
    retried.current = true;
    load();
  };
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        Five Taps
      </Title>
      <Status state={data} retry={retry} failure={WORLD_LOAD_FAILURE}>
        {(loaded) => <Runner key={game} data={loaded} focusFirst={game > 1} onPlayAgain={() => setGame(game + 1)} />}
      </Status>
    </Stack>
  );
}

function Runner({
  data,
  focusFirst,
  onPlayAgain,
}: {
  data: GameData;
  /** A game started by Play again: its button unmounted, so focus moves to round 1 (GAM-04). */
  focusFirst: boolean;
  onPlayAgain: () => void;
}) {
  const { items, curriculum, names } = data;
  const [state, dispatch] = useReducer(fiveTapsReducer, data.state);
  const [progress, setProgress] = useState(data.progress);
  const flag = (itemId: string, result: ExerciseResult, kind: FlagKind) => {
    const now = new Date();
    const { after, entry } = flagEntry(progress[itemId], itemId, result, now, -now.getTimezoneOffset());
    progressStore.answers.push(entry);
    setProgress({ ...progress, [itemId]: after });
    dispatch({ type: 'flagged', itemId, kind });
  };
  const flagControl = (itemId: string, result: ExerciseResult) => (
    <FlagControl
      status={flagStatus(curriculum, progress, itemId, names)}
      flagged={state.flagged[itemId]}
      onFlag={(kind) => flag(itemId, result, kind)}
    />
  );
  const { rounds, results, current } = state;
  const over = current >= rounds.length;
  const { questionRef, endRef } = useFocusOnChange(current, over);
  useEffect(() => {
    if (focusFirst) questionRef.current?.focus();
    // On mount only: later moves are `useFocusOnChange`'s.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (over) {
    const points = roundsPoints(state);
    return (
      <Stack align="flex-start" gap="sm">
        <Title order={2} size="h4" ref={endRef} tabIndex={-1}>
          Total: {pointsSoFar(state)} of {FIVE_TAPS_MAX_POINTS}
        </Title>
        {rounds.map((round, i) => {
          const item = items[i]!;
          const result = results[i]!;
          return (
            <div key={round.itemId} data-testid="game-round">
              <Text fw={700}>
                {i + 1}. {item.label}
              </Text>
              <Text>
                {distanceText(item.tier, result.km ?? 0)} · maptap score {result.maptapScore ?? 0} · ×
                {round.multiplier} · {points[i]} points
              </Text>
              {flagControl(round.itemId, result)}
            </div>
          );
        })}
        <Button onClick={onPlayAgain}>Play again</Button>
      </Stack>
    );
  }

  const round = rounds[current]!;
  const answered = results[current];
  return (
    <div>
      <Group justify="space-between" mb="xs" wrap="nowrap">
        <Text c="dimmed">{roundHeader(state)}</Text>
        <Anchor component={Link} to="/play">
          Back to Play
        </Anchor>
      </Group>
      <Text mb="xs">Points so far: {pointsSoFar(state)}</Text>
      <QuestionFrame
        ref={questionRef}
        testId="game-question"
        item={items[current]!}
        rung={3}
        position={current}
        salt={0}
        opening
        verdict={false}
        onAnswer={(result) => dispatch({ type: 'answered', result })}
        onNext={() => dispatch({ type: 'next' })}
        note={
          answered && (
            <>
              <PointsLine result={answered} multiplier={round.multiplier} total={pointsSoFar(state)} />
              {flagControl(round.itemId, answered)}
            </>
          )
        }
      />
    </div>
  );
}

/** A round's points, `<score> × <multiplier> = <points>`, and the game's total so far. */
function PointsLine({ result, multiplier, total }: { result: ExerciseResult; multiplier: number; total: number }) {
  const score = result.maptapScore ?? 0;
  return (
    <Text>
      <span data-testid="game-points">
        {score} × {multiplier} = {roundPoints(score, multiplier)} points
      </span>{' '}
      · total so far <span data-testid="game-total">{total}</span>
    </Text>
  );
}

/**
 * The button that sends a round's place to study (GAM-08), aria-disabled with what unlocks the place
 * when it is locked, and once pressed a line of what the flag did. A flagged place is no longer
 * locked or new, so `flagged` (what its press did) decides before `status`.
 */
function FlagControl({
  status,
  flagged,
  onFlag,
}: {
  status: FlagStatus;
  flagged: FlagKind | undefined;
  onFlag: (kind: FlagKind) => void;
}) {
  const reasonId = useId();
  if (flagged) {
    return (
      <Group gap="xs" data-testid="flag-control">
        {/* aria-disabled, not disabled: the pressed button keeps focus. */}
        <Button size="xs" variant="default" aria-disabled="true" data-disabled onClick={(event) => event.preventDefault()}>
          {FLAGGED_LABEL}
        </Button>
        <Text size="sm" role="status">
          {flagged === 'review' ? FLAG_REVIEW_TEXT : FLAG_NEW_TEXT}
        </Text>
      </Group>
    );
  }
  const locked = status.kind === 'locked';
  return (
    <Group gap="xs" data-testid="flag-control">
      {/* aria-disabled, not disabled, so a locked button stays focusable and its reason is heard. */}
      <Button
        size="xs"
        variant="default"
        {...(locked && { 'aria-disabled': true, 'aria-describedby': reasonId, 'data-disabled': true })}
        onClick={() => status.kind !== 'locked' && onFlag(status.kind)}
      >
        {FLAG_LABEL}
      </Button>
      {status.kind === 'locked' && (
        <Text size="sm" id={reasonId}>
          Locked: {status.reason}
        </Text>
      )}
    </Group>
  );
}

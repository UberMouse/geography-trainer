import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useReducer, useState } from 'react';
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
  type FlagStatus,
  initialFiveTaps,
  parseSeed,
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

/** A game's seed: uniform in [0, 2^32), or in dev builds the first game's `?seed=` (e2e). */
const seedFor = (game: number): number =>
  (import.meta.env.DEV && game === 1 ? parseSeed(window.location.search) : null) ??
  Math.floor(Math.random() * 2 ** 32);

const loadGame = async (game: number): Promise<GameData> => {
  const { countries, places, curriculum, progress } = await loadWorldData();
  const rounds = pickFiveTaps(curriculum, mulberry32(seedFor(game)));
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
  const [data, retry] = useLoaded(`five-taps#${game}`, () => loadGame(game));
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        Five Taps
      </Title>
      <Status state={data} retry={retry} failure={WORLD_LOAD_FAILURE}>
        {(loaded) => <Runner key={game} data={loaded} onPlayAgain={() => setGame(game + 1)} />}
      </Status>
    </Stack>
  );
}

function Runner({ data, onPlayAgain }: { data: GameData; onPlayAgain: () => void }) {
  const { items, curriculum, names } = data;
  const [state, dispatch] = useReducer(fiveTapsReducer, data.state);
  const [progress, setProgress] = useState(data.progress);
  // The places flagged in this game, by what the flag did: kept for both the reveal and the breakdown (GAM-08).
  const [flagged, setFlagged] = useState<ReadonlyMap<string, 'review' | 'new'>>(new Map());
  const flag = (itemId: string, result: ExerciseResult, kind: 'review' | 'new') => {
    const now = new Date();
    const { after, entry } = flagEntry(progress[itemId], itemId, result, now, -now.getTimezoneOffset());
    progressStore.answers.push(entry);
    setProgress({ ...progress, [itemId]: after });
    setFlagged(new Map(flagged).set(itemId, kind));
  };
  const flagControl = (itemId: string, result: ExerciseResult) => (
    <FlagControl
      status={flagStatus(curriculum, progress, itemId, names)}
      flagged={flagged.get(itemId)}
      onFlag={(kind) => flag(itemId, result, kind)}
    />
  );
  const { rounds, results, current } = state;
  const over = current >= rounds.length;
  const { questionRef, endRef } = useFocusOnChange(current, over);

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
 * The button that sends a round's place to study (GAM-08), disabled with what unlocks the place
 * when it is locked, and once pressed a line of what the flag did. A flagged place is no longer
 * locked or new, so `flagged` (what its press did) decides before `status`.
 */
function FlagControl({
  status,
  flagged,
  onFlag,
}: {
  status: FlagStatus;
  flagged: 'review' | 'new' | undefined;
  onFlag: (kind: 'review' | 'new') => void;
}) {
  if (flagged) {
    return (
      <Group gap="xs" data-testid="flag-control">
        <Button size="xs" variant="default" disabled>
          {FLAGGED_LABEL}
        </Button>
        <Text size="sm">{flagged === 'review' ? FLAG_REVIEW_TEXT : FLAG_NEW_TEXT}</Text>
      </Group>
    );
  }
  return (
    <Group gap="xs" data-testid="flag-control">
      <Button
        size="xs"
        variant="default"
        disabled={status.kind === 'locked'}
        onClick={() => status.kind !== 'locked' && onFlag(status.kind)}
      >
        {FLAG_LABEL}
      </Button>
      {status.kind === 'locked' && <Text size="sm">Locked: {status.reason}</Text>}
    </Group>
  );
}

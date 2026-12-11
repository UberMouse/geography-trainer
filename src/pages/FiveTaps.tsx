import { Anchor, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useReducer, useState } from 'react';
import { Link } from 'react-router';
import { loadRegions, type RegionsData } from '../data/loaders';
import { itemKey } from '../engine/curriculum';
import { FIVE_TAPS_MAX_POINTS, pickFiveTaps, roundPoints } from '../engine/games';
import { mulberry32 } from '../engine/rng';
import { buildExerciseItem, exerciseItemIdOf } from '../exercises/item';
import { distanceText } from '../exercises/result';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import Status from './LoadStatus';
import { WORLD_LOAD_FAILURE } from './messages';
import {
  fiveTapsReducer,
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
}

/** A game's seed: uniform in [0, 2^32), or in dev builds the first game's `?seed=` (e2e). */
const seedFor = (game: number): number =>
  (import.meta.env.DEV && game === 1 ? parseSeed(window.location.search) : null) ??
  Math.floor(Math.random() * 2 ** 32);

const loadGame = async (game: number): Promise<GameData> => {
  const { countries, places, curriculum } = await loadWorldData();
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
  return { state: initialFiveTaps(rounds), items };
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
  const { items } = data;
  const [state, dispatch] = useReducer(fiveTapsReducer, data.state);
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
        note={answered && <PointsLine result={answered} multiplier={round.multiplier} total={pointsSoFar(state)} />}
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

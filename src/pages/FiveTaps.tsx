import { Anchor, Button, Group, Stack, Text } from '@mantine/core';
import { useEffect, useReducer } from 'react';
import { Link } from 'react-router';
import EndHeading from '../components/EndHeading';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { loadRegions, type CountryFeature, type RegionsData } from '../data/loaders';
import { countryItemId, itemKey, placeItemId, regionItemId, type Curriculum } from '../engine/curriculum';
import { FIVE_TAPS_MAX_POINTS, pickFiveTaps, roundPoints } from '../engine/games';
import { mulberry32 } from '../engine/rng';
import type { ItemProgress } from '../engine/srs';
import { buildExerciseItem, exerciseItemIdOf } from '../exercises/item';
import { distanceText } from '../exercises/result';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import GamePage from './GamePage';
import {
  fiveTapsReducer,
  initialFiveTaps,
  pointsSoFar,
  roundHeader,
  roundsPoints,
  type FiveTapsState,
} from './playView';
import QuestionFrame from './QuestionFrame';
import { countriesNeedingRegions } from './sessionView';
import { useGameFlags } from './useGameFlags';
import { loadWorldData } from './worldData';

interface GameData {
  state: FiveTapsState;
  /** The exercise item of each round, in round order. */
  items: readonly ExerciseItem[];
  /** Every country's feature, the reveal's borders and the tap's country (the same array each round). */
  countries: CountryFeature[];
  curriculum: Curriculum;
  /** The learner's progress when the game loaded; a flag updates the copy the game keeps. */
  progress: Record<string, ItemProgress>;
  /** Display names of the countries, the loaded regions and the places, for a locked place's reason. */
  names: ReadonlyMap<string, string>;
}

const loadGame = async (seed: number): Promise<GameData> => {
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
  return { state: initialFiveTaps(rounds), items, countries: countries.features, curriculum, progress, names };
};

/** Five Taps: five bare-globe taps scored as maptap scores them. A game is kept nowhere. */
export default function FiveTaps() {
  return (
    <GamePage title="Five Taps" slug="five-taps" load={loadGame}>
      {(data, { number, onPlayAgain }) => <Runner data={data} focusFirst={number > 1} onPlayAgain={onPlayAgain} />}
    </GamePage>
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
  const { items, countries, curriculum, names } = data;
  const [state, dispatch] = useReducer(fiveTapsReducer, data.state);
  const flagControl = useGameFlags({
    progress: data.progress,
    curriculum,
    names,
    flagged: state.flagged,
    dispatch,
  });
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
        <EndHeading endRef={endRef}>
          Total: {pointsSoFar(state)} of {FIVE_TAPS_MAX_POINTS}
        </EndHeading>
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
        revealCountries={countries}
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

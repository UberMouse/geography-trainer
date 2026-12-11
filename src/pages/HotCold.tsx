import { Anchor, Button, ColorSwatch, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useFocusOnChange } from '../components/useFocusOnChange';
import { usePageTitle } from '../components/usePageTitle';
import type { CountryFeature } from '../data/loaders';
import { matchCountryName } from '../engine/countryNames';
import { countryItemId, type Curriculum } from '../engine/curriculum';
import { pickHotColdTarget } from '../engine/games';
import { mulberry32 } from '../engine/rng';
import type { ItemProgress } from '../engine/srs';
import { matchableCountries } from '../exercises/item';
import { answerPoint, borderDistanceKm } from '../maps/geo';
import { moveCamera, useGlobe } from '../maps/globeContext';
import type { GlobeMarker, GlobeMode } from '../maps/globeLayers';
import { progressStore } from '../storage/progressStore';
import {
  afterGuessText,
  byDistance,
  guessKm,
  HOT_COLD_FILL_OPACITY,
  HOT_COLD_TARGET,
  hotColdCamera,
  hotColdColour,
  hotColdDots,
  hotColdFills,
  hotColdKmText,
  hotColdReducer,
  initialHotCold,
} from './hotColdView';
import HotColdLegend from './HotColdLegend';
import FlagControl from './FlagControl';
import Status from './LoadStatus';
import { WORLD_LOAD_FAILURE } from './messages';
import { flagEntry, flagStatus, gameSeed, type FlagKind } from './playView';
import { useLoaded } from './useLoaded';
import { loadWorldData } from './worldData';

interface GameData {
  targetId: string;
  /** Every country's feature (all 242, in the data's order). */
  features: CountryFeature[];
  /** Each country's feature by item id. */
  featureOf: ReadonlyMap<string, CountryFeature>;
  /** Every country as the name matcher takes it: item id and display name. */
  matchable: { id: string; name: string }[];
  curriculum: Curriculum;
  /** The learner's progress when the game loaded; a flag updates the copy the game keeps. */
  progress: Record<string, ItemProgress>;
}

/** `fresh`: the game's first load attempt, the only one a dev build's `?seed=` fixes. */
const loadGame = async (game: number, fresh: boolean): Promise<GameData> => {
  const seed = gameSeed(window.location.search, import.meta.env.DEV && game === 1 && fresh, Math.random);
  const { countries, curriculum, progress } = await loadWorldData();
  const matchable = matchableCountries(countries);
  const targetId = pickHotColdTarget(
    matchable.map((c) => c.id),
    mulberry32(seed),
  );
  const featureOf = new Map<string, CountryFeature>(countries.features.map((f) => [countryItemId(f.id), f]));
  const target = featureOf.get(targetId);
  if (!target) throw new Error(`No shape for ${targetId}`);
  // Measuring prepares the hidden country's edges (cached per feature), once, here, so no guess
  // pays for it. A point-only country is a disc, so the measure itself costs little.
  const others = countries.features.filter((f) => f !== target);
  borderDistanceKm(target, others.find((f) => f.properties.pointOnly) ?? others[0]!);
  return { targetId, features: countries.features, featureOf, matchable, curriculum, progress };
};

/** What a submission that counted nothing says. */
type Message = { kind: 'noMatch' } | { kind: 'repeat'; id: string };

/** Hot & Cold: find a hidden country by typing guesses, each drawn by its border distance. A game is kept nowhere. */
export default function HotCold() {
  usePageTitle('Hot & Cold');
  const [game, setGame] = useState(1);
  const retried = useRef(false);
  const [data, load] = useLoaded(`hot-and-cold#${game}`, () => loadGame(game, !retried.current));
  const retry = () => {
    retried.current = true;
    load();
  };
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        Hot & Cold
      </Title>
      <Status state={data} retry={retry} failure={WORLD_LOAD_FAILURE}>
        {(loaded) => <Runner key={game} data={loaded} onPlayAgain={() => setGame(game + 1)} />}
      </Status>
    </Stack>
  );
}

/** A feature or dot id, as an item id: the globe reports a feature's own id and a dot's item id. */
const itemIdOf = (id: string): string => (id.startsWith('country:') ? id : countryItemId(id));

/**
 * A row's mouse and focus handlers: resting on it or focusing it shows its country on the globe
 * (GAM-15). Mouse events, not pointer events: the globe reports the mouse leaving it after the
 * pointer events of a row it moved onto, which would clear the row's hover.
 */
function rowHover(id: string, set: (update: (hovered: string | null) => string | null) => void) {
  const on = () => set(() => id);
  const off = () => set((hovered) => (hovered === id ? null : hovered));
  return { onMouseEnter: on, onMouseLeave: off, onFocus: on, onBlur: off };
}

function Runner({ data, onPlayAgain }: { data: GameData; onPlayAgain: () => void }) {
  const { targetId, features, featureOf, matchable, curriculum } = data;
  const [state, dispatch] = useReducer(hotColdReducer, targetId, initialHotCold);
  const [progress, setProgress] = useState(data.progress);
  const [text, setText] = useState('');
  const [suggested, setSuggested] = useState<string[]>([]);
  const [message, setMessage] = useState<Message | null>(null);
  // Two sources of hover: a list row (rowHover) and the globe (its last `onHover` report).
  const [rowHovered, setRowHovered] = useState<string | null>(null);
  const [globeHovered, setGlobeHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const { guesses, over } = state;
  const { endRef } = useFocusOnChange(0, over !== null);

  const names = useMemo(() => new Map(matchable.map((c) => [c.id, c.name])), [matchable]);
  const nameOf = useCallback((id: string) => names.get(id) ?? id, [names]);
  const feature = useCallback((id: string) => featureOf.get(id)!, [featureOf]);

  // What is drawn changes with the guesses and the end only, so a hover re-sends no fill data.
  const drawn = useMemo(() => ({ targetId, guesses, over }), [targetId, guesses, over]);
  const fills = useMemo(() => hotColdFills(drawn, feature), [drawn, feature]);
  const dots = useMemo(() => hotColdDots(drawn, fills, feature), [drawn, fills, feature]);

  // A hovered or selected id counts only when it is a guess or, once over, the hidden country (GAM-C08).
  const counts = (id: string | null): id is string =>
    id !== null && (guesses.some((g) => g.id === id) || (over !== null && id === targetId));
  const hovered = counts(rowHovered) ? rowHovered : globeHovered;
  const shown = counts(hovered) ? hovered : counts(selected) ? selected : null;
  const emphasis = shown === null ? undefined : feature(shown).id;
  const mode = useMemo<GlobeMode>(
    () => ({ kind: 'progress', features, fills, dots, fillOpacity: HOT_COLD_FILL_OPACITY, emphasis }),
    [features, fills, dots, emphasis],
  );
  const markers = useMemo<GlobeMarker[]>(() => {
    if (shown === null) return [];
    const km = guesses.find((g) => g.id === shown)?.km ?? 0;
    const detail = over !== null && shown === targetId ? 'the hidden country' : hotColdKmText(km);
    return [{ kind: 'name', at: answerPoint(feature(shown)), text: `${nameOf(shown)} · ${detail}` }];
  }, [shown, guesses, over, targetId, feature, nameOf]);

  const camera = useGlobe({
    mode,
    markers,
    onHover: (id) => setGlobeHovered(id === null ? null : itemIdOf(id)),
    onSelect: (id) => setSelected(id !== null && counts(itemIdOf(id)) ? itemIdOf(id) : null),
  });
  useEffect(() => {
    moveCamera(camera, { kind: 'world' });
  }, [camera]);

  const select = (id: string) => {
    setSelected(id);
    moveCamera(camera, hotColdCamera(feature(id)));
  };
  /** Counts a guess of `id` unless it was made already, which it says instead. A win selects the hidden country and moves the camera to it, as the end does. */
  const guess = (id: string) => {
    if (over) return;
    setSuggested([]);
    if (guesses.some((g) => g.id === id)) {
      setMessage({ kind: 'repeat', id });
      field.current?.focus();
      return;
    }
    // Measured before it is dispatched: the line after the guess needs its distance (GAM-C07).
    const km = guessKm(targetId, feature(targetId), id, feature(id));
    dispatch({ type: 'guessed', id, km });
    // The end removes the rows, and an unmounting row fires no mouseleave or blur to clear its hover.
    // The globe's own hover stays as it last reported: it drops a repeat of that report.
    if (id === targetId) setRowHovered(null);
    setMessage(null);
    setText('');
    select(id);
    field.current?.focus();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (over) return;
    const match = matchCountryName(text, matchable);
    if (match.kind === 'exact') guess(match.countryId);
    else if (match.kind === 'suggest') {
      setMessage(null);
      setSuggested(match.countryIds);
    } else if (match.kind === 'none') {
      setSuggested([]);
      setMessage({ kind: 'noMatch' });
    }
  };
  const giveUp = () => {
    if (over) return;
    dispatch({ type: 'gaveUp' });
    setRowHovered(null);
    setSuggested([]);
    setMessage(null);
    select(targetId);
  };
  const change = (value: string) => {
    setText(value);
    setSuggested([]);
    setMessage(null);
  };

  const flag = (itemId: string, kind: FlagKind) => {
    const now = new Date();
    const { after, entry } = flagEntry(progress[itemId], itemId, { timeMs: 0 }, now, -now.getTimezoneOffset());
    progressStore.answers.push(entry);
    setProgress({ ...progress, [itemId]: after });
    dispatch({ type: 'flagged', itemId, kind });
  };
  const flagControl = (itemId: string) => (
    <FlagControl
      status={flagStatus(curriculum, progress, itemId, names)}
      flagged={state.flagged[itemId]}
      onFlag={(kind) => flag(itemId, kind)}
    />
  );
  const row = (id: string, colour: string, detail: string, extra: Record<string, unknown> = {}) => (
    <Button
      variant="default"
      fullWidth
      justify="flex-start"
      mih={44}
      h="auto"
      py={6}
      leftSection={<ColorSwatch color={colour} size={14} radius={0} withShadow={false} />}
      rightSection={<Text size="sm">{detail}</Text>}
      styles={{
        label: { whiteSpace: 'normal', textAlign: 'left', flex: 1 },
        root: { paddingInlineEnd: 8 },
        section: { marginInlineStart: 8 },
      }}
      onClick={() => select(id)}
      {...rowHover(id, setRowHovered)}
      {...extra}
    >
      {nameOf(id)}
    </Button>
  );

  const heading =
    over === 'won'
      ? `Found in ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}`
      : `It was ${nameOf(targetId)}`;
  const line =
    message?.kind === 'noMatch'
      ? 'No country or territory is called that.'
      : message?.kind === 'repeat'
        ? `You already guessed ${nameOf(message.id)}.`
        : over
          ? ''
          : afterGuessText(guesses, nameOf);
  const latest = guesses[guesses.length - 1]?.id;
  const ordered = byDistance(state);
  const hiddenFirst = [
    { id: targetId, colour: HOT_COLD_TARGET, detail: 'the hidden country' },
    ...ordered
      .filter((g) => g.id !== targetId)
      .map((g) => ({ id: g.id, colour: hotColdColour(g.km), detail: hotColdKmText(g.km) })),
  ];

  return (
    <Stack gap="sm" data-testid="hot-cold-game" data-target={import.meta.env.DEV ? targetId : undefined}>
      <Group justify="space-between" wrap="nowrap">
        <Text c="dimmed">Guesses: {guesses.length}</Text>
        <Anchor component={Link} to="/play">
          Back to Play
        </Anchor>
      </Group>
      {over && (
        <Title order={2} size="h4" ref={endRef} tabIndex={-1}>
          {heading}
        </Title>
      )}
      <form onSubmit={submit}>
        <Stack gap="xs">
          <TextInput
            ref={field}
            label="Country or territory"
            value={text}
            onChange={(event) => change(event.currentTarget.value)}
            disabled={over !== null}
            autoFocus
            onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest' })}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
          />
          <Group gap="xs" grow>
            <Button type="submit" disabled={over !== null} mih={44}>
              Guess
            </Button>
            <Button type="button" variant="default" disabled={over !== null} onClick={giveUp} mih={44}>
              Give up
            </Button>
          </Group>
        </Stack>
      </form>
      {suggested.length > 0 && (
        <Stack gap="xs" role="group" aria-label="Did you mean">
          <Text>Did you mean:</Text>
          <Group gap="xs">
            {suggested.map((id) => (
              <Button
                key={id}
                variant="light"
                mih={44}
                h="auto"
                py={6}
                styles={{ label: { whiteSpace: 'normal', textAlign: 'center' } }}
                onClick={() => guess(id)}
              >
                {nameOf(id)}
              </Button>
            ))}
          </Group>
        </Stack>
      )}
      <Text role="status" data-testid="hot-cold-line" mih={20}>
        {line}
      </Text>
      <HotColdLegend />
      {over ? (
        <Stack gap="sm">
          <Stack component="ul" gap="sm" m={0} p={0} style={{ listStyle: 'none' }}>
            {hiddenFirst.map(({ id, colour, detail }) => (
              <li key={id} data-testid="hot-cold-end-row">
                <Stack gap={4} align="flex-start">
                  <div style={{ width: '100%' }}>{row(id, colour, detail)}</div>
                  {flagControl(id)}
                </Stack>
              </li>
            ))}
          </Stack>
          <Button onClick={onPlayAgain}>Play again</Button>
        </Stack>
      ) : (
        <Stack component="ul" gap={4} m={0} p={0} style={{ listStyle: 'none' }}>
          {ordered.map((g) => (
            <li key={g.id}>
              {row(g.id, hotColdColour(g.km), hotColdKmText(g.km), {
                'data-testid': 'hot-cold-guess',
                'data-latest': g.id === latest ? true : undefined,
              })}
            </li>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

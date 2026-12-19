// Plain helpers for the Hot & Cold page, kept out of the component so they can be unit-tested
// (GAM-C05, GAM-C07).

import type { CountryFeature } from '../data/loaders';
import { featureSpanKm, type CameraMove } from '../maps/camera';
import { answerPoint, borderDistanceKm, type AreaFeature } from '../maps/geo';
import type { ProgressDot } from '../maps/globeLayers';
import type { FlagKind } from './playView';

/** The colour of a guess at a distance of at least 0 km: `below` is the band's upper edge, in km (GAM-C05). */
export const HOT_COLD_BANDS: readonly { readonly below: number; readonly colour: string }[] = [
  { below: 250, colour: '#e31a1c' },
  { below: 1000, colour: '#fc4e2a' },
  { below: 2500, colour: '#fd8d3c' },
  { below: 5000, colour: '#feb24c' },
  { below: 10000, colour: '#fed976' },
  { below: Infinity, colour: '#ffffb2' },
];
/** The colour of a distance of 0. */
export const HOT_COLD_TOUCHING = '#b10026';
/** The colour of the hidden country once the game ends. */
export const HOT_COLD_TARGET = '#22b8cf';
/** A border distance below this many km is 0. */
export const HOT_COLD_TOUCH_KM = 1;
export const HOT_COLD_FILL_OPACITY = 0.8;
/** The least ground (km) a guess's camera shows around it. */
export const HOT_COLD_VIEW_KM = 4000;
/** A drawn country that is `pointOnly` or narrower than this many km also has a dot. */
export const HOT_COLD_DOT_SPAN_KM = 100;

/** The legend's label under its touching segment, its other labels, at the band boundaries, and its caption and target swatch's text (GAM-C05). */
export const HOT_COLD_LEGEND_TOUCHING = 'touching';
export const HOT_COLD_LEGEND_LABELS = ['250', '1,000', '2,500', '5,000', '10,000 km'] as const;
export const HOT_COLD_LEGEND_CAPTION = 'Border to border, from the hidden country';
export const HOT_COLD_LEGEND_TARGET = 'The hidden country';

/** What names the hidden country in a row and on the globe's marker, and what a submission that matched nothing says (GAM-C08). */
export const HOT_COLD_HIDDEN_TEXT = 'the hidden country';
export const HOT_COLD_NO_MATCH = 'No country or territory is called that.';

/** `HOT_COLD_TOUCHING` at 0, else the colour of the first band whose `below` is above `km`. */
export function hotColdColour(km: number): string {
  if (km === 0) return HOT_COLD_TOUCHING;
  return (
    HOT_COLD_BANDS.find((band) => km < band.below) ?? HOT_COLD_BANDS[HOT_COLD_BANDS.length - 1]!
  ).colour;
}

export interface HotColdGuess {
  id: string;
  km: number;
}

export interface HotColdState {
  targetId: string;
  guesses: readonly HotColdGuess[];
  over: null | 'won' | 'gaveUp';
  flagged: Readonly<Record<string, FlagKind>>;
}

export type HotColdAction =
  | { type: 'guessed'; id: string; km: number }
  | { type: 'gaveUp' }
  | { type: 'flagged'; itemId: string; kind: FlagKind };

export const initialHotCold = (targetId: string): HotColdState => ({
  targetId,
  guesses: [],
  over: null,
  flagged: {},
});

/**
 * A country is guessed once and only while the game runs (guessing the hidden one wins); giving up
 * counts once; a country is flagged once, and only after the game is over. The page measures `km`
 * before dispatching: the reducer never does.
 */
export function hotColdReducer(state: HotColdState, action: HotColdAction): HotColdState {
  switch (action.type) {
    case 'guessed':
      if (state.over || state.guesses.some((g) => g.id === action.id)) return state;
      return {
        ...state,
        guesses: [...state.guesses, { id: action.id, km: action.km }],
        over: action.id === state.targetId ? 'won' : null,
      };
    case 'gaveUp':
      return state.over ? state : { ...state, over: 'gaveUp' };
    case 'flagged':
      if (!state.over || action.itemId in state.flagged) return state;
      return { ...state, flagged: { ...state.flagged, [action.itemId]: action.kind } };
  }
}

/** The guesses closest first; guesses at the same distance stay in the order they were made. */
export const byDistance = (state: Pick<HotColdState, 'guesses'>): HotColdGuess[] =>
  state.guesses
    .map((guess, i) => ({ guess, i }))
    .sort((a, b) => a.guess.km - b.guess.km || a.i - b.i)
    .map(({ guess }) => guess);

/** `touching` at 0, else the distance in whole km with thousands grouped: `1,230 km`. */
export const hotColdKmText = (km: number): string =>
  km === 0 ? 'touching' : `${Math.round(km).toLocaleString('en')} km`;

/**
 * The distance of a guess from the hidden country: 0 for the hidden one itself, else the border
 * distance (GLB-C21), 0 when it is below `HOT_COLD_TOUCH_KM`.
 */
export function guessKm(
  targetId: string,
  target: AreaFeature,
  id: string,
  guess: AreaFeature,
): number {
  if (id === targetId) return 0;
  const km = borderDistanceKm(target, guess);
  return km < HOT_COLD_TOUCH_KM ? 0 : km;
}

/**
 * The line after the latest guess (GAM-14): `<name>: <dist>.`, and from the second guess on,
 * whether it was closer than every guess before or, if not, the closest of them (as close as it,
 * when both read the same, or not as close).
 */
export function afterGuessText(
  guesses: readonly HotColdGuess[],
  nameOf: (id: string) => string,
): string {
  const latest = guesses[guesses.length - 1];
  if (!latest) return '';
  const line = `${nameOf(latest.id)}: ${hotColdKmText(latest.km)}.`;
  const best = byDistance({ guesses: guesses.slice(0, -1) })[0];
  if (!best) return line;
  const bestText = `${nameOf(best.id)} (${hotColdKmText(best.km)})`;
  if (hotColdKmText(latest.km) === hotColdKmText(best.km))
    return `${line} As close as ${bestText}.`;
  return latest.km < best.km
    ? `${line} Closer than any guess before.`
    : `${line} Not as close as ${bestText}.`;
}

/** Where the camera goes for a country: about `HOT_COLD_VIEW_KM` across, or all of it when bigger. */
export const hotColdCamera = (feature: AreaFeature): CameraMove => ({
  kind: 'span',
  at: answerPoint(feature),
  km: Math.max(HOT_COLD_VIEW_KM, 1.5 * featureSpanKm(feature)),
});

/**
 * The fills of the drawn countries, by feature id: each guess in its distance's colour, and, once
 * the game is over, the hidden country in `HOT_COLD_TARGET`. `featureOf` maps item ids to features.
 */
export function hotColdFills(
  state: Pick<HotColdState, 'targetId' | 'guesses' | 'over'>,
  featureOf: (itemId: string) => CountryFeature,
): Record<string, string> {
  const fills: Record<string, string> = {};
  for (const { id, km } of state.guesses) fills[featureOf(id).id] = hotColdColour(km);
  if (state.over) fills[featureOf(state.targetId).id] = HOT_COLD_TARGET;
  return fills;
}

/** A dot, in its fill's colour and with its feature's id, for each filled country that is point-only or narrower than `HOT_COLD_DOT_SPAN_KM`. */
export function hotColdDots(
  state: Pick<HotColdState, 'targetId' | 'guesses' | 'over'>,
  fills: Record<string, string>,
  featureOf: (itemId: string) => CountryFeature,
): ProgressDot[] {
  const filled = state.guesses.map((g) => g.id);
  if (state.over && !filled.includes(state.targetId)) filled.push(state.targetId);
  const dots: ProgressDot[] = [];
  for (const id of filled) {
    const f = featureOf(id);
    if (f.properties.pointOnly || featureSpanKm(f) < HOT_COLD_DOT_SPAN_KM) {
      dots.push({ id: f.id, at: answerPoint(f), colour: fills[f.id]! });
    }
  }
  return dots;
}

/** What a state needs to say what the globe shows: the hidden country, the guesses so far, whether it is over. */
type Drawn = Pick<HotColdState, 'targetId' | 'guesses' | 'over'>;

/** Whether `id` is a country the page may show: a guess or, once over, the hidden one (GAM-C08). */
export const countsAs = (state: Drawn, id: string | null): id is string =>
  id !== null &&
  (state.guesses.some((g) => g.id === id) || (state.over !== null && id === state.targetId));

/**
 * The country the globe names (GAM-C08): the hovered one, else the selected one, each only when
 * it counts. The hovered one is the list row's when that counts, else the globe's.
 */
export function shownCountry(
  state: Drawn,
  rowHovered: string | null,
  globeHovered: string | null,
  selected: string | null,
): string | null {
  const hovered = countsAs(state, rowHovered) ? rowHovered : globeHovered;
  return countsAs(state, hovered) ? hovered : countsAs(state, selected) ? selected : null;
}

/** The name marker's text for a shown country: `<name> · <km text>`, or `<name> · the hidden country` for the target once over. */
export function hotColdMarkerText(
  state: Drawn,
  id: string,
  nameOf: (id: string) => string,
): string {
  const km = state.guesses.find((g) => g.id === id)?.km ?? 0;
  const detail =
    state.over !== null && id === state.targetId ? HOT_COLD_HIDDEN_TEXT : hotColdKmText(km);
  return `${nameOf(id)} · ${detail}`;
}

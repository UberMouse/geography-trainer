// Plain helpers for the progress drill-down pages (`/progress/:country[/:region]`), kept out of the
// components so they can be unit-tested.

import {
  countryGate,
  countryItemId,
  itemKey,
  itemStates,
  masteredCountryCount,
  placeItemId,
  regionItemId,
  regionsWithPlaces,
  type Curriculum,
  type CurriculumItem,
  type ItemState,
  type Tier,
} from '../engine/curriculum';
import { isIntroduced, isMastered, type ProgressMap } from '../engine/srs';
import type { Country, Place } from '../engine/types';
import type { CountryFeature, RegionFeature, RegionsData } from '../data/loaders';
import { answerPoint, frameTest, mainPart, type AreaFeature, type LngLat } from '../maps/geo';
import { STATE_LABELS } from './progressView';

export type DrillRoute =
  | { kind: 'country'; countryId: string; hasRegions: boolean }
  | { kind: 'region'; countryId: string; regionId: string }
  /** `back` is where the not-found message links: the country when it is valid, else Progress. */
  | { kind: 'not-found'; back: string };

/**
 * What the URL names. A region id is the full `<country>.<region>` id. A region page needs a
 * region item of that country, one with no places too (so a country without a regions tier and a
 * region of another country are not found). Checking the country list first keeps an unknown
 * country from ever reaching `loadRegions`.
 */
export function resolveDrillRoute(
  curriculum: Curriculum,
  countries: readonly Country[],
  countryId: string,
  regionId?: string,
): DrillRoute {
  const country = countries.find((c) => c.id === countryId);
  if (!country || !curriculum.items.has(countryItemId(countryId))) {
    return { kind: 'not-found', back: '/progress' };
  }
  if (regionId === undefined) {
    return { kind: 'country', countryId, hasRegions: country.hasRegions };
  }
  const region = curriculum.items.get(regionItemId(regionId));
  if (region?.tier !== 'region' || region.countryId !== countryItemId(countryId)) {
    return { kind: 'not-found', back: `/progress/${countryId}` };
  }
  return { kind: 'region', countryId, regionId };
}

/**
 * The display name of every country, every region of each of `regions`' owners and every place,
 * by item id (SCR-C09): what `childRows` and the games' flag reasons take as `names`.
 */
export function itemNames(
  countries: readonly Country[],
  regions: readonly RegionsData[],
  places: readonly Place[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const c of countries) names.set(countryItemId(c.id), c.name);
  for (const owner of regions) for (const r of owner.regions) names.set(regionItemId(r.id), r.name);
  for (const p of places) names.set(placeItemId(p.id), p.name);
  return names;
}

export interface ChildRow {
  itemId: string;
  tier: Tier;
  name: string;
  state: ItemState;
  stateLabel: string;
  /** For a locked item, what unlocks it (SCR-C09): "Master France to unlock"; when the gate also
   * holds France, "Opens once you've mastered France and 60 countries in all, 23 so far"; when
   * France is mastered and its gate is shut, "Opens once you've mastered 60 countries, 23 so far";
   * for a region with no places held only by its siblings (CUR-23), "Opens once you've mastered
   * China's 35 regions with places, 12 so far"; else null. */
  unlockText: string | null;
  /** The region's drill-down page; null for a place. */
  href: string | null;
}

/** A mastered country whose gate is shut waits for the gate alone (SCR-C09). */
export const gateShutText = (gate: number, mastered: number): string =>
  `Opens once you've mastered ${gate} countries, ${mastered} so far`;

/** A country (or a region of one) held by its own mastery and the gate (SCR-C09). */
export const gateAndNameText = (name: string, gate: number, mastered: number): string =>
  `Opens once you've mastered ${name} and ${gate} countries in all, ${mastered} so far`;

/** A region with no places, held only by its siblings (CUR-23). */
export const siblingRegionsText = (countryName: string, total: number, mastered: number): string =>
  `Opens once you've mastered ${countryName}'s ${total} regions with places, ${mastered} so far`;

/**
 * What a locked child of `item` says (SCR-C09), with `masteredCountryCount`, counted once. Mastering
 * `item` unlocks its children unless the gate (CUR-21) also holds `item`: a country whose gate is
 * shut, or a region never answered whose country is mastered with its gate shut. A mastered country
 * whose gate is shut waits for the gate alone.
 */
function unlockText(
  curriculum: Curriculum,
  progress: ProgressMap,
  item: CurriculumItem,
  name: string,
): { text: string; masteredCountries: number } {
  const masteredCountries = masteredCountryCount(curriculum, progress);
  const own = progress[item.id];
  const country = progress[item.countryId];
  // A place has no children, so only a country's or a region's text is ever shown.
  const gate = item.tier === 'place' ? 0 : countryGate(curriculum, item.countryId);
  let text = `Master ${name} to unlock`;
  if (masteredCountries < gate) {
    if (item.tier === 'country' && own && isMastered(own)) {
      text = gateShutText(gate, masteredCountries);
    } else if (
      item.tier === 'country' ||
      (!(own && isIntroduced(own)) && country !== undefined && isMastered(country))
    ) {
      text = gateAndNameText(name, gate, masteredCountries);
    }
  }
  return { text, masteredCountries };
}

/**
 * One row per child of `itemId`, sorted by name: its name, state and, when locked, what
 * unlocks it. `names` maps item ids to display names (an item missing from it shows its id).
 */
export function childRows(
  curriculum: Curriculum,
  progress: ProgressMap,
  itemId: string,
  names: ReadonlyMap<string, string>,
): ChildRow[] {
  const item = curriculum.items.get(itemId);
  if (!item) return [];
  const nameOf = (id: string) => names.get(id) ?? id;
  const unlock = unlockText(curriculum, progress, item, nameOf(itemId));
  const states = itemStates(curriculum, progress, item.children);
  // A locked region with no places under a mastered country whose gate is open is held only by
  // its siblings (CUR-C06), so its text counts them.
  const own = progress[item.id];
  let siblingsText: string | null = null;
  if (
    item.tier === 'country' &&
    own !== undefined &&
    isMastered(own) &&
    unlock.masteredCountries >= countryGate(curriculum, item.id)
  ) {
    const { total, mastered } = regionsWithPlaces(curriculum, progress, item.id);
    siblingsText = siblingRegionsText(nameOf(itemId), total, mastered);
  }
  const rows = item.children.map((childId, i) => {
    const child = curriculum.items.get(childId)!;
    const state = states[i]!;
    const heldBySiblings = siblingsText !== null && child.tier === 'region' && child.children.length === 0;
    return {
      itemId: childId,
      tier: child.tier as Tier, // children are never name items (CUR-C09)
      name: nameOf(childId),
      state,
      stateLabel: STATE_LABELS[state],
      unlockText: state !== 'locked' ? null : heldBySiblings ? siblingsText : unlock.text,
      href:
        child.tier === 'region'
          ? `/progress/${itemKey(item.countryId)}/${itemKey(childId)}`
          : null,
    };
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Splits `items` by whether `at(item)` lies within `frame`'s padded extent (`frameTest`), the
 * country's main part: `onMap` is drawn, `off` is named in the column.
 */
export function splitByFrame<T>(
  frame: AreaFeature,
  items: readonly T[],
  at: (item: T) => LngLat,
): { onMap: T[]; off: T[] } {
  const onMap: T[] = [];
  const off: T[] = [];
  const inside = frameTest(frame);
  for (const item of items) (inside(at(item)) ? onMap : off).push(item);
  return { onMap, off };
}

/** An item named under the map because it is outside its frame. */
export interface OffMapEntry {
  id: string;
  name: string;
  /** A region (which may have a page) rather than a place (which has none). */
  isRegion: boolean;
}

/** `entries` sorted alphabetically by name, for the "Not on this map" line. */
export const sortOffMap = (entries: readonly OffMapEntry[]): OffMapEntry[] =>
  [...entries].sort((a, b) => a.name.localeCompare(b.name));

/** A place on the drill-down globe. */
export interface PlaceDot {
  id: string;
  name: string;
  at: LngLat;
}

/** What the drill-down globe draws (`features`, `dots`) and the column names instead (`offMap`). */
export interface DrillGlobe {
  features: (CountryFeature | RegionFeature)[];
  dots: PlaceDot[];
  offMap: OffMapEntry[];
}

export function drillGlobe({
  places,
  countryId,
  outline,
  regions,
  route,
}: {
  places: readonly Place[];
  countryId: string;
  outline: CountryFeature;
  regions: RegionsData | null;
  route: { kind: 'country' } | { kind: 'region'; regionId: string };
}): DrillGlobe {
  const countryPlaces = places.filter((p) => p.country === countryId);
  const placeDots = (ps: readonly Place[]): PlaceDot[] =>
    ps.map((p) => ({ id: p.id, name: p.name, at: [p.lng, p.lat] }));
  if (route.kind === 'region') {
    return {
      features: (regions?.features ?? []).filter((f) => f.id === route.regionId),
      dots: placeDots(countryPlaces.filter((p) => p.region === route.regionId)),
      offMap: [],
    };
  }
  // The country page is about the main part of the country, as the exercises are: outlying
  // regions and places (overseas, far islands) are not drawn, and are named in the column.
  const frame = mainPart(outline);
  if (regions) {
    const split = splitByFrame(frame, regions.features, answerPoint);
    const offMap = split.off.map((f) => ({ id: f.id, name: f.properties.name, isRegion: true }));
    return { features: split.onMap, dots: [], offMap };
  }
  const split = splitByFrame(frame, placeDots(countryPlaces), (d) => d.at);
  const offMap = split.off.map((d) => ({ id: d.id, name: d.name, isRegion: false }));
  return { features: [outline], dots: split.onMap, offMap };
}

/** What the page of an item with no children says: a region has no places to learn, a country no
 * regions or places (SCR-14). */
export const noChildrenText = (tier: Tier): string =>
  tier === 'region' ? 'No places to learn here.' : 'No regions or places to learn here.';

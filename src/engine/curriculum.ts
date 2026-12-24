import { overseasItems } from './overseas';
// The country -> region -> place tree, which items are unlocked, and the order new items arrive in.

import {
  DEEPER_TIER_ORDER_OFFSET,
  DIFFICULTY_LEVELS,
  DIFFICULTY_MEAN_LEVEL_WEIGHT,
  GATE_EARLY_COUNTRIES,
  GATE_WAVE1_MASTERED_COUNTRIES,
  GATE_WAVE1_MIN_PLACES,
  GATE_WAVE2_MASTERED_COUNTRIES,
} from './config';
import { compareIds } from './compare';
import { isIntroduced, isLearned, isMastered, isStudied, type ProgressMap } from './srs';
import type { Country, Place, Region } from './types';

export type Tier = 'country' | 'region' | 'place';
/** A curriculum item's tier: the three `Tier`s, and `name` for a country's name card (CUR-C09). */
export type ItemTier = Tier | 'name';

export interface CurriculumItem {
  /** Namespaced: `country:<id>`, `region:<id>`, `place:<id>` or `name:<country id>`. */
  readonly id: string;
  readonly tier: ItemTier;
  /** Namespaced id of the item whose mastery unlocks this one; null for countries. */
  readonly parent: string | null;
  /** Namespaced ids of the items this one unlocks, in input order. */
  readonly children: readonly string[];
  /** Namespaced id of the owning country (itself for a country). */
  readonly countryId: string;
  /** A place's `level`. A country's is its band (1-DIFFICULTY_LEVELS) among all countries, a
   * region's its band among its country's regions (`bandDifficulty`); a region with no places has
   * DIFFICULTY_LEVELS, a country with no places Infinity. */
  readonly difficulty: number;
  /** `[lng, lat]`: a place's point, or the spherical mean of a country's or region's places; null
   * for a country or region with no places. */
  readonly center: readonly [number, number] | null;
  /** The underlying place, for place items. */
  readonly place?: Readonly<Place>;
}

export interface Curriculum {
  readonly items: ReadonlyMap<string, CurriculumItem>;
  /** Total number of places per country item id, unfiltered. */
  readonly countryPlaceCount: ReadonlyMap<string, number>;
}

export interface UnlockOptions {
  /**
   * maptap `type` values to keep; undefined means every type. Places of other types are left out,
   * and so are regions with no place of a kept type (their due reviews pause too, until the filter
   * changes). Countries are always kept.
   */
  placeTypes?: ReadonlySet<string> | undefined;
}

/** A namespaced item id as the builders make it. Fields and parameters stay `string`: it is assignable to one. */
export type ItemId = `${ItemTier}:${string}`;

export const countryItemId = (id: string): ItemId => `country:${id}`;
export const regionItemId = (id: string): ItemId => `region:${id}`;
/** The data id of a region's country: the region's data id (`<country>.<region>`) before its first `.`, all of it with none. */
export function regionCountryKey(regionId: string): string {
  const dot = regionId.indexOf('.');
  return dot < 0 ? regionId : regionId.slice(0, dot);
}
export const placeItemId = (id: string): ItemId => `place:${id}`;
/** The name card of country `id` (the data id, not the item id). */
export const nameItemId = (id: string): ItemId => `name:${id}`;

const NAME_PREFIX = 'name:';
export const isNameItemId = (id: string): boolean => id.startsWith(NAME_PREFIX);
/** The country item id of a name item id: `name:fr` -> `country:fr`. */
export const nameCountryId = (nameId: string): ItemId =>
  countryItemId(nameId.slice(NAME_PREFIX.length));

const TIERS: Readonly<Record<Tier, true>> = { country: true, region: true, place: true };
const isTier = (s: string): s is Tier => Object.hasOwn(TIERS, s);

/** The tier an item id names: the text before its first `:` when that is a tier, else undefined. */
export function itemTier(id: string): Tier | undefined {
  const prefix = id.slice(0, id.indexOf(':'));
  return id.includes(':') && isTier(prefix) ? prefix : undefined;
}

/** An item id without its tier prefix: everything after the first `:`, the whole id when it has none. */
export function itemKey(id: string): string {
  return id.slice(id.indexOf(':') + 1);
}

/** An item while the tree is being built: `children` and `difficulty` still change. */
type DraftItem = { -readonly [K in keyof CurriculumItem]: CurriculumItem[K] } & {
  children: string[];
};

/** What banding needs of an item's places: how many and their mean level. */
export interface PlaceStats {
  count: number;
  meanLevel: number;
}

/**
 * Difficulty bands for a group of sibling items: each is ranked by
 * `-ln(count) + DIFFICULTY_MEAN_LEVEL_WEIGHT * meanLevel` (ties by id) and the ranking cut into
 * DIFFICULTY_LEVELS equal bands, 1 the easiest. An item with no places gets Infinity.
 */
export function bandDifficulty(stats: ReadonlyMap<string, PlaceStats>): Map<string, number> {
  const out = new Map<string, number>();
  const ranked: { id: string; score: number }[] = [];
  for (const [id, { count, meanLevel }] of stats) {
    if (count === 0) out.set(id, Infinity);
    else ranked.push({ id, score: -Math.log(count) + DIFFICULTY_MEAN_LEVEL_WEIGHT * meanLevel });
  }
  ranked.sort((a, b) => a.score - b.score || compareIds(a.id, b.id));
  ranked.forEach(({ id }, i) =>
    out.set(id, 1 + Math.floor((i * DIFFICULTY_LEVELS) / ranked.length)),
  );
  return out;
}

const RAD = Math.PI / 180;

/** The spherical mean of `[lng, lat]` points (so a group across the antimeridian stays together);
 * null for none. */
function sphericalMean(
  points: readonly (readonly [number, number])[],
): readonly [number, number] | null {
  if (points.length === 0) return null;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [lng, lat] of points) {
    x += Math.cos(lat * RAD) * Math.cos(lng * RAD);
    y += Math.cos(lat * RAD) * Math.sin(lng * RAD);
    z += Math.sin(lat * RAD);
  }
  return [Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD];
}

/**
 * The regions of every country with `hasRegions`, in `countries` order: first each distinct region
 * id its places name, in first-seen order, then every other id in its `regions` list, in that
 * list's order. Places with `region: null` and countries without `hasRegions` contribute nothing.
 */
export function curriculumRegions(
  countries: readonly Pick<Country, 'id' | 'hasRegions' | 'regions'>[],
  places: readonly Pick<Place, 'country' | 'region'>[],
): Pick<Region, 'id' | 'country'>[] {
  const named = new Map<string, Set<string>>();
  for (const p of places) {
    if (p.region === null) continue;
    const list = named.get(p.country) ?? new Set();
    named.set(p.country, list.add(p.region));
  }
  return countries
    .filter((c) => c.hasRegions)
    .flatMap((c) =>
      [...new Set([...(named.get(c.id) ?? []), ...c.regions])].map((id) => ({ id, country: c.id })),
    );
}

/** Throws on a duplicate country, region or place id, an unknown country, or a place without its region.
 * Every region passed in is an item and its country's child; one with no places has no children,
 * no centre and difficulty DIFFICULTY_LEVELS. */
export function buildCurriculum(
  countries: readonly Country[],
  regions: readonly Pick<Region, 'id' | 'country'>[],
  places: readonly Place[],
): Curriculum {
  const items = new Map<string, DraftItem>();
  const countryPlaceCount = new Map<string, number>();
  const hasRegions = new Map<string, boolean>();
  const placesOf = new Map<string, Place[]>();

  for (const c of countries) {
    const id = countryItemId(c.id);
    if (items.has(id)) throw new Error(`Duplicate country id ${c.id}`);
    items.set(id, {
      id,
      tier: 'country',
      parent: null,
      children: [],
      countryId: id,
      difficulty: Infinity,
      center: null,
    });
    countryPlaceCount.set(id, 0);
    hasRegions.set(id, c.hasRegions);
  }
  for (const r of regions) {
    const country = items.get(countryItemId(r.country));
    if (!country) throw new Error(`Region ${r.id} belongs to unknown country ${r.country}`);
    const id = regionItemId(r.id);
    if (items.has(id)) throw new Error(`Duplicate region id ${r.id}`);
    items.set(id, {
      id,
      tier: 'region',
      parent: country.id,
      children: [],
      countryId: country.id,
      difficulty: Infinity,
      center: null,
    });
    country.children.push(id);
  }
  for (const p of places) {
    const countryId = countryItemId(p.country);
    const country = items.get(countryId);
    if (!country) throw new Error(`Place ${p.id} belongs to unknown country ${p.country}`);
    let parent = country;
    if (hasRegions.get(countryId)) {
      const region = p.region === null ? undefined : items.get(regionItemId(p.region));
      if (!region)
        throw new Error(`Place ${p.id} has no known region in regions-tier country ${p.country}`);
      if (region.countryId !== countryId) {
        throw new Error(
          `Place ${p.id} names region ${p.region} of a country other than ${p.country}`,
        );
      }
      parent = region;
    }
    const id = placeItemId(p.id);
    if (items.has(id)) throw new Error(`Duplicate place id ${p.id}`);
    const center = [p.lng, p.lat] as const;
    items.set(id, {
      id,
      tier: 'place',
      parent: parent.id,
      children: [],
      countryId,
      difficulty: p.level,
      center,
      place: p,
    });
    parent.children.push(id);
    countryPlaceCount.set(countryId, (countryPlaceCount.get(countryId) ?? 0) + 1);
    for (const owner of new Set([country, parent])) {
      const list = placesOf.get(owner.id) ?? [];
      list.push(p);
      placesOf.set(owner.id, list);
    }
  }
  const statsOf = (ids: readonly string[]) =>
    new Map(
      ids.map((id): [string, PlaceStats] => {
        const list = placesOf.get(id) ?? [];
        const meanLevel = list.reduce((sum, p) => sum + p.level, 0) / Math.max(1, list.length);
        return [id, { count: list.length, meanLevel }];
      }),
    );
  const setBands = (ids: readonly string[]) => {
    for (const [id, band] of bandDifficulty(statsOf(ids))) {
      const item = items.get(id)!;
      item.difficulty = item.tier === 'region' && band === Infinity ? DIFFICULTY_LEVELS : band;
      item.center = sphericalMean((placesOf.get(id) ?? []).map((p) => [p.lng, p.lat] as const));
    }
  };
  const countryIds = [...items.values()].filter((i) => i.tier === 'country').map((i) => i.id);
  setBands(countryIds);
  for (const id of countryIds) {
    const regionIds = items.get(id)!.children.filter((c) => items.get(c)!.tier === 'region');
    setBands(regionIds);
  }
  for (const id of countryIds) {
    const country = items.get(id)!;
    const nameId = nameItemId(itemKey(id));
    items.set(nameId, {
      id: nameId,
      tier: 'name',
      parent: id,
      children: [],
      countryId: id,
      difficulty: country.difficulty,
      center: country.center,
    });
  }
  return { items, countryPlaceCount };
}

/** Country items that are mastered; progress rows for other ids are ignored. */
export function masteredCountryCount(curriculum: Curriculum, progress: ProgressMap): number {
  let n = 0;
  for (const id in progress) {
    const p = progress[id];
    if (p && curriculum.items.get(id)?.tier === 'country' && isMastered(p)) n++;
  }
  return n;
}

/** `masteredCountryCount`, counted on the first call and reused after; `given` when passed. */
function countOnce(curriculum: Curriculum, progress: ProgressMap, given?: number): () => number {
  let count = given;
  return () => (count ??= masteredCountryCount(curriculum, progress));
}

/** The early country item ids of each curriculum, ranked on first use. */
const earlyCountries = new WeakMap<Curriculum, ReadonlySet<string>>();

/** Whether the country is among the GATE_EARLY_COUNTRIES with the most places (`countryPlaceCount`,
 * ties by id). With fewer than GATE_EARLY_COUNTRIES countries holding places, countries with no
 * places fill the remaining ranks by id, so a small fixture makes every country early (real data
 * never does). Throws for an id that is not a country item. */
export function isEarlyCountry(curriculum: Curriculum, countryItemId: string): boolean {
  if (curriculum.items.get(countryItemId)?.tier !== 'country')
    throw new Error(`Not a country item ${countryItemId}`);
  let early = earlyCountries.get(curriculum);
  if (!early) {
    const count = (id: string) => curriculum.countryPlaceCount.get(id) ?? 0;
    const ranked = [...curriculum.items.values()]
      .filter((i) => i.tier === 'country')
      .map((i) => i.id)
      .sort((a, b) => count(b) - count(a) || compareIds(a, b));
    early = new Set(ranked.slice(0, GATE_EARLY_COUNTRIES));
    earlyCountries.set(curriculum, early);
  }
  return early.has(countryItemId);
}

/** Mastered countries that open a country's children: 0 for an early country (`isEarlyCountry`),
 * else GATE_WAVE1_MASTERED_COUNTRIES for a country with at least GATE_WAVE1_MIN_PLACES places, else
 * GATE_WAVE2_MASTERED_COUNTRIES. Throws for an id that is not a country item. */
export function countryGate(curriculum: Curriculum, countryItemId: string): number {
  if (isEarlyCountry(curriculum, countryItemId)) return 0;
  return (curriculum.countryPlaceCount.get(countryItemId) ?? 0) >= GATE_WAVE1_MIN_PLACES
    ? GATE_WAVE1_MASTERED_COUNTRIES
    : GATE_WAVE2_MASTERED_COUNTRIES;
}

/** Whether enough countries are mastered to open the country's children. Throws for an id that is
 * not a country item. */
export function gateOpen(
  curriculum: Curriculum,
  progress: ProgressMap,
  countryItemId: string,
): boolean {
  return masteredCountryCount(curriculum, progress) >= countryGate(curriculum, countryItemId);
}

/** How many of the country's regions have children (hold places), and how many of those are
 * mastered. Its regions with no children open (CUR-23) once the two are equal. Throws for an id
 * that is not a country item. */
export function regionsWithPlaces(
  curriculum: Curriculum,
  progress: ProgressMap,
  countryItemId: string,
): { total: number; mastered: number } {
  const country = curriculum.items.get(countryItemId);
  if (country?.tier !== 'country') throw new Error(`Not a country item ${countryItemId}`);
  const out = { total: 0, mastered: 0 };
  for (const id of country.children) {
    const child = curriculum.items.get(id)!;
    if (child.tier !== 'region' || child.children.length === 0) continue;
    out.total++;
    const p = progress[id];
    if (p !== undefined && isMastered(p)) out.mastered++;
  }
  return out;
}

/** What `isUnlocked` reads of the progress beyond an item's own row and its parent's, each worked
 * out on first use and reused after. */
interface UnlockContext {
  /** `masteredCountryCount`. */
  masteredCountries: () => number;
  /** Whether every region with children of the country is mastered. */
  regionsMastered: (countryItemId: string) => boolean;
}

function unlockContext(
  curriculum: Curriculum,
  progress: ProgressMap,
  masteredCountries?: number,
): UnlockContext {
  const regionsMastered = new Map<string, boolean>();
  return {
    masteredCountries: countOnce(curriculum, progress, masteredCountries),
    regionsMastered: (countryItemId) => {
      let done = regionsMastered.get(countryItemId);
      if (done === undefined) {
        const regions = regionsWithPlaces(curriculum, progress, countryItemId);
        done = regions.mastered === regions.total;
        regionsMastered.set(countryItemId, done);
      }
      return done;
    },
  };
}

/**
 * A country is unlocked; so is an item that is itself `isIntroduced`, whatever its parent. A name
 * item is also unlocked once its country is mastered, with no gate. Else a region's child is
 * unlocked once the region is mastered, and a country's child once the country is mastered, the
 * country's gate is open and, for a region with no children, every sibling region with children
 * is mastered.
 */
function isUnlocked(
  curriculum: Curriculum,
  progress: ProgressMap,
  item: CurriculumItem,
  ctx: UnlockContext,
): boolean {
  if (item.parent === null) return true;
  const own = progress[item.id];
  if (own !== undefined && isIntroduced(own)) return true;
  const parentProgress = progress[item.parent];
  if (!parentProgress || !isMastered(parentProgress)) return false;
  if (item.tier === 'name') return true;
  if (curriculum.items.get(item.parent)!.tier !== 'country') return true;
  if (ctx.masteredCountries() < countryGate(curriculum, item.parent)) return false;
  return item.tier !== 'region' || item.children.length > 0 || ctx.regionsMastered(item.parent);
}

/**
 * Unlocked items (see `isUnlocked`), mastered and in-progress ones included. With `placeTypes`,
 * places of other types are left out, and so are regions with no place of those types; countries
 * are always kept.
 */
export function unlockedItems(
  curriculum: Curriculum,
  progress: ProgressMap,
  opts: UnlockOptions = {},
): CurriculumItem[] {
  const out: CurriculumItem[] = [];
  const ctx = unlockContext(curriculum, progress);
  for (const item of curriculum.items.values()) {
    const types = opts.placeTypes;
    if (types && item.place && !types.has(item.place.type)) continue;
    if (types && item.tier === 'region') {
      const hasMatch = item.children.some((c) => types.has(curriculum.items.get(c)!.place!.type));
      if (!hasMatch) continue;
    }
    if (!isUnlocked(curriculum, progress, item, ctx)) continue;
    out.push(item);
  }
  return out;
}

function compareNew(curriculum: Curriculum, progress: ProgressMap) {
  const orderOf = (item: CurriculumItem) => {
    const order =
      item.tier === 'country' ||
      (item.tier === 'region' && isEarlyCountry(curriculum, item.countryId))
        ? item.difficulty
        : item.difficulty + DEEPER_TIER_ORDER_OFFSET;
    // Promote detached regions with MapTap places ahead of level-one places after unlocking.
    return item.children.length && overseasItems.has(item.id)
      ? Math.min(order, DEEPER_TIER_ORDER_OFFSET)
      : order;
  };
  return (a: CurriculumItem, b: CurriculumItem): number => {
    // Flagged for study (CUR-27) first, the latest flag first, ties by id.
    const fa = progress[a.id]?.flaggedAt;
    const fb = progress[b.id]?.flaggedAt;
    if (fa !== undefined && fb !== undefined) return fa !== fb ? fb - fa : compareIds(a.id, b.id);
    if (fa !== undefined) return -1;
    if (fb !== undefined) return 1;
    const da = orderOf(a);
    const db = orderOf(b);
    if (da !== db) return da < db ? -1 : 1;
    const ca = curriculum.countryPlaceCount.get(a.countryId) ?? 0;
    const cb = curriculum.countryPlaceCount.get(b.countryId) ?? 0;
    if (ca !== cb) return cb - ca;
    return compareIds(a.id, b.id);
  };
}

/** Unlocked items that are still new: no progress yet, or progress that has never been answered
 * (a fresh or placement-seeded item, see `isIntroduced`). Items flagged for study (`flaggedAt`) come
 * first, the latest flag first, ties by id. Then lowest difficulty first (a place's, and a
 * non-overseas region's outside the early countries (`isEarlyCountry`), counting DEEPER_TIER_ORDER_OFFSET
 * more), then the owning country's place count (descending), then id. */
export function newItems(
  curriculum: Curriculum,
  progress: ProgressMap,
  opts: UnlockOptions = {},
): CurriculumItem[] {
  return unlockedItems(curriculum, progress, opts)
    .filter((item) => {
      const p = progress[item.id];
      return !p || !isIntroduced(p);
    })
    .sort(compareNew(curriculum, progress));
}

export type ItemState = 'locked' | 'new' | 'learning' | 'mastered';

export interface SubtreeProgress {
  /** Descendants of the item (children, grandchildren), not the item itself. */
  total: number;
  mastered: number;
  /** Studied (answered in a session, see `isStudied`) and not mastered. */
  learning: number;
  /** Descendants that are not locked. */
  unlocked: number;
}

export interface TierCount {
  total: number;
  /** Studied and not learned (see `isLearned`). */
  learning: number;
  /** Mastered and not relearning (GRD-28). */
  learned: number;
}

function itemOrThrow(curriculum: Curriculum, itemId: string): CurriculumItem {
  const item = curriculum.items.get(itemId);
  if (!item) throw new Error(`Unknown curriculum item ${itemId}`);
  return item;
}

function stateOf(
  curriculum: Curriculum,
  item: CurriculumItem,
  progress: ProgressMap,
  ctx: UnlockContext,
): ItemState {
  if (!isUnlocked(curriculum, progress, item, ctx)) return 'locked';
  const own = progress[item.id];
  if (own && item.tier !== 'name' && isLearned(own)) return 'mastered';
  if (own && isStudied(own)) return 'learning';
  return 'new';
}

/** Locked while not unlocked (`unlockedItems`' rule, without a place-type filter); else mastered,
 * learning (studied, see `isStudied`) or new. A name item is never mastered. A caller asking for many items can pass
 * `masteredCountries` (`masteredCountryCount` of the same progress), counted once. Throws for an
 * unknown id. */
export function itemState(
  curriculum: Curriculum,
  progress: ProgressMap,
  itemId: string,
  masteredCountries?: number,
): ItemState {
  const item = itemOrThrow(curriculum, itemId);
  return stateOf(
    curriculum,
    item,
    progress,
    unlockContext(curriculum, progress, masteredCountries),
  );
}

/** `itemState` of each id, in order, working out what they share of the progress (the mastered
 * countries, whether a country's regions with places are all mastered) once for them all. Throws
 * for an unknown id. */
export function itemStates(
  curriculum: Curriculum,
  progress: ProgressMap,
  itemIds: readonly string[],
): ItemState[] {
  const ctx = unlockContext(curriculum, progress);
  return itemIds.map((id) => stateOf(curriculum, itemOrThrow(curriculum, id), progress, ctx));
}

/** Counts over every descendant of the item, in one walk of its subtree. `masteredCountries` is as
 * for `itemState`. Throws for an unknown id. */
export function subtreeProgress(
  curriculum: Curriculum,
  progress: ProgressMap,
  itemId: string,
  masteredCountries?: number,
): SubtreeProgress {
  const out: SubtreeProgress = { total: 0, mastered: 0, learning: 0, unlocked: 0 };
  const stack = [...itemOrThrow(curriculum, itemId).children];
  const ctx = unlockContext(curriculum, progress, masteredCountries);
  while (stack.length > 0) {
    const item = curriculum.items.get(stack.pop()!)!;
    const state = stateOf(curriculum, item, progress, ctx);
    out.total++;
    if (state === 'mastered') out.mastered++;
    else if (state === 'learning') out.learning++;
    if (state !== 'locked') out.unlocked++;
    stack.push(...item.children);
  }
  return out;
}

/** `mastered / total`, 0 for an empty subtree. */
export const masteredShare = (s: SubtreeProgress): number =>
  s.total === 0 ? 0 : s.mastered / s.total;

/** Per-tier totals over the curriculum's items, name items skipped; progress rows for other ids are ignored. */
export function tierCounts(curriculum: Curriculum, progress: ProgressMap): Record<Tier, TierCount> {
  const out: Record<Tier, TierCount> = {
    country: { total: 0, learning: 0, learned: 0 },
    region: { total: 0, learning: 0, learned: 0 },
    place: { total: 0, learning: 0, learned: 0 },
  };
  for (const item of curriculum.items.values()) {
    if (item.tier === 'name') continue;
    const count = out[item.tier];
    count.total++;
    const own = progress[item.id];
    if (!own) continue;
    if (isLearned(own)) count.learned++;
    else if (isStudied(own)) count.learning++;
  }
  return out;
}

/** What mastering the item unlocks: its children and their tier; null when it has none. Throws for an unknown id. */
export function unlockedBy(
  curriculum: Curriculum,
  itemId: string,
): { tier: 'region' | 'place'; childIds: string[] } | null {
  const { children } = itemOrThrow(curriculum, itemId);
  if (children.length === 0) return null;
  const tier = curriculum.items.get(children[0]!)!.tier as 'region' | 'place';
  return { tier, childIds: [...children] };
}

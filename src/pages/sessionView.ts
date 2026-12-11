// Plain helpers for the Session page, kept out of the component so they can be unit-tested.

import {
  countryGate,
  isNameItemId,
  itemKey,
  itemTier,
  masteredCountryCount,
  regionsWithPlaces,
  unlockedBy,
  type Curriculum,
} from '../engine/curriculum';
import { GATE_WAVE1_MASTERED_COUNTRIES, GATE_WAVE2_MASTERED_COUNTRIES } from '../engine/config';
import { itemsDone, startRun, type SessionRun } from '../engine/sessionRun';
import type { SessionQuestion } from '../engine/session';
import { dueQuestions } from '../engine/session';
import { applyAnswer, applyNameAnswer, createProgress, isMastered, localDayKey, type ItemProgress, type ProgressMap } from '../engine/srs';
import type { ExerciseResult } from '../exercises/types';
import type { NewAnswer } from '../storage/db';
import type { AnswerEntry } from '../storage/repo';
import { loadSessionRun, type SavedSession } from '../storage/sessionRunStore';

/** A small deterministic 32-bit string hash (FNV-1a). */
function hashOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * The exercise seed for the question at `position` in the session: the item, position and the
 * session's `salt` (chosen once per visit) hashed, so a revisit varies the distractors.
 */
export function questionSeed(itemId: string, position: number, salt: number): number {
  return hashOf(`${salt}:${itemId}:${position}`);
}

/**
 * The item's progress after the learner's answer, and the entry to save for it. A first answer
 * starts from `createProgress`; `tzOffsetMinutes` is minutes east of UTC. The card is scheduled
 * from the later of `now` and its last review; the day key and the answer's `at` use `now`.
 */
export function answerEntry(
  before: ItemProgress | undefined,
  question: SessionQuestion,
  result: ExerciseResult,
  now: Date,
  tzOffsetMinutes: number,
): { after: ItemProgress; entry: AnswerEntry & { answer: NewAnswer } } {
  const dayKey = localDayKey(now, tzOffsetMinutes);
  // ts-fsrs throws when `now` is before the card's last review (a clock that ran ahead), so schedule from the later time.
  const lastReview = before?.cards[question.rung]?.last_review;
  const scheduledAt = lastReview !== undefined && lastReview > now.getTime() ? new Date(lastReview) : now;
  const start = before ?? createProgress(question.itemId, now);
  const after = isNameItemId(question.itemId)
    ? applyNameAnswer(start, result.rating, scheduledAt)
    : applyAnswer(start, question.rung, result.rating, scheduledAt, dayKey);
  return {
    after,
    entry: {
      progress: after,
      answer: {
        itemId: question.itemId,
        rung: question.rung,
        rating: result.rating,
        correct: result.correct,
        timeMs: result.timeMs,
        km: result.km,
        maptapScore: result.maptapScore,
        at: now.getTime(),
        dayKey,
      },
    },
  };
}

/**
 * "Question 3 · 4 of 15 done": the current question's number within the session, and the session's
 * items finished out of those it started with.
 */
export function questionHeader(run: SessionRun): string {
  return `Question ${run.graded + 1} · ${itemsDone(run)} of ${run.itemTotal} done`;
}

/**
 * The countries whose regions the items need drawn: the owner of every region and of
 * every place under a region, in first-seen order. Ids are the bare country ids
 * (`loadRegions`' argument).
 */
export function countriesNeedingRegions(
  curriculum: Curriculum,
  itemIds: readonly string[],
): string[] {
  const needed = new Set<string>();
  for (const itemId of itemIds) {
    const item = curriculum.items.get(itemId);
    if (!item) throw new Error(`Unknown item "${itemId}"`);
    if (item.tier === 'region' || (item.parent !== null && itemTier(item.parent) === 'region')) {
      needed.add(itemKey(item.countryId));
    }
  }
  return [...needed];
}

/**
 * The saved session, or null when its queue is empty and a question has come due since (a fresh
 * session is built), including one for an item the session asked. `due` is only called when the
 * queue is empty.
 */
export function resumable(
  saved: SavedSession | null,
  due: () => readonly SessionQuestion[],
): SavedSession | null {
  if (!saved || saved.run.queue.length > 0) return saved;
  return due().length > 0 ? null : saved;
}

/**
 * The run this tab kept for today, if it can carry on (SES-26, SES-C05): what the Session page
 * resumes and Home offers to continue. The day key is `now`'s local day.
 */
export function keptRun(
  curriculum: Curriculum,
  progress: ProgressMap,
  now: Date,
): SavedSession | null {
  const dayKey = localDayKey(now, -now.getTimezoneOffset());
  return resumable(
    loadSessionRun(dayKey, progress, (id) => curriculum.items.has(id)),
    () => dueQuestions({ curriculum, progress, now }),
  );
}

/**
 * `saved` with `testable` cut to the ids for which `shows` still holds, so a test-out finished
 * since the session was saved is not offered again; `mastered` (the unlock lines) is kept whole.
 */
export function keepTestable(saved: SavedSession, shows: (itemId: string) => boolean): SavedSession {
  return { ...saved, testable: saved.testable.filter(shows) };
}

/** What the session has mastered: the unlock lines' ids, and those with a Test out link. */
export interface SessionMastery {
  mastered: readonly string[];
  testable: readonly string[];
}

/** `mastery` with `itemId` added as mastered, and as testable when `testOut` (answer order kept). */
export function withMastered(mastery: SessionMastery, itemId: string, testOut: boolean): SessionMastery {
  return {
    mastered: [...mastery.mastered, itemId],
    testable: testOut ? [...mastery.testable, itemId] : mastery.testable,
  };
}

/**
 * `mastery` with each country id (`country:…`) in `mastered` that is not yet in `testable` and that
 * `isTestable` now accepts appended to `testable`, in `mastered` order; `mastery` itself when none
 * is. A country mastered while its gate was shut joins `testable` this way once the gate opens.
 */
export function withGateRecheck(mastery: SessionMastery, isTestable: (itemId: string) => boolean): SessionMastery {
  const added = mastery.mastered.filter(
    (id, i) =>
      itemTier(id) === 'country' &&
      !mastery.testable.includes(id) &&
      mastery.mastered.indexOf(id) === i &&
      isTestable(id),
  );
  return added.length === 0 ? mastery : { ...mastery, testable: [...mastery.testable, ...added] };
}

/**
 * The session summary's lines for the items mastered in the session, each with the mastered item's
 * id: "Unlocked: France's regions", "Unlocked: Brittany's places (France)". A region's line names
 * its country, so a region and a country of the same name stay apart. A country whose gate is
 * shut in `progress` gets "United States: its regions open once you've mastered 60 countries (23
 * so far)" instead, and is never testable (`canTestOut` checks the gate). The line of a region
 * whose mastery opened its country's regions with no places (CUR-C06) adds them: "Unlocked:
 * Guangdong's places (China), and China's regions with no places". An item listed twice
 * counts once; one that unlocks nothing is left out. `nameOf` gives the display name of an item id.
 */
export function unlockLines(
  curriculum: Curriculum,
  progress: ProgressMap,
  masteredIds: readonly string[],
  nameOf: (itemId: string) => string,
): { id: string; text: string }[] {
  const lines: { id: string; text: string }[] = [];
  let count: number | undefined;
  const masteredCountries = () => (count ??= masteredCountryCount(curriculum, progress));
  // Whether a region mastered this session opened its country's regions with no places (CUR-C06):
  // the country is mastered with its gate open, has such regions, and every region with places is
  // now mastered. Said once per country, on the first such region's line.
  const hasRegionsWithoutPlaces = (countryId: string): boolean =>
    curriculum.items.get(countryId)!.children.some((c) => {
      const child = curriculum.items.get(c)!;
      return child.tier === 'region' && child.children.length === 0;
    });
  const announced = new Set<string>();
  const opensRegionsWithoutPlaces = (countryId: string): boolean => {
    if (announced.has(countryId)) return false;
    const own = progress[countryId];
    if (own === undefined || !isMastered(own)) return false;
    if (masteredCountries() < countryGate(curriculum, countryId)) return false;
    const hasEmpty = hasRegionsWithoutPlaces(countryId);
    const regions = regionsWithPlaces(curriculum, progress, countryId);
    if (!hasEmpty || regions.mastered < regions.total) return false;
    announced.add(countryId);
    return true;
  };
  for (const id of new Set(masteredIds)) {
    const unlocked = unlockedBy(curriculum, id);
    if (!unlocked) continue;
    const item = curriculum.items.get(id);
    const gate = item?.tier === 'country' ? countryGate(curriculum, id) : 0;
    if (gate > 0 && masteredCountries() < gate) {
      lines.push({
        id,
        text: `${nameOf(id)}: its ${unlocked.tier}s open once you've mastered ${gate} countries (${masteredCountries()} so far)`,
      });
      continue;
    }
    const owner = item?.tier === 'region' ? ` (${nameOf(item.countryId)})` : '';
    const rest =
      item?.tier === 'region' && opensRegionsWithoutPlaces(item.countryId)
        ? `, and ${nameOf(item.countryId)}'s regions with no places`
        : '';
    // A regions-tier country's regions with no places stay locked until its regions with places are mastered (CUR-23).
    const partial = item?.tier === 'country' && hasRegionsWithoutPlaces(id) ? ' with places' : '';
    lines.push({ id, text: `Unlocked: ${nameOf(id)}'s ${unlocked.tier}s${partial}${owner}${rest}` });
  }
  return lines;
}

/**
 * The summary's line for the countries mastered in the session (SES-31): the distinct country ids
 * among `masteredIds`, in answer order, "France and Peru can now be named from the globe.", or no
 * line when there are none. `nameOf` gives a country's display name.
 */
export function nameLines(
  masteredIds: readonly string[],
  nameOf: (itemId: string) => string,
): { id: string; text: string }[] {
  const names = [...new Set(masteredIds)].filter((id) => itemTier(id) === 'country').map(nameOf);
  if (names.length === 0) return [];
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;
  return [{ id: 'names', text: `${list} can now be named from the globe.` }];
}

/**
 * One line per gate count (GATE_WAVE1_MASTERED_COUNTRIES, then GATE_WAVE2_MASTERED_COUNTRIES) the
 * session crossed: `masteredCountryCount(progress)` reaches it, and the count less the session's
 * mastered countries (`masteredIds`) is below it. `opened` is how many mastered countries with
 * children have that gate, and the text names the count and it: "You've mastered 60 countries:
 * regions and places are open for 28 of them". With `opened` 0 the text says instead that the
 * wave's regions and places open as each of its countries is mastered. Its id is `gate:<count>`.
 */
export function gateOpenedLines(
  curriculum: Curriculum,
  progress: ProgressMap,
  masteredIds: readonly string[],
): { id: string; text: string; opened: number }[] {
  const now = masteredCountryCount(curriculum, progress);
  const sessionCountries = [...new Set(masteredIds)].filter((id) => curriculum.items.get(id)?.tier === 'country');
  const before = now - sessionCountries.length;
  const lines: { id: string; text: string; opened: number }[] = [];
  for (const gate of [GATE_WAVE1_MASTERED_COUNTRIES, GATE_WAVE2_MASTERED_COUNTRIES]) {
    if (before >= gate || now < gate) continue;
    let opened = 0;
    for (const item of curriculum.items.values()) {
      const own = progress[item.id];
      if (item.tier !== 'country' || item.children.length === 0 || !own || !isMastered(own)) continue;
      if (countryGate(curriculum, item.id) === gate) opened++;
    }
    const wave = gate === GATE_WAVE1_MASTERED_COUNTRIES ? 'the other countries with 50 or more places' : 'all other countries';
    lines.push({
      id: `gate:${gate}`,
      text:
        opened > 0
          ? `You've mastered ${gate} countries: regions and places are open for ${opened} of them`
          : `You've mastered ${gate} countries: ${wave}' regions and places open as you master each`,
      opened,
    });
  }
  return lines;
}

/** The Session page's state: the run, the answered run awaiting Next, the failure flag, the session's mastery and the progress as of the last answer. */
export interface SessionPageState {
  run: SessionRun;
  /** The run after the current question's answer; it becomes `run` when the learner presses Next. */
  answeredRun: SessionRun | null;
  /** True when the current question's answer could not be recorded and the question is skipped. */
  recordFailed: boolean;
  /** What the session has mastered, saved with the run, so a reload on the summary or mid-session keeps it. */
  mastery: SessionMastery;
  progress: ProgressMap;
}

export type SessionPageAction =
  | { type: 'answered'; progress: ProgressMap; mastery: SessionMastery; answeredRun: SessionRun }
  | { type: 'recordFailed'; answeredRun: SessionRun }
  | { type: 'next' };

/** The page's state on load: a resumed run and mastery, or a new run over `questions`. */
export function initialSessionPageState(
  resumed: SavedSession | null,
  questions: readonly SessionQuestion[],
  progress: ProgressMap,
): SessionPageState {
  return {
    run: resumed?.run ?? startRun(questions),
    answeredRun: null,
    recordFailed: false,
    mastery: { mastered: resumed?.mastered ?? [], testable: resumed?.testable ?? [] },
    progress,
  };
}

export function sessionPageReducer(state: SessionPageState, action: SessionPageAction): SessionPageState {
  switch (action.type) {
    case 'answered':
      return { ...state, progress: action.progress, mastery: action.mastery, answeredRun: action.answeredRun };
    case 'recordFailed':
      return { ...state, recordFailed: true, answeredRun: action.answeredRun };
    case 'next':
      return { ...state, run: state.answeredRun ?? state.run, answeredRun: null, recordFailed: false };
  }
}

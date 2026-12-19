import { Rating } from 'ts-fsrs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerCurrent, startRun, type SessionRun } from '../engine/sessionRun';
import {
  applyAnswer,
  applyNameAnswer,
  createProgress,
  flagNew,
  seedFromPlacement,
  type ItemProgress,
} from '../engine/srs';
import {
  clearFinishedSessionRun,
  clearSessionRun,
  loadSessionRun,
  parseSavedRun,
  saveSessionRun,
} from './sessionRunStore';

const NOW = new Date('2026-03-01T09:00:00Z');
const DAY = '2026-03-01';
const known = (id: string) => id.startsWith('country:');

/** A run one answer in: France was answered and is done; Peru is next at L1. */
function midRun(): {
  run: SessionRun;
  progress: Record<string, ReturnType<typeof createProgress>>;
} {
  const france = applyAnswer(createProgress('country:france', NOW), 1, Rating.Good, NOW, DAY);
  const run = answerCurrent(
    startRun([
      { itemId: 'country:france', rung: 1 },
      { itemId: 'country:peru', rung: 1 },
      { itemId: 'country:spain', rung: 1 },
      { itemId: 'country:italy', rung: 1 },
      { itemId: 'country:chile', rung: 1 },
    ]),
    { correct: true },
  );
  return { run, progress: { 'country:france': france } };
}

/** Progress that `isMastered` accepts. */
const masteredRow = (p: ItemProgress): ItemProgress => ({
  ...p,
  l3PassDays: ['2026-02-27', '2026-02-28'],
});

const saved = (dayKey: string, run: unknown, lists: object = {}) =>
  JSON.stringify({ dayKey, run, ...lists });

describe('parseSavedRun', () => {
  it('[SES-25, SES-C05] resumes a run saved today, queue and counts as they were', () => {
    const { run, progress } = midRun();
    expect(run.queue).toEqual([
      { itemId: 'country:peru', rung: 1 },
      { itemId: 'country:spain', rung: 1 },
      { itemId: 'country:italy', rung: 1 },
      { itemId: 'country:chile', rung: 1 },
    ]);
    expect(parseSavedRun(saved(DAY, run), DAY, progress, known)).toEqual({
      run,
      mastered: [],
      testable: [],
    });
  });

  it('[SES-33] keeps a saved queue as saved: a later flag changes nothing in it', () => {
    const { run, progress } = midRun();
    const flagged = { ...progress, 'place:rome': flagNew(createProgress('place:rome', NOW), NOW) };
    const resumed = parseSavedRun(
      saved(DAY, run),
      DAY,
      flagged,
      (id) => known(id) || id === 'place:rome',
    );
    expect(resumed?.run.queue).toEqual(run.queue);
    expect(resumed?.run.queue.map((q) => q.itemId)).not.toContain('place:rome');
  });

  it('[SES-26, SES-C05] starts afresh for nothing saved, another day, bad JSON or a malformed run', () => {
    const { run, progress } = midRun();
    expect(parseSavedRun(null, DAY, progress, known)).toBeNull();
    expect(parseSavedRun(saved('2026-02-28', run), DAY, progress, known)).toBeNull();
    expect(parseSavedRun('{not json', DAY, progress, known)).toBeNull();
    expect(
      parseSavedRun(
        saved(DAY, { ...run, queue: [{ itemId: 'country:peru', rung: 4 }] }),
        DAY,
        progress,
        known,
      ),
    ).toBeNull();
    expect(parseSavedRun(saved(DAY, { ...run, answered: -1 }), DAY, progress, known)).toBeNull();
    expect(
      parseSavedRun(saved(DAY, { ...run, itemTotal: undefined }), DAY, progress, known),
    ).toBeNull();
  });

  it('[SES-26, SES-C05] starts afresh for a run saved in the old round format, and keeps the new field names', () => {
    const { run, progress } = midRun();
    expect(run).toMatchObject({ graded: 1, correct: 1 });
    const old = {
      ...run,
      graded: undefined,
      correct: undefined,
      answeredInRound: 1,
      correctInRound: 1,
      roundTotal: 2,
    };
    expect(parseSavedRun(saved(DAY, old), DAY, progress, known)).toBeNull();
    expect(
      parseSavedRun(saved(DAY, { ...run, graded: undefined }), DAY, progress, known),
    ).toBeNull();
    expect(parseSavedRun(saved(DAY, { ...run, correct: 1.5 }), DAY, progress, known)).toBeNull();
  });

  it('[SES-26, SES-C05] starts afresh when nothing is left to ask and nothing was answered', () => {
    const { run, progress } = midRun();
    expect(
      parseSavedRun(saved(DAY, { ...run, queue: [], answered: 0 }), DAY, progress, known),
    ).toBeNull();
  });

  it('[SES-25, SES-C05] returns an empty queue after answers: the last summary of the day', () => {
    const { run, progress } = midRun();
    const done = { ...run, queue: [] };
    const lists = { mastered: ['country:france'], testable: ['country:france'] };
    const backed = {
      'country:france': masteredRow(progress['country:france']!),
      'country:peru': createProgress('country:peru', NOW),
    };
    expect(parseSavedRun(saved(DAY, done, lists), DAY, backed, known)).toEqual({
      run: done,
      ...lists,
    });
  });

  it('[SES-25, SES-C05] reads mastered and testable as saved, and a missing list as empty', () => {
    const { run, progress } = midRun();
    const lists = { mastered: ['country:france', 'country:peru'], testable: ['country:peru'] };
    const backed = {
      'country:france': masteredRow(progress['country:france']!),
      'country:peru': masteredRow(createProgress('country:peru', NOW)),
    };
    expect(parseSavedRun(saved(DAY, run, lists), DAY, backed, known)).toEqual({ run, ...lists });
    expect(
      parseSavedRun(saved(DAY, run, { mastered: ['country:peru'] }), DAY, backed, known),
    ).toEqual({
      run,
      mastered: ['country:peru'],
      testable: [],
    });
    expect(parseSavedRun(saved(DAY, run, { testable: [] }), DAY, backed, known)?.mastered).toEqual(
      [],
    );
  });

  it('[SES-26, SES-C05] starts afresh for a mastered or testable list that is not valid', () => {
    const { run, progress } = midRun();
    const parse = (lists: object) => parseSavedRun(saved(DAY, run, lists), DAY, progress, known);
    expect(parse({ mastered: 'country:france' })).toBeNull();
    expect(parse({ mastered: ['country:france', 3] })).toBeNull();
    expect(parse({ mastered: ['region:x.y'] })).toBeNull();
    expect(parse({ testable: {} })).toBeNull();
    expect(parse({ mastered: ['country:france'], testable: [7] })).toBeNull();
    expect(parse({ mastered: ['country:france'], testable: ['country:peru'] })).toBeNull();
    expect(parse({ testable: ['country:peru'] })).toBeNull();
  });

  it('[SES-25, SES-C05] leaves out an unlock the saved progress does not back', () => {
    const { run, progress } = midRun();
    const lists = {
      mastered: ['country:france', 'country:peru'],
      testable: ['country:france', 'country:peru'],
    };
    const backed = {
      ...progress,
      'country:peru': masteredRow(createProgress('country:peru', NOW)),
    };
    // France's mastering answer was not saved (not mastered in progress); Peru's was.
    expect(parseSavedRun(saved(DAY, run, lists), DAY, backed, known)).toEqual({
      run,
      mastered: ['country:peru'],
      testable: ['country:peru'],
    });
    // No row at all for Peru: left out too.
    expect(parseSavedRun(saved(DAY, run, lists), DAY, progress, known)).toEqual({
      run,
      mastered: [],
      testable: [],
    });
  });

  it('[SES-26, SES-C05] starts afresh when nothing is left to ask and an item asked has no progress', () => {
    const { run, progress } = midRun();
    const done = { ...run, queue: [], asks: { ...run.asks, 'country:peru': 1 } };
    // Peru was asked but has no row: reset since, or its answer was never recorded.
    expect(parseSavedRun(saved(DAY, done), DAY, progress, known)).toBeNull();
    expect(parseSavedRun(saved(DAY, done), DAY, {}, known)).toBeNull();
    const backed = { ...progress, 'country:peru': createProgress('country:peru', NOW) };
    expect(parseSavedRun(saved(DAY, done), DAY, backed, known)).toEqual({
      run: done,
      mastered: [],
      testable: [],
    });
  });

  it('[SES-26] starts afresh when the progress can no longer answer a queued question', () => {
    const spain = seedFromPlacement('country:spain', 'untestedAtOrBelow', NOW, DAY);
    const atL2 = startRun([{ itemId: 'country:spain', rung: 2 }]);
    expect(parseSavedRun(saved(DAY, atL2), DAY, { 'country:spain': spain }, known)).toEqual({
      run: atL2,
      mastered: [],
      testable: [],
    });
    // Reset since: Spain has no row, so its L2 question cannot be answered.
    expect(parseSavedRun(saved(DAY, atL2), DAY, {}, known)).toBeNull();
    // An item the curriculum no longer has.
    const { run, progress } = midRun();
    expect(parseSavedRun(saved(DAY, run), DAY, progress, (id) => id !== 'country:peru')).toBeNull();
  });
});

describe('[SES-C05] the saved run in sessionStorage', () => {
  const KEY = 'geography-trainer:session-run';

  /** A Map-backed stand-in for the tab's sessionStorage (the specs run in node, which has none). */
  function memoryStorage() {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves { dayKey, run, mastered, testable } as JSON under its key, loads it back, and clears it', () => {
    const storage = memoryStorage();
    vi.stubGlobal('sessionStorage', storage);
    const { run, progress: mid } = midRun();
    const progress = { 'country:france': masteredRow(mid['country:france']!) };
    const lists = { mastered: ['country:france'], testable: ['country:france'] };
    saveSessionRun(DAY, run, lists.mastered, lists.testable);
    expect([...storage.items.keys()]).toEqual([KEY]);
    expect(JSON.parse(storage.items.get(KEY)!)).toEqual({ dayKey: DAY, run, ...lists });
    expect(loadSessionRun(DAY, progress, known)).toEqual({ run, ...lists });
    // Empty lists save and load back as empty.
    saveSessionRun(DAY, run, [], []);
    expect(loadSessionRun(DAY, progress, known)).toEqual({ run, mastered: [], testable: [] });
    clearSessionRun();
    expect(storage.items.size).toBe(0);
    expect(loadSessionRun(DAY, progress, known)).toBeNull();
  });

  it('[SES-26] starts afresh, without throwing, when storage is missing or refuses access', () => {
    const { run, progress } = midRun();
    vi.stubGlobal('sessionStorage', undefined);
    expect(loadSessionRun(DAY, progress, known)).toBeNull();
    const refuses = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('sessionStorage', { getItem: refuses, setItem: refuses, removeItem: refuses });
    expect(() => saveSessionRun(DAY, run, [], [])).not.toThrow();
    expect(loadSessionRun(DAY, progress, known)).toBeNull();
    expect(() => clearSessionRun()).not.toThrow();
  });
});

describe('[PLC-C10] clearFinishedSessionRun', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const KEY = 'geography-trainer:session-run';
  const stubStorage = () => {
    const items = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
    return items;
  };

  it('[PLC-C10] clears a kept run whose queue is empty, and keeps one with questions left', () => {
    const items = stubStorage();
    const { run } = midRun();
    saveSessionRun(DAY, run, [], []);
    clearFinishedSessionRun();
    expect(items.has(KEY)).toBe(true);
    saveSessionRun(DAY, { ...run, queue: [] }, [], []);
    clearFinishedSessionRun();
    expect(items.size).toBe(0);
  });

  it('[PLC-C10] does not throw with nothing saved, unreadable text or no storage', () => {
    const items = stubStorage();
    expect(() => clearFinishedSessionRun()).not.toThrow();
    items.set(KEY, '{not json');
    expect(() => clearFinishedSessionRun()).not.toThrow();
    vi.stubGlobal('sessionStorage', undefined);
    expect(() => clearFinishedSessionRun()).not.toThrow();
  });
});

describe('[SES-32, SES-C05] a saved run with a name question', () => {
  const nameCard = applyNameAnswer(createProgress('name:france', NOW), Rating.Good, NOW);
  const knownNames = (id: string) => id.startsWith('country:') || id.startsWith('name:');
  const run = startRun([
    { itemId: 'name:peru', rung: 1 },
    { itemId: 'name:france', rung: 1 },
    { itemId: 'country:chile', rung: 1 },
  ]);

  it('resumes with a new name card (no progress) or a due one (its rung-1 card) next, as it was', () => {
    const progress = { 'name:france': nameCard };
    expect(parseSavedRun(saved(DAY, run), DAY, progress, knownNames)).toEqual({
      run,
      mastered: [],
      testable: [],
    });
    const dueFirst = answerCurrent(run, { correct: true });
    expect(dueFirst.queue[0]).toEqual({ itemId: 'name:france', rung: 1 });
    expect(parseSavedRun(saved(DAY, dueFirst), DAY, progress, knownNames)?.run).toEqual(dueFirst);
  });

  it('starts afresh when the name card is no longer a known item, or its card is gone', () => {
    expect(parseSavedRun(saved(DAY, run), DAY, {}, known)).toBeNull();
    const noCard = { ...nameCard, cards: {} };
    expect(parseSavedRun(saved(DAY, run), DAY, { 'name:france': noCard }, knownNames)).toBeNull();
  });
});

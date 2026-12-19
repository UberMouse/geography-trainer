import { describe, expect, it } from 'vitest';
import {
  answerPlacement,
  finishPlacement,
  nextQuestion,
  startPlacement,
  type PlacementResult,
} from '../engine/placement';
import type { PlacementOutcome } from '../engine/srs';
import {
  emptyPoolText,
  initialPlacementRunState,
  placementHeader,
  placementRunReducer,
  resultLines,
  saveFailureText,
  type PlacementTier,
} from './placementView';

/** A result with the given number of items of each outcome. */
function result(
  estimate: number,
  n: {
    passed?: number;
    known?: number;
    close?: number;
    below?: number;
    failed?: number;
    above?: number;
  },
): PlacementResult {
  const outcomes: Record<string, PlacementOutcome> = {};
  const add = (count: number | undefined, outcome: PlacementOutcome) => {
    for (let i = 0; i < (count ?? 0); i++) outcomes[`${outcome}:${i}`] = outcome;
  };
  add(n.passed, 'passed');
  add(n.known, 'likelyKnown');
  add(n.close, 'close');
  add(n.below, 'untestedAtOrBelow');
  add(n.failed, 'failed');
  add(n.above, 'aboveEstimate');
  return { estimate, outcomes, confidence: {} };
}

describe('[PLC-18] placementHeader', () => {
  it('counts the question being asked, out of the maximum', () => {
    expect(placementHeader(0, 50)).toBe('Placement: question 1 of up to 20');
    expect(placementHeader(6, 20)).toBe('Placement: question 7 of up to 20');
  });

  it('caps the total at the number of askable items', () => {
    expect(placementHeader(0, 3)).toBe('Placement: question 1 of up to 3');
  });
});

describe('[PLC-19] saveFailureText', () => {
  it('is null when nothing failed', () => {
    expect(saveFailureText([])).toBeNull();
  });

  it('words one failure for an answer and several for a count, with the latest error', () => {
    expect(saveFailureText([{ itemId: 'country:peru', message: 'disk full' }])).toBe(
      '1 answer could not be saved: disk full. Finish the test to save it.',
    );
    expect(
      saveFailureText([
        { itemId: 'country:peru', message: 'disk full' },
        { itemId: 'country:chile', message: 'quota' },
      ]),
    ).toBe('2 answers could not be saved: quota. Finish the test to save them.');
  });

  it('adds no second full stop when the error already ends a sentence', () => {
    expect(saveFailureText([{ itemId: 'country:peru', message: 'Disk full.' }])).toBe(
      '1 answer could not be saved: Disk full. Finish the test to save it.',
    );
  });
});

describe('[PLC-21] emptyPoolText', () => {
  it('names the tier in the singular', () => {
    expect(emptyPoolText('countries')).toBe(
      'There is nothing left to place: every country is already placed or being studied.',
    );
    expect(emptyPoolText('regions')).toBe(
      'There is nothing left to place: every region is already placed or being studied.',
    );
    expect(emptyPoolText('places')).toBe(
      'There is nothing left to place: every place is already placed or being studied.',
    );
  });

  it('says what was started in the country or region being tested out of', () => {
    expect(emptyPoolText('regions', 'France')).toBe(
      "There is nothing left to test: all of France's regions are already placed or being studied.",
    );
    expect(emptyPoolText('places', 'Bretagne')).toBe(
      "There is nothing left to test: all of Bretagne's places are already placed or being studied.",
    );
  });
});

describe('[PLC-20] resultLines', () => {
  it('says what each group of countries does, with many', () => {
    expect(
      resultLines(result(5, { passed: 4, below: 12, failed: 1, above: 30 }), 'countries'),
    ).toEqual([
      'Your level: 5 of 8.',
      '4 countries you got right come back within a couple of days to confirm.',
      '12 countries you probably know start at tapping on a bordered map.',
      'The other 31 start from the beginning.',
    ]);
  });

  it('says what the likely-known and close countries do', () => {
    expect(
      resultLines(
        result(6, { passed: 9, known: 120, close: 3, below: 10, failed: 2, above: 90 }),
        'countries',
      ),
    ).toEqual([
      'Your level: 6 of 8.',
      '9 countries you got right come back within a couple of days to confirm.',
      '120 countries you very likely know come back one at a time over the next few weeks to confirm.',
      '13 countries you were close on or probably know start at tapping on a bordered map.',
      'The other 92 start from the beginning.',
    ]);
    expect(resultLines(result(0, { close: 2, failed: 3 }), 'countries')).toEqual([
      'No level placed yet.',
      '2 countries you were close on start at tapping on a bordered map.',
      'The other 3 start from the beginning.',
    ]);
  });

  it('pluralises a count of one', () => {
    expect(resultLines(result(3, { passed: 1, below: 1, above: 1 }), 'countries')).toEqual([
      'Your level: 3 of 8.',
      '1 country you got right comes back within a couple of days to confirm.',
      '1 country you probably know starts at tapping on a bordered map.',
      'The other 1 starts from the beginning.',
    ]);
  });

  it('leaves out a line whose count is zero', () => {
    expect(resultLines(result(2, { passed: 2 }), 'countries')).toEqual([
      'Your level: 2 of 8.',
      '2 countries you got right come back within a couple of days to confirm.',
    ]);
    expect(resultLines(result(4, { below: 3 }), 'countries')).toEqual([
      'Your level: 4 of 8.',
      '3 countries you probably know start at tapping on a bordered map.',
    ]);
    expect(resultLines(result(4, { failed: 2 }), 'countries')).toEqual([
      'Your level: 4 of 8.',
      'The other 2 start from the beginning.',
    ]);
  });

  it('words an estimate of 0 with nothing placed as the single line', () => {
    expect(resultLines(result(0, {}), 'countries')).toEqual([
      'No level placed yet: everything starts from the beginning.',
    ]);
    expect(resultLines(result(0, { failed: 3, above: 5 }), 'countries')).toEqual([
      'No level placed yet: everything starts from the beginning.',
    ]);
  });

  it('words an estimate of 0 with something placed or left over as no level yet, then the rest', () => {
    expect(resultLines(result(0, { below: 1, failed: 3, above: 5 }), 'countries')).toEqual([
      'No level placed yet.',
      '1 country you probably know starts at tapping on a bordered map.',
      'The other 8 start from the beginning.',
    ]);
    expect(resultLines(result(0, { passed: 1, below: 2, failed: 1 }), 'countries')).toEqual([
      'No level placed yet.',
      '1 country you got right comes back within a couple of days to confirm.',
      '2 countries you probably know start at tapping on a bordered map.',
      'The other 1 starts from the beginning.',
    ]);
  });

  it.each<[PlacementTier, string, string]>([
    ['countries', 'country', 'countries'],
    ['regions', 'region', 'regions'],
    ['places', 'place', 'places'],
  ])('[PLC-23] names the %s tier', (tier, one, many) => {
    const lines = resultLines(result(6, { passed: 1, below: 2 }), tier);
    expect(lines[1]).toBe(`1 ${one} you got right comes back within a couple of days to confirm.`);
    expect(lines[2]).toBe(`2 ${many} you probably know start at tapping on a bordered map.`);
  });
});

describe('[PLC-10, PLC-12, PLC-19, PLC-20] placementRunReducer', () => {
  const rng = () => 0.5;
  const pool = [1, 2, 3, 4].map((level) => ({ itemId: `i${level}`, level, area: 'europe' }));
  const first = nextQuestion(startPlacement(pool, rng), rng)!;
  const asking = initialPlacementRunState(first);
  const answered = answerPlacement(first.state, first.question.itemId, 1);
  const revealed = placementRunReducer(asking, { type: 'answer', answered, credit: 1 });
  const result = finishPlacement(answered);
  const ended = placementRunReducer(revealed, { type: 'end', result });
  const phaseOf = (run: typeof asking) => run.phase;

  it('starts asking the first question, or on nothing when there is none', () => {
    expect(phaseOf(asking)).toEqual({ kind: 'asking', ...first });
    expect(initialPlacementRunState(null)).toEqual({ phase: { kind: 'nothing' }, failedSaves: [] });
  });

  it('reveals an answer on the same state and question', () => {
    const phase = phaseOf(revealed);
    expect(phase).toEqual({
      kind: 'revealed',
      state: first.state,
      question: first.question,
      answered,
      credit: 1,
    });
    if (phase.kind !== 'revealed') throw new Error('expected revealed');
    expect(phase.state).toBe(first.state);
    expect(phase.question).toBe(first.question);
  });

  it('asks the following question after a reveal', () => {
    const following = nextQuestion(answered, rng)!;
    expect(phaseOf(placementRunReducer(revealed, { type: 'next', following }))).toEqual({
      kind: 'asking',
      ...following,
    });
  });

  it('ends from a question or from a reveal, saving', () => {
    expect(phaseOf(ended)).toEqual({ kind: 'ended', result, saving: { status: 'saving' } });
    expect(phaseOf(placementRunReducer(asking, { type: 'end', result }))).toEqual(phaseOf(ended));
  });

  it('walks the saving status: failed, retry, saved', () => {
    const failed = placementRunReducer(ended, { type: 'saveFailed', error: 'disk full' });
    expect(phaseOf(failed)).toMatchObject({
      kind: 'ended',
      saving: { status: 'failed', error: 'disk full' },
    });
    const retrying = placementRunReducer(failed, { type: 'retry' });
    expect(phaseOf(retrying)).toMatchObject({ saving: { status: 'saving' } });
    expect(phaseOf(placementRunReducer(retrying, { type: 'saved' }))).toMatchObject({
      saving: { status: 'saved' },
    });
  });

  it('appends a failed answer save in a question and after the test ended', () => {
    const one = placementRunReducer(asking, {
      type: 'answerSaveFailed',
      itemId: 'a',
      message: 'x',
    });
    expect(one.failedSaves).toEqual([{ itemId: 'a', message: 'x' }]);
    expect(one.phase).toBe(asking.phase);
    const two = placementRunReducer(
      placementRunReducer(ended, { type: 'answerSaveFailed', itemId: 'a', message: 'x' }),
      { type: 'answerSaveFailed', itemId: 'b', message: 'y' },
    );
    expect(two.phase).toBe(ended.phase);
    expect(two.failedSaves.map((f) => f.itemId)).toEqual(['a', 'b']);
  });

  it('returns the same state for an action that does not fit the phase', () => {
    const following = nextQuestion(answered, rng)!;
    expect(placementRunReducer(ended, { type: 'answer', answered, credit: 1 })).toBe(ended);
    expect(placementRunReducer(asking, { type: 'next', following })).toBe(asking);
    expect(
      placementRunReducer(asking, { type: 'answer', answered: first.state, credit: 0 }).phase.kind,
    ).toBe('revealed');
    expect(placementRunReducer(revealed, { type: 'answer', answered, credit: 1 })).toBe(revealed);
    expect(placementRunReducer(ended, { type: 'end', result })).toBe(ended);
    expect(placementRunReducer(ended, { type: 'retry' })).toBe(ended);
    expect(placementRunReducer(asking, { type: 'saved' })).toBe(asking);
    expect(placementRunReducer(asking, { type: 'saveFailed', error: 'x' })).toBe(asking);
    const nothing = initialPlacementRunState(null);
    expect(placementRunReducer(nothing, { type: 'end', result })).toBe(nothing);
  });
});

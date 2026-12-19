import { describe, expect, it } from 'vitest';
import { applyAnswer, createProgress, seedFromPlacement, type ItemProgress } from '../engine/srs';
import { buildCurriculum } from '../engine/curriculum';
import type { Country } from '../engine/types';
import { startRun } from '../engine/sessionRun';
import type { SavedSession } from '../storage/sessionRunStore';
import { itemsLeft, newTodayText, offersPlacement, showsPlacementOffer } from './homeView';

const NOW = new Date('2026-03-04T23:30:00Z');

const countries: Country[] = ['france', 'peru'].map((id) => ({
  id,
  name: id,
  places: 1,
  hasRegions: false,
  regions: [],
}));
const curriculum = buildCurriculum(
  countries,
  [],
  countries.map((c) => ({
    id: `${c.id}-city`,
    name: c.id,
    country: c.id,
    region: null,
    lat: 0,
    lng: 0,
    type: 'city' as const,
    level: 2,
  })),
);

const started = (id: string): ItemProgress =>
  applyAnswer(createProgress(id, NOW), 1, 3, NOW, '2026-03-04');

describe('[SCR-05, SCR-C06] offersPlacement', () => {
  it('offers while no item has been started', () => {
    expect(offersPlacement(curriculum, {})).toBe(true);
    // A row with no answered card (a fresh or L2-seeded record) is not a started item.
    expect(
      offersPlacement(curriculum, { 'country:france': createProgress('country:france', NOW) }),
    ).toBe(true);
  });

  it('keeps offering when only placement seeds exist', () => {
    const seed = seedFromPlacement('country:france', 'passed', NOW, '2026-03-04');
    expect(offersPlacement(curriculum, { 'country:france': seed })).toBe(true);
  });

  it('stops offering when every country already has a seed row', () => {
    const seeds = Object.fromEntries(
      ['country:france', 'country:peru'].map((id) => [
        id,
        seedFromPlacement(id, 'passed', NOW, '2026-03-04'),
      ]),
    );
    expect(offersPlacement(curriculum, seeds)).toBe(false);
  });

  it('stops offering once a passed seed is answered in a session', () => {
    const seed = seedFromPlacement('country:france', 'passed', NOW, '2026-03-04');
    const studied = applyAnswer(seed, 3, 3, NOW, '2026-03-04');
    expect(offersPlacement(curriculum, { 'country:france': studied })).toBe(false);
  });

  it('stops offering once an item is answered in a session', () => {
    expect(offersPlacement(curriculum, { 'country:france': started('country:france') })).toBe(
      false,
    );
  });
});

describe('[SCR-05, SCR-C06] showsPlacementOffer', () => {
  const countriesMarker = new Set(['placement:countries']);

  it('offers while offersPlacement holds and no marker exists', () => {
    expect(showsPlacementOffer(curriculum, {}, new Set())).toBe(true);
  });

  it('hides once the countries test has a marker, even if offersPlacement holds', () => {
    expect(offersPlacement(curriculum, {})).toBe(true);
    expect(showsPlacementOffer(curriculum, {}, countriesMarker)).toBe(false);
  });

  it('ignores the markers of test-outs', () => {
    expect(showsPlacementOffer(curriculum, {}, new Set(['placement:country:france']))).toBe(true);
  });

  it('stays hidden when offersPlacement fails, marker or not', () => {
    const progress = { 'country:france': started('country:france') };
    expect(showsPlacementOffer(curriculum, progress, new Set())).toBe(false);
    expect(showsPlacementOffer(curriculum, progress, countriesMarker)).toBe(false);
  });
});

describe('[SCR-02, SCR-C06] newTodayText', () => {
  it('reads N of cap while within the limit', () => {
    expect(newTodayText(0, 5)).toBe('0 of 5 new today');
    expect(newTodayText(5, 5)).toBe('5 of 5 new today');
  });
  it('names the limit once more were started than it allows', () => {
    expect(newTodayText(10, 5)).toBe('10 new today (limit 5)');
  });
});

describe('[SCR-03, SCR-C06] itemsLeft', () => {
  const kept = (queue: { itemId: string; rung: 1 | 2 | 3 }[]): SavedSession => ({
    run: startRun(queue),
    mastered: [],
    testable: [],
  });

  it('counts the session items left: the item total less those done', () => {
    const saved = kept([
      { itemId: 'country:france', rung: 1 },
      { itemId: 'country:peru', rung: 1 },
    ]);
    expect(itemsLeft(saved)).toBe(2);
    // An item queued again counts once, and a finished item (itemTotal above the queue's items) not at all.
    const again = kept([
      { itemId: 'country:france', rung: 1 },
      { itemId: 'country:france', rung: 2 },
    ]);
    expect(itemsLeft({ ...again, run: { ...again.run, itemTotal: 3 } })).toBe(1);
  });

  it('offers nothing when no session is kept or the kept one has no questions left', () => {
    expect(itemsLeft(null)).toBeNull();
    expect(itemsLeft(kept([]))).toBeNull();
  });
});

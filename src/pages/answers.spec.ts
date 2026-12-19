import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import { applyNameAnswer, createProgress } from '../engine/srs';
import type { ExerciseResult } from '../exercises/types';
import { answerEntry, questionSeed } from './answers';

describe('[SES-17] questionSeed', () => {
  it('is stable, and differs by item, by position and by salt', () => {
    expect(questionSeed('country:france', 3, 7)).toBe(questionSeed('country:france', 3, 7));
    expect(questionSeed('country:france', 3, 7)).not.toBe(questionSeed('country:france', 4, 7));
    expect(questionSeed('country:france', 3, 7)).not.toBe(questionSeed('country:spain', 3, 7));
    expect(questionSeed('country:france', 3, 7)).not.toBe(questionSeed('country:france', 3, 8));
  });

  it('[SES-C06] is 32-bit FNV-1a of salt, item and position', () => {
    expect(questionSeed('country:france', 3, 7)).toBe(49630588);
  });
});

describe('[SES-16, SES-C06] answerEntry', () => {
  const question = { itemId: 'country:france', rung: 1 as const };
  const result: ExerciseResult = { rating: Rating.Good, correct: true, timeMs: 1234 };
  const now = new Date('2026-03-10T23:30:00Z');

  it('starts a fresh item from createProgress and stamps the answer with now', () => {
    const { after, entry } = answerEntry(undefined, question, result, now, 0);
    expect(after.itemId).toBe('country:france');
    expect(entry.progress).toBe(after);
    expect(entry.answer).toMatchObject({
      itemId: 'country:france',
      rung: 1,
      rating: Rating.Good,
      correct: true,
      timeMs: 1234,
      at: now.getTime(),
    });
  });

  it('builds on existing progress', () => {
    const before = createProgress('country:france', new Date('2026-03-01T00:00:00Z'));
    const { after } = answerEntry(before, question, result, now, 0);
    expect(after).not.toBe(before);
    expect(after.itemId).toBe(before.itemId);
  });

  it('answers a card whose last review is after now without throwing', () => {
    const early = new Date('2026-03-01T00:00:00Z');
    const first = answerEntry(undefined, question, result, early, 0).after;
    const card = first.cards[1];
    if (!card) throw new Error('no card');
    const ahead = {
      ...first,
      cards: { ...first.cards, 1: { ...card, last_review: now.getTime() + 2 * 86_400_000 } },
    };
    const { entry } = answerEntry(ahead, question, result, now, 0);
    expect(entry.answer.at).toBe(now.getTime());
  });

  it('takes the day key from the timezone offset', () => {
    expect(answerEntry(undefined, question, result, now, 0).entry.answer.dayKey).toBe('2026-03-10');
    expect(answerEntry(undefined, question, result, now, 120).entry.answer.dayKey).toBe(
      '2026-03-11',
    );
  });

  it('[SES-30] schedules a name item with applyNameAnswer: the rung and the ladder stay as they were', () => {
    const nameQuestion = { itemId: 'name:france', rung: 1 as const };
    const { after, entry } = answerEntry(undefined, nameQuestion, result, now, 0);
    expect(after).toEqual(applyNameAnswer(createProgress('name:france', now), result.rating, now));
    expect(after.rung).toBe(1);
    expect(entry.answer).toMatchObject({ itemId: 'name:france', rung: 1, rating: Rating.Good });
  });

  it('carries km and maptapScore only when the result has them', () => {
    const plain = answerEntry(undefined, question, result, now, 0).entry.answer;
    expect(plain.km).toBeUndefined();
    expect(plain.maptapScore).toBeUndefined();
    const tap = answerEntry(undefined, question, { ...result, km: 12, maptapScore: 99 }, now, 0)
      .entry.answer;
    expect(tap.km).toBe(12);
    expect(tap.maptapScore).toBe(99);
  });
});

// The numbers Home shows and the Session page's daily-cap input, from the curriculum and progress.

import { DAILY_NEW_CAP } from './config';
import type { Curriculum } from './curriculum';
import { buildSession, dueQuestions, keepFirstOfPartners } from './session';
import { isLearned, isStudied, localDayKey, type ProgressMap } from './srs';

export interface TodayNumbers {
  due: number;
  newToday: number;
  dailyCap: number;
  learning: number;
  learned: number;
  sessionLength: number;
}

/** Curriculum items whose progress was first answered as new on today's local day. */
export function introducedToday(
  curriculum: Curriculum,
  progress: ProgressMap,
  now: Date,
  tzOffsetMinutes: number,
): number {
  const today = localDayKey(now, tzOffsetMinutes);
  let n = 0;
  for (const id of curriculum.items.keys()) {
    const at = progress[id]?.introducedAt;
    if (at != null && localDayKey(new Date(at), tzOffsetMinutes) === today) n++;
  }
  return n;
}

export function todayNumbers(
  curriculum: Curriculum,
  progress: ProgressMap,
  now: Date,
  tzOffsetMinutes: number,
  dailyCap: number = DAILY_NEW_CAP,
): TodayNumbers {
  const newToday = introducedToday(curriculum, progress, now, tzOffsetMinutes);
  let learning = 0;
  let learned = 0;
  for (const id of curriculum.items.keys()) {
    const p = progress[id];
    if (!p || curriculum.items.get(id)!.tier === 'name') continue;
    if (isLearned(p)) learned++;
    else if (isStudied(p)) learning++;
  }
  return {
    due: keepFirstOfPartners(curriculum, dueQuestions({ curriculum, progress, now }), new Set())
      .length,
    newToday,
    dailyCap,
    learning,
    learned,
    sessionLength: buildSession({ curriculum, progress, now, introducedToday: newToday, dailyCap })
      .length,
  };
}

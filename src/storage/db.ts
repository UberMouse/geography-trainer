// The IndexedDB schema. Only src/storage imports Dexie.

import Dexie, { type EntityTable } from 'dexie';
import type { Grade } from 'ts-fsrs';
import { creditSeedTestDay, localDayKey, type ItemProgress, type Rung } from '../engine/srs';

/** One recorded answer. `id` is assigned by the database. */
export interface AnswerRow {
  id: number;
  itemId: string;
  rung: Rung;
  rating: Grade;
  correct: boolean;
  timeMs: number;
  km?: number | undefined;
  maptapScore?: number | undefined;
  /** The miss a game's flag recorded (GRD-31); absent on every other answer. */
  flag?: true | undefined;
  /** Epoch ms. */
  at: number;
  /** The learner's local day, `YYYY-MM-DD`. */
  dayKey: string;
}

/**
 * One row of the key-value table: a finished-placement marker (key `placement:…`, value `true`) or
 * a setting (key `setting:…`).
 */
export interface MetaRow {
  key: string;
  value: unknown;
}

export type NewAnswer = Omit<AnswerRow, 'id'>;

export const DB_NAME = 'geography-trainer';

/**
 * Gives a likely-known placement seed saved before it credited its test day (STO-21) that day: the
 * browser's local day at the seed card's last review, in the offset that held at that instant.
 * Any other row comes back as the same object.
 */
export function creditSavedSeed(row: ItemProgress): ItemProgress {
  return creditSeedTestDay(row, (ms) => {
    const at = new Date(ms);
    return localDayKey(at, -at.getTimezoneOffset());
  });
}

export class GeographyDb extends Dexie {
  progress!: EntityTable<ItemProgress, 'itemId'>;
  answers!: EntityTable<AnswerRow, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({ progress: 'itemId', answers: '++id' });
    // Version 2 adds the key-value table; the progress and answers rows are left as they are.
    this.version(2).stores({ progress: 'itemId', answers: '++id', meta: 'key' });
    // Version 3 changes no store: its upgrade credits the test day to likely-known seeds saved before
    // they did, writing back only the rows that change.
    this.version(3)
      .stores({ progress: 'itemId', answers: '++id', meta: 'key' })
      .upgrade(async (tx) => {
        const table = tx.table<ItemProgress>('progress');
        const rows = await table.toArray();
        const changed = rows.map(creditSavedSeed).filter((row, i) => row !== rows[i]);
        await table.bulkPut(changed);
      });
  }
}

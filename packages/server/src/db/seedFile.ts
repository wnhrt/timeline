import type Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { insertEntry, insertEpoch, upsertCategory } from './repo';
import type { CategoryInput, EntryInput, EpochInput } from './repo';

export interface SeedFile {
  categories: CategoryInput[];
  epochs: EpochInput[];
  entries: EntryInput[];
}

export function readSeedFile(path: string): SeedFile {
  return JSON.parse(readFileSync(path, 'utf8')) as SeedFile;
}

/** Schreibt eine Seed-Datei in einer Transaktion in die Datenbank. */
export function applySeed(db: Database.Database, seed: SeedFile): void {
  db.transaction(() => {
    for (const c of seed.categories ?? []) upsertCategory(db, c);
    for (const e of seed.epochs ?? []) insertEpoch(db, e);
    for (const e of seed.entries ?? []) insertEntry(db, e);
  })();
}

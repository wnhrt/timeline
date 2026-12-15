import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDb } from '../../server/src/db/open';
import { insertEntry, insertEpoch, upsertCategory } from '../../server/src/db/repo';
import type { CategoryInput, EntryInput, EpochInput } from '../../server/src/db/repo';
import { publish } from '../../server/src/publish';

const ROOT = resolve(import.meta.dirname, '../../..');
/** Datenbank der E2E-Prüfung (privat; der Test prüft, dass sie nicht ausgeliefert wird). */
export const E2E_DB = join(ROOT, 'out/db/e2e.db');

/**
 * Baut aus dev-seed.json die Datenbank out/db/e2e.db neu und veröffentlicht sie nach
 * out/public/e2e/data (Seite mit `?data=e2e`). Die Entwicklungsdaten in out/public/data bleiben
 * unberührt.
 */
export default function globalSetup(): void {
  const seed = JSON.parse(readFileSync(join(ROOT, 'packages/server/fixtures/dev-seed.json'), 'utf8')) as {
    categories: CategoryInput[];
    epochs: EpochInput[];
    entries: EntryInput[];
  };
  mkdirSync(join(ROOT, 'out/db'), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${E2E_DB}${suffix}`, { force: true });
  const db = openDb(E2E_DB);
  try {
    db.transaction(() => {
      for (const c of seed.categories) upsertCategory(db, c);
      for (const e of seed.epochs) insertEpoch(db, e);
      for (const e of seed.entries) insertEntry(db, e);
    })();
    publish(db, join(ROOT, 'out/public/e2e/data'));
  } finally {
    db.close();
  }
}

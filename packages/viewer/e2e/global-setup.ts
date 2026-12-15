import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb } from '../../server/src/db/open';
import { insertEntry, insertEpoch, upsertCategory } from '../../server/src/db/repo';
import type { CategoryInput, EntryInput, EpochInput } from '../../server/src/db/repo';
import { publish } from '../../server/src/publish';

const ROOT = resolve(import.meta.dirname, '../../..');

/** Baut aus dev-seed.json eine Wegwerf-Datenbank und veröffentlicht sie nach out/data. */
export default function globalSetup(): void {
  const seed = JSON.parse(readFileSync(join(ROOT, 'packages/server/fixtures/dev-seed.json'), 'utf8')) as {
    categories: CategoryInput[];
    epochs: EpochInput[];
    entries: EntryInput[];
  };
  const dir = mkdtempSync(join(tmpdir(), 'zeitlinie-e2e-'));
  const db = openDb(join(dir, 'e2e.db'));
  try {
    db.transaction(() => {
      for (const c of seed.categories) upsertCategory(db, c);
      for (const e of seed.epochs) insertEpoch(db, e);
      for (const e of seed.entries) insertEntry(db, e);
    })();
    publish(db, join(ROOT, 'out/data'));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

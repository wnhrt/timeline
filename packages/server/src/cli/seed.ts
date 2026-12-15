import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb } from '../db/open';
import { insertEntry, insertEpoch, upsertCategory } from '../db/repo';
import type { CategoryInput, EntryInput, EpochInput } from '../db/repo';
import { fromCwd } from './paths';

export interface SeedFile {
  categories: CategoryInput[];
  epochs: EpochInput[];
  entries: EntryInput[];
}

const [dbArg, seedArg] = process.argv.slice(2);
if (!dbArg || !seedArg) {
  console.error('Aufruf: seed <db> <seed.json>   (z. B. out/db/dev.db packages/server/fixtures/dev-seed.json)');
  process.exit(1);
}
const dbPath = fromCwd(dbArg);
const seed = JSON.parse(readFileSync(fromCwd(seedArg), 'utf8')) as SeedFile;
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath);
db.transaction(() => {
  for (const c of seed.categories ?? []) upsertCategory(db, c);
  for (const e of seed.epochs ?? []) insertEpoch(db, e);
  for (const e of seed.entries ?? []) insertEntry(db, e);
})();
console.log(
  `Seed: ${seed.categories?.length ?? 0} Kategorien, ${seed.epochs?.length ?? 0} Epochen, ${seed.entries?.length ?? 0} Einträge`,
);
db.close();

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openDb } from '../db/open';
import { applySeed, readSeedFile } from '../db/seedFile';
import { fromCwd } from './paths';

const [dbArg, seedArg] = process.argv.slice(2);
if (!dbArg || !seedArg) {
  console.error('Aufruf: seed <db> <seed.json>   (z. B. out/db/dev.db packages/server/fixtures/dev-seed.json)');
  process.exit(1);
}
const dbPath = fromCwd(dbArg);
const seed = readSeedFile(fromCwd(seedArg));
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath);
applySeed(db, seed);
console.log(
  `Seed: ${seed.categories?.length ?? 0} Kategorien, ${seed.epochs?.length ?? 0} Epochen, ${seed.entries?.length ?? 0} Einträge`,
);
db.close();

import { existsSync } from 'node:fs';
import { openDb } from '../db/open';
import { publish } from '../publish';
import { fromCwd } from './paths';

const [dbArg, outArg] = process.argv.slice(2);
if (!dbArg || !outArg) {
  console.error('Aufruf: publish <db> <outDir>');
  process.exit(1);
}
const dbPath = fromCwd(dbArg);
if (!existsSync(dbPath)) {
  console.error(`Datenbank nicht gefunden: ${dbPath}`);
  process.exit(1);
}
const db = openDb(dbPath);
const r = publish(db, fromCwd(outArg));
console.log(`Veröffentlicht: ${r.written} geschrieben, ${r.deleted} gelöscht`);
db.close();

import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { migrate } from './migrate';

const SCHEMA_URL = new URL('./schema.sql', import.meta.url);

export function openDb(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  db.exec(readFileSync(fileURLToPath(SCHEMA_URL), 'utf8'));
  migrate(db);
  return db;
}

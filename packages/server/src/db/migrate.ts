import type Database from 'better-sqlite3';
import { entryRange } from '@zeitlinie/core';
import type { Precision, TimePoint } from '@zeitlinie/core';

type Db = Database.Database;

function point(r: Record<string, unknown>, p: 'start' | 'end'): TimePoint | undefined {
  const year = r[`${p}_year`] as number | null;
  if (year === null) return undefined;
  const tp: TimePoint = { year, precision: r[`${p}_precision`] as Precision };
  if (r[`${p}_month`] !== null) tp.month = r[`${p}_month`] as number;
  if (r[`${p}_day`] !== null) tp.day = r[`${p}_day`] as number;
  if (r[`${p}_approx`] === 1) tp.approx = true;
  return tp;
}

// Index = Version − 1. Jede Migration läuft in einer Transaktion.
const MIGRATIONS: ((db: Db) => void)[] = [
  // Version 1: Achsenbereich bei Einträgen, Sitzungen und Login-Zustände.
  (db) => {
    db.exec(`
      ALTER TABLE entries ADD COLUMN axis_from REAL;
      ALTER TABLE entries ADD COLUMN axis_to REAL;
      CREATE INDEX IF NOT EXISTS idx_entries_axis_from ON entries(axis_from);
      CREATE TABLE IF NOT EXISTS sessions (
        id_hash TEXT PRIMARY KEY,
        sub TEXT NOT NULL,
        email TEXT,
        id_token TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS login_states (
        state TEXT PRIMARY KEY,
        code_verifier TEXT NOT NULL,
        nonce TEXT NOT NULL,
        return_to TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
    `);
    const rows = db.prepare('SELECT * FROM entries').all() as Record<string, unknown>[];
    const upd = db.prepare('UPDATE entries SET axis_from = ?, axis_to = ? WHERE id = ?');
    for (const r of rows) {
      const [from, to] = entryRange(point(r, 'start')!, point(r, 'end'));
      upd.run(from, to, r.id);
    }
  },
  // Version 2: bestätigte E-Mail in der Sitzung, damit die Freigabeliste bei jeder Anfrage geprüft werden kann.
  // Bestehende Sitzungen gelten als unbestätigt und müssen sich für den E-Mail-Weg neu anmelden.
  (db) => {
    db.exec('ALTER TABLE sessions ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
  },
];

export function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      MIGRATIONS[v]!(db);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

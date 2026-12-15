import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { entryRange } from '@zeitlinie/core';
import { openDb } from '../src/db/open';

// Schema aus Teil 1 (ohne axis_from/axis_to), als feste Vorlage.
const SCHEMA_TEIL1 = `
CREATE TABLE categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, icon TEXT NOT NULL,
  lane INTEGER NOT NULL, source TEXT NOT NULL, fields_schema TEXT, default_sort TEXT
);
CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id TEXT NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL, original_title TEXT,
  start_year INTEGER NOT NULL, start_month INTEGER, start_day INTEGER,
  start_precision TEXT NOT NULL, start_approx INTEGER NOT NULL DEFAULT 0,
  end_year INTEGER, end_month INTEGER, end_day INTEGER, end_precision TEXT, end_approx INTEGER,
  importance INTEGER NOT NULL CHECK(importance BETWEEN 1 AND 5),
  description TEXT, curator_note TEXT, image_file TEXT, thumb_file TEXT,
  image_source_url TEXT, image_credit TEXT, source TEXT, external_id TEXT, source_url TEXT,
  tags TEXT, extra TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(source, external_id)
);
CREATE INDEX idx_entries_category_start ON entries(category_id, start_year);
CREATE TABLE epochs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  start_year INTEGER NOT NULL, start_month INTEGER, start_day INTEGER,
  start_precision TEXT NOT NULL, start_approx INTEGER NOT NULL DEFAULT 0,
  end_year INTEGER NOT NULL, end_month INTEGER, end_day INTEGER,
  end_precision TEXT NOT NULL, end_approx INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL, layer TEXT NOT NULL CHECK(layer IN ('kosmisch','geologisch','menschheit'))
);`;

function oldDb(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'zl-mig-')), 'alt.db');
  const old = new Database(path);
  old.exec(SCHEMA_TEIL1);
  old.exec(`INSERT INTO categories VALUES ('film','Filme','#aa00ff','film',1,'tmdb',NULL,NULL)`);
  old.exec(`INSERT INTO entries (category_id,title,start_year,start_month,start_day,start_precision,
    end_year,end_precision,importance,created_at,updated_at)
    VALUES ('film','Alt',1970,NULL,NULL,'jahr',1985,'jahr',3,'2020-01-01','2020-01-01')`);
  old.close();
  return path;
}

describe('migrate', () => {
  it('hebt eine Teil-1-Datenbank auf Version 2 und füllt die Achsenwerte', () => {
    const db = openDb(oldDb());
    expect(db.pragma('user_version', { simple: true })).toBe(2);
    const r = db.prepare('SELECT axis_from, axis_to FROM entries').get() as { axis_from: number; axis_to: number };
    const [from, to] = entryRange({ year: 1970, precision: 'jahr' }, { year: 1985, precision: 'jahr' });
    expect(r).toEqual({ axis_from: from, axis_to: to });
    const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map((x) => x.name);
    expect(names).toContain('sessions');
    expect(names).toContain('login_states');
    const idx = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as { name: string }[]).map((x) => x.name);
    expect(idx).toContain('idx_entries_axis_from');
  });

  it('ist idempotent', () => {
    const path = oldDb();
    openDb(path).close();
    const db = openDb(path);
    expect(db.pragma('user_version', { simple: true })).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM entries').get()).toEqual({ n: 1 });
  });

  it('legt eine frische Datenbank auf Version 2 an', () => {
    expect(openDb(':memory:').pragma('user_version', { simple: true })).toBe(2);
  });

  it('Version 2 ergänzt email_verified bei Sitzungen, bestehende Sitzungen gelten als unbestätigt', () => {
    const path = oldDb();
    const db = openDb(path);
    db.prepare(`INSERT INTO sessions (id_hash, sub, email, id_token, created_at, expires_at)
      VALUES ('h','s','a@b.de','t','2026-01-01','2099-01-01')`).run();
    expect(db.prepare('SELECT email_verified AS v FROM sessions').get()).toEqual({ v: 0 });
    const cols = (db.pragma('table_info(sessions)') as { name: string; notnull: number }[]).find((c) => c.name === 'email_verified');
    expect(cols?.notnull).toBe(1);
  });
});

-- Eingefrorene Ausgangsfassung (v0) des Schemas. Änderungen gehören nicht hierher,
-- sondern als neue Migration in src/db/migrate.ts.

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  lane INTEGER NOT NULL,
  source TEXT NOT NULL,
  fields_schema TEXT,
  default_sort TEXT
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id TEXT NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL,
  original_title TEXT,
  start_year INTEGER NOT NULL,
  start_month INTEGER,
  start_day INTEGER,
  start_precision TEXT NOT NULL,
  start_approx INTEGER NOT NULL DEFAULT 0,
  end_year INTEGER,
  end_month INTEGER,
  end_day INTEGER,
  end_precision TEXT,
  end_approx INTEGER,
  importance INTEGER NOT NULL CHECK(importance BETWEEN 1 AND 5),
  description TEXT,
  curator_note TEXT,
  image_file TEXT,
  thumb_file TEXT,
  image_source_url TEXT,
  image_credit TEXT,
  source TEXT,
  external_id TEXT,
  source_url TEXT,
  tags TEXT,
  extra TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_entries_category_start ON entries(category_id, start_year);

CREATE TABLE IF NOT EXISTS epochs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  start_year INTEGER NOT NULL,
  start_month INTEGER,
  start_day INTEGER,
  start_precision TEXT NOT NULL,
  start_approx INTEGER NOT NULL DEFAULT 0,
  end_year INTEGER NOT NULL,
  end_month INTEGER,
  end_day INTEGER,
  end_precision TEXT NOT NULL,
  end_approx INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL,
  layer TEXT NOT NULL CHECK(layer IN ('kosmisch','geologisch','menschheit'))
);

import { test as setup } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { generateSynthetic } from '../../server/src/cli/synthetic';
import { openDb } from '../../server/src/db/open';
import { insertEntry, insertEpoch, upsertCategory } from '../../server/src/db/repo';
import { publish } from '../../server/src/publish';

const ROOT = resolve(import.meta.dirname, '../../..');

/**
 * Erzeugt die Leistungsdaten (synthetic --perYear 300 --from 1900 --to 2026 --deep 3000
 * --periods 300 --deepPeriods 100) in einer Wegwerf-Datenbank und veröffentlicht sie nach
 * out/public/perf/data (Seite mit `?data=perf`).
 * Läuft als eigenes Setup-Projekt nur vor perf.spec.ts.
 */
setup('Leistungsdaten erzeugen und veröffentlichen', () => {
  setup.setTimeout(180_000);
  const data = generateSynthetic({
    perYear: 300, from: 1900, to: 2026, deep: 3000, periods: 300, deepPeriods: 100,
  });
  const dir = mkdtempSync(join(tmpdir(), 'zeitlinie-perf-'));
  const db = openDb(join(dir, 'perf.db'));
  try {
    db.transaction(() => {
      for (const c of data.categories) upsertCategory(db, c);
      for (const e of data.epochs) insertEpoch(db, e);
      for (const e of data.entries) insertEntry(db, e);
    })();
    publish(db, join(ROOT, 'out/public/perf/data'));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

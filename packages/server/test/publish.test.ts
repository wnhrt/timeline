import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DENSITY_BINS, densityBin, entryRange } from '@zeitlinie/core';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import { openDb } from '../src/db/open';
import { upsertCategory, insertEntry, insertEpoch, listEntries } from '../src/db/repo';
import type { CategoryInput, EntryInput, EpochInput } from '../src/db/repo';
import { HISTORY_FILE, KEEP_PREVIOUS_MANIFESTS, publish } from '../src/publish';
import { generateSynthetic } from '../src/cli/synthetic';

type Seed = { categories: CategoryInput[]; epochs: EpochInput[]; entries: EntryInput[] };
const seed: Seed = JSON.parse(
  readFileSync(new URL('../fixtures/dev-seed.json', import.meta.url), 'utf8'),
);

function load(db: ReturnType<typeof openDb>, s: Seed) {
  for (const c of s.categories) upsertCategory(db, c);
  for (const e of s.epochs) insertEpoch(db, e);
  for (const e of s.entries) insertEntry(db, e);
}

function allFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...allFiles(p, base));
    else out.push(p.slice(base.length + 1));
  }
  return out.sort();
}
const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10);

let dir: string;
let db: ReturnType<typeof openDb>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'zl-pub-'));
  db = openDb(':memory:');
  load(db, seed);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('publish', () => {
  it('writes manifest and hash-named files that match their content', () => {
    publish(db, dir);
    const m: Manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(m.version).toBe(1);
    expect(m.categories.map((c) => c.id)).toEqual(['filme', 'ereignisse']);
    expect(m.epochs.length).toBeGreaterThanOrEqual(10);
    const spansText = readFileSync(join(dir, m.spans), 'utf8');
    expect(m.spans).toBe(`spans.${hash(spansText)}.json`);
    let tileFiles = 0;
    for (const [level, list] of Object.entries(m.tiles)) {
      for (const [index, count, h] of list) {
        const text = readFileSync(join(dir, 'tiles', level, `${index}.${h}.json`), 'utf8');
        expect(hash(text)).toBe(h);
        expect((JSON.parse(text) as PubEntry[]).length).toBe(count);
        tileFiles++;
      }
    }
    expect(tileFiles).toBeGreaterThan(0);
    const all: PubEntry[] = JSON.parse(readFileSync(join(dir, m.spans), 'utf8'));
    for (const [level, list] of Object.entries(m.tiles))
      for (const [index, , h] of list)
        all.push(...JSON.parse(readFileSync(join(dir, 'tiles', level, `${index}.${h}.json`), 'utf8')));
    expect(new Set(all.map((p) => p.id)).size).toBe(listEntries(db).length);
    for (const pe of all) {
      const text = readFileSync(join(dir, 'entries', `${pe.id}.${pe.h}.json`), 'utf8');
      expect(hash(text)).toBe(pe.h);
    }
  });

  it('never emits curator notes', () => {
    const notes = listEntries(db).map((e) => e.curatorNote).filter((n): n is string => !!n);
    expect(notes.length).toBeGreaterThan(0);
    publish(db, dir);
    for (const f of allFiles(dir)) {
      const text = readFileSync(join(dir, f), 'utf8');
      for (const n of notes) expect(text).not.toContain(n);
      expect(text).not.toContain('curator');
    }
  });

  it('is incremental: second run writes only the manifest', () => {
    publish(db, dir);
    const r = publish(db, dir);
    expect(r.written).toBe(1);
    expect(r.deleted).toBe(0);
  });

  it('replaces changed tile files; orphans survive the next 3 publishes, then are deleted', () => {
    publish(db, dir);
    const e = listEntries(db).find((x) => x.title === 'Blues Brothers')!;
    const tileFilesWith = (m: Manifest, title: string) =>
      Object.entries(m.tiles)
        .flatMap(([l, list]) => list.map(([i, , h]) => `tiles/${l}/${i}.${h}.json`))
        .filter((f) => readFileSync(join(dir, f), 'utf8').includes(`"t":"${title}"`));
    const first = publish(db, dir).manifest;
    const oldTile = tileFilesWith(first, 'Blues Brothers');
    expect(oldTile.length).toBeGreaterThan(0);
    const referenced = (m: Manifest) => [
      m.spans,
      ...Object.entries(m.tiles).flatMap(([l, list]) => list.map(([i, , h]) => `tiles/${l}/${i}.${h}.json`)),
    ];
    const firstFiles = referenced(first);

    // Drei weitere Veröffentlichungen mit Änderungen: Dateien des ersten Manifests bleiben.
    const manifests: Manifest[] = [first];
    for (const imp of [1, 2, 5]) {
      db.prepare('UPDATE entries SET importance = ? WHERE id = ?').run(imp, e.id);
      const r = publish(db, dir);
      expect(r.written).toBeGreaterThan(1);
      manifests.push(r.manifest);
      for (const f of firstFiles) expect(existsSync(join(dir, f))).toBe(true);
      for (const m of manifests) for (const f of referenced(m)) expect(existsSync(join(dir, f))).toBe(true);
    }
    // Die vierte Änderung verdrängt das erste Manifest aus der Schonfrist.
    db.prepare('UPDATE entries SET importance = ? WHERE id = ?').run(3, e.id);
    const r = publish(db, dir);
    expect(r.deleted).toBeGreaterThan(0);
    const gone = firstFiles.filter((f) => !referenced(r.manifest).some((g) => g === f)
      && !manifests.slice(1).some((m) => referenced(m).includes(f)));
    expect(gone.length).toBeGreaterThan(0);
    for (const f of gone) expect(existsSync(join(dir, f))).toBe(false);
    for (const m of [...manifests.slice(1), r.manifest]) for (const f of referenced(m)) expect(existsSync(join(dir, f))).toBe(true);
    for (const f of tileFilesWith(r.manifest, 'Blues Brothers')) expect(existsSync(join(dir, f))).toBe(true);
  });

  it('unchanged republishes do not push older manifests out of the grace period', () => {
    const first = publish(db, dir).manifest;
    const e = listEntries(db).find((x) => x.title === 'Blues Brothers')!;
    db.prepare('UPDATE entries SET importance = 1 WHERE id = ?').run(e.id);
    publish(db, dir);
    for (let k = 0; k < 6; k++) expect(publish(db, dir).deleted).toBe(0);
    const history = JSON.parse(readFileSync(join(dir, HISTORY_FILE), 'utf8')) as string[][];
    expect(history).toHaveLength(2);
    expect(existsSync(join(dir, first.spans))).toBe(true);
    for (const [l, list] of Object.entries(first.tiles))
      for (const [i, , h] of list) expect(existsSync(join(dir, 'tiles', l, `${i}.${h}.json`))).toBe(true);
  });

  it('keeps at most current + KEEP_PREVIOUS_MANIFESTS file sets and survives a broken history file', () => {
    const e = listEntries(db).find((x) => x.title === 'Blues Brothers')!;
    for (const imp of [1, 2, 3, 4, 5, 1]) {
      db.prepare('UPDATE entries SET importance = ? WHERE id = ?').run(imp, e.id);
      publish(db, dir);
    }
    const history = JSON.parse(readFileSync(join(dir, HISTORY_FILE), 'utf8')) as string[][];
    expect(history).toHaveLength(KEEP_PREVIOUS_MANIFESTS + 1);
    writeFileSync(join(dir, HISTORY_FILE), '{kaputt');
    const r = publish(db, dir);
    expect(r.manifest.spans).toBeTruthy();
    expect(JSON.parse(readFileSync(join(dir, HISTORY_FILE), 'utf8'))).toHaveLength(1);
  });

  it('stores the entry density per overview bin (nowYear from generatedAt)', () => {
    const { manifest } = publish(db, dir, () => '2026-06-01T00:00:00.000Z');
    const d = manifest.density;
    expect(d.bins).toBe(DENSITY_BINS);
    expect(d.nowYear).toBe(2026);
    expect(d.counts).toHaveLength(DENSITY_BINS);
    expect(d.counts.reduce((a, b) => a + b, 0)).toBe(listEntries(db).length);
    // 30 Filme aus 1980 liegen im Abschnitt von 1980, nicht im letzten Abschnitt.
    const k1980 = densityBin(1980.5, 2026);
    expect(k1980).toBeLessThan(DENSITY_BINS - 1);
    expect(d.counts[k1980]!).toBeGreaterThanOrEqual(30);
    for (const e of listEntries(db)) {
      const [a, b] = entryRange(e.start, e.end);
      expect(d.counts[densityBin((a + b) / 2, 2026)]!).toBeGreaterThan(0);
    }
  });

  it('leaves foreign files alone', () => {
    mkdirSync(join(dir, 'tiles'), { recursive: true });
    mkdirSync(join(dir, 'other'), { recursive: true });
    writeFileSync(join(dir, 'notes.txt'), 'x');
    writeFileSync(join(dir, 'tiles', 'README'), 'x');
    writeFileSync(join(dir, 'other', 'spans.abcdef0123.json'), 'x');
    publish(db, dir);
    publish(db, dir);
    expect(existsSync(join(dir, 'notes.txt'))).toBe(true);
    expect(existsSync(join(dir, 'tiles', 'README'))).toBe(true);
    expect(existsSync(join(dir, 'other', 'spans.abcdef0123.json'))).toBe(true);
  });

  it('does not follow symlinks out of outDir', () => {
    const outside = mkdtempSync(join(tmpdir(), 'zl-out-'));
    try {
      const victim = join(outside, '0.abcdef0123.json');
      writeFileSync(victim, 'x');
      mkdirSync(join(dir, 'tiles'), { recursive: true });
      symlinkSync(outside, join(dir, 'tiles', '3'));
      publish(db, dir);
      expect(existsSync(victim)).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('puts the long period Jura into spans, not into tiles', () => {
    const { manifest } = publish(db, dir);
    const spans = JSON.parse(readFileSync(join(dir, manifest.spans), 'utf8')) as PubEntry[];
    expect(spans.some((p) => p.t === 'Jura')).toBe(true);
    for (const [level, list] of Object.entries(manifest.tiles))
      for (const [index, , h] of list) {
        const tile = JSON.parse(
          readFileSync(join(dir, 'tiles', level, `${index}.${h}.json`), 'utf8'),
        ) as PubEntry[];
        expect(tile.some((p) => p.t === 'Jura')).toBe(false);
      }
  });

  it('omits th/img without images and uses injected now', () => {
    const { manifest } = publish(db, dir, () => '2026-01-01T00:00:00.000Z');
    expect(manifest.generatedAt).toBe('2026-01-01T00:00:00.000Z');
    const spans = JSON.parse(readFileSync(join(dir, manifest.spans), 'utf8')) as PubEntry[];
    expect(spans.every((p) => !('th' in p))).toBe(true);
  });
});

describe('seed file', () => {
  it('has 30 films in 1980, Jura and a Big Bang epoch', () => {
    const films80 = seed.entries.filter(
      (e) => e.categoryId === 'filme' && e.start.year === 1980 && e.start.precision === 'jahr',
    );
    expect(films80.length).toBe(30);
    expect(seed.epochs.length).toBeGreaterThanOrEqual(10);
    expect(seed.epochs.some((e) => e.layer === 'kosmisch' && e.start.year === 2000 - 13_800_000_000)).toBe(true);
  });
});

describe('synthetic', () => {
  it('is deterministic and all entries are valid', () => {
    const a = generateSynthetic({ perYear: 5, from: 1990, to: 1992, deep: 20 });
    const b = generateSynthetic({ perYear: 5, from: 1990, to: 1992, deep: 20 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.entries.length).toBe(35);
    expect(a.categories.map((c) => c.id)).toEqual(['filme', 'ereignisse']);
    const d = openDb(':memory:');
    load(d, a);
    expect(listEntries(d).length).toBe(35);
  });

  it('erzeugt lange Zeiträume (10–500 Jahre und tiefe Zeit), die in der Zeitraum-Datei landen', () => {
    const a = generateSynthetic({ perYear: 1, from: 1900, to: 2026, deep: 5, periods: 300, deepPeriods: 100 });
    const periods = a.entries.filter((e) => e.externalId?.startsWith('syn-period-'));
    const deep = a.entries.filter((e) => e.externalId?.startsWith('syn-deep-period-'));
    expect(periods).toHaveLength(300);
    expect(deep).toHaveLength(100);
    for (const e of periods) {
      const w = e.end!.year - e.start.year;
      expect(w).toBeGreaterThanOrEqual(10);
      expect(w).toBeLessThanOrEqual(500);
      expect(e.end!.year).toBeLessThanOrEqual(2026);
    }
    for (const e of deep) {
      expect(e.end!.year).toBeLessThanOrEqual(-20000);
      expect(e.start.year).toBeGreaterThanOrEqual(2000 - 13_800_000_000);
      expect(e.end!.year - e.start.year).toBeGreaterThanOrEqual(1000);
    }
    const d = openDb(':memory:');
    load(d, a);
    const out = mkdtempSync(join(tmpdir(), 'zl-syn-'));
    try {
      const { manifest } = publish(d, out);
      const spans = JSON.parse(readFileSync(join(out, manifest.spans), 'utf8')) as PubEntry[];
      expect(spans.length).toBe(400);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

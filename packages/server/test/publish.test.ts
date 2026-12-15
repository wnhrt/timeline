import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import { openDb } from '../src/db/open';
import { upsertCategory, insertEntry, insertEpoch, listEntries } from '../src/db/repo';
import type { CategoryInput, EntryInput, EpochInput } from '../src/db/repo';
import { publish } from '../src/publish';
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

  it('replaces changed tile files and deletes orphans', () => {
    publish(db, dir);
    const before = allFiles(dir);
    const e = listEntries(db).find((x) => x.title === 'Blues Brothers')!;
    const oldTile = Object.entries(publish(db, dir).manifest.tiles)
      .flatMap(([l, list]) => list.map(([i, , h]) => `tiles/${l}/${i}.${h}.json`))
      .filter((f) => readFileSync(join(dir, f), 'utf8').includes('"t":"Blues Brothers"'));
    expect(oldTile.length).toBeGreaterThan(0);
    db.prepare('UPDATE entries SET importance = 1 WHERE id = ?').run(e.id);
    const r = publish(db, dir);
    expect(r.deleted).toBeGreaterThan(0);
    expect(r.written).toBeGreaterThan(1);
    const after = allFiles(dir);
    expect(after).not.toEqual(before);
    for (const f of oldTile) expect(existsSync(join(dir, f))).toBe(false);
    const newTile = Object.entries(r.manifest.tiles)
      .flatMap(([l, list]) => list.map(([i, , h]) => `tiles/${l}/${i}.${h}.json`))
      .filter((f) => readFileSync(join(dir, f), 'utf8').includes('"t":"Blues Brothers"'));
    for (const f of newTile) expect(existsSync(join(dir, f))).toBe(true);
    const m = r.manifest;
    for (const list of Object.values(m.tiles))
      for (const [, , h] of list) expect(after.some((f) => f.includes(`.${h}.json`))).toBe(true);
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
});

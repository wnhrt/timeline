import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { planTiles, MAX_LEVEL } from '@zeitlinie/core';
import type { EntryDetail, Manifest, PubCategory, PubEntry, PubEpoch, TimePoint } from '@zeitlinie/core';
import { listCategories, listEntries, listEpochs } from './db/repo';

const sha = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 10);

/** Feste Schlüsselreihenfolge, damit die Ausgabe reproduzierbar ist. */
function tp(t: TimePoint): TimePoint {
  const out: Record<string, unknown> = { year: t.year };
  if (t.month !== undefined) out.month = t.month;
  if (t.day !== undefined) out.day = t.day;
  out.precision = t.precision;
  if (t.approx) out.approx = true;
  return out as unknown as TimePoint;
}

export function publish(
  db: Database.Database,
  outDir: string,
  now: () => string = () => new Date().toISOString(),
): { written: number; deleted: number; manifest: Manifest } {
  const files = new Map<string, string>(); // relativer Pfad (mit /) -> Inhalt

  const categories: PubCategory[] = listCategories(db).map((c) => ({
    id: c.id, name: c.name, color: c.color, icon: c.icon, lane: c.lane,
  }));
  const epochs: PubEpoch[] = listEpochs(db).map((e) => ({
    id: e.id, name: e.name, s: tp(e.start), e: tp(e.end), color: e.color, layer: e.layer,
  }));

  const pubEntries: PubEntry[] = [];
  for (const e of listEntries(db)) {
    const d: EntryDetail = { id: e.id, c: e.categoryId, t: e.title } as EntryDetail;
    if (e.originalTitle !== undefined) d.ot = e.originalTitle;
    d.s = tp(e.start);
    if (e.end) d.e = tp(e.end);
    if (e.description !== undefined) d.d = e.description;
    d.tags = e.tags ?? [];
    if (e.sourceUrl !== undefined) d.src = e.sourceUrl;
    if (e.imageFile !== undefined) d.img = e.imageFile;
    if (e.thumbFile !== undefined) d.th = e.thumbFile;
    if (e.imageCredit !== undefined) d.cr = e.imageCredit;
    if (e.extra !== undefined) d.extra = e.extra;
    const text = JSON.stringify(d);
    const h = sha(text);
    files.set(`entries/${e.id}.${h}.json`, text);

    const p: PubEntry = { id: e.id, c: e.categoryId, t: e.title, s: d.s } as PubEntry;
    if (d.e) p.e = d.e;
    p.i = e.importance;
    if (e.thumbFile !== undefined) p.th = e.thumbFile;
    p.h = h;
    pubEntries.push(p);
  }

  const plan = planTiles(pubEntries);
  const spansText = JSON.stringify(plan.spans);
  const spansName = `spans.${sha(spansText)}.json`;
  files.set(spansName, spansText);

  const tiles: Manifest['tiles'] = {};
  for (let level = 0; level <= MAX_LEVEL; level++) {
    const list: [number, number, string][] = [];
    const lvl = plan.tiles.get(level);
    if (lvl) {
      for (const [index, entries] of [...lvl].sort((a, b) => a[0] - b[0])) {
        const text = JSON.stringify(entries);
        const h = sha(text);
        files.set(`tiles/${level}/${index}.${h}.json`, text);
        list.push([index, entries.length, h]);
      }
    }
    tiles[String(level)] = list;
  }

  const manifest: Manifest = {
    version: 1, generatedAt: now(), categories, epochs, spans: spansName, tiles,
  };

  mkdirSync(outDir, { recursive: true });
  let written = 0;
  for (const [rel, text] of files) {
    const p = join(outDir, rel);
    if (existsSync(p)) continue;
    mkdirSync(dirname(p), { recursive: true });
    const t = `${p}.${process.pid}.tmp`;
    writeFileSync(t, text);
    renameSync(t, p);
    written++;
  }
  const mp = join(outDir, 'manifest.json');
  const tmp = join(outDir, `.manifest.json.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(manifest));
  renameSync(tmp, mp);
  written++;

  files.set('manifest.json', '');
  let deleted = 0;
  const OWNED = [
    /^spans\.[0-9a-f]{10}\.json$/,
    /^tiles\/\d+\/-?\d+\.[0-9a-f]{10}\.json$/,
    /^entries\/\d+\.[0-9a-f]{10}\.json$/,
    /^\.manifest\.json\.\d+\.tmp$/,
    /^(tiles\/\d+\/-?\d+|entries\/\d+)\.[0-9a-f]{10}\.json\.\d+\.tmp$/,
  ];
  const sweep = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(p);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        const inData = rel !== '' || name === 'tiles' || name === 'entries';
        if (!inData || (rel === '' ? false : !/^(tiles|entries)(\/\d+)?$/.test(r))) continue;
        sweep(p, r);
        if (readdirSync(p).length === 0) rmdirSync(p);
      } else if (!files.has(r) && OWNED.some((re) => re.test(r))) {
        unlinkSync(p);
        deleted++;
      }
    }
  };
  sweep(outDir, '');
  return { written, deleted, manifest };
}

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import type { Precision, TimePoint } from '@zeitlinie/core';
import type { CategoryInput, EntryInput } from '../db/repo';
import type { SeedFile } from '../db/seedFile';
import { fromCwd } from './paths';

export interface SyntheticOptions {
  perYear: number;
  from: number;
  to: number;
  deep: number;
  /** Lange Zeiträume (10–500 Jahre) um [from, to]. */
  periods?: number;
  /** Lange Zeiträume in der tiefen Zeit (vor 10.000 v. Chr.). */
  deepPeriods?: number;
  seed?: number;
}

export const CATEGORIES: CategoryInput[] = [
  { id: 'filme', name: 'Filme', color: '#e4572e', icon: 'film', lane: 0, source: 'manuell' },
  { id: 'ereignisse', name: 'Ereignisse', color: '#2e86ab', icon: 'event', lane: 1, source: 'manuell' },
];

function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COARSE: [Precision, number][] = [
  ['jahrtausend', 1e3], ['zehntausend', 1e4], ['hunderttausend', 1e5], ['million', 1e6],
  ['zehn_millionen', 1e7], ['hundert_millionen', 1e8], ['milliarde', 1e9],
];

export function generateSynthetic(opts: SyntheticOptions): SeedFile {
  const rnd = mulberry32(opts.seed ?? 42);
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const entries: EntryInput[] = [];

  for (let year = opts.from; year <= opts.to; year++) {
    for (let n = 0; n < opts.perYear; n++) {
      const film = rnd() < 0.7;
      const r = rnd();
      const month = int(1, 12);
      const start: TimePoint =
        r < 0.4
          ? { year, precision: 'jahr' }
          : r < 0.7
            ? { year, month, precision: 'monat' }
            : { year, month, day: int(1, 28), precision: 'tag' };
      const w = rnd();
      const importance = w < 0.4 ? 1 : w < 0.7 ? 2 : w < 0.88 ? 3 : w < 0.97 ? 4 : 5;
      entries.push({
        categoryId: film ? 'filme' : 'ereignisse',
        title: `${film ? 'Film' : 'Ereignis'} ${year}-${n + 1}`,
        start,
        importance,
        source: 'synthetic',
        externalId: `syn-${year}-${n + 1}`,
      });
    }
  }

  for (let n = 0; n < opts.deep; n++) {
    const year = int(BIG_BANG_YEAR, -10000);
    const age = 2000 - year;
    const ok = COARSE.filter(([, unit]) => unit <= age / 2);
    const precision = ok[int(0, ok.length - 1)]![0];
    entries.push({
      categoryId: 'ereignisse',
      title: `Urzeit ${n + 1}`,
      start: { year, precision, approx: true },
      importance: int(1, 5),
      source: 'synthetic',
      externalId: `syn-deep-${n + 1}`,
    });
  }
  for (let n = 0; n < (opts.periods ?? 0); n++) {
    const width = int(10, 500);
    const start = Math.min(int(opts.from - 500, opts.to - 10), opts.to - width);
    const w = rnd();
    entries.push({
      categoryId: rnd() < 0.5 ? 'filme' : 'ereignisse',
      title: `Zeitraum ${n + 1}`,
      start: { year: start, precision: 'jahr' },
      end: { year: start + width, precision: 'jahr' },
      importance: w < 0.4 ? 1 : w < 0.7 ? 2 : w < 0.88 ? 3 : w < 0.97 ? 4 : 5,
      source: 'synthetic',
      externalId: `syn-period-${n + 1}`,
    });
  }

  for (let n = 0; n < (opts.deepPeriods ?? 0); n++) {
    // Breite 10^3 … 10^9 Jahre, Ende spätestens 20.000 v. Chr.
    const width = Math.round(10 ** (3 + rnd() * 6));
    const end = int(BIG_BANG_YEAR + width, -20000);
    const start = end - width;
    const ok = COARSE.filter(([, unit]) => unit <= width / 4);
    const precision = ok.length ? ok[int(0, ok.length - 1)]![0] : 'jahr';
    entries.push({
      categoryId: 'ereignisse',
      title: `Urzeitraum ${n + 1}`,
      start: { year: start, precision, approx: true },
      end: { year: end, precision, approx: true },
      importance: int(1, 5),
      source: 'synthetic',
      externalId: `syn-deep-period-${n + 1}`,
    });
  }
  return { categories: CATEGORIES, epochs: [], entries };
}

function main(): void {
  const args = process.argv.slice(2);
  const out = args[0];
  if (!out || out.startsWith('--')) {
    console.error(
      'Aufruf: synthetic <out.json> [--perYear 300] [--from 1900] [--to 2026] [--deep 3000] [--periods 300] [--deepPeriods 100]',
    );
    process.exit(1);
  }
  const opt = (name: string, def: number): number => {
    const i = args.indexOf(`--${name}`);
    if (i < 0) return def;
    const v = Number(args[i + 1]);
    if (!Number.isInteger(v)) {
      console.error(`Ungültiger Wert für --${name}`);
      process.exit(1);
    }
    return v;
  };
  const data = generateSynthetic({
    perYear: opt('perYear', 300),
    from: opt('from', 1900),
    to: opt('to', 2026),
    deep: opt('deep', 3000),
    periods: opt('periods', 300),
    deepPeriods: opt('deepPeriods', 100),
  });
  writeFileSync(fromCwd(out), JSON.stringify(data));
  console.log(`${data.entries.length} Einträge geschrieben`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

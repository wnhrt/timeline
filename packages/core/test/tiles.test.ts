import { describe, expect, it } from 'vitest';
import {
  BIG_BANG_YEAR,
  levelForSpan,
  planTiles,
  tileIndex,
  tilesInRange,
  tileWidth,
  type PubEntry,
  type TimePoint,
} from '../src';

const yr = (year: number): TimePoint => ({ year, precision: 'jahr' });
const mk = (id: number, year: number, i = 3, c = 'a', end?: number): PubEntry => ({
  id,
  c,
  t: `E${id}`,
  s: yr(year),
  e: end === undefined ? undefined : yr(end),
  i,
  h: 'x',
});

describe('Stufen und Indizes', () => {
  it('levelForSpan', () => {
    expect(levelForSpan(50)).toBe(1);
    expect(levelForSpan(5)).toBe(0);
    expect(levelForSpan(0.01)).toBe(0);
    expect(levelForSpan(2.8e10)).toBe(10);
    expect(levelForSpan(0)).toBe(0);
    expect(levelForSpan(10)).toBe(0);
    expect(levelForSpan(100)).toBe(1);
    expect(levelForSpan(1e10)).toBe(9);
    expect(levelForSpan(NaN)).toBe(0);
  });
  it('tileIndex, tileWidth, tilesInRange', () => {
    expect(tileIndex(1980.5, 1)).toBe(198);
    expect(tileIndex(-0.5, 0)).toBe(-1);
    expect(tileWidth(3)).toBe(1000);
    expect(tilesInRange(1, 1975, 1995)).toEqual([197, 198, 199]);
  });
});

describe('planTiles', () => {
  it('lange Zeiträume nur in spans', () => {
    const p = planTiles([mk(1, -500, 3, 'a', -400)]);
    expect(p.spans.map((e) => e.id)).toEqual([1]);
    for (const lvl of p.tiles.values()) expect(lvl.size).toBe(0);
  });
  it('Punkt auf Stufe 0 und 3', () => {
    const p = planTiles([mk(1, 1980)]);
    expect(p.tiles.get(0)!.get(1980)!.map((e) => e.id)).toEqual([1]);
    expect(p.tiles.get(3)!.get(1)!.map((e) => e.id)).toEqual([1]);
  });
  it('kurzer Zeitraum in allen überschneidenden Kacheln, Ende exklusiv', () => {
    const e: PubEntry = {
      ...mk(1, 1979),
      s: { year: 1979, month: 7, precision: 'monat' },
      e: { year: 1981, month: 3, precision: 'monat' },
    };
    const p = planTiles([e]);
    expect([...p.tiles.get(0)!.keys()].sort()).toEqual([1979, 1980, 1981]);
    const exact = planTiles([mk(2, 1980, 3, 'a', 1981)]); // 1980..1982
    expect([...exact.tiles.get(0)!.keys()].sort()).toEqual([1980, 1981]);
  });
  it('Auswahl pro Teilabschnitt und Kategorie', () => {
    const entries: PubEntry[] = [];
    for (let n = 1; n <= 300; n++) entries.push(mk(n, 1980, (n % 5) + 1));
    const p = planTiles(entries);
    expect(p.tiles.get(0)!.get(1980)!.length).toBe(300);
    const l1 = p.tiles.get(1)!.get(198)!;
    expect(l1.length).toBe(2); // alle in einem Teilabschnitt (Jahr 1980.5 -> Slot 1)
    expect(l1.map((e) => e.id)).toEqual([4, 9]); // Wichtigkeit 5, kleinste ids
  });
  it('Kategorien unabhängig, Teilabschnitte getrennt', () => {
    const p = planTiles([
      mk(1, 1980, 5, 'a'),
      mk(2, 1980, 5, 'a'),
      mk(3, 1980, 5, 'a'),
      mk(4, 1980, 1, 'b'),
      mk(5, 1985, 1, 'a'),
    ]);
    const ids = p.tiles.get(1)!.get(198)!.map((e) => e.id);
    expect(ids).toEqual([1, 2, 4, 5]);
  });
  it('Ausgabe nach Achsenposition sortiert', () => {
    const p = planTiles([mk(2, 1982), mk(1, 1982), mk(3, 1981)]);
    expect(p.tiles.get(0)!.get(1982)!.map((e) => e.id)).toEqual([1, 2]);
    expect(p.tiles.get(1)!.get(198)!.map((e) => e.id)).toEqual([3, 1, 2]);
  });
  it('leere Kacheln fehlen', () => {
    const p = planTiles([mk(1, 1980)]);
    expect(p.tiles.get(0)!.has(1979)).toBe(false);
    expect(planTiles([]).tiles.get(0)!.size).toBe(0);
  });
});

describe('planTiles Randfälle', () => {
  it('negatives Jahr', () => {
    const p = planTiles([mk(1, -499)]);
    // Mitte -498.5 -> Kachel -499 (Abrunden, nicht Richtung 0)
    expect([...p.tiles.get(0)!.keys()]).toEqual([-499]);
    expect([...p.tiles.get(1)!.keys()]).toEqual([-50]);
    expect([...p.tiles.get(10)!.keys()]).toEqual([-1]);
  });
  it('Urknall-Punkt', () => {
    const e: PubEntry = { ...mk(1, 0), s: { year: BIG_BANG_YEAR, precision: 'hundert_millionen' } };
    const p = planTiles([e]);
    expect([...p.tiles.get(0)!.keys()]).toEqual([Math.floor(BIG_BANG_YEAR)]);
    expect([...p.tiles.get(10)!.keys()]).toEqual([Math.floor(BIG_BANG_YEAR / 1e10)]);
    expect(p.tiles.get(10)!.has(-2)).toBe(true);
  });
  it('Slot eines kurzen Zeitraums über zwei Kacheln wird begrenzt', () => {
    const range = mk(1, 1989, 1, 'a', 1991); // 1989..1992, Mitte 1990.5
    const comp = [mk(2, 1989, 5), mk(3, 1989, 5)]; // Mitte 1989.5 -> Kachel 198, Slot 19
    const l1 = planTiles([range, ...comp]).tiles.get(1)!;
    // Kachel 198: Mitte auf 1990 begrenzt -> Slot 19, verdrängt von 2 und 3
    expect(l1.get(198)!.map((e) => e.id)).toEqual([2, 3]);
    // Kachel 199: Mitte auf 1990 begrenzt -> Slot 0, keine Konkurrenz
    expect(l1.get(199)!.map((e) => e.id)).toEqual([1]);
  });
  it('SPAN_MIN_WIDTH-Grenze', () => {
    const p = planTiles([mk(1, 1980, 3, 'a', 1989), mk(2, 1980, 3, 'a', 1988)]); // Breite 10 bzw. 9
    expect(p.spans.map((e) => e.id)).toEqual([1]);
    expect(p.tiles.get(0)!.get(1980)!.map((e) => e.id)).toEqual([2]);
  });
});

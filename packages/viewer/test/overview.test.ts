import { describe, expect, it } from 'vitest';
import { BIG_BANG_YEAR, DENSITY_BINS, densityBin } from '@zeitlinie/core';
import { MAX_SPAN } from '../src/camera';
import { OVERVIEW_MIN_SPAN, overviewSpan, overviewT, overviewX } from '../src/overview';
import { densityBars } from '../src/overviewView';

describe('overview', () => {
  it('Eckpunkte', () => {
    expect(overviewX(BIG_BANG_YEAR, 1000, 2026)).toBeCloseTo(0, 9);
    expect(overviewX(2026, 1000, 2026)).toBeCloseTo(1000, 9);
  });

  it('streng monoton und Rundlauf', () => {
    let prev = -Infinity;
    for (const t of [BIG_BANG_YEAR, -66e6, -1e6, -9999, 0, 1000, 1980, 2020, 2025.5, 2026]) {
      const x = overviewX(t, 1000, 2026);
      expect(x).toBeGreaterThan(prev);
      prev = x;
      expect(overviewT(x, 1000, 2026)).toBeCloseTo(t, 4);
    }
  });

  it('klemmt', () => {
    expect(overviewX(3000, 1000, 2026)).toBeCloseTo(1000, 9);
    expect(overviewX(-1e12, 1000, 2026)).toBeCloseTo(0, 9);
    expect(overviewT(-5, 1000, 2026)).toBeCloseTo(BIG_BANG_YEAR, 0);
    expect(overviewT(5000, 1000, 2026)).toBeCloseTo(2026, 9);
  });
});

describe('densityBars', () => {
  const counts = new Array<number>(DENSITY_BINS).fill(0);
  counts[densityBin(1980.5, 2026)] = 30;
  counts[densityBin(-499.5, 2026)] = 2;
  counts[densityBin(-66e6, 2026)] = 1;
  const density = { bins: DENSITY_BINS, nowYear: 2026, counts };

  it('Balken liegen an der Stelle ihrer Einträge (nicht am Rand)', () => {
    const bars = densityBars(density, 1000, 2026);
    expect(bars).toHaveLength(3);
    for (const [t, n] of [[1980.5, 30], [-499.5, 2], [-66e6, 1]] as [number, number][]) {
      const x = overviewX(t, 1000, 2026);
      const bar = bars.find((b) => b.x0 <= x + 1e-9 && x <= b.x1 + 1e-9);
      expect(bar?.count).toBe(n);
      expect(bar!.x1).toBeLessThan(1000);
    }
  });

  it('Jahreswechsel seit der Veröffentlichung verschiebt nur geringfügig', () => {
    const bars = densityBars(density, 1000, 2027);
    const b = bars.find((x) => x.count === 30)!;
    const x = overviewX(1980.5, 1000, 2027);
    expect(Math.abs((b.x0 + b.x1) / 2 - x)).toBeLessThan(5);
  });

  it('ohne Dichte oder Breite leer', () => {
    expect(densityBars(undefined, 1000, 2026)).toEqual([]);
    expect(densityBars(density, 0, 2026)).toEqual([]);
  });
});

describe('overviewSpan', () => {
  it('wächst mit dem Abstand zur Gegenwart und ist begrenzt', () => {
    expect(overviewSpan(2026, 2026)).toBe(OVERVIEW_MIN_SPAN);
    expect(overviewSpan(1980, 2026)).toBeCloseTo(0.8 * 47, 9);
    expect(overviewSpan(2000 - 66e6, 2026)).toBeCloseTo(0.8 * (66e6 + 27), 0);
    expect(overviewSpan(BIG_BANG_YEAR, 2026)).toBeLessThanOrEqual(MAX_SPAN);
    let prev = 0;
    for (const t of [2026, 1900, 0, -1e4, -1e6, -1e9, BIG_BANG_YEAR]) {
      const s = overviewSpan(t, 2026);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });
});

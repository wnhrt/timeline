import { describe, expect, it } from 'vitest';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import { overviewT, overviewX } from '../src/overview';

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

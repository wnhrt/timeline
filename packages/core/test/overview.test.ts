import { describe, expect, it } from 'vitest';
import { BIG_BANG_YEAR, DENSITY_BINS, densityBin, overviewFraction, overviewTime } from '@zeitlinie/core';

describe('overviewFraction / overviewTime', () => {
  it('Eckpunkte und Rundlauf', () => {
    expect(overviewFraction(BIG_BANG_YEAR, 2026)).toBeCloseTo(0, 12);
    expect(overviewFraction(2026, 2026)).toBeCloseTo(1, 12);
    for (const t of [BIG_BANG_YEAR, -66e6, -10000, -500, 0, 1980, 2025.5]) {
      expect(overviewTime(overviewFraction(t, 2026), 2026)).toBeCloseTo(t, 4);
    }
  });
});

describe('densityBin', () => {
  it('ordnet Zeitpunkte dem Abschnitt zu, dessen Zeitbereich sie enthält', () => {
    for (const t of [BIG_BANG_YEAR + 1, -66e6, -500000, -10000, -500, 0, 1000, 1980, 2020]) {
      const k = densityBin(t, 2026);
      const lo = overviewTime(k / DENSITY_BINS, 2026);
      const hi = overviewTime((k + 1) / DENSITY_BINS, 2026);
      expect(t).toBeGreaterThanOrEqual(lo - 1e-6);
      expect(t).toBeLessThanOrEqual(hi + 1e-6);
    }
  });

  it('Menschheitsgeschichte landet nicht im letzten Abschnitt', () => {
    expect(densityBin(1980, 2026)).toBeLessThan(DENSITY_BINS - 1);
    expect(densityBin(-500, 2026)).toBeLessThan(densityBin(1000, 2026));
    expect(densityBin(1000, 2026)).toBeLessThan(densityBin(1980, 2026));
  });

  it('klemmt außerhalb', () => {
    expect(densityBin(-1e12, 2026)).toBe(0);
    expect(densityBin(3000, 2026)).toBe(DENSITY_BINS - 1);
  });
});

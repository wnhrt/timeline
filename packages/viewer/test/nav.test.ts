import { describe, expect, it } from 'vitest';
import { axisRange, entryRange } from '@zeitlinie/core';
import type { PubEpoch } from '@zeitlinie/core';
import { epochView, formatCenter, fractionalYear } from '../src/nav';

describe('epochView', () => {
  it('zentriert auf die Epoche mit 1,2-facher Breite', () => {
    const ep: PubEpoch = {
      id: 1,
      name: 'Jura',
      s: { year: -200998000, precision: 'million' },
      e: { year: -144998000, precision: 'million' },
      color: '#000',
      layer: 'geologisch',
    };
    const [a, b] = entryRange(ep.s, ep.e);
    const v = epochView(ep);
    expect(v.center).toBe((a + b) / 2);
    expect(v.span).toBeCloseTo((b - a) * 1.2, 0);
  });
});

describe('fractionalYear', () => {
  it('liefert die Tagesmitte, nicht den 1. Januar', () => {
    expect(fractionalYear(2026, 1, 1)).toBeCloseTo(2026 + 0.5 / 365, 12);
    expect(fractionalYear(2026, 12, 15)).toBeCloseTo(2026 + 348.5 / 365, 12);
    const [a, b] = axisRange({ year: 2024, month: 3, day: 1, precision: 'tag' });
    expect(fractionalYear(2024, 3, 1)).toBe((a + b) / 2);
  });
});

describe('formatCenter', () => {
  it('passt die Genauigkeit an die Spanne an', () => {
    expect(formatCenter(1980.5, 10)).toBe('1980');
    expect(formatCenter(1980.2, 0.5)).toBe('März 1980');
    expect(formatCenter(1980 + (31 + 13.5) / 366, 0.05)).toBe('14. Februar 1980');
    expect(formatCenter(2000 - 66e6, 1e7)).toBe('vor 66 Mio. Jahren');
    expect(formatCenter(-30000, 2e4)).toBe('vor 32.000 Jahren');
    expect(formatCenter(0.5, 10)).toBe('1 v. Chr.');
    expect(formatCenter(-0.5, 10)).toBe('2 v. Chr.');
    expect(formatCenter(-13799998000, 2.76e10)).toBe('vor 13,8 Mrd. Jahren');
  });
});

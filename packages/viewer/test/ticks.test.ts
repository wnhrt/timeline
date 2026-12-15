import { describe, expect, it } from 'vitest';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import { Camera, MAX_SPAN, MIN_SPAN } from '../src/camera';
import { ticks } from '../src/ticks';

function cam(center: number, span: number, width = 1200): Camera {
  const c = new Camera(width, 2026);
  c.setView(center, span);
  return c;
}

describe('ticks', () => {
  it('Spanne 50 Jahre: Schritt 5 Jahre, Beschriftung "1980"', () => {
    const t = ticks(cam(1980, 50));
    const inView = t.filter((k) => k.t >= 1955 && k.t <= 2005).map((k) => k.t);
    expect(inView.slice(0, 3)).toEqual([1955, 1960, 1965]);
    expect(t.length).toBeGreaterThan(inView.length);
    expect(t.find((k) => k.t === 1980)?.label).toBe('1980');
    expect(t.find((k) => k.t === 1980)?.major).toBe(true);
    expect(t.find((k) => k.t === 1975)?.major).toBe(false);
  });

  it('Spanne 0,1 Jahre: Monats-/Tagesbeschriftung', () => {
    const t = ticks(cam(1980.2, 0.1));
    expect(t.length).toBeGreaterThanOrEqual(2);
    expect(t.some((k) => k.label.includes('März 1980'))).toBe(true);
  });

  it('Monatsschritt', () => {
    const t = ticks(cam(1980.5, 0.8));
    expect(t.map((k) => k.label)).toContain('Juli 1980');
    expect(t.find((k) => k.label === 'Juli 1980')?.t).toBeCloseTo(1980 + 6 / 12, 12);
  });

  it('Tagesschritt passt zu core axisRange', () => {
    const t = ticks(cam(1980.0, 7 / 365.25));
    expect(t.length).toBeGreaterThanOrEqual(2);
    expect(t.some((k) => k.t === 1980)).toBe(true);
    expect(t.find((k) => k.t === 1980)?.label).toBe('1. Januar 1980');
  });

  it('Jahre vor 10.000 v. Chr.: "vor … Mio. Jahren"', () => {
    const t = ticks(cam(-66e6, 1e8));
    expect(t.length).toBeGreaterThanOrEqual(2);
    for (const k of t) expect(k.label).toMatch(/^vor .* Mio\. Jahren$/);
  });

  it('alle Spannen: >= 2 Ticks, höchstens 200, keine NaN', () => {
    for (const center of [BIG_BANG_YEAR - 1.38e9, BIG_BANG_YEAR, -66e6, -5000, 0, 1980.2, 2031]) {
      for (let span = MIN_SPAN; span <= MAX_SPAN * 10; span *= 10) {
        for (const width of [320, 1200, 4000]) {
          const t = ticks(cam(center, span, width));
          expect(t.length).toBeGreaterThanOrEqual(2);
          expect(t.length).toBeLessThanOrEqual(200);
          for (const k of t) {
            expect(Number.isFinite(k.t)).toBe(true);
            expect(k.label).not.toMatch(/NaN|undefined/);
          }
        }
      }
    }
  });
});

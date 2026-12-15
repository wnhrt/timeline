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

  it('Tiefe Zeit: Beschriftungen eindeutig und geordnet (5×10^k-Schritte)', () => {
    for (const [center, span] of [
      [-1.5e9, 5e6 * 40],
      [-1.5e9, 1e9],
      [-1.2e10, 2.76e10],
      [-5e6, 5e6],
      [-2e6, 4e6],
      [-3e5, 1e6],
      [BIG_BANG_YEAR, 2.76e10],
    ] as [number, number][]) {
      const t = ticks(cam(center, span));
      const labels = t.map((k) => k.label);
      expect(new Set(labels).size).toBe(labels.length);
      for (let i = 1; i < t.length; i++) expect(t[i]!.t).toBeGreaterThan(t[i - 1]!.t);
    }
  });

  it('Schritt 5e8: "vor 1,5 Mrd. Jahren"', () => {
    const t = ticks(cam(-1.5e9, 3e9, 1200));
    const labels = t.map((k) => k.label);
    expect(labels).toContain('vor 1,5 Mrd. Jahren');
    expect(labels).toContain('vor 1 Mrd. Jahren');
  });

  it('7-Tage-Schritt über die Jahresgrenze: Abstand >= 90 px, Raster läuft weiter', () => {
    for (const center of [1980.0, 1981.0, 2000.0, 2024.0, -3.0]) {
      const c = cam(center, 0.1, 1200);
      const t = ticks(c);
      expect(t.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < t.length; i++) {
        expect(c.toX(t[i]!.t) - c.toX(t[i - 1]!.t)).toBeGreaterThanOrEqual(90);
      }
    }
  });

  it('BC-Jahre haben runde Beschriftungen', () => {
    const t = ticks(cam(-1000, 5000));
    const labels = t.map((k) => k.label);
    expect(labels).toContain('1000 v. Chr.');
    expect(t.find((k) => k.label === '1000 v. Chr.')?.t).toBe(-999);
    expect(labels).toContain('500 v. Chr.');
    expect(labels).toContain('500');
    for (const k of t) expect(k.label).toMatch(/^\d+( v\. Chr\.)?$/);
  });

  it('Grenze −9999/−10000: Kalender darüber, "vor … Jahren" darunter', () => {
    const t = ticks(cam(-10000, 8000));
    const labels = t.map((k) => k.label);
    expect(labels).toContain('10.000 v. Chr.');
    expect(labels.some((l) => l.startsWith('vor '))).toBe(true);
    for (const k of t) {
      if (k.t >= -9999) expect(k.label).toMatch(/v\. Chr\.|^\d+$/);
      else expect(k.label).toMatch(/^vor /);
    }
    const ts = t.map((k) => k.t);
    expect(new Set(t.map((k) => k.label)).size).toBe(t.length);
    expect([...ts].sort((a, b) => a - b)).toEqual(ts);
  });

  it('Tiefe Zeit: runde „vor X Jahren“ bei Spannen 2e4, 2e5, 2e6', () => {
    for (const [center, span] of [
      [-30000, 2e4],
      [-300000, 2e5],
      [-3e6, 2e6],
      [-30000, 2e4 * 1.37],
      [-123456, 2e5 * 0.77],
    ] as [number, number][]) {
      const c = cam(center, span);
      const t = ticks(c);
      const deep = t.filter((k) => k.t < -9999);
      expect(deep.length).toBeGreaterThanOrEqual(2);
      const steps = deep.slice(1).map((k, i) => k.t - deep[i]!.t);
      const step = Math.min(...steps);
      for (const k of deep) {
        const ago = 2000 - k.t;
        expect(ago % step).toBe(0);
        // Beschriftung ohne „krumme“ Ziffern: nach den führenden Stellen nur Nullen.
        const digits = k.label.replace(/^vor /, '').replace(/ (Mio\. )?Jahren$/, '').replace(/[.,]/g, '');
        expect(k.label).toMatch(/^vor /);
        expect(digits.replace(/0+$/, '').length).toBeLessThanOrEqual(3);
      }
      if (span <= 3e4) expect(deep.map((k) => k.label)).toContain('vor 30.000 Jahren');
    }
  });

  it('Jahr 1 als beschrifteter Hauptstrich um das Jahr 0 (Spannen 20 und 10.000)', () => {
    for (const span of [20, 10000]) {
      const t = ticks(cam(0, span));
      const one = t.find((k) => k.t === 1);
      expect(one?.label).toBe('1');
      expect(one?.major).toBe(true);
      expect(new Set(t.map((k) => k.label)).size).toBe(t.length);
      const ts = t.map((k) => k.t);
      expect([...ts].sort((a, b) => a - b)).toEqual(ts);
    }
    // Auch bei großen Schritten (tiefe Zeit bis heute) steht „1“ zwischen tiefer Zeit und Gegenwart.
    for (const [center, span] of [[-30000, 2e5], [-1e6, 1e7], [-6e9, 2.76e10]] as [number, number][]) {
      const tk = ticks(cam(center, span));
      expect(tk.find((k) => k.t === 1)?.label).toBe('1');
      expect(new Set(tk.map((k) => k.label)).size).toBe(tk.length);
    }
    // Ohne Lücke: der Abstand zwischen benachbarten Strichen um das Jahr 0 ist höchstens ein Schritt.
    const t = ticks(cam(0, 10000));
    const i = t.findIndex((k) => k.t === 1);
    const step = t[i + 1]!.t - t[i]!.t + 1;
    expect(t[i]!.t - t[i - 1]!.t).toBeLessThanOrEqual(step);
  });
});

import { describe, expect, it } from 'vitest';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import { Camera, MAX_SPAN, MIN_SPAN } from '../src/camera';

describe('Camera', () => {
  it('zoomAt hält den Zeitpunkt unter x fest', () => {
    for (const [c, s, x, f] of [
      [1980.2, 50, 300, 2],
      [1980.2, 50, 900, 0.5],
      [-66e6, 1e8, 123, 7.3],
      [2000, 3, 1100, 100],
    ] as const) {
      const cam = new Camera(1200, 2026);
      cam.setView(c, s);
      const before = cam.toT(x);
      cam.zoomAt(x, f);
      expect(Math.abs(cam.toT(x) - before)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(before)));
    }
  });

  it('factor > 1 zoomt hinein', () => {
    const cam = new Camera(1000, 2026);
    cam.setView(1980, 100);
    cam.zoomAt(500, 2);
    expect(cam.span).toBeCloseTo(50, 9);
  });

  it('begrenzt die Spanne nach unten', () => {
    const cam = new Camera(1200, 2026);
    cam.setView(0, 1e-6);
    expect(cam.span).toBe(MIN_SPAN);
  });

  it('begrenzt Spanne und Mitte nach oben', () => {
    const cam = new Camera(1200, 2026);
    cam.setView(BIG_BANG_YEAR * 10, 1e12);
    expect(cam.span).toBe(MAX_SPAN);
    expect(cam.center).toBeCloseTo(BIG_BANG_YEAR - 0.1 * 13.8e9, 0);
    cam.setView(1e12, 10);
    expect(cam.center).toBe(2031);
  });

  it('ignoriert nicht endliche Werte', () => {
    const cam = new Camera(1200, 2026);
    cam.setView(1980, 10);
    cam.setView(NaN, Infinity);
    expect(cam.center).toBe(1980);
    expect(cam.span).toBe(10);
  });

  it('toT(toX(t)) ≈ t', () => {
    const cam = new Camera(1200, 2026);
    cam.setView(1980.2, 50);
    expect(cam.toT(cam.toX(1980.2))).toBeCloseTo(1980.2, 9);
    expect(cam.toX(1980.2)).toBeCloseTo(600, 9);
    cam.setView(BIG_BANG_YEAR, MAX_SPAN);
    expect(cam.toT(cam.toX(BIG_BANG_YEAR))).toBeCloseTo(BIG_BANG_YEAR, 3);
  });

  it('panBy verschiebt den Inhalt mit dem Zeiger', () => {
    const cam = new Camera(1000, 2026);
    cam.setView(1980, 100);
    const x0 = cam.toX(1980);
    cam.panBy(100);
    expect(cam.toX(1980)).toBeCloseTo(x0 + 100, 9);
  });
});

describe('Camera ohne Breite', () => {
  it('width <= 0 ergibt weder NaN noch Infinity', () => {
    for (const w of [0, -5, NaN]) {
      const cam = new Camera(w, 2026);
      cam.setView(1980, 50);
      for (const v of [cam.toX(1980), cam.toX(1990), cam.toT(0), cam.toT(10)]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      cam.zoomAt(0, 2);
      cam.panBy(5);
      expect(Number.isFinite(cam.center)).toBe(true);
      expect(Number.isFinite(cam.span)).toBe(true);
    }
  });
});

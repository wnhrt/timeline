import { describe, expect, it } from 'vitest';
import type { PubEntry, TimePoint } from '@zeitlinie/core';
import { Camera } from '../src/camera';
import { MARKER_WIDTH, ROW_HEIGHT, estimateWidth, hitTest, layoutLane } from '../src/layout';

function cam(center: number, span: number, width = 1200): Camera {
  const c = new Camera(width, 2026);
  c.setView(center, span);
  return c;
}

function entry(id: number, s: TimePoint, i = 3, e?: TimePoint): PubEntry {
  return { id, c: 'a', t: `Eintrag ${id}`, s, e, i, h: 'h' };
}

describe('layoutLane', () => {
  it('300 Einträge im selben Jahr: keine Überlappung, nichts geht verloren, Wichtigeres zuerst', () => {
    const entries = Array.from({ length: 300 }, (_, k) =>
      entry(k + 1, { year: 2000, precision: 'jahr' }, 1 + (k % 5)),
    );
    const c = cam(2000.5, 5);
    const { placed, overflow } = layoutLane(entries, c, 4);
    const total = placed.length + overflow.reduce((a, o) => a + o.count, 0);
    expect(total).toBe(300);
    expect(placed.length).toBe(4);
    for (const r of [0, 1, 2, 3]) {
      const row = placed.filter((p) => p.row === r).sort((a, b) => a.x - b.x);
      for (let k = 1; k < row.length; k++) expect(row[k]!.x - row[k - 1]!.x).toBeGreaterThanOrEqual(MARKER_WIDTH);
    }
    const expected = [...entries].sort((a, b) => b.i - a.i || a.id - b.id).slice(0, 4).map((e) => e.id);
    expect(placed.map((p) => p.id).sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
    expect(overflow.length).toBeGreaterThan(0);
  });

  it('spread entries: markers in a row never overlap and labels never collide', () => {
    const entries = Array.from({ length: 400 }, (_, k) =>
      entry(k + 1, { year: 2000, month: 1 + (k % 12), day: 1 + (k % 28), precision: 'tag' }, 1 + (k % 5)),
    );
    const c = cam(2000.5, 1);
    const { placed, overflow } = layoutLane(entries, c, 3);
    expect(placed.length + overflow.reduce((a, o) => a + o.count, 0)).toBe(400);
    for (const r of [0, 1, 2]) {
      const row = placed.filter((p) => p.row === r).sort((a, b) => a.x - b.x);
      for (let k = 1; k < row.length; k++) {
        expect(row[k]!.x - row[k - 1]!.x).toBeGreaterThanOrEqual(MARKER_WIDTH);
        if (row[k - 1]!.label) expect(row[k - 1]!.x + MARKER_WIDTH / 2 + 4 + row[k - 1]!.label!.length * 6.5).toBeLessThanOrEqual(row[k]!.x);
      }
    }
  });

  it('langer Zeitraum mit Anfang und Ende außerhalb wird trotzdem platziert', () => {
    const e = entry(
      1,
      { year: -201e6, precision: 'million' },
      5,
      { year: -145e6, precision: 'million' },
    );
    const c = cam(-170e6, 1e6);
    const { placed } = layoutLane([e], c, 3);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.x).toBeLessThanOrEqual(0);
    expect(placed[0]!.x2!).toBeGreaterThanOrEqual(c.pxWidth);
  });

  it('Marker komplett außerhalb werden weder platziert noch gezählt', () => {
    const e = entry(1, { year: 1000, precision: 'jahr' });
    const { placed, overflow } = layoutLane([e], cam(2000, 10), 3);
    expect(placed).toHaveLength(0);
    expect(overflow).toHaveLength(0);
  });

  it('Unschärfe: Genauigkeit million ist bei Spanne 1e7 unscharf, bei 1e9 nicht', () => {
    const e = entry(1, { year: -5e6, precision: 'million' });
    expect(layoutLane([e], cam(-5e6, 1e7), 3).placed[0]!.fuzzy).toBe(true);
    expect(layoutLane([e], cam(-5e6, 1e9), 3).placed[0]!.fuzzy).toBe(false);
  });

  it('Beschriftung nur wenn sie bis zum nächsten Element passt', () => {
    const a = entry(1, { year: 2000, precision: 'jahr' });
    const b = entry(2, { year: 2003, precision: 'jahr' });
    const c = cam(2002, 10, 1000); // 100 px pro Jahr -> 300 px Abstand
    const wide = layoutLane([a, b], c, 1, () => 100).placed;
    expect(wide.find((p) => p.id === 1)!.label).toBe('Eintrag 1');
    const narrow = layoutLane([a, b], c, 1, () => 400).placed;
    expect(narrow.find((p) => p.id === 1)!.label).toBeUndefined();
  });

  it('2000 Einträge laufen schnell', () => {
    const entries = Array.from({ length: 2000 }, (_, k) =>
      entry(k + 1, { year: 1900 + (k % 200), month: 1 + (k % 12), precision: 'monat' }, 1 + (k % 5)),
    );
    const c = cam(2000, 200);
    layoutLane(entries, c, 4);
    const t0 = performance.now();
    layoutLane(entries, c, 4);
    const ms = performance.now() - t0;
    console.log(`layoutLane 2000 entries: ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(20);
  });
});

describe('layoutLane Überzahl und Ränder', () => {
  it('bündelt zwei Cluster > 40 px Abstand zu zwei Bündeln am ersten verdrängten x', () => {
    // 100 px pro Jahr; rows 1: das wichtige Element belegt die Zeile
    const c = cam(2005, 10, 1000);
    const top = entry(1, { year: 2000, precision: 'jahr' }, 5);
    const near = [2000, 2000, 2000].map((y, k) => entry(10 + k, { year: y, precision: 'jahr' }, 1));
    const top2 = entry(2, { year: 2003, precision: 'jahr' }, 5);
    const far = [2003, 2003].map((y, k) => entry(20 + k, { year: y, precision: 'jahr' }, 1));
    const { placed, overflow } = layoutLane([top, top2, ...near, ...far], c, 1);
    expect(placed.map((p) => p.id)).toContain(1);
    expect(overflow).toHaveLength(2);
    expect(overflow[0]!.count).toBe(3);
    expect(overflow[0]!.x).toBeCloseTo(c.toX(2000.5));
    expect(overflow[1]!.count).toBe(2);
    expect(overflow[1]!.x).toBeCloseTo(c.toX(2003.5));
  });

  it('schneidet Zeiträume an [−8, Breite+8] und begrenzt Unschärfe', () => {
    const c = cam(2000, 10, 1000);
    const r = entry(1, { year: 1000, precision: 'jahr' }, 3, { year: 3000, precision: 'jahr' });
    const p = layoutLane([r], c, 2).placed[0]!;
    expect(p.x).toBe(-MARKER_WIDTH);
    expect(p.x2).toBe(1000 + MARKER_WIDTH);
    const f = entry(2, { year: 2000, precision: 'jahrtausend' });
    const q = layoutLane([f], c, 2).placed[0]!;
    expect(q.fuzzy).toBe(true);
    expect(q.fuzzyX0!).toBeGreaterThanOrEqual(-MARKER_WIDTH);
    expect(q.fuzzyX0! + q.fuzzyWidth!).toBeLessThanOrEqual(1000 + MARKER_WIDTH);
  });
});

describe('hitTest', () => {
  const placed = [{ id: 7, x: 100, row: 1, fuzzy: false }];
  const top = 50;
  const y = top + ROW_HEIGHT * 1 + ROW_HEIGHT / 2;
  it('trifft in der Mitte und ±4 px', () => {
    expect(hitTest(placed, top, ROW_HEIGHT, 100, y)).toBe(7);
    expect(hitTest(placed, top, ROW_HEIGHT, 96, y)).toBe(7);
    expect(hitTest(placed, top, ROW_HEIGHT, 104, y)).toBe(7);
  });
  it('liefert null daneben', () => {
    expect(hitTest(placed, top, ROW_HEIGHT, 105, y)).toBeNull();
    expect(hitTest(placed, top, ROW_HEIGHT, 100, top + 5)).toBeNull();
  });
  it('mehrere Elemente, y unterhalb der letzten Zeile', () => {
    const many = [
      { id: 1, x: 100, row: 0, fuzzy: false },
      { id: 2, x: 100, row: 1, fuzzy: false },
      { id: 3, x: 200, row: 1, fuzzy: false },
    ];
    expect(hitTest(many, top, ROW_HEIGHT, 100, top + ROW_HEIGHT + 2)).toBe(2);
    expect(hitTest(many, top, ROW_HEIGHT, 200, top + ROW_HEIGHT + 2)).toBe(3);
    expect(hitTest(many, top, ROW_HEIGHT, 100, top + 2)).toBe(1);
    expect(hitTest(many, top, ROW_HEIGHT, 100, top + ROW_HEIGHT * 5)).toBeNull();
    expect(hitTest(many, top, ROW_HEIGHT, 100, top - 3)).toBeNull();
  });
  it('trifft Balken über ihre Länge', () => {
    const bar = [{ id: 9, x: 10, x2: 300, row: 0, fuzzy: false }];
    expect(hitTest(bar, top, ROW_HEIGHT, 150, top + 3)).toBe(9);
  });
  it('trifft die Beschriftung eines Eintrags (Fläche aus layoutLane)', () => {
    const c = cam(2000.5, 2);
    const e = entry(5, { year: 2000, month: 3, precision: 'monat' }, 3);
    const { placed } = layoutLane([e], c, 2);
    const p = placed[0]!;
    expect(p.label).toBe('Eintrag 5');
    const [a, b] = p.labelBox!;
    expect(a).toBeGreaterThan(p.x + MARKER_WIDTH / 2);
    expect(b - a).toBeCloseTo(estimateWidth('Eintrag 5'), 6);
    const y = top + ROW_HEIGHT / 2;
    expect(hitTest(placed, top, ROW_HEIGHT, (a + b) / 2, y)).toBe(5);
    expect(hitTest(placed, top, ROW_HEIGHT, b - 1, y)).toBe(5);
    expect(hitTest(placed, top, ROW_HEIGHT, b + 2, y)).toBeNull();
  });
  it('Marker geht vor fremder Beschriftung', () => {
    const two = [
      { id: 1, x: 100, row: 0, fuzzy: false, label: 'lang', labelBox: [108, 200] as [number, number] },
      { id: 2, x: 150, row: 0, fuzzy: false },
    ];
    expect(hitTest(two, top, ROW_HEIGHT, 150, top + 3)).toBe(2);
    expect(hitTest(two, top, ROW_HEIGHT, 120, top + 3)).toBe(1);
  });
});

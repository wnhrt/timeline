import { axisCenter, axisRange, entryRange } from '@zeitlinie/core';
import type { PubEntry } from '@zeitlinie/core';
import type { Camera } from './camera';

/** Breite eines Punkt-Markers in px. */
export const MARKER_WIDTH = 8;
/** Höhe einer Zeile in px. */
export const ROW_HEIGHT = 18;
/** Verdrängte Einträge näher als dies am ersten des Bündels werden zu einem „+N“ zusammengefasst. */
export const OVERFLOW_MERGE_PX = 40;

const GAP = 2;
const LABEL_PAD = 4;
const FUZZY_PX = 4;

export interface Placed {
  id: number;
  x: number;
  /** Nur bei Zeiträumen. */
  x2?: number;
  row: number;
  label?: string;
  /** Beschriftungsfläche [start, end] in px (nur wenn `label`); zählt beim Treffertest mit. */
  labelBox?: [number, number];
  /** Unschärfe ≥ 4 px breit. */
  fuzzy: boolean;
  /** Breite der Unschärfe in px, auf den sichtbaren Bereich [−8, Breite+8] begrenzt (nur wenn `fuzzy`). */
  fuzzyWidth?: number;
  /** Linke Kante der (begrenzten) Unschärfe (nur wenn `fuzzy`). */
  fuzzyX0?: number;
}

export interface Overflow {
  x: number;
  count: number;
}

/** Belegter Bereich [start, end] eines platzierten Elements. */
export function occupied(p: Placed): [number, number] {
  return p.x2 === undefined ? [p.x - MARKER_WIDTH / 2, p.x + MARKER_WIDTH / 2] : [p.x, p.x2];
}

/**
 * Beschriftungsfläche [start, end] zu einer Textbreite: bei Zeiträumen innerhalb des Balkens,
 * wenn sie dort hineinpasst, sonst rechts neben dem Element.
 */
export function labelBox(p: Placed, textWidth: number): [number, number] {
  const [, end] = occupied(p);
  if (p.x2 !== undefined) {
    const start = Math.max(p.x, 0) + LABEL_PAD;
    if (start + textWidth <= p.x2 - GAP) return [start, start + textWidth];
  }
  return [end + LABEL_PAD, end + LABEL_PAD + textWidth];
}

/** Standard-Schätzung der Textbreite. */
export function estimateWidth(text: string): number {
  return text.length * 6.5;
}

interface Cand {
  e: PubEntry;
  x: number;
  x2: number | undefined;
  a: number;
  b: number;
}

interface Row {
  starts: number[];
  ends: number[];
}

function lowerBound(arr: number[], v: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Ordnet Einträge einer Spur Zeilen zu. Wichtigere zuerst (Wichtigkeit absteigend, id aufsteigend),
 * je in die oberste Zeile mit freiem Platz. Pro Zeile sortierte, überschneidungsfreie Intervalle
 * (Binärsuche), insgesamt O(n log n).
 */
export function layoutLane(
  entries: PubEntry[],
  cam: Camera,
  rows: number,
  measure: (text: string) => number = estimateWidth,
): { placed: Placed[]; overflow: Overflow[] } {
  const w = cam.pxWidth;
  const lo = -MARKER_WIDTH;
  const hi = w + MARKER_WIDTH;
  const half = MARKER_WIDTH / 2;
  const nRows = Math.max(1, Math.floor(rows));
  const pxPerYear = w / cam.span;

  const cands: Cand[] = [];
  for (let k = 0; k < entries.length; k++) {
    const e = entries[k]!;
    if (e.e === undefined) {
      const x = cam.toX(axisCenter(e.s));
      if (!(x + half >= lo && x - half <= hi)) continue;
      cands.push({ e, x, x2: undefined, a: x - half, b: x + half });
    } else {
      const [t0, t1] = entryRange(e.s, e.e);
      const rawA = cam.toX(t0);
      const rawB = cam.toX(t1);
      if (!(rawB >= lo && rawA <= hi)) continue;
      const x = Math.max(rawA, lo);
      const x2 = Math.max(Math.min(rawB, hi), x + MARKER_WIDTH);
      cands.push({ e, x, x2, a: x, b: x2 });
    }
  }
  cands.sort((p, q) => q.e.i - p.e.i || p.e.id - q.e.id);

  const grid: Row[] = [];
  for (let r = 0; r < nRows; r++) grid.push({ starts: [], ends: [] });

  const placed: Placed[] = [];
  const texts = new Map<Placed, string>();
  const displaced: number[] = [];
  for (let k = 0; k < cands.length; k++) {
    const c = cands[k]!;
    let done = false;
    for (let r = 0; r < nRows && !done; r++) {
      const row = grid[r]!;
      const idx = lowerBound(row.starts, c.a);
      if (idx > 0 && row.ends[idx - 1]! + GAP > c.a) continue;
      if (idx < row.starts.length && row.starts[idx]! < c.b + GAP) continue;
      row.starts.splice(idx, 0, c.a);
      row.ends.splice(idx, 0, c.b);
      const p: Placed = { id: c.e.id, x: c.x, row: r, fuzzy: false };
      if (c.x2 !== undefined) p.x2 = c.x2;
      else {
        const [f0, f1] = axisRange(c.e.s);
        const fw = (f1 - f0) * pxPerYear;
        if (fw >= FUZZY_PX) {
          p.fuzzy = true;
          const f0x = Math.max(c.x - fw / 2, lo);
          const f1x = Math.min(c.x + fw / 2, hi);
          p.fuzzyX0 = f0x;
          p.fuzzyWidth = Math.max(0, f1x - f0x);
        }
      }
      placed.push(p);
      texts.set(p, c.e.t);
      done = true;
    }
    if (!done) displaced.push(c.x);
  }

  // Beschriftungen: je Zeile nach x sortiert, nur wenn bis zum nächsten Element frei.
  placed.sort((p, q) => p.row - q.row || occupied(p)[0] - occupied(q)[0]);
  for (let k = 0; k < placed.length; k++) {
    const p = placed[k]!;
    const text = texts.get(p);
    if (!text) continue;
    const box = labelBox(p, measure(text));
    const next = k + 1 < placed.length && placed[k + 1]!.row === p.row ? occupied(placed[k + 1]!)[0] : Infinity;
    // Innerhalb des Balkens liegt der Text vor dem nächsten Element; sonst muss er davor enden.
    if (box[1] <= Math.min(w, next - GAP)) {
      p.label = text;
      p.labelBox = box;
    }
  }

  // Überzahl bündeln.
  displaced.sort((p, q) => p - q);
  const overflow: Overflow[] = [];
  let cur: Overflow | undefined;
  for (let k = 0; k < displaced.length; k++) {
    const x = displaced[k]!;
    if (cur && x - cur.x <= OVERFLOW_MERGE_PX) cur.count++;
    else {
      cur = { x, count: 1 };
      overflow.push(cur);
    }
  }
  return { placed, overflow };
}

/**
 * Id des Eintrags unter (x, y) oder null. `laneTop` = y der obersten Zeile. Trifft Marker/Balken
 * (bei mehreren der nächstgelegene) und sonst die gezeichnete Beschriftung.
 */
export function hitTest(
  placed: Placed[],
  laneTop: number,
  rowHeight: number,
  x: number,
  y: number,
): number | null {
  const row = Math.floor((y - laneTop) / rowHeight);
  if (y < laneTop || row < 0) return null;
  let best: number | null = null;
  let bestDist = Infinity;
  for (let k = 0; k < placed.length; k++) {
    const p = placed[k]!;
    if (p.row !== row) continue;
    const [a, b] = occupied(p);
    if (x < a || x > b) continue;
    const d = Math.abs(x - (a + b) / 2);
    if (d < bestDist) {
      best = p.id;
      bestDist = d;
    }
  }
  if (best !== null) return best;
  for (let k = 0; k < placed.length; k++) {
    const p = placed[k]!;
    if (p.row !== row || !p.labelBox) continue;
    if (x >= p.labelBox[0] && x <= p.labelBox[1]) return p.id;
  }
  return null;
}

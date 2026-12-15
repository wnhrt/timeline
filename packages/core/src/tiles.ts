import { axisCenter, entryRange } from './time';
import type { PubEntry } from './published';

export const MAX_LEVEL = 10;
export const SLOTS_PER_TILE = 20;
export const TOP_PER_SLOT = 2;
export const SPAN_MIN_WIDTH = 10;

export function levelForSpan(span: number): number {
  if (!(span > 0)) return 0;
  const l = Math.ceil(Math.log10(span)) - 1;
  return Math.min(MAX_LEVEL, Math.max(0, l));
}

export function tileWidth(level: number): number {
  return 10 ** level;
}

export function tileIndex(t: number, level: number): number {
  return Math.floor(t / tileWidth(level));
}

/**
 * Alle Kachelindizes von tileIndex(from) bis tileIndex(to), jeweils einschließlich.
 * Der Aufrufer muss `level` aus `levelForSpan(to - from)` nehmen, sonst entstehen
 * sehr viele Indizes.
 */
export function tilesInRange(level: number, from: number, to: number): number[] {
  const a = tileIndex(from, level);
  const b = tileIndex(to, level);
  const out: number[] = [];
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}

interface Item {
  entry: PubEntry;
  center: number;
  range: [number, number];
}

function byAxis(a: Item, b: Item): number {
  return a.center - b.center || a.entry.id - b.entry.id;
}

function slotOf(center: number, tileStart: number, width: number): number {
  const c = Math.min(Math.max(center, tileStart), tileStart + width);
  const slot = Math.floor((c - tileStart) / (width / SLOTS_PER_TILE));
  return Math.min(SLOTS_PER_TILE - 1, Math.max(0, slot));
}

export function planTiles(entries: PubEntry[]): {
  spans: PubEntry[];
  tiles: Map<number, Map<number, PubEntry[]>>;
} {
  const spanItems: Item[] = [];
  const items: Item[] = [];
  for (const entry of entries) {
    const range = entryRange(entry.s, entry.e);
    if (entry.e && range[1] - range[0] >= SPAN_MIN_WIDTH) {
      spanItems.push({ entry, center: (range[0] + range[1]) / 2, range });
    } else if (entry.e) {
      items.push({ entry, center: (range[0] + range[1]) / 2, range });
    } else {
      const c = axisCenter(entry.s);
      items.push({ entry, center: c, range: [c, c] });
    }
  }
  spanItems.sort(byAxis);

  const tiles = new Map<number, Map<number, PubEntry[]>>();
  for (let level = 0; level <= MAX_LEVEL; level++) {
    const w = tileWidth(level);
    const perTile = new Map<number, Item[]>();
    for (const it of items) {
      const [a, b] = it.range;
      const first = tileIndex(a, level);
      // Ende exklusiv: endet der Zeitraum genau an einer Kachelgrenze, bleibt er in der vorigen Kachel.
      const last = b > a ? Math.max(first, Math.ceil(b / w) - 1) : first;
      for (let idx = first; idx <= last; idx++) {
        let list = perTile.get(idx);
        if (!list) perTile.set(idx, (list = []));
        list.push(it);
      }
    }
    const levelMap = new Map<number, PubEntry[]>();
    for (const [idx, list] of perTile) {
      let chosen: Item[] = list;
      if (level >= 1) {
        const groups = new Map<string, Item[]>();
        for (const it of list) {
          const key = `${it.entry.c}\u0000${slotOf(it.center, idx * w, w)}`;
          let g = groups.get(key);
          if (!g) groups.set(key, (g = []));
          g.push(it);
        }
        chosen = [];
        for (const g of groups.values()) {
          g.sort((x, y) => y.entry.i - x.entry.i || x.entry.id - y.entry.id);
          chosen.push(...g.slice(0, TOP_PER_SLOT));
        }
      }
      if (chosen.length === 0) continue;
      levelMap.set(idx, [...chosen].sort(byAxis).map((x) => x.entry));
    }
    tiles.set(level, levelMap);
  }
  return { spans: spanItems.map((x) => x.entry), tiles };
}

import { MAX_LEVEL, entryRange, levelForSpan, tileWidth, tilesInRange } from '@zeitlinie/core';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import type { Camera } from './camera';

export interface TileLoaderOptions {
  cacheSize?: number;
  retryDelaysMs?: number[];
}

const MAX_CONCURRENT = 6;
const GIVE_UP_RETRY_MS = 60_000;
/** Sichtbarer Bereich wird für die Rückgabe um diesen Anteil der Spanne je Seite erweitert. */
const VISIBLE_MARGIN = 0.1;

type Status = 'loading' | 'loaded' | 'waiting' | 'gaveup';

interface Tile {
  level: number;
  index: number;
  hash: string;
  status: Status;
  entries: PubEntry[];
  /** Fehlversuche in der aktuellen Serie. */
  failures: number;
  /** Nach dem Aufgeben: nur ein einzelner Versuch, kein Wiederholen. */
  single: boolean;
  gaveUpAt: number;
  lastUsed: number;
}

/**
 * Lädt Kacheln des veröffentlichten Datenpakets (LRU-Cache, Rückgriff auf gröbere Stufen,
 * Vorabladen, Wiederholung bei Fehlern). Nichts davon wirft nach außen.
 */
export class TileLoader {
  private readonly tiles = new Map<string, Tile>();
  private readonly known = new Map<string, string>();
  private readonly cacheSize: number;
  private readonly retryDelays: number[];
  private readonly listeners: (() => void)[] = [];
  private queue: Tile[] = [];
  private inflight = 0;
  private clock = 0;
  private version = 0;
  /** Schlüssel der Kacheln des zuletzt angeforderten sichtbaren Bereichs (vor Verdrängung geschützt). */
  private protectedKeys = new Set<string>();
  private view: { level: number; lo: number; hi: number } | null = null;
  private memo: { key: string; version: number; result: PubEntry[] } | null = null;

  constructor(
    manifest: Manifest,
    private readonly fetchJson: (path: string) => Promise<unknown>,
    opts: TileLoaderOptions = {},
  ) {
    this.cacheSize = Math.max(1, opts.cacheSize ?? 400);
    this.retryDelays = opts.retryDelaysMs ?? [2000, 5000, 10000];
    for (const [level, list] of Object.entries(manifest.tiles)) {
      for (const [index, , hash] of list) this.known.set(`${level}/${index}`, hash);
    }
  }

  onChange(cb: () => void): void {
    this.listeners.push(cb);
  }

  ensure(cam: Camera): void {
    const span = cam.span;
    if (!(span > 0) || !Number.isFinite(cam.center)) return;
    const level = levelForSpan(span);
    const lo = cam.center - span / 2;
    const hi = cam.center + span / 2;
    const visible = tilesInRange(level, lo, hi);
    const inView = new Set(visible);
    const ahead = [...tilesInRange(level, lo - span, lo), ...tilesInRange(level, hi, hi + span)].filter(
      (i) => !inView.has(i),
    );

    const margin = span * VISIBLE_MARGIN;
    this.view = { level, lo: lo - margin, hi: hi + margin };
    this.protectedKeys = new Set(visible.map((i) => `${level}/${i}`));
    const wanted: Tile[] = [];
    const push = (lvl: number, idx: number): void => {
      const tile = this.tileFor(lvl, idx);
      if (!tile) return;
      tile.lastUsed = ++this.clock;
      if (tile.status === 'gaveup') {
        if (Date.now() - tile.gaveUpAt < GIVE_UP_RETRY_MS) return;
        tile.status = 'waiting';
        tile.failures = 0;
        tile.single = true;
        wanted.push(tile);
      } else if (tile.status === 'waiting' && tile.failures === 0) {
        wanted.push(tile);
      }
    };
    for (const i of visible) push(level, i);
    for (const i of ahead) push(level, i);
    // Eine gröbere Stufe als Rückfall, damit beim Zoomen sofort etwas zu sehen ist.
    if (level < MAX_LEVEL) for (const i of tilesInRange(level + 1, lo, hi)) push(level + 1, i);
    this.queue = wanted;
    this.pump();
  }

  visible(cam: Camera): PubEntry[] {
    const span = cam.span;
    if (!(span > 0) || !Number.isFinite(cam.center)) return [];
    const level = levelForSpan(span);
    const lo = cam.center - span / 2 - span * VISIBLE_MARGIN;
    const hi = cam.center + span / 2 + span * VISIBLE_MARGIN;
    const key = `${level}:${lo}:${hi}`;
    if (this.memo && this.memo.key === key && this.memo.version === this.version) {
      this.touchVisible(level, lo, hi);
      return this.memo.result;
    }
    const seen = new Set<number>();
    const result: PubEntry[] = [];
    const take = (list: PubEntry[]): void => {
      for (const e of list) {
        if (seen.has(e.id)) continue;
        const [a, b] = entryRange(e.s, e.e);
        if (b < lo || a > hi) continue;
        seen.add(e.id);
        result.push(e);
      }
    };
    const w = tileWidth(level);
    for (const idx of tilesInRange(level, lo, hi)) {
      const k = `${level}/${idx}`;
      const state = this.state(level, idx);
      if (state === 'empty') continue;
      if (state === 'loaded') {
        const t = this.tiles.get(k)!;
        t.lastUsed = ++this.clock;
        take(t.entries);
        continue;
      }
      // Nicht geladen: nächstgröbere Stufe, die den Abschnitt vollständig abdeckt.
      const from = Math.max(lo, idx * w);
      const to = Math.min(hi, (idx + 1) * w);
      for (let m = level + 1; m <= MAX_LEVEL; m++) {
        const wm = tileWidth(m);
        const first = Math.floor(from / wm);
        const last = Math.max(first, Math.ceil(to / wm) - 1);
        let ready = true;
        for (let j = first; j <= last; j++) if (this.state(m, j) === 'missing') ready = false;
        if (!ready) continue;
        for (let j = first; j <= last; j++) {
          const t = this.tiles.get(`${m}/${j}`);
          if (t && t.status === 'loaded') {
            t.lastUsed = ++this.clock;
            take(t.entries);
          }
        }
        break;
      }
    }
    this.memo = { key, version: this.version, result };
    return result;
  }

  private touchVisible(level: number, lo: number, hi: number): void {
    for (const idx of tilesInRange(level, lo, hi)) {
      const t = this.tiles.get(`${level}/${idx}`);
      if (t) t.lastUsed = ++this.clock;
    }
  }

  /** 'empty': nicht im Manifest; 'loaded'; sonst 'missing'. */
  private state(level: number, index: number): 'empty' | 'loaded' | 'missing' {
    const k = `${level}/${index}`;
    if (!this.known.has(k)) return 'empty';
    return this.tiles.get(k)?.status === 'loaded' ? 'loaded' : 'missing';
  }

  private tileFor(level: number, index: number): Tile | undefined {
    const k = `${level}/${index}`;
    const hash = this.known.get(k);
    if (hash === undefined) return undefined;
    let tile = this.tiles.get(k);
    if (!tile) {
      tile = {
        level,
        index,
        hash,
        status: 'waiting',
        entries: [],
        failures: 0,
        single: false,
        gaveUpAt: 0,
        lastUsed: ++this.clock,
      };
      this.tiles.set(k, tile);
    }
    return tile;
  }

  private pump(): void {
    while (this.inflight < MAX_CONCURRENT && this.queue.length > 0) {
      const tile = this.queue.shift()!;
      if (tile.status !== 'waiting') continue;
      void this.load(tile);
    }
  }

  private async load(tile: Tile): Promise<void> {
    tile.status = 'loading';
    this.inflight++;
    let entries: PubEntry[] | null = null;
    try {
      const data = await this.fetchJson(`tiles/${tile.level}/${tile.index}.${tile.hash}.json`);
      if (Array.isArray(data)) entries = data as PubEntry[];
    } catch {
      // wird unten wie ein Fehlschlag behandelt
    }
    this.inflight--;
    if (entries) {
      tile.entries = entries;
      tile.status = 'loaded';
      tile.failures = 0;
      tile.single = false;
      this.version++;
      this.evict();
      if (this.affectsView(tile)) this.notify();
    } else {
      this.fail(tile);
    }
    this.pump();
  }

  /** Liegt die Kachel auf der gerade angeforderten Stufe oder gröber und im sichtbaren Bereich (±10 %)? */
  private affectsView(tile: Tile): boolean {
    const v = this.view;
    if (!v || tile.level < v.level) return false;
    const w = tileWidth(tile.level);
    return tile.index * w <= v.hi && (tile.index + 1) * w >= v.lo;
  }

  private fail(tile: Tile): void {
    tile.failures++;
    const delay = this.retryDelays[tile.failures - 1];
    if (tile.single || delay === undefined) {
      tile.status = 'gaveup';
      tile.gaveUpAt = Date.now();
      return;
    }
    tile.status = 'waiting';
    setTimeout(() => {
      if (tile.status !== 'waiting') return;
      this.queue.unshift(tile);
      this.pump();
    }, delay);
  }

  private evict(): void {
    let loaded = 0;
    for (const t of this.tiles.values()) if (t.status === 'loaded') loaded++;
    if (loaded <= this.cacheSize) return;
    const candidates = [...this.tiles.entries()]
      .filter(([k, t]) => t.status === 'loaded' && !this.protectedKeys.has(k))
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [k] of candidates) {
      if (loaded <= this.cacheSize) break;
      this.tiles.delete(k);
      loaded--;
      this.version++;
    }
  }

  private notify(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // Zuhörerfehler dürfen das Laden nicht stören
      }
    }
  }
}

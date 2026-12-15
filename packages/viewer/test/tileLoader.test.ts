import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import { Camera } from '../src/camera';
import { TileLoader } from '../src/tileLoader';

function entry(id: number, year: number, endYear?: number): PubEntry {
  return {
    id,
    c: 'x',
    t: `E${id}`,
    s: { year, precision: 'jahr' },
    ...(endYear !== undefined ? { e: { year: endYear, precision: 'jahr' as const } } : {}),
    i: 3,
    h: 'h',
  };
}

function manifest(tiles: Manifest['tiles']): Manifest {
  return { version: 1, generatedAt: '', categories: [], epochs: [], spans: 'spans.x.json', tiles, density: { bins: 1, nowYear: 2026, counts: [0] } };
}

interface Pending {
  path: string;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

function controlled() {
  const pending: Pending[] = [];
  const calls: string[] = [];
  const fetchJson = (path: string) =>
    new Promise<unknown>((resolve, reject) => {
      calls.push(path);
      pending.push({ path, resolve, reject });
    });
  const take = (path: string) => {
    const i = pending.findIndex((p) => p.path === path);
    if (i < 0) throw new Error('nicht angefragt: ' + path);
    return pending.splice(i, 1)[0] as Pending;
  };
  return { fetchJson, calls, pending, take };
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

function cam(center: number, span: number): Camera {
  const c = new Camera(1000, 2026);
  c.setView(center, span);
  return c;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('TileLoader', () => {
  it('fordert keine Kacheln an, die nicht im Manifest stehen', () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'aaa']] }), f.fetchJson);
    loader.ensure(cam(1985.5, 10));
    expect(f.calls).toEqual(['tiles/0/1985.aaa.json']);
  });

  it('liefert vor dem Laden der feinen Stufe die gröbere, danach die feine, und meldet onChange', async () => {
    const f = controlled();
    const loader = new TileLoader(
      manifest({ '1': [[198, 2, 'c']], '0': [[1985, 1, 'a'], [1986, 1, 'b']] }),
      f.fetchJson,
    );
    const changes = vi.fn();
    loader.onChange(changes);

    const coarse = cam(1985, 100);
    loader.ensure(coarse);
    f.take('tiles/1/198.c.json').resolve([entry(1, 1985), entry(2, 1986)]);
    await flush();
    expect(changes).toHaveBeenCalledTimes(1);

    const fine = cam(1985.5, 10);
    loader.ensure(fine);
    expect(loader.visible(fine).map((e) => e.id).sort()).toEqual([1, 2]);

    f.take('tiles/0/1985.a.json').resolve([entry(1, 1985), entry(3, 1985)]);
    f.take('tiles/0/1986.b.json').resolve([entry(1, 1985)]);
    await flush();
    expect(changes.mock.calls.length).toBeGreaterThan(1);
    expect(loader.visible(fine).map((e) => e.id).sort()).toEqual([1, 3]);
  });

  it('fehlgeschlagene Anfrage: kein Fehler, Wiederholung nach 2000 ms, gröbere Daten bleiben', async () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '1': [[198, 1, 'c']], '0': [[1985, 1, 'a']] }), f.fetchJson);
    loader.ensure(cam(1985, 100));
    f.take('tiles/1/198.c.json').resolve([entry(1, 1985)]);
    await flush();

    const fine = cam(1985.5, 10);
    loader.ensure(fine);
    f.take('tiles/0/1985.a.json').reject(new Error('netz'));
    await flush();
    expect(loader.visible(fine).map((e) => e.id)).toEqual([1]);

    vi.advanceTimersByTime(1999);
    await flush();
    expect(f.pending).toHaveLength(0);
    loader.ensure(fine); // darf während Wartezeit nicht doppelt anfragen
    expect(f.pending).toHaveLength(0);
    vi.advanceTimersByTime(1);
    await flush();
    expect(f.pending.map((p) => p.path)).toEqual(['tiles/0/1985.a.json']);
    f.take('tiles/0/1985.a.json').resolve([entry(5, 1985)]);
    await flush();
    expect(loader.visible(fine).map((e) => e.id)).toEqual([5]);
  });

  it('gibt nach der letzten Wartezeit auf, versucht es aber nach 60 s bei ensure erneut', async () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'a']] }), f.fetchJson, {
      retryDelaysMs: [10, 20],
    });
    const c = cam(1985.5, 10);
    loader.ensure(c);
    f.take('tiles/0/1985.a.json').reject(1);
    await flush();
    vi.advanceTimersByTime(10);
    await flush();
    f.take('tiles/0/1985.a.json').reject(1);
    await flush();
    vi.advanceTimersByTime(20);
    await flush();
    f.take('tiles/0/1985.a.json').reject(1);
    await flush();
    vi.advanceTimersByTime(100000);
    await flush();
    expect(f.pending).toHaveLength(0);
    loader.ensure(c);
    expect(f.pending).toHaveLength(1);
    f.take('tiles/0/1985.a.json').reject(1);
    await flush();
    loader.ensure(c); // höchstens ein Versuch pro 60 s
    expect(f.pending).toHaveLength(0);
  });

  it('wirft bei synchron werfendem fetchJson nicht und wiederholt', async () => {
    let n = 0;
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'a']] }), () => {
      n++;
      if (n === 1) throw new Error('sync');
      return new Promise(() => {});
    });
    expect(() => loader.ensure(cam(1985.5, 10))).not.toThrow();
    await flush();
    expect(n).toBe(1);
    vi.advanceTimersByTime(2000);
    await flush();
    expect(n).toBe(2);
  });

  it('holt eine Wiederholung nach, auch wenn bei Ablauf des Timers alle 6 Plätze belegt sind und ensure läuft', async () => {
    const f = controlled();
    const tiles: [number, number, string][] = [];
    for (let y = 1900; y < 1920; y++) tiles.push([y, 1, 'h']);
    const loader = new TileLoader(manifest({ '0': tiles }), f.fetchJson);
    const c = cam(1910, 10);
    loader.ensure(c);
    expect(f.pending).toHaveLength(6);
    const first = f.pending[0] as Pending;
    f.take(first.path).reject(new Error('x'));
    await flush();
    // Platz wird sofort von einer anderen Kachel belegt
    expect(f.pending).toHaveLength(6);
    vi.advanceTimersByTime(2000); // Timer feuert, alle 6 Plätze belegt
    loader.ensure(c); // ersetzt die Warteschlange
    const calls0 = f.calls.filter((p) => p === first.path).length;
    expect(calls0).toBe(1);
    // Plätze freigeben, bis die Wiederholung drankommt
    for (let i = 0; i < 30 && f.calls.filter((p) => p === first.path).length < 2; i++) {
      f.pending.shift()!.resolve([]);
      await flush();
    }
    expect(f.calls.filter((p) => p === first.path)).toHaveLength(2);
  });

  it('dispose beendet Wiederholungen und weitere Anfragen', async () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'a']] }), f.fetchJson);
    const c = cam(1985.5, 10);
    loader.ensure(c);
    f.take('tiles/0/1985.a.json').reject(1);
    await flush();
    loader.dispose();
    vi.advanceTimersByTime(100000);
    await flush();
    loader.ensure(c);
    expect(f.calls).toHaveLength(1);
  });

  it('verwirft bei cacheSize 2 die am längsten unbenutzte Kachel', async () => {
    const f = controlled();
    const loader = new TileLoader(
      manifest({ '0': [[1980, 1, 'a'], [1990, 1, 'b'], [2000, 1, 'c']] }),
      f.fetchJson,
      { cacheSize: 2 },
    );
    const load = async (year: number, hash: string, id: number) => {
      const c = cam(year + 0.5, 1);
      loader.ensure(c);
      f.take(`tiles/0/${year}.${hash}.json`).resolve([entry(id, year)]);
      await flush();
      return c;
    };
    const a = await load(1980, 'a', 1);
    const b = await load(1990, 'b', 2);
    loader.visible(a); // a ist jetzt jünger als b
    await load(2000, 'c', 3);
    // b wurde verworfen, a bleibt
    expect(loader.visible(a).map((e) => e.id)).toEqual([1]);
    const b2 = cam(1990.5, 1);
    loader.ensure(b2);
    expect(f.pending.map((p) => p.path)).toEqual(['tiles/0/1990.b.json']);
  });

  it('verwirft nie Kacheln des sichtbaren Bereichs', async () => {
    const f = controlled();
    const loader = new TileLoader(
      manifest({ '0': [[1985, 1, 'a'], [1986, 1, 'b'], [1987, 1, 'c']] }),
      f.fetchJson,
      { cacheSize: 1 },
    );
    const c = cam(1986.5, 3);
    loader.ensure(c);
    for (const [y, h, id] of [[1985, 'a', 1], [1986, 'b', 2], [1987, 'c', 3]] as const) {
      f.take(`tiles/0/${y}.${h}.json`).resolve([entry(id, y)]);
    }
    await flush();
    expect(loader.visible(c).map((e) => e.id).sort()).toEqual([1, 2, 3]);
  });

  it('listet einen Eintrag in zwei Kacheln nur einmal', async () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'a'], [1986, 1, 'b']] }), f.fetchJson);
    const c = cam(1986, 4);
    loader.ensure(c);
    const span = entry(9, 1985, 1987);
    f.take('tiles/0/1985.a.json').resolve([span]);
    f.take('tiles/0/1986.b.json').resolve([span]);
    await flush();
    expect(loader.visible(c).map((e) => e.id)).toEqual([9]);
  });

  it('begrenzt gleichzeitige Anfragen auf 6 und holt sichtbare Kacheln zuerst', async () => {
    const f = controlled();
    const tiles: [number, number, string][] = [];
    for (let y = 1900; y < 1920; y++) tiles.push([y, 1, 'h']);
    const loader = new TileLoader(manifest({ '0': tiles }), f.fetchJson);
    loader.ensure(cam(1910, 10)); // sichtbar 1904..1916 (mit Rand), Vorabladen 1895..1925
    expect(f.pending).toHaveLength(6);
    for (const p of f.pending) {
      const y = Number((p.path.split('/')[2] ?? '').split('.')[0]);
      expect(y).toBeGreaterThanOrEqual(1904);
      expect(y).toBeLessThanOrEqual(1916);
    }
    f.pending.shift()!.resolve([]);
    await flush();
    expect(f.pending).toHaveLength(6);
  });

  it('lädt dieselbe Kachel nie doppelt gleichzeitig', () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '0': [[1985, 1, 'a']] }), f.fetchJson);
    const c = cam(1985.5, 10);
    loader.ensure(c);
    loader.ensure(c);
    expect(f.calls).toHaveLength(1);
  });

  it('nicht vorhandene Kachel zählt als geladen und leer (kein Rückgriff auf Grobes nötig)', async () => {
    const f = controlled();
    const loader = new TileLoader(manifest({ '1': [[198, 1, 'c']], '0': [[1985, 1, 'a']] }), f.fetchJson);
    loader.ensure(cam(1985, 100));
    f.take('tiles/1/198.c.json').resolve([entry(1, 1985), entry(2, 1989)]);
    await flush();
    const fine = cam(1987, 6); // 1984..1990: Kacheln 1984 (fehlt), 1985 (nicht geladen), 1986..1990 (fehlen)
    loader.ensure(fine);
    expect(loader.visible(fine).map((e) => e.id).sort()).toEqual([1, 2]);
    f.take('tiles/0/1985.a.json').resolve([entry(1, 1985)]);
    await flush();
    expect(loader.visible(fine).map((e) => e.id)).toEqual([1]);
  });
});

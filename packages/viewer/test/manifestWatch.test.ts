import { describe, expect, it } from 'vitest';
import type { Manifest } from '@zeitlinie/core';
import { ManifestWatcher, manifestKey, retryWithBackoff } from '../src/manifestWatch';

function manifest(spans: string, generatedAt = '2026-01-01T00:00:00.000Z'): Manifest {
  return {
    version: 1,
    generatedAt,
    categories: [],
    epochs: [],
    spans,
    tiles: {},
    density: { bins: 1, nowYear: 2026, counts: [0] },
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('ManifestWatcher', () => {
  it('meldet ein geändertes Manifest nach 404, ignoriert gleiche Inhalte mit neuem generatedAt', async () => {
    let t = 0;
    let served = manifest('spans.a.json', '2026-01-02T00:00:00.000Z');
    let fetches = 0;
    const changes: Manifest[] = [];
    const w = new ManifestWatcher(
      manifest('spans.a.json'),
      async () => {
        fetches++;
        return served;
      },
      (m) => changes.push(m),
      { now: () => t, minIntervalMs: 5000 },
    );
    w.notFound();
    await flush();
    expect(fetches).toBe(1);
    expect(changes).toHaveLength(0);

    served = manifest('spans.b.json');
    t = 4000;
    w.notFound(); // gedrosselt (< 5 s seit der letzten Prüfung nach 404)
    await flush();
    expect(fetches).toBe(1);
    t = 5000;
    w.notFound();
    await flush();
    expect(fetches).toBe(2);
    expect(changes.map((m) => m.spans)).toEqual(['spans.b.json']);
    // Gleicher Stand: keine erneute Meldung.
    expect(await w.check()).toBe(false);
    expect(changes).toHaveLength(1);
  });

  it('prüft beim Sichtbarwerden nur, wenn die letzte Prüfung > 60 s her ist', async () => {
    let t = 0;
    let fetches = 0;
    const w = new ManifestWatcher(manifest('a'), async () => (fetches++, manifest('b')), () => {}, { now: () => t });
    t = 59_000;
    w.becameVisible();
    await flush();
    expect(fetches).toBe(0);
    t = 61_000;
    w.becameVisible();
    await flush();
    expect(fetches).toBe(1);
  });

  it('wirft nicht, wenn das Laden scheitert', async () => {
    const w = new ManifestWatcher(manifest('a'), async () => { throw new Error('offline'); }, () => {}, { now: () => 1e9 });
    expect(await w.check()).toBe(false);
  });

  it('manifestKey ignoriert generatedAt', () => {
    expect(manifestKey(manifest('a', 'x'))).toBe(manifestKey(manifest('a', 'y')));
    expect(manifestKey(manifest('a'))).not.toBe(manifestKey(manifest('b')));
  });
});

describe('retryWithBackoff', () => {
  it('wiederholt mit wachsenden Wartezeiten bis zum Erfolg', async () => {
    const waits: number[] = [];
    let n = 0;
    const r = await retryWithBackoff(
      async () => {
        if (++n < 4) throw new Error('404');
        return 'ok';
      },
      [1000, 2000, 5000],
      () => false,
      async (ms) => void waits.push(ms),
    );
    expect(r).toBe('ok');
    expect(waits).toEqual([1000, 2000, 5000]);
  });

  it('hält die letzte Wartezeit und bricht bei cancelled ab', async () => {
    const waits: number[] = [];
    let stop = false;
    const r = await retryWithBackoff(
      async () => {
        throw new Error('x');
      },
      [1, 2],
      () => stop,
      async (ms) => {
        waits.push(ms);
        if (waits.length === 4) stop = true;
      },
    );
    expect(r).toBeUndefined();
    expect(waits).toEqual([1, 2, 2, 2]);
  });
});

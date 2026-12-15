import type { Manifest } from '@zeitlinie/core';

/** Fehler einer Datenanfrage mit HTTP-Status. */
export class HttpError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`${path}: ${status}`);
  }
}

/** Vergleichsschlüssel: gleiche Inhalte bei anderem `generatedAt` gelten als unverändert. */
export function manifestKey(m: Manifest): string {
  return JSON.stringify({ ...m, generatedAt: '' });
}

export interface ManifestWatchOptions {
  now?: () => number;
  /** Mindestabstand zwischen zwei Prüfungen nach fehlenden Dateien (404). */
  minIntervalMs?: number;
  /** Beim Sichtbarwerden der Seite nur prüfen, wenn die letzte Prüfung länger her ist. */
  staleMs?: number;
}

/**
 * Lädt `manifest.json` erneut, wenn eine Datei fehlt (404, also neu veröffentlicht) oder die Seite
 * nach mehr als 60 s wieder sichtbar wird. Hat es sich geändert, wird `onChange` aufgerufen.
 */
export class ManifestWatcher {
  private key: string;
  private lastCheck: number;
  private lastNotFound = -Infinity;
  private inflight: Promise<boolean> | null = null;
  private readonly now: () => number;
  private readonly minInterval: number;
  private readonly stale: number;

  constructor(
    current: Manifest,
    private readonly fetchManifest: () => Promise<Manifest>,
    private readonly onChange: (m: Manifest) => void,
    opts: ManifestWatchOptions = {},
  ) {
    this.key = manifestKey(current);
    this.now = opts.now ?? (() => performance.now());
    this.minInterval = opts.minIntervalMs ?? 5000;
    this.stale = opts.staleMs ?? 60_000;
    this.lastCheck = this.now();
  }

  /** Eine Datei des aktuellen Manifests fehlte. */
  notFound(): void {
    const t = this.now();
    if (this.inflight || t - this.lastNotFound < this.minInterval) return;
    this.lastNotFound = t;
    void this.check();
  }

  /** Die Seite ist wieder sichtbar. */
  becameVisible(): void {
    if (this.inflight || this.now() - this.lastCheck <= this.stale) return;
    void this.check();
  }

  /** Prüft sofort; true, wenn sich das Manifest geändert hat. Wirft nicht. */
  check(): Promise<boolean> {
    if (this.inflight) return this.inflight;
    this.lastCheck = this.now();
    this.inflight = (async () => {
      try {
        const m = await this.fetchManifest();
        const k = manifestKey(m);
        if (k === this.key) return false;
        this.key = k;
        try {
          this.onChange(m);
        } catch {
          // Fehler beim Übernehmen dürfen die Prüfung nicht stören
        }
        return true;
      } catch {
        return false;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }
}

/**
 * Führt `fn` aus und wiederholt bei Fehlern nach den Wartezeiten in `delaysMs` (die letzte wird
 * beibehalten). Bricht ab, sobald `cancelled()` wahr ist; dann wird `undefined` geliefert.
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  delaysMs: number[],
  cancelled: () => boolean,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxAttempts = Infinity,
): Promise<T | undefined> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (cancelled()) return undefined;
    try {
      return await fn();
    } catch {
      if (cancelled()) return undefined;
      const d = delaysMs[Math.min(attempt, delaysMs.length - 1)] ?? 1000;
      await sleep(d);
    }
  }
  return undefined;
}

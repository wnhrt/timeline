export interface PublisherStatus {
  lastRunAt?: string;
  lastError?: string;
  pending: boolean;
}

/**
 * Veröffentlicht verzögert: Änderungen innerhalb von `delayMs` werden zu einem Lauf
 * zusammengefasst. `run` ist synchron, es laufen also nie zwei Läufe gleichzeitig; wird
 * während eines Laufs `request()` gerufen, folgt danach ein neuer Lauf.
 */
export class Publisher {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private lastRunAt: string | undefined;
  private lastError: string | undefined;
  private readonly delayMs: number;
  private readonly log: (msg: string) => void;

  constructor(
    private readonly run: () => void,
    opts: { delayMs?: number; log?: (msg: string) => void } = {},
  ) {
    this.delayMs = opts.delayMs ?? 300;
    this.log = opts.log ?? ((m) => console.error(m));
  }

  /** Meldet eine Änderung; der Lauf startet `delayMs` nach der letzten Meldung. */
  request(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.execute(), this.delayMs);
  }

  /** Führt einen anstehenden Lauf sofort aus. */
  async flush(): Promise<void> {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.execute();
  }

  status(): PublisherStatus {
    return { lastRunAt: this.lastRunAt, lastError: this.lastError, pending: this.timer !== undefined };
  }

  private execute(): void {
    this.timer = undefined;
    if (this.running) {
      this.request();
      return;
    }
    this.running = true;
    try {
      this.run();
      this.lastError = undefined;
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      this.log(`Veröffentlichen fehlgeschlagen: ${this.lastError}`);
    } finally {
      this.lastRunAt = new Date().toISOString();
      this.running = false;
    }
  }
}

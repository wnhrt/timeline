import { BIG_BANG_YEAR } from '@zeitlinie/core';

/** Kleinste sichtbare Spanne: 7 Tage (in Jahren). */
export const MIN_SPAN = 7 / 365.25;
/** Größte sichtbare Spanne. */
export const MAX_SPAN = 2 * 13.8e9;
/** Untere Grenze der Bildmitte. */
export const MIN_CENTER = BIG_BANG_YEAR - 0.1 * 13.8e9;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Abbildung Zeit (Dezimaljahre; 1980 = Beginn von 1980) <-> Pixel.
 * Jede Änderung begrenzt Spanne auf [MIN_SPAN, MAX_SPAN] und Mitte auf
 * [BIG_BANG_YEAR − 0,1 × 13,8e9, currentYear + 5]. Nicht endliche Eingaben werden ignoriert.
 */
export class Camera {
  center: number;
  span: number;
  width: number;
  private readonly maxCenter: number;

  constructor(width: number, currentYear: number) {
    this.width = width;
    this.maxCenter = currentYear + 5;
    this.center = clamp(currentYear, MIN_CENTER, this.maxCenter);
    this.span = clamp(100, MIN_SPAN, MAX_SPAN);
  }

  /** Breite, die für Berechnungen gilt: Breiten <= 0 oder nicht endliche zählen als 1. */
  get pxWidth(): number {
    return Number.isFinite(this.width) && this.width > 0 ? this.width : 1;
  }

  toX(t: number): number {
    const w = this.pxWidth;
    return (t - this.center) * (w / this.span) + w / 2;
  }

  toT(x: number): number {
    const w = this.pxWidth;
    return this.center + (x - w / 2) * (this.span / w);
  }

  setView(center: number, span: number): void {
    if (!Number.isFinite(center) || !Number.isFinite(span)) return;
    this.span = clamp(span, MIN_SPAN, MAX_SPAN);
    this.center = clamp(center, MIN_CENTER, this.maxCenter);
  }

  /**
   * `factor` > 1 zoomt hinein (Spanne / factor), < 1 heraus; der Zeitpunkt unter `x` bleibt stehen –
   * außer wenn die Begrenzung der Mitte greift (dann verschiebt sie den Ankerpunkt).
   */
  zoomAt(x: number, factor: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(factor) || factor <= 0) return;
    const t = this.toT(x);
    const span = clamp(this.span / factor, MIN_SPAN, MAX_SPAN);
    this.setView(t - (x - this.pxWidth / 2) * (span / this.pxWidth), span);
  }

  /** Verschiebt den Inhalt um `dx` Pixel nach rechts (dx > 0), die Mitte wandert nach links. */
  panBy(dx: number): void {
    if (!Number.isFinite(dx)) return;
    this.setView(this.center - dx * (this.span / this.pxWidth), this.span);
  }
}

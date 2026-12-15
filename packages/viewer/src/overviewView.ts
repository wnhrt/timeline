import { entryRange, overviewTime } from '@zeitlinie/core';
import type { Density, Manifest, PubEpoch } from '@zeitlinie/core';
import type { Camera } from './camera';
import { overviewX } from './overview';

const LAYER_ROW: Record<PubEpoch['layer'], number> = { kosmisch: 0, geologisch: 1, menschheit: 2 };

export interface DensityBar {
  x0: number;
  x1: number;
  count: number;
}

/**
 * Balken der Dichte aus dem Manifest: je nicht leerem Abschnitt dessen Zeitbereich (mit dem
 * `nowYear` der Veröffentlichung) auf die aktuelle Leiste abgebildet.
 */
export function densityBars(density: Density | undefined, width: number, nowYear: number): DensityBar[] {
  if (!density || !(width > 0) || !(density.bins > 0)) return [];
  const out: DensityBar[] = [];
  for (let k = 0; k < density.bins; k++) {
    const count = density.counts[k] ?? 0;
    if (!(count > 0)) continue;
    const x0 = overviewX(overviewTime(k / density.bins, density.nowYear), width, nowYear);
    const x1 = overviewX(overviewTime((k + 1) / density.bins, density.nowYear), width, nowYear);
    out.push({ x0, x1, count });
  }
  return out;
}

export function drawOverview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  manifest: Manifest,
  bars: DensityBar[],
  cam: Camera,
  nowYear: number,
): void {
  ctx.clearRect(0, 0, w, h);
  const rowH = h / 3;
  for (const ep of manifest.epochs) {
    const [t0, t1] = entryRange(ep.s, ep.e);
    const x0 = overviewX(t0, w, nowYear);
    const x1 = overviewX(t1, w, nowYear);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = ep.color;
    ctx.fillRect(x0, LAYER_ROW[ep.layer] * rowH, Math.max(1, x1 - x0), rowH);
  }
  ctx.globalAlpha = 1;
  let max = 0;
  for (const b of bars) max = Math.max(max, b.count);
  if (max > 0) {
    ctx.fillStyle = '#444';
    ctx.globalAlpha = 0.7;
    for (const b of bars) {
      const bh = Math.max(2, (Math.log1p(b.count) / Math.log1p(max)) * (h - 4));
      ctx.fillRect(Math.min(b.x0, w - 1), h - bh, Math.max(1, b.x1 - b.x0), bh);
    }
    ctx.globalAlpha = 1;
  }
  const a = overviewX(cam.center - cam.span / 2, w, nowYear);
  const b = overviewX(cam.center + cam.span / 2, w, nowYear);
  const mx = Math.max(0, Math.min(a, w - 3));
  const mw = Math.max(3, b - a);
  ctx.fillStyle = 'rgba(26,95,180,0.2)';
  ctx.fillRect(mx, 0, mw, h);
  ctx.strokeStyle = '#1a5fb4';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mx + 0.75, 0.75, mw - 1.5, h - 1.5);
}

import { entryRange, tileWidth } from '@zeitlinie/core';
import type { Manifest, PubEpoch } from '@zeitlinie/core';
import type { Camera } from './camera';
import { overviewX } from './overview';

const DENSITY_LEVEL = 6;
const LAYER_ROW: Record<PubEpoch['layer'], number> = { kosmisch: 0, geologisch: 1, menschheit: 2 };

/** Einträge je Pixelspalte aus den Kachel-Zählungen einer mittleren Stufe. */
export function densityBins(manifest: Manifest, width: number, nowYear: number): Float32Array {
  const bins = new Float32Array(Math.max(1, Math.ceil(width)));
  const w = tileWidth(DENSITY_LEVEL);
  for (const [index, count] of manifest.tiles[String(DENSITY_LEVEL)] ?? []) {
    const x = Math.floor(overviewX((index + 0.5) * w, width, nowYear));
    const k = Math.min(bins.length - 1, Math.max(0, x));
    bins[k] = (bins[k] ?? 0) + count;
  }
  return bins;
}

export function drawOverview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  manifest: Manifest,
  bins: Float32Array,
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
  for (const b of bins) max = Math.max(max, b);
  if (max > 0) {
    ctx.fillStyle = '#444';
    ctx.globalAlpha = 0.7;
    for (let x = 0; x < bins.length; x++) {
      const v = bins[x] ?? 0;
      if (v <= 0) continue;
      const bh = Math.max(2, (Math.log1p(v) / Math.log1p(max)) * (h - 4));
      ctx.fillRect(x, h - bh, 1, bh);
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

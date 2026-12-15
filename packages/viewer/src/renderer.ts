import { entryRange } from '@zeitlinie/core';
import type { PubCategory, PubEntry, PubEpoch } from '@zeitlinie/core';
import type { Camera } from './camera';
import { MARKER_WIDTH, ROW_HEIGHT, labelBox, layoutLane } from './layout';
import type { Placed } from './layout';
import { ticks } from './ticks';
import type { Tick } from './ticks';

export interface Scene {
  cam: Camera;
  categories: PubCategory[];
  hidden: Set<string>;
  epochs: PubEpoch[];
  entries: PubEntry[];
  spans: PubEntry[];
  /** Gegenwart als Dezimaljahr (Tagesmitte von heute) für die Linie „heute“. */
  nowYear: number;
  /** Höhe der Zeichenfläche in CSS-Pixeln. */
  height: number;
}

const AXIS_HEIGHT = 28;
const LANE_MIN = 48;
const LANE_PAD = 3;
const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SMALL_FONT = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const LAYERS: PubEpoch['layer'][] = ['kosmisch', 'geologisch', 'menschheit'];

const BADGE_STRIP = ROW_HEIGHT;
const MEASURE_CACHE_MAX = 5000;
const measureCache = new Map<string, number>();

/** Textbreite mit Cache über Frames hinweg (Schlüssel: Schrift + Text); begrenzt, wird bei Überlauf geleert. */
function measureCached(ctx: CanvasRenderingContext2D, text: string): number {
  const key = `${ctx.font}|${text}`;
  let m = measureCache.get(key);
  if (m === undefined) {
    if (measureCache.size >= MEASURE_CACHE_MAX) measureCache.clear();
    m = ctx.measureText(text).width;
    measureCache.set(key, m);
  }
  return m;
}

export interface DrawnEpoch {
  name: string;
  layer: PubEpoch['layer'];
  /** Sichtbarer Bereich in px (auf die Zeichenfläche begrenzt). */
  x0: number;
  x1: number;
  /** Name wurde ins Band geschrieben. */
  labeled: boolean;
}

export interface DrawnLane {
  categoryId: string;
  /** y der obersten Zeile. */
  top: number;
  /** Anzahl Zeilen; darunter liegt der Streifen für „+N“. */
  rows: number;
  placed: Placed[];
  overflow: { x: number; count: number }[];
}

/** Zeichnet die Szene in CSS-Pixeln (der Aufrufer setzt die devicePixelRatio-Transformation). */
export function draw(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
): { lanes: DrawnLane[]; ticks: Tick[]; epochs: DrawnEpoch[] } {
  const { cam } = scene;
  const w = cam.pxWidth;
  const h = scene.height;
  ctx.clearRect(0, 0, w, h);
  ctx.textBaseline = 'middle';

  // 1. Epochenbänder (nach Ebene gestapelt).
  const bodyTop = AXIS_HEIGHT;
  const layered = [...scene.epochs].sort((a, b) => LAYERS.indexOf(a.layer) - LAYERS.indexOf(b.layer));
  ctx.font = SMALL_FONT;
  const drawnEpochs: DrawnEpoch[] = [];
  for (const ep of layered) {
    const [t0, t1] = entryRange(ep.s, ep.e);
    const x0 = Math.max(cam.toX(t0), 0);
    const x1 = Math.min(cam.toX(t1), w);
    if (!(x1 > x0)) continue;
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = ep.color;
    ctx.fillRect(x0, bodyTop, x1 - x0, h - bodyTop);
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x0, bodyTop, 1, h - bodyTop);
    ctx.globalAlpha = 1;
    const tw = measureCached(ctx, ep.name);
    const labeled = x1 - x0 >= tw + 12;
    drawnEpochs.push({ name: ep.name, layer: ep.layer, x0, x1, labeled });
    if (labeled) {
      const y = h - 8 - LAYERS.indexOf(ep.layer) * 13;
      ctx.fillStyle = ep.color;
      ctx.globalAlpha = 0.9;
      ctx.fillText(ep.name, x0 + 6, y);
      ctx.globalAlpha = 1;
    }
  }

  // 2. Achse mit Ticks.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(0, 0, w, AXIS_HEIGHT);
  ctx.strokeStyle = '#999';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, AXIS_HEIGHT - 0.5);
  ctx.lineTo(w, AXIS_HEIGHT - 0.5);
  ctx.stroke();
  ctx.font = SMALL_FONT;
  ctx.fillStyle = '#333';
  const drawnTicks = ticks(cam);
  for (const tk of drawnTicks) {
    const x = Math.round(cam.toX(tk.t)) + 0.5;
    if (x < -50 || x > w + 50) continue;
    ctx.strokeStyle = tk.major ? '#666' : '#aaa';
    ctx.beginPath();
    ctx.moveTo(x, AXIS_HEIGHT - (tk.major ? 10 : 6));
    ctx.lineTo(x, AXIS_HEIGHT);
    ctx.stroke();
    if (tk.major) {
      ctx.textAlign = 'center';
      const half = measureCached(ctx, tk.label) / 2;
      ctx.fillText(tk.label, Math.min(Math.max(x, half + 2), w - half - 2), 10);
    }
  }
  ctx.textAlign = 'left';

  // 3. Spuren je sichtbarer Kategorie.
  const cats = scene.categories.filter((c) => !scene.hidden.has(c.id)).sort((a, b) => a.lane - b.lane);
  const byCat = new Map<string, PubEntry[]>();
  const seen = new Set<number>();
  for (const list of [scene.spans, scene.entries]) {
    for (const e of list) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      let arr = byCat.get(e.c);
      if (!arr) byCat.set(e.c, (arr = []));
      arr.push(e);
    }
  }

  const laneHeight = cats.length ? Math.max(LANE_MIN, (h - AXIS_HEIGHT) / cats.length) : LANE_MIN;
  const rows = Math.max(1, Math.floor((laneHeight - 2 * LANE_PAD - BADGE_STRIP) / ROW_HEIGHT));

  ctx.font = FONT;
  const measure = (text: string): number => measureCached(ctx, text);

  const lanes: DrawnLane[] = [];
  const spans: { cat: PubCategory; top: number; placed: Placed[]; overflow: { x: number; count: number }[] }[] = [];
  cats.forEach((cat, k) => {
    const laneTop = AXIS_HEIGHT + k * laneHeight;
    const top = laneTop + LANE_PAD;
    const { placed, overflow } = layoutLane(byCat.get(cat.id) ?? [], cam, rows, measure);
    lanes.push({ categoryId: cat.id, top, rows, placed, overflow });
    spans.push({ cat, top, placed, overflow });

    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, laneTop + 0.5);
    ctx.lineTo(w, laneTop + 0.5);
    ctx.stroke();
    ctx.font = SMALL_FONT;
    ctx.fillStyle = cat.color;
    ctx.globalAlpha = 0.5;
    ctx.textAlign = 'right';
    ctx.fillText(cat.name, w - 6, top + rows * ROW_HEIGHT + ROW_HEIGHT / 2 - 1);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  });

  // 4. Zeiträume, 5. Marker (inkl. Unschärfe und Beschriftung), 6. „+N“.
  for (const lane of spans) {
    const { cat, top, placed } = lane;
    ctx.font = FONT;
    for (const p of placed) {
      if (p.x2 === undefined) continue;
      const y = top + p.row * ROW_HEIGHT;
      ctx.fillStyle = cat.color;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(p.x, y + 2, p.x2 - p.x, ROW_HEIGHT - 6);
      ctx.globalAlpha = 1;
      ctx.fillRect(p.x, y + 2, p.x2 - p.x, 2);
    }
    for (const p of placed) {
      const y = top + p.row * ROW_HEIGHT;
      ctx.fillStyle = cat.color;
      if (p.x2 === undefined) {
        if (p.fuzzy && p.fuzzyWidth) {
          ctx.globalAlpha = 0.22;
          const fw = p.fuzzyWidth;
          const f0 = p.fuzzyX0 ?? p.x - fw / 2;
          ctx.fillRect(f0, y + 4, fw, ROW_HEIGHT - 10);
          ctx.globalAlpha = 0.12;
          ctx.fillRect(f0 - 3, y + 3, fw + 6, ROW_HEIGHT - 8);
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.arc(p.x, y + ROW_HEIGHT / 2 - 1, MARKER_WIDTH / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (p.label) {
        const bs = p.labelBox ? p.labelBox[0] : labelBox(p, measure(p.label))[0];
        ctx.fillStyle = '#1a1a1a';
        ctx.fillText(p.label, bs, y + ROW_HEIGHT / 2 - 1);
      }
    }
    for (const o of lane.overflow) {
      const text = `+${o.count}`;
      const tw = measure(text) + 8;
      const y = top + rows * ROW_HEIGHT;
      ctx.fillStyle = '#444';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(o.x - tw / 2, y + 1, tw, ROW_HEIGHT - 4, 6);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(text, o.x, y + ROW_HEIGHT / 2 - 1);
      ctx.textAlign = 'left';
    }
  }

  // 7. „heute“.
  const nx = cam.toX(scene.nowYear);
  if (nx >= 0 && nx <= w) {
    ctx.strokeStyle = '#d33';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(nx) + 0.5, AXIS_HEIGHT);
    ctx.lineTo(Math.round(nx) + 0.5, h);
    ctx.stroke();
    // Beschriftung unten (über den Epochennamen), mit hellem Rand, damit sie Einträge nicht verdeckt.
    ctx.font = SMALL_FONT;
    const right = nx > w - 40;
    const lx = nx + (right ? -4 : 4);
    const ly = h - 8 - LAYERS.length * 13;
    ctx.textAlign = right ? 'right' : 'left';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText('heute', lx, ly);
    ctx.fillStyle = '#d33';
    ctx.fillText('heute', lx, ly);
    ctx.textAlign = 'left';
    ctx.lineWidth = 1;
  }
  return { lanes, ticks: drawnTicks, epochs: drawnEpochs };
}

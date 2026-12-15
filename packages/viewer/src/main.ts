import './style.css';
import { axisCenter, entryRange, formatTimePoint, parseTimeInput, unitOf } from '@zeitlinie/core';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import { Camera } from './camera';
import { DetailPanel, ListView } from './details';
import { attachInput } from './input';
import { hitTest, ROW_HEIGHT } from './layout';
import { overviewT, overviewX } from './overview';
import { densityBins, drawOverview } from './overviewView';
import { draw } from './renderer';
import type { DrawnLane } from './renderer';
import type { Tick } from './ticks';
import { TileLoader } from './tileLoader';
import { decodeState, encodeState } from './urlState';

interface Debug {
  cam: Camera;
  lastDrawMs: number[];
  lanes(): DrawnLane[];
  ticks(): Tick[];
  jump(text: string): boolean;
  /** Fordert ein Neuzeichnen im nächsten Frame an (z. B. nach direkter Änderung von `cam`). */
  requestDraw(): void;
}

const HASH_DELAY_MS = 300;
const KEEP_DRAW_TIMES = 500;
const BADGE_HIT_PX = 20;

function byId<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} fehlt`);
  return e as T;
}

function dataBaseFromQuery(): string {
  const name = new URLSearchParams(location.search).get('data');
  return name && /^[a-z0-9-]+$/.test(name) ? `/${name}/data/` : '/data/';
}

async function main(): Promise<void> {
  const dataBase = dataBaseFromQuery();
  const fetchJson = async (path: string): Promise<unknown> => {
    const r = await fetch(`${dataBase}${path}`);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };

  const nowYear = new Date().getFullYear();
  const canvas = byId<HTMLCanvasElement>('main-canvas');
  const overview = byId<HTMLCanvasElement>('overview');
  const ctx = canvas.getContext('2d')!;
  const octx = overview.getContext('2d')!;
  const cam = new Camera(canvas.clientWidth || 800, nowYear);
  const hidden = new Set<string>();

  const initial = decodeState(location.hash);
  cam.setView(initial.center ?? 1950, initial.span ?? 200);
  for (const id of initial.hidden ?? []) hidden.add(id);

  const manifestRes = await fetch(`${dataBase}manifest.json`, { cache: 'no-store' });
  if (!manifestRes.ok) throw new Error(`manifest: ${manifestRes.status}`);
  const manifest = (await manifestRes.json()) as Manifest;
  let spans: PubEntry[] = [];
  try {
    spans = (await fetchJson(manifest.spans)) as PubEntry[];
  } catch {
    // lange Zeiträume fehlen, Kacheln funktionieren trotzdem
  }
  const loader = new TileLoader(manifest, fetchJson);
  const detail = new DetailPanel(byId('detail'), fetchJson, dataBase);
  const list = new ListView(byId<HTMLDetailsElement>('list-view'), byId('list'), byId('list-note'));
  const cats = [...manifest.categories].sort((a, b) => a.lane - b.lane);

  // ---- Zeichnen (nur bei Änderung, über requestAnimationFrame) ----
  let dirty = true;
  let queued = false;
  let lastLanes: DrawnLane[] = [];
  let lastTicks: Tick[] = [];
  let byIdMap = new Map<number, PubEntry>();
  let bins = densityBins(manifest, 1, nowYear);
  let ovW = 0;
  let ovH = 0;
  const drawMs: number[] = [];
  let hashTimer: ReturnType<typeof setTimeout> | null = null;

  const frame = (): void => {
    queued = false;
    if (!dirty) return;
    dirty = false;
    const t0 = performance.now();
    loader.ensure(cam);
    const entries = loader.visible(cam);
    byIdMap = new Map();
    for (const e of [...spans, ...entries]) byIdMap.set(e.id, e);
    const drawn = draw(ctx, { cam, categories: manifest.categories, hidden, epochs: manifest.epochs, entries, spans, nowYear, height: canvas.clientHeight });
    lastLanes = drawn.lanes;
    lastTicks = drawn.ticks;
    overview.setAttribute('aria-valuetext', formatTimePoint({ year: Math.round(cam.center), precision: 'jahr' }));
    drawOverview(octx, ovW, ovH, manifest, bins, cam, nowYear);
    list.request(() => {
      const lo = cam.center - cam.span / 2;
      const hi = cam.center + cam.span / 2;
      return [...byIdMap.values()].filter((e) => {
        if (hidden.has(e.c)) return false;
        const [a, b] = entryRange(e.s, e.e);
        return b >= lo && a <= hi;
      });
    });
    drawMs.push(performance.now() - t0);
    if (drawMs.length > KEEP_DRAW_TIMES) drawMs.splice(0, drawMs.length - KEEP_DRAW_TIMES);
  };
  const markDirty = (): void => {
    dirty = true;
    if (!queued) {
      queued = true;
      requestAnimationFrame(frame);
    }
  };
  const viewChanged = (): void => {
    markDirty();
    if (hashTimer) clearTimeout(hashTimer);
    hashTimer = setTimeout(() => {
      hashTimer = null;
      history.replaceState(null, '', encodeState({ center: cam.center, span: cam.span, hidden: [...hidden] }));
    }, HASH_DELAY_MS);
  };
  loader.onChange(markDirty);

  const resize = (): void => {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cam.width = w;
    }
    ovW = overview.clientWidth;
    ovH = overview.clientHeight;
    if (ovW > 0 && ovH > 0) {
      overview.width = Math.round(ovW * dpr);
      overview.height = Math.round(ovH * dpr);
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bins = densityBins(manifest, ovW, nowYear);
    }
    markDirty();
  };
  new ResizeObserver(resize).observe(canvas);
  new ResizeObserver(resize).observe(overview);
  resize();
  // Wechselt die devicePixelRatio (Fensterwechsel, Browser-Zoom), Zeichenflächen neu dimensionieren.
  const watchDpr = (): void => {
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener(
      'change',
      () => {
        resize();
        watchDpr();
      },
      { once: true },
    );
  };
  watchDpr();

  // ---- Interaktion ----
  const hit = (x: number, y: number): { entry?: PubEntry; zoomX?: number } => {
    for (const lane of lastLanes) {
      const id = hitTest(lane.placed, lane.top, ROW_HEIGHT, x, y);
      if (id !== null) {
        const entry = byIdMap.get(id);
        if (entry) return { entry };
      }
      const badgeTop = lane.top + lane.rows * ROW_HEIGHT;
      if (y >= badgeTop && y < badgeTop + ROW_HEIGHT) {
        const o = lane.overflow.find((b) => Math.abs(b.x - x) <= BADGE_HIT_PX);
        if (o) return { zoomX: o.x };
      }
    }
    return {};
  };
  attachInput(canvas, cam, {
    onChange: viewChanged,
    onClick(x, y) {
      const h = hit(x, y);
      if (h.entry) void detail.show(h.entry);
      else if (h.zoomX !== undefined) {
        cam.zoomAt(h.zoomX, 4);
        viewChanged();
      }
    },
    onHover(x, y) {
      const h = hit(x, y);
      canvas.classList.toggle('over', h.entry !== undefined || h.zoomX !== undefined);
    },
  });

  // Übersichtsleiste: Klick und Ziehen springen.
  const overviewJump = (e: PointerEvent): void => {
    const r = overview.getBoundingClientRect();
    cam.setView(overviewT(e.clientX - r.left, r.width, nowYear), cam.span);
    viewChanged();
  };
  overview.addEventListener('pointerdown', (e) => {
    overview.setPointerCapture(e.pointerId);
    overviewJump(e);
  });
  overview.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0;
    if (step === 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const w = overview.clientWidth || 1;
    cam.setView(overviewT(overviewX(cam.center, w, nowYear) + step * w, w, nowYear), cam.span);
    viewChanged();
  });
  overview.addEventListener('pointermove', (e) => {
    if (overview.hasPointerCapture(e.pointerId)) overviewJump(e);
  });

  // Sprungfeld.
  const input = byId<HTMLInputElement>('jump-input');
  const hint = byId('jump-hint');
  const jump = (text: string): boolean => {
    const tp = parseTimeInput(text);
    if (!tp) {
      input.setAttribute('aria-invalid', 'true');
      hint.hidden = false;
      return false;
    }
    input.setAttribute('aria-invalid', 'false');
    hint.hidden = true;
    const span = tp.precision === 'tag' ? 0.1 : tp.precision === 'monat' ? 1 : tp.precision === 'jahr' ? 10 : 20 * unitOf(tp.precision);
    cam.setView(axisCenter(tp), span);
    viewChanged();
    return true;
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') jump(input.value);
  });

  // Kategorie-Schalter.
  const toggles = byId('toggles');
  for (const c of cats) {
    const b = document.createElement('button');
    b.type = 'button';
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = c.color;
    b.append(sw, document.createTextNode(c.name));
    const sync = (): void => b.setAttribute('aria-pressed', String(!hidden.has(c.id)));
    sync();
    b.addEventListener('click', () => {
      if (hidden.has(c.id)) hidden.delete(c.id);
      else hidden.add(c.id);
      sync();
      viewChanged();
    });
    toggles.append(b);
  }

  window.addEventListener('hashchange', () => {
    const s = decodeState(location.hash);
    cam.setView(s.center ?? cam.center, s.span ?? cam.span);
    hidden.clear();
    for (const id of s.hidden ?? []) hidden.add(id);
    toggles.querySelectorAll('button').forEach((b, i) => {
      const c = cats[i];
      if (c) b.setAttribute('aria-pressed', String(!hidden.has(c.id)));
    });
    markDirty();
  });

  const dbg: Debug = {
    cam,
    lastDrawMs: drawMs,
    lanes: () => lastLanes,
    ticks: () => lastTicks,
    jump,
    requestDraw: markDirty,
  };
  (window as unknown as { __zeitlinie: Debug }).__zeitlinie = dbg;
  markDirty();
}

main().catch((err) => {
  console.error(err);
  const p = document.createElement('p');
  p.textContent = 'Die Zeitlinie konnte nicht geladen werden.';
  document.querySelector('main')?.prepend(p);
});

import './style.css';
import { axisCenter, entryRange, overviewFraction, parseTimeInput, unitOf } from '@zeitlinie/core';
import type { Manifest, PubCategory, PubEntry, PubEpoch } from '@zeitlinie/core';
import { Camera } from './camera';
import { DetailPanel, ListView } from './details';
import { attachInput } from './input';
import { hitTest, ROW_HEIGHT } from './layout';
import { HttpError, ManifestWatcher, retryWithBackoff } from './manifestWatch';
import { epochView, formatCenter, fractionalYear } from './nav';
import { overviewSpan, overviewT, overviewX } from './overview';
import { densityBars, drawOverview } from './overviewView';
import type { DensityBar } from './overviewView';
import { draw } from './renderer';
import type { DrawnEpoch, DrawnLane } from './renderer';
import type { Tick } from './ticks';
import { TileLoader } from './tileLoader';
import { decodeState, encodeState } from './urlState';

export interface ViewerOptions {
  /** Basispfad der veröffentlichten Daten, z. B. `/data/`. */
  dataBase: string;
  /** Zusatzelemente am Ende des Detailbereichs (z. B. Bearbeiten-Knöpfe der Verwaltung). */
  detailActions?: (e: PubEntry) => HTMLElement[];
}

export interface ViewerHandle {
  view(): { center: number; span: number };
  checkManifest(): Promise<boolean>;
  showEntry(e: PubEntry): Promise<void>;
  closeDetail(): void;
  categories(): PubCategory[];
}

interface Debug {
  cam: Camera;
  lastDrawMs: number[];
  /** Gegenwart als Dezimaljahr (Linie „heute“). */
  nowYear: number;
  lanes(): DrawnLane[];
  ticks(): Tick[];
  epochs(): DrawnEpoch[];
  /** `generatedAt` des aktuell verwendeten Manifests. */
  manifestGeneratedAt(): string;
  jump(text: string): boolean;
  /** Fordert ein Neuzeichnen im nächsten Frame an (z. B. nach direkter Änderung von `cam`). */
  requestDraw(): void;
}

const HASH_DELAY_MS = 300;
const KEEP_DRAW_TIMES = 500;
const BADGE_HIT_PX = 20;
const SPANS_RETRY_MS = [1000, 2000, 5000, 10_000, 30_000];
const LAYER_LABEL: Record<PubEpoch['layer'], string> = {
  kosmisch: 'Kosmisch',
  geologisch: 'Erdgeschichte',
  menschheit: 'Menschheit',
};

function byId<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} fehlt`);
  return e as T;
}

export async function startViewer(opts: ViewerOptions): Promise<ViewerHandle> {
  const { dataBase } = opts;
  let watcher: ManifestWatcher | null = null;
  const fetchJson = async (path: string): Promise<unknown> => {
    const r = await fetch(`${dataBase}${path}`);
    if (!r.ok) {
      // Fehlt eine Datei, wurde vermutlich neu veröffentlicht: Manifest prüfen.
      if (r.status === 404) watcher?.notFound();
      throw new HttpError(path, r.status);
    }
    return r.json();
  };
  const fetchManifest = async (): Promise<Manifest> => {
    const r = await fetch(`${dataBase}manifest.json`, { cache: 'no-store' });
    if (!r.ok) throw new HttpError('manifest.json', r.status);
    return (await r.json()) as Manifest;
  };

  // Aktuelles Datum nur für „heute“ (Tagesmitte als Dezimaljahr) und die Kameragrenzen.
  const today = new Date();
  const nowYear = today.getFullYear();
  const nowFrac = fractionalYear(nowYear, today.getMonth() + 1, today.getDate());
  const canvas = byId<HTMLCanvasElement>('main-canvas');
  const overview = byId<HTMLCanvasElement>('overview');
  const ctx = canvas.getContext('2d')!;
  const octx = overview.getContext('2d')!;
  const cam = new Camera(canvas.clientWidth || 800, nowYear);
  const hidden = new Set<string>();

  const initial = decodeState(location.hash);
  cam.setView(initial.center ?? 1950, initial.span ?? 200);
  for (const id of initial.hidden ?? []) hidden.add(id);

  let manifest = await fetchManifest();
  let spans: PubEntry[] = [];
  let loader = new TileLoader(manifest, fetchJson);
  const detail = new DetailPanel(byId('detail'), fetchJson, dataBase, opts.detailActions);
  const list = new ListView(byId<HTMLDetailsElement>('list-view'), byId('list'), byId('list-note'), (e) => {
    void detail.show(e);
  });
  let cats = [...manifest.categories].sort((a, b) => a.lane - b.lane);

  // ---- Zeichnen (nur bei Änderung, über requestAnimationFrame) ----
  let dirty = true;
  let queued = false;
  let lastLanes: DrawnLane[] = [];
  let lastTicks: Tick[] = [];
  let lastEpochs: DrawnEpoch[] = [];
  let byIdMap = new Map<number, PubEntry>();
  let bars: DensityBar[] = [];
  let ovW = 0;
  let ovH = 0;
  let ariaNow = '';
  let ariaText = '';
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
    const drawn = draw(ctx, {
      cam,
      categories: manifest.categories,
      hidden,
      epochs: manifest.epochs,
      entries,
      spans,
      nowYear: nowFrac,
      height: canvas.clientHeight,
    });
    lastLanes = drawn.lanes;
    lastTicks = drawn.ticks;
    lastEpochs = drawn.epochs;
    const vNow = String(Math.round(overviewFraction(cam.center, nowYear) * 1000) / 10);
    const vText = formatCenter(cam.center, cam.span);
    if (vNow !== ariaNow) overview.setAttribute('aria-valuenow', (ariaNow = vNow));
    if (vText !== ariaText) overview.setAttribute('aria-valuetext', (ariaText = vText));
    drawOverview(octx, ovW, ovH, manifest, bars, cam, nowYear);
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

  // Lange Zeiträume: mit wachsenden Wartezeiten wiederholen; ein neues Manifest bricht ab.
  let spansToken = 0;
  const loadSpans = (m: Manifest): void => {
    const mine = ++spansToken;
    void retryWithBackoff(
      () => fetchJson(m.spans),
      SPANS_RETRY_MS,
      () => mine !== spansToken,
    ).then((data) => {
      if (mine !== spansToken || !Array.isArray(data)) return;
      spans = data as PubEntry[];
      markDirty();
    });
  };
  loadSpans(manifest);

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
      bars = densityBars(manifest.density, ovW, nowYear);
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

  // Übersichtsleiste: Klick und Ziehen springen; die Spanne passt sich dem Abstand zur Gegenwart an.
  const overviewJump = (e: PointerEvent): void => {
    const r = overview.getBoundingClientRect();
    const t = overviewT(e.clientX - r.left, r.width, nowYear);
    cam.setView(t, overviewSpan(t, nowYear));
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

  // Epochen als Sprungmarken.
  const epochSelect = byId<HTMLSelectElement>('epoch-jump');
  let epochList: PubEpoch[] = [];
  const buildEpochs = (): void => {
    epochList = [...manifest.epochs].sort((a, b) => entryRange(a.s, a.e)[0] - entryRange(b.s, b.e)[0]);
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Epoche …';
    const groups: HTMLOptGroupElement[] = [];
    for (const layer of ['kosmisch', 'geologisch', 'menschheit'] as const) {
      const g = document.createElement('optgroup');
      g.label = LAYER_LABEL[layer];
      epochList.forEach((ep, i) => {
        if (ep.layer !== layer) return;
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = ep.name;
        g.append(o);
      });
      if (g.children.length > 0) groups.push(g);
    }
    epochSelect.replaceChildren(placeholder, ...groups);
  };
  epochSelect.addEventListener('change', () => {
    const ep = epochList[Number(epochSelect.value)];
    if (epochSelect.value !== '' && ep) {
      const v = epochView(ep);
      cam.setView(v.center, v.span);
      viewChanged();
    }
    epochSelect.value = '';
  });
  buildEpochs();

  // Kategorie-Schalter.
  const toggles = byId('toggles');
  const syncToggles = (): void => {
    toggles.querySelectorAll('button').forEach((b, i) => {
      const c = cats[i];
      if (c) b.setAttribute('aria-pressed', String(!hidden.has(c.id)));
    });
  };
  const buildToggles = (): void => {
    toggles.replaceChildren(
      ...cats.map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = c.color;
        b.append(sw, document.createTextNode(c.name));
        b.addEventListener('click', () => {
          if (hidden.has(c.id)) hidden.delete(c.id);
          else hidden.add(c.id);
          syncToggles();
          viewChanged();
        });
        return b;
      }),
    );
    syncToggles();
  };
  buildToggles();

  window.addEventListener('hashchange', () => {
    const s = decodeState(location.hash);
    cam.setView(s.center ?? cam.center, s.span ?? cam.span);
    hidden.clear();
    for (const id of s.hidden ?? []) hidden.add(id);
    syncToggles();
    markDirty();
  });

  // Neues Manifest (neu veröffentlicht): Kacheln, Zeiträume, Kategorien, Epochen und Dichte
  // neu aufbauen; Kamera und ausgeblendete Kategorien bleiben.
  const applyManifest = (m: Manifest): void => {
    manifest = m;
    loader.dispose();
    loader = new TileLoader(m, fetchJson);
    loader.onChange(markDirty);
    loadSpans(m);
    cats = [...m.categories].sort((a, b) => a.lane - b.lane);
    buildToggles();
    buildEpochs();
    if (ovW > 0) bars = densityBars(m.density, ovW, nowYear);
    markDirty();
  };
  watcher = new ManifestWatcher(manifest, fetchManifest, applyManifest);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') watcher?.becameVisible();
  });

  const dbg: Debug = {
    cam,
    lastDrawMs: drawMs,
    nowYear: nowFrac,
    lanes: () => lastLanes,
    ticks: () => lastTicks,
    epochs: () => lastEpochs,
    manifestGeneratedAt: () => manifest.generatedAt,
    jump,
    requestDraw: markDirty,
  };
  (window as unknown as { __zeitlinie: Debug }).__zeitlinie = dbg;
  markDirty();
  return {
    view: () => ({ center: cam.center, span: cam.span }),
    checkManifest: () => watcher!.check(),
    showEntry: (e) => detail.show(e),
    closeDetail: () => detail.close(),
    categories: () => cats,
  };
}


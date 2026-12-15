import type { Camera } from './camera';

export interface InputHandlers {
  /** Ansicht hat sich geändert. */
  onChange(): void;
  /** Klick (ohne Ziehen) an CSS-Pixelposition relativ zur Zeichenfläche. */
  onClick(x: number, y: number): void;
  /** Zeiger bewegt (ohne Ziehen), für den Mauszeiger-Stil. */
  onHover?(x: number, y: number): void;
}

const ZOOM_KEY_FACTOR = 1.5;
const CLICK_SLOP = 4;

function isTyping(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

/** Maus, Trackpad, Tastatur und Touch an die Kamera binden. Gibt eine Funktion zum Lösen zurück. */
export function attachInput(canvas: HTMLCanvasElement, cam: Camera, h: InputHandlers): () => void {
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) cam.panBy(-dx);
    else cam.zoomAt(local(e).x, Math.exp((-dy * (e.ctrlKey ? 0.01 : 0.0015))));
    h.onChange();
  };

  // Zeiger: ein Zeiger zieht, zwei zoomen (Pinch).
  const pointers = new Map<number, { x: number; y: number }>();
  let down: { x: number; y: number; moved: boolean } | null = null;
  let pinchDist = 0;

  const dist = (): number => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) down = { ...local(e), moved: false };
    else {
      if (down) down.moved = true;
      pinchDist = dist();
    }
  };
  const onMove = (e: PointerEvent): void => {
    const prev = pointers.get(e.pointerId);
    const p = local(e);
    if (!prev) {
      h.onHover?.(p.x, p.y);
      return;
    }
    if (pointers.size === 1) {
      if (down && !down.moved && Math.hypot(p.x - down.x, p.y - down.y) > CLICK_SLOP) {
        down.moved = true;
        canvas.classList.add('dragging');
      }
      if (down?.moved) {
        cam.panBy(p.x - prev.x);
        h.onChange();
      }
    } else if (pointers.size === 2) {
      const before = pinchDist;
      pointers.set(e.pointerId, p);
      const now = dist();
      const [a, b] = [...pointers.values()];
      if (before > 0 && now > 0 && a && b) {
        const mid = (a.x + b.x) / 2;
        cam.zoomAt(mid, now / before);
        h.onChange();
      }
      pinchDist = now;
    }
    pointers.set(e.pointerId, p);
  };
  const onUp = (e: PointerEvent): void => {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e);
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      canvas.classList.remove('dragging');
      if (down && !down.moved && e.type === 'pointerup') h.onClick(p.x, p.y);
      down = null;
    }
    pinchDist = dist();
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    const w = cam.pxWidth;
    switch (e.key) {
      case 'ArrowLeft':
        cam.panBy(0.1 * w);
        break;
      case 'ArrowRight':
        cam.panBy(-0.1 * w);
        break;
      case '+':
      case '=':
        cam.zoomAt(w / 2, ZOOM_KEY_FACTOR);
        break;
      case '-':
      case '−':
      case '_':
        cam.zoomAt(w / 2, 1 / ZOOM_KEY_FACTOR);
        break;
      default:
        return;
    }
    e.preventDefault();
    h.onChange();
  };

  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey);
  return () => {
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    window.removeEventListener('keydown', onKey);
  };
}

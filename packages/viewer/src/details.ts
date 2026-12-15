import { entryRange, formatTimePoint } from '@zeitlinie/core';
import type { EntryDetail, PubEntry, TimePoint } from '@zeitlinie/core';

export function formatRange(s: TimePoint, e?: TimePoint): string {
  return e ? `${formatTimePoint(s)} – ${formatTimePoint(e)}` : formatTimePoint(s);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

/** Nur http(s)-Links zulassen. */
function safeUrl(u: string): string | null {
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Detailbereich: lädt `entries/<id>.<h>.json` und zeigt den Eintrag; Escape schließt. */
export class DetailPanel {
  private token = 0;
  private returnFocus: HTMLElement | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly fetchJson: (path: string) => Promise<unknown>,
    private readonly dataBase: string,
    private readonly detailActions?: (e: PubEntry) => HTMLElement[],
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.root.hidden) this.close();
    });
  }

  close(): void {
    this.token++;
    this.root.hidden = true;
    this.root.replaceChildren();
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back && back.isConnected) back.focus();
  }

  /**
   * Zeigt den Eintrag. Der Fokus wandert nur beim Öffnen (einmal) auf die Überschrift; die
   * Überschrift bleibt beim Nachladen dasselbe Element, damit der Fokus nicht verloren geht.
   */
  async show(entry: PubEntry): Promise<void> {
    const mine = ++this.token;
    const opening = this.root.hidden;
    if (opening && document.activeElement instanceof HTMLElement) this.returnFocus = document.activeElement;
    this.root.hidden = false;
    this.render(entry, entry.t, formatRange(entry.s, entry.e), undefined, 'Lädt …', false);
    if (opening) this.root.querySelector('h2')?.focus();
    try {
      const d = (await this.fetchJson(`entries/${entry.id}.${entry.h}.json`)) as EntryDetail;
      if (mine !== this.token) return;
      this.render(entry, d.t, formatRange(d.s, d.e), d, undefined, true);
    } catch {
      if (mine !== this.token) return;
      this.render(entry, entry.t, formatRange(entry.s, entry.e), undefined, 'Details konnten nicht geladen werden.', true);
    }
  }

  private render(entry: PubEntry, title: string, date: string, d?: EntryDetail, note?: string, withActions = false): void {
    // Schließen-Knopf und Überschrift bleiben dieselben Elemente (nie aushängen: das nähme den Fokus).
    let h2 = this.root.querySelector('h2');
    if (!h2) {
      const close = el('button', 'Schließen', 'close');
      close.type = 'button';
      close.addEventListener('click', () => this.close());
      h2 = el('h2');
      h2.tabIndex = -1;
      this.root.replaceChildren(close, h2);
    }
    h2.textContent = title;
    while (h2.nextSibling) h2.nextSibling.remove();
    const nodes: Node[] = [];
    if (d?.ot && d.ot !== d.t) nodes.push(el('p', `Originaltitel: ${d.ot}`, 'orig'));
    nodes.push(el('p', date, 'date'));
    if (note) nodes.push(el('p', note));
    if (d) {
      // Detailgröße, falls vorhanden, sonst die Vorschau; immer vom eigenen Server (Datenpfad).
      const src = d.img ?? d.th;
      if (src) {
        const fig = el('figure');
        const img = el('img');
        img.src = `${this.dataBase}${src}`;
        img.alt = '';
        img.loading = 'lazy';
        fig.append(img);
        if (d.cr) fig.append(el('figcaption', `Bild: ${d.cr}`, 'credit'));
        nodes.push(fig);
      }
      if (d.d) nodes.push(el('p', d.d));
      if (d.tags.length > 0) {
        const ul = el('ul', undefined, 'tags');
        for (const t of d.tags) ul.append(el('li', t));
        nodes.push(ul);
      }
      const href = d.src ? safeUrl(d.src) : null;
      if (href) {
        const p = el('p');
        const a = el('a', 'Quelle');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        p.append(a);
        nodes.push(p);
      }
    }
    if (withActions && this.detailActions) {
      const actions = this.detailActions(entry);
      if (actions.length > 0) {
        const box = el('div', undefined, 'actions');
        box.append(...actions);
        nodes.push(box);
      }
    }
    h2.after(...nodes);
  }
}

const LIST_MAX = 300;

/**
 * Listenansicht (Screenreader, Tastatur): sichtbare Einträge als Schaltflächen, die den
 * Detailbereich öffnen; höchstens alle 300 ms aktualisiert. Unveränderte Listen werden nicht neu
 * aufgebaut, und der Fokus bleibt auf demselben Eintrag.
 */
export class ListView {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRun = 0;
  private pending: (() => PubEntry[]) | null = null;
  private signature = '';

  constructor(
    private readonly details: HTMLDetailsElement,
    private readonly list: HTMLElement,
    private readonly note: HTMLElement,
    private readonly onSelect: (entry: PubEntry) => void,
  ) {
    details.addEventListener('toggle', () => this.schedule());
  }

  /** Merkt die Quelle der Einträge vor; zeichnet höchstens alle 300 ms und nur, wenn aufgeklappt. */
  request(source: () => PubEntry[]): void {
    this.pending = source;
    this.schedule();
  }

  private schedule(): void {
    if (!this.details.open || !this.pending || this.timer) return;
    const wait = Math.max(0, this.lastRun + 300 - performance.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.lastRun = performance.now();
      if (this.details.open && this.pending) this.fill(this.pending());
    }, wait);
  }

  private fill(entries: PubEntry[]): void {
    const sorted = [...entries].sort((a, b) => entryRange(a.s, a.e)[0] - entryRange(b.s, b.e)[0] || a.id - b.id);
    const shown = sorted.slice(0, LIST_MAX);
    const sig = `${sorted.length}|${shown.map((e) => `${e.id}.${e.h}`).join(',')}`;
    if (sig === this.signature) return;
    this.signature = sig;
    this.note.textContent =
      sorted.length > LIST_MAX ? `${LIST_MAX} von ${sorted.length} Einträgen – näher heranzoomen zeigt mehr.` : `${sorted.length} Einträge`;
    const active = document.activeElement;
    const focusedId =
      active instanceof HTMLElement && this.list.contains(active) ? active.dataset['id'] : undefined;
    let refocus: HTMLButtonElement | null = null;
    this.list.replaceChildren(
      ...shown.map((e) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset['id'] = String(e.id);
        b.textContent = `${e.t} (${formatRange(e.s, e.e)})`;
        b.addEventListener('click', () => this.onSelect(e));
        if (focusedId === String(e.id)) refocus = b;
        li.append(b);
        return li;
      }),
    );
    if (refocus) (refocus as HTMLButtonElement).focus();
  }
}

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

  async show(entry: PubEntry): Promise<void> {
    const mine = ++this.token;
    if (this.root.hidden && document.activeElement instanceof HTMLElement) this.returnFocus = document.activeElement;
    this.root.hidden = false;
    this.render(entry.t, formatRange(entry.s, entry.e), undefined, 'Lädt …');
    try {
      const d = (await this.fetchJson(`entries/${entry.id}.${entry.h}.json`)) as EntryDetail;
      if (mine !== this.token) return;
      this.render(d.t, formatRange(d.s, d.e), d);
    } catch {
      if (mine !== this.token) return;
      this.render(entry.t, formatRange(entry.s, entry.e), undefined, 'Details konnten nicht geladen werden.');
    }
  }

  private render(title: string, date: string, d?: EntryDetail, note?: string): void {
    const close = el('button', 'Schließen', 'close');
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    const nodes: Node[] = [close, el('h2', title), el('p', date, 'date')];
    if (note) nodes.push(el('p', note));
    if (d) {
      if (d.th) {
        const img = el('img');
        img.src = `${this.dataBase}${d.th}`;
        img.alt = '';
        img.loading = 'lazy';
        nodes.push(img);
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
    this.root.replaceChildren(...nodes);
    const h2 = this.root.querySelector('h2');
    if (h2) {
      h2.tabIndex = -1;
      h2.focus();
    }
  }
}

const LIST_MAX = 300;

/** Listenansicht (Screenreader): sichtbare Einträge, höchstens alle 300 ms aktualisiert. */
export class ListView {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRun = 0;
  private pending: (() => PubEntry[]) | null = null;

  constructor(
    private readonly details: HTMLDetailsElement,
    private readonly list: HTMLElement,
    private readonly note: HTMLElement,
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
    this.note.textContent =
      sorted.length > LIST_MAX ? `${LIST_MAX} von ${sorted.length} Einträgen – näher heranzoomen zeigt mehr.` : `${sorted.length} Einträge`;
    this.list.replaceChildren(
      ...shown.map((e) => {
        const li = document.createElement('li');
        li.textContent = `${e.t} (${formatRange(e.s, e.e)})`;
        return li;
      }),
    );
  }
}

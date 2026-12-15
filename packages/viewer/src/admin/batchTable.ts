import type { EntryInput, PubCategory } from '@zeitlinie/core';
import { api, ApiError, showApiError } from './api';
import type { BatchError } from './api';
import { draftToEntry, newDraft } from './entryForm';
import type { EntryDraft } from './entryForm';
import { createTimeField } from './timeField';
import type { TimeField } from './timeField';

const EMPTY_ROWS = 5;

/** Ordnet Fehler Zeile und Feld zu. `rowOf` übersetzt Server-Indizes in sichtbare Zeilen (Standard: gleich). */
export function mapBatchErrors(
  errors: BatchError[],
  rows: number,
  rowOf?: number[],
): Map<number, Record<string, string>> {
  const out = new Map<number, Record<string, string>>();
  for (const e of errors) {
    const row = rowOf ? rowOf[e.index] : e.index;
    if (row === undefined || !Number.isInteger(row) || row < 0 || row >= rows) continue;
    const r = out.get(row) ?? {};
    r[e.field] = e.message;
    out.set(row, r);
  }
  return out;
}

/** Eine Zeile ohne Titel und Start gilt als leer und wird beim Speichern ignoriert. */
export function isEmptyDraft(d: EntryDraft): boolean {
  return !d.title.trim() && !d.start.trim();
}

export interface PreparedBatch {
  /** Die nicht leeren, gültigen Einträge in Reihenfolge. */
  entries: EntryInput[];
  /** `rows[i]` ist die sichtbare Zeile von `entries[i]` (und damit der Server-Index i). */
  rows: number[];
  /** Fehler je sichtbarer Zeile. */
  errors: Map<number, Record<string, string>>;
}

/** Prüft alle Zeilen im Browser; leere Zeilen werden übersprungen. */
export function prepareBatch(drafts: EntryDraft[]): PreparedBatch {
  const entries: EntryInput[] = [];
  const rows: number[] = [];
  const errors = new Map<number, Record<string, string>>();
  drafts.forEach((d, i) => {
    if (isEmptyDraft(d)) return;
    const r = draftToEntry(d);
    if ('errors' in r) errors.set(i, r.errors);
    else {
      entries.push(r.entry);
      rows.push(i);
    }
  });
  return { entries, rows, errors };
}

export interface RowValues {
  categoryId: string;
  title: string;
  start: string;
  startApprox: boolean;
  end: string;
  endApprox: boolean;
  importance: string;
  description: string;
}

/** Entwurf aus Zeilenwerten; alles Übrige (auch `original`) bleibt vom Ausgangsentwurf erhalten. */
export function rowToDraft(base: EntryDraft, v: RowValues): EntryDraft {
  return {
    ...base,
    categoryId: v.categoryId,
    title: v.title,
    start: v.start,
    startApprox: v.startApprox,
    end: v.end,
    endApprox: v.endApprox,
    importance: v.importance.trim() === '' ? NaN : Number(v.importance),
    description: v.description,
  };
}

export function batchErrorSummary(n: number): string {
  return `${n} ${n === 1 ? 'Zeile' : 'Zeilen'} fehlerhaft – nichts gespeichert`;
}

interface RowView {
  tr: HTMLTableRowElement;
  base: EntryDraft;
  title: HTMLInputElement;
  start: TimeField;
  end: TimeField;
  importance: HTMLInputElement;
  category: HTMLSelectElement;
  description: HTMLTextAreaElement;
  setError(field: string, message: string | null): void;
}

let uid = 0;

function labelled<T extends HTMLElement>(control: T, label: string): T {
  control.setAttribute('aria-label', label);
  return control;
}

/** Tabelle zum Anlegen mehrerer Einträge auf einmal (alles oder nichts). */
export function openBatchTable(opts: { drafts: EntryDraft[]; categories: PubCategory[] }): Promise<'saved' | 'cancelled'> {
  const { categories } = opts;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'entry-dialog batch-dialog';
  dialog.setAttribute('aria-labelledby', 'batch-dialog-title');
  const form = document.createElement('form');
  form.noValidate = true;
  form.method = 'dialog';
  const h = document.createElement('h2');
  h.id = 'batch-dialog-title';
  h.textContent = 'Mehrere Einträge';
  const general = document.createElement('p');
  general.className = 'error';
  general.setAttribute('role', 'alert');

  const table = document.createElement('table');
  table.className = 'batch-table';
  const head = table.createTHead().insertRow();
  for (const t of ['Titel', 'Start', 'Ende', 'Wichtigkeit', 'Kategorie', 'Beschreibung', '']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = t === '' ? 'Entfernen' : t;
    if (t === '') th.className = 'sr-only';
    head.append(th);
  }
  const tbody = table.createTBody();
  const rows: RowView[] = [];

  const cell = (tr: HTMLTableRowElement, ...kids: Node[]): HTMLTableCellElement => {
    const td = tr.insertCell();
    td.append(...kids);
    return td;
  };
  const hint = (): HTMLParagraphElement => {
    const p = document.createElement('p');
    p.className = 'hint error';
    return p;
  };

  const addRow = (d: EntryDraft): void => {
    const n = ++uid;
    const tr = document.createElement('tr');
    const title = labelled(document.createElement('input'), 'Titel');
    title.type = 'text';
    title.autocomplete = 'off';
    title.value = d.title;
    const titleHint = hint();
    const start = createTimeField(`b${n}-start`, 'Start', { text: d.start, approx: d.startApprox, optional: false });
    const end = createTimeField(`b${n}-end`, 'Ende (optional)', { text: d.end, approx: d.endApprox, optional: true });
    for (const t of [start, end]) t.root.classList.add('compact');
    const importance = labelled(document.createElement('input'), 'Wichtigkeit (1–5)');
    importance.type = 'number';
    importance.min = '1';
    importance.max = '5';
    importance.step = '1';
    importance.value = String(d.importance);
    const impHint = hint();
    const category = labelled(document.createElement('select'), 'Kategorie');
    for (const c of categories) category.add(new Option(c.name, c.id));
    category.value = d.categoryId;
    const catHint = hint();
    const description = labelled(document.createElement('textarea'), 'Beschreibung');
    description.rows = 1;
    description.value = d.description;
    description.className = 'collapsed';
    const more = document.createElement('button');
    more.type = 'button';
    more.textContent = 'mehr';
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      const open = description.classList.toggle('collapsed') === false;
      description.rows = open ? 4 : 1;
      more.textContent = open ? 'weniger' : 'mehr';
      more.setAttribute('aria-expanded', String(open));
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Entfernen';
    remove.setAttribute('aria-label', 'Zeile entfernen');
    remove.addEventListener('click', () => {
      const i = rows.findIndex((r) => r.tr === tr);
      if (i < 0) return;
      rows.splice(i, 1);
      tr.remove();
      (rows[Math.min(i, rows.length - 1)]?.title ?? addButton).focus();
    });
    const descHint = hint();
    const rowHint = hint();
    rowHint.setAttribute('role', 'note');
    cell(tr, title, titleHint, rowHint);
    cell(tr, start.root);
    cell(tr, end.root);
    cell(tr, importance, impHint);
    cell(tr, category, catHint);
    cell(tr, description, more, descHint);
    cell(tr, remove);
    tbody.append(tr);

    const plain: Record<string, [HTMLElement, HTMLElement]> = {
      title: [title, titleHint],
      importance: [importance, impHint],
      categoryId: [category, catHint],
      description: [description, descHint],
    };
    const view: RowView = {
      tr, base: d, title, start, end, importance, category, description,
      setError(field, message) {
        if (field === 'start' || field === 'end') return (field === 'start' ? start : end).setError(message);
        const p = plain[field];
        if (!p) {
          // Feld ohne Spalte (z. B. externalId): Meldung am Zeilenende unter dem Titel zeigen.
          rowHint.textContent = message === null ? '' : `${field}: ${message}`;
          return;
        }
        p[0].setAttribute('aria-invalid', String(message !== null));
        p[1].textContent = message ?? '';
      },
    };
    rows.push(view);
  };

  const readDrafts = (): EntryDraft[] =>
    rows.map((r) =>
      rowToDraft(r.base, {
        categoryId: r.category.value,
        title: r.title.value,
        start: r.start.input.value,
        startApprox: r.start.approx.checked,
        end: r.end.input.value,
        endApprox: r.end.approx.checked,
        importance: r.importance.value,
        description: r.description.value,
      }),
    );

  const clearErrors = (): void => {
    general.textContent = '';
    for (const r of rows) {
      for (const f of ['title', 'start', 'end', 'importance', 'categoryId', 'description']) r.setError(f, null);
      r.setError('', null);
    }
  };

  const showErrors = (errors: Map<number, Record<string, string>>): void => {
    for (const [i, fields] of errors) {
      const r = rows[i];
      if (!r) continue;
      for (const [f, m] of Object.entries(fields)) r.setError(f, m);
    }
    general.textContent = batchErrorSummary(errors.size);
    const first = [...errors.keys()].sort((a, b) => a - b)[0];
    if (first !== undefined) {
      const r = rows[first]!;
      const f = Object.keys(errors.get(first)!)[0];
      const target =
        f === 'start' ? r.start.input : f === 'end' ? r.end.input : f === 'importance' ? r.importance
          : f === 'categoryId' ? r.category : f === 'description' ? r.description : r.title;
      target.scrollIntoView?.({ block: 'nearest' });
      target.focus();
    }
  };

  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.textContent = 'Zeile hinzufügen';
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Alle speichern';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Abbrechen';
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  buttons.append(save, cancel);
  const scroll = document.createElement('div');
  scroll.className = 'batch-scroll';
  scroll.append(table);
  const locked = document.createElement('fieldset');
  locked.className = 'batch-fields';
  locked.append(scroll, addButton);
  form.append(h, general, locked, buttons);
  dialog.append(form);

  const fallback = categories[0]?.id ?? '';
  const initial = opts.drafts.length > 0 ? opts.drafts : Array.from({ length: EMPTY_ROWS }, () => newDraft(fallback));
  for (const d of initial) addRow(d);
  addButton.addEventListener('click', () => {
    addRow(newDraft(rows[rows.length - 1]?.category.value ?? fallback));
    rows[rows.length - 1]!.title.focus();
  });
  document.body.append(dialog);

  return new Promise((resolve) => {
    let result: 'saved' | 'cancelled' = 'cancelled';
    let busy = false;
    const setBusy = (b: boolean) => {
      busy = b;
      save.disabled = b;
      cancel.disabled = b;
      locked.disabled = b;
    };

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (busy) return;
      clearErrors();
      const prepared = prepareBatch(readDrafts());
      if (prepared.errors.size > 0) return showErrors(prepared.errors);
      if (prepared.entries.length === 0) {
        general.textContent = 'Es gibt nichts zu speichern.';
        return;
      }
      setBusy(true);
      api
        .createEntries(prepared.entries)
        .then(() => {
          result = 'saved';
          dialog.close();
        })
        .catch((err: unknown) => {
          setBusy(false);
          if (err instanceof ApiError && err.errors && err.errors.length > 0) {
            const mapped = mapBatchErrors(err.errors, rows.length, prepared.rows);
            if (mapped.size > 0) return showErrors(mapped);
          }
          if (err instanceof ApiError) showApiError(general, err.message, err);
          else {
            general.textContent = 'Unerwarteter Fehler.';
            console.error(err);
          }
        })
        .finally(() => setBusy(false));
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (ev) => {
      if (busy) ev.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      previous?.focus();
      resolve(result);
    });
    dialog.showModal();
    rows[0]?.title.focus();
  });
}

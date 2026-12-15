import { formatTimePoint, axisRange } from '@zeitlinie/core';
import type { AdminEntry, EntryInput, PubCategory, TimePoint } from '@zeitlinie/core';
import { api, ApiError, showApiError } from './api';
import { createTimeField, readTime } from './timeField';
import type { TimeField } from './timeField';

/** Zeitangaben des bearbeiteten Eintrags: Bleibt ein Zeitfeld unberührt, gilt der Originalwert unverändert. */
export interface DraftOriginal {
  start?: TimePoint;
  end?: TimePoint;
  startText: string;
  endText: string;
  startApprox: boolean;
  endApprox: boolean;
}

export interface EntryDraft {
  categoryId: string;
  title: string;
  originalTitle: string;
  start: string;
  startApprox: boolean;
  end: string;
  endApprox: boolean;
  importance: number;
  description: string;
  curatorNote: string;
  /** Kommagetrennt. */
  tags: string;
  sourceUrl: string;
  source?: string;
  externalId?: string;
  /** Wird erst in Teil 3 ausgewertet. */
  imageUrl?: string;
  original?: DraftOriginal;
}

export function draftToEntry(d: EntryDraft): { entry: EntryInput } | { errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const title = d.title.trim();
  if (!title) errors.title = 'Bitte einen Titel angeben.';
  if (!d.categoryId) errors.categoryId = 'Bitte eine Kategorie wählen.';
  if (!Number.isInteger(d.importance) || d.importance < 1 || d.importance > 5) {
    errors.importance = 'Die Wichtigkeit muss zwischen 1 und 5 liegen.';
  }
  const o = d.original;
  const keepStart = !!o?.start && d.start === o.startText && d.startApprox === o.startApprox;
  const keepEnd = !!o?.end && d.end === o.endText && d.endApprox === o.endApprox;
  const start: ReturnType<typeof readTime> = keepStart ? { tp: o!.start!, label: '' } : readTime(d.start, d.startApprox);
  if ('error' in start) errors.start = start.error;
  let end: ReturnType<typeof readTime> | undefined;
  if (keepEnd) end = { tp: o!.end!, label: '' };
  else if (d.end.trim()) {
    end = readTime(d.end, d.endApprox);
    if ('error' in end) errors.end = end.error;
  }
  if ('tp' in start && end && 'tp' in end && axisRange(end.tp)[0] < axisRange(start.tp)[0]) {
    errors.end = 'Das Ende liegt vor dem Start.';
  }
  if (Object.keys(errors).length > 0 || !('tp' in start)) return { errors };

  const entry: EntryInput = { categoryId: d.categoryId, title, start: start.tp, importance: d.importance };
  if (end && 'tp' in end) entry.end = end.tp;
  const opt = (v: string | undefined) => (v === undefined ? '' : v.trim());
  if (opt(d.originalTitle)) entry.originalTitle = opt(d.originalTitle);
  if (opt(d.description)) entry.description = opt(d.description);
  if (opt(d.curatorNote)) entry.curatorNote = opt(d.curatorNote);
  if (opt(d.sourceUrl)) entry.sourceUrl = opt(d.sourceUrl);
  if (opt(d.source)) entry.source = opt(d.source);
  if (opt(d.externalId)) entry.externalId = opt(d.externalId);
  const tags = d.tags.split(',').map((t) => t.trim()).filter(Boolean);
  if (tags.length > 0) entry.tags = tags;
  return { entry };
}

export function entryToDraft(e: AdminEntry): EntryDraft {
  const d: EntryDraft = {
    categoryId: e.categoryId,
    title: e.title,
    originalTitle: e.originalTitle ?? '',
    start: formatTimePoint({ ...e.start, approx: false }),
    startApprox: !!e.start.approx,
    end: e.end ? formatTimePoint({ ...e.end, approx: false }) : '',
    endApprox: !!e.end?.approx,
    importance: e.importance,
    description: e.description ?? '',
    curatorNote: e.curatorNote ?? '',
    tags: (e.tags ?? []).join(', '),
    sourceUrl: e.sourceUrl ?? '',
  };
  d.original = {
    startText: d.start, endText: d.end, startApprox: d.startApprox, endApprox: d.endApprox,
    start: e.start, ...(e.end ? { end: e.end } : {}),
  };
  if (e.source) d.source = e.source;
  if (e.externalId) d.externalId = e.externalId;
  return d;
}

/** Leerer Entwurf; als Start dient die Jahreszahl der Ansichtsmitte, wenn die Spanne höchstens 50 Jahre beträgt. */
export function newDraft(categoryId: string, view?: { center: number; span: number }): EntryDraft {
  const start = view && view.span <= 50 ? formatTimePoint({ year: Math.floor(view.center), precision: 'jahr' }) : '';
  return {
    categoryId, title: '', originalTitle: '', start, startApprox: false, end: '', endApprox: false,
    importance: 3, description: '', curatorNote: '', tags: '', sourceUrl: '',
  };
}

/** Felder, die das Formular nicht bearbeitet und beim Speichern erhalten bleiben müssen (PUT ersetzt alles). */
function preserved(base: AdminEntry | undefined): Partial<EntryInput> {
  if (!base) return {};
  const p: Partial<EntryInput> = {};
  if (base.imageFile !== undefined) p.imageFile = base.imageFile;
  if (base.thumbFile !== undefined) p.thumbFile = base.thumbFile;
  if (base.imageSourceUrl !== undefined) p.imageSourceUrl = base.imageSourceUrl;
  if (base.imageCredit !== undefined) p.imageCredit = base.imageCredit;
  if (base.extra !== undefined) p.extra = base.extra;
  return p;
}

export function confirmDeleteText(title: string): string {
  return `Eintrag „${title}“ löschen?`;
}

export interface EntryFormOptions {
  draft: EntryDraft;
  id?: number;
  categories: PubCategory[];
  /** Der geladene Eintrag beim Bearbeiten (für nicht bearbeitete Felder wie Bild und `extra`). */
  base?: AdminEntry;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function field(id: string, label: string, control: Control): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.htmlFor = id;
  lab.textContent = label;
  control.id = id;
  control.name = id;
  control.setAttribute('aria-invalid', 'false');
  control.setAttribute('aria-describedby', `${id}-hint`);
  const hint = document.createElement('p');
  hint.id = `${id}-hint`;
  hint.className = 'hint error';
  wrap.append(lab, control, hint);
  return wrap;
}

function text(value: string, type = 'text'): HTMLInputElement {
  const i = document.createElement('input');
  i.type = type;
  i.value = value;
  i.autocomplete = 'off';
  return i;
}

function area(value: string): HTMLTextAreaElement {
  const a = document.createElement('textarea');
  a.rows = 4;
  a.value = value;
  return a;
}

/** Modales Formular zum Anlegen oder Bearbeiten eines Eintrags. */
export function openEntryForm(opts: EntryFormOptions): Promise<'saved' | 'deleted' | 'cancelled'> {
  const { draft, id, categories } = opts;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'entry-dialog';
  dialog.setAttribute('aria-labelledby', 'entry-dialog-title');
  const form = document.createElement('form');
  form.noValidate = true;
  form.method = 'dialog';
  const h = document.createElement('h2');
  h.id = 'entry-dialog-title';
  h.textContent = id === undefined ? 'Neuer Eintrag' : 'Eintrag bearbeiten';

  const category = document.createElement('select');
  for (const c of categories) category.add(new Option(c.name, c.id));
  category.value = draft.categoryId;
  const title = text(draft.title);
  const original = text(draft.originalTitle);
  const start = createTimeField('f-start', 'Beginn', { text: draft.start, approx: draft.startApprox, optional: false });
  const end = createTimeField('f-end', 'Ende (optional)', { text: draft.end, approx: draft.endApprox, optional: true });
  const importance = text(String(draft.importance), 'number');
  importance.min = '1';
  importance.max = '5';
  importance.step = '1';
  const description = area(draft.description);
  const note = area(draft.curatorNote);
  const tags = text(draft.tags);
  const sourceUrl = text(draft.sourceUrl, 'url');

  const fields: Record<string, { control: Control; wrap: HTMLElement }> = {};
  const add = (name: string, label: string, control: Control): HTMLElement => {
    const wrap = field(`f-${name}`, label, control);
    fields[name] = { control, wrap };
    return wrap;
  };
  const timeFields: Record<string, TimeField> = { start, end };

  const general = document.createElement('p');
  general.className = 'error';
  general.setAttribute('role', 'alert');

  const setError = (name: string, message: string | null) => {
    const tf = timeFields[name];
    if (tf) return tf.setError(message);
    const f = fields[name];
    if (!f) return;
    f.control.setAttribute('aria-invalid', String(message !== null));
    const hint = f.wrap.querySelector('.hint');
    if (hint) hint.textContent = message ?? '';
  };
  const clearErrors = () => {
    general.textContent = '';
    for (const name of [...Object.keys(fields), 'start', 'end']) setError(name, null);
  };

  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Speichern';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Abbrechen';
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  buttons.append(save, cancel);
  let del: HTMLButtonElement | undefined;
  if (id !== undefined) {
    del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger';
    del.textContent = 'Löschen';
    buttons.append(del);
  }

  form.append(
    h,
    add('categoryId', 'Kategorie', category),
    add('title', 'Titel', title),
    add('originalTitle', 'Originaltitel', original),
    start.root,
    end.root,
    add('importance', 'Wichtigkeit (1–5)', importance),
    add('description', 'Beschreibung', description),
    add('curatorNote', 'Notiz (wird nicht veröffentlicht)', note),
    add('tags', 'Schlagwörter (kommagetrennt)', tags),
    add('sourceUrl', 'Quell-Adresse', sourceUrl),
    general,
    buttons,
  );
  dialog.append(form);
  document.body.append(dialog);

  return new Promise((resolve) => {
    let result: 'saved' | 'deleted' | 'cancelled' = 'cancelled';
    let busy = false;
    const setBusy = (b: boolean) => {
      busy = b;
      save.disabled = b;
      cancel.disabled = b;
      if (del) del.disabled = b;
    };
    const fail = (err: unknown) => {
      if (!(err instanceof ApiError)) {
        general.textContent = 'Unerwarteter Fehler.';
        console.error(err);
      } else if (err.field && (err.field in fields || err.field in timeFields)) {
        setError(err.field, err.message);
        general.textContent = 'Bitte die markierten Felder prüfen.';
      } else {
        showApiError(general, err.message, err);
      }
    };

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (busy) return;
      clearErrors();
      const r = draftToEntry({
        ...draft,
        categoryId: category.value,
        title: title.value,
        originalTitle: original.value,
        start: start.input.value,
        startApprox: start.approx.checked,
        end: end.input.value,
        endApprox: end.approx.checked,
        importance: importance.value.trim() === '' ? NaN : Number(importance.value),
        description: description.value,
        curatorNote: note.value,
        tags: tags.value,
        sourceUrl: sourceUrl.value,
      });
      if ('errors' in r) {
        for (const [name, msg] of Object.entries(r.errors)) setError(name, msg);
        general.textContent = 'Bitte die markierten Felder prüfen.';
        const first = Object.keys(r.errors)[0]!;
        (timeFields[first]?.input ?? fields[first]?.control)?.focus();
        return;
      }
      const entry = { ...preserved(opts.base), ...r.entry };
      setBusy(true);
      (id === undefined ? api.createEntry(entry) : api.updateEntry(id, entry))
        .then(() => {
          result = 'saved';
          dialog.close();
        })
        .catch(fail)
        .finally(() => setBusy(false));
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (ev) => {
      if (busy) ev.preventDefault();
    });
    del?.addEventListener('click', () => {
      if (busy || id === undefined) return;
      if (!confirm(confirmDeleteText(draft.title || title.value))) return;
      setBusy(true);
      api
        .deleteEntry(id)
        .then(() => {
          result = 'deleted';
          dialog.close();
        })
        .catch(fail)
        .finally(() => setBusy(false));
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      previous?.focus();
      resolve(result);
    });
    dialog.showModal();
    title.focus();
  });
}

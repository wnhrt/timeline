import { axisRange, formatTimePoint } from '@zeitlinie/core';
import type { CategoryInput, EpochInput, EpochLayer, TimePoint } from '@zeitlinie/core';
import { api, ApiError, showApiError } from './api';
import type { ApiEpoch } from './api';
import { createTimeField, readTime } from './timeField';

export const CATEGORY_ID_PATTERN = /^[a-z0-9-]{1,32}$/;

export const LAYER_LABEL: Record<EpochLayer, string> = {
  kosmisch: 'Kosmisch',
  geologisch: 'Erdgeschichte',
  menschheit: 'Menschheit',
};

const SOURCES: { value: string; label: string }[] = [{ value: 'manuell', label: 'manuell' }];

export const confirmDeleteCategoryText = (name: string): string => `Kategorie „${name}“ löschen?`;
export const confirmDeleteEpochText = (name: string): string => `Epoche „${name}“ löschen?`;

/** Prüft die Kategorie-ID; `null` heißt gültig. */
export function categoryIdError(id: string): string | null {
  if (!id) return 'Bitte eine ID angeben.';
  return CATEGORY_ID_PATTERN.test(id) ? null : 'Erlaubt sind Kleinbuchstaben, Ziffern und Bindestrich (1–32 Zeichen).';
}

function hexColor(c: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : '#888888';
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Save = () => Promise<void>;

interface FormField {
  name: string;
  control: Control;
  wrap: HTMLElement;
  hint: HTMLElement;
}

let uid = 0;

function plainField(name: string, label: string, control: Control): FormField {
  const id = `m${++uid}-${name}`;
  const wrap = document.createElement('div');
  wrap.className = 'field';
  const lab = document.createElement('label');
  lab.htmlFor = id;
  lab.textContent = label;
  control.id = id;
  control.name = name;
  control.setAttribute('aria-invalid', 'false');
  control.setAttribute('aria-describedby', `${id}-hint`);
  const hint = document.createElement('p');
  hint.id = `${id}-hint`;
  hint.className = 'hint error';
  wrap.append(lab, control, hint);
  return { name, control, wrap, hint };
}

function input(value: string, type = 'text'): HTMLInputElement {
  const i = document.createElement('input');
  i.type = type;
  i.value = value;
  i.autocomplete = 'off';
  return i;
}

function select(options: { value: string; label: string }[], value: string): HTMLSelectElement {
  const s = document.createElement('select');
  for (const o of options) s.add(new Option(o.label, o.value));
  s.value = value;
  return s;
}

function actionButton(label: string, onClick: () => void, className?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (className) b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

/** Kleines modales Formular; `validate` liefert Feldfehler oder die Speicherfunktion. */
function openSubForm(opts: {
  title: string;
  fields: (FormField | { root: HTMLElement; setError(m: string | null): void; input: HTMLElement; name: string })[];
  validate(): { errors: Record<string, string> } | { save: Save };
  focus: HTMLElement;
}): Promise<boolean> {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'entry-dialog';
  const hid = `m${++uid}-title`;
  dialog.setAttribute('aria-labelledby', hid);
  const form = document.createElement('form');
  form.noValidate = true;
  form.method = 'dialog';
  const h = document.createElement('h2');
  h.id = hid;
  h.textContent = opts.title;
  const general = document.createElement('p');
  general.className = 'error';
  general.setAttribute('role', 'alert');
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Speichern';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Abbrechen';
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  buttons.append(save, cancel);
  form.append(h, ...opts.fields.map((f) => ('wrap' in f ? f.wrap : f.root)), general, buttons);
  dialog.append(form);
  document.body.append(dialog);

  const setError = (f: (typeof opts.fields)[number], m: string | null) => {
    if ('wrap' in f) {
      f.control.setAttribute('aria-invalid', String(m !== null));
      f.hint.textContent = m ?? '';
    } else f.setError(m);
  };
  const clear = () => {
    general.textContent = '';
    for (const f of opts.fields) setError(f, null);
  };
  const show = (errors: Record<string, string>) => {
    for (const f of opts.fields) if (errors[f.name]) setError(f, errors[f.name]!);
    general.textContent = 'Bitte die markierten Felder prüfen.';
    const first = opts.fields.find((f) => errors[f.name]);
    if (first) ('wrap' in first ? first.control : first.input).focus();
  };

  return new Promise((resolve) => {
    let done = false;
    let busy = false;
    const setBusy = (b: boolean) => {
      busy = b;
      save.disabled = b;
      cancel.disabled = b;
    };
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (busy) return;
      clear();
      const v = opts.validate();
      if ('errors' in v) return show(v.errors);
      setBusy(true);
      v.save()
        .then(() => {
          done = true;
          dialog.close();
        })
        .catch((err: unknown) => {
          if (err instanceof ApiError) {
            if (err.field && opts.fields.some((f) => f.name === err.field)) show({ [err.field]: err.message });
            else showApiError(general, err.message, err);
          } else {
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
      resolve(done);
    });
    dialog.showModal();
    opts.focus.focus();
  });
}

type CategoryRecord = CategoryInput & Record<string, unknown>;

function categoryForm(existing?: CategoryRecord): Promise<boolean> {
  const name = plainField('name', 'Name', input(existing?.name ?? ''));
  const id = plainField('id', 'ID', input(existing?.id ?? ''));
  if (existing) {
    (id.control as HTMLInputElement).readOnly = true;
    id.control.setAttribute('aria-readonly', 'true');
  }
  const color = plainField('color', 'Farbe', input(hexColor(existing?.color ?? '#3366cc'), 'color'));
  const icon = plainField('icon', 'Symbol', input(existing?.icon ?? ''));
  const lane = plainField('lane', 'Spur', input(String(existing?.lane ?? 0), 'number'));
  (lane.control as HTMLInputElement).step = '1';
  const source = plainField('source', 'Quelle', select(SOURCES, existing?.source ?? 'manuell'));
  if (existing?.source && !SOURCES.some((s) => s.value === existing.source)) {
    (source.control as HTMLSelectElement).add(new Option(existing.source, existing.source));
    (source.control as HTMLSelectElement).value = existing.source;
  }
  return openSubForm({
    title: existing ? 'Kategorie bearbeiten' : 'Neue Kategorie',
    fields: existing ? [name, id, color, icon, lane, source] : [id, name, color, icon, lane, source],
    focus: existing ? name.control : id.control,
    validate() {
      const errors: Record<string, string> = {};
      const nm = (name.control as HTMLInputElement).value.trim();
      if (!nm) errors.name = 'Bitte einen Namen angeben.';
      const idv = (id.control as HTMLInputElement).value.trim();
      if (!existing) {
        const e = categoryIdError(idv);
        if (e) errors.id = e;
      }
      const laneText = (lane.control as HTMLInputElement).value.trim();
      const laneN = Number(laneText);
      if (laneText === '' || !Number.isInteger(laneN) || laneN < 0) errors.lane = 'Die Spur muss eine ganze Zahl ab 0 sein.';
      if (Object.keys(errors).length > 0) return { errors };
      const cat: CategoryRecord = {
        ...(existing ?? {}),
        id: existing ? existing.id : idv,
        name: nm,
        color: (color.control as HTMLInputElement).value,
        icon: (icon.control as HTMLInputElement).value.trim(),
        lane: laneN,
        source: (source.control as HTMLSelectElement).value,
      };
      return { save: async () => void (await (existing ? api.putCategory(cat) : api.createCategory(cat))) };
    },
  });
}

function epochForm(existing?: ApiEpoch): Promise<boolean> {
  const name = plainField('name', 'Name', input(existing?.name ?? ''));
  const startText = existing ? formatTimePoint({ ...existing.start, approx: false }) : '';
  const endText = existing ? formatTimePoint({ ...existing.end, approx: false }) : '';
  const start = createTimeField(`m${++uid}-start`, 'Start', { text: startText, approx: !!existing?.start.approx, optional: false });
  const end = createTimeField(`m${++uid}-end`, 'Ende', { text: endText, approx: !!existing?.end.approx, optional: false });
  const color = plainField('color', 'Farbe', input(hexColor(existing?.color ?? '#3366cc'), 'color'));
  const layer = plainField(
    'layer',
    'Ebene',
    select(
      (Object.keys(LAYER_LABEL) as EpochLayer[]).map((k) => ({ value: k, label: LAYER_LABEL[k] })),
      existing?.layer ?? 'menschheit',
    ),
  );
  const tf = (t: typeof start, n: string) => ({ root: t.root, setError: t.setError, input: t.input as HTMLElement, name: n });
  const read = (tfield: typeof start, original: TimePoint | undefined, origText: string, errors: Record<string, string>, key: string) => {
    if (original && tfield.input.value === origText && tfield.approx.checked === !!original.approx) return original;
    const r = readTime(tfield.input.value, tfield.approx.checked);
    if ('error' in r) errors[key] = r.error;
    else return r.tp;
    return undefined;
  };
  return openSubForm({
    title: existing ? 'Epoche bearbeiten' : 'Neue Epoche',
    fields: [name, tf(start, 'start'), tf(end, 'end'), color, layer],
    focus: name.control,
    validate() {
      const errors: Record<string, string> = {};
      const nm = (name.control as HTMLInputElement).value.trim();
      if (!nm) errors.name = 'Bitte einen Namen angeben.';
      const s = read(start, existing?.start, startText, errors, 'start');
      const e = read(end, existing?.end, endText, errors, 'end');
      if (s && e && axisRange(e)[0] < axisRange(s)[0]) errors.end = 'Das Ende liegt vor dem Start.';
      if (Object.keys(errors).length > 0 || !s || !e) return { errors };
      const body: EpochInput = {
        name: nm, start: s, end: e,
        color: (color.control as HTMLInputElement).value,
        layer: (layer.control as HTMLSelectElement).value as EpochLayer,
      };
      return { save: async () => void (existing ? await api.updateEpoch(existing.id, body) : await api.createEpoch(body)) };
    },
  });
}

/** Verwaltung von Kategorien und Epochen. Ergibt `'saved'`, wenn sich etwas geändert hat. */
export function openManage(): Promise<'saved' | 'cancelled'> {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'entry-dialog manage-dialog';
  dialog.setAttribute('aria-labelledby', 'manage-title');
  const h = document.createElement('h2');
  h.id = 'manage-title';
  h.textContent = 'Kategorien & Epochen';
  const general = document.createElement('p');
  general.className = 'error';
  general.setAttribute('role', 'alert');
  const catSection = document.createElement('section');
  const epSection = document.createElement('section');
  const close = actionButton('Schließen', () => dialog.close());
  const buttons = document.createElement('div');
  buttons.className = 'buttons';
  buttons.append(close);
  dialog.append(h, general, catSection, epSection, buttons);
  document.body.append(dialog);

  let changed = false;
  let busy = false;
  const setBusy = (b: boolean) => {
    busy = b;
    dialog.toggleAttribute('aria-busy', b);
    for (const el of dialog.querySelectorAll('button')) el.disabled = b;
  };
  const guard = (fn: () => Promise<void>) => () => {
    if (busy) return;
    general.textContent = '';
    setBusy(true);
    fn()
      .catch((err: unknown) => {
        if (err instanceof ApiError) showApiError(general, err.message, err);
        else {
          general.textContent = 'Unerwarteter Fehler.';
          console.error(err);
        }
      })
      .finally(() => {
        setBusy(false);
        if (!dialog.contains(document.activeElement)) {
          (dialog.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
        }
      });
  };

  const section = (el: HTMLElement, heading: string, addLabel: string, items: { label: string; swatch: string; edit: () => Promise<void>; remove: () => Promise<void> }[], add: () => Promise<void>) => {
    el.replaceChildren();
    const h3 = document.createElement('h3');
    h3.textContent = heading;
    const ul = document.createElement('ul');
    ul.className = 'manage-list';
    for (const it of items) {
      const li = document.createElement('li');
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = it.swatch;
      sw.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span');
      t.className = 'label';
      t.textContent = it.label;
      const ed = actionButton('Bearbeiten', guard(it.edit));
      ed.setAttribute('aria-label', `${it.label} bearbeiten`);
      const rm = actionButton('Löschen', guard(it.remove), 'danger');
      rm.setAttribute('aria-label', `${it.label} löschen`);
      li.append(sw, t, ed, rm);
      ul.append(li);
    }
    el.append(h3, ul, actionButton(addLabel, guard(add)));
  };

  const render = async (): Promise<void> => {
    const [cats, epochs] = await Promise.all([api.categories(), api.epochs()]);
    const refreshAfter = (p: Promise<boolean>) => async () => {
      if (await p) {
        changed = true;
        await render();
      }
    };
    section(catSection, 'Kategorien', 'Neue Kategorie', cats.map((c) => ({
      label: c.name, swatch: hexColor(c.color),
      edit: () => refreshAfter(categoryForm(c))(),
      remove: async () => {
        if (!confirm(confirmDeleteCategoryText(c.name))) return;
        await api.deleteCategory(c.id);
        changed = true;
        await render();
      },
    })), () => refreshAfter(categoryForm())());
    section(epSection, 'Epochen', 'Neue Epoche', epochs.map((e) => ({
      label: `${e.name} (${LAYER_LABEL[e.layer]})`, swatch: hexColor(e.color),
      edit: () => refreshAfter(epochForm(e))(),
      remove: async () => {
        if (!confirm(confirmDeleteEpochText(e.name))) return;
        await api.deleteEpoch(e.id);
        changed = true;
        await render();
      },
    })), () => refreshAfter(epochForm())());
  };

  return new Promise((resolve) => {
    dialog.addEventListener('cancel', (ev) => {
      if (busy) ev.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      previous?.focus();
      resolve(changed ? 'saved' : 'cancelled');
    });
    dialog.showModal();
    close.focus();
    setBusy(true);
    render()
      .catch((err: unknown) => {
        if (err instanceof ApiError) showApiError(general, err.message, err);
        else general.textContent = 'Unerwarteter Fehler.';
      })
      .finally(() => {
        setBusy(false);
        (dialog.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
      });
  });
}

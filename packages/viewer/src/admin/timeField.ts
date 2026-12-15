import { formatTimePoint, parseTimeInput } from '@zeitlinie/core';
import type { TimePoint } from '@zeitlinie/core';

export type TimeReading = { tp: TimePoint; label: string } | { error: string };

/** Liest Freitext (und das Kästchen „ca.“) als Zeitpunkt; die Deutung steht in `label`. */
export function readTime(text: string, approx: boolean): TimeReading {
  if (!text.trim()) return { error: 'Bitte einen Zeitpunkt angeben.' };
  const tp = parseTimeInput(text);
  if (!tp) return { error: 'Unbekanntes Format – z. B. 1986, 14. März 1986, 500 v. Chr., vor 66 Mio. Jahren' };
  if (approx) tp.approx = true;
  return { tp, label: formatTimePoint(tp) };
}

export interface TimeField {
  root: HTMLElement;
  input: HTMLInputElement;
  approx: HTMLInputElement;
  /** Zeigt eine Fehlermeldung (z. B. vom Server) am Feld an; `null` löscht sie. */
  setError(message: string | null): void;
}

/** Zeitfeld: Freitext, Kästchen „ca.“ und darunter die erkannte Deutung bzw. der Fehler. */
export function createTimeField(
  id: string,
  label: string,
  opts: { text: string; approx: boolean; optional: boolean },
): TimeField {
  const root = document.createElement('div');
  root.className = 'field time-field';
  const lab = document.createElement('label');
  lab.htmlFor = id;
  lab.textContent = label;
  const row = document.createElement('div');
  row.className = 'time-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.id = id;
  input.name = id;
  input.autocomplete = 'off';
  input.value = opts.text;
  input.setAttribute('aria-invalid', 'false');
  input.setAttribute('aria-describedby', `${id}-hint`);
  const approxLabel = document.createElement('label');
  approxLabel.className = 'inline';
  const approx = document.createElement('input');
  approx.type = 'checkbox';
  approx.id = `${id}-approx`;
  approx.checked = opts.approx;
  approxLabel.append(approx, ' ca.');
  row.append(input, approxLabel);
  const hint = document.createElement('p');
  hint.id = `${id}-hint`;
  hint.className = 'hint';
  hint.setAttribute('aria-live', 'polite');
  root.append(lab, row, hint);

  const show = (message: string, invalid: boolean) => {
    hint.textContent = message;
    hint.classList.toggle('error', invalid);
    input.setAttribute('aria-invalid', String(invalid));
  };
  const update = () => {
    if (!input.value.trim() && opts.optional) return show('', false);
    const r = readTime(input.value, approx.checked);
    if ('error' in r) show(r.error, true);
    else show(`erkannt: ${r.label}`, false);
  };
  input.addEventListener('input', update);
  approx.addEventListener('change', update);
  if (input.value.trim()) update();

  return { root, input, approx, setError: (m) => (m === null ? update() : show(m, true)) };
}

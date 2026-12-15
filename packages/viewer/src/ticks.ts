import { B2K, daysInMonth, formatTimePoint, formatYearsAgo, isLeap } from '@zeitlinie/core';
import type { Camera } from './camera';

export interface Tick {
  t: number;
  label: string;
  major: boolean;
}

const MIN_TICK_PX = 90;
const MAX_TICKS = 200;
/** Ab hier (Jahr ≥ −9999) Kalenderanzeige, davor „vor X Jahren“. */
const CALENDAR_FROM = -9999;

type Step =
  | { kind: 'day'; days: 1 | 7; years: number }
  | { kind: 'month'; months: 1 | 3; years: number }
  | { kind: 'year'; mantissa: 1 | 2 | 5; years: number };

/**
 * Feste Stufen. Tage rechnen mit 366 Tagen pro Jahr (kleinster Tagesabstand in Jahren), damit
 * der Pixelabstand auch in Schaltjahren >= 90 px bleibt.
 */
const FIXED_STEPS: readonly Step[] = [
  { kind: 'day', days: 1, years: 1 / 366 },
  { kind: 'day', days: 7, years: 7 / 366 },
  { kind: 'month', months: 1, years: 1 / 12 },
  { kind: 'month', months: 3, years: 0.25 },
];

function chooseStep(pxPerYear: number): Step {
  for (const s of FIXED_STEPS) if (s.years * pxPerYear >= MIN_TICK_PX) return s;
  for (let k = 0; k < 400; k++) {
    for (const m of [1, 2, 5] as const) {
      const years = m * 10 ** k;
      if (years * pxPerYear >= MIN_TICK_PX) return { kind: 'year', mantissa: m, years };
    }
  }
  return { kind: 'year', mantissa: 1, years: 1e300 };
}

/** Beschriftung: Kalender ab −9999, sonst „vor … Jahren“ mit Nachkommastellen passend zur Schrittweite. */
function label(t: number, stepYears: number, calendar: () => string): string {
  if (t >= CALENDAR_FROM) return calendar();
  const unit = 10 ** Math.floor(Math.log10(Math.max(stepYears, 1)));
  return formatYearsAgo(B2K - t, unit);
}

/** Zähler der Schaltjahre vor Jahr y; Differenz benachbarter Jahre = 1 genau bei Schaltjahren. */
function leapCount(y: number): number {
  return Math.ceil(y / 4) - Math.ceil(y / 100) + Math.ceil(y / 400);
}

/** Fortlaufende Tagesnummer des 1. Januar von Jahr y (proleptisch gregorianisch). */
function dayNumberOfYear(y: number): number {
  return 365 * y + leapCount(y);
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function yearTicks(step: Extract<Step, { kind: 'year' }>, left: number, right: number): Tick[] {
  const s = step.years;
  const every = step.mantissa === 5 ? 2 : 5;
  const found: { t: number; k: number; label: string }[] = [];
  const calendarLabel = (t: number) => formatTimePoint({ year: t, precision: 'jahr' });

  // Kalenderbereich, Jahre n. Chr.: Vielfache des Schritts (1000, 1005, …).
  const hiK = Math.floor(Math.min(right, Number.MAX_SAFE_INTEGER) / s);
  for (let k = Math.max(1, Math.ceil(left / s)); k <= hiK && found.length < MAX_TICKS; k++) {
    const t = k * s;
    found.push({ t, k, label: calendarLabel(t) });
  }
  // Kalenderbereich, Jahre v. Chr.: angezeigtes Jahr ist ein Vielfaches des Schritts
  // (astronomisch 1 − k·Schritt, z. B. −999 = „1000 v. Chr.“).
  const loK = Math.max(1, Math.ceil((1 - right) / s));
  const hiBc = Math.floor((1 - Math.max(left, CALENDAR_FROM)) / s);
  for (let k = loK; k <= hiBc && found.length < MAX_TICKS; k++) {
    const t = 1 - k * s;
    if (t < left || t > right || t < CALENDAR_FROM) continue;
    found.push({ t, k, label: calendarLabel(t) });
  }
  // Jahr 1 („1“) schließt die Lücke um das Jahr 0 zwischen der v.-Chr.- und der n.-Chr.-Teilung
  // (bzw. zwischen tiefer Zeit und Gegenwart); bei Schritt 1 liegt es schon im Raster. Hauptstrich.
  if (s >= 2 && left <= 1 && right >= 1 && found.length < MAX_TICKS) {
    found.push({ t: 1, k: 0, label: calendarLabel(1) });
  }
  // Tiefe Zeit: runde „vor X Jahren“, also t = B2K − k·Schritt; nicht direkt neben der Kalendergrenze.
  const deepHi = Math.min(right, CALENDAR_FROM - s / 2);
  const kLo = Math.max(1, Math.ceil((B2K - deepHi) / s));
  const kHi = Math.floor((B2K - left) / s);
  for (let k = kHi; k >= kLo && found.length < MAX_TICKS; k--) {
    const t = B2K - k * s;
    found.push({ t, k, label: label(t, s, () => calendarLabel(t)) });
  }
  found.sort((a, b) => a.t - b.t);
  return found.map((f) => ({ t: f.t, label: f.label, major: f.k % every === 0 }));
}

/**
 * Achsenteilung für die sichtbare Spanne. Schrittweite: 1 Tag, 7 Tage, 1 Monat, 3 Monate,
 * dann {1,2,5} × 10^k Jahre – die kleinste mit Abstand ≥ 90 px. Tickpositionen:
 * Jahre n. Chr. Vielfache des Schritts, dazu Jahr 1 (ab Schritt 2); Jahre v. Chr. so, dass
 * das angezeigte Jahr ein Vielfaches ist; tiefe Zeit so, dass „vor X Jahren“ (Bezug 2000) ein
 * Vielfaches ist; Monate/Tage wie core `axisRange` (Monats-/Tagesanfänge,
 * 7-Tage-Schritt jeder 7. Tag einer fortlaufenden Zählung).
 * `major`: Jahre – jeder 5. Schritt (bei Mantisse 5 jeder 2.), Monate – Januar,
 * 1-Tage-Schritt – Monatserster, 7-Tage-Schritt – jeder 4. Schritt. Höchstens 200 Ticks;
 * es werden Ticks bis einen Schritt außerhalb des Bildes geliefert.
 */
export function ticks(cam: Camera): Tick[] {
  const half = cam.span / 2;
  const step = chooseStep(cam.pxWidth / cam.span);
  const left = cam.center - half - step.years;
  const right = cam.center + half + step.years;

  if (step.kind === 'year') return yearTicks(step, left, right);

  const out: Tick[] = [];
  for (let y = Math.floor(left); y <= Math.floor(right) && out.length < MAX_TICKS; y++) {
    const total = isLeap(y) ? 366 : 365;
    const base = dayNumberOfYear(y);
    let i = 0; // Tagesindex im Jahr
    for (let m = 1; m <= 12 && out.length < MAX_TICKS; m++) {
      const dim = daysInMonth(y, m);
      const monthStart = y + i / total;
      const monthEnd = y + (i + dim) / total;
      if (monthEnd < left || monthStart > right) {
        i += dim;
        continue;
      }
      if (step.kind === 'month') {
        const mt = y + (m - 1) / 12; // wie core axisRange für Genauigkeit „monat“
        if ((m - 1) % step.months === 0 && mt >= left && mt <= right) {
          out.push({
            t: mt,
            label: label(mt, step.years, () => formatTimePoint({ year: y, month: m, precision: 'monat' })),
            major: m === 1,
          });
        }
        i += dim;
        continue;
      }
      for (let d = 1; d <= dim && out.length < MAX_TICKS; d++, i++) {
        const n = base + i;
        if (step.days === 7 && mod(n, 7) !== 0) continue;
        const t = y + i / total;
        if (t < left || t > right) continue;
        out.push({
          t,
          label: label(t, step.years, () => formatTimePoint({ year: y, month: m, day: d, precision: 'tag' })),
          major: step.days === 1 ? d === 1 : mod(n / 7, 4) === 0,
        });
      }
    }
  }
  return out;
}

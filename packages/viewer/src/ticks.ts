import { B2K, formatTimePoint, formatYearsAgo } from '@zeitlinie/core';
import type { Camera } from './camera';

export interface Tick {
  t: number;
  label: string;
  major: boolean;
}

const MIN_TICK_PX = 90;
const MAX_TICKS = 200;
const DAY = 1 / 365.25;
/** Ab hier (Jahr ≥ −9999) Kalenderanzeige, davor „vor X Jahren“. */
const CALENDAR_FROM = -9999;

type Step =
  | { kind: 'day'; days: 1 | 7; years: number }
  | { kind: 'month'; months: 1 | 3; years: number }
  | { kind: 'year'; mantissa: 1 | 2 | 5; years: number };

function chooseStep(pxPerYear: number): Step {
  const fixed: Step[] = [
    { kind: 'day', days: 1, years: DAY },
    { kind: 'day', days: 7, years: 7 * DAY },
    { kind: 'month', months: 1, years: 1 / 12 },
    { kind: 'month', months: 3, years: 0.25 },
  ];
  for (const s of fixed) if (s.years * pxPerYear >= MIN_TICK_PX) return s;
  for (let k = 0; k < 400; k++) {
    for (const m of [1, 2, 5] as const) {
      const years = m * 10 ** k;
      if (years * pxPerYear >= MIN_TICK_PX) return { kind: 'year', mantissa: m, years };
    }
  }
  return { kind: 'year', mantissa: 1, years: 1e300 };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeap(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** Beschriftung: Kalender ab −9999, sonst „vor … Jahren“ mit Genauigkeit passend zur Schrittweite. */
function label(t: number, stepYears: number, calendar: () => string): string {
  return t >= CALENDAR_FROM ? calendar() : formatYearsAgo(B2K - t, Math.max(stepYears, 1));
}

/**
 * Achsenteilung für die sichtbare Spanne. Schrittweite: 1 Tag, 7 Tage, 1 Monat, 3 Monate,
 * dann {1,2,5} × 10^k Jahre – die kleinste mit Abstand ≥ 90 px. Tickpositionen sind Vielfache
 * des Schritts (Jahre: ab Jahr 0; Monate/Tage: Monats-/Tagesanfänge wie in core `axisRange`).
 * Es werden Ticks bis einen Schritt außerhalb des Bildes geliefert.
 * `major`: Jahre – jeder 5. Schritt (bei Mantisse 5 jeder 2.), Monate – Januar,
 * 1-Tage-Schritt – Monatserster, 7-Tage-Schritt – jeder 4. Schritt. Höchstens 200 Ticks.
 */
export function ticks(cam: Camera): Tick[] {
  const half = cam.span / 2;
  const step = chooseStep(cam.width / cam.span);
  // Einen Schritt über den Rand hinaus, damit Beschriftungen am Rand nicht fehlen (und immer >= 2 Ticks).
  const left = cam.center - half - step.years;
  const right = cam.center + half + step.years;
  const out: Tick[] = [];

  if (step.kind === 'year') {
    const every = step.mantissa === 5 ? 2 : 5;
    const k0 = Math.ceil(left / step.years);
    const k1 = Math.floor(right / step.years);
    for (let k = k0; k <= k1 && out.length < MAX_TICKS; k++) {
      const t = k * step.years + 0;
      out.push({
        t,
        label: label(t, step.years, () => formatTimePoint({ year: t, precision: 'jahr' })),
        major: k % every === 0,
      });
    }
  } else if (step.kind === 'month') {
    for (let y = Math.floor(left); y <= Math.floor(right) && out.length < MAX_TICKS; y++) {
      for (let m = 1; m <= 12 && out.length < MAX_TICKS; m += step.months) {
        const t = y + (m - 1) / 12;
        if (t < left || t > right) continue;
        out.push({
          t,
          label: label(t, step.years, () => formatTimePoint({ year: y, month: m, precision: 'monat' })),
          major: m === 1,
        });
      }
    }
  } else {
    for (let y = Math.floor(left); y <= Math.floor(right) && out.length < MAX_TICKS; y++) {
      const total = isLeap(y) ? 366 : 365;
      let i = 0;
      for (let m = 1; m <= 12; m++) {
        for (let d = 1; d <= daysInMonth(y, m); d++, i++) {
          if (out.length >= MAX_TICKS) break;
          if (i % step.days !== 0) continue;
          const t = y + i / total;
          if (t < left || t > right) continue;
          out.push({
            t,
            label: label(t, step.years, () =>
              formatTimePoint({ year: y, month: m, day: d, precision: 'tag' }),
            ),
            major: step.days === 1 ? d === 1 : (i / 7) % 4 === 0,
          });
        }
      }
    }
  }
  return out;
}

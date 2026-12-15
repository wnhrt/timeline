import type { TimePoint } from './time';

/** Eintrag in Kacheln und Zeitraum-Datei. `th` = Vorschaubild-Pfad, `h` = Hash der Detaildatei. */
export interface PubEntry {
  id: number;
  c: string;
  t: string;
  s: TimePoint;
  e?: TimePoint;
  i: number;
  th?: string;
  h: string;
}

export interface PubCategory {
  id: string;
  name: string;
  color: string;
  icon: string;
  lane: number;
}

export interface PubEpoch {
  id: number;
  name: string;
  s: TimePoint;
  e: TimePoint;
  color: string;
  layer: 'kosmisch' | 'geologisch' | 'menschheit';
}

/**
 * Dichte der Einträge für die Übersichtsleiste: `counts[k]` = Anzahl Einträge, deren Mitte in
 * Abschnitt k liegt (`densityBin` mit `nowYear` = Jahr von `generatedAt`).
 */
export interface Density {
  bins: number;
  nowYear: number;
  counts: number[];
}

export interface Manifest {
  version: 1;
  generatedAt: string;
  categories: PubCategory[];
  epochs: PubEpoch[];
  spans: string;
  tiles: Record<string, [index: number, count: number, hash: string][]>;
  density: Density;
}

export interface EntryDetail {
  id: number;
  c: string;
  t: string;
  ot?: string;
  s: TimePoint;
  e?: TimePoint;
  d?: string;
  tags: string[];
  src?: string;
  img?: string;
  th?: string;
  cr?: string;
  extra?: Record<string, unknown>;
}

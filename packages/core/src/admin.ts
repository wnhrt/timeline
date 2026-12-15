import type { TimePoint } from './time';

export interface CategoryInput {
  id: string;
  name: string;
  color: string;
  icon: string;
  lane: number;
  source: string;
  fieldsSchema?: object;
  defaultSort?: string;
}

export interface EntryInput {
  categoryId: string;
  title: string;
  originalTitle?: string;
  start: TimePoint;
  end?: TimePoint;
  importance: number;
  description?: string;
  curatorNote?: string;
  imageFile?: string;
  thumbFile?: string;
  imageSourceUrl?: string;
  imageCredit?: string;
  source?: string;
  externalId?: string;
  sourceUrl?: string;
  tags?: string[];
  extra?: Record<string, unknown>;
}

export type AdminEntry = EntryInput & { id: number; createdAt: string; updatedAt: string };

export type EpochLayer = 'kosmisch' | 'geologisch' | 'menschheit';

export interface EpochInput {
  name: string;
  start: TimePoint;
  end: TimePoint;
  color: string;
  layer: EpochLayer;
}

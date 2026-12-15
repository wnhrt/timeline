import type Database from 'better-sqlite3';
import { axisRange, isValidTimePoint } from '@zeitlinie/core';
import type { Precision, TimePoint } from '@zeitlinie/core';

type Db = Database.Database;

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

export type EpochLayer = 'kosmisch' | 'geologisch' | 'menschheit';

export interface EpochInput {
  name: string;
  start: TimePoint;
  end: TimePoint;
  color: string;
  layer: EpochLayer;
}

export class ValidationError extends Error {
  field: string;
  constructor(field: string, message?: string) {
    super(message ?? `Ungültiger Wert: ${field}`);
    this.name = 'ValidationError';
    this.field = field;
  }
}

const LAYERS: readonly string[] = ['kosmisch', 'geologisch', 'menschheit'];
const HEX = /^#[0-9a-fA-F]{6}$/;

function checkTime(tp: TimePoint, field: string): void {
  if (!tp || !isValidTimePoint(tp)) throw new ValidationError(field);
}

function checkOrder(start: TimePoint, end: TimePoint): void {
  // End counts as before start when its range begins before the start's range begins.
  if (axisRange(end)[0] < axisRange(start)[0]) throw new ValidationError('end');
}

function checkColor(color: string): void {
  if (typeof color !== 'string' || !HEX.test(color)) throw new ValidationError('color');
}

const nn = <T>(v: T | undefined): T | null => (v === undefined ? null : v);

function timeCols(tp: TimePoint | undefined) {
  return tp
    ? [tp.year, nn(tp.month), nn(tp.day), tp.precision, tp.approx ? 1 : 0]
    : [null, null, null, null, null];
}

function readTime(
  r: Record<string, unknown>,
  p: 'start' | 'end',
): TimePoint | undefined {
  const year = r[`${p}_year`] as number | null;
  if (year === null) return undefined;
  const tp: TimePoint = { year, precision: r[`${p}_precision`] as Precision };
  const month = r[`${p}_month`] as number | null;
  const day = r[`${p}_day`] as number | null;
  if (month !== null) tp.month = month;
  if (day !== null) tp.day = day;
  if (r[`${p}_approx`] === 1) tp.approx = true;
  return tp;
}

function setIf<T extends object, K extends string, V>(o: T, k: K, v: V | null): void {
  if (v !== null) (o as Record<string, unknown>)[k] = v;
}

export function upsertCategory(db: Db, c: CategoryInput): void {
  if (typeof c.id !== 'string' || !c.id) throw new ValidationError('id');
  if (!c.name?.trim()) throw new ValidationError('name');
  if (typeof c.icon !== 'string') throw new ValidationError('icon');
  if (typeof c.source !== 'string') throw new ValidationError('source');
  checkColor(c.color);
  if (!Number.isInteger(c.lane)) throw new ValidationError('lane');
  db.prepare(
    `INSERT INTO categories (id, name, color, icon, lane, source, fields_schema, default_sort)
     VALUES (@id, @name, @color, @icon, @lane, @source, @fs, @ds)
     ON CONFLICT(id) DO UPDATE SET name=@name, color=@color, icon=@icon, lane=@lane,
       source=@source, fields_schema=@fs, default_sort=@ds`,
  ).run({
    id: c.id,
    name: c.name,
    color: c.color,
    icon: c.icon,
    lane: c.lane,
    source: c.source,
    fs: c.fieldsSchema === undefined ? null : JSON.stringify(c.fieldsSchema),
    ds: nn(c.defaultSort),
  });
}

export function insertEntry(db: Db, e: EntryInput): number {
  if (typeof e.title !== 'string' || !e.title.trim()) throw new ValidationError('title');
  if (!Number.isInteger(e.importance) || e.importance < 1 || e.importance > 5)
    throw new ValidationError('importance');
  checkTime(e.start, 'start');
  if (e.end !== undefined) {
    checkTime(e.end, 'end');
    checkOrder(e.start, e.end);
  }
  const cat = db.prepare('SELECT 1 FROM categories WHERE id = ?').get(e.categoryId);
  if (!cat) throw new ValidationError('categoryId');
  const now = new Date().toISOString();
  try {
    const info = db
      .prepare(
        `INSERT INTO entries (category_id, title, original_title,
           start_year, start_month, start_day, start_precision, start_approx,
           end_year, end_month, end_day, end_precision, end_approx,
           importance, description, curator_note, image_file, thumb_file,
           image_source_url, image_credit, source, external_id, source_url,
           tags, extra, created_at, updated_at)
         VALUES (?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?)`,
      )
      .run(
        e.categoryId,
        e.title,
        nn(e.originalTitle),
        ...timeCols(e.start),
        ...timeCols(e.end),
        e.importance,
        nn(e.description),
        nn(e.curatorNote),
        nn(e.imageFile),
        nn(e.thumbFile),
        nn(e.imageSourceUrl),
        nn(e.imageCredit),
        nn(e.source),
        nn(e.externalId),
        nn(e.sourceUrl),
        e.tags === undefined ? null : JSON.stringify(e.tags),
        e.extra === undefined ? null : JSON.stringify(e.extra),
        now,
        now,
      );
    return Number(info.lastInsertRowid);
  } catch (err) {
    if ((err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE')
      throw new ValidationError('externalId', 'Eintrag mit dieser Quelle und externen ID existiert bereits');
    throw err;
  }
}

export function insertEpoch(db: Db, e: EpochInput): number {
  if (typeof e.name !== 'string' || !e.name.trim()) throw new ValidationError('name');
  checkTime(e.start, 'start');
  checkTime(e.end, 'end');
  checkOrder(e.start, e.end);
  checkColor(e.color);
  if (!LAYERS.includes(e.layer)) throw new ValidationError('layer');
  const info = db
    .prepare(
      `INSERT INTO epochs (name, start_year, start_month, start_day, start_precision, start_approx,
         end_year, end_month, end_day, end_precision, end_approx, color, layer)
       VALUES (?, ?,?,?,?,?, ?,?,?,?,?, ?,?)`,
    )
    .run(e.name, ...timeCols(e.start), ...timeCols(e.end), e.color, e.layer);
  return Number(info.lastInsertRowid);
}

export function listCategories(db: Db): CategoryInput[] {
  const rows = db.prepare('SELECT * FROM categories ORDER BY lane, id').all() as Record<string, unknown>[];
  return rows.map((r) => {
    const c: CategoryInput = {
      id: r.id as string,
      name: r.name as string,
      color: r.color as string,
      icon: r.icon as string,
      lane: r.lane as number,
      source: r.source as string,
    };
    if (r.fields_schema !== null) c.fieldsSchema = JSON.parse(r.fields_schema as string);
    setIf(c, 'defaultSort', r.default_sort);
    return c;
  });
}

export function listEntries(db: Db): (EntryInput & { id: number })[] {
  const rows = db.prepare('SELECT * FROM entries ORDER BY id').all() as Record<string, unknown>[];
  return rows.map((r) => {
    const e: EntryInput & { id: number } = {
      id: r.id as number,
      categoryId: r.category_id as string,
      title: r.title as string,
      start: readTime(r, 'start')!,
      importance: r.importance as number,
    };
    const end = readTime(r, 'end');
    if (end) e.end = end;
    setIf(e, 'originalTitle', r.original_title);
    setIf(e, 'description', r.description);
    setIf(e, 'curatorNote', r.curator_note);
    setIf(e, 'imageFile', r.image_file);
    setIf(e, 'thumbFile', r.thumb_file);
    setIf(e, 'imageSourceUrl', r.image_source_url);
    setIf(e, 'imageCredit', r.image_credit);
    setIf(e, 'source', r.source);
    setIf(e, 'externalId', r.external_id);
    setIf(e, 'sourceUrl', r.source_url);
    if (r.tags !== null) e.tags = JSON.parse(r.tags as string);
    if (r.extra !== null) e.extra = JSON.parse(r.extra as string);
    return e;
  });
}

export function listEpochs(db: Db): (EpochInput & { id: number })[] {
  const rows = db.prepare('SELECT * FROM epochs ORDER BY id').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as number,
    name: r.name as string,
    start: readTime(r, 'start')!,
    end: readTime(r, 'end')!,
    color: r.color as string,
    layer: r.layer as EpochLayer,
  }));
}

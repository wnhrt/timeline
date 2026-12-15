import type Database from 'better-sqlite3';
import { axisRange, entryRange, isValidTimePoint } from '@zeitlinie/core';
import type {
  AdminEntry, CategoryInput, EntryInput, EpochInput, EpochLayer, Precision, TimePoint,
} from '@zeitlinie/core';

export type { AdminEntry, CategoryInput, EntryInput, EpochInput, EpochLayer };

type Db = Database.Database;

export class ValidationError extends Error {
  field: string;
  constructor(field: string, message?: string) {
    super(message ?? `Ungültiger Wert: ${field}`);
    this.name = 'ValidationError';
    this.field = field;
  }
}

export class NotFoundError extends Error {
  constructor(message = 'Nicht gefunden') {
    super(message);
    this.name = 'NotFoundError';
  }
}

const CATEGORY_ID = /^[a-z0-9-]{1,32}$/;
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

function checkCategory(c: CategoryInput): void {
  if (typeof c.id !== 'string' || !CATEGORY_ID.test(c.id))
    throw new ValidationError('id', 'Kategorie-ID: 1–32 Zeichen aus a–z, 0–9 und Bindestrich');
  if (!c.name?.trim()) throw new ValidationError('name');
  if (typeof c.icon !== 'string') throw new ValidationError('icon');
  if (typeof c.source !== 'string') throw new ValidationError('source');
  checkColor(c.color);
  if (!Number.isInteger(c.lane)) throw new ValidationError('lane');
}

function categoryParams(c: CategoryInput) {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    icon: c.icon,
    lane: c.lane,
    source: c.source,
    fs: c.fieldsSchema === undefined ? null : JSON.stringify(c.fieldsSchema),
    ds: nn(c.defaultSort),
  };
}

/** Legt eine Kategorie nur neu an; eine vorhandene ID ist ein Validierungsfehler am Feld id. */
export function insertCategory(db: Db, c: CategoryInput): void {
  checkCategory(c);
  if (db.prepare('SELECT 1 FROM categories WHERE id = ?').get(c.id))
    throw new ValidationError('id', 'Kategorie-ID existiert bereits');
  db.prepare(
    `INSERT INTO categories (id, name, color, icon, lane, source, fields_schema, default_sort)
     VALUES (@id, @name, @color, @icon, @lane, @source, @fs, @ds)`,
  ).run(categoryParams(c));
}

export function upsertCategory(db: Db, c: CategoryInput): void {
  checkCategory(c);
  db.prepare(
    `INSERT INTO categories (id, name, color, icon, lane, source, fields_schema, default_sort)
     VALUES (@id, @name, @color, @icon, @lane, @source, @fs, @ds)
     ON CONFLICT(id) DO UPDATE SET name=@name, color=@color, icon=@icon, lane=@lane,
       source=@source, fields_schema=@fs, default_sort=@ds`,
  ).run(categoryParams(c));
}

const OPTIONAL_STRINGS = [
  'originalTitle', 'description', 'curatorNote', 'imageFile', 'thumbFile',
  'imageSourceUrl', 'imageCredit', 'source', 'externalId', 'sourceUrl',
] as const;

function checkOptionalTypes(e: EntryInput): void {
  const r = e as unknown as Record<string, unknown>;
  for (const f of OPTIONAL_STRINGS) {
    if (r[f] !== undefined && r[f] !== null && typeof r[f] !== 'string') throw new ValidationError(f);
  }
  if (r.tags !== undefined && !(Array.isArray(r.tags) && r.tags.every((t) => typeof t === 'string')))
    throw new ValidationError('tags');
  if (r.extra !== undefined && (typeof r.extra !== 'object' || r.extra === null || Array.isArray(r.extra)))
    throw new ValidationError('extra');
}

export function validateEntry(db: Db, e: EntryInput): void {
  if (typeof e.title !== 'string' || !e.title.trim()) throw new ValidationError('title');
  if (!Number.isInteger(e.importance) || e.importance < 1 || e.importance > 5)
    throw new ValidationError('importance');
  checkTime(e.start, 'start');
  if (e.end !== undefined) {
    checkTime(e.end, 'end');
    checkOrder(e.start, e.end);
  }
  checkOptionalTypes(e);
  const cat = db.prepare('SELECT 1 FROM categories WHERE id = ?').get(e.categoryId);
  if (!cat) throw new ValidationError('categoryId');
}

function entryValues(e: EntryInput): unknown[] {
  const [axisFrom, axisTo] = entryRange(e.start, e.end);
  return [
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
    axisFrom,
    axisTo,
  ];
}

function mapUnique<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if ((err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE')
      throw new ValidationError('externalId', 'Eintrag mit dieser Quelle und externen ID existiert bereits');
    throw err;
  }
}

export function insertEntry(db: Db, e: EntryInput): number {
  validateEntry(db, e);
  const now = new Date().toISOString();
  return mapUnique(() => {
    const info = db
      .prepare(
        `INSERT INTO entries (category_id, title, original_title,
           start_year, start_month, start_day, start_precision, start_approx,
           end_year, end_month, end_day, end_precision, end_approx,
           importance, description, curator_note, image_file, thumb_file,
           image_source_url, image_credit, source, external_id, source_url,
           tags, extra, axis_from, axis_to, created_at, updated_at)
         VALUES (?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?,?)`,
      )
      .run(...entryValues(e), now, now);
    return Number(info.lastInsertRowid);
  });
}

export function updateEntry(db: Db, id: number, e: EntryInput): void {
  validateEntry(db, e);
  const info = mapUnique(() =>
    db
      .prepare(
        `UPDATE entries SET category_id=?, title=?, original_title=?,
           start_year=?, start_month=?, start_day=?, start_precision=?, start_approx=?,
           end_year=?, end_month=?, end_day=?, end_precision=?, end_approx=?,
           importance=?, description=?, curator_note=?, image_file=?, thumb_file=?,
           image_source_url=?, image_credit=?, source=?, external_id=?, source_url=?,
           tags=?, extra=?, axis_from=?, axis_to=?, updated_at=?
         WHERE id=?`,
      )
      .run(...entryValues(e), new Date().toISOString(), id),
  );
  if (info.changes === 0) throw new NotFoundError();
}

export function deleteEntry(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM entries WHERE id = ?').run(id).changes > 0;
}

export function insertEntries(
  db: Db,
  list: EntryInput[],
): number[] | { errors: { index: number; field: string; message: string }[] } {
  const errors: { index: number; field: string; message: string }[] = [];
  const seen = new Set<string>();
  const existing = new Map<string, Map<string, number>>();
  list.forEach((e, index) => {
    try {
      validateEntry(db, e);
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      errors.push({ index, field: err.field, message: err.message });
      return;
    }
    if (e.source === undefined || e.externalId === undefined) return;
    const key = JSON.stringify([e.source, e.externalId]);
    if (!existing.has(e.source))
      existing.set(e.source, findBySource(db, e.source, list.map((x) => x.externalId).filter((x): x is string => x !== undefined)));
    if (seen.has(key) || existing.get(e.source)!.has(e.externalId))
      errors.push({
        index,
        field: 'externalId',
        message: 'Eintrag mit dieser Quelle und externen ID existiert bereits',
      });
    seen.add(key);
  });
  if (errors.length > 0) return { errors };
  return db.transaction(() => list.map((e) => insertEntry(db, e)))();
}

export function findBySource(db: Db, source: string, externalIds: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const stmt = db.prepare('SELECT id FROM entries WHERE source = ? AND external_id = ?');
  for (const x of new Set(externalIds)) {
    const r = stmt.get(source, x) as { id: number } | undefined;
    if (r) out.set(x, r.id);
  }
  return out;
}

function validateEpoch(e: EpochInput): void {
  if (typeof e.name !== 'string' || !e.name.trim()) throw new ValidationError('name');
  checkTime(e.start, 'start');
  checkTime(e.end, 'end');
  checkOrder(e.start, e.end);
  checkColor(e.color);
  if (!LAYERS.includes(e.layer)) throw new ValidationError('layer');
}

export function insertEpoch(db: Db, e: EpochInput): number {
  validateEpoch(e);
  const info = db
    .prepare(
      `INSERT INTO epochs (name, start_year, start_month, start_day, start_precision, start_approx,
         end_year, end_month, end_day, end_precision, end_approx, color, layer)
       VALUES (?, ?,?,?,?,?, ?,?,?,?,?, ?,?)`,
    )
    .run(e.name, ...timeCols(e.start), ...timeCols(e.end), e.color, e.layer);
  return Number(info.lastInsertRowid);
}

export function updateEpoch(db: Db, id: number, e: EpochInput): void {
  validateEpoch(e);
  const info = db
    .prepare(
      `UPDATE epochs SET name=?, start_year=?, start_month=?, start_day=?, start_precision=?, start_approx=?,
         end_year=?, end_month=?, end_day=?, end_precision=?, end_approx=?, color=?, layer=?
       WHERE id=?`,
    )
    .run(e.name, ...timeCols(e.start), ...timeCols(e.end), e.color, e.layer, id);
  if (info.changes === 0) throw new NotFoundError();
}

export function deleteEpoch(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM epochs WHERE id = ?').run(id).changes > 0;
}

export function deleteCategory(db: Db, id: string): void {
  const n = db.prepare('SELECT COUNT(*) AS n FROM entries WHERE category_id = ?').get(id) as { n: number };
  if (n.n > 0) throw new ValidationError('id', 'Kategorie enthält noch Einträge');
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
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

function rowToEntry(r: Record<string, unknown>): EntryInput & { id: number } {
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
}

function rowToAdmin(r: Record<string, unknown>): AdminEntry {
  return { ...rowToEntry(r), createdAt: r.created_at as string, updatedAt: r.updated_at as string };
}

export function listEntries(db: Db): (EntryInput & { id: number })[] {
  const rows = db.prepare('SELECT * FROM entries ORDER BY id').all() as Record<string, unknown>[];
  return rows.map(rowToEntry);
}

export function getEntry(db: Db, id: number): AdminEntry | undefined {
  const r = db.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? rowToAdmin(r) : undefined;
}

export function searchEntries(
  db: Db,
  q: { text?: string; from?: number; to?: number; categoryId?: string; limit?: number },
): AdminEntry[] {
  const where: string[] = [];
  const args: unknown[] = [];
  if (q.from !== undefined) { where.push('axis_to >= ?'); args.push(q.from); }
  if (q.to !== undefined) { where.push('axis_from <= ?'); args.push(q.to); }
  if (q.categoryId !== undefined) { where.push('category_id = ?'); args.push(q.categoryId); }
  if (q.text?.trim()) {
    const like = `%${q.text.trim().replace(/[\\%_]/g, '\\$&')}%`;
    where.push(`(title LIKE ? ESCAPE '\\' OR original_title LIKE ? ESCAPE '\\')`);
    args.push(like, like);
  }
  const limit = Math.min(Math.max(Math.trunc(q.limit ?? 100) || 100, 1), 500);
  const sql = `SELECT * FROM entries ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY axis_from, id LIMIT ?`;
  return (db.prepare(sql).all(...args, limit) as Record<string, unknown>[]).map(rowToAdmin);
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

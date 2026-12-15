import type Database from 'better-sqlite3';
import { Hono, type Context } from 'hono';
import type { AuthEnv } from './auth';
import type { Publisher } from './publisher';
import {
  NotFoundError, ValidationError,
  deleteCategory, deleteEntry, deleteEpoch, getEntry, insertEntries, insertEntry, insertEpoch,
  insertCategory, listCategories, listEpochs, searchEntries, updateEntry, updateEpoch, upsertCategory,
  type CategoryInput, type EntryInput, type EpochInput,
} from '../db/repo';

class BadRequest extends Error {}
class UnsupportedMedia extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

async function readJson(c: Context): Promise<unknown> {
  const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') throw new UnsupportedMedia();
  try {
    return await c.req.json();
  } catch {
    throw new BadRequest('Ungültiges JSON');
  }
}

async function readObject(c: Context): Promise<Record<string, unknown>> {
  const body = await readJson(c);
  if (!isObject(body)) throw new BadRequest('Der Rumpf muss ein JSON-Objekt sein');
  return body;
}

function idParam(c: Context): number {
  const raw = c.req.param('id') ?? '';
  if (!/^\d{1,15}$/.test(raw)) throw new NotFoundError();
  return Number(raw);
}

function numberQuery(c: Context, name: string): number | undefined {
  const raw = c.req.query(name);
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new BadRequest(`Ungültiger Wert: ${name}`);
  return n;
}

/** JSON-API der Verwaltung (Sitzung und Origin-Prüfung hängen davor, siehe createApp). */
export function adminApi(db: Database.Database, publisher: Publisher): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>();
  const changed = () => publisher.request();

  api.get('/me', (c) => {
    const { sub, email } = c.get('session');
    return c.json({ sub, ...(email !== undefined ? { email } : {}) });
  });
  api.get('/status', (c) => c.json(publisher.status()));

  api.get('/categories', (c) => c.json(listCategories(db)));
  api.post('/categories', async (c) => {
    const body = await readObject(c);
    insertCategory(db, body as unknown as CategoryInput);
    changed();
    return c.json({ ok: true });
  });
  api.put('/categories/:id', async (c) => {
    const body = await readObject(c);
    upsertCategory(db, { ...body, id: c.req.param('id') } as unknown as CategoryInput);
    changed();
    return c.json({ ok: true });
  });
  api.delete('/categories/:id', (c) => {
    deleteCategory(db, c.req.param('id'));
    changed();
    return c.json({ ok: true });
  });

  api.get('/entries', (c) => {
    const q: Parameters<typeof searchEntries>[1] = {};
    const text = c.req.query('text');
    const category = c.req.query('category');
    const from = numberQuery(c, 'from');
    const to = numberQuery(c, 'to');
    const limit = numberQuery(c, 'limit');
    if (text) q.text = text;
    if (category) q.categoryId = category;
    if (from !== undefined) q.from = from;
    if (to !== undefined) q.to = to;
    if (limit !== undefined) q.limit = limit;
    return c.json(searchEntries(db, q));
  });
  api.post('/entries/batch', async (c) => {
    const body = await readObject(c);
    const list = body.entries;
    if (!Array.isArray(list) || !list.every(isObject)) {
      throw new BadRequest('entries muss eine Liste von Objekten sein');
    }
    const result = insertEntries(db, list as unknown as EntryInput[]);
    if ('errors' in result) return c.json({ errors: result.errors }, 422);
    changed();
    return c.json({ ids: result });
  });
  api.get('/entries/:id', (c) => {
    const e = getEntry(db, idParam(c));
    if (!e) throw new NotFoundError();
    return c.json(e);
  });
  api.post('/entries', async (c) => {
    const id = insertEntry(db, (await readObject(c)) as unknown as EntryInput);
    changed();
    return c.json({ id });
  });
  api.put('/entries/:id', async (c) => {
    const id = idParam(c);
    updateEntry(db, id, (await readObject(c)) as unknown as EntryInput);
    changed();
    return c.json({ ok: true });
  });
  api.delete('/entries/:id', (c) => {
    if (!deleteEntry(db, idParam(c))) throw new NotFoundError();
    changed();
    return c.json({ ok: true });
  });

  api.get('/epochs', (c) => c.json(listEpochs(db)));
  api.post('/epochs', async (c) => {
    const id = insertEpoch(db, (await readObject(c)) as unknown as EpochInput);
    changed();
    return c.json({ id });
  });
  api.put('/epochs/:id', async (c) => {
    const id = idParam(c);
    updateEpoch(db, id, (await readObject(c)) as unknown as EpochInput);
    changed();
    return c.json({ ok: true });
  });
  api.delete('/epochs/:id', (c) => {
    if (!deleteEpoch(db, idParam(c))) throw new NotFoundError();
    changed();
    return c.json({ ok: true });
  });

  api.notFound((c) => c.json({ error: 'not_found' }, 404));
  api.onError((err, c) => {
    if (err instanceof ValidationError) {
      return c.json({ error: 'validation', field: err.field, message: err.message }, 422);
    }
    if (err instanceof NotFoundError) return c.json({ error: 'not_found', message: err.message }, 404);
    if (err instanceof UnsupportedMedia) {
      return c.json({ error: 'unsupported_media_type', message: 'Nur application/json wird angenommen' }, 415);
    }
    if (err instanceof BadRequest) return c.json({ error: 'bad_request', message: err.message }, 400);
    const what = err instanceof Error ? `${err.name}: ${err.message}` : 'unbekannter Fehler';
    console.error(`API-Fehler bei ${c.req.method} ${c.req.path}: ${what}`);
    return c.json({ error: 'internal' }, 500);
  });
  return api;
}

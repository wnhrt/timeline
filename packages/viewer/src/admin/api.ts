import type { AdminEntry, CategoryInput, EntryInput, EpochInput } from '@zeitlinie/core';

export interface BatchError {
  index: number;
  field: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  field?: string;
  errors?: BatchError[];
  constructor(status: number, message: string, extra: { field?: string; errors?: BatchError[] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    if (extra.field !== undefined) this.field = extra.field;
    if (extra.errors !== undefined) this.errors = extra.errors;
  }
}

export interface AdminStatus {
  lastRunAt?: string;
  lastError?: string;
  pending: boolean;
}

export interface EntryQuery {
  text?: string;
  from?: number;
  to?: number;
  category?: string;
  limit?: number;
}

export interface ApiEpoch extends EpochInput {
  id: number;
}

const BASE = '/admin/api';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(BASE + path, init);
  } catch {
    throw new ApiError(0, 'Der Server ist nicht erreichbar.');
  }
  if (res.status === 401) {
    location.assign('/admin/login?return=/admin/');
    throw new ApiError(401, 'Die Sitzung ist abgelaufen.');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // kein JSON im Rumpf
  }
  if (!res.ok) {
    const d = (data ?? {}) as { message?: unknown; field?: unknown; errors?: unknown };
    const message = typeof d.message === 'string' && d.message ? d.message : `Fehler ${res.status}`;
    throw new ApiError(res.status, message, {
      ...(typeof d.field === 'string' ? { field: d.field } : {}),
      ...(Array.isArray(d.errors) ? { errors: d.errors as BatchError[] } : {}),
    });
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  me: () => call<{ sub: string; email?: string }>('GET', '/me'),
  status: () => call<AdminStatus>('GET', '/status'),

  categories: () => call<(CategoryInput & Record<string, unknown>)[]>('GET', '/categories'),
  /** Nur anlegen: eine vorhandene ID ergibt 422 am Feld id, statt die Kategorie zu überschreiben. */
  createCategory: (c: CategoryInput) => call<{ ok: true }>('POST', '/categories', c),
  putCategory: (c: CategoryInput) => call<{ ok: true }>('PUT', `/categories/${enc(c.id)}`, c),
  deleteCategory: (id: string) => call<{ ok: true }>('DELETE', `/categories/${enc(id)}`),

  searchEntries: (q: EntryQuery = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    const s = p.toString();
    return call<AdminEntry[]>('GET', `/entries${s ? `?${s}` : ''}`);
  },
  getEntry: (id: number) => call<AdminEntry>('GET', `/entries/${id}`),
  createEntry: (e: EntryInput) => call<{ id: number }>('POST', '/entries', e),
  updateEntry: (id: number, e: EntryInput) => call<{ ok: true }>('PUT', `/entries/${id}`, e),
  deleteEntry: (id: number) => call<{ ok: true }>('DELETE', `/entries/${id}`),
  createEntries: (entries: EntryInput[]) => call<{ ids: number[] }>('POST', '/entries/batch', { entries }),

  epochs: () => call<ApiEpoch[]>('GET', '/epochs'),
  createEpoch: (e: EpochInput) => call<{ id: number }>('POST', '/epochs', e),
  updateEpoch: (id: number, e: EpochInput) => call<{ ok: true }>('PUT', `/epochs/${id}`, e),
  deleteEpoch: (id: number) => call<{ ok: true }>('DELETE', `/epochs/${id}`),
};

import { describe, it, expect, beforeEach } from 'vitest';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import { openDb } from '../src/db/open';
import {
  ValidationError, upsertCategory, insertEntry, insertEpoch,
  listCategories, listEntries, listEpochs, type EntryInput,
} from '../src/db/repo';

const cat = { id: 'film', name: 'Filme', color: '#aa00ff', icon: 'film', lane: 1, source: 'tmdb' };
const base: EntryInput = {
  categoryId: 'film', title: 'Urknall', importance: 5,
  start: { year: BIG_BANG_YEAR, precision: 'milliarde', approx: true },
};

let db: ReturnType<typeof openDb>;
beforeEach(() => { db = openDb(':memory:'); upsertCategory(db, cat); });

function fieldOf(fn: () => unknown): string | undefined {
  try { fn(); } catch (e) { if (e instanceof ValidationError) return e.field; throw e; }
  return undefined;
}

describe('repo', () => {
  it('round-trips an entry incl. big-bang year, tags, extra', () => {
    const id = insertEntry(db, {
      ...base, tags: ['a', 'b'], extra: { n: 1 }, curatorNote: 'geheim',
      end: { year: 2000, month: 5, day: 3, precision: 'tag' },
    });
    const [e] = listEntries(db);
    expect(e).toEqual({ ...base, id, tags: ['a', 'b'], extra: { n: 1 }, curatorNote: 'geheim',
      end: { year: 2000, month: 5, day: 3, precision: 'tag' } });
    expect(e!.start.year).toBe(BIG_BANG_YEAR);
  });

  it('returns absent optionals as undefined', () => {
    insertEntry(db, { ...base, start: { year: 1980, precision: 'jahr' } });
    const e = listEntries(db)[0]!;
    expect(Object.keys(e).sort()).toEqual(['categoryId', 'id', 'importance', 'start', 'title']);
    expect(e.start).toEqual({ year: 1980, precision: 'jahr' });
  });

  it('validates fields', () => {
    expect(fieldOf(() => insertEntry(db, { ...base, importance: 0 }))).toBe('importance');
    expect(fieldOf(() => insertEntry(db, { ...base, importance: 6 }))).toBe('importance');
    expect(fieldOf(() => insertEntry(db, { ...base, start: { year: 1.5, precision: 'jahr' } }))).toBe('start');
    expect(fieldOf(() => insertEntry(db, {
      ...base, start: { year: 2000, precision: 'jahr' }, end: { year: 1999, precision: 'jahr' },
    }))).toBe('end');
    expect(fieldOf(() => insertEntry(db, { ...base, categoryId: 'nix' }))).toBe('categoryId');
    expect(fieldOf(() => insertEntry(db, { ...base, title: '  ' }))).toBe('title');
  });

  it('maps duplicate (source, externalId) to ValidationError', () => {
    insertEntry(db, { ...base, source: 'tmdb', externalId: '1' });
    expect(fieldOf(() => insertEntry(db, { ...base, source: 'tmdb', externalId: '1' }))).toBe('externalId');
  });

  it('upserts categories and validates color/lane', () => {
    upsertCategory(db, { ...cat, name: 'Kino', fieldsSchema: { x: 1 }, defaultSort: 'votes' });
    expect(listCategories(db)).toEqual([{ ...cat, name: 'Kino', fieldsSchema: { x: 1 }, defaultSort: 'votes' }]);
    expect(fieldOf(() => upsertCategory(db, { ...cat, color: 'red' }))).toBe('color');
    expect(fieldOf(() => upsertCategory(db, { ...cat, lane: 1.5 }))).toBe('lane');
  });

  it('inserts and lists epochs with validation', () => {
    const ep = {
      name: 'Jura', start: { year: -201_000_000, precision: 'million' as const },
      end: { year: -145_000_000, precision: 'million' as const }, color: '#112233', layer: 'geologisch' as const,
    };
    const id = insertEpoch(db, ep);
    expect(listEpochs(db)).toEqual([{ ...ep, id }]);
    expect(fieldOf(() => insertEpoch(db, { ...ep, end: ep.start, start: ep.end }))).toBe('end');
    expect(fieldOf(() => insertEpoch(db, { ...ep, layer: 'x' as never }))).toBe('layer');
    expect(fieldOf(() => insertEpoch(db, { ...ep, start: { year: 0.5, precision: 'jahr' } }))).toBe('start');
  });

  it('allows several manual entries without source/externalId', () => {
    insertEntry(db, base);
    insertEntry(db, base);
    expect(listEntries(db)).toHaveLength(2);
  });

  it('validates epoch color and category icon', () => {
    const ep = { name: 'X', start: { year: 1, precision: 'jahr' as const }, end: { year: 2, precision: 'jahr' as const },
      color: 'rot', layer: 'kosmisch' as const };
    expect(fieldOf(() => insertEpoch(db, ep))).toBe('color');
    expect(fieldOf(() => upsertCategory(db, { ...cat, icon: undefined as never }))).toBe('icon');
  });
});

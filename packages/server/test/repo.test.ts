import { describe, it, expect, beforeEach } from 'vitest';
import { BIG_BANG_YEAR } from '@zeitlinie/core';
import { openDb } from '../src/db/open';
import {
  ValidationError, upsertCategory, insertEntry, insertEpoch,
  listCategories, listEntries, listEpochs, type EntryInput,
  NotFoundError, getEntry, updateEntry, searchEntries, findBySource, deleteEntry,
  insertEntries, deleteCategory, updateEpoch, deleteEpoch, insertCategory,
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

describe('Verwaltung', () => {
  const y = (year: number) => ({ year, precision: 'jahr' as const });
  const mk = (over: Partial<EntryInput> = {}): EntryInput => ({
    categoryId: 'film', title: 'Blade Runner', importance: 3, start: y(1982), ...over,
  });

  it('updateEntry ersetzt Felder, behält created_at, wirft NotFoundError', () => {
    const id = insertEntry(db, mk());
    const before = getEntry(db, id)!;
    updateEntry(db, id, mk({ title: 'Neu', start: y(1990) }));
    const after = getEntry(db, id)!;
    expect(after.title).toBe('Neu');
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.updatedAt >= before.updatedAt).toBe(true);
    expect(() => updateEntry(db, 9999, mk())).toThrow(NotFoundError);
  });

  it('searchEntries: Achsenbereich', () => {
    insertEntry(db, mk({ title: 'A', start: y(1986) }));
    insertEntry(db, mk({ title: 'B', start: y(1970), end: y(1985) }));
    insertEntry(db, mk({ title: 'C', start: y(1995) }));
    const r = searchEntries(db, { from: 1980, to: 1990 }).map((e) => e.title);
    expect(r.sort()).toEqual(['A', 'B']);
  });

  it('searchEntries: Text, Kategorie, Limit', () => {
    insertEntry(db, mk());
    insertEntry(db, mk({ title: 'Anderes', originalTitle: 'Other' }));
    expect(searchEntries(db, { text: 'blade' }).map((e) => e.title)).toEqual(['Blade Runner']);
    expect(searchEntries(db, { text: 'other' })).toHaveLength(1);
    expect(searchEntries(db, { categoryId: 'xx' })).toHaveLength(0);
    expect(searchEntries(db, { limit: 1 })).toHaveLength(1);
  });

  it('findBySource bildet externe ID auf Eintrags-ID ab', () => {
    const id = insertEntry(db, mk({ source: 'tmdb', externalId: '78' }));
    const m = findBySource(db, 'tmdb', ['78', '79']);
    expect(m.get('78')).toBe(id);
    expect(m.has('79')).toBe(false);
  });

  it('deleteEntry', () => {
    const id = insertEntry(db, mk());
    expect(deleteEntry(db, id)).toBe(true);
    expect(deleteEntry(db, id)).toBe(false);
  });

  it('insertEntries: ungültige Zeile -> nichts gespeichert', () => {
    const r = insertEntries(db, [mk(), mk({ importance: 9 }), mk()]);
    expect(r).toMatchObject({ errors: [{ index: 1, field: 'importance' }] });
    expect(listEntries(db)).toHaveLength(0);
  });

  it('insertEntries: Dublette im Batch', () => {
    const r = insertEntries(db, [
      mk({ source: 'tmdb', externalId: '78' }), mk({ source: 'tmdb', externalId: '78' }),
    ]);
    expect(r).toMatchObject({ errors: [{ index: 1, field: 'externalId' }] });
    expect(listEntries(db)).toHaveLength(0);
  });

  it('insertEntries: Dublette zu vorhandenem Eintrag', () => {
    insertEntry(db, mk({ source: 'tmdb', externalId: '78' }));
    const r = insertEntries(db, [mk({ source: 'tmdb', externalId: '78' })]);
    expect(r).toMatchObject({ errors: [{ index: 0, field: 'externalId' }] });
  });

  it('insertEntries: speichert alles', () => {
    const r = insertEntries(db, [mk(), mk({ title: 'Zwei' })]);
    expect(Array.isArray(r) && r).toHaveLength(2);
    expect(listEntries(db)).toHaveLength(2);
  });

  it('deleteCategory', () => {
    insertEntry(db, mk());
    expect(fieldOf(() => deleteCategory(db, 'film'))).toBe('id');
    upsertCategory(db, { ...cat, id: 'leer' });
    deleteCategory(db, 'leer');
    expect(listCategories(db).map((c) => c.id)).toEqual(['film']);
  });

  it('upsertCategory prüft das ID-Muster', () => {
    expect(fieldOf(() => upsertCategory(db, { ...cat, id: 'Filme!' }))).toBe('id');
  });

  it('updateEpoch / deleteEpoch', () => {
    const ep = { name: 'E', start: y(1900), end: y(1950), color: '#112233', layer: 'menschheit' as const };
    const id = insertEpoch(db, ep);
    updateEpoch(db, id, { ...ep, name: 'F' });
    expect(listEpochs(db)[0]!.name).toBe('F');
    expect(() => updateEpoch(db, 999, ep)).toThrow(NotFoundError);
    expect(deleteEpoch(db, id)).toBe(true);
    expect(deleteEpoch(db, id)).toBe(false);
  });
});

describe('insertCategory', () => {
  it('legt neu an und lehnt eine vorhandene ID ab, ohne sie zu verändern', () => {
    insertCategory(db, { ...cat, id: 'musik', name: 'Musik' });
    expect(listCategories(db).map((c) => c.id)).toContain('musik');
    try {
      insertCategory(db, { ...cat, name: 'Überschrieben' });
      throw new Error('kein Fehler');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).field).toBe('id');
      expect((e as ValidationError).message).toBe('Kategorie-ID existiert bereits');
    }
    expect(listCategories(db).find((c) => c.id === 'film')?.name).toBe('Filme');
  });

  it('prüft die Felder wie upsertCategory', () => {
    expect(fieldOf(() => insertCategory(db, { ...cat, id: 'neu', color: 'red' }))).toBe('color');
  });
});

describe('validateEntry: Typen optionaler Felder', () => {
  const strings = [
    'originalTitle', 'description', 'curatorNote', 'imageFile', 'thumbFile',
    'imageSourceUrl', 'imageCredit', 'source', 'externalId', 'sourceUrl',
  ];
  for (const f of strings) {
    it(`${f} muss ein String sein`, () => {
      expect(fieldOf(() => insertEntry(db, { ...base, [f]: 5 } as unknown as EntryInput))).toBe(f);
      expect(fieldOf(() => insertEntry(db, { ...base, [f]: { a: 1 } } as unknown as EntryInput))).toBe(f);
    });
  }

  it('tags: Liste von Strings', () => {
    expect(fieldOf(() => insertEntry(db, { ...base, tags: 'a' } as unknown as EntryInput))).toBe('tags');
    expect(fieldOf(() => insertEntry(db, { ...base, tags: ['a', 1] } as unknown as EntryInput))).toBe('tags');
    expect(fieldOf(() => insertEntry(db, { ...base, tags: ['a', 'b'] }))).toBeUndefined();
  });

  it('extra: einfaches Objekt', () => {
    for (const bad of ['x', 5, [1], true]) {
      expect(fieldOf(() => insertEntry(db, { ...base, extra: bad } as unknown as EntryInput))).toBe('extra');
    }
    expect(fieldOf(() => insertEntry(db, { ...base, extra: { a: 1 } }))).toBeUndefined();
  });

  it('gilt auch beim Ändern', () => {
    const id = insertEntry(db, base);
    expect(fieldOf(() => updateEntry(db, id, { ...base, description: 7 } as unknown as EntryInput))).toBe('description');
  });
});

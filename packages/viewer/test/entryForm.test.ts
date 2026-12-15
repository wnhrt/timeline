import { describe, expect, it } from 'vitest';
import type { AdminEntry } from '@zeitlinie/core';
import { draftToEntry, entryToDraft, type EntryDraft } from '../src/admin/entryForm';

const base: EntryDraft = {
  categoryId: 'ereignis', title: 'Mondlandung', originalTitle: '', start: '1969', startApprox: false,
  end: '', endApprox: false, importance: 3, description: '', curatorNote: '', tags: '', sourceUrl: '',
};

describe('draftToEntry', () => {
  it('meldet leeren Titel am Feld title', () => {
    const r = draftToEntry({ ...base, title: '  ' });
    expect('errors' in r && r.errors.title).toBeTruthy();
  });
  it('meldet Ende vor Start am Feld end', () => {
    const r = draftToEntry({ ...base, start: '1969', end: '1950' });
    expect('errors' in r && r.errors.end).toBeTruthy();
  });
  it('meldet unlesbaren Start am Feld start', () => {
    const r = draftToEntry({ ...base, start: '32.13.1980' });
    expect('errors' in r && r.errors.start).toBeTruthy();
  });
  it('zerlegt Schlagwörter', () => {
    const r = draftToEntry({ ...base, tags: ' a, b ,,c' });
    expect('entry' in r && r.entry.tags).toEqual(['a', 'b', 'c']);
  });
  it('lässt leere optionale Felder weg', () => {
    const r = draftToEntry(base);
    expect('entry' in r && r.entry).toEqual({
      categoryId: 'ereignis', title: 'Mondlandung', start: { year: 1969, precision: 'jahr' }, importance: 3,
    });
  });
  it('liest 1986 als Jahr', () => {
    const r = draftToEntry({ ...base, start: '1986' });
    expect('entry' in r && r.entry.start).toEqual({ year: 1986, precision: 'jahr' });
  });
});

describe('entryToDraft', () => {
  it('ist die Umkehrung für einen vollständigen Entwurf', () => {
    const full: EntryDraft = {
      categoryId: 'ereignis', title: 'Titel', originalTitle: 'Original', start: '14. März 1986', startApprox: true,
      end: '1990', endApprox: false, importance: 4, description: 'Text', curatorNote: 'Notiz', tags: 'a, b',
      sourceUrl: 'https://example.org/x', source: 'wikidata', externalId: 'Q1',
    };
    const r = draftToEntry(full);
    if (!('entry' in r)) throw new Error(JSON.stringify(r.errors));
    const admin: AdminEntry = { ...r.entry, id: 7, createdAt: 'a', updatedAt: 'b' };
    expect(entryToDraft(admin)).toEqual(full);
  });
});

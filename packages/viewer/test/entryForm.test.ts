import { describe, expect, it } from 'vitest';
import type { AdminEntry, TimePoint } from '@zeitlinie/core';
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
    const { original, ...rest } = entryToDraft(admin);
    expect(rest).toEqual(full);
    expect(original?.start).toEqual(r.entry.start);
  });
});

describe('Zeitfelder bleiben unverändert', () => {
  const cases: [string, TimePoint][] = [
    ['BC', { year: -43, precision: 'jahr' }],
    ['Jahrzehnt', { year: 1985, precision: 'jahrzehnt' }],
    ['Jahrhundert', { year: 1850, precision: 'jahrhundert' }],
    ['Jahrtausend', { year: 1500, precision: 'jahrtausend' }],
    ['Million', { year: 2000 - 66_000_000, precision: 'million' }],
    ['Milliarde', { year: 2000 - 4_000_000_000, precision: 'milliarde' }],
    ['Jahrzehnt 5', { year: 5, precision: 'jahrzehnt' }],
    ['ca. Tag', { year: 1986, month: 3, day: 14, precision: 'tag', approx: true }],
  ];
  const entry = (tp: TimePoint, end?: TimePoint): AdminEntry => ({
    id: 1, createdAt: 'a', updatedAt: 'b', categoryId: 'x', title: 'T', start: tp, importance: 3, ...(end ? { end } : {}),
  });
  for (const [name, tp] of cases) {
    it(`${name}: unberührt bleibt der gespeicherte Wert`, () => {
      const r = draftToEntry(entryToDraft(entry(tp, tp)));
      expect('entry' in r && r.entry.start).toEqual(tp);
      expect('entry' in r && r.entry.end).toEqual(tp);
    });
    if (name !== 'Jahrzehnt 5') {
      it(`${name}: auch ohne Original liest sich der Text gleich zurück`, () => {
        const { original: _o, ...d } = entryToDraft(entry(tp));
        const r = draftToEntry(d);
        expect('entry' in r && r.entry.start).toEqual(tp);
      });
    }
  }
  it('geänderter Text wird neu gelesen', () => {
    const d = entryToDraft(entry({ year: 5, precision: 'jahrzehnt' }));
    const r = draftToEntry({ ...d, start: '1986' });
    expect('entry' in r && r.entry.start).toEqual({ year: 1986, precision: 'jahr' });
  });
  it('geändertes Kästchen wird neu gelesen', () => {
    const d = entryToDraft(entry({ year: 1986, precision: 'jahr' }));
    const r = draftToEntry({ ...d, startApprox: true });
    expect('entry' in r && r.entry.start.approx).toBe(true);
  });
});

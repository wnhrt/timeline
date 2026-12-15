import { describe, expect, it } from 'vitest';
import { isEmptyDraft, mapBatchErrors, prepareBatch } from '../src/admin/batchTable';
import { newDraft } from '../src/admin/entryForm';

describe('mapBatchErrors', () => {
  it('ordnet Fehler Zeile und Feld zu', () => {
    const m = mapBatchErrors(
      [
        { index: 1, field: 'importance', message: 'x' },
        { index: 1, field: 'title', message: 'y' },
      ],
      3,
    );
    expect(m.get(1)).toEqual({ importance: 'x', title: 'y' });
    expect(m.has(0)).toBe(false);
    expect(m.has(2)).toBe(false);
  });
  it('ignoriert Indizes außerhalb der Tabelle', () => {
    expect(mapBatchErrors([{ index: 5, field: 'title', message: 'x' }], 3).size).toBe(0);
  });
});

describe('prepareBatch', () => {
  const row = (title: string, start: string) => ({ ...newDraft('ereignis'), title, start });
  it('erkennt leere Zeilen', () => {
    expect(isEmptyDraft(row('', ' '))).toBe(true);
    expect(isEmptyDraft(row('A', ''))).toBe(false);
  });
  it('überspringt leere Zeilen und merkt sich die sichtbare Zeile', () => {
    const p = prepareBatch([row('', ''), row('A', '1900'), row('', ''), row('B', '1950')]);
    expect(p.entries.map((e) => e.title)).toEqual(['A', 'B']);
    expect(p.rows).toEqual([1, 3]);
    expect(p.errors.size).toBe(0);
  });
  it('sammelt Zeilenfehler an der sichtbaren Zeile', () => {
    const p = prepareBatch([row('', ''), row('', '1900'), row('B', 'quatsch')]);
    expect(p.errors.get(1)?.title).toBeTruthy();
    expect(p.errors.get(2)?.start).toBeTruthy();
    expect(p.errors.has(0)).toBe(false);
  });
  it('übersetzt Server-Indizes auf sichtbare Zeilen', () => {
    const p = prepareBatch([row('', ''), row('A', '1900'), row('B', '1950')]);
    const m = mapBatchErrors([{ index: 1, field: 'title', message: 'Dublette' }], 3, p.rows);
    expect(m.get(2)).toEqual({ title: 'Dublette' });
    expect(m.has(1)).toBe(false);
  });
});

describe('categoryIdError', () => {
  it('akzeptiert und verwirft IDs nach dem Muster', async () => {
    const { categoryIdError } = await import('../src/admin/manage');
    expect(categoryIdError('ereignis-2')).toBeNull();
    expect(categoryIdError('Gross')).toBeTruthy();
    expect(categoryIdError('')).toBeTruthy();
    expect(categoryIdError('a'.repeat(33))).toBeTruthy();
  });
});

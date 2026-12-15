import { describe, expect, it } from 'vitest';
import { readTime } from '../src/admin/timeField';

describe('readTime', () => {
  it('liest 1986 als Jahr mit Genauigkeit jahr', () => {
    const r = readTime('1986', false);
    expect('tp' in r && r.tp).toEqual({ year: 1986, precision: 'jahr' });
    expect('label' in r && r.label).toBe('1986');
  });
  it('liest 1980er als Jahrzehnt', () => {
    const r = readTime('1980er', false);
    expect('tp' in r && r.tp.precision).toBe('jahrzehnt');
  });
  it('meldet einen Fehler bei 32.13.1980', () => {
    const r = readTime('32.13.1980', false);
    expect('error' in r && r.error.length > 0).toBe(true);
  });
  it('meldet einen Fehler bei leerer Eingabe', () => {
    expect('error' in readTime('  ', false)).toBe(true);
  });
  it('setzt approx aus dem Kästchen', () => {
    const r = readTime('vor 66 Mio. Jahren', true);
    expect('tp' in r && r.tp.approx).toBe(true);
    expect('label' in r && r.label.startsWith('ca. ')).toBe(true);
  });
  it('behält approx aus der Eingabe auch ohne Kästchen', () => {
    const r = readTime('ca. 1986', false);
    expect('tp' in r && r.tp.approx).toBe(true);
  });
});

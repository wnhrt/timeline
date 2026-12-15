import { describe, expect, it } from 'vitest';
import { decodeState, encodeState } from '../src/urlState';

describe('urlState', () => {
  it('Rundlauf', () => {
    for (const s of [
      { center: 1980.5, span: 50, hidden: [] },
      { center: -66e6, span: 1e8, hidden: ['film', 'a b', 'ä,ö'] },
      { center: 0.019178082, span: 0.019164956, hidden: [] },
      { center: -13797998000, span: 27600000000, hidden: ['x'] },
    ]) {
      expect(decodeState(encodeState(s))).toEqual(s);
    }
  });

  it('Rundlauf exakt: tiefe Zeit auf Tagesebene und krumme Werte', () => {
    for (const s of [
      { center: 2000 - 66e6 + 0.123456789012, span: 7 / 365.25, hidden: [] },
      { center: -13799998000.000977, span: 0.0191649555099247, hidden: [] },
      { center: 1980.4567123456789, span: 1 / 3, hidden: [] },
      { center: 1e-7, span: 3e-7, hidden: [] },
    ]) {
      const d = decodeState(encodeState(s));
      expect(d.center).toBe(s.center);
      expect(d.span).toBe(s.span);
    }
  });

  it('lässt x ohne ausgeblendete Kategorien weg', () => {
    expect(encodeState({ center: 1980, span: 50, hidden: [] })).toBe('#t=1980&s=50');
    expect(encodeState({ center: 1980, span: 50, hidden: ['a', 'b'] })).toBe('#t=1980&s=50&x=a,b');
  });

  it('ignoriert ungültige Zahlen und unbekannte Schlüssel', () => {
    expect(decodeState('#t=abc')).toEqual({});
    expect(decodeState('')).toEqual({});
    expect(decodeState('#t=&s=Infinity')).toEqual({});
    expect(decodeState('#foo=1&t=5&bar')).toEqual({ center: 5 });
    expect(decodeState('t=5&s=2')).toEqual({ center: 5, span: 2, hidden: [] });
  });

  it('kaputte Prozentkodierung wirft nicht', () => {
    expect(decodeState('#x=%E0%A4%A,ok')).toEqual({ hidden: ['ok'] });
  });
});

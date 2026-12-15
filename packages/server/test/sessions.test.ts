import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/open';
import { createSessionStore } from '../src/admin/sessions';

const H = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 15, 10, 0, 0);

function setup() {
  const db = openDb(':memory:');
  let t = T0;
  const store = createSessionStore(db, () => t);
  return { db, store, advance: (ms: number) => { t += ms; } };
}

describe('createSessionStore', () => {
  it('legt eine Sitzung an und liest sie über den Cookie-Wert', () => {
    const { store } = setup();
    const value = store.create({ sub: 's1', email: 'a@b.de', idToken: 'tok' });
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(store.get(value)).toEqual({
      sub: 's1',
      email: 'a@b.de',
      emailVerified: false,
      idToken: 'tok',
      expiresAt: new Date(T0 + 12 * H).toISOString(),
    });
  });

  it('speichert email_verified', () => {
    const { store } = setup();
    const v = store.create({ sub: 's1', email: 'a@b.de', emailVerified: true, idToken: 'tok' });
    expect(store.get(v)?.emailVerified).toBe(true);
  });

  it('erzeugt jedes Mal einen anderen Wert', () => {
    const { store } = setup();
    expect(store.create({ sub: 's', idToken: 't' })).not.toBe(store.create({ sub: 's', idToken: 't' }));
  });

  it('liefert ohne E-Mail kein email-Feld', () => {
    const { store } = setup();
    const s = store.get(store.create({ sub: 's1', idToken: 'tok' }));
    expect(s).toBeDefined();
    expect(s).not.toHaveProperty('email');
  });

  it('läuft nach 12 Stunden ab, ohne Verlängerung', () => {
    const { store, advance } = setup();
    const value = store.create({ sub: 's1', idToken: 'tok' });
    advance(12 * H - 1000);
    expect(store.get(value)).toBeDefined();
    advance(2000);
    expect(store.get(value)).toBeUndefined();
  });

  it('kennt unbekannte und verfälschte Werte nicht', () => {
    const { store } = setup();
    const value = store.create({ sub: 's1', idToken: 'tok' });
    const flipped = (value[0] === 'A' ? 'B' : 'A') + value.slice(1);
    expect(store.get(flipped)).toBeUndefined();
    expect(store.get('x'.repeat(43))).toBeUndefined();
    expect(store.get('')).toBeUndefined();
    expect(store.get(value + 'x')).toBeUndefined();
  });

  it('speichert nicht den Cookie-Wert selbst', () => {
    const { db, store } = setup();
    const value = store.create({ sub: 's1', idToken: 'tok' });
    const rows = db.prepare('SELECT * FROM sessions').all();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(value);
  });

  it('löscht eine Sitzung', () => {
    const { store } = setup();
    const value = store.create({ sub: 's1', idToken: 'tok' });
    store.delete(value);
    expect(store.get(value)).toBeUndefined();
  });

  it('räumt abgelaufene Sitzungen weg', () => {
    const { db, store, advance } = setup();
    store.create({ sub: 'alt', idToken: 'tok' });
    advance(6 * H);
    const neu = store.create({ sub: 'neu', idToken: 'tok' });
    advance(6 * H + 1000);
    store.purgeExpired();
    const subs = db.prepare('SELECT sub FROM sessions').all() as { sub: string }[];
    expect(subs.map((r) => r.sub)).toEqual(['neu']);
    expect(store.get(neu)).toBeDefined();
  });
});

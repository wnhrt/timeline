import type Database from 'better-sqlite3';
import { createHash, randomBytes } from 'node:crypto';

/** Feste Laufzeit einer Sitzung, ohne Verlängerung. */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface Session {
  sub: string;
  email?: string;
  emailVerified: boolean;
  idToken: string;
  expiresAt: string;
}

export interface SessionStore {
  /** Legt eine Sitzung an und liefert den Cookie-Wert (32 Zufallsbytes, base64url). */
  create(claims: { sub: string; email?: string; emailVerified?: boolean; idToken: string }): string;
  get(cookieValue: string): Session | undefined;
  delete(cookieValue: string): void;
  purgeExpired(): void;
}

const COOKIE_VALUE = /^[A-Za-z0-9_-]{43}$/;

function hash(cookieValue: string): string {
  return createHash('sha256').update(cookieValue).digest('hex');
}

interface Row {
  sub: string;
  email: string | null;
  email_verified: number;
  id_token: string;
  expires_at: string;
}

/** Sitzungen in SQLite; gespeichert wird nur der SHA-256 des Cookie-Werts. */
export function createSessionStore(db: Database.Database, now: () => number = Date.now): SessionStore {
  const iso = (ms: number) => new Date(ms).toISOString();
  const insert = db.prepare(
    'INSERT INTO sessions (id_hash, sub, email, email_verified, id_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const select = db.prepare(
    'SELECT sub, email, email_verified, id_token, expires_at FROM sessions WHERE id_hash = ? AND expires_at > ?',
  );
  const remove = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  const purge = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  return {
    create({ sub, email, emailVerified, idToken }) {
      const value = randomBytes(32).toString('base64url');
      const t = now();
      insert.run(hash(value), sub, email ?? null, emailVerified === true ? 1 : 0, idToken, iso(t), iso(t + SESSION_TTL_MS));
      return value;
    },
    get(cookieValue) {
      if (!COOKIE_VALUE.test(cookieValue)) return undefined;
      const row = select.get(hash(cookieValue), iso(now())) as Row | undefined;
      if (!row) return undefined;
      const s: Session = { sub: row.sub, emailVerified: row.email_verified === 1, idToken: row.id_token, expiresAt: row.expires_at };
      if (row.email !== null) s.email = row.email;
      return s;
    },
    delete(cookieValue) {
      if (COOKIE_VALUE.test(cookieValue)) remove.run(hash(cookieValue));
    },
    purgeExpired() {
      purge.run(iso(now()));
    },
  };
}

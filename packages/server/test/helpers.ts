import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AdminConfig } from '../src/admin/config';
import { createApp } from '../src/admin/app';
import { createSessionStore } from '../src/admin/sessions';
import { upsertCategory } from '../src/db/repo';

export const ORIGIN = 'http://localhost:8787';

export function makeConfig(root: string, over: Partial<AdminConfig> = {}): AdminConfig {
  return {
    dbPath: ':memory:',
    publicDir: join(root, 'public'),
    viewerDist: join(root, 'dist'),
    host: '127.0.0.1',
    port: 8787,
    origin: ORIGIN,
    oidc: {
      issuer: 'http://127.0.0.1:1',
      clientId: 'zeitlinie-test',
      clientSecret: 'test-geheimnis',
      redirectUrl: `${ORIGIN}/admin/auth/callback`,
      allowInsecureHttp: true,
    },
    allowed: [{ email: 'kurator@example.org' }],
    secureCookie: false,
    ...over,
  };
}

/** App mit temporären Verzeichnissen, einer Kategorie und einer gültigen Sitzung. */
export async function setupApp() {
  const root = mkdtempSync(join(tmpdir(), 'zl-app-'));
  mkdirSync(join(root, 'public', 'data'), { recursive: true });
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html><title>Leseansicht</title>');
  writeFileSync(join(root, 'dist', 'admin.html'), '<!doctype html><title>Verwaltung</title>');
  writeFileSync(join(root, 'secret.txt'), 'geheim');
  const cfg = makeConfig(root);
  const now = () => Date.now();
  const { app, db, publisher } = await createApp(cfg, { now });
  upsertCategory(db, { id: 'filme', name: 'Filme', color: '#aa3333', icon: 'film', lane: 1, source: 'manuell' });
  const cookie = `zl_session=${createSessionStore(db, now).create({ sub: 's1', email: 'kurator@example.org', emailVerified: true, idToken: 'tok' })}`;
  const headers = { cookie, origin: ORIGIN, 'content-type': 'application/json' };
  const send = (method: string, path: string, body?: unknown, h: Record<string, string> = headers) =>
    app.request(path, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { root, cfg, app, db, publisher, cookie, headers, send };
}

export const topGun = {
  categoryId: 'filme',
  title: 'Top Gun',
  start: { year: 1986, precision: 'jahr' },
  importance: 4,
  curatorNote: 'privat',
};

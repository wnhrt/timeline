/**
 * Verwaltungsserver der E2E-Prüfung (nur Test): Datenbank und Datenordner unter out/e2e-admin (bei jedem Start geleert) aus dev-seed.json,
 * frischer `vite build` der Leseansicht, nachgebildeter OIDC-Anbieter. Der Testendpunkt
 * `POST /__test/user` wählt den Nutzer, mit dem der Anbieter den nächsten Login bestätigt; er gibt es
 * nur hier, nie im Produktionscode.
 */
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { createApp } from '../../server/src/admin/app';
import type { AdminConfig } from '../../server/src/admin/config';
import { openDb } from '../../server/src/db/open';
import { applySeed, readSeedFile } from '../../server/src/db/seedFile';
import { startMockOidc } from '../../server/src/dev/mockOidc';
import type { MockUser } from '../../server/src/dev/mockOidc';
import { ADMIN_PORT, ALLOWED_EMAIL } from './admin-const';


const ROOT = resolve(import.meta.dirname, '../../..');
const origin = `http://127.0.0.1:${ADMIN_PORT}`;
// Fester Ordner unter out/ (nicht versioniert): wird bei jedem Start geleert, denn Playwright beendet den Server
// nicht immer so, dass aufgeräumt werden kann.
const tmp = join(ROOT, 'out/e2e-admin');
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const viewerDist = join(tmp, 'dist');

await build({
  configFile: resolve(ROOT, 'packages/viewer/vite.config.ts'),
  logLevel: 'warn',
  build: { outDir: viewerDist, emptyOutDir: true },
});

let user: MockUser = { sub: 'u-kurator', email: ALLOWED_EMAIL, email_verified: true };
const oidc = await startMockOidc({ clientId: 'e2e', clientSecret: 'e2e-secret', user: () => user });

mkdirSync(join(tmp, 'public'), { recursive: true });
const db = openDb(join(tmp, 'zeitlinie.db'));
applySeed(db, readSeedFile(join(ROOT, 'packages/server/fixtures/dev-seed.json')));

const cfg: AdminConfig = {
  dbPath: join(tmp, 'zeitlinie.db'),
  publicDir: join(tmp, 'public'),
  viewerDist,
  host: '127.0.0.1',
  port: ADMIN_PORT,
  origin,
  oidc: {
    issuer: oidc.issuer,
    clientId: 'e2e',
    clientSecret: 'e2e-secret',
    redirectUrl: `${origin}/admin/auth/callback`,
    allowInsecureHttp: true,
  },
  allowed: [{ email: ALLOWED_EMAIL }],
  secureCookie: false,
};
const { app: adminApp, publisher } = await createApp(cfg, { db });
publisher.request();
await publisher.flush();

const app = new Hono();
app.post('/__test/user', async (c) => {
  user = (await c.req.json()) as MockUser;
  return c.body(null, 204);
});
app.route('/', adminApp);

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: ADMIN_PORT }, () => {
  console.log(`Verwaltung (E2E) auf ${origin}/admin/`);
});

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  if ('closeAllConnections' in server) server.closeAllConnections();
  server.close();
  await oidc.close().catch(() => undefined);
  db.close();
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

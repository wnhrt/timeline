/**
 * Lokaler Entwicklungsstart der Verwaltung mit nachgebildetem Anbieter (`npm run admin:dev`).
 * Nur Entwicklung: Der Anbieter bestätigt jede Anmeldung als dev@example.org, ohne Passwort.
 * Bindet ausschließlich 127.0.0.1 und wird vom Produktionsstart (`cli/admin.ts`) nie geladen.
 */
import { serve } from '@hono/node-server';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createApp } from '../admin/app';
import type { AdminConfig } from '../admin/config';
import { openDb } from '../db/open';
import { applySeed, readSeedFile } from '../db/seedFile';
import { startMockOidc } from '../dev/mockOidc';

const ROOT = resolve(import.meta.dirname, '../../../..');
const HOST = '127.0.0.1';
const PORT = 8787;
const DEV_EMAIL = 'dev@example.org';
const origin = `http://${HOST}:${PORT}`;

const dbPath = join(ROOT, 'out/db/dev-admin.db');
// Eigener Datenordner, damit die Entwicklungsdaten der Leseansicht (out/public/data) unberührt bleiben.
const publicDir = join(ROOT, 'out/dev-admin/public');
const viewerDist = join(ROOT, 'packages/viewer/dist');

if (!existsSync(join(viewerDist, 'admin.html'))) {
  console.error('Die Leseansicht ist nicht gebaut. Bitte `npm run admin:dev` verwenden (baut zuerst).');
  process.exit(1);
}

const isNew = !existsSync(dbPath);
mkdirSync(dirname(dbPath), { recursive: true });
mkdirSync(publicDir, { recursive: true });
const db = openDb(dbPath);
if (isNew) {
  applySeed(db, readSeedFile(join(ROOT, 'packages/server/fixtures/dev-seed.json')));
  console.log('Datenbank aus dev-seed.json angelegt: out/db/dev-admin.db');
}

const clientId = 'zeitlinie-dev';
const clientSecret = 'dev-secret';
const oidc = await startMockOidc({
  clientId,
  clientSecret,
  user: () => ({ sub: 'dev-user', email: DEV_EMAIL, email_verified: true }),
});

const cfg: AdminConfig = {
  dbPath,
  publicDir,
  viewerDist,
  host: HOST,
  port: PORT,
  origin,
  oidc: {
    issuer: oidc.issuer,
    clientId,
    clientSecret,
    redirectUrl: `${origin}/admin/auth/callback`,
    allowInsecureHttp: true,
  },
  allowed: [{ email: DEV_EMAIL }],
  secureCookie: false,
};

const { app, publisher } = await createApp(cfg, { db });
publisher.request();
await publisher.flush();
const server = serve({ fetch: app.fetch, hostname: HOST, port: PORT }, () => {
  console.log(`Verwaltung (Entwicklung, Anbieter nachgebildet): ${origin}/admin/  (angemeldet als ${DEV_EMAIL})`);
});

async function shutdown(): Promise<void> {
  if ('closeAllConnections' in server) server.closeAllConnections();
  server.close();
  await oidc.close().catch(() => undefined);
  db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

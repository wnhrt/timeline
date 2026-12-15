import { serve } from '@hono/node-server';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from '../admin/app';
import { ConfigError, loadConfig } from '../admin/config';
import { openDb } from '../db/open';

try {
  const cfg = loadConfig(process.env, process.env.INIT_CWD ?? process.cwd());
  if (!existsSync(join(cfg.viewerDist, 'admin.html'))) {
    console.warn(
      `Warnung: ${join(cfg.viewerDist, 'admin.html')} fehlt – die Verwaltungsseite kann nicht ausgeliefert werden. ` +
        'Bitte `npm run build -w @zeitlinie/viewer` ausführen.',
    );
  }
  mkdirSync(dirname(cfg.dbPath), { recursive: true });
  const db = openDb(cfg.dbPath);
  const { app, publisher } = await createApp(cfg, { db });
  // Einmal beim Start veröffentlichen: Lauf anmelden und sofort ausführen.
  publisher.request();
  await publisher.flush();
  serve({ fetch: app.fetch, hostname: cfg.host, port: cfg.port }, (info) => {
    console.log(`Verwaltung läuft auf http://${info.address}:${info.port}/admin/ (Origin ${cfg.origin})`);
  });
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

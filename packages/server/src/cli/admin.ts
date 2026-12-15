import { serve } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from '../admin/app';
import { ConfigError, loadConfig } from '../admin/config';
import { openDb } from '../db/open';

try {
  const cfg = loadConfig(process.env, process.env.INIT_CWD ?? process.cwd());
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

import type Database from 'better-sqlite3';
import { Hono, type MiddlewareHandler } from 'hono';
import { join } from 'node:path';
import { openDb } from '../db/open';
import { publish } from '../publish';
import { adminApi } from './api';
import { authRoutes, requireSameOrigin, requireSession, type AuthEnv } from './auth';
import type { AdminConfig } from './config';
import { Publisher } from './publisher';
import { createSessionStore } from './sessions';
import { dataHeaders, safeSegments, serveFile } from './static';

export interface AppDeps {
  db?: Database.Database;
  publisher?: Publisher;
  now?: () => number;
}

/** Setzt Verwaltung (Anmeldung, API, Seite) und Auslieferung (Daten, Leseansicht) zusammen. */
export async function createApp(
  cfg: AdminConfig,
  deps: AppDeps = {},
): Promise<{ app: Hono<AuthEnv>; publisher: Publisher; db: Database.Database }> {
  const now = deps.now ?? Date.now;
  const db = deps.db ?? openDb(cfg.dbPath);
  const publisher = deps.publisher ?? new Publisher(() => { publish(db, join(cfg.publicDir, 'data')); });
  const store = createSessionStore(db, now);
  const auth = await authRoutes(cfg, db, { now });

  const app = new Hono<AuthEnv>();
  // Die Verwaltung darf in keinem fremden Rahmen erscheinen (Clickjacking).
  const noFraming: MiddlewareHandler = async (c, next) => {
    await next();
    c.res.headers.set('X-Frame-Options', 'DENY');
    c.res.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  };
  app.use('/admin', noFraming);
  app.use('/admin/*', noFraming);
  // Die Anmeldung zuerst und ohne Sitzungsprüfung, sonst käme niemand mehr hinein.
  app.route('/', auth);

  app.use('/admin/api/*', requireSession(store, cfg.allowed), requireSameOrigin(cfg.origin));
  app.route('/admin/api', adminApi(db, publisher));

  app.use('/admin', requireSession(store, cfg.allowed));
  app.use('/admin/*', requireSession(store, cfg.allowed));
  app.get('/admin', (c) => c.redirect('/admin/', 302));
  app.get('/admin/*', async (c) => {
    const segments = safeSegments(c.req.path.slice('/admin'.length));
    if (segments?.length === 0) return serveFile(cfg.viewerDist, ['admin.html']);
    return serveFile(cfg.viewerDist, segments);
  });

  app.get('/data/*', (c) => {
    const segments = safeSegments(c.req.path.slice('/data'.length));
    if (!segments || segments.length === 0) return serveFile(cfg.viewerDist, undefined);
    return serveFile(join(cfg.publicDir, 'data'), segments, { headers: dataHeaders });
  });

  app.get('*', (c) => {
    const segments = safeSegments(c.req.path);
    // Die Verwaltungsseite gibt es nur unter /admin/ und nur mit Sitzung.
    if (segments?.length === 1 && segments[0] === 'admin.html') return serveFile(cfg.viewerDist, undefined);
    return serveFile(cfg.viewerDist, segments);
  });

  return { app, publisher, db };
}

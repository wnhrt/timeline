import { readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { Connect, Plugin } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Öffentlich ist nur `out/public/` (veröffentlichte Daten: `data/`, `perf/data/`, `e2e/data/`).
 * Datenbanken und Seed-Dateien liegen in `out/db/` bzw. außerhalb und werden nie ausgeliefert:
 * Der Dateizugriff des Entwicklungsservers ist auf den Viewer und core beschränkt, `*.db` und
 * `out/db` sind zusätzlich gesperrt. `vite build` kopiert nur `out/public/`.
 */
/** Pfade, die nie ausgeliefert werden (auch nicht als index.html-Rückfall): Datenbanken, `/db/`. */
export const PRIVATE_PATH = /(\.(db|sqlite3?)(-(wal|shm|journal))?$)|(^\/(out\/)?db\/)/i;

/** Entfernt Datenbankdateien, die versehentlich in `out/public/` lagen, aus der Build-Ausgabe. */
function removePrivate(dir: string, rel = ''): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) removePrivate(join(dir, e.name), r);
    else if (PRIVATE_PATH.test(r)) {
      rmSync(join(dir, e.name));
      console.warn(`Nicht ausgeliefert (privat): ${r}`);
    }
  }
}

const denyPrivate = (): Plugin => {
  let outDir = '';
  const mw: Connect.NextHandleFunction = (req, res, next) => {
    const raw = (req.url ?? '').split('?')[0] ?? '';
    let path = raw;
    try {
      path = decodeURIComponent(raw);
    } catch {
      // unvollständige Kodierung: Rohpfad prüfen
    }
    if (PRIVATE_PATH.test(path)) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    next();
  };
  return {
    name: 'zeitlinie-deny-private',
    configResolved: (c) => void (outDir = resolve(c.root, c.build.outDir)),
    closeBundle: () => removePrivate(outDir),
    configureServer: (server) => void server.middlewares.use(mw),
    configurePreviewServer: (server) => void server.middlewares.use(mw),
  };
};

export default defineConfig(({ command }) => ({
  root: here('.'),
  plugins: [denyPrivate()],
  // Veröffentlichte Daten gehören nicht in den Build: der Server liefert sie zur Laufzeit aus.
  publicDir: command === 'serve' ? here('../../out/public') : false,
  build: {
    rollupOptions: { input: { index: here('index.html'), admin: here('admin.html') } },
  },
  server: {
    fs: {
      strict: true,
      allow: [here('.'), here('../core')],
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.db', '**/*.db-*', '**/out/db/**', '**/fixtures/**'],
    },
  },
}));

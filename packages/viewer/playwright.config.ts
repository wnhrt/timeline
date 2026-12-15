import { defineConfig } from '@playwright/test';
import { ADMIN_PORT } from './e2e/admin-const';

const PORT = 5174;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 30_000,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'viewer', testIgnore: /(perf|admin)\.spec\.ts$/ },
    // Verwaltung: eigener Server (e2e/admin-server.ts) mit nachgebildetem Anbieter und temporärer Datenbank. Ein Worker,
    // weil alle Tests dieselbe Datenbank und denselben Testnutzer teilen.
    {
      name: 'admin',
      testMatch: /admin\.spec\.ts$/,
      fullyParallel: false,
      workers: 1,
      use: { baseURL: `http://127.0.0.1:${ADMIN_PORT}` },
    },
    // E2E-Daten: out/public/e2e/data (`?data=e2e`). Leistungsprüfung: eigene Daten (out/public/perf/data), nur vor perf.spec.ts erzeugt. Läuft allein
    // (ein Worker, nach dem viewer-Projekt), damit parallele Tests die Zeitmessung nicht stören.
    // Schnelle Normalprüfung ohne Leistungsteil: `npx playwright test --project viewer`.
    { name: 'perf-setup', testMatch: /perf-setup\.ts$/ },
    {
      name: 'perf',
      testMatch: /perf\.spec\.ts$/,
      dependencies: ['perf-setup', 'viewer'],
      fullyParallel: false,
      workers: 1,
    },
  ],
  webServer: [
    {
      command: `npx vite --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Baut die Leseansicht frisch (vite build in ein temporäres Verzeichnis), dann startet der Server.
      command: 'npx tsx e2e/admin-server.ts',
      url: `http://127.0.0.1:${ADMIN_PORT}/`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});

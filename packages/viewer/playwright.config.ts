import { defineConfig } from '@playwright/test';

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
    { name: 'viewer', testIgnore: /perf\.spec\.ts$/ },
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
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

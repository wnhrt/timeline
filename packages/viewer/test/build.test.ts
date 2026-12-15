import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

describe('vite build', () => {
  const out = mkdtempSync(join(tmpdir(), 'zl-build-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('liefert index.html und admin.html, aber keine veröffentlichten Daten', async () => {
    await build({
      configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      logLevel: 'silent',
      build: { outDir: out, emptyOutDir: true },
    });
    expect(existsSync(join(out, 'index.html'))).toBe(true);
    expect(existsSync(join(out, 'admin.html'))).toBe(true);
    expect(existsSync(join(out, 'data'))).toBe(false);
  }, 60_000);
});

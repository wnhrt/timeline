import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { setupApp } from './helpers';

async function withData() {
  const s = await setupApp();
  const data = join(s.cfg.publicDir, 'data');
  mkdirSync(join(data, 'tiles', '0'), { recursive: true });
  writeFileSync(join(data, 'manifest.json'), '{"v":1}');
  writeFileSync(join(data, 'tiles', '0', '1986.abcdef0123.json'), '{}');
  writeFileSync(join(data, '.manifest-history.json'), '[]');
  mkdirSync(join(s.cfg.publicDir, 'db'), { recursive: true });
  writeFileSync(join(s.cfg.publicDir, 'db', 'x.db'), 'DB');
  return s;
}

describe('/data', () => {
  it('manifest.json: no-store', async () => {
    const { app } = await withData();
    const res = await app.request('/data/manifest.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.text()).toBe('{"v":1}');
  });

  it('Datei mit Hash: immutable', async () => {
    const { app } = await withData();
    const res = await app.request('/data/tiles/0/1986.abcdef0123.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('Fehlendes: 404 statt index.html; Punktdateien: 404', async () => {
    const { app } = await withData();
    for (const p of ['/data/gibt-es-nicht.json', '/data/tiles/9/1.abcdef0123.json', '/data/.manifest-history.json', '/data/', '/data']) {
      const res = await app.request(p);
      expect(res.status, p).toBe(404);
      expect(await res.text()).not.toContain('Leseansicht');
    }
  });

  it('Pfadausbruch: 404', async () => {
    const { app } = await withData();
    for (const p of [
      '/../out/db/x.db', '/data/../db/x.db', '/data/%2e%2e/db/x.db', '/data/%2E%2E%2Fdb%2Fx.db',
      '/data/..%2fdb/x.db', '/data/..%5cdb%5cx.db', '/%2e%2e/secret.txt', '/data/%00', '/data/%zz',
      '/admin/%2e%2e/secret.txt',
    ]) {
      const res = await app.request(p);
      expect(res.status, p).toBe(404);
      expect(await res.text(), p).not.toMatch(/DB|geheim/);
    }
  });

  it('Symlink aus dem Wurzelverzeichnis heraus: 404', async () => {
    const { app, root, cfg } = await withData();
    symlinkSync(join(root, 'secret.txt'), join(cfg.publicDir, 'data', 'link.json'));
    const res = await app.request('/data/link.json');
    expect(res.status).toBe(404);
  });
});

describe('Leseansicht und /admin/', () => {
  it('/ und Dateien kommen aus dem Viewer-Build', async () => {
    const { app } = await withData();
    expect(await (await app.request('/')).text()).toContain('Leseansicht');
    expect((await app.request('/nicht-da.js')).status).toBe(404);
    // admin.html ist in der Leseansicht nicht ohne Sitzung erreichbar
    expect((await app.request('/admin.html')).status).toBe(404);
  });

  it('/admin/ ohne Sitzung: 302 zum Login', async () => {
    const { app } = await withData();
    for (const p of ['/admin/', '/admin']) {
      const res = await app.request(p);
      expect(res.status).toBe(302);
    }
    const res = await app.request('/admin/');
    expect(res.headers.get('location')).toBe('/admin/login?return=%2Fadmin%2F');
  });

  it('/admin/ mit Sitzung liefert admin.html', async () => {
    const { app, cookie } = await withData();
    const res = await app.request('/admin/', { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Verwaltung');
    expect((await app.request('/admin/nichts.js', { headers: { cookie } })).status).toBe(404);
  });
});

describe('Rahmenschutz unter /admin', () => {
  const expectFrameless = (res: Response) => {
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  };

  it('HTML, Weiterleitung, Login und API senden die Header', async () => {
    const { app, headers } = await setupApp();
    expectFrameless(await app.request('/admin/', { headers }));
    expectFrameless(await app.request('/admin/'));
    expectFrameless(await app.request('/admin/api/me', { headers }));
    expectFrameless(await app.request('/admin/api/me'));
    expectFrameless(await app.request('/admin/nichts', { headers }));
    expectFrameless(await app.request('/admin/login'));
  });
});

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { setupApp, topGun } from './helpers';

const count = (db: { prepare(s: string): { get(): unknown } }) =>
  (db.prepare('SELECT COUNT(*) AS n FROM entries').get() as { n: number }).n;

describe('Zugriff', () => {
  it('ohne Cookie: 401', async () => {
    const { app } = await setupApp();
    const res = await app.request('/admin/api/entries');
    expect(res.status).toBe(401);
  });

  it('fremder oder fehlender Origin bei POST: 403', async () => {
    const { send, headers, db } = await setupApp();
    expect((await send('POST', '/admin/api/entries', topGun, { ...headers, origin: 'https://fremd.example' })).status).toBe(403);
    const { origin: _o, ...ohne } = headers;
    expect((await send('POST', '/admin/api/entries', topGun, ohne)).status).toBe(403);
    expect(count(db)).toBe(0);
  });

  it('falscher Content-Type: 415, ungültiges JSON: 400', async () => {
    const { app, headers } = await setupApp();
    const r1 = await app.request('/admin/api/entries', { method: 'POST', headers: { ...headers, 'content-type': 'text/plain' }, body: '{}' });
    expect(r1.status).toBe(415);
    const r2 = await app.request('/admin/api/entries', { method: 'POST', headers, body: '{kaputt' });
    expect(r2.status).toBe(400);
  });

  it('/admin/login wird nicht von der Sitzungsprüfung abgefangen', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await setupApp();
    const res = await app.request('/admin/login');
    expect(res.status).toBe(502); // Anbieter nicht erreichbar, kein Weiterleitungs-Kreis
    expect(res.headers.get('location')).toBeNull();
    expect((await app.request('/admin/auth/callback')).status).toBe(400);
    spy.mockRestore();
  });
});

describe('Einträge', () => {
  it('POST legt an, Veröffentlichen schreibt Manifest und Detaildatei ohne Kurator-Notiz', async () => {
    const { send, publisher, cfg } = await setupApp();
    const res = await send('POST', '/admin/api/entries', topGun);
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as { id: number };
    expect(typeof id).toBe('number');
    expect(publisher.status().pending).toBe(true);
    await publisher.flush();
    const data = join(cfg.publicDir, 'data');
    const manifest = readFileSync(join(data, 'manifest.json'), 'utf8');
    expect(manifest).toMatch(/"tiles":\{"0":\[\[1986,/);
    const detail = readdirSync(join(data, 'entries')).find((f) => f.startsWith(`${id}.`))!;
    const text = readFileSync(join(data, 'entries', detail), 'utf8');
    expect(text).toContain('Top Gun');
    expect(text).not.toContain('privat');
  });

  it('PUT mit Wichtigkeit 0: 422 mit Feld importance', async () => {
    const { send } = await setupApp();
    const { id } = (await (await send('POST', '/admin/api/entries', topGun)).json()) as { id: number };
    const res = await send('PUT', `/admin/api/entries/${id}`, { ...topGun, importance: 0 });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'validation', field: 'importance' });
  });

  it('PUT ändert, GET liefert, DELETE löscht, danach 404', async () => {
    const { send } = await setupApp();
    const { id } = (await (await send('POST', '/admin/api/entries', topGun)).json()) as { id: number };
    expect((await send('PUT', `/admin/api/entries/${id}`, { ...topGun, title: 'Top Gun 2' })).status).toBe(200);
    expect(((await (await send('GET', `/admin/api/entries/${id}`)).json()) as { title: string }).title).toBe('Top Gun 2');
    expect((await send('DELETE', `/admin/api/entries/${id}`)).status).toBe(200);
    expect((await send('GET', `/admin/api/entries/${id}`)).status).toBe(404);
    expect((await send('DELETE', `/admin/api/entries/${id}`)).status).toBe(404);
    expect((await send('PUT', `/admin/api/entries/${id}`, topGun)).status).toBe(404);
    expect((await send('GET', '/admin/api/entries/abc')).status).toBe(404);
  });

  it('GET /entries?from&to&text findet genau Top Gun', async () => {
    const { send } = await setupApp();
    await send('POST', '/admin/api/entries', topGun);
    await send('POST', '/admin/api/entries', { ...topGun, title: 'Alien', start: { year: 1979, precision: 'jahr' } });
    await send('POST', '/admin/api/entries', { ...topGun, title: 'Top Secret', start: { year: 1950, precision: 'jahr' } });
    const res = await send('GET', '/admin/api/entries?from=1980&to=1990&text=top');
    const list = (await res.json()) as { title: string }[];
    expect(list.map((e) => e.title)).toEqual(['Top Gun']);
    expect((await send('GET', '/admin/api/entries?from=abc')).status).toBe(400);
  });

  it('Rumpf, der kein Objekt ist: 400', async () => {
    const { send, db } = await setupApp();
    for (const body of [null, 5, 'x', [topGun]]) {
      const res = await send('POST', '/admin/api/entries', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'bad_request' });
    }
    expect(count(db)).toBe(0);
  });
});

describe('Batch', () => {
  it('speichert alle Zeilen', async () => {
    const { send, db } = await setupApp();
    const res = await send('POST', '/admin/api/entries/batch', { entries: [topGun, { ...topGun, title: 'B' }] });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ids: number[] }).ids).toHaveLength(2);
    expect(count(db)).toBe(2);
  });

  it('eine ungültige Zeile: 422, nichts gespeichert', async () => {
    const { send, db } = await setupApp();
    const res = await send('POST', '/admin/api/entries/batch', { entries: [topGun, { ...topGun, importance: 9 }] });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: { index: number; field: string }[] };
    expect(body.errors).toEqual([expect.objectContaining({ index: 1, field: 'importance' })]);
    expect(count(db)).toBe(0);
  });

  it('Dublette (Quelle + externe ID) im Batch: 422, nichts gespeichert', async () => {
    const { send, db } = await setupApp();
    const row = { ...topGun, source: 'tmdb', externalId: '1' };
    const res = await send('POST', '/admin/api/entries/batch', { entries: [row, row] });
    expect(res.status).toBe(422);
    expect(((await res.json()) as { errors: { index: number }[] }).errors[0]!.index).toBe(1);
    expect(count(db)).toBe(0);
  });

  it('falsche Form: 400', async () => {
    const { send, db } = await setupApp();
    for (const body of [{}, { entries: 'x' }, { entries: [null] }, { entries: [1] }, { entries: [[]] }, null]) {
      const res = await send('POST', '/admin/api/entries/batch', body);
      expect(res.status).toBe(400);
    }
    expect(count(db)).toBe(0);
  });
});

describe('Kategorien, Epochen, Status', () => {
  const cat = { name: 'Musik', color: '#3366aa', icon: 'note', lane: 2, source: 'manuell' };

  it('Kategorie PUT/GET/DELETE, Löschen mit Einträgen: 422', async () => {
    const { send } = await setupApp();
    expect((await send('PUT', '/admin/api/categories/musik', cat)).status).toBe(200);
    const list = (await (await send('GET', '/admin/api/categories')).json()) as { id: string }[];
    expect(list.map((c) => c.id)).toContain('musik');
    expect((await send('PUT', '/admin/api/categories/Ungültig!', cat)).status).toBe(422);
    await send('POST', '/admin/api/entries', topGun);
    const res = await send('DELETE', '/admin/api/categories/filme');
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'validation' });
    expect((await send('DELETE', '/admin/api/categories/musik')).status).toBe(200);
  });

  it('Kategorie POST legt nur neu an: vorhandene ID gibt 422 am Feld id', async () => {
    const { send } = await setupApp();
    expect((await send('POST', '/admin/api/categories', { ...cat, id: 'musik' })).status).toBe(200);
    const res = await send('POST', '/admin/api/categories', { ...cat, id: 'filme', name: 'Überschrieben' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'validation', field: 'id', message: 'Kategorie-ID existiert bereits' });
    const list = (await (await send('GET', '/admin/api/categories')).json()) as { id: string; name: string }[];
    expect(list.find((c) => c.id === 'filme')?.name).toBe('Filme');
  });

  it('Epochen anlegen, ändern, auflisten, löschen', async () => {
    const { send } = await setupApp();
    const epoch = {
      name: 'Kalter Krieg', color: '#445566', layer: 'menschheit',
      start: { year: 1947, precision: 'jahr' }, end: { year: 1991, precision: 'jahr' },
    };
    const { id } = (await (await send('POST', '/admin/api/epochs', epoch)).json()) as { id: number };
    expect((await send('PUT', `/admin/api/epochs/${id}`, { ...epoch, name: 'KK' })).status).toBe(200);
    const list = (await (await send('GET', '/admin/api/epochs')).json()) as { name: string }[];
    expect(list.map((e) => e.name)).toEqual(['KK']);
    expect((await send('POST', '/admin/api/epochs', { ...epoch, layer: 'x' })).status).toBe(422);
    expect((await send('DELETE', `/admin/api/epochs/${id}`)).status).toBe(200);
    expect((await send('DELETE', `/admin/api/epochs/${id}`)).status).toBe(404);
    expect((await send('PUT', `/admin/api/epochs/${id}`, epoch)).status).toBe(404);
  });

  it('/me und /status', async () => {
    const { send } = await setupApp();
    expect(await (await send('GET', '/admin/api/me')).json()).toEqual({ sub: 's1', email: 'kurator@example.org' });
    expect(await (await send('GET', '/admin/api/status')).json()).toMatchObject({ pending: false });
  });
});

describe('Unerwartete Fehler', () => {
  it('500 ohne Details, Fehler wird geloggt', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { send, db } = await setupApp();
    db.exec('DROP TABLE epochs');
    const res = await send('GET', '/admin/api/epochs');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal' });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});


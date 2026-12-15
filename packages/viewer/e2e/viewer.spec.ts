import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { formatTimePoint } from '@zeitlinie/core';
import type { Manifest, PubEntry } from '@zeitlinie/core';
import { MAX_SPAN, MIN_CENTER, MIN_SPAN } from '../src/camera';
import { ROW_HEIGHT } from '../src/layout';

interface Lane {
  categoryId: string;
  top: number;
  rows: number;
  placed: { id: number; x: number; x2?: number; row: number; label?: string; labelBox?: [number, number] }[];
  overflow: { x: number; count: number }[];
}

async function open(page: Page, hash: string): Promise<void> {
  await page.goto(`/?data=e2e${hash}`);
  await page.waitForFunction(() => {
    const z = (window as any).__zeitlinie;
    return z && z.lastDrawMs.length > 0;
  });
}

const view = (page: Page) =>
  page.evaluate(() => {
    const c = (window as any).__zeitlinie.cam;
    return { center: c.center as number, span: c.span as number };
  });
const lanes = (page: Page) => page.evaluate(() => (window as any).__zeitlinie.lanes() as Lane[]);
const lane = async (page: Page, id: string) => (await lanes(page)).find((l) => l.categoryId === id);

test('Laden: Filme-Spur gefüllt, „+N“ im dichten Jahr, keine Konsolenfehler', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await lane(page, 'filme'))?.overflow.length ?? 0).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('Sprungfeld: vor 66 Mio. Jahren', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const input = page.getByLabel('Zeitpunkt');
  await input.fill('vor 66 Mio. Jahren');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  const v = await view(page);
  expect(Math.abs(v.center - (2000 - 66e6))).toBeLessThan(1e4);
  await expect.poll(() => page.evaluate(() => location.hash)).toContain('t=');
});

test('Sprungfeld: ungültige Eingaben ändern nichts und zeigen einen Hinweis', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const before = await view(page);
  const input = page.getByLabel('Zeitpunkt');
  for (const text of ['32.13.1980', 'abc', '']) {
    await input.fill(text);
    await input.press('Enter');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#jump-hint')).toBeVisible();
    await expect(page.locator('#jump-hint')).toContainText('Unbekanntes Format');
    expect(await view(page)).toEqual(before);
  }
  await input.fill('1914');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#jump-hint')).toBeHidden();
});

async function findEntry(page: Page, id: number): Promise<PubEntry> {
  const m = (await (await page.request.get('/e2e/data/manifest.json')).json()) as Manifest;
  for (const [level, list] of Object.entries(m.tiles)) {
    for (const [index, , hash] of list) {
      const tile = (await (await page.request.get(`/e2e/data/tiles/${level}/${index}.${hash}.json`)).json()) as PubEntry[];
      const hit = tile.find((e) => e.id === id);
      if (hit) return hit;
    }
  }
  throw new Error(`Eintrag ${id} nicht gefunden`);
}

test('Klick auf Marker zeigt Details mit passendem Titel und Datum, Fokus wandert', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  const l = (await lane(page, 'filme'))!;
  const m = l.placed.find((p) => p.x2 === undefined && p.x > 10)!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + m.x, box.y + l.top + m.row * ROW_HEIGHT + ROW_HEIGHT / 2);
  const entry = await findEntry(page, m.id);
  const panel = page.locator('#detail');
  await expect(panel.locator('h2')).toHaveText(entry.t);
  await expect(panel.locator('.date')).toHaveText(
    entry.e ? `${formatTimePoint(entry.s)} – ${formatTimePoint(entry.e)}` : formatTimePoint(entry.s),
  );
  await expect(panel.locator('h2')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator('#main-canvas')).toBeFocused();
});

test('Übersichtsleiste: beschriftet, fokussierbar, Pfeiltasten springen', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const bar = page.getByLabel('Übersicht', { exact: true });
  await bar.focus();
  const before = await view(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await view(page)).center).toBeLessThan(before.center);
  expect((await view(page)).span).toBe(before.span);
});

test('hashchange ohne x= blendet alles wieder ein', async ({ page }) => {
  await open(page, '#t=1980&s=10&x=filme');
  const btn = page.getByRole('button', { name: 'Filme' });
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(() => {
    location.hash = '#t=1980&s=10';
  });
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
});

test('Kategorie ausschalten: Spur weg, Hash x=filme, Neuladen behält', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const btn = page.getByRole('button', { name: 'Filme' });
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await lane(page, 'filme')) === undefined).toBe(true);
  await expect.poll(() => page.evaluate(() => location.hash)).toContain('x=filme');
  await page.reload();
  await page.waitForFunction(() => (window as any).__zeitlinie?.lastDrawMs.length > 0);
  expect(page.url()).toContain('data=e2e');
  await expect(page.getByRole('button', { name: 'Filme' })).toHaveAttribute('aria-pressed', 'false');
  expect(await lane(page, 'filme')).toBeUndefined();
});

test('Ganz heraus- und hineinzoomen (Seitenzustand)', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, '#t=1980&s=10');
  const sane = async (): Promise<void> => {
    const v = await view(page);
    expect(Number.isFinite(v.center) && Number.isFinite(v.span)).toBe(true);
    expect(v.span).toBeGreaterThanOrEqual(MIN_SPAN * 0.999);
    expect(v.span).toBeLessThanOrEqual(MAX_SPAN * 1.001);
    expect(v.center).toBeGreaterThanOrEqual(MIN_CENTER);
    expect(Array.isArray(await lanes(page))).toBe(true);
  };
  const labels = () => page.evaluate(() => (window as any).__zeitlinie.ticks().map((t: any) => t.label as string));
  for (let i = 0; i < 60; i++) await page.keyboard.press('-');
  await sane();
  expect((await view(page)).span).toBeCloseTo(MAX_SPAN, -3);
  // Ganz herausgezoomt ist das Band „Urknall und Sternentstehung“ zu sehen und beschriftet.
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__zeitlinie
          .epochs()
          .some((e: any) => e.name === 'Urknall und Sternentstehung' && e.x1 - e.x0 > 50 && e.labeled),
      ),
    )
    .toBe(true);
  await expect.poll(async () => (await labels()).some((s: string) => s.includes('Mrd.'))).toBe(true);
  for (let i = 0; i < 80; i++) await page.keyboard.press('+');
  await sane();
  expect((await view(page)).span).toBeCloseTo(MIN_SPAN, 6);
  await expect.poll(async () => (await labels()).some((s: string) => /^\d{1,2}\. \p{L}+/u.test(s))).toBe(true);
  expect(errors).toEqual([]);
});

test('Kachelfehler: Anfragen scheitern, grobe Einträge bleiben in den Spuren', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // Erst grob laden (Stufe 2 plus Rückfall Stufe 3), dann alle weiteren Kacheln scheitern lassen.
  await open(page, '#t=1980&s=1000');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  let aborted = 0;
  await page.route('**/tiles/**', (r) => {
    aborted++;
    return r.abort();
  });
  expect(await page.evaluate(() => (window as any).__zeitlinie.jump('1980'))).toBe(true);
  await expect.poll(() => aborted).toBeGreaterThan(0);
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  expect((await view(page)).span).toBe(10);
  expect(errors).toEqual([]);
});

test('Zeitraum Jura erscheint als Balken', async ({ page }) => {
  await open(page, '#t=-170000000&s=1000000');
  await expect
    .poll(async () => ((await lane(page, 'ereignisse'))?.placed ?? []).some((p) => p.x2 !== undefined))
    .toBe(true);
  const bar = (await lane(page, 'ereignisse'))!.placed.find((p) => p.x2 !== undefined)!;
  expect(bar.x2! - bar.x).toBeGreaterThan(500);
});

test('Private Dateien (Datenbank, Seed) werden nicht ausgeliefert', async ({ page }) => {
  const root = resolve(import.meta.dirname, '../../..');
  expect(existsSync(join(root, 'out/db/e2e.db'))).toBe(true);
  for (const path of [
    '/e2e.db',
    '/dev.db',
    '/db/e2e.db',
    '/out/db/e2e.db',
    '/e2e/data/../../db/e2e.db',
    `/@fs${root}/out/db/e2e.db`,
    `/@fs${root}/packages/server/fixtures/dev-seed.json`,
  ]) {
    const r = await page.request.get(path);
    const body = await r.text();
    expect(body.startsWith('SQLite format'), path).toBe(false);
    expect(body, path).not.toContain('curatorNote');
    expect(r.status(), path).not.toBe(200);
  }
  // Veröffentlichte Daten dagegen schon.
  expect((await page.request.get('/e2e/data/manifest.json')).status()).toBe(200);
});

test('Listenansicht: Einträge per Tastatur öffnen', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  await page.locator('#list-view summary').click();
  const first = page.locator('#list button').first();
  await expect(first).toBeVisible();
  const text = (await first.textContent())!;
  await first.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#detail');
  await expect(panel.locator('h2')).toHaveText(text.replace(/ \(.*\)$/, ''));
  await expect(panel.locator('.date')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(first).toBeFocused();
});

test('Detailbereich: Originaltitel, Detailbild und Bildnachweis', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const images: string[] = [];
  await page.route('**/e2e/data/img/**', (r) => {
    images.push(new URL(r.request().url()).pathname);
    return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  await page.route('**/e2e/data/entries/**', async (r) => {
    const res = await r.fetch();
    const d = await res.json();
    await r.fulfill({
      response: res,
      json: { ...d, ot: 'Original Title', img: 'img/detail.png', th: 'img/thumb.png', cr: 'Jane Doe, CC BY-SA 4.0' },
    });
  });
  const l = (await lane(page, 'filme'))!;
  const m = l.placed.find((p) => p.x2 === undefined && p.x > 10)!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + m.x, box.y + l.top + m.row * ROW_HEIGHT + ROW_HEIGHT / 2);
  const panel = page.locator('#detail');
  await expect(panel.locator('.orig')).toHaveText('Originaltitel: Original Title');
  await expect(panel.locator('figure img')).toHaveAttribute('src', '/e2e/data/img/detail.png');
  await expect(panel.locator('figcaption')).toHaveText('Bild: Jane Doe, CC BY-SA 4.0');
  await expect.poll(() => images).toContain('/e2e/data/img/detail.png');
  expect(images).not.toContain('/e2e/data/img/thumb.png');
});

test('Detailbereich: ohne Detailbild die Vorschau; gleicher Originaltitel wird nicht wiederholt', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  await page.route('**/e2e/data/img/**', (r) => r.fulfill({ status: 404 }));
  await page.route('**/e2e/data/entries/**', async (r) => {
    const res = await r.fetch();
    const d = await res.json();
    await r.fulfill({ response: res, json: { ...d, ot: d.t, th: 'img/thumb.png' } });
  });
  const l = (await lane(page, 'filme'))!;
  const m = l.placed.find((p) => p.x2 === undefined && p.x > 10)!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + m.x, box.y + l.top + m.row * ROW_HEIGHT + ROW_HEIGHT / 2);
  const panel = page.locator('#detail');
  await expect(panel.locator('figure img')).toHaveAttribute('src', '/e2e/data/img/thumb.png');
  await expect(panel.locator('.orig')).toHaveCount(0);
  await expect(panel.locator('figcaption')).toHaveCount(0);
});

test('Detailbereich: Überschrift erhält den Fokus genau einmal je Öffnen', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  await page.route('**/e2e/data/entries/**', async (r) => {
    await new Promise((res) => setTimeout(res, 300));
    await r.continue();
  });
  await page.evaluate(() => {
    (window as any).__focusCount = 0;
    document.getElementById('detail')!.addEventListener('focusin', () => (window as any).__focusCount++);
  });
  const l = (await lane(page, 'filme'))!;
  const m = l.placed.find((p) => p.x2 === undefined && p.x > 10)!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + m.x, box.y + l.top + m.row * ROW_HEIGHT + ROW_HEIGHT / 2);
  const panel = page.locator('#detail');
  await expect(panel).toContainText('Lädt');
  await expect(panel).not.toContainText('Lädt');
  await expect(panel.locator('.date')).toBeVisible();
  await expect(panel.locator('h2')).toBeFocused();
  expect(await page.evaluate(() => (window as any).__focusCount)).toBe(1);
});

test('Klick auf die Beschriftung öffnet den Eintrag', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect
    .poll(async () => ((await lanes(page)).flatMap((l) => l.placed).some((p) => p.labelBox)))
    .toBe(true);
  const l = (await lanes(page)).find((x) => x.placed.some((p) => p.labelBox && p.labelBox[1] - p.labelBox[0] > 20))!;
  const p = l.placed.find((q) => q.labelBox && q.labelBox[1] - q.labelBox[0] > 20)!;
  const [a, b] = p.labelBox!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + (a + b) / 2, box.y + l.top + p.row * ROW_HEIGHT + ROW_HEIGHT / 2);
  await expect(page.locator('#detail h2')).toHaveText(p.label!);
});

test('Epochen als Sprungmarken', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const select = page.getByLabel('Zu einer Epoche springen');
  await expect(select.locator('option', { hasText: 'Jura' })).toHaveCount(1);
  await select.selectOption({ label: 'Jura' });
  // Jura: −201 bis −145 Mio. Jahre (Genauigkeit Million) – Mitte und Spanne × 1,2.
  const [a, b] = [-200998000 - 5e5, -144998000 + 5e5];
  const v = await view(page);
  expect(v.center).toBeCloseTo((a + b) / 2, 0);
  expect(v.span).toBeCloseTo((b - a) * 1.2, -1);
  await expect(select).toHaveValue('');
  await expect
    .poll(() => page.evaluate(() => (window as any).__zeitlinie.epochs().some((e: any) => e.name === 'Jura' && e.labeled)))
    .toBe(true);
  await expect.poll(() => page.evaluate(() => location.hash)).toContain('t=-172998000');
});

test('Übersichtsleiste: Klick wählt eine zum Ziel passende Spanne; aria-Werte folgen der Ansicht', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const bar = page.getByLabel('Übersicht', { exact: true });
  await expect(bar).toHaveAttribute('aria-valuetext', '1980');
  const now1 = Number(await bar.getAttribute('aria-valuenow'));
  expect(now1).toBeGreaterThan(80);
  expect(now1).toBeLessThan(100);
  const box = (await bar.boundingBox())!;
  // Etwa in der Mitte der Leiste (vor ~100.000 Jahren): Spanne in derselben Größenordnung.
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
  const v = await view(page);
  const dist = new Date().getFullYear() + 1 - v.center;
  expect(v.span / dist).toBeGreaterThan(0.5);
  expect(v.span / dist).toBeLessThan(1.5);
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeCloseTo(50, -1);
  await expect(bar).toHaveAttribute('aria-valuetext', /^vor .* Jahren$/);
  // Nahe der Gegenwart: kleine Spanne statt der vorherigen.
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  expect((await view(page)).span).toBeLessThan(1000);
  // Sprungfeld aktualisiert die aria-Werte ebenfalls.
  await page.getByLabel('Zeitpunkt').fill('vor 66 Mio. Jahren');
  await page.getByLabel('Zeitpunkt').press('Enter');
  await expect(bar).toHaveAttribute('aria-valuetext', 'vor 66 Mio. Jahren');
});

test('URL: tiefe Zeit auf Tagesebene übersteht Neuladen exakt', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await page.evaluate(() => {
    const z = (window as any).__zeitlinie;
    z.cam.setView(-65998000.123456789, 7 / 365.25);
    z.requestDraw();
  });
  const before = await view(page);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  const set = await view(page);
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(`t=${set.center}`);
  await page.reload();
  await page.waitForFunction(() => (window as any).__zeitlinie?.lastDrawMs.length > 0);
  expect(await view(page)).toEqual(set);
  expect(Math.abs(set.center - before.center)).toBeLessThan(1e-6);
});

test('„heute“ liegt auf dem heutigen Tag, nicht am 1. Januar', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  const now = await page.evaluate(() => (window as any).__zeitlinie.nowYear as number);
  const d = new Date();
  const start = Date.UTC(d.getFullYear(), 0, 1);
  const doy = (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - start) / 864e5;
  const len = (Date.UTC(d.getFullYear() + 1, 0, 1) - start) / 864e5;
  expect(now).toBeCloseTo(d.getFullYear() + (doy + 0.5) / len, 9);
});

test('Neu veröffentlicht: nach 404 wird das Manifest neu geladen, Kamera bleibt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  const original = (await (await page.request.get('/e2e/data/manifest.json')).json()) as Manifest;
  // Neues Manifest (umbenannte Kategorie); die alten Kacheln „fehlen“ einmalig.
  const changed: Manifest = {
    ...original,
    generatedAt: '2099-01-01T00:00:00.000Z',
    categories: original.categories.map((c) => (c.id === 'filme' ? { ...c, name: 'Filme (neu)' } : c)),
  };
  await page.route('**/e2e/data/manifest.json', (r) => r.fulfill({ json: changed }));
  let missing = 0;
  await page.route('**/e2e/data/tiles/**', (r) => {
    missing++;
    return r.fulfill({ status: 404, body: 'Not Found' });
  });
  const generatedBefore = await page.evaluate(() => (window as any).__zeitlinie.manifestGeneratedAt());
  expect(await page.evaluate(() => (window as any).__zeitlinie.jump('1500'))).toBe(true);
  const target = await view(page);
  await expect.poll(() => missing).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as any).__zeitlinie.manifestGeneratedAt())).toBe('2099-01-01T00:00:00.000Z');
  expect(generatedBefore).not.toBe('2099-01-01T00:00:00.000Z');
  await expect(page.getByRole('button', { name: 'Filme (neu)' })).toBeVisible();
  expect(await view(page)).toEqual(target);
  // Mit wieder erreichbaren Kacheln füllt der neue Lader die Spuren.
  await page.unroute('**/e2e/data/tiles/**');
  await page.evaluate(() => (window as any).__zeitlinie.jump('1980'));
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

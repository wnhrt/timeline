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
  placed: { id: number; x: number; x2?: number; row: number }[];
  overflow: { x: number; count: number }[];
}

async function open(page: Page, hash: string): Promise<void> {
  await page.goto(`/${hash}`);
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
  const m = (await (await page.request.get('/data/manifest.json')).json()) as Manifest;
  for (const [level, list] of Object.entries(m.tiles)) {
    for (const [index, , hash] of list) {
      const tile = (await (await page.request.get(`/data/tiles/${level}/${index}.${hash}.json`)).json()) as PubEntry[];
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

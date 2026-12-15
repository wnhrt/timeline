import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Camera, MAX_SPAN, MIN_SPAN } from '../src/camera';
import { ticks } from '../src/ticks';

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

test('Klick auf Marker zeigt Details mit Titel und Datum', async ({ page }) => {
  await open(page, '#t=1980&s=10');
  await expect.poll(async () => (await lane(page, 'filme'))?.placed.length ?? 0).toBeGreaterThan(0);
  const l = (await lane(page, 'filme'))!;
  const m = l.placed.find((p) => p.x2 === undefined && p.x > 10)!;
  const box = (await page.locator('#main-canvas').boundingBox())!;
  await page.mouse.click(box.x + m.x, box.y + l.top + m.row * 18 + 9);
  const panel = page.locator('#detail');
  await expect(panel.locator('h2')).not.toHaveText('');
  await expect(panel.locator('.date')).toHaveText(/^(ca\. )?\d{4}$/);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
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

test('Ganz heraus- und hineinzoomen', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, '#t=1980&s=10');
  for (let i = 0; i < 60; i++) await page.keyboard.press('-');
  let v = await view(page);
  expect(v.span).toBeCloseTo(MAX_SPAN, -3);
  const w = await page.evaluate(() => (window as any).__zeitlinie.cam.width as number);
  const cam = new Camera(w, 2026);
  cam.setView(v.center, v.span);
  expect(ticks(cam).length).toBeGreaterThan(0);
  expect(cam.toT(0)).toBeLessThan(-13.7e9); // Urknall im Bild
  expect(Number.isFinite(v.center)).toBe(true);
  for (let i = 0; i < 80; i++) await page.keyboard.press('+');
  v = await view(page);
  expect(v.span).toBeCloseTo(MIN_SPAN, 6);
  cam.setView(v.center, v.span);
  const labels = ticks(cam).map((t) => t.label);
  expect(labels.some((s) => /^\d{1,2}\. \p{L}+/u.test(s))).toBe(true);
  expect(errors).toEqual([]);
});

test('Kachelfehler: grobe Daten bleiben sichtbar, keine Seitenfehler', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/tiles/**', (r) => r.abort());
  await open(page, '#t=-170000000&s=1000000');
  await expect.poll(async () => (await lane(page, 'ereignisse'))?.placed.length ?? 0).toBeGreaterThan(0);
  await page.waitForTimeout(500);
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

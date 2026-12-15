import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { EntryDetail, Manifest, PubEntry } from '@zeitlinie/core';
import { ROW_HEIGHT } from '../src/layout';
import { ALLOWED_EMAIL } from './admin-const';

interface Lane {
  categoryId: string;
  top: number;
  placed: { id: number; x: number; x2?: number; row: number; label?: string }[];
}

const lanes = (page: Page) => page.evaluate(() => (window as any).__zeitlinie.lanes() as Lane[]);
/** Alle Beschriftungen und Ids der gezeichneten Einträge (Spuren der aktuellen Ansicht). */
const placedLabels = async (page: Page): Promise<string[]> =>
  (await lanes(page)).flatMap((l) => l.placed.map((p) => p.label ?? ''));

async function setUser(page: Page, user: { sub: string; email?: string; email_verified?: boolean }): Promise<void> {
  const r = await page.request.post('/__test/user', { data: user });
  expect(r.status()).toBe(204);
}

const allowedUser = { sub: 'u-kurator', email: ALLOWED_EMAIL, email_verified: true };

async function login(page: Page): Promise<void> {
  await setUser(page, allowedUser);
  await page.goto('/admin/');
  await expect(page.locator('#admin-new')).toBeVisible();
  await page.waitForFunction(() => (window as any).__zeitlinie?.lastDrawMs.length > 0);
}

const jump = (page: Page, text: string) => page.evaluate((t) => (window as any).__zeitlinie.jump(t) as boolean, text);

/** Wartet, bis eine Spur den Titel zeigt (Beschriftung ist ein Teil des Titels oder der ganze). */
async function expectShown(page: Page, title: string, shown = true): Promise<void> {
  await expect
    .poll(async () => (await placedLabels(page)).some((l) => l.includes(title)), { timeout: 10_000 })
    .toBe(shown);
}

async function entryIdByTitle(page: Page, title: string): Promise<number> {
  const items = (await (await page.request.get(`/admin/api/entries?text=${encodeURIComponent(title)}`)).json()) as {
    id: number;
    title: string;
  }[];
  const hit = items.find((e) => e.title === title);
  expect(hit, `Eintrag ${title}`).toBeDefined();
  return hit!.id;
}

/** Veröffentlichter Eintrag mit Detaildatei, über Manifest und Kacheln gesucht. */
async function publishedDetailPath(page: Page, id: number): Promise<string> {
  const m = (await (await page.request.get('/data/manifest.json')).json()) as Manifest;
  for (const [level, list] of Object.entries(m.tiles)) {
    for (const [index, , hash] of list) {
      const tile = (await (await page.request.get(`/data/tiles/${level}/${index}.${hash}.json`)).json()) as PubEntry[];
      const hit = tile.find((e) => e.id === id);
      if (hit) return `/data/entries/${id}.${hit.h}.json`;
    }
  }
  throw new Error(`Eintrag ${id} nicht veröffentlicht`);
}

/** Titel der veröffentlichten Einträge aus allen Kacheln (ein Eintrag kann in mehreren Stufen vorkommen). */
async function publishedTitles(page: Page): Promise<string[]> {
  const m = (await (await page.request.get('/data/manifest.json')).json()) as Manifest;
  const titles: string[] = [];
  for (const [level, list] of Object.entries(m.tiles)) {
    for (const [index, , hash] of list) {
      const tile = (await (await page.request.get(`/data/tiles/${level}/${index}.${hash}.json`)).json()) as PubEntry[];
      titles.push(...tile.map((e) => e.t));
    }
  }
  return titles;
}

/** Klickt den Marker des Eintrags; Spur und Zeichenfläche werden unmittelbar vor dem Klick neu gelesen. */
async function clickEntry(page: Page, id: number, title: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const l = (await lanes(page)).find((x) => x.placed.some((p) => p.id === id));
        const mk = l?.placed.find((p) => p.id === id);
        const box = await page.locator('#main-canvas').boundingBox();
        if (!l || !mk || !box) return '';
        await page.mouse.click(box.x + mk.x, box.y + l.top + mk.row * ROW_HEIGHT + ROW_HEIGHT / 2);
        return (await page.locator('#detail h2').textContent({ timeout: 1000 }).catch(() => '')) ?? '';
      },
      { timeout: 10_000 },
    )
    .toBe(title);
}

async function publishedDetail(page: Page, id: number): Promise<EntryDetail> {
  return (await (await page.request.get(await publishedDetailPath(page, id))).json()) as EntryDetail;
}

async function fillEntryForm(page: Page, f: { title?: string; start?: string; importance?: string }): Promise<void> {
  const dialog = page.getByRole('dialog');
  if (f.title !== undefined) await dialog.getByLabel('Titel', { exact: true }).fill(f.title);
  if (f.start !== undefined) await dialog.getByLabel('Beginn').fill(f.start);
  if (f.importance !== undefined) await dialog.getByLabel('Wichtigkeit (1–5)').fill(f.importance);
}

test('1: zugelassener Nutzer sieht Zeitlinie und Leiste', async ({ page }) => {
  await login(page);
  for (const name of ['Neuer Eintrag', 'Mehrere Einträge', 'Kategorien & Epochen', 'Abmelden']) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
  await expect(page.locator('#main-canvas')).toBeVisible();
});

test('2: nicht zugelassener Nutzer sieht „Kein Zugriff“', async ({ page }) => {
  await setUser(page, { sub: 'u-fremd', email: 'fremd@example.org', email_verified: true });
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible();
  await expect(page.locator('#admin-new')).toHaveCount(0);
});

test('3: neuer Eintrag „Top Gun“ (1986) erscheint und ist als Jahr gespeichert', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
  await fillEntryForm(page, { title: 'Top Gun', start: '1986', importance: '4' });
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await jump(page, '1986');
  await expectShown(page, 'Top Gun');

  const id = await entryIdByTitle(page, 'Top Gun');
  const detail = await publishedDetail(page, id);
  expect(detail.s).toEqual({ year: 1986, precision: 'jahr' });
});

test('4: bearbeiten, löschen; zweite Leseansicht übernimmt das neue Manifest ohne Fehler', async ({ page, context }) => {
  await login(page);
  await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
  await fillEntryForm(page, { title: 'Vorlaeufer', start: '1987', importance: '5' });
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await jump(page, '1987');
  await expectShown(page, 'Vorlaeufer');
  const id = await entryIdByTitle(page, 'Vorlaeufer');

  // Zweite Seite: Leseansicht desselben Servers, zeigt den Eintrag, bevor er gelöscht wird.
  // Die Prüfung nach dem Sichtbarwerden läuft erst nach 60 s; damit der Test nicht so lange wartet,
  // läuft die Uhr dieser Seite (performance.now) um 2 Minuten vor, als wäre der Tab so lange offen gewesen.
  const reader = await context.newPage();
  await reader.addInitScript(() => {
    const real = performance.now.bind(performance);
    (window as any).__skew = 0;
    performance.now = () => real() + (window as any).__skew;
  });
  const errors: string[] = [];
  reader.on('pageerror', (e) => errors.push(String(e)));
  reader.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await reader.goto('/#t=1987&s=10');
  await reader.waitForFunction(() => (window as any).__zeitlinie?.lastDrawMs.length > 0);
  await expectShown(reader, 'Vorlaeufer');

  // Bearbeiten: neuer Titel erscheint in der Spur.
  await page.bringToFront();
  await jump(page, '1987');
  await clickEntry(page, id, 'Vorlaeufer');
  await page.locator('#detail').getByRole('button', { name: 'Bearbeiten' }).click();
  await fillEntryForm(page, { title: 'Nachfolger' });
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectShown(page, 'Nachfolger');
  await expectShown(page, 'Vorlaeufer', false);

  // Löschen.
  await clickEntry(page, id, 'Nachfolger');
  const oldDetail = await publishedDetailPath(page, id);
  page.once('dialog', (d) => void d.accept());
  await page.locator('#detail').getByRole('button', { name: 'Löschen' }).click();
  await expectShown(page, 'Nachfolger', false);
  // Schonfrist: die alte Detaildatei bleibt für Leseansichten mit altem Manifest abrufbar.
  expect((await page.request.get(oldDetail)).status()).toBe(200);

  // Zweite Seite: nach dem Sichtbarwerden wird das neue Manifest übernommen, der Eintrag verschwindet.
  await reader.bringToFront();
  await reader.evaluate(() => {
    (window as any).__skew = 120_000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect
    .poll(
      async () => {
        await reader.evaluate(() => (window as any).__zeitlinie.requestDraw());
        return (await placedLabels(reader)).some((x) => x.includes('Nachfolger') || x.includes('Vorlaeufer'));
      },
      { timeout: 10_000 },
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test('5: Batch mit ungültiger Zeile speichert nichts, nach Korrektur alles', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Mehrere Einträge' }).click();
  const dialog = page.getByRole('dialog');
  while ((await dialog.locator('tbody tr').count()) < 3) await dialog.getByRole('button', { name: 'Zeile hinzufügen' }).click();
  const rows = dialog.locator('tbody tr');
  const data = [
    ['Batch Eins', '1980'],
    ['Batch Zwei', '32.13.1980'],
    ['Batch Drei', '1980'],
  ] as const;
  for (let i = 0; i < 3; i++) {
    await rows.nth(i).getByLabel('Titel').fill(data[i]![0]);
    await rows.nth(i).getByLabel('Start').fill(data[i]![1]);
    await rows.nth(i).getByLabel('Wichtigkeit (1–5)').fill('5');
  }
  await dialog.getByRole('button', { name: 'Alle speichern' }).click();
  await expect(rows.nth(1).locator('[aria-invalid="true"]')).not.toHaveCount(0);
  await expect(rows.nth(0).locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(rows.nth(2).locator('[aria-invalid="true"]')).toHaveCount(0);
  const stored = (await (await page.request.get('/admin/api/entries?text=Batch')).json()) as { title: string }[];
  expect(stored).toEqual([]);

  await rows.nth(1).getByLabel('Start').fill('1980');
  await dialog.getByRole('button', { name: 'Alle speichern' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const titles = ['Batch Drei', 'Batch Eins', 'Batch Zwei'];
  // Maßgeblich: alle drei sind gespeichert und veröffentlicht.
  const stored2 = (await (await page.request.get('/admin/api/entries?text=Batch')).json()) as { title: string }[];
  expect(stored2.map((e) => e.title).sort()).toEqual(titles);
  await expect.poll(async () => [...new Set(await publishedTitles(page))].filter((t) => titles.includes(t)).sort(), { timeout: 10_000 }).toEqual(titles);
  // Sichtbar: mindestens ein Eintrag der drei in den Spuren (Beschriftungen gleichzeitiger Einträge können sich verdecken).
  await jump(page, '1980');
  await expect
    .poll(async () => (await placedLabels(page)).some((l) => titles.some((t) => l.includes(t))), { timeout: 10_000 })
    .toBe(true);
});

test('6: neue Kategorie „Musik“ erscheint als Schalter in der Leseansicht', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Kategorien & Epochen' }).click();
  const manage = page.getByRole('dialog');
  await manage.getByRole('button', { name: 'Neue Kategorie' }).click();
  const form = page.getByRole('dialog').last();
  await form.getByLabel('ID').fill('musik');
  await form.getByLabel('Name').fill('Musik');
  await form.getByLabel('Symbol').fill('music');
  await form.getByLabel('Spur').fill('2');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(manage.getByText('Musik', { exact: true })).toBeVisible();
  await manage.getByRole('button', { name: 'Schließen' }).click();

  await expect
    .poll(
      async () => {
        const m = (await (await page.request.get('/data/manifest.json')).json()) as Manifest;
        return m.categories.some((c) => c.id === 'musik');
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  await page.goto('/');
  await expect(page.locator('#toggles').getByRole('button', { name: /Musik/ })).toBeVisible();
});

test('6b: neue Kategorie mit vorhandener ID wird abgelehnt und überschreibt nichts', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: 'Kategorien & Epochen' }).click();
  const manage = page.getByRole('dialog');
  await manage.getByRole('button', { name: 'Neue Kategorie' }).click();
  const form = page.getByRole('dialog').last();
  await form.getByLabel('ID').fill('filme');
  await form.getByLabel('Name').fill('Überschrieben');
  await form.getByLabel('Symbol').fill('x');
  await form.getByLabel('Spur').fill('3');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(form.getByText('Kategorie-ID existiert bereits')).toBeVisible();
  await form.getByRole('button', { name: 'Abbrechen' }).click();
  const list = (await (await page.request.get('/admin/api/categories')).json()) as { id: string; name: string }[];
  expect(list.find((c) => c.id === 'filme')?.name).not.toBe('Überschrieben');
});

test('7: Schreibzugriff mit fremdem Origin wird mit 403 abgelehnt', async ({ page }) => {
  await login(page);
  const r = await page.request.post('/admin/api/entries', {
    headers: { Origin: 'https://fremd.example' },
    data: { categoryId: 'filme', title: 'Fremd', start: { year: 2000, precision: 'jahr' }, importance: 3 },
  });
  expect(r.status()).toBe(403);
  const ok = await page.request.get('/admin/api/me');
  expect(ok.status()).toBe(200);
});

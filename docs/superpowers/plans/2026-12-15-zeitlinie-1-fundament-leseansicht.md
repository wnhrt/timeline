# Zeitlinie – Teil 1: Fundament und Leseansicht – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Datumsmodell, Datenbank, Veröffentlichung als statische Datenpakete und die vollständige Canvas-Leseansicht – befüllt über eine Seed-Datei, noch ohne Verwaltungsoberfläche.

**Architecture:** npm-Workspaces mit drei Paketen. `core` enthält reine Logik (Datum, Formatierung, Kachelplanung, veröffentlichte Formate). `server` hält SQLite und erzeugt per CLI die statischen Dateien. `viewer` ist eine Vite-App ohne Framework, die nur diese Dateien liest und auf Canvas zeichnet.

**Tech Stack:** Node 22, TypeScript (strict), npm-Workspaces, Vitest, better-sqlite3, tsx (CLI), Vite, Playwright (E2E).

**Spec:** `docs/specs/2026-12-15-zeitlinie-design.md`

**Gesamtvorhaben in drei Plänen** (jeder liefert lauffähige Software):
1. *Dieser Plan:* Fundament + Leseansicht (Abschnitte 7.2, 7.3, 7.5, 7.6, 7.8 der Spec).
2. Verwaltung: Login per OpenID Connect (Rauthy), Einträge/Kategorien/Epochen bearbeiten, Batch-Speichern, automatisches Veröffentlichen (7.7, 7.9).
3. Quellen: TMDB- und Wikidata-Adapter, Kandidatenliste, Bilder herunterladen und verkleinern (7.4).

## Global Constraints

- Sprache der Oberfläche: Deutsch.
- Kein JavaScript-`Date` für Achse oder Datumslogik (nur für `generatedAt`).
- Jahre astronomisch: 1 v. Chr. = 0, 2 v. Chr. = −1.
- Genauigkeiten exakt: `tag`, `monat`, `jahr`, `jahrzehnt`, `jahrhundert`, `jahrtausend`, `zehntausend`, `hunderttausend`, `million`, `zehn_millionen`, `hundert_millionen`, `milliarde`.
- Wichtigkeit: Ganzzahl 1–5.
- Ab 10.000 v. Chr. (Jahr ≥ −9999) Kalenderanzeige, davor „vor X Jahren“.
- Urknall: vor 13,8 Mrd. Jahren.
- Leseansicht lädt nichts von Drittanbietern (keine externen Schriften, Skripte, Bilder).
- Leistungsziele: 60 Bilder/s beim Scrollen/Zoomen; Sprung zu beliebigem Zeitpunkt < 300 ms bei warmem Cache; Erstaufruf bedienbar < 2 s.
- Kurator-Notizen werden nie veröffentlicht.

## Festlegungen dieses Plans (über die Spec hinaus)

- **Bezugsjahr für „vor X Jahren“:** 2000 (Konvention „b2k“). `vor N Jahren` ⇔ `year = 2000 − N`.
- **Grobe Genauigkeiten speichern die Mitte ihres Bereichs.** Bereich = `[year − unit/2, year + unit/2]`. „1980er“ wird als 1985/`jahrzehnt` gespeichert, „20. Jh.“ als 1950/`jahrhundert`. Einheiten: `jahrzehnt` 10, `jahrhundert` 100, `jahrtausend` 1000, `zehntausend` 1e4 … `milliarde` 1e9.
- **Kacheln:** Stufe L = 0…10, Kachelbreite `10^L` Jahre, Kachelindex `floor(t / 10^L)`. Stufe für sichtbare Spanne: `clamp(ceil(log10(span)) − 1, 0, 10)`.
- **Auswahl pro Stufe L ≥ 1:** Kachel in 20 Teilabschnitte geteilt; je (Kategorie, Teilabschnitt) die 2 wichtigsten Einträge (Wichtigkeit absteigend, dann id aufsteigend). Stufe 0 enthält alle Einträge.
- **Lange Zeiträume** (Breite ≥ 10 Jahre) liegen nicht in Kacheln, sondern in einer einzigen Datei `spans.<hash>.json`, die beim Start geladen wird.
- **Dateien:** `manifest.json` (nie gecacht), `spans.<hash>.json`, `tiles/<L>/<index>.<hash>.json`, `entries/<id>.<hash>.json` (Details). Hash = erste 10 Hex-Zeichen von SHA-1 des Inhalts. Veröffentlichen erzeugt alles im Speicher, schreibt nur fehlende Dateien und löscht verwaiste.
- **URL:** `#t=<Mitte>&s=<Spanne>&x=<ausgeblendete Kategorie-ids, kommagetrennt>`.
- **Kamera-Grenzen:** kleinste Spanne 7 Tage (`7/365.25`), größte `2 × 13.8e9`; Mitte zwischen `URKNALL − 0.1 × 13.8e9` und `aktuelles Jahr + 5`.

## Review Focus

1. Extrempunkte: Urknall, „heute“, ganz heraus- und ganz hineingezoomt – nie NaN, nie leere Achse, Kamera bleibt in den Grenzen.
2. Sehr dichtes Jahr (Hunderte Einträge einer Kategorie in einem Jahr): keine überlappenden Beschriftungen, Überzahl als „+N“ sichtbar.
3. Langer Zeitraum, dessen Anfang und Ende außerhalb des Bildes liegen (z. B. Jura): Balken wird trotzdem gezeichnet.
4. Ungültige Eingabe im Sprungfeld („32.13.1980“, „abc“, leer): kein Sprung, Hinweis am Feld.
5. Kachel lädt nicht (Netzwerkfehler/404): grobere Daten bleiben sichtbar, erneuter Versuch, keine Ausnahme.

---

### Task 1: Projektgerüst

**Files:**
- Create: `package.json` (Workspaces `packages/*`, Skripte `test`, `typecheck`), `tsconfig.base.json`, `.gitignore` (`node_modules`, `out`, `*.db`, `dist`, `test-results`)
- Create: `packages/core/package.json` (`"name": "@zeitlinie/core"`, `"exports": {".": "./src/index.ts"}`), `packages/core/src/index.ts`
- Create: `packages/server/package.json` (`@zeitlinie/server`, Abhängigkeiten `better-sqlite3`, `tsx`), `packages/viewer/package.json` (`@zeitlinie/viewer`, `vite`, `@playwright/test`)
- Test: `packages/core/test/smoke.test.ts`

Pakete importieren `@zeitlinie/core` direkt als TypeScript-Quelle (kein Build-Schritt für `core`).

- [ ] **Step 1:** Dateien anlegen, `npm install` ausführen. Erwartet: ohne Fehler.
- [ ] **Step 2:** Smoke-Test `import * as core from '@zeitlinie/core'; expect(core).toBeDefined()`. Run: `npm test`. Erwartet: PASS.
- [ ] **Step 3:** Run: `npm run typecheck` (`tsc -b` bzw. `tsc --noEmit` je Paket). Erwartet: keine Fehler.
- [ ] **Step 4:** Commit „Projektgerüst“.

---

### Task 2: Datumsmodell und Achsenposition

**Files:**
- Create: `packages/core/src/time.ts`
- Test: `packages/core/test/time.test.ts`

**Interfaces:**
- Produces:
  - `type Precision = 'tag'|'monat'|'jahr'|'jahrzehnt'|'jahrhundert'|'jahrtausend'|'zehntausend'|'hunderttausend'|'million'|'zehn_millionen'|'hundert_millionen'|'milliarde'`
  - `interface TimePoint { year: number; month?: number; day?: number; precision: Precision; approx?: boolean }`
  - `const B2K = 2000`, `const BIG_BANG_YEAR = 2000 - 13_800_000_000`
  - `unitOf(p: Precision): number` (Jahre; `tag`/`monat`/`jahr` → 1)
  - `isValidTimePoint(tp: TimePoint): boolean`
  - `axisRange(tp: TimePoint): [number, number]`, `axisCenter(tp: TimePoint): number`
  - `entryRange(s: TimePoint, e?: TimePoint): [number, number]` = `[axisRange(s)[0], axisRange(e ?? s)[1]]`

- [ ] **Step 1: Failing tests** in `time.test.ts`:
  - `axisRange({year:1980,precision:'jahr'})` → `[1980, 1981]`
  - `axisRange({year:1980,month:3,precision:'monat'})` → `[1980+2/12, 1980+3/12]`
  - `axisRange({year:1980,month:3,day:14,precision:'tag'})` → `[1980+73/366, 1980+74/366]` (Schaltjahr)
  - `axisRange({year:1981,month:3,day:14,precision:'tag'})` → `[1981+72/365, 1981+73/365]`
  - `axisRange({year:1985,precision:'jahrzehnt'})` → `[1980, 1990]`
  - `axisRange({year:2000-66e6,precision:'million'})` → `[2000-66e6-5e5, 2000-66e6+5e5]`
  - `axisCenter({year:BIG_BANG_YEAR,precision:'hundert_millionen'})` → `BIG_BANG_YEAR`
  - `isValidTimePoint`: false für `month:13`, `day:30` im Februar 1981, `day` ohne `month`, `precision:'tag'` ohne `day`, nicht-ganzzahliges `year`; true für Jahr 0 und `BIG_BANG_YEAR`
  - `entryRange({year:-500,precision:'jahr'},{year:-400,precision:'jahr'})` → `[-500, -399]`
- [ ] **Step 2:** Run: `npx vitest run packages/core/test/time.test.ts`. Erwartet: FAIL (Modul fehlt).
- [ ] **Step 3: Implementieren** in `time.ts`. Schaltjahr proleptisch gregorianisch auf astronomischen Jahren (Jahr 0 ist Schaltjahr). Für `jahr`/`monat`/`tag` Kalenderbereich, für gröbere Genauigkeiten `[year − unit/2, year + unit/2]`.
- [ ] **Step 4:** Run wie Step 2. Erwartet: PASS.
- [ ] **Step 5:** Commit „Datumsmodell und Achsenposition“.

---

### Task 3: Anzeige und Eingabe von Zeitpunkten

**Files:**
- Create: `packages/core/src/format.ts`, `packages/core/src/parse.ts`
- Test: `packages/core/test/format.test.ts`, `packages/core/test/parse.test.ts`

**Interfaces:**
- Consumes: `TimePoint`, `Precision`, `B2K`, `unitOf` aus Task 2
- Produces: `formatTimePoint(tp: TimePoint): string`, `formatYearsAgo(yearsAgo: number, unit: number): string`, `parseTimeInput(text: string): TimePoint | null`

- [ ] **Step 1: Failing tests** `formatTimePoint`:
  - `{1980,jahr}` → `"1980"`; `{1980,3,monat}` → `"März 1980"`; `{1980,3,14,tag}` → `"14. März 1980"`
  - `{1985,jahrzehnt}` → `"1980er"`; `{1950,jahrhundert}` → `"20. Jh."`; `{1500,jahrtausend}` → `"2. Jt."`
  - `{-499,jahr}` → `"500 v. Chr."`; `{0,jahr}` → `"1 v. Chr."`; `{-450,jahrhundert}` → `"5. Jh. v. Chr."`
  - `{-9999,jahr}` → `"10.000 v. Chr."`; `{-10000,jahrtausend}` → `"vor 12.000 Jahren"`
  - `{2000-66e6,million}` → `"vor 66 Mio. Jahren"`; `{2000-1.2e6,hunderttausend}` → `"vor 1,2 Mio. Jahren"`; `{BIG_BANG_YEAR,hundert_millionen}` → `"vor 13,8 Mrd. Jahren"`
  - `{1500,jahr,approx:true}` → `"ca. 1500"`
- [ ] **Step 2: Failing tests** `parseTimeInput` (Ergebnis exakt als `TimePoint`):
  - `"1980"` → `{year:1980,precision:'jahr'}`; `"ca. 1500"` → `{year:1500,precision:'jahr',approx:true}`
  - `"14.3.1980"` → `{1980,3,14,tag}`; `"März 1980"` → `{1980,3,monat}`
  - `"500 v. Chr."` → `{-499,jahr}`; `"1980er"` → `{1985,jahrzehnt}`; `"20. Jh."` → `{1950,jahrhundert}`; `"5. Jh. v. Chr."` → `{-450,jahrhundert}`
  - `"vor 66 Mio. Jahren"` → `{2000-66e6,million}`; `"vor 13,8 Mrd. Jahren"` → `{2000-13.8e9,hundert_millionen}`; `"vor 12.000 Jahren"` → `{-10000,jahrtausend}`
  - `null` für `""`, `"abc"`, `"32.13.1980"`, `"29.2.1981"`
  - Rundlauf: für jedes gültige Beispiel oben `parseTimeInput(formatTimePoint(x))` ergibt `x`.
- [ ] **Step 3:** Run: `npx vitest run packages/core/test/format.test.ts packages/core/test/parse.test.ts`. Erwartet: FAIL.
- [ ] **Step 4: Implementieren.** Monatsnamen deutsch, Tausenderpunkt, Dezimalkomma. Bei „vor N …“ ist die Genauigkeit die größte Zehnerpotenz, die N teilt (begrenzt auf 1e9); sie wird über die Einheiten aus Task 2 auf `Precision` abgebildet. Jahrhundert n. Chr. = `floor(year/100)+1`, v. Chr. = `floor((1−year)/100)+1` (Jahrtausend analog). Eingabe mit Jahrhundert/Jahrzehnt speichert die Bereichsmitte.
- [ ] **Step 5:** Run wie Step 3. Erwartet: PASS.
- [ ] **Step 6:** Commit „Anzeige und Eingabe von Zeitpunkten“.

---

### Task 4: Veröffentlichte Formate und Kachelplanung

**Files:**
- Create: `packages/core/src/published.ts`, `packages/core/src/tiles.ts`
- Test: `packages/core/test/tiles.test.ts`

**Interfaces:**
- Consumes: `TimePoint`, `entryRange`, `axisCenter`
- Produces:
  - `interface PubEntry { id: number; c: string; t: string; s: TimePoint; e?: TimePoint; i: number; th?: string; h: string }` (`th` = Vorschaubild-Pfad, `h` = Hash der Detaildatei)
  - `interface PubCategory { id: string; name: string; color: string; icon: string; lane: number }`
  - `interface PubEpoch { id: number; name: string; s: TimePoint; e: TimePoint; color: string; layer: 'kosmisch'|'geologisch'|'menschheit' }`
  - `interface Manifest { version: 1; generatedAt: string; categories: PubCategory[]; epochs: PubEpoch[]; spans: string; tiles: Record<string, [index: number, count: number, hash: string][]> }`
  - `interface EntryDetail { id: number; c: string; t: string; ot?: string; s: TimePoint; e?: TimePoint; d?: string; tags: string[]; src?: string; img?: string; th?: string; cr?: string; extra?: Record<string, unknown> }`
  - `const MAX_LEVEL = 10`, `SLOTS_PER_TILE = 20`, `TOP_PER_SLOT = 2`, `SPAN_MIN_WIDTH = 10`
  - `levelForSpan(span: number): number`, `tileWidth(level: number): number`, `tileIndex(t: number, level: number): number`, `tilesInRange(level: number, from: number, to: number): number[]`
  - `planTiles(entries: PubEntry[]): { spans: PubEntry[]; tiles: Map<number, Map<number, PubEntry[]>> }`

- [ ] **Step 1: Failing tests:**
  - `levelForSpan(50)` → 1; `levelForSpan(5)` → 0; `levelForSpan(0.01)` → 0; `levelForSpan(2.8e10)` → 10
  - `tileIndex(1980.5, 1)` → 198; `tileIndex(-0.5, 0)` → −1
  - Eintrag von −500 bis −400 landet in `spans`, in keiner Kachel
  - Punkt 1980 liegt auf Stufe 0 in Kachel 1980 und auf Stufe 3 in Kachel 1
  - Zeitraum 1979.5–1981.2 (Breite < 10) liegt auf Stufe 0 in Kacheln 1979, 1980, 1981
  - 300 Einträge einer Kategorie im Jahr 1980 (Wichtigkeit gemischt): Stufe 0 enthält alle 300; Stufe 1 enthält in Kachel 198 höchstens `20 × 2` dieser Kategorie, und das sind die wichtigsten pro Teilabschnitt (Gleichstand: kleinere id)
  - Zwei Kategorien im selben Teilabschnitt werden unabhängig ausgewählt
  - Leere Kacheln kommen in der Map nicht vor
- [ ] **Step 2:** Run: `npx vitest run packages/core/test/tiles.test.ts`. Erwartet: FAIL.
- [ ] **Step 3: Implementieren.** Punkte: Kachel über `axisCenter(s)`. Kurze Zeiträume: alle Kacheln, die sich mit `entryRange` überschneiden. Teilabschnitt über die Mitte des Eintrags, auf die Kachel begrenzt. Exporte in `index.ts` ergänzen.
- [ ] **Step 4:** Run wie Step 2. Erwartet: PASS.
- [ ] **Step 5:** Commit „Kachelplanung und veröffentlichte Formate“.

---

### Task 5: Datenbank und Repository

**Files:**
- Create: `packages/server/src/db/schema.sql`, `packages/server/src/db/open.ts`, `packages/server/src/db/repo.ts`
- Test: `packages/server/test/repo.test.ts`

**Interfaces:**
- Consumes: `TimePoint`, `isValidTimePoint`, `entryRange`
- Produces:
  - `openDb(path: string): Database` (wendet `schema.sql` an; `':memory:'` für Tests)
  - `interface CategoryInput { id: string; name: string; color: string; icon: string; lane: number; source: string; fieldsSchema?: object; defaultSort?: string }`
  - `interface EntryInput { categoryId: string; title: string; originalTitle?: string; start: TimePoint; end?: TimePoint; importance: number; description?: string; curatorNote?: string; imageFile?: string; thumbFile?: string; imageSourceUrl?: string; imageCredit?: string; source?: string; externalId?: string; sourceUrl?: string; tags?: string[]; extra?: Record<string, unknown> }`
  - `interface EpochInput { name: string; start: TimePoint; end: TimePoint; color: string; layer: 'kosmisch'|'geologisch'|'menschheit' }`
  - `class ValidationError extends Error { field: string }`
  - `upsertCategory(db, c: CategoryInput): void`, `insertEntry(db, e: EntryInput): number`, `insertEpoch(db, e: EpochInput): number`
  - `listCategories(db): CategoryInput[]`, `listEntries(db): (EntryInput & { id: number })[]`, `listEpochs(db): (EpochInput & { id: number })[]`

Tabellen `categories`, `entries`, `epochs` mit den Feldern der Spec 7.3. Zeitpunkte als Spalten `start_year INTEGER, start_month, start_day, start_precision TEXT, start_approx INTEGER` (Ende analog, nullbar). `UNIQUE(source, external_id)`, Index `(category_id, start_year)`, `CHECK(importance BETWEEN 1 AND 5)`. `tags`, `extra` und `fields_schema` als JSON-Text, `created_at`/`updated_at` als ISO-Text.

- [ ] **Step 1: Failing tests:**
  - Eintrag einfügen und lesen ergibt dieselben Felder (inkl. `start.year = BIG_BANG_YEAR`, Tags, Extra)
  - `ValidationError` mit `field`: `importance` 0 oder 6 → `'importance'`; ungültiger Zeitpunkt → `'start'`; Ende vor Anfang → `'end'`; unbekannte Kategorie → `'categoryId'`; leerer Titel → `'title'`
  - Zweiter Eintrag mit gleicher `(source, externalId)` → `ValidationError` `'externalId'`
  - `curatorNote` wird gespeichert und von `listEntries` geliefert (Veröffentlichung filtert es, Task 6)
- [ ] **Step 2:** Run: `npx vitest run packages/server/test/repo.test.ts`. Erwartet: FAIL.
- [ ] **Step 3: Implementieren** mit better-sqlite3 (synchron, vorbereitete Anweisungen).
- [ ] **Step 4:** Run wie Step 2. Erwartet: PASS.
- [ ] **Step 5:** Commit „Datenbank und Repository“.

---

### Task 6: Veröffentlichen, Seed und synthetische Daten

**Files:**
- Create: `packages/server/src/publish.ts`, `packages/server/src/cli/seed.ts`, `packages/server/src/cli/publish.ts`, `packages/server/src/cli/synthetic.ts`
- Create: `packages/server/fixtures/dev-seed.json` (Kategorien `filme` und `ereignisse`, etwa 10 Epochen von kosmisch bis menschheitsgeschichtlich, etwa 40 Einträge vom Urknall bis heute, darunter Jura als langer Zeitraum und ein Jahr mit 30 Filmen)
- Test: `packages/server/test/publish.test.ts`

**Interfaces:**
- Consumes: Repository (Task 5), `planTiles`, Formate (Task 4)
- Produces:
  - `publish(db: Database, outDir: string, now?: () => string): { written: number; deleted: number; manifest: Manifest }`
  - Seed-Dateiformat: `{ categories: CategoryInput[]; epochs: EpochInput[]; entries: EntryInput[] }`
  - Skripte in `packages/server/package.json`: `seed <db> <seed.json>`, `publish <db> <outDir>`, `synthetic <out.json> [--perYear 300] [--from 1900] [--to 2026] [--deep 3000]`

- [ ] **Step 1: Failing tests** (Temp-Verzeichnis, In-Memory-DB mit `dev-seed.json`):
  - Nach `publish` existiert `manifest.json`. Jede im Manifest genannte Kachel-, Spans- und Detaildatei existiert, ihr Name enthält den Hash ihres Inhalts, und die Anzahl in `tiles` stimmt mit der Datei überein.
  - Kein veröffentlichter Inhalt (rekursiv über alle Dateien) enthält den Text einer `curatorNote`.
  - Zweites `publish` ohne Änderung → `written === 1` (nur `manifest.json`), `deleted === 0`
  - Wichtigkeit eines Eintrags ändern und erneut veröffentlichen → alte Kacheldatei gelöscht (`deleted > 0`), neue vorhanden
  - Jura (Zeitraum) steht in der Spans-Datei, nicht in Kacheln
- [ ] **Step 2:** Run: `npx vitest run packages/server/test/publish.test.ts`. Erwartet: FAIL.
- [ ] **Step 3: Implementieren.** `publish` baut `PubEntry`, `EntryDetail`, Kacheln und Manifest im Speicher. Es schreibt nur Dateien, die noch nicht existieren, `manifest.json` immer zuletzt, und löscht danach Dateien unter `outDir`, die das Manifest nicht mehr nennt. `synthetic` erzeugt reproduzierbar (fester Seed für den Zufallsgenerator) gleichmäßig verteilte Filme und Ereignisse mit gemischter Wichtigkeit, dazu `--deep` Einträge zwischen Urknall und 10.000 v. Chr.
- [ ] **Step 4:** Run wie Step 2. Erwartet: PASS.
- [ ] **Step 5:** Manuell prüfen. Erwartet: 0 bei beiden Befehlen, `out/data/manifest.json` vorhanden.

```bash
npm run seed -w @zeitlinie/server -- out/dev.db packages/server/fixtures/dev-seed.json
```

```bash
npm run publish -w @zeitlinie/server -- out/dev.db out/data
```

- [ ] **Step 6:** Commit „Veröffentlichen, Seed, synthetische Daten“.

---

### Task 7: Kamera, Achsenteilung, URL-Zustand, Übersichtsabbildung

**Files:**
- Create: `packages/viewer/src/camera.ts`, `packages/viewer/src/ticks.ts`, `packages/viewer/src/urlState.ts`, `packages/viewer/src/overview.ts`
- Test: `packages/viewer/test/camera.test.ts`, `ticks.test.ts`, `urlState.test.ts`, `overview.test.ts`

**Interfaces:**
- Consumes: `BIG_BANG_YEAR`, `formatTimePoint`, `formatYearsAgo`
- Produces:
  - `const MIN_SPAN = 7/365.25`, `MAX_SPAN = 2 * 13.8e9`
  - `class Camera { constructor(width: number, currentYear: number); center: number; span: number; width: number; toX(t: number): number; toT(x: number): number; setView(center: number, span: number): void; zoomAt(x: number, factor: number): void; panBy(dx: number): void }` – jede Änderung begrenzt Spanne und Mitte (Grenzen siehe Festlegungen)
  - `interface Tick { t: number; label: string; major: boolean }`, `ticks(cam: Camera): Tick[]` – Schrittweite aus 1 Tag, 7 Tage, 1 Monat, 3 Monate und `{1,2,5} × 10^k` Jahren, kleinste mit Abstand ≥ 90 px
  - `interface ViewState { center: number; span: number; hidden: string[] }`, `encodeState(s: ViewState): string`, `decodeState(hash: string): Partial<ViewState>`
  - `overviewX(t: number, width: number, nowYear: number): number`, `overviewT(x: number, width: number, nowYear: number): number` – Abstand zu `nowYear + 1` logarithmisch, Urknall bei x = 0, Gegenwart bei x = width

- [ ] **Step 1: Failing tests:**
  - Kamera: `zoomAt(x, f)` hält den Zeitpunkt unter `x` fest (Toleranz 1e-9 relativ). `setView(0, 1e-6)` → `span === MIN_SPAN`. `setView(BIG_BANG_YEAR*10, 1e12)` → Spanne und Mitte begrenzt. `toT(toX(t)) ≈ t` für t = 1980.2 und t = BIG_BANG_YEAR.
  - Ticks: bei Breite 1200 und Spanne 50 Jahre Schritt 5 Jahre mit Beschriftung „1980“. Bei Spanne 0,1 Jahre Monats- oder Tagesbeschriftung („März 1980“). Bei Mitte −66e6 und Spanne 1e8 Beschriftungen der Form „vor … Mio. Jahren“. Für alle Spannen von MIN_SPAN bis MAX_SPAN (Faktor 10): ≥ 2 Ticks, keine NaN.
  - URL: `decodeState(encodeState(s))` ergibt `s`. `decodeState('#t=abc')` → `{}`. Unbekannte Schlüssel werden ignoriert.
  - Übersicht: `overviewX(BIG_BANG_YEAR, 1000, 2026) ≈ 0`, `overviewX(2026, 1000, 2026) ≈ 1000`, Rundlauf über `overviewT`, streng monoton steigend.
- [ ] **Step 2:** Run: `npx vitest run packages/viewer/test`. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren. Run wie Step 2. Erwartet: PASS.
- [ ] **Step 4:** Commit „Kamera, Achse, URL-Zustand, Übersicht“.

---

### Task 8: Kachel-Lader

**Files:**
- Create: `packages/viewer/src/tileLoader.ts`
- Test: `packages/viewer/test/tileLoader.test.ts`

**Interfaces:**
- Consumes: `Manifest`, `PubEntry`, `levelForSpan`, `tilesInRange`, `Camera`
- Produces: `class TileLoader { constructor(manifest: Manifest, fetchJson: (path: string) => Promise<unknown>, opts?: { cacheSize?: number; retryDelaysMs?: number[] }); ensure(cam: Camera): void; visible(cam: Camera): PubEntry[]; onChange(cb: () => void): void }`. Standardwerte: `cacheSize` 400 Kacheln (LRU), `retryDelaysMs` `[2000, 5000, 10000]`.

Regeln: `ensure` fordert nur Kacheln an, die im Manifest stehen. Es lädt den sichtbaren Bereich plus eine Bildschirmbreite links und rechts vor. `visible` liefert sofort die feinste vollständig geladene Abdeckung, zur Not aus gröberen Stufen. Einträge sind nach id entdoppelt.

- [ ] **Step 1: Failing tests** (gefälschtes `fetchJson`, gesteuerte Promises, Fake-Timer):
  - Keine Anfrage für Kacheln, die nicht im Manifest stehen
  - Vor dem Laden der feinen Stufe liefert `visible` die geladenen Einträge der gröberen Stufe; danach die feinen; `onChange` wird aufgerufen
  - Fehlgeschlagene Anfrage: kein Fehler nach außen, Wiederholung nach 2000 ms, gröbere Daten bleiben in `visible`
  - Cache-Grenze: bei `cacheSize: 2` wird die am längsten unbenutzte Kachel verworfen
  - Ein Eintrag, der in zwei Kacheln liegt (kurzer Zeitraum), erscheint in `visible` einmal
- [ ] **Step 2:** Run: `npx vitest run packages/viewer/test/tileLoader.test.ts`. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren. Run wie Step 2. Erwartet: PASS.
- [ ] **Step 4:** Commit „Kachel-Lader“.

---

### Task 9: Spur-Layout, Trefferprüfung und Zeichnen

**Files:**
- Create: `packages/viewer/src/layout.ts`, `packages/viewer/src/renderer.ts`
- Test: `packages/viewer/test/layout.test.ts`

**Interfaces:**
- Consumes: `Camera`, `PubEntry`, `PubEpoch`, `PubCategory`, `entryRange`, `axisCenter`, `ticks`
- Produces:
  - `interface Placed { id: number; x: number; x2?: number; row: number; label?: string; fuzzy: boolean }` (`x2` bei Zeiträumen; `fuzzy`, wenn die Unschärfe ≥ 4 px breit ist)
  - `interface Overflow { x: number; count: number }`
  - `layoutLane(entries: PubEntry[], cam: Camera, rows: number): { placed: Placed[]; overflow: Overflow[] }`
  - `hitTest(placed: Placed[], laneTop: number, rowHeight: number, x: number, y: number): number | null`
  - `interface Scene { cam: Camera; categories: PubCategory[]; hidden: Set<string>; epochs: PubEpoch[]; entries: PubEntry[]; spans: PubEntry[]; nowYear: number }`
  - `draw(ctx: CanvasRenderingContext2D, scene: Scene): { lanes: { categoryId: string; top: number; placed: Placed[] }[] }`

Layout-Regeln: Marker sind 8 px breit, Zeiträume Balken von `x` bis `x2`, an den Bildrand abgeschnitten. Wichtigere Einträge zuerst in die oberste freie Zeile. Eine Beschriftung erscheint nur, wenn sie bis zum nächsten Marker derselben Zeile passt. Einträge ohne Platz werden gezählt und als „+N“ an der Stelle des ersten verdrängten Eintrags gebündelt (Bündel unter 40 px Abstand zusammengefasst). `draw` zeichnet in dieser Reihenfolge: Epochenbänder, Achse mit Ticks, Spuren je sichtbarer Kategorie (nach `lane`), Zeiträume, Marker, „+N“, Linie für „heute“. Farben, Maße und Schrift entscheidet der Builder (Systemschrift).

- [ ] **Step 1: Failing tests:**
  - 300 Einträge im selben Jahr bei Spanne 5 Jahre, `rows: 4`: Marker in derselben Zeile überlappen sich nicht, platzierte Einträge plus Summe aller `overflow.count` ergeben 300, bei Konkurrenz um Platz werden wichtigere bevorzugt
  - Zeitraum −201e6 bis −145e6 bei Mitte −170e6 und Spanne 1e6 (Anfang und Ende außerhalb): wird mit `x ≤ 0` und `x2 ≥ width` platziert
  - Ein Punkt mit Genauigkeit `million` bei Spanne 1e7 → `fuzzy: true`; bei Spanne 1e9 → `fuzzy: false`
  - `hitTest` trifft einen Marker in seiner Mitte, ±4 px, und liefert `null` daneben
- [ ] **Step 2:** Run: `npx vitest run packages/viewer/test/layout.test.ts`. Erwartet: FAIL.
- [ ] **Step 3:** `layout.ts` implementieren. Run wie Step 2. Erwartet: PASS.
- [ ] **Step 4:** `renderer.ts` implementieren (geprüft über die E2E-Tests in Task 10).
- [ ] **Step 5:** Commit „Spur-Layout und Zeichnen“.

---

### Task 10: Leseansicht zusammensetzen

**Files:**
- Create: `packages/viewer/index.html`, `packages/viewer/src/main.ts`, `packages/viewer/src/input.ts`, `packages/viewer/src/details.ts`, `packages/viewer/src/style.css`, `packages/viewer/vite.config.ts`
- Create: `packages/viewer/playwright.config.ts`, `packages/viewer/e2e/viewer.spec.ts`, `packages/viewer/e2e/global-setup.ts`
- Test: `packages/viewer/e2e/viewer.spec.ts`

**Interfaces:**
- Consumes: alles aus Task 7–9, `parseTimeInput`, `formatTimePoint`, `EntryDetail`
- Produces: die Seite. Daten unter `/data/` (Vite: `publicDir: '../../out'`). Für Tests: `window.__zeitlinie = { cam: Camera; lastDrawMs: number[]; lanes(): ReturnType<typeof draw>['lanes']; jump(text: string): boolean }` (`jump` nutzt dieselbe Logik wie das Sprungfeld). Der Query-Parameter `?data=<name>` wählt das Datenverzeichnis `/<name>/data/`, Standard `/data/`.

Aufbau der Seite:
- **Oben:** Übersichtsleiste (Canvas, logarithmisch, Epochen, Dichte aus `manifest.tiles`, markierter Ausschnitt; ein Klick springt dorthin). Daneben das Sprungfeld mit Platzhalter „1980, 500 v. Chr., vor 66 Mio. Jahren“ und Kategorie-Schalter.
- **Mitte:** Haupt-Canvas mit `devicePixelRatio`. Zeichnen nur per `requestAnimationFrame`, wenn sich etwas geändert hat.
- **Rechts bzw. unten auf schmalen Bildschirmen:** Detailbereich (HTML), lädt `entries/<id>.<h>.json`.
- **Darunter:** einklappbare Listenansicht der sichtbaren Einträge (HTML, für Screenreader).
- **Fußbereich:** Quellenhinweise TMDB und Wikidata.

Bedienung (`input.ts`):
- Mausrad oder Trackpad zoomt um den Zeiger, waagerechtes Scrollen und Ziehen verschieben.
- Pfeiltasten verschieben um 10 % der Spanne, `+`/`−` zoomen um Faktor 1,5.
- Touch: Wischen verschiebt, Zwei-Finger-Geste zoomt.
- Jede Ansicht wird nach 300 ms Ruhe per `history.replaceState` in den Hash geschrieben. Beim Laden wird der Hash gelesen, ohne Hash gilt Mitte 1950, Spanne 200.

- [ ] **Step 1: Failing E2E-Tests.** `global-setup.ts` legt eine DB aus `dev-seed.json` an und veröffentlicht nach `out/data`. Playwright startet `vite` als `webServer`. Ist `PW_CHROMIUM_PATH` gesetzt, wird es als `executablePath` übergeben. Fälle:
  - Laden mit `#t=1980&s=10`: Spur „Filme“ hat platzierte Einträge, „+N“ ist sichtbar im dichten Jahr, keine Konsolenfehler
  - Sprungfeld „vor 66 Mio. Jahren“ + Enter: `cam.center ≈ 2000 − 66e6`, Hash enthält `t=`
  - Sprungfeld „32.13.1980“: Kamera unverändert, Feld hat `aria-invalid="true"` und einen Hinweistext
  - Klick auf die Mitte des ersten platzierten Markers: Detailbereich zeigt dessen Titel und das formatierte Datum
  - Kategorie „Filme“ ausschalten: keine Filme-Spur, Hash enthält `x=filme`; Neuladen behält das bei
  - Ganz herauszoomen (60 × `-`): Achse hat Ticks, Urknall-Epoche ist sichtbar, keine Fehler; ganz hineinzoomen: Tagesbeschriftung
  - Kachelanfragen per `page.route` mit Fehler beantworten: grobe Ansicht bleibt gefüllt, keine Seitenfehler
  - Ein Zeitraum (Jura) bei `#t=-170000000&s=1000000` ist als Balken sichtbar (über `lanes()`)
- [ ] **Step 2:** Run: `npx playwright test --trace off` (im Paket `viewer`). Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Run wie Step 2. Erwartet: alle PASS.
- [ ] **Step 5:** Commit „Leseansicht“.

---

### Task 11: Leistungsprüfung

**Files:**
- Create: `packages/viewer/e2e/perf.spec.ts`, `packages/viewer/e2e/perf-setup.ts`

**Interfaces:**
- Consumes: `synthetic` (Task 6), `window.__zeitlinie`

- [ ] **Step 1: Test schreiben.**
  - `perf-setup.ts` erzeugt mit `synthetic --perYear 300 --from 1900 --to 2026 --deep 3000` eine DB und veröffentlicht nach `out/perf/data`. Die Seite läuft mit `?data=perf`, `main.ts` liest dann `/perf/data/`.
  - Bei 1280×800 führt der Test 240 programmatische Schritte aus (Zoom um 1980 von Spanne 1e10 bis 1 Jahr und zurück, dazwischen Verschieben). Gemessen wird `lastDrawMs`.
  - Erwartet: Median < 8 ms, 95. Perzentil < 16 ms.
  - Sprungtest: nach `jump('1980')` mit warmem Cache ist `lanes()` innerhalb von 300 ms gefüllt.
  - Erstaufruf: vom Seitenstart bis zum ersten gefüllten Zeichnen < 2000 ms.
- [ ] **Step 2:** Run: `npx playwright test e2e/perf.spec.ts --trace off`. Erwartet: PASS. Wenn nicht: Engstelle profilieren und beheben (Layout-Caching pro Kamera-Stufe, Text-Messungen cachen, Kachel-Einträge nach Zeit sortiert vorhalten), dann erneut ausführen.
- [ ] **Step 3:** Commit „Leistungsprüfung“.

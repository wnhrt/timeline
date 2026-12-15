# Zeitlinie – Teil 2: Verwaltung – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Verwaltungsserver mit Login über OpenID Connect (Rauthy). Der Kurator legt darüber Einträge, Kategorien und Epochen an, bearbeitet und löscht sie, einzeln oder als Batch, direkt auf der Zeitlinie. Jede Änderung wird automatisch veröffentlicht.

**Architecture:** `packages/server` bekommt einen HTTP-Server (Hono auf Node). Er liefert die gebaute Leseansicht und `out/public/data` aus. Unter `/admin` liegen die Verwaltungsseite und eine JSON-API, beide nur mit Sitzung. Die Verwaltungsseite ist ein zweiter Einstieg der Vite-App (`admin.html`). Sie startet dieselbe Zeitlinie wie die Leseansicht und legt Bearbeitungsfunktionen darüber. Nach jedem Schreibzugriff ruft der Server verzögert `publish()` aus Teil 1 auf.

**Tech Stack:** Teil 1 (Node 22, TypeScript strict, better-sqlite3, Vite, Vitest, Playwright 1.63.0) plus `hono`, `@hono/node-server`, `openid-client` (v6), `jose` (nur Tests und Entwicklungs-Anbieter).

**Spec:** `docs/specs/2026-12-15-zeitlinie-design.md`, vor allem Abschnitte 7.3, 7.7 und 7.9. Baut auf `docs/superpowers/plans/2026-12-15-zeitlinie-1-fundament-leseansicht.md` auf.

**Branch:** `zeitlinie-2-verwaltung`, abgezweigt von `zeitlinie-1-fundament-leseansicht`. Teil 3 (Quellen) zweigt von diesem Branch ab.

## Global Constraints

- Alle Festlegungen aus Teil 1 gelten weiter: Oberfläche Deutsch, kein JS-`Date` für Datumslogik, astronomische Jahre, die zwölf Genauigkeiten, Wichtigkeit 1–5, Kurator-Notizen werden nie veröffentlicht.
- Jahre, Monate und Tage sind immer exakt angebbar, z. B. „1986“ = Jahr 1986 mit Genauigkeit `jahr`. **[Entscheidung Nutzer]**
- Login: Authorization Code Flow mit PKCE (S256), vertraulicher Client; das Client-Secret liegt nur auf dem Server.
- Zugelassen ist nur, wer in `ADMIN_ALLOWED` steht: E-Mail-Adresse (gilt nur mit `email_verified = true`) oder `sub:<wert>`. Alle anderen sehen „Kein Zugriff“.
- Sitzungs-Cookie: `HttpOnly`, `SameSite=Lax`, `Path=/admin`. `Secure` wird gesetzt, wenn `OIDC_REDIRECT_URL` mit `https:` beginnt.
- Rauthy-Daten (Issuer, Client, Nutzerliste) konfiguriert der Nutzer selbst. Code und Tests verwenden nur einen nachgebildeten Anbieter; es werden keine echten Rauthy-Werte eingetragen.
- Die Leseansicht braucht keine Anmeldung und bleibt ohne Verwaltungsserver lauffähig (statische Dateien).
- Die Verwaltungsseite lädt nichts von Drittanbietern.

## Festlegungen dieses Plans (über die Spec hinaus)

- **Umgebungsvariablen** (Pflicht: die `OIDC_*`-Variablen und `ADMIN_ALLOWED`):
  - `OIDC_ISSUER`: Issuer-URL des Anbieters; die Discovery läuft über `/.well-known/openid-configuration`.
  - `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`.
  - `OIDC_REDIRECT_URL`: muss auf `/admin/auth/callback` enden. Ihr Origin gilt als Origin der Verwaltung.
  - `ADMIN_ALLOWED`: kommagetrennt, z. B. `kurator@example.org,sub:1234`.
  - `ZEITLINIE_DB` (Standard `out/db/zeitlinie.db`), `ZEITLINIE_PUBLIC` (Standard `out/public`; Daten in `<public>/data`), `ZEITLINIE_VIEWER_DIST` (Standard `packages/viewer/dist`), `HOST` (Standard `127.0.0.1`), `PORT` (Standard `8787`).
- **Sitzungen** liegen in SQLite. Das Cookie `zl_session` enthält 32 Zufallsbytes (base64url). Gespeichert wird nur ihr SHA-256. Feste Laufzeit 12 Stunden, keine Verlängerung.
- **Login-Zustand** (state, PKCE-Verifier, nonce, Rücksprungziel) liegt in SQLite. Er gilt 10 Minuten und nur einmal. Das Rücksprungziel muss mit `/admin/` beginnen, sonst wird `/admin/` verwendet.
- **CSRF:** Jede Anfrage unter `/admin`, die nicht `GET` oder `HEAD` ist, braucht einen `Origin`-Header gleich dem Verwaltungs-Origin, sonst 403. Die API nimmt nur `application/json` an.
- **Abmelden:** `POST /admin/logout` löscht die Sitzung. Hat der Anbieter einen `end_session_endpoint`, folgt eine Weiterleitung dorthin mit `id_token_hint` und `post_logout_redirect_uri = <Origin>/`, sonst nach `/`.
- **Auslieferung:**
  - `/data/*` kommt aus `<public>/data`. `manifest.json` mit `Cache-Control: no-store`, Dateien mit Hash im Namen mit `public, max-age=31536000, immutable`.
  - `/admin/` liefert `admin.html` aus dem Viewer-Build, nur mit Sitzung (sonst Weiterleitung zum Login).
  - Alles andere kommt aus dem Viewer-Build.
  - Ein vorgeschalteter Webserver darf `/data` und die Leseansicht auch selbst ausliefern.
- **Automatisches Veröffentlichen:** 300 ms nach der letzten Änderung, nie zwei Läufe gleichzeitig, einmal beim Serverstart.
- **Datenbank-Migration** über `PRAGMA user_version`:
  - Version 1 ergänzt bei Einträgen die Spalten `axis_from REAL`, `axis_to REAL` (`entryRange` aus core, Index auf `axis_from`) und füllt bestehende Zeilen nach.
  - Außerdem legt sie die Tabellen `sessions` und `login_states` an.
- **Kategorie-IDs:** `^[a-z0-9-]{1,32}$` (sie stehen in der URL der Leseansicht).
- **Batch:** Alle Zeilen werden vorab geprüft, auch auf Dubletten innerhalb des Batches. Bei einem Fehler wird nichts gespeichert. Die Antwort ist `422 { errors: [{ index, field, message }] }`. Sonst wird alles in einer Transaktion gespeichert.
- **Zeitfeld der Formulare:** Freitext über `parseTimeInput` aus core, darunter die erkannte Deutung über `formatTimePoint` („1986“ → „1986“, Genauigkeit Jahr). Dazu ein Kästchen „ca.“. Nicht erkannte Eingaben verhindern das Speichern.

## Review Focus

1. **Abgelaufene oder fremde Sitzung, wiederverwendeter oder unbekannter `state`, manipuliertes Cookie:** kein Zugriff, verständliche deutsche Meldung, keine Ausnahme im Log. Test in Task 3.
2. **Batch mit einer ungültigen Zeile oder einer Dublette** (auch zweimal dieselbe Quelle und externe ID im selben Batch): nichts wird gespeichert, jede fehlerhafte Zeile ist markiert. Test in Task 4 (API) und Task 8 (Oberfläche).
3. **„1986“ im Zeitfeld:** Wird als Jahr 1986 mit Genauigkeit `jahr` gespeichert, nicht als Jahrzehnt. „1980er“ wird zu `jahrzehnt`, „32.13.1980“ zu einem Feldfehler. Test in Task 6.
4. **Eintrag löschen, während eine Leseansicht ihn noch zeigt:** Die alte Detaildatei bleibt über die Schonfrist aus Teil 1 abrufbar, und die Leseansicht übernimmt das neue Manifest. Test in Task 8.
5. **Offener Rücksprung:** `return=https://fremd.example` oder `return=//fremd` führt nach dem Login auf `/admin/`. Test in Task 3.

---

### Task 1: Datenbank – Migration, Bearbeiten, Löschen, Suchen, Batch

**Files:**
- Modify: `packages/server/src/db/open.ts`, `packages/server/src/db/repo.ts`
- Create: `packages/server/src/db/migrate.ts`
- Test: `packages/server/test/repo.test.ts` (erweitern), `packages/server/test/migrate.test.ts`

**Interfaces:**
- Consumes: `entryRange` aus `@zeitlinie/core`, bestehende Repository-Funktionen.
- Produces:
  - `migrate(db): void`: wird in `openDb` nach `schema.sql` aufgerufen und ist idempotent.
  - `class NotFoundError extends Error`.
  - `validateEntry(db, e: EntryInput): void`: wirft `ValidationError`. `insertEntry` nutzt sie.
  - `getEntry(db, id): AdminEntry | undefined` mit `type AdminEntry = EntryInput & { id: number; createdAt: string; updatedAt: string }`.
  - `searchEntries(db, q: { text?: string; from?: number; to?: number; categoryId?: string; limit?: number }): AdminEntry[]`: Achsenbereich überlappend, Titel/Originaltitel per `LIKE`, sortiert nach `axis_from`. `limit` hat den Standard 100 und höchstens 500.
  - `findBySource(db, source: string, externalIds: string[]): Map<string, number>`, abgebildet als externe ID → Eintrags-ID.
  - `updateEntry(db, id, e: EntryInput): void`: ersetzt alle Felder, behält `created_at`, setzt `updated_at`, wirft `NotFoundError`.
  - `deleteEntry(db, id): boolean`.
  - `insertEntries(db, list: EntryInput[]): number[] | { errors: { index: number; field: string; message: string }[] }`.
  - `updateEpoch(db, id, e: EpochInput): void`, `deleteEpoch(db, id): boolean`.
  - `deleteCategory(db, id): void`: wirft `ValidationError('id', 'Kategorie enthält noch Einträge')`, wenn die Kategorie noch Einträge hat.
  - `upsertCategory` prüft zusätzlich das ID-Muster.

- [ ] **Step 1: Failing tests**
  - Migration:
    - Eine DB, angelegt mit dem `schema.sql` aus Teil 1 und einem Eintrag, hat nach `openDb` `user_version = 1`.
    - `axis_from`/`axis_to` des Eintrags entsprechen `entryRange`.
    - Ein zweites `openDb` ändert nichts.
  - `updateEntry` ändert den Titel. `created_at` bleibt gleich, `updated_at` ist ≥ dem alten Wert. Bei unbekannter ID wird `NotFoundError` geworfen.
  - `searchEntries({ from: 1980, to: 1990 })` findet einen Eintrag von 1986 (`jahr`) und einen Zeitraum 1970–1985. Einen Eintrag von 1995 findet die Suche nicht.
  - `searchEntries({ text: 'blade' })` findet „Blade Runner“.
  - `insertEntries` mit drei Zeilen, deren zweite die Wichtigkeit 9 hat, liefert `{ errors: [{ index: 1, field: 'importance', … }] }`; danach liegen 0 Einträge in der DB.
  - `insertEntries` mit zweimal `source: 'tmdb', externalId: '78'` liefert einen Fehler bei Index 1, Feld `externalId`.
  - `deleteCategory` einer Kategorie mit Einträgen wirft. Ohne Einträge wird die Kategorie gelöscht.
  - `upsertCategory({ id: 'Filme!' … })` wirft mit Feld `id`.
- [ ] **Step 2:** Run: `npx vitest run packages/server/test`. Erwartet: die neuen Tests schlagen fehl.
- [ ] **Step 3:** Implementieren. `axis_from`/`axis_to` werden in `insertEntry`/`updateEntry` immer mitgeschrieben. Die Migrationen sind eine Liste von Funktionen, Index = Version − 1.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: alles grün; auch die Tests aus Teil 1 laufen weiter.
- [ ] **Step 5:** Commit „Datenbank: Migration, Bearbeiten, Löschen, Suche, Batch“.

---

### Task 2: Konfiguration und automatisches Veröffentlichen

**Files:**
- Create: `packages/server/src/admin/config.ts`, `packages/server/src/admin/publisher.ts`
- Test: `packages/server/test/config.test.ts`, `packages/server/test/publisher.test.ts`

**Interfaces:**
- Produces:
  - `type Allowed = { email: string } | { sub: string }`
  - `interface AdminConfig { dbPath: string; publicDir: string; viewerDist: string; host: string; port: number; origin: string; oidc: { issuer: string; clientId: string; clientSecret: string; redirectUrl: string; allowInsecureHttp: boolean }; allowed: Allowed[]; secureCookie: boolean }`
  - `loadConfig(env: Record<string, string | undefined>, cwd: string): AdminConfig`. Bei Fehlern wirft sie `ConfigError`, dessen `message` alle fehlenden oder ungültigen Variablen auf einmal nennt.
  - `allowInsecureHttp` ist immer `false` aus der Umgebung. Nur Tests und der Entwicklungsstart setzen es per Code.
  - `class Publisher { constructor(run: () => void, opts?: { delayMs?: number; log?: (msg: string) => void }); request(): void; flush(): Promise<void>; status(): { lastRunAt?: string; lastError?: string; pending: boolean } }`

- [ ] **Step 1: Failing tests**
  - `loadConfig` ohne `OIDC_ISSUER` und `ADMIN_ALLOWED` wirft eine Meldung, die beide Namen enthält.
  - `OIDC_REDIRECT_URL=https://zeit.vpn/admin/auth/callback` ergibt `origin = 'https://zeit.vpn'` und `secureCookie = true`. Mit `http://` ist `secureCookie = false`.
  - Ein Redirect-Pfad, der nicht auf `/admin/auth/callback` endet, ist ein Fehler.
  - `ADMIN_ALLOWED='a@b.de, sub:42'` ergibt `[{email:'a@b.de'},{sub:'42'}]`. E-Mail-Adressen werden kleingeschrieben.
  - Relative Pfade gelten ab `cwd`.
  - `Publisher` (mit `vi.useFakeTimers`): Drei `request()` innerhalb von 100 ms lösen genau einen Lauf aus, 300 ms nach dem letzten.
  - Wirft `run`, so enthält `status().lastError` die Meldung; der nächste `request()` läuft wieder.
  - `flush()` führt einen anstehenden Lauf sofort aus.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Run: `npm test`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: Konfiguration und automatisches Veröffentlichen“.

---

### Task 3: Anmeldung über OpenID Connect

**Files:**
- Create:
  - `packages/server/src/admin/auth.ts`
  - `packages/server/src/admin/sessions.ts`
  - `packages/server/src/dev/mockOidc.ts`: nachgebildeter Anbieter für Tests und lokale Entwicklung.
- Modify: `packages/server/package.json` (Abhängigkeiten `hono`, `@hono/node-server`, `openid-client`; Entwicklungsabhängigkeit `jose`)
- Test: `packages/server/test/auth.test.ts`, `packages/server/test/sessions.test.ts`

**Interfaces:**
- Consumes: `AdminConfig` (Task 2); die Tabellen `sessions`/`login_states` (Task 1).
- Produces:
  - `startMockOidc(opts: { clientId: string; clientSecret: string; user: () => { sub: string; email?: string; email_verified?: boolean } }): Promise<{ issuer: string; close(): Promise<void>; endSessionCalls: URL[] }>`
    - Bindet nur an `127.0.0.1` auf einem freien Port.
    - Endpunkte: Discovery, `/authorize` (genehmigt sofort mit dem aktuellen `user()`), `/token` (prüft Client-Daten, Code und PKCE-Verifier, signiert `id_token` mit RS256 über `jose`), `/jwks`, `/end_session`.
  - `createSessionStore(db): { create(claims: { sub: string; email?: string; idToken: string }): string; get(cookieValue: string): Session | undefined; delete(cookieValue: string): void; purgeExpired(): void }` mit `interface Session { sub: string; email?: string; idToken: string; expiresAt: string }`.
  - `isAllowed(allowed: Allowed[], claims: { sub: string; email?: string; email_verified?: boolean }): boolean`.
  - `authRoutes(cfg: AdminConfig, db): Promise<Hono>`: `GET /admin/login`, `GET /admin/auth/callback`, `POST /admin/logout`.
  - `requireSession(store): MiddlewareHandler`. Ohne gültige Sitzung: 401 `{ error: 'unauthorized' }` für `/admin/api/*`, sonst eine Weiterleitung nach `/admin/login?return=<Pfad>`. Mit Sitzung setzt sie `c.set('session', …)`.
- Discovery und Code-Austausch laufen über `openid-client` v6. `allowInsecureHttp` schaltet dort unverschlüsseltes HTTP frei (nur für den nachgebildeten Anbieter). Die genauen Funktionsnamen stehen in der README der installierten Version.

- [ ] **Step 1: Failing tests** in `auth.test.ts`. Mock-Anbieter starten, `authRoutes` mit `app.request()` aufrufen; Weiterleitungen werden von Hand verfolgt:
  - `GET /admin/login?return=/admin/x` → 302 zum Anbieter. Die URL enthält `code_challenge_method=S256`, `state`, `nonce` und `scope=openid email profile`.
  - Kompletter Ablauf mit `{ sub: 's1', email: 'Kurator@Example.org', email_verified: true }` und `ADMIN_ALLOWED=kurator@example.org`:
    - Der Callback setzt `zl_session` mit `HttpOnly`, `SameSite=Lax` und `Path=/admin` und leitet nach `/admin/x` weiter.
  - Dieselbe Adresse mit `email_verified: false` → 403, die Seite enthält „Kein Zugriff“, es wird kein Cookie gesetzt.
  - Ein Callback mit demselben `state` ein zweites Mal → 400 „Anmeldung abgelaufen oder ungültig – bitte erneut anmelden“.
  - `return=https://fremd.example` und `return=//fremd` → nach dem Login `/admin/`.
  - `POST /admin/logout` mit passendem `Origin` → Sitzung gelöscht, Weiterleitung zu `/end_session` mit `id_token_hint`.
  - `sessions.test.ts`:
    - Eine Sitzung, deren Zeit um 12 h + 1 s vorgestellt wurde, liefert `get() === undefined`.
    - Ein unbekannter oder verfälschter Cookie-Wert liefert `undefined`.
    - In der DB steht nicht der Cookie-Wert selbst.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren. Die Zeitquelle ist injizierbar (`now: () => number`), damit der Ablauf-Test ohne Warten läuft.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: Anmeldung über OpenID Connect“.

---

### Task 4: Verwaltungs-API und Auslieferung

**Files:**
- Create:
  - `packages/server/src/admin/api.ts`
  - `packages/server/src/admin/app.ts`
  - `packages/server/src/admin/static.ts`
  - `packages/server/src/cli/admin.ts`: Startpunkt, liest die Umgebung.
- Modify: `packages/server/package.json` (Skript `admin`), Root-`package.json` (Skript `admin:start`)
- Test: `packages/server/test/api.test.ts`, `packages/server/test/static.test.ts`

**Interfaces:**
- Consumes: Task 1–3.
- Produces:
  - `createApp(cfg: AdminConfig, deps?: { db?: Database; publisher?: Publisher; now?: () => number }): Promise<{ app: Hono; publisher: Publisher; db: Database }>`
  - Routen unter `/admin/api` (alle mit Sitzung; schreibende Routen mit Origin-Prüfung und anschließendem `publisher.request()`):
    - `GET /me` → `{ sub, email }`
    - `GET /status` → `publisher.status()`
    - `GET /categories`, `PUT /categories/:id`, `DELETE /categories/:id`
    - `GET /entries?text&from&to&category&limit` → `AdminEntry[]`
    - `GET /entries/:id`, `POST /entries` → `{ id }`, `PUT /entries/:id`, `DELETE /entries/:id`
    - `POST /entries/batch` → `{ ids }` oder 422 `{ errors }`
    - `GET /epochs`, `POST /epochs`, `PUT /epochs/:id`, `DELETE /epochs/:id`
  - Fehlerabbildung: `ValidationError` → 422 `{ error: 'validation', field, message }`; `NotFoundError` → 404; falscher Content-Type → 415; ungültiges JSON → 400.

- [ ] **Step 1: Failing tests** in `api.test.ts`. Die Sitzung wird mit `createSessionStore(db).create(...)` angelegt, das Cookie direkt gesetzt:
  - Ohne Cookie: `GET /admin/api/entries` → 401.
  - `POST /admin/api/entries` mit Origin `https://fremd.example` → 403. Ohne Origin → 403.
  - `POST` mit `{ categoryId: 'filme', title: 'Top Gun', start: { year: 1986, precision: 'jahr' }, importance: 4, curatorNote: 'privat' }` → 200 mit id.
  - Nach `publisher.flush()` enthält `<public>/data/manifest.json` einen Kachelverweis. Die Detaildatei des Eintrags enthält „Top Gun“, aber nicht „privat“.
  - `PUT` mit Wichtigkeit 0 → 422 mit `field: 'importance'`.
  - `DELETE` → 200, danach `GET /entries/:id` → 404.
  - `POST /entries/batch` mit einer ungültigen Zeile → 422; in der DB bleiben 0 neue Einträge.
  - `GET /entries?from=1980&to=1990&text=top` → genau „Top Gun“.
  - `static.test.ts`:
    - `/data/manifest.json` mit `no-store`; `/data/tiles/0/1986.abcdef0123.json` mit `immutable`.
    - `/admin/` ohne Sitzung → 302 nach `/admin/login?return=%2Fadmin%2F`.
    - `/../out/db/x.db` und `/data/../db/x.db` → 404.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
  - `cli/admin.ts`: `loadConfig(process.env, process.cwd())`, `openDb` (Verzeichnis anlegen), `createApp`, `serve` an `HOST:PORT`.
  - Ein `ConfigError` wird ohne Stacktrace ausgegeben, Exit-Code 1.
  - Beim Start einmal `publisher.flush()`.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: API und Auslieferung“.

---

### Task 5: Leseansicht als wiederverwendbarer Baustein, zweiter Einstieg `admin.html`

**Files:**
- Create: `packages/viewer/src/viewer.ts` (bisheriger Inhalt von `main()`), `packages/viewer/admin.html`, `packages/viewer/src/admin/main.ts` (vorerst nur Start der Zeitlinie)
- Modify:
  - `packages/viewer/src/main.ts`: ruft nur noch `startViewer` auf.
  - `packages/viewer/src/details.ts`: optionale Zusatzaktionen.
  - `packages/viewer/vite.config.ts`: zwei Einstiege; `publicDir` nur im Entwicklungsserver.
- Test: bestehende Unit- und E2E-Tests (unverändert grün), `packages/viewer/test/build.test.ts`

**Interfaces:**
- Produces:
  - `startViewer(opts: { dataBase: string; detailActions?: (e: PubEntry) => HTMLElement[] }): Promise<ViewerHandle>`
  - `interface ViewerHandle { view(): { center: number; span: number }; checkManifest(): Promise<boolean>; showEntry(e: PubEntry): Promise<void>; closeDetail(): void; categories(): PubCategory[] }`
  - `checkManifest` ruft `ManifestWatcher.check()` auf.
  - `DetailPanel` nimmt `detailActions` als optionalen vierten Konstruktorparameter. Die Schaltflächen stehen am Ende des Detailbereichs.

- [ ] **Step 1: Failing test** `build.test.ts`:
  - Führt `vite build` in ein temporäres Ausgabeverzeichnis aus.
  - Erwartet: `index.html` und `admin.html` existieren, und es gibt kein Verzeichnis `data/` in der Ausgabe.
  - Grund: Veröffentlichte Daten liegen zur Laufzeit in `ZEITLINIE_PUBLIC/data` und nicht im Build.
- [ ] **Step 2:** Run: `npx vitest run packages/viewer/test/build.test.ts`. Erwartet: FAIL.
- [ ] **Step 3:** Umbauen. `main()` wird ohne Verhaltensänderung nach `startViewer` verschoben. Der Debug-Hook `window.__zeitlinie` bleibt erhalten.
- [ ] **Step 4:** Run: `npm test && npm run typecheck && npx playwright test --project viewer --trace off` (in `packages/viewer`). Erwartet: alles grün, 21 E2E-Tests wie vorher.
- [ ] **Step 5:** Commit „Leseansicht als Baustein, Einstieg admin.html“.

---

### Task 6: Verwaltungsoberfläche – Einzeleintrag anlegen, bearbeiten, löschen

**Files:**
- Create:
  - `packages/viewer/src/admin/api.ts`: typisierte Aufrufe von `/admin/api`.
  - `packages/viewer/src/admin/timeField.ts`
  - `packages/viewer/src/admin/entryForm.ts`
  - `packages/viewer/src/admin/admin.css`
- Modify:
  - `packages/viewer/src/admin/main.ts`: Leiste mit „Neuer Eintrag“, „Mehrere Einträge“, „Kategorien & Epochen“, „Abmelden“ und dem Status der Veröffentlichung.
  - `packages/viewer/admin.html`
- Test: `packages/viewer/test/timeField.test.ts`, `packages/viewer/test/entryForm.test.ts`

**Interfaces:**
- Consumes: API aus Task 4; `ViewerHandle` aus Task 5; `parseTimeInput`, `formatTimePoint` aus core.
- Produces (für Task 7 und Teil 3):
  - `class ApiError extends Error { status: number; field?: string; errors?: { index: number; field: string; message: string }[] }`
  - `api`: ein Objekt mit je einer Funktion pro Route aus Task 4, z. B. `api.createEntry(e: EntryInput): Promise<{ id: number }>`. Alle Aufrufe mit `credentials: 'same-origin'` und JSON. Bei 401 lädt die Seite `/admin/login?return=/admin/` neu.
  - `readTime(text: string, approx: boolean): { tp: TimePoint; label: string } | { error: string }`
  - `interface EntryDraft { categoryId: string; title: string; originalTitle: string; start: string; startApprox: boolean; end: string; endApprox: boolean; importance: number; description: string; curatorNote: string; tags: string; sourceUrl: string; source?: string; externalId?: string; imageUrl?: string }`. Die Zeitfelder sind Freitext, `tags` ist kommagetrennt. `imageUrl` wird erst in Teil 3 ausgewertet.
  - `draftToEntry(d: EntryDraft): { entry: EntryInput } | { errors: Record<string, string> }`
  - `entryToDraft(e: AdminEntry): EntryDraft`
  - `openEntryForm(opts: { draft: EntryDraft; id?: number; categories: PubCategory[] }): Promise<'saved' | 'deleted' | 'cancelled'>`: modales `<dialog>`.

- [ ] **Step 1: Failing tests**
  - `readTime('1986', false)` → `tp = { year: 1986, precision: 'jahr' }`.
  - `readTime('1980er', false)` → Genauigkeit `jahrzehnt`.
  - `readTime('32.13.1980', false)` → `{ error }`.
  - `readTime('vor 66 Mio. Jahren', true)` → `approx: true`.
  - `draftToEntry`:
    - Leerer Titel → `errors.title`.
    - Ende vor Start → `errors.end`.
    - `tags: ' a, b ,,c'` → `['a','b','c']`.
    - Leere optionale Felder werden weggelassen (nicht `''`).
  - `entryToDraft(draftToEntry(x))` ist die Umkehrung für einen vollständigen Entwurf.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
  - Das Zeitfeld zeigt die Deutung live darunter an („erkannt: 14. März 1986“) bzw. die Fehlermeldung mit `aria-invalid`.
  - Ein neuer Eintrag hat als Startwert die Jahreszahl der aktuellen Ansichtsmitte (`handle.view().center`), wenn die Spanne höchstens 50 Jahre beträgt; sonst bleibt das Feld leer.
  - Der Detailbereich bekommt „Bearbeiten“: lädt `GET /entries/:id` und öffnet das Formular.
  - „Löschen“ fragt nach mit „Eintrag „<Titel>“ löschen?“.
  - Nach dem Speichern wird der Status abgefragt, bis `lastRunAt` sich ändert (alle 300 ms, höchstens 10 s). Danach folgt `handle.checkManifest()`.
  - API-Fehler mit `field` erscheinen am jeweiligen Feld.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: Einträge anlegen, bearbeiten, löschen“.

---

### Task 7: Verwaltungsoberfläche – Batch-Tabelle, Kategorien und Epochen

**Files:**
- Create: `packages/viewer/src/admin/batchTable.ts`, `packages/viewer/src/admin/manage.ts`
- Modify: `packages/viewer/src/admin/main.ts`
- Test: `packages/viewer/test/batchTable.test.ts`

**Interfaces:**
- Consumes: `EntryDraft`, `draftToEntry`, `readTime`, `api` (Task 6).
- Produces (Teil 3 befüllt die Tabelle mit Kandidaten):
  - `openBatchTable(opts: { drafts: EntryDraft[]; categories: PubCategory[] }): Promise<'saved' | 'cancelled'>`
  - `mapBatchErrors(errors: { index: number; field: string; message: string }[], rows: number): Map<number, Record<string, string>>`

- [ ] **Step 1: Failing test:** `mapBatchErrors([{index:1, field:'importance', message:'x'}, {index:1, field:'title', message:'y'}], 3)` ergibt für Zeile 1 beide Felder und für die Zeilen 0 und 2 nichts.
- [ ] **Step 2:** Test laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
  - Tabelle:
    - Eine Zeile pro Entwurf mit den Spalten Titel, Start, „ca.“, Ende, Wichtigkeit, Kategorie, Beschreibung (einzeilig, mit „mehr“ aufklappbar) und Entfernen.
    - Darunter „Zeile hinzufügen“.
    - „Mehrere Einträge“ in der Leiste öffnet die Tabelle mit 5 leeren Zeilen.
    - Leere Zeilen (ohne Titel und Start) werden beim Speichern ignoriert.
  - Prüfung vor dem Senden:
    - Zuerst prüft `draftToEntry` jede Zeile im Browser.
    - Danach geht alles in einem `POST /entries/batch` an den Server.
    - Fehler werden an Zeile und Feld markiert; die Meldung „N Zeilen fehlerhaft – nichts gespeichert“ steht über der Tabelle.
  - Kategorien und Epochen (`manage.ts`):
    - Listen mit Bearbeiten/Löschen und Formularen für Name, ID (nur beim Anlegen), Farbe (`<input type=color>`), Symbol, Spur und Quelle (`manuell` vorbelegt).
    - Epochen: Name, Start, Ende (Zeitfeld), Farbe und Ebene.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: Batch-Tabelle, Kategorien und Epochen“.

---

### Task 8: Ende-zu-Ende-Prüfung der Verwaltung, Entwicklungsstart, Betriebsdoku

**Files:**
- Create:
  - `packages/viewer/e2e/admin-server.ts`: startet den Mock-Anbieter und `createApp` auf festen Ports mit temporärer DB, befüllt aus `dev-seed.json`.
  - `packages/viewer/e2e/admin.spec.ts`
  - `packages/server/src/cli/adminDev.ts`: lokaler Start mit Mock-Anbieter, nur `127.0.0.1`.
  - `docs/betrieb.md`
- Modify:
  - `packages/viewer/playwright.config.ts`: Projekt `admin` mit eigenem `webServer`. Vorher läuft `vite build`.
  - Root-`package.json`: Skript `admin:dev` = Viewer bauen und `adminDev.ts` starten.

**Interfaces:**
- Consumes: alles aus Task 1–7.

- [ ] **Step 1: E2E-Tests** in `admin.spec.ts` (Nutzer des Mock-Anbieters je Test über einen Testendpunkt des `admin-server.ts` gesetzt, nur dort vorhanden):
  1. Login als zugelassener Nutzer → `/admin/` zeigt die Zeitlinie und die Leiste.
  2. Login als nicht zugelassener Nutzer → „Kein Zugriff“.
  3. „Neuer Eintrag“: Titel „Top Gun“, Start „1986“, Wichtigkeit 4 → speichern.
     - Danach `__zeitlinie.jump('1986')`; innerhalb von 10 s enthält eine Spur den Eintrag „Top Gun“.
     - Seine Detaildatei liefert `s = { year: 1986, precision: 'jahr' }`.
  4. Bearbeiten: Titel ändern → der neue Titel erscheint in der Spur.
     - Löschen → der Eintrag verschwindet.
     - Eine zweite, vorher geöffnete Leseansicht-Seite (`/`) zeigt den Eintrag nach `visibilitychange` bzw. `checkManifest` nicht mehr und wirft keinen Fehler.
  5. „Mehrere Einträge“:
     - Drei Zeilen, die zweite mit Start „32.13.1980“ → Fehler an Zeile 2, nichts gespeichert.
     - Nach der Korrektur auf „1980“ → alle drei gespeichert und sichtbar.
  6. Neue Kategorie „Musik“ (`musik`) → in der Leseansicht erscheint ein Schalter „Musik“.
  7. `page.request.post('/admin/api/entries', …)` mit gültiger Sitzung, aber Header `Origin: https://fremd.example` → 403.
- [ ] **Step 2:** Run: `npx playwright test --project admin --trace off` (in `packages/viewer`). Erwartet: alle grün. `--project viewer` bleibt grün.
- [ ] **Step 3:** `docs/betrieb.md` schreiben:
  - Alle Umgebungsvariablen mit Bedeutung und Standardwert.
  - Rauthy-seitig nötig: ein vertraulicher Client mit Redirect-URI = `OIDC_REDIRECT_URL`, Post-Logout-Redirect-URI = `<Origin>/` und den Scopes `openid email profile`. Werte trägt der Nutzer selbst ein.
  - Start: `npm ci`, `npm run build -w @zeitlinie/viewer`, `npm run admin:start`.
  - Sicherung: `out/db/zeitlinie.db` mit `sqlite3 … ".backup …"` (nicht einfach kopieren, WAL) und `out/public/data`.
  - Beispiel für einen vorgeschalteten Webserver, der `/data` und die Leseansicht statisch ausliefert und `/admin` an den Verwaltungsserver weitergibt.
- [ ] **Step 4:** Run: `npm test && npm run typecheck` und beide Playwright-Projekte. Erwartet: alles grün.
- [ ] **Step 5:** Commit „Verwaltung: Ende-zu-Ende-Prüfung, Entwicklungsstart, Betriebsdoku“.

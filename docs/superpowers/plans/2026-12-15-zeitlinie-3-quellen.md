# Zeitlinie – Teil 3: Quellen und Bilder – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Kurator holt Kandidaten aus TMDB (Filme) und Wikidata (Ereignisse) für das aktuelle Jahr bzw. den sichtbaren Zeitraum, sortiert nach Beliebtheit, und übernimmt sie einzeln oder als Batch. Bilder werden heruntergeladen, verkleinert und auf dem eigenen Server abgelegt.

**Architecture:** Im Server gibt es eine gemeinsame Adapter-Schnittstelle. Darunter liegt ein HTTP-Client mit Zwischenspeicher in SQLite, Wiederholung bei 429 und User-Agent. Die Adapter liefern normalisierte Kandidaten und Entwürfe im Datumsmodell aus Teil 1. Beim Speichern lädt der Server Bilder nur von freigegebenen Hosts und erzeugt mit `sharp` eine Vorschau und eine Detailgröße unter `<public>/data/img/`. Die Verwaltungsoberfläche aus Teil 2 bekommt den Dialog „Hinzufügen“, der in das Einzelformular oder die Batch-Tabelle führt.

**Tech Stack:** Teil 1 und 2, zusätzlich `sharp`.

**Spec:** `docs/specs/2026-12-15-zeitlinie-design.md`, vor allem 5 und 7.4, außerdem 7.6 (Bildnachweis, Quellenhinweise). Baut auf Teil 2 (`docs/superpowers/plans/2026-12-15-zeitlinie-2-verwaltung.md`) auf.

**Branch:** `zeitlinie-3-quellen`, abgezweigt von `zeitlinie-2-verwaltung`.

## Global Constraints

- Alle Festlegungen aus Teil 1 und 2 gelten weiter.
- Kein Grundbestand und kein automatischer Import: Jeder Eintrag entsteht durch eine Auswahl des Kurators. **[Entscheidung Nutzer]**
- API-Schlüssel nur auf dem Server; sie erscheinen nie in Antworten, Logs oder im Browser.
- Leseansicht und Verwaltungsseite laden nichts von Drittanbietern. Die Kandidatenliste zeigt deshalb keine fremden Vorschaubilder; Bilder gibt es erst nach dem Speichern, vom eigenen Server.
- TMDB:
  - Kostenlos nur für nicht-kommerzielle Nutzung, mit Quellenangabe.
  - Zwischenspeicherung höchstens 6 Monate („Cache, for longer than 6 months …“, API Terms 1.C).
  - Hinweistext und TMDB-Logo sind Pflicht (API Terms 3).
- **Daten einmalig speichern, keine Auffrischung.** **[Entscheidung Nutzer]** Alles, was ein Eintrag braucht (Texte, Daten, Bild), wird beim Übernehmen einmal auf dem Zeitlinien-Server gespeichert und von dort ausgeliefert. Es gibt keine automatische Auffrischung. Vom externen Dienst bleiben am Eintrag nur Quelle und externe ID (dazu der Quell-Link), damit später weitere Daten abgerufen werden können. Das gilt für TMDB, Wikidata und künftige Quellen gleich.
  - Das widerspricht der 6-Monats-Grenze aus den TMDB API Terms 1.C. Die rechtliche Bewertung liegt beim Nutzer; `docs/betrieb.md` nennt den Punkt.
- **Kein TMDB-Logo.** **[Entscheidung Nutzer]** Der Nutzer stellt keine Logo-Datei bereit. „Über diese Seite“ zeigt nur den Hinweistext. Auch das weicht von API Terms 3 ab und steht in `docs/betrieb.md`.
- Wikidata:
  - Jede Anfrage trägt einen User-Agent mit Kontaktangabe (Wikimedia User-Agent Policy). Die Kontaktangabe kommt aus `WIKIDATA_CONTACT` und wird nie im Code eingetragen.
  - Der Abfragedienst erlaubt 60 s pro Abfrage und ungefähr 60 s Rechenzeit pro Minute und Client. Bei 429 ist `Retry-After` zu beachten.
- Bilder von Wikimedia Commons: Urheber und Lizenz werden gespeichert und angezeigt.

## Festlegungen dieses Plans (über die Spec hinaus)

- **Neue Umgebungsvariablen** (alle optional; ein Adapter ohne seine Variable ist abgeschaltet und wird in der Oberfläche als „nicht eingerichtet“ gezeigt):
  - `TMDB_TOKEN`: API Read Access Token, gesendet als `Authorization: Bearer …`.
  - `WIKIDATA_CONTACT`: E-Mail-Adresse oder URL für den User-Agent `Zeitlinie/0.1 (<Kontakt>)`.
  - `WIKIDATA_SPARQL_URL`: Standard `https://query.wikidata.org/sparql`. Abfragedienst v1 läuft laut Wikidata bis Juni 2027; der Umstieg auf v2 ist nicht Teil dieses Plans.
- **Adapter-Schlüssel** = Spalte `source` der Kategorie: `tmdb`, `wikidata`, `manuell`.
- **Zwischenspeicher:** Tabelle `source_cache(key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched_at TEXT NOT NULL)`, angelegt in Migration Version 3 (Version 2 belegt Teil 2 mit `sessions.email_verified`). Gültig 24 h. Abgelaufene Zeilen werden beim Schreiben in den Zwischenspeicher gelöscht, damit keine Antworten der Dienste dauerhaft liegen bleiben. Der Schlüssel ist SHA-1 über Methode, URL und Body.
- **HTTP:** 20 s Zeitlimit. Bei 429/503 bis zu 2 Wiederholungen mit `Retry-After` (höchstens 30 s, sonst 2 s bzw. 5 s). Gleichzeitig höchstens 4 Anfragen an TMDB und 1 an den Wikidata-Abfragedienst.
- **Zeitraum für Kandidaten** (`candidatePeriod`):
  - Ist die sichtbare Spanne ≤ 3 Jahre, gilt das Jahr der Ansichtsmitte.
  - Sonst gilt der sichtbare Bereich, oben begrenzt auf das aktuelle Jahr.
  - TMDB nur ab 1874; liegt der Zeitraum ganz davor, ist die Liste leer und zeigt „Für diesen Zeitraum hat TMDB keine Filme“.
- **Wichtigkeit aus dem Rang** (Position p ab 0 über alle Seiten): p < 5 → 5, < 20 → 4, < 60 → 3, < 150 → 2, sonst 1.
- **TMDB:**
  - Kandidaten über `GET /3/discover/movie` mit `language=de-DE`, `primary_release_date.gte/lte`, `page` und `sort_by`:
    - `vote_count.desc` (Standard, „Anzahl Bewertungen“)
    - `popularity.desc` („Popularität heute“)
    - `vote_average.desc` mit `vote_count.gte=100` („Bewertung“)
    - `revenue.desc` („Einspielergebnis“)
  - Entwurf über `GET /3/movie/{id}?language=de-DE`:
    - Titel; ist er leer, der Originaltitel.
    - Originaltitel, `release_date` als `tag`.
    - Beschreibung aus `overview`.
    - Quell-Link `https://www.themoviedb.org/movie/{id}`.
    - Bild `https://image.tmdb.org/t/p/w780{poster_path}`, Bildnachweis „Poster: TMDB“.
  - Die Feldnamen der Antworten sind vor der ersten Live-Prüfung (Task 3, Step 4) nicht gegen echte Antworten geprüft.
- **Wikidata:** Abfrage, Datumsabbildung und Laufzeit legt der Spike (Task 1) fest. Ausgangspunkt ist:
  - Einträge mit `P585` (Zeitpunkt) oder `P580`/`P582` (Beginn/Ende), deren Wert im Zeitraum liegt.
  - Datum über `psv:` (Wert und Genauigkeit), sortiert nach `wikibase:sitelinks` absteigend.
  - Deutsches Label (Rückfall Englisch) und deutsche Beschreibung.
  - Bild über `P18`; Urheber und Lizenz über die Commons-API (`imageinfo`, `extmetadata`: `Artist` ohne HTML, `LicenseShortName`).
  - Bildnachweis: „<Urheber>, <Lizenz>, Wikimedia Commons“.
  - Genauigkeitsabbildung: 0 → `milliarde`, 1 → `hundert_millionen`, 2 → `zehn_millionen`, 3 → `million`, 4 → `hunderttausend`, 5 → `zehntausend`, 6 → `jahrtausend`, 7 → `jahrhundert`, 8 → `jahrzehnt`, 9 → `jahr`, 10 → `monat`, 11 → `tag`.
  - Grobe Genauigkeiten werden auf die Mitte ihres Bereichs gesetzt (Regel aus Teil 1).
- **Bilder:**
  - Erlaubte Hosts: `image.tmdb.org`, `upload.wikimedia.org`, `commons.wikimedia.org`. Nur `https`, Weiterleitungen nur auf erlaubte Hosts, höchstens 20 MB.
  - Formate (geprüft über `sharp`): JPEG, PNG, WebP, GIF.
  - Ausgabe als WebP (Qualität 80): Vorschau höchstens 160 × 160 px, Detail höchstens 800 × 800 px.
  - Dateien: `img/<erste 16 Hex-Zeichen des SHA-1 der Quelldatei>.t.webp` bzw. `.d.webp` unter `<public>/data`. Die DB speichert diese relativen Pfade.
  - Beim Veröffentlichen löscht `sweepImages` Bilddateien, die kein Eintrag mehr nennt und die älter als 24 h sind.
- **Hochladen** für manuelle Einträge: `POST /admin/api/images` mit rohem Body (`image/jpeg|png|webp|gif`, höchstens 20 MB) → `{ imageFile, thumbFile }`. Die Origin-Prüfung aus Teil 2 gilt auch hier.
- **Speichern mit Bild:**
  - `EntryDraft.imageUrl` geht als Feld `imageUrl` an `POST /entries`, `PUT /entries/:id` und `POST /entries/batch`.
  - Der Server lädt die Bilder (Batch: höchstens 4 gleichzeitig). Schlägt ein Bild fehl, wird der Eintrag ohne Bild gespeichert. Die Antwort enthält dann `warnings: [{ index, message }]`.
- **TMDB-Hinweis in der Leseansicht:**
  - Abschnitt „Über diese Seite“ (aufklappbar im Fußbereich) mit dem Text aus API Terms 3: „This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.“
  - Kein Logo (Entscheidung Nutzer, siehe Global Constraints).

## Review Focus

1. **Quelle nicht erreichbar, 429 oder Zeitüberschreitung:** Die Kandidatenliste zeigt „TMDB antwortet nicht – später erneut versuchen“. Die Zeitlinie bleibt bedienbar, und bereits ausgewählte Kandidaten gehen nicht verloren. Test in Task 2 (Client) und Task 7 (Oberfläche).
2. **Bild-URL auf einen nicht erlaubten Host oder eine Weiterleitung dorthin, zu große Datei, kein Bild (HTML-Fehlerseite):** Der Eintrag wird ohne Bild gespeichert, die Warnung wird gezeigt und es wird keine Datei abgelegt. Test in Task 5.
3. **Kandidat schon vorhanden:** Er ist in der Liste als „vorhanden“ markiert, nicht ankreuzbar und erscheint nicht im Batch. Test in Task 6.
4. **Wikidata-Datum vor Christus und in Tiefenzeit** („vor 66 Mio. Jahren“, Urknall): richtige astronomische Jahreszahl und Genauigkeit, keine Verschiebung um ein Jahr. Test in Task 4 mit echten Antworten aus dem Spike.
5. **Kandidat ohne Datum, Bild oder Beschreibung, oder mit leerem deutschem Titel:** Der Entwurf entsteht trotzdem. Fehlende Pflichtfelder (Start) zeigt das Formular als Fehler; es gibt keine Ausnahme. Test in Task 3 und Task 4.

---

### Task 1: Spike – Wikidata-Abfragen gegen den echten Dienst

**Files:**
- Create:
  - `docs/notes/2026-12-wikidata-spike.md`: Ergebnisse.
  - `packages/server/test/fixtures/wikidata/*.json`: echte Antworten.
  - `packages/server/scripts/wikidata-spike.ts`

Dieser Task schreibt keinen Produktionscode. Er klärt, was ohne echte Antworten nur vermutet ist. Braucht `WIKIDATA_CONTACT`. Ist `query.wikidata.org` aus der Umgebung nicht erreichbar oder fehlt der Kontakt, endet der Task mit Status BLOCKED und der Ursache.

- [ ] **Step 1:** Die Abfrage aus „Festlegungen“ für 1980 (ganzes Jahr), für 44 v. Chr. und für einen Tiefenzeit-Bereich (−66,5 Mio. bis −65,5 Mio.) ausführen.
  - Für jede Abfrage Laufzeit und Trefferzahl festhalten und die Antwort als Fixture speichern.
  - Läuft eine Abfrage länger als 20 s, eine Variante mit Einschränkung auf Unterklassen von „Ereignis“ ausprobieren und vergleichen. Die gewählte Variante begründen.
- [ ] **Step 2:** Datumsdarstellung klären und mit den Fixtures belegen:
  - Wie erscheint das Jahr 44 v. Chr. im `psv:`-Zeitwert (mit oder ohne Jahr 0)?
  - Werden julianische Daten in die gregorianische Darstellung umgerechnet (`wikibase:timeCalendarModel` mit abfragen)?
  - Wie erscheinen Jahre jenseits von ±10⁹ (z. B. beim Urknall-Eintrag)?
- [ ] **Step 3:** Eine Commons-`imageinfo`-Antwort mit `extmetadata` für ein Bild aus den Treffern speichern.
- [ ] **Step 4:** Ergebnisse in `docs/notes/2026-12-wikidata-spike.md` schreiben:
  - die endgültige Abfrage;
  - die Umrechnungsregel ins astronomische Jahr, mit Beispiel aus der Fixture;
  - ob eine Julianisch-Gregorianisch-Umrechnung nötig ist;
  - Laufzeiten.
- [ ] **Step 5:** Commit „Spike: Wikidata-Abfragen und Datumsdarstellung“.

---

### Task 2: Quellen-Grundlage – HTTP-Client, Zwischenspeicher, Adapter-Schnittstelle

**Files:**
- Create:
  - `packages/server/src/sources/http.ts`
  - `packages/server/src/sources/types.ts`
  - `packages/server/src/sources/registry.ts`
  - `packages/server/src/sources/rank.ts`
  - `packages/core/src/candidates.ts`
- Modify:
  - `packages/server/src/db/migrate.ts`: Version 3 mit `source_cache`.
  - `packages/core/src/index.ts`
  - `packages/server/src/admin/config.ts`: neue Variablen, abgebildet als `sources: { tmdbToken?: string; wikidataContact?: string; sparqlUrl: string }`.
- Test: `packages/server/test/http.test.ts`, `packages/server/test/rank.test.ts`, `packages/core/test/candidates.test.ts`

**Interfaces:**
- Produces:
  - `candidatePeriod(center: number, span: number, nowYear: number): { from: TimePoint; to: TimePoint }` in core.
  - `importanceForRank(p: number): number`
  - `createHttp(opts: { fetch?: typeof fetch; db: Database; userAgent: string; maxConcurrent: number; now?: () => number; sleep?: (ms: number) => Promise<void> }): { getJson(url: string, init?: { headers?: Record<string, string>; method?: 'GET' | 'POST'; body?: string }): Promise<unknown> }`
    - Wirft `SourceError { kind: 'unavailable' | 'rate_limited' | 'bad_response'; status?: number }`.
  - `type SortKey = string`
  - `interface Candidate { externalId: string; title: string; originalTitle?: string; start?: TimePoint; end?: TimePoint; metrics: Record<string, number>; rank: number; sourceUrl: string; existingId?: number }`
  - `interface CandidatePage { items: Candidate[]; page: number; totalPages: number; totalResults?: number }`
  - `interface SourceDraft { title: string; originalTitle?: string; start?: TimePoint; end?: TimePoint; description?: string; sourceUrl: string; imageUrl?: string; imageCredit?: string; extra?: Record<string, unknown> }`
  - `interface SourceAdapter { key: string; name: string; sorts: { key: SortKey; label: string }[]; search(q: { from: TimePoint; to: TimePoint; text?: string; sort: SortKey; page: number }): Promise<CandidatePage>; fetchDraft(externalId: string): Promise<SourceDraft> }`
  - `createRegistry(cfg: AdminConfig['sources'], http): { list(): { key: string; name: string; enabled: boolean; sorts: SourceAdapter['sorts'] }[]; get(key: string): SourceAdapter | undefined }`

- [ ] **Step 1: Failing tests**
  - `candidatePeriod(1980.5, 2, 2026)` → von `{1980, jahr}` bis `{1980, jahr}`.
  - `candidatePeriod(1950, 100, 2026)` → von 1900 bis 2000 (jeweils `jahr`).
  - `candidatePeriod(2020, 100, 2026)` → oben 2026.
  - `importanceForRank`: 0 → 5, 4 → 5, 5 → 4, 59 → 3, 149 → 2, 150 → 1.
  - `http` (mit gefälschtem `fetch` und `sleep`):
    - Ein zweiter Aufruf derselben URL innerhalb von 24 h ruft `fetch` nicht auf.
    - Nach 24 h + 1 s ruft er `fetch` wieder auf.
    - 429 mit `Retry-After: 3`, dann 200 → `sleep(3000)` und Ergebnis.
    - Dreimal 429 → `SourceError` mit `kind: 'rate_limited'`.
    - Jede Anfrage trägt den übergebenen `User-Agent`.
    - Nie mehr als `maxConcurrent` gleichzeitige Aufrufe (10 parallele `getJson`, Zähler im gefälschten `fetch`).
    - Fehlerantworten werden nicht zwischengespeichert.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Quellen: HTTP-Client, Zwischenspeicher, Schnittstelle“.

---

### Task 3: TMDB-Adapter

**Files:**
- Create: `packages/server/src/sources/tmdb.ts`, `packages/server/test/fixtures/tmdb/discover-1986.json`, `packages/server/test/fixtures/tmdb/movie-744.json`
- Test: `packages/server/test/tmdb.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `createTmdb(http, token: string, base?: { api: string; image: string }): SourceAdapter` mit `key = 'tmdb'`, `name = 'TMDB (Filme)'`.

Die Fixtures sind von Hand nach der TMDB-Dokumentation geschrieben, bis Step 4 echte Antworten liefert. Danach ersetzt die echte Antwort die Fixture.

- [ ] **Step 1: Failing tests** (gefälschter HTTP-Client, der Fixtures liefert und die URL festhält):
  - `search({ from: {1986, jahr}, to: {1986, jahr}, sort: 'vote_count.desc', page: 1 })` ruft eine URL mit `primary_release_date.gte=1986-01-01`, `primary_release_date.lte=1986-12-31`, `language=de-DE`, `sort_by=vote_count.desc` und `page=1` auf.
  - Mit `sort: 'vote_average.desc'` enthält die URL zusätzlich `vote_count.gte=100`.
  - Die Kandidaten haben `start = { year: 1986, month: 5, day: 16, precision: 'tag' }` (aus `release_date: '1986-05-16'`), `rank = 0, 1, …`, und `metrics` mit `voteCount` und `popularity`.
  - Seite 2 beginnt mit `rank = 20`.
  - Ein Kandidat mit `release_date: ''` hat kein `start`.
  - `fetchDraft('744')` liefert Titel, Originaltitel, Beschreibung, `imageUrl = 'https://image.tmdb.org/t/p/w780/…jpg'`, `imageCredit = 'Poster: TMDB'` und `sourceUrl = 'https://www.themoviedb.org/movie/744'`.
  - Ein leerer `title` ergibt den Originaltitel.
  - Ein Zeitraum ganz vor 1874 liefert `{ items: [], page: 1, totalPages: 0 }`, ohne Abruf.
  - Der Token steht im `Authorization`-Header und nie in der URL.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4: Live-Prüfung** (nur mit `TMDB_TOKEN`, Test `tmdb.live.test.ts` mit `describe.skipIf(!process.env.TMDB_TOKEN)`):
  - Discover für 1986 und Details für den ersten Treffer.
  - Die echten Antworten ersetzen die Fixtures; die Unit-Tests müssen weiter grün sein.
  - Ohne Token: Test übersprungen und im Bericht als „nicht live geprüft“ vermerkt.
- [ ] **Step 5:** Commit „Quellen: TMDB-Adapter“.

---

### Task 4: Wikidata-Adapter

**Files:**
- Create: `packages/server/src/sources/wikidata.ts`, `packages/server/src/sources/wikidataTime.ts`
- Test: `packages/server/test/wikidata.test.ts`, `packages/server/test/wikidataTime.test.ts`

**Interfaces:**
- Consumes: Task 2; Fixtures und Regeln aus `docs/notes/2026-12-wikidata-spike.md` (Task 1).
- Produces:
  - `createWikidata(http, opts: { sparqlUrl: string; commonsApi?: string }): SourceAdapter` mit `key = 'wikidata'`, `name = 'Wikidata (Ereignisse)'` und den Sortierungen `links` („Sprachversionen“, Standard) und `date` („Datum“).
  - `wikidataTime(value: string, precision: number, calendarModel?: string): TimePoint | undefined`: Regel aus dem Spike.
  - `julianToGregorian(y: number, m: number, d: number): { year: number; month: number; day: number }`: nur, falls der Spike sie als nötig ausweist.

- [ ] **Step 1: Failing tests**
  - `wikidataTime`:
    - Precision 9 für 1980 → `{ year: 1980, precision: 'jahr' }`.
    - Precision 11 → `tag` mit Monat und Tag.
    - Precision 7 für das 20. Jh. → `{ year: 1950, precision: 'jahrhundert' }` (Mitte).
    - Precision 3 für „vor 66 Mio. Jahren“ → `million`, Mitte.
    - Der Wert für 44 v. Chr. aus der Spike-Fixture → `year: -43`.
    - Unbekannte Genauigkeit (z. B. 14) → `undefined`.
  - Falls nötig: `julianToGregorian(1582, 10, 5)` → 15.10.1582 und `julianToGregorian(1752, 9, 3)` → 14.9.1752.
  - Adapter mit den Spike-Fixtures:
    - `search` für 1980 liefert Kandidaten mit `externalId` im Format `Q…`, deutschem Titel, `start`, `metrics.links` und `rank`, absteigend nach `links`.
    - Treffer ohne deutsches Label haben den englischen Titel.
    - `fetchDraft` liefert die Beschreibung, `imageUrl` aus `P18` und `imageCredit` aus der Commons-Fixture ohne HTML-Tags.
    - `sourceUrl = 'https://www.wikidata.org/wiki/Q…'`.
    - Die SPARQL-Anfrage geht als `POST` mit `Accept: application/sparql-results+json`.
    - Suchtext und externe ID gelangen nur maskiert in die Abfrage: Text mit `"` und `\` erzeugt eine gültige Abfrage. Eine ID, die nicht `^Q\d+$` entspricht, wirft `ValidationError`.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Quellen: Wikidata-Adapter“.

---

### Task 5: Bilder – Herunterladen, Verkleinern, Hochladen, Aufräumen

**Files:**
- Create: `packages/server/src/images.ts`
- Modify:
  - `packages/server/src/admin/api.ts`: `POST /admin/api/images`.
  - `packages/server/src/admin/app.ts`: `sweepImages` nach jedem Veröffentlichen.
  - `packages/server/package.json`: `sharp`.
- Test: `packages/server/test/images.test.ts`

**Interfaces:**
- Produces:
  - `createImageStore(opts: { dataDir: string; fetch?: typeof fetch; allowedHosts?: string[]; maxBytes?: number }): { fromUrl(url: string): Promise<{ imageFile: string; thumbFile: string }>; fromBytes(buf: Buffer): Promise<{ imageFile: string; thumbFile: string }> }`
    - Wirft `ImageError { reason: 'host' | 'size' | 'format' | 'download' }`.
  - `sweepImages(db, dataDir: string, nowMs: number): number`: Zahl der gelöschten Dateien.

- [ ] **Step 1: Failing tests** (Testbilder erzeugt `sharp` im Test; `fetch` gefälscht):
  - Ein PNG von 2000 × 1000 px ergibt eine Vorschau mit Breite ≤ 160 und eine Detailansicht mit Breite ≤ 800, beide im Format WebP. Die Pfade folgen `^img/[0-9a-f]{16}\.(t|d)\.webp$`.
  - Dasselbe Bild zweimal ergibt dieselben Pfade und keine zweite Datei.
  - `http://image.tmdb.org/…` → `host`.
  - `https://evil.example/…` → `host`.
  - Weiterleitung von `upload.wikimedia.org` nach `evil.example` → `host`.
  - 21 MB → `size`, auch ohne `Content-Length` (abgebrochen beim Lesen).
  - HTML-Body mit `Content-Type: image/jpeg` → `format`.
  - In allen Fehlerfällen liegt danach keine Datei in `img/`.
  - `sweepImages` löscht eine nicht genannte Datei älter als 24 h. Behalten werden eine genannte Datei und eine nicht genannte, die jünger ist.
  - `POST /admin/api/images` mit PNG-Body und gültigem Origin → 200 mit Pfaden; mit `text/plain` → 415.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Bilder: herunterladen, verkleinern, hochladen, aufräumen“.

---

### Task 6: API für Quellen und Speichern mit Bild

**Files:**
- Modify: `packages/server/src/admin/api.ts`, `packages/server/src/admin/app.ts`
- Test: `packages/server/test/api-sources.test.ts`

**Interfaces:**
- Consumes: Task 2–5; `findBySource` (Teil 2, Task 1).
- Produces:
  - `GET /admin/api/sources` → `registry.list()`
  - `GET /admin/api/sources/:key/candidates?fromYear&toYear&text&sort&page`: `fromYear`/`toYear` als ganze Jahre; die Oberfläche rechnet mit `candidatePeriod`.
    - Liefert eine `CandidatePage`, in der `existingId` gesetzt ist.
    - Ist der Adapter abgeschaltet → 409 `{ error: 'source_disabled' }`.
    - Bei `SourceError` → 502 `{ error: 'source', kind }`.
  - `GET /admin/api/sources/:key/items/:externalId?rank=<p>` → `SourceDraft` plus `importance = importanceForRank(p)`.
  - `POST /entries`, `PUT /entries/:id` und `POST /entries/batch` akzeptieren `imageUrl`.
    - Die Antworten enthalten bei Bildfehlern `warnings`.
    - `imageSourceUrl` wird gespeichert.

- [ ] **Step 1: Failing tests** (Registry mit gefälschtem Adapter):
  - Kandidaten, deren `externalId` schon als Eintrag (Quelle `tmdb`) existiert, haben `existingId`.
  - Ein abgeschalteter Adapter → 409.
  - Ein Adapter, der `SourceError('unavailable')` wirft → 502.
  - Batch mit zwei Einträgen, einer mit einem erreichbaren, einer mit einem nicht erlaubten Bild:
    - Beide werden gespeichert, aber nur der erste mit Bild.
    - `warnings` enthält Index 1.
  - Die Detaildatei des ersten enthält `img`, `th` und `cr`.
  - Kein Antworttext und kein Log enthält den TMDB-Token.
- [ ] **Step 2:** Tests laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren. Bilder werden vor der Transaktion geladen; die Transaktion selbst bleibt synchron.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Quellen: API und Speichern mit Bild“.

---

### Task 7: Verwaltungsoberfläche – Dialog „Hinzufügen“

**Files:**
- Create: `packages/viewer/src/admin/addDialog.ts`, `packages/viewer/src/admin/candidates.ts`
- Modify:
  - `packages/viewer/src/admin/main.ts`: Leiste „Hinzufügen“.
  - `packages/viewer/src/admin/api.ts`
  - `packages/viewer/src/admin/entryForm.ts`: Bild hochladen und Bild entfernen.
  - `packages/viewer/src/admin/batchTable.ts`: Warnungen anzeigen.
  - `packages/viewer/src/admin/manage.ts`: Quellenauswahl der Kategorie aus `GET /sources`.
- Test: `packages/viewer/test/candidates.test.ts`

**Interfaces:**
- Consumes: Task 6; `openEntryForm`, `openBatchTable`, `EntryDraft` (Teil 2, Task 6/7); `candidatePeriod`.
- Produces: `candidateToDraft(c: Candidate, d: SourceDraft & { importance: number }, categoryId: string, sourceKey: string): EntryDraft`; `draftToEntry` (Teil 2) reicht `imageUrl` unverändert durch (Rückgabe `EntryInput & { imageUrl?: string }`).

- [ ] **Step 1: Failing test:** `candidateToDraft` übernimmt:
  - Titel und Originaltitel;
  - Start als Text über `formatTimePoint` (so dass `readTime` ihn wieder genau so liest);
  - Wichtigkeit;
  - `source`, `externalId`, `sourceUrl` und `imageUrl`.

  Ein Kandidat ohne `start` ergibt ein leeres Startfeld.
- [ ] **Step 2:** Test laufen lassen. Erwartet: FAIL.
- [ ] **Step 3:** Implementieren.
  - Ablauf: Kategorie wählen.
    - `manuell` → leeres Einzelformular aus Teil 2.
    - Sonst die Kandidatenliste für `candidatePeriod(view)`. Die Überschrift nennt den Zeitraum („Filme 1986“).
  - Kandidatenliste:
    - Spalten: Kästchen, Titel/Originaltitel, Datum, Kennzahlen.
    - Steuerung: Sortierauswahl, Suchfeld, „Weitere laden“.
    - Vorhandene Kandidaten sind ausgegraut, mit „vorhanden“, ohne Kästchen.
    - Die Auswahl bleibt beim Umsortieren und Nachladen erhalten.
  - Übernehmen:
    - Ein ausgewählter Kandidat → Einzelformular, vorbelegt über `GET /items/:id`.
    - Mehrere → Batch-Tabelle, vorbelegt (höchstens 4 Abrufe gleichzeitig, mit Fortschritt „3 von 12 geladen“).
  - Fehler 502/409 erscheinen als Hinweis in der Liste; die Auswahl bleibt erhalten.
- [ ] **Step 4:** Run: `npm test && npm run typecheck`. Erwartet: PASS.
- [ ] **Step 5:** Commit „Verwaltung: Dialog Hinzufügen mit Kandidatenliste“.

---

### Task 8: Quellenhinweis, Ende-zu-Ende-Prüfung, Betriebsdoku

**Files:**
- Create:
  - `packages/viewer/e2e/fake-sources.ts`: kleine HTTP-Server für TMDB, SPARQL, Commons und Bilder mit den Fixtures. Die Basis-URLs und erlaubten Hosts werden nur im Testaufbau per Code gesetzt.
  - `packages/viewer/e2e/sources.spec.ts`
- Modify:
  - `packages/viewer/index.html`, `packages/viewer/admin.html`: Fußbereich mit „Über diese Seite“.
  - `packages/viewer/e2e/admin-server.ts`
  - `docs/betrieb.md`

- [ ] **Step 1: E2E-Tests:**
  1. Ansicht auf 1986, „Hinzufügen“, Kategorie „Filme“ (Quelle `tmdb`) → Liste „Filme 1986“, sortiert nach Bewertungen.
  2. Zwei Kandidaten ankreuzen → Batch-Tabelle mit beiden, Wichtigkeit vorbelegt → speichern.
     - Beide erscheinen auf der Zeitlinie.
     - Der Detailbereich zeigt ein Bild von `/data/img/…` und „Poster: TMDB“.
  3. „Hinzufügen“ erneut → beide als „vorhanden“ markiert.
  4. Die gefälschte TMDB-Quelle antwortet mit 503 → Hinweis in der Liste, kein Absturz.
  5. Kategorie „Ereignisse“ (Quelle `wikidata`) → Kandidaten aus der Fixture.
     - Einzeln übernehmen speichert den Eintrag; der Bildnachweis nennt Urheber und Lizenz.
  6. Die Leseansicht zeigt unter „Über diese Seite“ den TMDB-Hinweistext. Es gibt keine Anfrage an einen fremden Host (über `page.on('request')` geprüft).
- [ ] **Step 2:** Run: `npx playwright test --project admin --trace off`. Erwartet: alles grün.
- [ ] **Step 3:** `docs/betrieb.md` ergänzen:
  - `TMDB_TOKEN`, `WIKIDATA_CONTACT`, `WIKIDATA_SPARQL_URL`.
  - Debian: `npm ci` muss auf dem Server selbst laufen, damit `sharp` die zur Plattform passende Binärdatei installiert; `node_modules` nicht von einem anderen System kopieren.
  - Ausgehender Zugang zu `api.themoviedb.org`, `image.tmdb.org`, `query.wikidata.org`, `commons.wikimedia.org` und `upload.wikimedia.org`.
  - Hinweise zu den TMDB-Bedingungen (nicht-kommerziell, 6-Monats-Grenze für Zwischenspeicherung, Hinweistext und Logo) mit Link auf die Bedingungen. Dazu ausdrücklich: Diese Installation speichert dauerhaft und zeigt kein Logo (Entscheidungen des Nutzers). Die rechtliche Bewertung bleibt beim Nutzer.
- [ ] **Step 4:** Run: `npm test && npm run typecheck` und alle Playwright-Projekte. Erwartet: alles grün.
- [ ] **Step 5:** Commit „Quellen: Hinweise, Ende-zu-Ende-Prüfung, Betriebsdoku“.

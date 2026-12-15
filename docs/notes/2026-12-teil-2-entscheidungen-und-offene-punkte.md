# Teil 2 (Verwaltung): Entscheidungen und offene Punkte

Diese Liste stammt aus dem Arbeitsprotokoll der Umsetzung. Sie hält fest, was ohne Rückfrage entschieden wurde und welche kleineren Befunde der Reviews bewusst liegen geblieben sind. Die abschließende Prüfung stuft keinen der offenen Punkte als nötig vor dem Merge ein.

## Entscheidungen während der Umsetzung

| Nr. | Entscheidung | Kosten, falls falsch |
|---|---|---|
| R1 | Tabellen `sessions` und `login_states` mit festen Spalten in Migration v1. | Kleine Migrationsänderung. |
| R2 | Typen `CategoryInput`, `EntryInput`, `EpochInput`, `EpochLayer`, `AdminEntry` liegen in `packages/core/src/admin.ts`; der Server exportiert sie weiter. Grund: Die Leseansicht darf nur von core abhängen. | Importpfade. |
| R3 | Die CLI übergibt `INIT_CWD ?? cwd` an `loadConfig`. Relative Pfade gelten also ab dem Ordner, in dem `npm run …` aufgerufen wird. | Verwirrung bei Pfaden. |
| R4 | Eine injizierbare Zeitquelle für Sitzungs- und Login-Ablauf. | Signaturänderung. |
| R5 | Reine Funktionen der Verwaltungsoberfläche greifen beim Laden nicht auf das DOM zu (Unit-Tests laufen in Node). | Keine. |
| Final #2 | Läuft die Sitzung beim Speichern ab, bleibt der Dialog offen. Es erscheint ein Anmelde-Link für einen neuen Tab, damit nichts verloren geht. GET-Anfragen leiten weiter zum Login. | Kleine Nacharbeit an der Bedienung. |
| Final #3 | Die Freigabeliste wird bei jeder Anfrage geprüft. Wer aus `ADMIN_ALLOWED` entfernt wird, verliert nach dem Neustart sofort den Zugriff. Dafür gibt es Migration v2: Sitzungen speichern `email_verified`, und vorhandene Sitzungen von E-Mail-Nutzern müssen sich einmal neu anmelden. | Eine Spalte, eine Migration. |
| Final #4 | `OIDC_ISSUER` muss eine `https:`-URL sein, sonst startet der Server nicht. Es gibt keinen Schalter für HTTP: Die Login-Bibliothek lehnt HTTP ohnehin ab, und das Client-Secret soll nicht unverschlüsselt übertragen werden. | Ist Rauthy im VPN nur per HTTP erreichbar, ist kein Login möglich, bis ein ausdrücklicher Schalter ergänzt wird. |
| Final, Kleinkram | In die Korrekturrunde aufgenommen: Typprüfung optionaler Felder (422 statt 500), Rahmenschutz für `/admin`, Startwarnung bei fehlendem Viewer-Build, Ergänzungen in `docs/betrieb.md`, Kommentar in `schema.sql`. | Etwas größerer Diff. |

## Offene kleinere Punkte

### Datenbank und API
- `migrate.ts`: `point()` dupliziert `readTime` aus `repo.ts`.
- Die Suche mit `LIKE` ignoriert Groß- und Kleinschreibung nur bei ASCII; „über“ findet „Über…“ nicht. Der Plan schreibt `LIKE` vor.
- Löschen einer unbekannten Kategorie liefert 200 und veröffentlicht. Einträge und Epochen liefern in diesem Fall 404.
- Fehlende Tests: `updateEntry` mit Dublette, Obergrenze von `limit`, Suche nur mit `from` bzw. nur mit `to`.
- `findBySource` fragt mehr IDs ab als nötig.
- Unbekannte Routen unter `/admin/api/*` liefern einen Text-404 statt JSON. Der Grund ist ein toter `notFound`-Handler.
- Die Origin-Prüfung gilt nur für `/admin/api/*` und das Abmelden. Andere schreibende Routen unter `/admin` gibt es derzeit nicht.
- Nichts verhindert die Auslieferung von `*.db`, wenn jemand die DB in einen ausgelieferten Ordner legt. Die Standardpfade sind sicher.
- Kleinigkeiten:
  - doppelte Sitzungsabfrage auf `/admin/api/*`;
  - das 500-Log ohne Stacktrace;
  - `numberQuery(' ')` ergibt 0;
  - kein ETag;
  - ein leerer Batch veröffentlicht;
  - ein Login-Test hängt vom Netzwerkverhalten ab.
- `imageFile` und `thumbFile` lassen sich vom Client setzen. In Teil 3 sollen sie vom Server vergeben werden.
- Kategorie-IDs aus Teil-1-Datenbanken, die nicht `^[a-z0-9-]{1,32}$` entsprechen, sind nicht mehr bearbeitbar. Bei den bisherigen Seeds tritt das nicht auf.

### Konfiguration und Anmeldung
- Leere `sub:`-Einträge oder Einträge ohne `@` in `ADMIN_ALLOWED` werden still akzeptiert. Sie lassen niemanden zusätzlich zu.
- Eine Query in `OIDC_REDIRECT_URL` wird ignoriert.
- `safeReturn` prüft den Rohtext. Punktsegmente wie `/admin/../` führen auf andere Pfade derselben Seite, nicht auf fremde Seiten.
- Unangemeldete Aufrufe von `/admin/login` legen unbegrenzt Login-Zustände an; abgelaufene werden beim nächsten Login gelöscht.
- Bricht man beim Anbieter ab (`?error=access_denied`), erscheint „abgelaufen oder ungültig“.
- Zwei parallele Login-Tabs stören sich: Der erste Callback meldet „abgelaufen“.
- Testlücken:
  - Abmelden ohne `end_session_endpoint`;
  - erneute Discovery nach Fehler;
  - Bereinigung der Login-Zustände;
  - weitere Rücksprungziele;
  - ein Spy wird nicht im `finally` zurückgesetzt;
  - kein Test, der kombinierte Konfigurationsfehler oder das Fehlen des Secrets in Meldungen prüft.
- `Publisher`: Ein unerreichbarer Zweig ist nur zur Absicherung da.

### Veröffentlichen
- Die Schonfrist zählt Manifeste, nicht Zeit. Nach vier schnellen Änderungen kann eine offene Leseansicht kurz „Details konnten nicht geladen werden“ zeigen, bevor sie das neue Manifest übernimmt.
- `publish()` läuft synchron und baut bei jeder Änderung alles neu. Bei Zehntausenden Einträgen blockiert das den Server; vor Teil 3 messen.
- `data:publish` (Entwicklungs-DB) und `admin:start` schreiben standardmäßig beide nach `out/public/data`.

### Verwaltungsoberfläche
- Statusabfrage nach dem Speichern:
  - Der Vergleichswert kann veraltet sein.
  - Nach 10 s gibt es keinen Zeitüberschreitungs-Zustand.
  - `lastError` beendet das Warten nicht.
  - Das alles ist ungetestet.
- „Ende vor Start“ vergleicht die Anfänge der Bereiche. Ende „1969“ zu Start „14. März 1969“ wird abgelehnt.
- `lastError` wird ungefiltert angezeigt.
- Die Löschabfrage im Detailbereich kann einen veralteten Titel zeigen.
- Kein DOM-Test für Formulare und Dialoge; abgedeckt nur über E2E.
- Batch-Tabelle:
  - Ein Fehler in der Beschreibung ist bei eingeklappter Zeile unsichtbar.
  - Teilweise gefüllte Zeilen (ohne Titel und Start) werden still ignoriert.
  - Mehrere Fehler ohne eigene Spalte überschreiben sich im Zeilenhinweis.
- Der Dialog-Ablauf (gesperrt, Abbrechen, Escape, Fokus) ist dreimal geschrieben.
- `CATEGORY_ID_PATTERN` steht doppelt (Server und Oberfläche); in Teil 3 nach core verschieben.
- `DetailPanel.render` hat sechs Positionsparameter.
- Der Build-Test prüft nicht, dass private Pfade fehlen.

### Ende-zu-Ende-Tests
- `hono`, `@hono/node-server` und `vite` sind in `packages/viewer/package.json` nicht als Entwicklungsabhängigkeit eingetragen. Sie kommen über das Hoisting der Workspaces.
- Jeder Playwright-Lauf baut die Leseansicht und startet den Verwaltungsserver, auch `--project viewer`.
- Der Shutdown-Handler steht doppelt (`adminDev.ts`, `admin-server.ts`).
- Test 7 prüft nicht, dass nach dem abgelehnten POST nichts gespeichert wurde.
- Test 5 prüft in der Zeichnung nur, dass mindestens einer der drei Einträge sichtbar ist. Dass alle drei veröffentlicht sind, prüft er über die Daten.
- Der Arbeitsordner ist `out/e2e-admin` statt eines System-Temp-Ordners.

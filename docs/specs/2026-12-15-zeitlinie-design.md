# Zeitlinie der Weltgeschichte – Design

Stand: 2026-12-15

Markierung: **[Entscheidung Nutzer]** = vom Auftraggeber so festgelegt; **[Vorschlag]** = von Claude gesetzt, korrigierbar; **[Prüfen]** = vor dem Start zu klären, nicht verifiziert.

## 1. Absicht

Eine Webseite innerhalb eines VPN mit einer Zeitlinie vom Urknall bis heute, auf der ausgewählte Highlights (Filme, Ereignisse, später weitere Kategorien) zu sehen sind. Alle im VPN können sie ansehen; sie sollen sehr schnell durch Jahrmilliarden, Jahrtausende und Jahre scrollen und zoomen können. Ein einziger Kurator (der Auftraggeber) pflegt die Einträge und holt Kandidaten aus externen Datenbanken (TMDB, Wikidata, …), passend zum Jahr bzw. Zeitraum, in dem er sich gerade befindet, sortiert nach Erfolg/Beliebtheit.

Vermuteter Zweck (vom Nutzer nicht bestätigt): Popkultur und Zeitgeschehen nebeneinander sehen („Was lief 1980 im Kino, während …“).

## 2. Ziele

- Für alle im VPN lesbar, ohne Konto; kein öffentlicher Zugang aus dem Internet. **[Entscheidung Nutzer]**
- Nur der Kurator legt Einträge an und bearbeitet sie. **[Entscheidung Nutzer]**
- Kein Grundbestand: Jeder Eintrag wird vom Kurator bewusst ausgewählt, einzeln oder mehrere auf einmal. **[Entscheidung Nutzer]**
- Zeitraum: vom Urknall (vor ca. 13,8 Mrd. Jahren) bis heute, inkl. ungefährer Daten. **[Entscheidung Nutzer]**
- Datenmenge: in dichten Zeiten (20./21. Jh.) Hunderte Einträge pro Jahr, auf Dauer insgesamt Zehntausende. **[Entscheidung Nutzer, Gesamtzahl abgeleitet]**
- Sehr flüssiges Scrollen/Zoomen. **[Entscheidung Nutzer]**
- Kategorien erweiterbar und filterbar. **[Entscheidung Nutzer]**
- Beim Hinzufügen: alle Kandidaten des aktuellen Jahres/Zeitraums aus der Quelle, sortiert nach Erfolg/Beliebtheit. **[Entscheidung Nutzer]**
- Bilder werden auf dem eigenen Server gespeichert. **[Entscheidung Nutzer]**

## 3. Nicht-Ziele (v1)

- Konten für Betrachter, Kommentare, Beiträge von Betrachtern. **[Entscheidung Nutzer]**
- Automatischer Import („Top N pro Jahr“) ohne Auswahl durch den Kurator. **[Entscheidung Nutzer]**
- Persönliche Zeitlinien pro Person (Datenmodell soll es später nicht verbauen). **[Vorschlag]**
- Mehrsprachige Oberfläche; v1 ist Deutsch. **[Vorschlag]**
- Volltextsuche und Schlagwortfilter für Betrachter; v1 filtert nach Kategorien (siehe 7.6). **[Vorschlag]**

## 4. Anti-Ziele (wäre ein Fehlschlag, auch wenn es „funktioniert“)

- Ruckeln oder spürbares Nachladen beim Scrollen.
- Überladene, unlesbare Darstellung beim Herauszoomen.
- Die Leseansicht hängt von der Erreichbarkeit externer APIs ab.
- API-Schlüssel im Browser sichtbar.

## 5. Randbedingungen

- Betrieb nur im VPN. Die Leseansicht lädt nichts von Drittanbietern (keine externen Bilder, Schriften oder Skripte). **[Vorschlag]**
- TMDB: API-Schlüssel nötig, Quellenhinweis Pflicht. **[Prüfen: Nutzungsbedingungen für interne Nutzung und für das Speichern von Postern auf dem eigenen Server; Rate-Limits]**
- Wikidata: Daten unter CC0. Bilder von Wikimedia Commons haben eigene Lizenzen, meist mit Pflicht zur Namensnennung; Urheber und Lizenz werden mitgespeichert und angezeigt.
- Impressum/Datenschutzerklärung sind bei einer nicht-öffentlichen Seite vermutlich nicht nötig. **[Prüfen]**

## 6. Bauweisen (betrachtet)

1. **Fertige Timeline-Bibliothek (z. B. vis-timeline) + Server mit DB.** Schnell sichtbar; aber HTML-Element pro Eintrag wird bei Tausenden sichtbaren Einträgen voraussichtlich zäh; Zusammenfassen, Tiefenzeit und v.-Chr.-Darstellung müssten nachgerüstet werden.
2. **Eigene Canvas-Zeitlinie + dynamischer Server für alles.** Volle Kontrolle, Änderungen sofort sichtbar; aber jeder Betrachter belastet den Server.
3. **Eigene Canvas-Zeitlinie + statische Leseansicht + kleiner Verwaltungsserver.** Betrachter lesen nur vorab erzeugte Datenpakete; schnellste Auslieferung, einfacher Betrieb; Änderungen erscheinen nach automatischem Veröffentlichen.

**Gewählt: 3.** **[Entscheidung Nutzer]** Grund: ein Schreiber, viele Leser; Canvas trägt Datenmenge und Zeitspanne. Durch den VPN-Betrieb entfällt das CDN; die statischen Dateien liefert ein Webserver im VPN aus.

## 7. Aufbau

### 7.1 Komponenten

- **Leseansicht** (statisch): Canvas-Zeitlinie, Kategoriefilter, Detailansicht. Lädt nur Dateien vom eigenen Webserver.
- **Verwaltungsserver**: Login (ein Nutzer), SQLite-Datenbank, Anbindung an Quellen (TMDB, Wikidata), Bildablage, erzeugt beim Speichern die Datenpakete und veröffentlicht sie.
- **Verwaltungsoberfläche**: dieselbe Zeitlinie wie die Leseansicht, plus Bearbeitungsfunktionen; nur mit Login.

Technik: TypeScript für Frontend und Server, SQLite als Datenbank. **[Vorschlag, vom Nutzer mit „Empfehlung umsetzen“ angenommen]** Konkrete Frameworks/Bibliotheken: dem Builder überlassen.

### 7.2 Datumsmodell

- Jahre, Monate und Tage sind immer exakt angebbar (z. B. 1986, März 1986, 14.3.1986). **[Entscheidung Nutzer]** Nur die Genauigkeiten ab `jahrzehnt` speichern die Mitte ihres Bereichs.
- Gespeichert: Jahr (Ganzzahl, 64 Bit; reicht bis zum Urknall), optional Monat, optional Tag, Genauigkeit (`tag`, `monat`, `jahr`, `jahrzehnt`, `jahrhundert`, `jahrtausend`, `zehntausend`, `hunderttausend`, `million`, `zehn_millionen`, `hundert_millionen`, `milliarde`), Flag „ca.“.
- Jahre astronomisch gezählt (1 v. Chr. = 0, 2 v. Chr. = −1); Anzeige wandelt um. **[Vorschlag]**
- Anzeige **[Vorschlag]**: ab 10.000 v. Chr. als „v. Chr.“/Jahreszahl; davor als „vor X Jahren“ mit passender Einheit („vor 66 Mio. Jahren“, „vor 13,8 Mrd. Jahren“).
- Einträge sind Zeitpunkte oder Zeiträume (Start + optional Ende, gleiches Format).
- Position auf der Achse: Kommazahl in Jahren (Gleitkomma mit doppelter Genauigkeit; reicht vom Urknall bis zur Tagesgenauigkeit). Ungenaue Daten liegen in der Mitte ihres Bereichs, ihre Unschärfe wird angedeutet (z. B. verwaschener Marker). **[Vorschlag]**
- Kein JavaScript-`Date` für die Achse.

### 7.3 Datenmodell

- **Kategorie**: id, Name, Farbe, Symbol, Reihenfolge der Spur, Quelle (Adapter-Schlüssel oder „manuell“), zusätzliche Felder als Schema (JSON), Standard-Sortierung der Kandidatenliste.
- **Eintrag**: id, Kategorie, Titel, Originaltitel, Start, Ende (optional), Wichtigkeit (Ganzzahl 1–5), Kurzbeschreibung, Notiz des Kurators, Bild (Datei auf dem Server, Originalquelle, Urheber/Lizenz), Quelle + externe ID + Quell-Link, Schlagwörter, zusätzliche Felder (JSON), angelegt/geändert.
- **Epoche**: Name, Start, Ende, Farbe, Ebene (z. B. kosmisch, geologisch, menschheitsgeschichtlich) – für Hintergrundbänder und Sprungmarken; vom Kurator pflegbar. **[Vorschlag]**
- Eindeutigkeit über (Quelle, externe ID): ein Film kann nicht zweimal angelegt werden.
- Neue Kategorie = Datensatz + ggf. Adapter, kein Umbau der Zeitlinie.

### 7.4 Quellen-Adapter

Gemeinsame Schnittstelle je Quelle: *Kandidaten für Zeitraum suchen* (Zeitraum, optional Suchtext, Sortierung, Seite) und *Eintrag abrufen* (externe ID → normalisierter Eintrag inkl. Bild-URL).

- **Filme – TMDB**: Suche über Discover nach Erscheinungsjahr. Sortierungen umschaltbar: Anzahl Bewertungen (Standard), Popularität (heutiges Interesse), Durchschnittsbewertung, Einspielergebnis (bei älteren Filmen lückenhaft). Titel auf Deutsch, Originaltitel mitspeichern. Maßgebliches Datum: Weltpremiere/erstes Erscheinen; Kurator kann überschreiben. **[Vorschlag]**
- **Ereignisse – Wikidata**: Abfrage von Ereignissen mit Datum im gewählten Zeitraum, sortiert nach Anzahl der Wikipedia-Sprachversionen als Beliebtheitsmaß. Wikidata-Datumsgenauigkeit (bis „Milliarde Jahre“) wird auf das eigene Datumsmodell abgebildet. **[Vorschlag]**
- Der Server speichert Quell-Antworten zwischen, um Quellen zu schonen.
- Beim Speichern eines Eintrags lädt der Server das Bild herunter und erzeugt eine kleine Vorschau und eine Detailgröße. **[Entscheidung Nutzer: Bilder auf dem Server; Größen: Vorschlag]**
- Wichtigkeit wird aus dem Rang in der Quelle vorbelegt und ist vom Kurator änderbar. **[Vorschlag]**

### 7.5 Datenpakete und Detailstufen

- Für jede Zoomstufe gibt es Kacheln fester Zeitbreite, gestaffelt in Zehnerpotenzen von Milliarden Jahren bis zu einem Jahr (darunter reicht die Jahreskachel).
- Eine Kachel enthält nur Einträge, die auf dieser Stufe sichtbar sein sollen: Auswahl nach Wichtigkeit, gedeckelt auf eine Höchstzahl pro Kategorie und Teilabschnitt. Auf der feinsten Stufe alle Einträge. Leere Kacheln werden nicht erzeugt.
- Zusätzlich eine Übersichtsdatei: Kategorien, Epochen, Dichte der Einträge (für die Übersichtsleiste).
- Beim Speichern werden nur betroffene Kacheln neu erzeugt; Dateinamen mit Versionskennung, damit Browser-Caches sauber erneuert werden.
- Genaue Grenzwerte und Dateiformat: dem Builder überlassen.

### 7.6 Leseansicht

- **Hauptansicht: lineare Achse** mit Zoom vom gesamten Zeitraum (13,8 Mrd. Jahre) bis zu Tagen; Beschriftung passt sich der Zoomstufe an. Abstände bleiben maßstabsgetreu. **[Vorschlag]**
- **Übersichtsleiste: logarithmisch** (Zeit vor heute), damit Urknall, Erdgeschichte, Vorgeschichte und Gegenwart gleichzeitig sichtbar und mit einem Klick erreichbar sind; der aktuell sichtbare Ausschnitt ist darauf markiert. **[Vorschlag]**
- Epochen als Hintergrundbänder und als Sprungmarken.
- Eine Spur pro Kategorie; Kategorien ein-/ausblendbar. Da die Datenpakete pro Kategorie ausgewählt werden, ist der Kategoriefilter auf jeder Zoomstufe korrekt.
- Schlagwörter werden gespeichert und in der Detailansicht gezeigt, aber v1 bietet **keinen** Schlagwortfilter für Betrachter: Auf groben Zoomstufen enthielten die vorab ausgewählten Pakete sonst nur wenige zufällige Treffer. Ein korrekter Schlagwortfilter (eigene Pakete pro Schlagwort) ist für später vorgesehen. **[Vorschlag]**
- Zeitpunkte als Marker, Zeiträume als Balken.
- Direkte Eingabe eines Jahres oder Zeitpunkts („1980“, „500 v. Chr.“, „vor 66 Mio. Jahren“); Tastatur (Pfeile, +/−), Maus/Trackpad, Touch (Wischen, Zweifinger-Zoom).
- Klick auf Eintrag: Detailbereich (Bild, Datum, Beschreibung, Quell-Link, Bildnachweis).
- Ansicht im Link (Zeitpunkt, Zoom, Filter), teilbar.
- Nachbarbereiche werden vorgeladen; Bilder nur als kleine Vorschau, Detailgröße erst bei Bedarf.
- Barrierefreiheit: Detailbereich und eine Listenansicht der sichtbaren Einträge als normales HTML, da Canvas für Screenreader unzugänglich ist. **[Vorschlag]**
- Quellenhinweise (TMDB, Wikidata) im Fußbereich.

### 7.7 Verwaltung

- Login über OpenID Connect mit dem vorhandenen Rauthy als Anbieter. **[Entscheidung Nutzer]**
  - Ablauf: Authorization Code Flow mit PKCE; der Verwaltungsserver ist ein vertraulicher Client (Client-Secret nur auf dem Server). **[Vorschlag]**
  - Zugelassen ist nur, wer in einer konfigurierten Liste steht (E-Mail-Adresse mit `email_verified`, alternativ `sub`). Alle anderen erhalten „kein Zugriff“, auch wenn die Anmeldung bei Rauthy gelingt. **[Vorschlag]**
  - Danach eigene Sitzung per Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`); Abmelden beendet die Sitzung lokal und, falls Rauthy es anbietet, über RP-initiated Logout. **[Vorschlag]**
  - Konfiguration über Umgebungsvariablen: Issuer-URL, Client-ID, Client-Secret, Redirect-URL, zugelassene Nutzer. **[Vorschlag]**
  - Die Leseansicht braucht keine Anmeldung (Zugang über das VPN). **[Entscheidung Nutzer]**
- Auf der Zeitlinie: „Hinzufügen“ → Kategorie wählen → Kandidatenliste für das aktuelle Jahr bzw. den sichtbaren Zeitraum, sortiert, durchsuchbar, seitenweise; bereits vorhandene markiert.
- **Einzeln**: Kandidat wählen → Formular mit vorbelegten Feldern (Datum, Wichtigkeit, Beschreibung) → speichern.
- **Gesammelt (Batch)**: mehrere Kandidaten ankreuzen → Tabelle mit allen ausgewählten und vorbelegten Feldern, dort einzeln anpassbar → gemeinsam speichern. **[Entscheidung Nutzer: Batch; Ablauf: Vorschlag]**
- Nach dem Speichern automatisches Veröffentlichen (Datenpakete neu erzeugen).
- Einträge bearbeiten und löschen; manuelle Einträge ohne Quelle möglich (nötig v. a. für Tiefenzeit, wo Quellen dünn sind).
- Kategorien und Epochen anlegen/bearbeiten.

### 7.8 Leistungsziele **[Vorschlag]**

- Scrollen/Zoomen mit 60 Bildern/s auf einem gängigen Laptop und aktuellem Mittelklasse-Smartphone, auch in dichten Jahren.
- Sprung zu beliebigem Zeitpunkt: Inhalte sichtbar in unter 300 ms bei warmem Cache.
- Erster Seitenaufruf: Zeitlinie bedienbar in unter 2 s.

### 7.9 Betrieb

- Ein Server im VPN: Webserver für die statischen Dateien und Bilder, daneben der Verwaltungsserver. **[Vorschlag]**
- Der Server braucht ausgehenden Zugang zu TMDB und Wikidata (für Verwaltung und Bilder) sowie zu Rauthy (Discovery, Token-Abruf).
- Regelmäßige Sicherung der SQLite-Datei und des Bildordners.
- API-Schlüssel nur auf dem Verwaltungsserver.

## 8. Dem Builder überlassen

Frameworks und Bibliotheken, Canvas vs. WebGL im Detail, Kachelformat und -grenzen, Layout-Algorithmus gegen Überlappung in Spuren, Gestaltung im Detail, Teststrategie, Bildformate.

## 9. Offen / zu prüfen

- TMDB-Nutzungsbedingungen für interne Nutzung und gespeicherte Poster; Rate-Limits.
- Ob Impressum/Datenschutzerklärung im VPN nötig sind.
- Betriebssystem/Umgebung des Servers im VPN.
- Rauthy-Client, Issuer-URL und zugelassene Nutzer konfiguriert der Nutzer selbst beim Deployment. Die Umsetzung liefert nur die Umgebungsvariablen samt Beschreibung und testet gegen einen nachgebildeten OIDC-Anbieter. **[Entscheidung Nutzer]**

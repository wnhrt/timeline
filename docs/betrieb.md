# Betrieb der Verwaltung

Der Verwaltungsserver (`packages/server`) liefert die Leseansicht und die veröffentlichten Daten aus und bietet unter `/admin` die Verwaltung. Die Anmeldung läuft über OpenID Connect (Authorization Code Flow mit PKCE, vertraulicher Client). Dieses Dokument beschreibt Konfiguration, Start, Sicherung und den Betrieb hinter einem Webserver.

## Umgebungsvariablen

| Variable | Pflicht | Bedeutung | Standard |
| --- | --- | --- | --- |
| `OIDC_ISSUER` | ja | Issuer-URL des Anbieters; muss eine `https:`-URL sein, sonst bricht der Start mit einer Fehlermeldung ab. Die Discovery läuft über `<Issuer>/.well-known/openid-configuration`. | – |
| `OIDC_CLIENT_ID` | ja | Client-ID des vertraulichen Clients. | – |
| `OIDC_CLIENT_SECRET` | ja | Client-Secret. Liegt nur auf dem Server. | – |
| `OIDC_REDIRECT_URL` | ja | Rücksprungadresse nach der Anmeldung. Muss auf `/admin/auth/callback` enden. Ihr Origin (Schema, Host, Port) gilt als Origin der Verwaltung. | – |
| `ADMIN_ALLOWED` | ja | Kommagetrennte Liste der zugelassenen Nutzer: E-Mail-Adressen oder `sub:<wert>`, z. B. `kurator@example.org,sub:1234`. | – |
| `ZEITLINIE_DB` | nein | Pfad der SQLite-Datenbank. | `out/db/zeitlinie.db` |
| `ZEITLINIE_PUBLIC` | nein | Ordner der veröffentlichten Dateien; die Daten liegen in `<Ordner>/data`. | `out/public` |
| `ZEITLINIE_VIEWER_DIST` | nein | Gebaute Leseansicht. | `packages/viewer/dist` |
| `HOST` | nein | Bindeadresse. | `127.0.0.1` |
| `PORT` | nein | Port. | `8787` |

Relative Pfade beziehen sich auf das Verzeichnis, aus dem `npm run admin:start` aufgerufen wird. Fehlt eine Pflichtvariable oder ist ein Wert ungültig, nennt der Server beim Start alle Probleme und beendet sich.

Geheimnisse (`OIDC_CLIENT_SECRET`) gehören nicht ins Repository, sondern in die Umgebung des Dienstes (z. B. eine Datei, die nur der Dienstnutzer lesen darf).

## Hinweise zur Anmeldung

- **Freigabeliste:** `ADMIN_ALLOWED` wird bei jeder Anfrage gegen die bestehende Sitzung geprüft. Wer aus der Liste entfernt wird, verliert den Zugriff sofort, sobald der Server mit der geänderten Liste neu gestartet ist; seine Sitzung wird dabei gelöscht.
- **Zulassung per E-Mail** braucht die Angaben `email` und `email_verified` im ID-Token. Es gibt keinen Aufruf des Userinfo-Endpunkts. Eine E-Mail-Adresse gilt nur, wenn `email_verified` den Wert `true` hat. Einträge der Form `sub:<wert>` funktionieren unabhängig davon.
- **Client-Authentifizierung am Token-Endpunkt:** Der Server sendet Client-ID und Secret im Anfragekörper (`client_secret_post`). Verlangt der Anbieter `client_secret_basic`, ist das eine Codeänderung (die Authentifizierungsmethode im Login-Code), keine Konfiguration. Welche Methode Rauthy standardmäßig erwartet, ist hier nicht festgehalten; sie ist beim Einrichten zu prüfen.
- **Abmelden:** `POST /admin/logout` löscht die Sitzung und leitet mit Status 303 weiter. Wirbt der Anbieter einen `end_session_endpoint` an, geht die Weiterleitung dorthin (mit `id_token_hint` und `post_logout_redirect_uri = <Origin>/`), sonst nach `/`.
- **Sitzungs-Cookie** `zl_session`: `HttpOnly`, `SameSite=Lax`, `Path=/admin`, feste Laufzeit 12 Stunden. `Secure` wird nur gesetzt, wenn `OIDC_REDIRECT_URL` mit `https:` beginnt. Im Betrieb daher immer eine `https:`-Adresse verwenden.
- **Schreibende Anfragen** unter `/admin` müssen einen `Origin`-Header haben, der dem Origin aus `OIDC_REDIRECT_URL` entspricht. Ein vorgeschalteter Webserver darf den `Origin`-Header deshalb nicht entfernen oder umschreiben.

## Einzurichten beim Anbieter (Rauthy)

Das konfigurieren Sie selbst im Anbieter; Code und Tests enthalten keine echten Werte. Benötigt wird:

- ein Client vom Typ **vertraulich** (mit Secret),
- als Redirect-URI genau der Wert von `OIDC_REDIRECT_URL`,
- als Post-Logout-Redirect-URI `<Origin>/` (also die Startseite der Leseansicht),
- die Scopes `openid email profile`,
- Nutzer, die sich anmelden dürfen. Wer sich anmelden kann, ist damit noch nicht zugelassen: maßgeblich ist `ADMIN_ALLOWED`.

Client-ID und Secret tragen Sie als `OIDC_CLIENT_ID` und `OIDC_CLIENT_SECRET` ein, die Issuer-URL als `OIDC_ISSUER`.

## Start

```sh
npm ci
npm run build -w @zeitlinie/viewer
OIDC_ISSUER=… OIDC_CLIENT_ID=… OIDC_CLIENT_SECRET=… \
OIDC_REDIRECT_URL=https://zeitlinie.example.org/admin/auth/callback \
ADMIN_ALLOWED=kurator@example.org \
npm run admin:start
```

Der Server legt fehlende Datenbankordner an, migriert die Datenbank beim Start automatisch (`PRAGMA user_version`) und veröffentlicht einmal. Vor jedem Update daher zuerst eine Sicherung mit `.backup` anlegen (siehe [Sicherung](#sicherung)), denn Migrationen lassen sich nicht zurücknehmen. Beim Update auf die Version mit Sitzungsprüfung gegen die Freigabeliste müssen sich angemeldete Nutzer, die per E-Mail zugelassen sind, einmal neu anmelden. Danach veröffentlicht er 300 ms nach der letzten Änderung automatisch; nie laufen zwei Veröffentlichungen gleichzeitig.

Die Leseansicht braucht keine Anmeldung und läuft auch ohne den Verwaltungsserver, solange die Dateien aus `out/public/data` und dem Viewer-Build ausgeliefert werden.

### Lokale Entwicklung

`npm run admin:dev` baut die Leseansicht und startet die Verwaltung mit einem nachgebildeten Anbieter, der jede Anmeldung ohne Passwort als `dev@example.org` bestätigt. Adresse: `http://127.0.0.1:8787/admin/`. Die Datenbank `out/db/dev-admin.db` wird beim ersten Start aus `packages/server/fixtures/dev-seed.json` angelegt, die veröffentlichten Dateien liegen in `out/dev-admin/public`. Der Start bindet nur `127.0.0.1` und ist nicht für den Betrieb gedacht.

## Sicherung

Gesichert werden die Datenbank und die veröffentlichten Daten.

Die Datenbank läuft im WAL-Modus; sie darf deshalb nicht einfach kopiert werden. Sicherung im laufenden Betrieb mit der SQLite-Kommandozeile (Programm `sqlite3` muss installiert sein):

```sh
sqlite3 out/db/zeitlinie.db ".backup '/pfad/zur/sicherung/zeitlinie-$(date +%F).db'"
```

Außerdem `out/public/data` sichern (Ordner kopieren, z. B. mit `rsync -a`). Dieser Ordner lässt sich jederzeit aus der Datenbank neu erzeugen; die Datenbank ist die maßgebliche Quelle. Kurator-Notizen stehen nur in der Datenbank und werden nie veröffentlicht, die Sicherung der Datenbank ist daher entsprechend vertraulich zu behandeln.

## Betrieb hinter einem Webserver

Der Verwaltungsserver kann allein ausgeliefert werden. Üblich ist ein vorgeschalteter Webserver mit TLS, der die Leseansicht und `/data` statisch ausliefert und nur `/admin` an den Verwaltungsserver weitergibt. Beispiel für nginx (Pfade und Servername anpassen):

```nginx
server {
    listen 443 ssl;
    server_name zeitlinie.example.org;
    # ssl_certificate / ssl_certificate_key …

    # Veröffentlichte Daten: Manifest nie zwischenspeichern, Dateien mit Hash im Namen dauerhaft.
    location = /data/manifest.json {
        alias /srv/zeitlinie/out/public/data/manifest.json;
        add_header Cache-Control "no-store";
    }
    location /data/ {
        alias /srv/zeitlinie/out/public/data/;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # Verwaltung (Anmeldung, Seite, API) beim Verwaltungsserver. Der Origin-Header bleibt unverändert.
    location /admin/ {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
    }
    location = /admin {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
    }

    # Leseansicht (gebaut mit npm run build -w @zeitlinie/viewer).
    location / {
        root /srv/zeitlinie/packages/viewer/dist;
        try_files $uri /index.html;
    }
}
```

Hinweise:

- `location /admin/` plus `location = /admin` statt eines bloßen Präfixes `/admin`: Ein Präfix würde auch fremde Pfade wie `/administrator` an den Verwaltungsserver geben.
- Ein Header `X-Forwarded-Proto` ist nicht nötig: Der Server wertet ihn nicht aus. Ob das Sitzungs-Cookie `Secure` ist, bestimmt allein `OIDC_REDIRECT_URL`.
- `OIDC_REDIRECT_URL` muss die öffentliche Adresse nennen (`https://zeitlinie.example.org/admin/auth/callback`), nicht die interne.
- Der statische `location /data/` mit `immutable` ist nur richtig, weil dort ausschließlich Dateien mit Hash im Namen liegen (Kacheln, Einträge, Zeiträume). Das Manifest hat die eigene Regel darüber. Die Datenbank (`out/db`) darf nie ausgeliefert werden; die Pfade oben zeigen bewusst nur auf `out/public/data` und den Viewer-Build.
- Der Verwaltungsserver hört standardmäßig nur auf `127.0.0.1`. Bleibt es dabei, ist er nur über den vorgeschalteten Webserver erreichbar.
- Veröffentlichte Dateien werden nach einer Änderung nicht sofort gelöscht, damit offene Leseansichten mit altem Manifest weiter arbeiten.

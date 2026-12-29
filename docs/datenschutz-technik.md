# Technische Grundlagen zu Datenschutz und Informationssicherheit

Stand 25.11.2026, App-Version 0.13.0. Alle Angaben beziehen sich auf den
Code in diesem Repository; die Fundstellen sind jeweils angegeben, damit sie nachgeprüft werden können.

## 1. Zweck

«Beleg einfügen» (https://beleg.einfuegen.ch) schlägt Belegstellen in den Original-PDF einer
Strafakte nach. Eine Belegstelle wie «pag. 10.1.7» oder «Reg. 4 Bel. 5» wird eingegeben oder in einem
Text (z. B. einem Zirkulationsblatt) angeklickt, und die richtige Seite der Akte erscheint daneben.
Dazu kommen: Darstellung eines eingefügten Texts mit den Schriftfarben der Bearbeitenden, Liste aller
Belegstellen, klickbares Aktenverzeichnis, Erkennung von Gesetzesartikeln und Bundesgerichtsentscheiden.

## 2. Architektur in einem Satz

Die App ist eine **reine Browser-Anwendung ohne Server-Logik**: Der Webserver liefert nur einmal die
Programmdateien (HTML, JavaScript, CSS) aus; alle Verarbeitung von Akten und Texten geschieht im
Browser auf dem Arbeitsplatz. Es gibt **keinen eigenen Server, keine Datenbank, kein Benutzerkonto,
keine Cookies, keine Analyse- oder Tracking-Dienste**.

| Baustein | Umsetzung |
|---|---|
| Auslieferung | Firebase Hosting (Google), statische Dateien, Projekt `pwa-pdf-einfuegen`, Website `pwa-beleg-einfuegen`, eigene Domain beleg.einfuegen.ch |
| Programm | Vue 3, pdf.js (`pdfjs-dist`), eigener Word-/ZIP-Leser ([`src/docx/`](../src/docx), [`src/akten/zipReader.js`](../src/akten/zipReader.js)); alle Bibliotheken werden mitgeliefert, nichts wird zur Laufzeit von fremden Servern geladen |
| Installation | Progressive Web App: läuft im Browser-Tab oder als installiertes App-Fenster (Edge/Chrome) |
| Browser | Nur Chromium (Edge, Chrome), weil der Ordnerzugriff (File System Access API) nur dort existiert |
| Quellcode | Öffentliches GitHub-Repository `lamerentertainment/pwa-beleg-einfuegen` (MIT-Lizenz) |
| Bau und Veröffentlichung | GitHub Actions: Tests → Build → Deploy auf Firebase ([`.github/workflows/`](../.github/workflows)) |

## 3. Welche Daten wo verarbeitet werden

| Daten | Herkunft | Verarbeitung | Wird gespeichert? | Verlässt den Rechner? |
|---|---|---|---|---|
| **Akten-PDF** | Ordner oder ZIP-Datei auf dem Rechner bzw. Netzlaufwerk | Dateinamen werden gelesen (Index), eine PDF erst beim Aufschlagen; Anzeige im PDF-Viewer des Browsers (`blob:`-Adresse) | Nein. Gespeichert wird nur die **Lese-Erlaubnis** für den Ordner (Handle in IndexedDB), nicht der Inhalt. Ausnahme: Option «Kopie im App-Speicher», s. u. | Nein |
| **Aktenverzeichnis** | PDF «Aktenverzeichnis» in der Akte | Textebene mit pdf.js gelesen, zu einer Liste aufbereitet | Nein, nur im Arbeitsspeicher | Nein |
| **Eingefügter Text** (Zirkulationsblatt, Urteilsentwurf) | Zwischenablage (Ctrl+V), .docx- oder PDF-Datei | Lesen, Belegstellen und Zitate erkennen, anzeigen | Nein, nur im Arbeitsspeicher ([`src/docx/dokument.js`](../src/docx/dokument.js)); weg beim Schliessen oder Neuladen | Nein |
| **Kurzname der Akte** (z. B. «ST.2026.123») und Datum des Verknüpfens | Eingabe | Zuordnung von Links zur Akte | Ja, IndexedDB `akten` | Nur als Teil eines Links hinter `#`, s. Abschnitt 4 |
| **Kopie im App-Speicher** (optional) | Ordner/ZIP auf Netzlaufwerk | Die PDF werden in den privaten Speicher des Browsers kopiert (Origin Private File System), damit die Akte ohne Laufwerk geht | Ja, auf der lokalen Festplatte im Browserprofil, bis «Entfernen» | Nein |
| **Einstellungen** | Bedienung | Breite des Viewers, aktive Akte, Vorschau an/aus, Laufwerke an/gesperrt | Ja, `localStorage` | Nein |
| **Kommentarverzeichnisse** | Öffentliche Listen von onlinekommentar.ch und glossagens.ch, nur auf Knopfdruck | Zuordnung von Gesetzesartikeln zu Kommentaren, lokal | Ja, `localStorage` (öffentliche Daten) | Es wird nur die ganze Liste abgerufen; nichts aus dem Dokument wird gesendet |
| **Verbindungsprotokoll** | Torwächter | Jede Netzwerkanfrage der App mit Adresse, Zweck und Entscheid | Ja, IndexedDB, höchstens 500 Einträge | Nein |

Kopie im App-Speicher: Option beim Verknüpfen, nicht voreingestellt und nicht gemerkt; ab 200 MB
fragt die App nach ([`src/akten/aktenStore.js`](../src/akten/aktenStore.js)). Die Kopie liegt
unverschlüsselt im Browserprofil (Schutz nur durch die Festplattenverschlüsselung des Arbeitsplatzes)
und wird mit «Entfernen» oder dem Löschen der Website-Daten im Browser gelöscht.

Speicher-Trennung: Alle gespeicherten Daten gehören dem Browserprofil der angemeldeten Person und nur
der Herkunft `https://beleg.einfuegen.ch`. Andere Websites und andere Windows-Benutzer haben keinen
Zugriff.

## 4. Netzwerkverbindungen (abschliessende Liste)

Die App kennt zwei Modi: **«lokal»** (Standard, nach jedem Start) und **«verbunden»** (nur auf
Knopfdruck, endet automatisch nach höchstens 120 Minuten). Im Modus «lokal» geht keine einzige Anfrage
ins Netz.

| Wann | Ziel | Was wird übertragen |
|---|---|---|
| Erster Aufruf | beleg.einfuegen.ch | Abruf der Programmdateien. Google (Firebase) sieht dabei wie jeder Webserver IP-Adresse, Zeit und abgerufene Datei |
| «Nach Update suchen» (Knopf) | beleg.einfuegen.ch `/version.json` | Abruf der Versionsangabe |
| «Update laden» (Knopf) | beleg.einfuegen.ch | Abruf der neuen Programmdateien |
| «Kommentare suchen …» (Knopf, mit Erklärung) | `onlinekommentar.ch/api/commentaries`, `glossagens.ch/sitemap.xml` | Abruf der ganzen öffentlichen Verzeichnisse; keine Angaben aus dem Dokument |

Zusätzlich gibt es **Links**, die der Browser erst auf Klick in einem neuen Tab öffnet (nicht die App
selbst):

- Bundesgerichtsentscheid → `https://bger.li/<Geschäftsnummer bzw. BGE>`
- Gesetzesartikel → Fedlex-Suche mit dem Artikel (z. B. «Art. 19 Abs. 1 lit. c BetmG»)
- Hinweis auf Texterkennung → pdf.einfuegen.ch; Versionsvergleich → GitHub

Dabei werden nur die Fundstelle bzw. der Artikel übertragen, nie der umgebende Text.
`Referrer-Policy: no-referrer` verhindert, dass die Ziel-Website erfährt, von wo der Link kam.

**Links auf Belegstellen** (`https://beleg.einfuegen.ch/#akte=ST.2026.123&b=pag.10.1.7`): Alles
hinter `#` bleibt im Browser und wird nie an einen Server geschickt, auch nicht, wenn Word einen Link
vor dem Öffnen prüft. Der Server sieht nur den Aufruf von `https://beleg.einfuegen.ch/`, und auch
diesen nur, wenn die App nicht schon im Browser gespeichert ist.

## 5. Schutzmechanismen

1. **Content Security Policy** ([`csp.js`](../csp.js), als HTTP-Header in
   [`firebase.json`](../firebase.json) und als `<meta>` in `index.html`). Der Browser selbst lässt
   Verbindungen nur zur eigenen Website und zu den zwei Kommentarverzeichnissen zu
   (`connect-src 'self' https://onlinekommentar.ch https://glossagens.ch`); Programmcode nur von der
   eigenen Website (`script-src 'self'`); keine Formulare (`form-action 'none'`); keine Einbettung in
   fremde Seiten (`frame-ancestors 'none'`).
2. **Torwächter** (Service Worker, [`public/sw.js`](../public/sw.js), Regeln in
   [`public/sw-policy.js`](../public/sw-policy.js)). Jede Anfrage der App läuft hier durch. Im Modus
   «lokal» wird alles blockiert, was nicht schon im Browser gespeichert ist. Im Modus «verbunden» sind
   nur Abrufe (GET/HEAD) zu den genannten Zielen erlaubt, **Senden (POST usw.) ist immer gesperrt**.
   Jede Anfrage wird im Verbindungsprotokoll festgehalten (Seite «Verbindung» in der App).
3. **Updates nur auf Knopfdruck.** Findet der Browser von sich aus eine neue Version, verwirft der
   Torwächter sie und protokolliert das. Eine neue Version wird erst nach «Update laden» und «Neu
   laden» aktiv.
4. **Weitere HTTP-Header:** `Cross-Origin-Opener-Policy: same-origin`,
   `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`,
   `X-Content-Type-Options: nosniff`,
   `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`.
5. **Nur Lesezugriff auf Akten.** Ordner und ZIP-Dateien werden mit `mode: 'read'` verknüpft; die App
   kann Akten nicht verändern oder löschen. Nach einem Neustart des Browsers muss die Erlaubnis mit
   einem Klick erneut erteilt werden (Vorgabe des Browsers).
6. **Schalter «Laufwerke gesperrt».** Sperrt das Lesen aller verknüpften Ordner und ZIP-Dateien, ohne
   die Verknüpfungen zu löschen.
7. **Automatische Tests** ([`tests/config.test.js`](../tests/config.test.js),
   `tests/swPolicy.test.js`) stellen sicher, dass CSP-Header, `<meta>`-CSP und die Freigabeliste des
   Torwächters übereinstimmen. Ohne grüne Tests wird nichts veröffentlicht.

## 6. So lässt sich das selbst prüfen

1. **Header:** `curl -sI https://beleg.einfuegen.ch/` zeigt CSP und weitere Header.
2. **Netzwerk:** In Edge F12 → «Netzwerk», App neu laden, eine Akte verknüpfen, Text einfügen,
   Belegstellen öffnen. Es erscheinen nur Anfragen an `beleg.einfuegen.ch` (aus dem Service Worker,
   ohne Netz) und `blob:`-Adressen.
3. **Offline:** Netzwerkkabel bzw. WLAN trennen oder in F12 «Offline» wählen. Die App startet und
   arbeitet vollständig weiter.
4. **Torwächter:** F12 → «Anwendung» → «Service Worker» zeigt den aktiven Torwächter; die Seite
   «Verbindung» in der App zeigt das Protokoll aller Anfragen mit Entscheid.
5. **Speicher:** F12 → «Anwendung» → IndexedDB `akten` enthält nur Kurzname, Datum und Ordner-Handle;
   «Speicher» zeigt den Umfang.
6. **Quellcode:** Im Repository offen einsehbar; die massgebenden Dateien sind `csp.js`,
   `firebase.json`, `public/sw.js`, `public/sw-policy.js`, `src/akten/aktenStore.js`.

## 7. Restrisiken

| Risiko | Einschätzung / Massnahme |
|---|---|
| **Manipulierte neue Version** (z. B. kompromittiertes GitHub- oder Firebase-Konto): Eine neue Version könnte CSP und Torwächter ändern | Updates werden nur auf Knopfdruck installiert, nicht automatisch. Konten mit Zwei-Faktor-Anmeldung schützen; Deploy nur über GitHub Actions mit Service-Account. Erstaufruf und Updates bleiben ein Vertrauensakt gegenüber dem Herausgeber |
| **Browser-Erweiterungen** mit Zugriff auf alle Websites können Seiteninhalte lesen | Gilt für jede Web-Anwendung; durch die Richtlinien des Betriebs zu regeln |
| **Kopie im App-Speicher** liegt unverschlüsselt im Browserprofil | Nur auf ausdrücklichen Wunsch; Schutz durch Festplattenverschlüsselung und Windows-Anmeldung; «Entfernen» löscht sie |
| **Kurzname der Akte** (oft die Verfahrensnummer) steht in Links in Word-Dokumenten | Bleibt hinter `#`, wird nicht übertragen; Kurzname frei wählbar |
| **Externe Links** (bger.li, Fedlex) übertragen die angeklickte Fundstelle | Nur auf Klick; öffentliche Zitate, kein Text aus dem Dokument; kein Referrer |
| **Abhängigkeit von Google (Firebase Hosting)** | Nur für die Auslieferung der Programmdateien; keine Fachdaten. Ausfall betrifft nur Erstinstallation und Updates, nicht den Betrieb |
| **Verfügbarkeit / Wartung** | Einzelentwicklung, offener Quellcode; kein vertraglicher Support |

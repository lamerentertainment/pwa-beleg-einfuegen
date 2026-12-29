# Beleg einfügen

Belegstellen nachschlagen: «pag. 10.1.7» oder «Reg. 2 Bel. 205» eingeben oder anklicken, und die
richtige Seite der Original-PDF erscheint rechts daneben. **Vollständig lokal im Browser**: Akten und
Dokumente werden direkt vom Rechner gelesen, nie kopiert und nie hochgeladen. Nach dem ersten Laden
läuft die App ohne Internet.

Ausgeliefert über **beleg.einfuegen.ch** (Firebase Hosting). Geschwister-Apps:
[pdf.einfuegen.ch](https://pdf.einfuegen.ch) (pwa-pdf-einfuegen), batch-anon.einfuegen.ch.
Der Quellcode ist offen ([MIT-Lizenz](LICENSE)); Version und Commit stehen in der Fusszeile der App. Den Fahrplan beschreibt [`docs/PLAN.md`](docs/PLAN.md).

## Was die App heute kann (Etappen 0–4, Grundfunktionen)

- **Dokument lesen**: Zirkulationsblatt in Word kopieren und mit **Ctrl+V** einfügen (Hauptweg);
  eine .docx oder PDF öffnen oder hineinziehen geht auch (PDF: nur die Textebene, ohne Farben). Die Leseansicht zeigt die Schriftfarben der verschiedenen Personen,
  Nummerierung, Tabellen und Fussnoten ([`src/docx/`](src/docx)). Belegstellen in Klammern werden
  markiert (blau = in der Akte, rot = fehlt) und öffnen per Klick die Aktenseite; «Ausschnitte» zeigt
  nur die Absätze mit Belegstellen. **Mit Beispiel ausprobieren** lädt ein erfundenes
  Zirkulationsblatt und die passende Beispielakte (mitgeliefert, auch offline).
- **Akten verknüpfen**: ein Ordner (mit Unterordnern) oder eine ZIP-Datei je Akte, unter einem
  Kurznamen (vorgeschlagen: Name des Ordners). Der Browser erhält nur Lesezugriff
  (File System Access API, nur Chrome/Edge). Nach einem Neustart des Browsers braucht es einen Klick
  auf «Zugriff erlauben».
- **PDF erkennen** am Dateinamen ([`src/akten/actPagination.js`](src/akten/actPagination.js)):
  `pag_10_1_1-12.pdf`, `pag_10_1_7.pdf`, `R2B200ff.pdf`, `R2B200-299.pdf`, `R4.pdf`. Auszüge aus
  PDF-XChange («Seiten 4 bis 5 von R2.pdf») werden übersprungen. Die Übersicht zeigt, welche Datei
  welche Belege enthält und welche Dateien keinem Schema folgen.
- **Aktenverzeichnis** ([`src/akten/aktenverzeichnis.js`](src/akten/aktenverzeichnis.js)): Liegt eine
  «Aktenverzeichnis.pdf» in der Akte, erscheint sie als klickbare Liste; ein Klick schlägt die erste Seite
  des Eintrags auf, und der Viewer zeigt zu jeder Belegstelle die Beschreibung. pag-Akten: das oberste
  Verzeichnis (Register › Gruppe › `4.1.1-24`). Register/Beleg-Akten (`R4B1-60.pdf`): je Ordner ein
  Verzeichnis mit den Spalten «Nr. Bezeichnung», zusammengefügt. Gelesen wird die Textebene, ohne
  Texterkennung: Fehlen dort Registernummern (oft auf der ersten Seite), werden sie aus der Reihenfolge
  erschlossen; fehlen Belegnummern einzelner Einträge, aus den Nachbarn (angezeigt in Klammern).
- **Belegstelle nachschlagen** ([`src/akten/belegstelle.js`](src/akten/belegstelle.js)): `10.1.7`,
  `pag. 10.1.7`, `act. 5`, `Reg. 2 Bel. 205`, `R2B205`, `R2/205`. Die Seite erscheint im PDF-Viewer des
  Browsers am rechten Rand (Breite ziehbar, `Esc` schliesst, `/` springt ins Suchfeld).
- **Links auf eine Belegstelle**: `https://beleg.einfuegen.ch/#akte=ST.2026.123&b=pag.10.1.7`
  («Link kopieren» im Viewer). Alles steht hinter dem `#`: Diesen Teil schickt der Browser nie an den
  Server, auch nicht, wenn Word einen Link vor dem Öffnen prüft. Ist die App installiert, öffnet ein
  Link im schon offenen App-Fenster (`launch_handler: focus-existing`, `launchQueue`). Ohne `akte=`
  gilt die gewählte Akte; ein unbekannter Kurzname bietet die vorhandenen Akten an.

## Offline und ohne Datenabfluss

Übernommen aus pwa-pdf-einfuegen, aber strenger, weil keine Modelle geladen werden:

- **Content Security Policy** ([`csp.js`](csp.js)): `connect-src 'self'`, kein fremder Server. Die
  Aktenseiten kommen als `blob:` in den Viewer (`frame-src blob:`).
- **Torwächter** ([`public/sw.js`](public/sw.js), Regeln in [`public/sw-policy.js`](public/sw-policy.js)):
  Die App liegt im Browser-Speicher; im Modus «lokal» (Standard, nach jedem Start) geht keine einzige
  Anfrage ins Netz. «Verbunden» gibt es nur auf Knopfdruck und nur für das App-Update. Jede
  Netzwerkanfrage landet im Verbindungsprotokoll.
- **Updates** nur auf Knopfdruck (Seite *Programmupdate*).
- [`tests/config.test.js`](tests/config.test.js) sorgt dafür, dass CSP, HTTP-Header und Torwächter
  übereinstimmen.

## Herkunft des Codes

Kopiert und nicht als Paket geteilt, damit jede App für sich autonom bleibt. Ändert sich das
Aktenschema, wird es in beiden Apps bewusst nachgeführt.

| Datei | Herkunft |
|---|---|
| `src/akten/actPagination.js`, `belegstelle.js`, `zipReader.js` + Tests | iusable_anonymization `src/utils/` (36e93a6); `belegstelle.js` um Aufzählungen erweitert |
| `src/zitate/citations.js` + Tests | pwa-pdf-einfuegen `src/process/citations.js` (ecd42d0), ergänzt um `findCitationHits` |
| `src/akten/aktenStore.js`, `belegViewer.js`, `src/components/BelegViewer.vue` | iusable_anonymization `aktenOrdner.js`, `belegViewer.js`, `BelegViewer.vue`, umgebaut auf mehrere Akten mit Kurznamen |
| `public/sw.js`, `public/sw-policy.js`, `src/net/connection.js`, `ModeSwitch.vue`, `VerbindungView.vue`, `vite.config.js` | pwa-pdf-einfuegen, ohne Modelle und ohne «cross-origin isolation» |

## Beispiele

`public/beispiele/` (Zirkulationsblatt.docx und `akte/`) wird von
[`scripts/beispiele/build.mjs`](scripts/beispiele/build.mjs) erzeugt und eingecheckt; die Tests lesen
das Zirkulationsblatt. Nach einer Änderung am Skript: `node scripts/beispiele/build.mjs`.

## Entwickeln

```sh
npm install
npm run dev        # Entwicklungsserver (ohne Torwächter)
npm test           # Vitest
npm run build && npm run preview   # mit Torwächter, so wie ausgeliefert
```

## Veröffentlichen

Die App ist eine **zweite Website im Firebase-Projekt `pwa-pdf-einfuegen`** (Site-ID
`pwa-beleg-einfuegen`, siehe [`.firebaserc`](.firebaserc)). Ein eigenes Projekt braucht es nicht.
Jede Website hat ihre eigene Domain und damit ihren eigenen Browser-Speicher; die Apps sehen also
die Akten der anderen nicht.

Der Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) testet und baut jeden
Push. Veröffentlicht wird `main`, sobald einmalig eingerichtet ist:

```sh
# 1. Website im bestehenden Projekt anlegen
firebase hosting:sites:create pwa-beleg-einfuegen --project pwa-pdf-einfuegen
# 2. Schlüssel des GitHub-Dienstkontos dieses Projekts als Secret hinterlegen
gcloud iam service-accounts keys create /tmp/sa.json \
  --iam-account github-action-1459208052@pwa-pdf-einfuegen.iam.gserviceaccount.com
gh secret set FIREBASE_SERVICE_ACCOUNT -R lamerentertainment/pwa-beleg-einfuegen < /tmp/sa.json && rm /tmp/sa.json
# 3. Deploy-Schritt einschalten
gh variable set FIREBASE_DEPLOY -R lamerentertainment/pwa-beleg-einfuegen --body true
```

4. In der Firebase-Konsole (Hosting → Website `pwa-beleg-einfuegen` → Benutzerdefinierte Domain)
   `beleg.einfuegen.ch` verbinden und den angezeigten DNS-Eintrag beim Anbieter von einfuegen.ch setzen.

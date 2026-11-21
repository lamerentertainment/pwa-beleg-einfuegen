# Plan: Beleg einfügen

Stand 21.11.2026. Lebendes Dokument: Jede Etappe wird beim Abschluss hier nachgeführt.

## Ziel

Eine eigene App, deren Hauptaufgabe das Nachschlagen von Belegstellen in den Original-PDF einer Akte
ist. Einmal geladen, läuft sie wie pwa-pdf-einfuegen, batch-anon und iusable vollständig autonom
ohne Internet.

- Word-Datei (.docx) ablegen oder öffnen → gut lesbar dargestellt, Belegstellen markiert, ein Klick
  zeigt die Aktenseite.
- Wahlweise nur die Abschnitte mit Belegstellen (Ausschnitte).
- Später: eine neue .docx-Fassung mit Links auf jede Belegstelle, die über diese App die PDF öffnen.

## Entscheide

| Frage | Entscheid |
|---|---|
| Name / Adresse | **beleg.einfuegen.ch**, Repository **pwa-beleg-einfuegen** |
| Sichtbarkeit | **privat** (GitHub lamerentertainment/pwa-beleg-einfuegen), keine Lizenzdatei |
| Verhältnis zu iusable | **iusable bleibt autonom** und behält seinen eigenen Aktenzugriff (Branch `feat/aktenzugriff`). Gemeinsamer Code wird kopiert, nicht geteilt (Herkunft im README). Akten müssen pro App verknüpft werden (eigene Subdomain = eigener Browser-Speicher). |
| Technik | Vite, Vue 3, Tailwind/daisyUI, Vitest, Firebase Hosting, GitHub Actions – wie pwa-pdf-einfuegen |
| Netz | `connect-src 'self'`, Torwächter ohne fremde Ziele; externe Links (bger.li, Fedlex) öffnen sich erst auf Klick in einem neuen Tab |
| Browser | Chrome/Edge (File System Access API); Zielumgebung Windows mit Edge |

## Etappen

### Etappe 0 – Gerüst ✅ (0.1.0)

Repository, Torwächter (Service Worker), CSP, Programmupdate auf Knopfdruck, Verbindungsprotokoll,
Deploy-Workflow, Tests. Manifest mit `launch_handler: focus-existing`, damit Links im schon offenen
App-Fenster landen.

Hosting: zweite Website `pwa-beleg-einfuegen` im bestehenden Firebase-Projekt `pwa-pdf-einfuegen`
(kein neues Projekt nötig). Offen: Website anlegen, Secret, Variable `FIREBASE_DEPLOY`, DNS für
beleg.einfuegen.ch (README «Veröffentlichen»).

### Etappe 1 – Akten verknüpfen, Belegstelle nachschlagen ✅ (0.1.0)

- Mehrere Akten, je Ordner oder ZIP-Datei, unter einem Kurznamen (umbenennbar, eindeutig).
- Übersicht: welche Datei welche Belege enthält, Dateien ohne Aktenschema, PDF-XChange-Auszüge.
- Suchfeld (`/`), PDF-Viewer des Browsers am rechten Rand, «Neuer Tab».
- Links `#akte=<Kurzname>&b=pag.10.1.7` bzw. `b=R2B205`: beim Start, bei Änderung des Hashs und über
  `launchQueue`; «Link kopieren» im Viewer. Unbekannter Kurzname → Auswahl der vorhandenen Akten.
- End-to-end geprüft in Chrome (Playwright, Testakte im Origin Private File System): Suche, Links,
  zu wenige Seiten, unbekannte Akte, keine Belegstelle, Start über Link, Neustart offline.

Offen: Test mit echtem Ordnerdialog/Netzlaufwerk unter Windows/Edge und mit installierter App
(Link aus Word → offenes App-Fenster).

### Etappe 2 – Word-Datei lesen und lesbar darstellen

- Eigener Leser für das Word-Format (nicht mammoth): `word/document.xml`, Fussnoten
  (`footnotes.xml`), Endnoten, Überschriften über die Formatvorlagen (`styles.xml`), Aufzählungen
  (`numbering.xml`, vereinfacht), Tabellen, Änderungsverfolgung (angenommene Fassung).
- Warum kein mammoth: Für die Ausschnitte (Etappe 4) und die Links (Etappe 5) muss jeder Treffer genau
  einer Stelle im Original zugeordnet bleiben, also Absatz, Textstück (`w:r`) und Position darin. Word
  zerlegt Text oft mitten in einer Belegstelle in mehrere Textstücke. Der Leser setzt deshalb pro
  Absatz den Text zusammen und merkt sich, aus welchem Textstück jedes Zeichen kommt.
- ZIP lesen mit dem vorhandenen `zipReader.js`.
- Leseansicht mit ruhiger Typografie, Inhaltsverzeichnis aus den Überschriften am Rand, Fussnoten als
  Einblendung oder am Rand. Datei ablegen oder über den Dateidialog öffnen; sie bleibt im Speicher.
- Tests mit Beispieldateien: 2–3 anonymisierte echte Urteile/Plädoyers (vom Nutzer), dazu kleine
  synthetische .docx für Randfälle (zerstückelte Textstücke, Fussnoten, Änderungen, Tabellen).

### Etappe 3 – Belegstellen im Text

- `findBelegstellen` für Fliesstext ausbauen: in Klammern, «f.»/«ff.», Bereiche «pag. 10.1.7–9»,
  Aufzählungen «pag. 10.1.7, 10.1.9 und 10.2.1» (übernehmen das Präfix), «act. 5»,
  «Reg. 2 Bel. 205 ff.», Belegstellen in Fussnoten.
- Markierung nach Zustand: gefunden / nicht in der Akte / ausserhalb des Seitenbereichs.
- Klick öffnet die Seite rechts; bei «f.»/«ff.» weiterblättern.
- Seitenleiste: alle Belegstellen nach Register gruppiert, Anzahl, Sprung zur Textstelle.
- Akte zum Dokument: zuletzt gewählte oder anhand eines Kurznamens im Dateinamen vorgeschlagen.

### Etappe 4 – Ausschnitte

- Nur Absätze mit Belegstellen, je mit Überschriftenpfad (z. B. «II. Sachverhalt › 3. Einvernahmen»);
  Absätze davor/danach aufklappbar.
- Filter nach Register/Beleg; Rückwärtssuche «Wo wird pag. 10.1.7 zitiert?».

### Etappe 5 – Neue Word-Fassung mit Links

- Echte `w:hyperlink` um jede Belegstelle, Textstücke an den Grenzen aufgetrennt, Formatierung bleibt.
  Speichern als «…_verlinkt.docx». ZIP schreiben: eigener kleiner Schreiber mit `CompressionStream`
  oder fflate (lokal eingebunden).
- Eingefügte Links gekennzeichnet → «Links entfernen» stellt das Original wieder her.
- Linkziel wie in Etappe 1 (`#akte=…&b=…`), Kurzname der Akte wählbar.
- Prüfen in Word (Windows/Mac) und LibreOffice.
- Verworfen: Links direkt auf die Datei (`file://`). Weder PDF-XChange noch Acrobat springen damit aus
  Word auf die Seite, und die Links brechen, sobald der Ordner verschoben wird.

### Etappe 6 – Eigener PDF-Viewer (pdf.js)

Statt des Browser-Viewers im iframe: Seitenvorschau, Hervorheben, «Belegstelle kopieren». Grundlage
für mehrere Zusatzdienste. Braucht dann `script-src 'wasm-unsafe-eval'` und die pdf.js-Decoder aus
`/vendor` (wie pwa-pdf-einfuegen).

## Zusatzdienste (nach Nutzen)

1. **Belegprüfung vor dem Versand**: nicht auflösbare Stellen (Tippfehler, Beleg ausserhalb des
   Bereichs, unbekanntes Register), uneinheitliche Schreibweisen. Kostet wenig nach Etappe 3.
2. **«Belegstelle kopieren» im Viewer**: beim Schreiben im PDF blättern, ein Klick legt «pag. 10.1.9»
   in die Zwischenablage. Die umgekehrte Richtung, beim Verfassen wohl der grösste Zeitgewinn
   (Etappe 6).
3. **Gesetzesartikel und Entscheide erkennen**: `src/process/citations.js` aus pwa-pdf-einfuegen
   übernehmen; BGE/Geschäftsnummern → bger.li, Artikel → Fedlex, erst auf Klick in neuem Tab.
4. **Gesetzestexte ohne Internet**: ausgewählte Erlasse (StGB, StPO, JStPO, BetmG, SVG, AIG, ggf.
   OR/ZGB) beim Bauen der App aus Fedlex als JSON einbauen, mit Stand-Datum; Klick auf «Art. 47 StGB»
   zeigt den Wortlaut im Seitenpanel. BGE bleiben externe Links.
5. **Belegverzeichnis**: Beleg → Fundstellen im Dokument, als Export in .docx oder .csv.
6. **Mappe der zitierten Belege**: alle zitierten Seiten als ein PDF mit Lesezeichen (pdf-lib, lokal),
   z. B. für die Rechtsmittelinstanz oder die Vorbereitung der Verhandlung.
7. **Volltextsuche in den Akten** über die Textebene der PDF («Wo steht ‹Messer›?» → Belegstelle);
   später OCR aus pwa-pdf-einfuegen für Scans.

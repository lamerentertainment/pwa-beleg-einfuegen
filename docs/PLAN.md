# Plan: Beleg einfügen

Stand 22.11.2026 (0.5.0). Lebendes Dokument: Jede Etappe wird beim Abschluss hier nachgeführt.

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
| Zwischenablage zuerst | Hauptweg ist **Ctrl+V** (Word-HTML mit Farben, Nummern, Fussnoten), die Datei ist Nebenweg. Für Etappe 5 heisst das: Links lassen sich nur in eine geöffnete .docx einbauen; beim Einfügen bleibt nur «Kopieren mit Links» (HTML zurück in die Zwischenablage). |

## Etappen

### Etappe 0 – Gerüst ✅ (0.1.0)

Repository, Torwächter (Service Worker), CSP, Programmupdate auf Knopfdruck, Verbindungsprotokoll,
Deploy-Workflow, Tests. Manifest mit `launch_handler: focus-existing`, damit Links im schon offenen
App-Fenster landen.

Hosting: zweite Website `pwa-beleg-einfuegen` im bestehenden Firebase-Projekt `pwa-pdf-einfuegen`
(kein neues Projekt nötig). Website, Secret und Variable `FIREBASE_DEPLOY` eingerichtet, live auf
https://pwa-beleg-einfuegen.web.app. Offen: Domain beleg.einfuegen.ch in der Firebase-Konsole und DNS
(README «Veröffentlichen»).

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

### Etappe 2 – Word-Datei lesen und lesbar darstellen ✅ (0.2.0)

Hauptzweck: **Zirkulationsblätter** (Urteilsentwürfe, die unter den Gerichtsmitgliedern zirkulieren).
Dort gibt es keine Änderungsverfolgung und keine Kommentare; stattdessen schreibt jede Person in
ihrer eigenen **Schriftfarbe** hinein. Belegstellen stehen **in Klammern im Text**.

- Eigener Leser ([`src/docx/`](../src/docx)): eigener XML-Parser (gleich im Browser und in den Tests),
  Formatvorlagen mit Vererbung, Nummerierung wie Word («II.», «1.», «2.3.1»), Fuss- und Endnoten,
  Tabellen mit verbundenen Zellen, Felder (nur Ergebnis), Links, Inhaltssteuerelemente; Änderungen
  würden angenommen, versteckter Text fehlt. Jedes Textstück behält seine Position im Absatz und seine
  Nummer im Original (Grundlage für Etappe 5).
- Warum kein mammoth: Für die Ausschnitte und die Links muss jeder Treffer genau einer Stelle im
  Original zugeordnet bleiben; Word zerlegt Text oft mitten in einer Belegstelle in mehrere Textstücke.
- Leseansicht auf hellem «Papier» (auch im dunklen Modus), mit Schriftfarben, Hervorhebungen, Fett,
  Kursiv usw.; Inhaltsverzeichnis aus den Überschriften; Fussnoten als Einblendung und am Ende.
- Öffnen, **Zwischenablage zuerst** (0.3.0): Die Startseite ist ein Einfügefeld (hat gleich den
  Fokus, Ctrl+V überall auf der Seite) mit dem Knopf «Zwischenablagentext einfügen»; Word-Datei und
  Beispiel sind Nebenwege. Aus Word kommt HTML in die Zwischenablage; [`readHtml.js`](../src/docx/readHtml.js)
  macht daraus dasselbe Modell wie bei .docx: Schriftfarben und Hervorhebungen (Inline-Stile),
  Überschriften mit Nummer (`mso-list:Ignore`), Listen, Tabellen, Fussnoten (`#_ftn1`, auch Google
  Docs `#ftnt1` und LibreOffice `#sdfootnote1sym`; Chrome macht daraus ganze Adressen, gezählt wird
  nur der Teil nach `#`). Ohne brauchbares HTML gilt der reine Text.
- **Mitgelieferte Beispiele** ([`scripts/beispiele/build.mjs`](../scripts/beispiele/build.mjs)): ein
  erfundenes Zirkulationsblatt mit Word-typischen Eigenheiten und die passende Beispielakte (PDF, mit
  Aktenverzeichnis). Es zeigt den ganzen Funktionsumfang (0.8.2): Aufzählungen («Reg. 4 Bel. 2, Bel. 3, 6»,
  «pag. 3.1.2, .3 und .5»), Gesetzesartikel und Bundesgerichtsentscheide (echte Urteile zum Thema). Sie
  liegen im App-Speicher, funktionieren also auch offline («Mit Beispiel ausprobieren», «Beispielakte»).
- Echte Zirkulationsblätter liegen nicht vor; getestet wird mit erfundenen Beispielen.

Noch zu prüfen: echtes Word unter Windows (Edge), v. a. Fussnoten und automatische Nummern; Feldfunktionen
und Querverweise kommen als Text an.

### Etappe 3 – Belegstellen im Text ✅ (0.2.0, Grundfunktion)

- Erkannt (auch über zerstückelte Textstücke hinweg): «(pag. 10.1.7 f.)», «act./Bel. 3.1.4 ff.»,
  «Reg. 4 Bel. 5 Ziff. 8» (Ziff. gehört zur Markierung, spielt beim Öffnen keine Rolle),
  «pag. 10.1.3, 10.1.9 und 10.2.1», «pag. 10.1.1–6», «R4B9», Zusätze «S. 3», «Z. 12», «Frage 15».
  Daten, Erwägungen («E. 2.1») und BGE bleiben unmarkiert.
- Markierung nach Zustand in der gewählten Akte: blau = gefunden, rot gewellt = keine Datei enthält
  den Beleg, grau gestrichelt = Akte nicht eingelesen.
- Klick öffnet die Seite rechts; Liste «Belege» am Rand (sortiert, Anzahl, Sprung zur Textstelle).
- Suchfeld unter «Akten» versteht dieselben Formen, auch «R3B4», «3.1.205», «(pag. 3.1.4 ff.)».

Offen: bei «f.»/«ff.» und Bereichen im Viewer weiterblättern (Etappe 6); Akte anhand des Dateinamens
vorschlagen; Zustand «Datei hat zu wenige Seiten» schon in der Markierung (braucht Seitenzahl je PDF).

### Etappe 4 – Ausschnitte ✅ (0.2.0, Grundfunktion)

- Umschalter «Ganz | Ausschnitte»: nur Absätze und Tabellen mit Belegstellen (auch über ihre
  Fussnote), je mit Überschriftenpfad («II. Erwägungen › 1. Beweiswürdigung»).

Belegliste (0.3.1): Klick auf die Zeile springt zur Stelle im Text und lässt sie kurz aufleuchten,
weitere Klicks zur nächsten Fundstelle; Klick auf den Beleg öffnet die Aktenseite. Schalter «Vorschau»
zeigt unter jedem Beleg jede Fundstelle mit wenigen Wörtern davor und danach (doppelt zitiert =
zwei Zeilen; anklickbar). Die App nutzt die ganze Fensterbreite.

**PDF öffnen** (0.12.0, [`readPdf.js`](../src/docx/readPdf.js)): wählen, hineinziehen oder als Datei
einfügen; gelesen wird die Textebene (pdf.js, kein OCR – gescannte PDF werden gemeldet). Zeilen aus
den Textstücken (kleine hochgestellte Zeichen wie Fussnotenzeichen zur richtigen Zeile), Absätze aus
grösseren Zeilenabständen, Worttrennung am Zeilenende zusammengefügt, «Seite N»-Vermerke. Überschriften:
grössere Schrift oder einzeln stehende Zeile mit Gliederungsnummer («II.», «1.», «2.3») ohne
Schlusszeichen (kein Datum). Farben und Fussnoten fehlen (Hinweis über dem Text). Das Beispiel als PDF
(LibreOffice) ergibt dieselben 23 Belegstellen und 5 Überschriften wie die .docx.

**Laufwerke an/gesperrt** (0.11.0, Knopf oben neben «Lokal», standardmässig an, gemerkt): «Lokal» heisst
kein Internet; Ordner/ZIP auf diesem Rechner und auf Netzlaufwerken im Intranet liest der Browser über
das Betriebssystem (der Torwächter sieht das nicht). Gesperrt: keine verknüpfte Akte wird gelesen
(Index und Verzeichnis vergessen, Viewer meldet «laufwerkGesperrt», Verknüpfen aus); Kopien im
App-Speicher und die Beispielakte gehen weiter. Ob ein Ordner auf einem Netzlaufwerk liegt, verrät
der Browser nicht – deshalb gilt die Sperre für alle verknüpften Ordner und ZIP-Dateien.

**Kopie im App-Speicher** (0.7.0, Option beim Verknüpfen, nicht voreingestellt und nicht gemerkt):
für Akten auf Netzlaufwerken. Die PDF eines Ordners (mit Unterordnern) bzw. die ZIP-Datei werden ins
Origin Private File System kopiert (`navigator.storage.persist()` erbeten); die Akte zeigt danach auf
die Kopie, braucht weder Laufwerk noch Erlaubnis und läuft samt App-Start vollständig offline. Über
200 MB fragt die App nach (Grösse, freier Platz; «Nur verknüpfen» als Ausweg), bei zu wenig Platz
bietet sie nur das Verknüpfen an. Fortschritt laufend (auch innerhalb einer grossen ZIP-Datei),
Abbrechen löscht die halbe Kopie. «Entfernen» löscht die Kopie erst nach einem zweiten Klick. Offen:
Kopie aus dem Original erneuern (heute: entfernen und neu kopieren).

**Aufzählungen** (0.6.0): «Reg. 4 Bel. 56, Bel. 67, Bel. 70», «Reg. 4 Bel. 56, 67, 70», «R4B56, 67»,
«pag. 3.1.4, .5, .7» und «pag. 3.1.4, 5 und 7» – jede Nummer ist eine eigene Stelle (kurze Nummern
ersetzen die letzte Stufe der vorangehenden vollen). Eine blosse Zahl zählt nur vor Komma, «und»,
Klammer, «f./ff.», Punkt oder Ende («pag. 10.1.7, 3 Personen» bleibt Text).
Zusätze unterbrechen eine Aufzählung nicht (0.11.3): «Reg. 12 Bel. 56 ff., Bel. 94, Bel. 106 ff.»,
«pag. 10.2.1 S. 3, 10.2.4»; nach «Ziff. 8», «S. 3», «Z. 5» gilt eine blosse Zahl als Fortsetzung
davon (nächste Ziffer/Seite/Zeile), nicht als Beleg – mit «Bel.» oder voller Nummer schon.

**Aktenverzeichnis** (0.5.0): Liegt in der Akte eine PDF «Aktenverzeichnis» (am wenigsten tief),
liest [`aktenverzeichnis.js`](../src/akten/aktenverzeichnis.js) deren Textebene mit pdf.js (kein
OCR) und zerlegt sie in Register › Gruppe › Einträge (Seiten von–bis, Datum, Beschreibung;
umbrochene Zeilen, «7.2.0a», «41.2.9-»). Unter «Akten» erscheint es als klickbare Liste mit Filter
(leere Register ausgeblendet), Klick öffnet die erste Seite; rot = Stelle fehlt in der Akte. Die
Beschreibung erscheint auch im Viewer unter der offenen Stelle und als Tooltip über Belegstellen im
Dokument. Ein gescanntes Verzeichnis ohne Textebene wird gemeldet; OCR wäre ein eigener Schritt.

**Schnellablage** (0.4.0, Akten › Belegstelle nachschlagen, neben dem Suchfeld): einen kopierten
Absatz mit Ctrl+V ablegen; die erste Belegstelle öffnet sich sofort im PDF der aktiven Akte, alle
gefundenen stehen darunter zum Durchklicken (farbig nach Status), «Als Dokument zeigen» öffnet den
Text im Bereich Dokument. Der Viewer hat zudem «PDF-Programm» (Kopie herunterladen, Seite im Namen).

Offen: Absätze davor/danach aufklappen; Filter nach Register/Beleg.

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
3. ✅ **Gesetzesartikel und Entscheide erkennen** (0.8.0): `src/zitate/citations.js` aus
   pwa-pdf-einfuegen (ecd42d0) samt Tests, ergänzt um `findCitationHits` (Stellen im Text). Im
   Dokument farbig hinterlegt (0.10.1: Urteile violett, Artikel türkis; Artikel bis und mit Erlass, «Art. 19 Abs. 1 lit. c BetmG»),
   Seitenleiste «Urteile» und «Gesetzesartikel» (0.10.0, je eingeklappt, mit Anzahl, Sprung, Vorschau und
   «Im Text hervorheben», standardmässig an; aus = schlichter Text, Sprung geht weiter); BGE/Geschäftsnummern → bger.li,
   Artikel → Fedlex-Suche, erst auf Klick in neuem Tab (nur die Fundstelle wird übertragen).
   Überlappt eine Fundstelle eine Belegstelle, gilt die Belegstelle.
3a. ✅ **Kommentare zu den Artikeln** (0.9.0, [`kommentare.js`](../src/zitate/kommentare.js)): auf Wunsch
   («Kommentare suchen …» unter Fundstellen, mit Erklärung) kurz im Modus «verbunden» die ganzen
   Verzeichnisse laden: Onlinekommentar `/api/commentaries?language=de` (8 Seiten, CORS *) und
   Glossagens `sitemap.xml`. Nie einzelne Artikel abfragen → nichts aus dem Dokument verlässt den
   Rechner; Zuordnung lokal, Verzeichnisse in localStorage, danach offline. Priorität Onlinekommentar,
   sonst Glossagens; Link unter dem Artikel. Torwächter-Freigabe und `connect-src` nur für genau
   diese zwei Adressen (Tests). Danach sofort zurück auf «lokal» (ausser es war schon verbunden).
4. **Gesetzestexte ohne Internet**: ausgewählte Erlasse (StGB, StPO, JStPO, BetmG, SVG, AIG, ggf.
   OR/ZGB) beim Bauen der App aus Fedlex als JSON einbauen, mit Stand-Datum; Klick auf «Art. 47 StGB»
   zeigt den Wortlaut im Seitenpanel. BGE bleiben externe Links.
5. **Belegverzeichnis**: Beleg → Fundstellen im Dokument, als Export in .docx oder .csv.
6. **Mappe der zitierten Belege**: alle zitierten Seiten als ein PDF mit Lesezeichen (pdf-lib, lokal),
   z. B. für die Rechtsmittelinstanz oder die Vorbereitung der Verhandlung.
7. **Volltextsuche in den Akten** über die Textebene der PDF («Wo steht ‹Messer›?» → Belegstelle);
   später OCR aus pwa-pdf-einfuegen für Scans.

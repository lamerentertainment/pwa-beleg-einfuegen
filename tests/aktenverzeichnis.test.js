import { describe, expect, it } from 'vitest';
import {
    detectFormat, eintragLabel, findEintrag, findVerzeichnisFiles, groupLines, isEmptyRegister, mergeVerzeichnisse,
    parseVerzeichnis, readVerzeichnis, selectVerzeichnisse,
} from '../src/akten/aktenverzeichnis.js';
import { parseBelegstelle } from '../src/akten/belegstelle.js';

// Aufbau wie die Aktenverzeichnisse der Staatsanwaltschaft (Angaben erfunden)
const LINES = `Akten-Nr. ST 25 999 / Beispiel                 Seite 1
AKTEN-VERZEICHNIS
                    21.01.2020
Register 1 Anklage (siehe separater Ordner)
1.1        Anklage an das Kriminalgericht vom 21.01.2020 gegen A.
           Zustellnachweise
Register 2 Reserve
2.1
Register 4 Einvernahmen STA / durch die STA delegierte EV /
           schriftliche Berichte nach Art. 145 StPO
4.1        A. B.
4.1.1-24   13.01.2020   Einvernahme mit A. B. als beschuldigte Person, Ziff. 1 – 152
4.1.25-27               Beilagen 1 – 3 zur Einvernahme
4.1.28-38  20.01.2020   Einvernahme mit A. B. als beschuldigte Person,
                        Ziff. 1 – 65
Register 7 Anzeigen / Strafanträge
7.2        MROS-Meldung vom 11.01.2020
7.2.0a     10.01.2020   Aktenvermerk betr. Telefonat mit MROS
7.2.1-3    11.01.2020   MROS-Meldung
41.2.9-    12.01.2020   Eingabe RA X betr. Gesuch
41.2.93    14.01.2020   E-Mail betr. Zustellung Einvernahmeprotokoll vom
           13.01.2020 inkl. Lesebestätigung`.split('\n');

describe('parseVerzeichnis', () => {
    const v = parseVerzeichnis(LINES);

    it('erkennt Register, Gruppen und Einträge', () => {
        expect(v.count).toBe(7);
        expect(v.registers.map(r => r.nr)).toEqual([1, 2, 4, 7, 41]);
        const r4 = v.registers.find(r => r.nr === 4);
        expect(r4.title).toBe('Einvernahmen STA / durch die STA delegierte EV / schriftliche Berichte nach Art. 145 StPO');
        expect(r4.groups[0]).toMatchObject({ nr: '4.1', title: 'A. B.' });
        expect(r4.groups[0].entries.map(eintragLabel)).toEqual(['4.1.1–24', '4.1.25–27', '4.1.28–38']);
        expect(r4.groups[0].entries[2]).toMatchObject({ date: '20.01.2020', text: 'Einvernahme mit A. B. als beschuldigte Person, Ziff. 1 – 65' });
        expect(r4.groups[0].entries[1].date).toBeNull();
    });

    it('Fortsetzungszeilen, auch wenn sie mit einem Datum beginnen', () => {
        const e = v.registers.find(r => r.nr === 41).groups[0].entries.at(-1);
        expect(e.text).toBe('E-Mail betr. Zustellung Einvernahmeprotokoll vom 13.01.2020 inkl. Lesebestätigung');
        expect(v.registers[0].groups[0].title).toBe('Anklage an das Kriminalgericht vom 21.01.2020 gegen A. Zustellnachweise');
    });

    it('Zusätze und fehlendes Ende', () => {
        const g = v.registers.find(r => r.nr === 7).groups[0];
        expect(g.entries.map(eintragLabel)).toEqual(['7.2.0a', '7.2.1–3']);
        expect(v.registers.find(r => r.nr === 41).groups[0].entries[0]).toMatchObject({ from: '41.2.9', to: null });
    });

    it('leere Register', () => {
        expect(v.registers.filter(isEmptyRegister).map(r => r.nr)).toEqual([1, 2]);
    });

    it('findet den Eintrag zu einer Belegstelle', () => {
        expect(findEintrag(v, parseBelegstelle('pag. 4.1.30')).from).toBe('4.1.28');
        expect(findEintrag(v, parseBelegstelle('pag. 4.1.24')).from).toBe('4.1.1');
        expect(findEintrag(v, parseBelegstelle('pag. 7.2.2')).from).toBe('7.2.1');
        expect(findEintrag(v, parseBelegstelle('pag. 4.1.99'))).toBeNull();
        expect(findEintrag(v, parseBelegstelle('R4B5'))).toBeNull();
    });
});

describe('groupLines', () => {
    it('setzt Textstücke nach Höhe zu Zeilen zusammen', () => {
        const item = (str, x, y, width = str.length * 5) => ({ str, transform: [9, 0, 0, 9, x, y], width, height: 9 });
        const lines = groupLines([
            item('4.1.1-24', 50, 700), item('Einvernahme', 215, 700.4), item('13.01.2020', 140, 699.8),
            item('Register 4', 50, 720),
        ]);
        expect(lines).toEqual(['Register 4', '4.1.1-24   13.01.2020   Einvernahme']);
    });
});

// Register/Beleg-Akten (R7B1-60.pdf): ein Verzeichnis je Ordner, Spalten «Nr. Bezeichnung». In der
// Textebene fehlen die Registernummern der ersten Seite und die Nummern mancher Einträge
// (Aufbau wie die Verzeichnisse der Staatsanwaltschaft, Angaben erfunden).
const ORDNER_1 = `Akten-Nr. XY1 25 1234 56                                          Seite 1
AKTEN-VERZEICHNIS                                                   Ordner 1
                              19.01.2020
Register       Entscheid / Anklage
Nr.            Bezeichnung
               Anklage an das Kriminalgericht vom 19.01.2020
Register       Einvernahmeprotokolle Staatsanwaltschaft
Nr.            Bezeichnung
1-12           Schlusseinvernahme beschuldigte Person
               Staatsanwaltschaft / A. B. vom 16.01.2020
Register       Beigezogene Einvernahmeprotokolle
Nr.            Bezeichnung
               keine Dokumente in diesem Register
Akten-Nr. XY1 25 1234 56                                          Seite 2
AKTEN-VERZEICHNIS                                                   Ordner 1
Register 4 Akten zum Verfahren
Nr.            Bezeichnung
1-2            Meldeformular Opferhilfe
               C. D. vom 02.01.2020
3-4            ED-Befehl / ED-Auftrag
               Polizei / A. B. vom 03.01.2020
               Antrag zur DNA-Profilerstellung
               Polizei / A. B. vom 03.01.2020
               Verfügung Verfahrensleitung / Rückmeldung KTD
               Staatsanwaltschaft / Polizei vom 04.01.2020 / 06.01.2020
Akten-Nr. XY1 25 1234 56                                          Seite 3
Register 4 Akten zum Verfahren (Fortsetzung)
Nr.            Bezeichnung
7-8            Schreiben betr. Eingabe vom 17.01.2020 und 18.01.2020
               Staatsanwaltschaft / RA E. vom 19.01.2020
               Begleitnotiz betr. Haftkorrespondenz
               Gefängnis / Staatsanwaltschaft vom 05.01.2020
               Vollmacht
               C. D. / RA F. vom 04.01.2020
20-21          Akteneinsicht
               Staatsanwaltschaft / RA E. vom 09.01.2020
               Retourniertes Couvert an A. B. vom 15.01.2020
               Haftentlassungsverfügung; Unterschrieben am 07.01.2020
               Staatsanwaltschaft / Gefängnis vom 07.01.2020
19.01.2020/abc/def`.split('\n');

const ORDNER_2 = `Akten-Nr. XY1 25 1234 56                                          Seite 4
AKTEN-VERZEICHNIS                                                   Ordner 2
Register 5 Anzeige/n, polizeiliche Ermittlungsakten
               Sachbeschädigung, begangen vom 01.01.2020 bis
               02.01.2020, Musterweg 1, Musterhausen
Nr.            Bezeichnung
1-13           Rapport Polizei vom 08.01.2020
               Formular für Offizialdelikte C. D. vom 02.01.2020
15-19          Kopie Krankenunterlagen betr. A. B.
               Sachbeschädigung, begangen vom 01.01.2020 bis
               02.01.2020, Musterweg 1, Musterhausen
Nr.            Bezeichnung
20             Rechnung Spital vom 05.01.2020; Fr. 100.00
21-22          Bildmappe betr. A. B. vom 03.01.2020`.split('\n');

describe('Register/Beleg-Verzeichnis', () => {
    const v = mergeVerzeichnisse([readVerzeichnis(ORDNER_2), readVerzeichnis(ORDNER_1)]);
    const reg = nr => v.registers.find(r => r.nr === nr);
    const labels = nr => reg(nr).groups[0].entries.map(eintragLabel);

    it('erkennt den Aufbau an den Spalten «Nr. Bezeichnung»', () => {
        expect(detectFormat(ORDNER_1)).toBe('reg');
        expect(detectFormat(LINES)).toBe('pag');
        expect(v.format).toBe('reg');
        expect(v.ordner).toEqual([1, 2]);
    });

    it('erschliesst fehlende Registernummern rückwärts von der nächsten bekannten', () => {
        expect(v.registers.map(r => [r.nr, r.inferred])).toEqual([[1, true], [2, true], [3, true], [4, false], [5, false]]);
        expect(reg(2).title).toBe('Einvernahmeprotokolle Staatsanwaltschaft');
        expect(isEmptyRegister(reg(3))).toBe(true);
    });

    it('Einträge mit Belegen, Fortsetzungszeilen, «(Fortsetzung)» auf der nächsten Seite', () => {
        expect(reg(2).groups[0]).toMatchObject({ nr: '', series: 'reg:2' });
        expect(reg(2).groups[0].entries[0]).toMatchObject({
            from: '1', to: '12', estimated: false,
            text: 'Schlusseinvernahme beschuldigte Person Staatsanwaltschaft / A. B. vom 16.01.2020',
        });
        expect(reg(2).groups[0].entries[0].beleg.label).toBe('Reg. 2 Bel. 1');
        // «vom 17.01.2020 und 18.01.2020» ist noch nicht das Ende des Eintrags
        expect(reg(4).groups[0].entries.find(e => e.from === '7').text)
            .toBe('Schreiben betr. Eingabe vom 17.01.2020 und 18.01.2020 Staatsanwaltschaft / RA E. vom 19.01.2020');
    });

    it('erschliesst die Belege der Einträge ohne Nummer', () => {
        // 5 und 6 fehlen genau zwei Einträgen; 9–19 teilen sich zwei; am Schluss nur der Beginn
        expect(labels(4)).toEqual(['1–2', '3–4', '(5)', '(6)', '7–8', '(9–19)', '(9–19)', '20–21', '(22)', '']);
        const [, , antrag, verfuegung] = reg(4).groups[0].entries;
        expect(antrag).toMatchObject({ estimated: true, text: 'Antrag zur DNA-Profilerstellung Polizei / A. B. vom 03.01.2020' });
        expect(verfuegung.text).toBe('Verfügung Verfahrensleitung / Rückmeldung KTD Staatsanwaltschaft / Polizei vom 04.01.2020 / 06.01.2020');
        expect(reg(4).groups[0].entries.at(-1)).toMatchObject({ from: null, beleg: null, text: 'Haftentlassungsverfügung; Unterschrieben am 07.01.2020 Staatsanwaltschaft / Gefängnis vom 07.01.2020' });
        expect(labels(1)).toEqual(['(1)']);
    });

    it('Untertitel, auch wiederholt auf einer Folgeseite ohne Kopf; Beträge beenden einen Eintrag', () => {
        expect(reg(5).subtitle).toBe('Sachbeschädigung, begangen vom 01.01.2020 bis 02.01.2020, Musterweg 1, Musterhausen');
        expect(labels(5)).toEqual(['1–13', '(14)', '15–19', '20', '21–22']);
        expect(reg(5).groups[0].entries[2].text).toBe('Kopie Krankenunterlagen betr. A. B.');
    });

    it('ohne Lücke waren Zeilen ohne Nummer eine Fortsetzung', () => {
        const w = parseVerzeichnis(['Register 9 Akten', 'Nr. Bezeichnung', '1-2 Rapport vom 01.01.2024', 'Nachtrag', '3 Notiz']);
        expect(w.registers[0].groups[0].entries.map(e => [eintragLabel(e), e.text])).toEqual([['1–2', 'Rapport vom 01.01.2024 Nachtrag'], ['3', 'Notiz']]);
    });

    it('übergeht, was die Texterkennung einstreut', () => {
        const w = parseVerzeichnis([
            'Register 5; Einvernahmeprotokolle', 'Bezeichnung', 'Nr.', '1-3   Rapport vom 01.01.2024', 'O',
            '0', 'D               Antrag vom 02.01.2024', 'Register 6−Haftakten', 'Nr. Bezeichnung', 'C    1-2   Rapport vom 03.01.2024',
        ]);
        expect(w.registers.map(r => [r.nr, r.title])).toEqual([[5, 'Einvernahmeprotokolle'], [6, 'Haftakten']]);
        expect(w.registers[0].groups[0].entries.map(e => [eintragLabel(e), e.text])).toEqual([['1–3', 'Rapport vom 01.01.2024'], ['(4)', 'Antrag vom 02.01.2024']]);
        expect(w.registers[1].groups[0].entries.map(eintragLabel)).toEqual(['1–2']);
    });

    it('vorwärts weiterzählen, wenn keine bekannte Nummer folgt; doppelte Dateien einmal', () => {
        const a = readVerzeichnis(['AKTEN-VERZEICHNIS Ordner 1', 'Register 3 Akten', 'Nr. Bezeichnung', '1 Notiz vom 01.01.2024']);
        const b = readVerzeichnis(['AKTEN-VERZEICHNIS Ordner 2', 'Register Haftakten', 'Nr. Bezeichnung', '1 Notiz vom 01.01.2024']);
        const w = mergeVerzeichnisse([a, b, a]);
        expect(w.registers.map(r => [r.nr, r.inferred])).toEqual([[3, false], [4, true]]);
        expect(w.count).toBe(2);
    });

    it('findet den Eintrag zu einer Belegstelle, genaue vor erschlossenen', () => {
        expect(findEintrag(v, parseBelegstelle('Reg. 4 Bel. 8')).from).toBe('7');
        expect(findEintrag(v, parseBelegstelle('R4B6')).text).toMatch(/^Verfügung Verfahrensleitung/);
        expect(findEintrag(v, parseBelegstelle('R4B12'))).toMatchObject({ from: '9', estimated: true });
        expect(findEintrag(v, parseBelegstelle('R5B16')).from).toBe('15');
        expect(findEintrag(v, parseBelegstelle('R4B99'))).toBeNull();
        expect(findEintrag(v, parseBelegstelle('pag. 4.1.1'))).toBeNull();
    });
});

describe('Verzeichnisdateien', () => {
    it('alle Verzeichnisse, die obersten zuerst, ohne Auszüge', () => {
        const files = ['Ordner 2/Aktenverzeichnis.pdf', 'Ordner 1/Aktenverzeichnis.pdf', 'R4B1-60.pdf',
            'Ordner 1/Seite 1 von Aktenverzeichnis.pdf', 'Akten-Verzeichnis XY.pdf', 'Ordner 1/Aktenverzeichnis.docx']
            .map(path => ({ path }));
        expect(findVerzeichnisFiles(files).map(f => f.path))
            .toEqual(['Akten-Verzeichnis XY.pdf', 'Ordner 1/Aktenverzeichnis.pdf', 'Ordner 2/Aktenverzeichnis.pdf']);
    });

    it('pag-Akten: nur das oberste; Register/Beleg-Akten: alle', () => {
        const pag = readVerzeichnis(LINES);
        const r1 = readVerzeichnis(ORDNER_1);
        const r2 = readVerzeichnis(ORDNER_2);
        const leer = readVerzeichnis(['gescannt']);
        expect(selectVerzeichnisse([pag, readVerzeichnis(LINES)])).toEqual([0]);
        expect(selectVerzeichnisse([leer, r1, r2])).toEqual([1, 2]);
        expect(selectVerzeichnisse([leer])).toEqual([]);
    });
});

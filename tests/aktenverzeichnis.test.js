import { describe, expect, it } from 'vitest';
import { eintragLabel, findEintrag, groupLines, isEmptyRegister, parseVerzeichnis } from '../src/akten/aktenverzeichnis.js';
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

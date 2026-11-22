import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/net/connection.js', () => ({ connection: { mode: 'lokal' }, isBlocked: () => false, setMode: async () => {} }));
const { kommentarFor, parseGlossagens, parseOnlinekommentar } = await import('../src/zitate/kommentare.js');

describe('Onlinekommentar-Verzeichnis', () => {
    const ok = parseOnlinekommentar([
        { title: 'Art. 321ter StGB', html_link: 'https://onlinekommentar.ch/de/kommentare/stgb321ter' },
        { title: 'Art. 2 Abs. 2 GwG', html_link: 'https://onlinekommentar.ch/de/kommentare/gwg2abs2' },
        { title: 'Art. 2 GwG', html_link: 'https://onlinekommentar.ch/de/kommentare/gwg2' },
        { title: 'Art. 85 und 86 ZGB', html_link: 'https://onlinekommentar.ch/de/kommentare/zgb85_86' },
        { title: 'Art. 1 CCC (Übereinkommen über die Cyberkriminalität [Cybercrime Convention])', html_link: 'https://x/ccc1' },
        { title: 'Vorb. zu Art. 13-14a StHG', html_link: 'https://x/vorb' },
    ]);

    it('liest Artikel samt Zusätzen und Aufzählungen', () => {
        expect(ok['stgb 321ter']).toContain('stgb321ter');
        expect(ok['zgb 85']).toBe(ok['zgb 86']);
        expect(ok['ccc 1']).toBe('https://x/ccc1');
        expect(Object.keys(ok).some(k => k.startsWith('sthg'))).toBe(false);
    });

    it('zieht den ganzen Artikel einem Teil vor', () => {
        expect(ok['gwg 2']).toBe('https://onlinekommentar.ch/de/kommentare/gwg2');
    });
});

describe('Glossagens-Verzeichnis', () => {
    const gl = parseGlossagens(`<urlset><url><loc>https://glossagens.ch/kommentar/stgb/art-123/</loc></url>
<url><loc>https://glossagens.ch/kommentar/stgb/art-123/rechtsprechung/</loc></url>
<url><loc>https://glossagens.ch/kommentar/schkg/art-008a/</loc></url>
<url><loc>https://glossagens.ch/kommentar/stgb/art-028/</loc></url>
<url><loc>https://glossagens.ch/sachgebiete/strafrecht/</loc></url></urlset>`);

    it('liest nur Artikelseiten, ohne führende Nullen', () => {
        expect(gl).toEqual({
            'stgb 123': 'https://glossagens.ch/kommentar/stgb/art-123/',
            'schkg 8a': 'https://glossagens.ch/kommentar/schkg/art-008a/',
            'stgb 28': 'https://glossagens.ch/kommentar/stgb/art-028/',
        });
    });
});

describe('kommentarFor', () => {
    const index = {
        ok: { 'stgb 28': 'https://onlinekommentar.ch/de/kommentare/stgb28' },
        gl: { 'stgb 28': 'https://glossagens.ch/kommentar/stgb/art-028/', 'stgb 123': 'https://glossagens.ch/kommentar/stgb/art-123/' },
    };

    it('Onlinekommentar vor Glossagens, sonst nichts', () => {
        expect(kommentarFor('StGB', '28', index).quelle).toBe('Onlinekommentar');
        expect(kommentarFor('StGB', '123', index)).toEqual({ quelle: 'Glossagens', url: 'https://glossagens.ch/kommentar/stgb/art-123/' });
        expect(kommentarFor('StPO', '10', index)).toBeNull();
        expect(kommentarFor('StGB', '28', null)).toBeNull();
    });
});

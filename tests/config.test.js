// Die Freigaben stehen an drei Stellen: CSP (csp.js), HTTP-Header (firebase.json) und
// Torwächter-Regeln (sw-policy.js). Diese Tests verhindern, dass sie auseinanderlaufen.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CSP } from '../csp.js';

const firebase = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
let policy;
beforeAll(async () => {
    await import('../public/sw-policy.js');
    policy = globalThis.swPolicy;
});

const directive = name => CSP.split('; ').find(d => d.startsWith(`${name} `)).split(' ').slice(1);

describe('Content Security Policy', () => {
    it('ist im HTTP-Header dieselbe wie im <meta>-Tag', () => {
        const header = firebase.hosting.headers
            .flatMap(rule => rule.headers)
            .find(h => h.key === 'Content-Security-Policy').value;
        expect(header).toBe(`${CSP}; frame-ancestors 'none'`);
    });

    it('erlaubt Verbindungen nur zur eigenen Website und zu den Kommentarverzeichnissen', () => {
        expect(directive('connect-src')).toEqual(["'self'", 'https://onlinekommentar.ch', 'https://glossagens.ch']);
        expect(directive('default-src')).toEqual(["'self'"]);
    });

    it('lässt nur lokale Aktenseiten (blob:) in den Viewer', () => {
        expect(directive('frame-src')).toEqual(['blob:']);
    });

    it('passt zum Torwächter: fremde Ziele nur die zwei Kommentarverzeichnisse', () => {
        const hosts = [...new Set(policy.REMOTE_ALLOWLIST.map(e => new URL(e.pattern.source.replace(/\\/g, '').match(/https:\/\/[^/]+/)[0]).origin))];
        expect(hosts.sort()).toEqual(directive('connect-src').filter(d => d.startsWith('https:')).sort());
    });
});

describe('Manifest', () => {
    it('öffnet Links in einem schon offenen App-Fenster', () => {
        expect(manifest.launch_handler.client_mode[0]).toBe('focus-existing');
        expect(manifest.scope).toBe('/');
    });
});

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { CSP } from './csp.js';

const root = import.meta.dirname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function git(args) {
    try {
        return execSync(`git ${args}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
        return '';
    }
}

// Was die App in der Fusszeile zeigt und womit eine Update-Prüfung vergleicht. Ein Build aus dem
// Deploy-Workflow trägt den genauen Commit.
function buildInfo() {
    const commit = process.env.GITHUB_SHA || git('rev-parse HEAD') || 'unbekannt';
    const dirty = !process.env.GITHUB_SHA && git('status --porcelain') !== '';
    return {
        version: pkg.version,
        commit,
        // Ein lokaler Build mit nicht committeten Änderungen erhält eine eigene ID
        id: commit.slice(0, 12) + (dirty ? `-lokal-${Date.now()}` : ''),
        dirty,
        message: git('log -1 --format=%s'),
        date: new Date().toISOString(),
        repository: pkg.repository.url,
    };
}

const BUILD = buildInfo();

// Absichtlich immer übers Netz, nie aus dem App-Speicher: Die Service-Worker-Skripte prüft der
// Browser selbst, version.json ist das, womit eine Update-Prüfung vergleicht.
const NOT_PRECACHED = new Set(['sw.js', 'sw-policy.js', 'version.json']);

function listFiles(dir) {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

function replaceOnce(source, token, value, file) {
    if (!source.includes(token)) throw new Error(`${file}: Platzhalter ${token} fehlt`);
    return source.replace(token, () => value);
}

/**
 * Build-Schritt für die Offline-App:
 * - CSP als <meta> in index.html (der Header aus firebase.json ist die zweite Verteidigungslinie)
 * - version.json mit den Build-Angaben, für die Update-Prüfung auf Knopfdruck
 * - Build-ID und Liste aller App-Dateien in sw.js, der sie bei der Installation speichert, damit
 *   die App danach ohne jede Netzwerkanfrage startet
 */
function offlineApp() {
    let outDir;
    return {
        name: 'offline-app',
        apply: 'build',
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        transformIndexHtml() {
            return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }];
        },
        closeBundle() {
            const precache = listFiles(outDir)
                .filter(file => !NOT_PRECACHED.has(file) && !file.endsWith('.map'))
                .sort()
                .map(file => `/${file}`);
            // Die App wird meist als "/" aufgerufen; die statische Route in sw.js liefert das aus dem Speicher
            precache.unshift('/');
            writeFileSync(join(outDir, 'version.json'), JSON.stringify(BUILD, null, 2) + '\n');

            const swPath = join(outDir, 'sw.js');
            let sw = readFileSync(swPath, 'utf8');
            sw = replaceOnce(sw, '/* inject:build */ null', JSON.stringify({ version: BUILD.version, id: BUILD.id }), 'sw.js');
            sw = replaceOnce(sw, '/* inject:precache */ []', JSON.stringify(precache, null, 2), 'sw.js');
            writeFileSync(swPath, sw);
        },
    };
}

export default defineConfig({
    plugins: [vue(), offlineApp()],
    define: {
        __BUILD__: JSON.stringify(BUILD),
    },
    build: {
        target: 'esnext',
    },
    test: {
        environment: 'node',
    },
});

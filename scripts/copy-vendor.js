#!/usr/bin/env node
/**
 * Kopiert den pdf.js-Worker aus node_modules nach public/vendor/, damit er von der eigenen
 * Website kommt (kein CDN) und der Service Worker ihn zusammen mit der App speichert.
 * Der Ordnername trägt die Paketversion: Eine gespeicherte Datei passt so nie zu JavaScript einer
 * anderen Version. Läuft vor dev, build und test.
 */
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const modules = join(root, 'node_modules');
const vendor = join(root, 'public/vendor');

const version = async pkg => JSON.parse(await readFile(join(modules, pkg, 'package.json'), 'utf8')).version;

await rm(vendor, { recursive: true, force: true });
const pdfjs = await version('pdfjs-dist');
const dir = join(vendor, `pdfjs-${pdfjs}`);
await mkdir(dir, { recursive: true });
await copyFile(join(modules, 'pdfjs-dist/build/pdf.worker.min.mjs'), join(dir, 'pdf.worker.min.mjs'));

console.log(`vendor: pdfjs-dist ${pdfjs} → public/vendor/`);

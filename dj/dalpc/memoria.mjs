// «Dal PC»: finta memoria del browser (localStorage) salvata in un file, così i file js/ del telefono
// (mix, Ordina, generi, accesso a Spotify) girano uguali anche sul PC, con Node.
// Il file sta in dati/dalpc/memoria.json (escluso da git): dentro ci sono i dati mandati dal telefono e l'accesso a Spotify del PC.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CARTELLA = process.env.DALPC_CARTELLA || path.join(RADICE, 'dati', 'dalpc');   // altra cartella solo per le prove
fs.mkdirSync(CARTELLA, { recursive: true });
const FILE = path.join(CARTELLA, 'memoria.json');

let dati = {};
try { dati = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { dati = {}; }

function salva() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(dati));
  fs.renameSync(tmp, FILE);
}

const memoria = {
  getItem: (k) => (k in dati ? dati[k] : null),
  setItem: (k, v) => { dati[k] = String(v); salva(); },
  removeItem: (k) => { delete dati[k]; salva(); },
  key: (i) => Object.keys(dati)[i] ?? null,
  get length() { return Object.keys(dati).length; },
  clear: () => { dati = {}; salva(); },
};
// sessionStorage: solo in memoria (come una scheda del browser)
const sessione = new Map();
globalThis.localStorage = memoria;
globalThis.sessionStorage = {
  getItem: (k) => (sessione.has(k) ? sessione.get(k) : null),
  setItem: (k, v) => sessione.set(k, String(v)),
  removeItem: (k) => sessione.delete(k),
};

export const leggi = (k, d) => { try { return JSON.parse(memoria.getItem(k)) ?? d; } catch { return d; } };
export const scrivi = (k, v) => memoria.setItem(k, JSON.stringify(v));
// rilegge il file (i dati del telefono possono cambiare mentre il programma gira)
export function ricarica() { try { dati = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* resta com'era */ } }

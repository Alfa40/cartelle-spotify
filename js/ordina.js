// Ordina la tua musica in tante piccole playlist: genere → lingua → artista → mood.
// - Genere: dai generi Spotify del primo artista (Spotify spesso non li dà più: allora dal genere di Deezer/iTunes).
// - Lingua e mood: il PC ascolta l'anteprima di 30 s di ogni brano (lingua con Whisper; energia, ritmo,
//   tonalità…), qui si confrontano i brani tra loro. Senza anteprima si usa quello che vale per l'artista.
// - Puoi correggere a mano lingua e mood di un brano (e il genere di un artista): vince sempre la tua scelta.
import { FAMILIES, familiesOf, familyName, isItalian } from './tags.js?v=54';

const K = 'sp_ordina', KM = 'sp_ordina_mio';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

export const MOODS = [
  ['ballare', '🪩 Da ballare'], ['agitate', '🔥 Agitate'], ['vivaci', '⚡ Vivaci'], ['cupe', '🌙 Cupe'],
  ['tristi', '🌧️ Tristi'], ['tranquille', '😌 Tranquille'], ['?', '🎵 Da ascoltare'],
];
export const moodNome = (m) => MOODS.find((x) => x[0] === m)?.[1] || m;
const NOMI_L = { strum: '🎹 Strumentale', '?': '❔ Lingua da scoprire', it: '🇮🇹 Italiano', en: '🇬🇧 Inglese', es: '🇪🇸 Spagnolo', pt: '🇧🇷 Portoghese', fr: '🇫🇷 Francese', de: '🇩🇪 Tedesco' };
let dn = null;
export const linguaNome = (l) => NOMI_L[l] || (() => { try { dn ??= new Intl.DisplayNames(['it'], { type: 'language' }); const n = dn.of(l); return n[0].toUpperCase() + n.slice(1); } catch { return l; } })();
export const LINGUE_SCELTA = ['it', 'en', 'es', 'pt', 'fr', 'de', 'strum'];

// ---------- numeri del PC (compatti: [lingua, genere iTunes, ha anteprima, ...CAMPI]) ----------
const CAMPI = ['forte', 'din', 'acuti', 'piatto', 'colpi', 'bpm', 'dens', 'puls', 'cassa', 'mag', 'min', 'voce', 'lp'];
let cache = null;
const dati = () => (cache ??= read(K, { d: {} }));
export function salvaDalPC(st) {
  const d = {};
  for (const [u, x] of Object.entries(st.brani || {})) d[u] = [x.lingua ?? null, x.g || '', x.forte != null ? 1 : 0, ...CAMPI.map((k) => (x[k] == null ? null : x[k])), x.cg || '', x.cl || '', x.cle || '', x.ca || ''];
  cache = { d, attesa: st.attesa || 0, totale: st.totale || 0, senza: st.senza_anteprima || 0, controllati: st.controllati || 0, artisti: st.artisti || 0, quando: Date.now() };
  try { localStorage.setItem(K, JSON.stringify(cache)); } catch { /* telefono pieno: restano in memoria */ }
}
export const statoPC = () => { const x = dati(); return { ascoltati: Object.values(x.d).filter((v) => v[2]).length, attesa: x.attesa || 0, totale: x.totale || 0, senza: x.senza || 0, controllati: x.controllati || 0, artisti: x.artisti || 0, quando: x.quando || 0 }; };
// il controllo di Claude: genere (artista o brano), lingua dell'artista, lingua del brano se fa eccezione, artista principale
const controlloDi = (uri) => { const v = dati().d[uri]; if (!v) return {}; const o = 3 + CAMPI.length; return { g: v[o] || null, l: v[o + 1] || null, le: v[o + 2] || null, a: v[o + 3] || null }; };
const numeriDi = (uri) => { const v = dati().d[uri]; if (!v || !v[2]) return null; const o = {}; CAMPI.forEach((k, i) => { o[k] = v[3 + i]; }); o.lingua = v[0]; return o; };
const genereIT = (uri) => dati().d[uri]?.[1] || '';

// ---------- le tue correzioni ----------
const mio = () => read(KM, { b: {}, a: {} });
export const correzione = (uri) => mio().b[uri] || {};
export function correggi(uri, campo, valore) {
  const m = mio(); m.b[uri] = { ...(m.b[uri] || {}), [campo]: valore };
  if (valore == null) delete m.b[uri][campo];
  localStorage.setItem(KM, JSON.stringify(m));
}
export const genereArtista = (id) => mio().a[id] || null;
export function scegliGenereArtista(id, fam) { const m = mio(); if (fam) m.a[id] = fam; else delete m.a[id]; localStorage.setItem(KM, JSON.stringify(m)); }

// ---------- genere ----------
// il più preciso vince: "trap italiana" è Trap prima che Rap
const PRIORITA = ['drill', 'trap', 'neomelodico', 'smoothjazz', 'afro', 'latin', 'reggae', 'house', 'techno', 'metal', 'punk', 'lofi',
  'cantautori', 'funk', 'dance', 'electronic', 'rnb', 'hiphop', 'rap', 'jazz', 'indie', 'rock', 'soundtrack', 'classical', 'gospel', 'blues', 'folk', 'pop'];
const primo = (fams) => PRIORITA.find((f) => fams.includes(f)) || fams[0] || null;
const EXTRA_IT = [[/alternativ/, 'indie'], [/film|giochi|games/, 'soundtrack'], [/latin/, 'latin'], [/brasil|flamenco|sertanej|samba|pagode/, 'latin'], [/variet|italian/, 'pop'], [/asia|k pop|j pop/, 'pop'], [/colonn[ae] sonor|soundtrack/, 'soundtrack'], [/singer|cantautor/, 'cantautori'], [/r&b|soul/, 'rnb'], [/hip.?hop|rap/, 'rap']];
function daITunes(g) {
  const s = String(g || '').toLowerCase().replace(/[-_/]+/g, ' ');
  if (!s) return null;
  const f = FAMILIES.filter((x) => x.re.test(s)).map((x) => x.id);
  if (f.length) return primo(f);
  return EXTRA_IT.find(([re]) => re.test(s))?.[1] || null;
}
export const SENZA_GENERE = '_senza';
export const genereNome = (g) => (g === SENZA_GENERE ? 'Senza genere' : familyName(g));

// ---------- mood dai numeri ----------
// Ogni numero si confronta con gli altri brani (z = quanto è sopra o sotto la media).
const BASE = { forte: [-14.5, 5], dens: [4, 1.5], colpi: [0.26, 0.17], acuti: [0.22, 0.1], din: [5.5, 3.8], piatto: [0.022, 0.016], cassa: [0.3, 0.27], puls: [0.5, 0.19], centro: [2200, 700] };
function statistiche(lista) {
  if (lista.length < 25) return BASE;
  const out = {};
  for (const k of Object.keys(BASE)) {
    const v = lista.map((x) => x[k]).filter((x) => x != null);
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || BASE[k][1];
    out[k] = [m, sd];
  }
  return out;
}
export function moodDaNumeri(x, st) {
  const z = (k) => (x[k] == null ? 0 : (x[k] - st[k][0]) / st[k][1]);
  const energia = 0.35 * z('forte') + 0.25 * z('dens') + 0.2 * z('colpi') + 0.2 * z('acuti') - 0.15 * z('din');
  const duro = 0.45 * z('piatto') + 0.3 * z('acuti') + 0.25 * z('forte') + ((x.min ?? 0) > (x.mag ?? 0) ? 0.25 : 0);
  let ballo = 0.45 * z('cassa') + 0.35 * z('puls') + 0.2 * z('colpi');
  let bpm = x.bpm || 0; while (bpm > 150) bpm /= 2; while (bpm && bpm < 75) bpm *= 2;
  if (bpm >= 112 && bpm <= 132) ballo += 0.3;
  const allegro = (x.mag ?? 0) - (x.min ?? 0) + 0.05 * z('centro');
  if (ballo >= 0.8 && energia > -0.3) return 'ballare';
  if (energia >= 0.15 && duro >= 0.55) return 'agitate';
  if (energia >= 0.15) return allegro >= -0.02 ? 'vivaci' : 'cupe';
  return allegro < 0.1 ? 'tristi' : 'tranquille';
}

// ---------- l'albero ----------
const piuSpesso = (arr) => { const c = new Map(); arr.forEach((x) => c.set(x, (c.get(x) || 0) + 1)); let m = null, n = 0; c.forEach((v, k) => { if (v > n) { n = v; m = k; } }); return m; };
export const ALTRI = '_altri';

// albero(pool) → Map genere → Map lingua → Map artista → Map mood → [brani]
export function albero(pool) {
  const conNumeri = pool.map((t) => numeriDi(t.uri)).filter(Boolean);
  const st = statistiche(conNumeri);
  const perArtista = new Map();
  // l'artista della canzone: il primo, a meno che il controllo dica che è un altro di quelli elencati (es. album di produttori)
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const artistaDi = (t) => { const ca = controlloDi(t.uri).a; return (ca && t.artists.find((x) => norm(x.name) === norm(ca))) || t.artists[0] || { id: '_', name: 'Sconosciuto' }; };
  for (const t of pool) {
    const a = artistaDi(t);
    if (!perArtista.has(a.id)) perArtista.set(a.id, { a, brani: [] });
    perArtista.get(a.id).brani.push(t);
  }
  const info = new Map();              // uri → { g, l, m, auto }
  for (const { a, brani } of perArtista.values()) {
    // genere: scelto da te → Spotify (primo artista) → iTunes (il più frequente tra i suoi brani)
    // genere: scelto da te → controllo di Claude → Spotify → Deezer/iTunes
    const gClaude = piuSpesso(brani.map((t) => controlloDi(t.uri).g).filter(Boolean));
    const g = genereArtista(a.id) || gClaude || primo(familiesOf({ artists: [a] })) || piuSpesso(brani.map((t) => daITunes(genereIT(t.uri))).filter(Boolean)) || SENZA_GENERE;
    const prima = brani.map((t) => {
      const x = numeriDi(t.uri), c = correzione(t.uri), k = controlloDi(t.uri);
      // lingua: scelta da te → voce ascoltata (se sicura) → controllo di Claude → voce ascoltata (meno sicura)
      let l = c.l || null;
      if (!l && x && (x.lingua === '' || (x.voce ?? 1) < 0.12)) l = 'strum';
      if (!l && x && x.lp >= 0.7) l = x.lingua;
      if (!l) l = k.le || k.l || (x && x.lp >= 0.5 ? x.lingua : null);
      // genere del singolo brano: solo se il controllo dice che è molto diverso da quello dell'artista
      const gb = !genereArtista(a.id) && k.g && k.g !== g && k.g !== gClaude ? k.g : null;
      return { t, x, l, gb, m: c.m || (x ? moodDaNumeri(x, st) : null) };
    });
    const lA = piuSpesso(prima.map((p) => p.l).filter((l) => l && l !== 'strum'));
    const mA = piuSpesso(prima.map((p) => p.m).filter(Boolean));
    for (const p of prima) {
      const l = p.l || lA || (isItalian({ artists: [a] }) ? 'it' : '?');
      info.set(p.t.uri, { g: p.gb || g, l, m: p.m || mA || '?', auto: !correzione(p.t.uri).m, a });
    }
  }
  // genere → lingua → artista; gli artisti con meno di 3 brani lì dentro vanno in "Altri artisti"
  const radice = new Map();
  const sotto = (m, k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
  for (const t of pool) {
    const i = info.get(t.uri);
    const a = i.a;
    const art = sotto(sotto(radice, i.g), i.l);
    if (!art.has(a.id)) art.set(a.id, { nome: a.name, id: a.id, brani: [] });
    art.get(a.id).brani.push(t);
  }
  for (const lingue of radice.values()) for (const art of lingue.values()) {
    const altri = { nome: 'Altri artisti', id: ALTRI, brani: [] };
    for (const [id, x] of [...art]) if (x.brani.length < 3) { altri.brani.push(...x.brani); art.delete(id); }
    if (altri.brani.length) art.set(ALTRI, altri);
    for (const x of art.values()) {
      x.moods = new Map();
      for (const t of x.brani) { const m = info.get(t.uri).m; if (!x.moods.has(m)) x.moods.set(m, []); x.moods.get(m).push(t); }
      x.moods = new Map(MOODS.filter(([m]) => x.moods.has(m)).map(([m]) => [m, x.moods.get(m)]));
    }
  }
  return { radice, info };
}

// conteggi per l'elenco
export const quanti = (nodo) => {
  if (Array.isArray(nodo)) return { brani: nodo.length, playlist: 1 };
  if (nodo.moods) return { brani: nodo.brani.length, playlist: nodo.moods.size };
  let brani = 0, playlist = 0;
  for (const v of nodo.values()) { const q = quanti(v); brani += q.brani; playlist += q.playlist; }
  return { brani, playlist };
};
export const tuttiIBrani = (nodo) => (Array.isArray(nodo) ? nodo : nodo.moods ? nodo.brani : [...nodo.values()].flatMap(tuttiIBrani));

// ---------- per "Scopri": genere, lingua e mood di un brano qualsiasi (dati del PC) ----------
let statLib = null;
const statLibreria = () => (statLib ??= statistiche(Object.keys(dati().d).filter((u) => u.startsWith('spotify:')).map(numeriDi).filter(Boolean)));
export function classifica(x) {
  const n = x.forte != null ? x : null;
  let l = null;
  if (n && (x.lingua === '' || (x.voce ?? 1) < 0.12)) l = 'strum';
  else if (n && x.lp >= 0.7) l = x.lingua;
  else l = x.cle || x.cl || (n && x.lp >= 0.5 ? x.lingua : null);
  return { g: x.cg || daITunes(x.g) || null, l, m: n ? moodDaNumeri(x, statLibreria()) : null };
}
// cosa c'è in un gruppo di brani: generi, lingue e mood che contano (almeno il 10%, o i primi)
export function profilo(pool) {
  const { info } = albero(pool);
  const conta = (campo) => { const c = new Map(); for (const t of pool) { const v = info.get(t.uri)?.[campo]; if (v && v !== '?' && v !== SENZA_GENERE) c.set(v, (c.get(v) || 0) + 1); } const tot = [...c.values()].reduce((s, x) => s + x, 0) || 1; const ord = [...c].sort((a, b) => b[1] - a[1]); return new Set(ord.filter(([, n], i) => i < 2 || n / tot >= 0.1).map(([k]) => k)); };
  const art = new Map();
  for (const t of pool) { const a = info.get(t.uri)?.a || t.artists[0]; if (a) art.set(a.name, (art.get(a.name) || 0) + 1); }
  return { generi: conta('g'), lingue: conta('l'), moods: conta('m'), artisti: [...art].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, peso]) => ({ n, peso })) };
}

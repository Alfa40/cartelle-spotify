// Scopri musica nuova simile a una playlist, una cartella, un pezzo di "Ordina" o al brano in ascolto.
// Le candidate le trova il PC (Deezer: artisti simili e radio) e le esamina come in "Ordina" (genere, lingua, mood);
// qui si tengono quelle che somigliano alla partenza, secondo le tue regole, e si cercano su Spotify per farle partire.
// 👍 / 👎 insegnano: artisti e generi che ti piacciono salgono, quelli che non ti piacciono scendono o spariscono.
import { spotify } from './api.js?v=48';
import { norm } from './catalog.js?v=48';
import * as ordina from './ordina.js?v=48';

const KV = 'sp_scopri_voti', KU = 'sp_scopri_uri', KO = 'sp_scopri_opz';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* pieno */ } };

export const opzioni = () => ({ novita: 'misto', mix: 4, genere: true, lingua: true, mood: true, quanti: 30, ...read(KO, {}) });
export const salvaOpzioni = (o) => write(KO, o);

// ---------- voti ----------
const voti = () => ({ b: {}, a: {}, g: {}, ...read(KV, {}) });
export const votoDi = (k) => voti().b[k] || 0;
export function vota(c, v) {
  const x = voti(), prima = x.b[c.k] || 0;
  if (prima === v) v = 0;                         // secondo tocco = togli il voto
  const d = v - prima, a = norm(c.a), g = c.cls?.g;
  if (v) x.b[c.k] = v; else delete x.b[c.k];
  x.a[a] = (x.a[a] || 0) + d; if (g) x.g[g] = (x.g[g] || 0) + d;
  write(KV, x);
  return v;
}

// ---------- scelta delle candidate ----------
export function scegli(candidati, prof, o) {
  const x = voti();
  const out = [];
  for (const c of candidati) {
    const cls = ordina.classifica(c);
    if ((x.b[c.k] || 0) < 0 || (x.a[norm(c.a)] || 0) <= -2) continue;   // 👎 al brano o più 👎 all'artista
    if (o.genere && cls.g && prof.generi.size && !prof.generi.has(cls.g)) continue;
    if (o.lingua && cls.l && prof.lingue.size && !prof.lingue.has(cls.l)) continue;
    if (o.mood && cls.m && prof.moods.size && !prof.moods.has(cls.m)) continue;
    const punti = c.p + 0.15 * (x.a[norm(c.a)] || 0) + 0.05 * (cls.g ? x.g[cls.g] || 0 : 0) + (cls.m ? 0.02 : 0);
    out.push({ ...c, cls, punti });
  }
  return out.sort((a, b) => b.punti - a.punti).slice(0, o.quanti);
}

// ---------- su Spotify ----------
// Spotify cerca al massimo 10 risultati: si prova titolo + artista, si tiene quello con titolo e artista giusti.
export async function suSpotify(c) {
  const cache = read(KU, {});
  if (c.sp !== undefined) { cache[c.k] = c.sp; write(KU, cache); return c.sp; }   // già trovato dal PC
  if (c.k in cache) return cache[c.k];
  const titolo = norm(c.t), artista = norm(c.a);
  let uri = null;
  try {
    const r = await spotify('/search', { query: { q: `track:${c.t.replace(/\s*[([].*?[)\]]/g, '')} artist:${c.a}`, type: 'track', limit: 10 } });
    const t = (r?.tracks?.items || []).find((x) => { const n = norm(x.name); return (n === titolo || n.startsWith(titolo) || titolo.startsWith(n)) && x.artists.some((a) => { const an = norm(a.name); return an.includes(artista) || artista.includes(an); }); });
    uri = t ? { uri: t.uri, name: t.name, artists: t.artists.map((a) => ({ id: a.id, name: a.name })), image: t.album?.images?.at(-1)?.url || '' } : null;
  } catch (e) { if (e.reason === 'QUOTA_EXCEEDED') throw e; return undefined; }   // errore: si riprova la prossima volta
  cache[c.k] = uri; write(KU, cache);
  return uri;
}

// tue canzoni in mezzo: 0 = nessuna, 4 = una ogni 4 nuove, 2 = una ogni 2
export function mescola(nuove, tue, ogni) {
  if (!ogni || !tue.length) return nuove;
  const t = [...tue].sort(() => Math.random() - 0.5), out = [];
  nuove.forEach((x, i) => { out.push(x); if ((i + 1) % ogni === 0 && t.length) out.push(t.pop()); });
  return out;
}

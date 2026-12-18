// «Dal PC»: il PC lavora da solo con Spotify (decisioni del 18/12/2026 nel CLAUDE.md del progetto).
// Riusa i file js/ del telefono (mix, Ordina, generi), così i risultati sono uguali a quelli dell'app.
//
// Uso (lo lancia il servizio del DJ AI, un lavoro alla volta):
//   node dalpc.mjs <lavoro> [file-json-con-i-dati]
// Lavori: giro (ascolti + brani nuovi + mix di ogni giorno), ascolti, applica, annulla, anteprima, crea-mix, ricerca.
// Scrive solo i suoi file in dati/dalpc: proposte.json, fatto.json, mixpc.json, libreria.json, lavoro.json, risposta.json.
// Legge: telefono.json e scelte.json (li scrive il servizio Python), memoria.json (accesso a Spotify e generi).
import fs from 'node:fs';
import path from 'node:path';
import { CARTELLA, RADICE, leggi as leggiMem, scrivi as scriviMem } from './memoria.mjs';

// i dati mandati dal telefono (mix, correzioni di Ordina, cartelle, voti...) entrano nella memoria finta
const fileDi = (n) => path.join(CARTELLA, n);
const leggiFile = (n, d) => { try { return JSON.parse(fs.readFileSync(fileDi(n), 'utf8')); } catch { return d; } };
const scriviFile = (n, v) => { const f = fileDi(n); fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); };
const telefono = leggiFile('telefono.json', {});
for (const [k, v] of Object.entries(telefono.chiavi || {})) if (typeof v === 'string') localStorage.setItem(k, v);

// stessa versione dei file che si chiamano tra loro (?v=NN), se no Node ne carica due copie separate
const V = fs.readFileSync(path.join(RADICE, 'js', 'criteria.js'), 'utf8').match(/library\.js\?v=(\d+)/)[1];
const carica = (n) => import(`../../js/${n}.js?v=${V}`);
const api = await carica('api');
const lib = await carica('library');
const crit = await carica('criteria');
const ordina = await carica('ordina');
const scopri = await carica('scopri');
const auth = await carica('auth');

const DESCRIZIONE = 'Fatta da Cartelle Spotify';
const MAX_MIX = 400;
const GIORNO = 86_400_000;
const [lavoro, fileDati] = process.argv.slice(2);
const input = fileDati ? JSON.parse(fs.readFileSync(fileDati, 'utf8')) : {};

// ---------- a che punto è (lo legge il telefono) ----------
function passo(testo, n, di) { scriviFile('lavoro.json', { lavoro, testo, n, di, inizio: avvio, pid: process.pid }); }
const avvio = Date.now();

// ---------- registro «Fatto» (con Annulla sull'ultima modifica) ----------
function segna(c, s, undo = null) {
  const f = leggiFile('fatto.json', []);
  f.unshift({ q: Date.now(), c, s, ...(undo ? { undo } : {}) });
  scriviFile('fatto.json', f.slice(0, 60));
}

// ---------- servizio del DJ AI (per «Ordina» e «Scopri») ----------
const chiave = (() => { try { return fs.readFileSync(path.join(RADICE, 'dati', 'servizio_chiave.txt'), 'utf8').trim(); } catch { return ''; } })();
async function servizio(p, body) {
  const r = await fetch('http://127.0.0.1:8790' + p, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Chiave': chiave, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`servizio ${p}: ${r.status}`);
  return r.json();
}

// ---------- la tua libreria (copia che si aggiorna: si rilegge solo la playlist cambiata) ----------
async function libreria() {
  passo('Leggo le tue playlist', 0, 0);
  const io = await api.me();
  const tutte = await api.myPlaylists();
  const mie = tutte.filter((p) => p && (p.owner?.id === io.id || p.collaborative));
  const cache = leggiFile('libreria.json', { pl: {} });
  const perPl = new Map();
  let fatte = 0;
  for (const p of mie) {
    const c = cache.pl[p.id];
    if (c && c.snap === p.snapshot_id) perPl.set(p.id, c.brani);
    else {
      try { const b = await lib.buildPool([p]); perPl.set(p.id, b.map(({ ...t }) => t)); } catch (e) { if (e.reason === 'QUOTA_EXCEEDED') throw e; perPl.set(p.id, c?.brani || []); }
    }
    passo('Leggo le tue playlist', ++fatte, mie.length);
  }
  passo('Leggo i Brani che ti piacciono', 0, 0);
  const liked = [...await lib.buildPool([], { liked: true })];
  scriviFile('libreria.json', { quando: Date.now(), io: io.id, pl: Object.fromEntries(mie.map((p) => [p.id, { snap: p.snapshot_id, nome: p.name, brani: perPl.get(p.id) || [] }])) });
  return { io, tutte, mie, perPl, liked };
}
// unisce più elenchi di brani senza doppioni (come buildPool del telefono)
function unisci(...liste) {
  const m = new Map();
  for (const t of liste.flat()) { const s = m.get(t.uri); if (!s) m.set(t.uri, { ...t }); else s.added = Math.max(s.added || 0, t.added || 0); }
  return [...m.values()];
}
const idMixPc = () => new Set(Object.values(leggiFile('mixpc.json', {})).map((x) => x.playlist).filter(Boolean));
// tutte le tue playlist + Brani che ti piacciono, senza le playlist dei mix rifatti dal PC
function poolDi(L, fonte = 'all') {
  const via = idMixPc();
  if (fonte === 'liked') return L.liked;
  if (String(fonte).startsWith('folder:')) {
    const f = leggiMem('sp_folders', []).find((x) => x.id === fonte.slice(7));
    return unisci(...(f?.playlists || []).filter((id) => L.perPl.has(id) && !via.has(id)).map((id) => L.perPl.get(id)));
  }
  return unisci(...L.mie.filter((p) => !via.has(p.id)).map((p) => L.perPl.get(p.id) || []), L.liked);
}
async function preparaFiltri(pool) {
  const mancano = lib.missingArtists(pool);
  if (mancano.length) { passo('Leggo i generi degli artisti', 0, mancano.length); await lib.fetchGenres(mancano, (d, n) => passo('Leggo i generi degli artisti', d, n)).catch(() => {}); }
  await lib.loadTop().catch(() => {});
}

// ---------- ascolti: solo l'ultima data di ogni brano (decisione del 18/12/2026) ----------
async function ascolti(tieni = null) {
  passo('Segno gli ascolti', 0, 0);
  await lib.syncHistory();
  const h = leggiMem('sp_history', { last: 0, tracks: {} });
  const tracks = {};
  for (const [u, x] of Object.entries(h.tracks || {})) if (!tieni || tieni.has(u)) tracks[u] = { at: x.at };
  scriviMem('sp_history', { last: h.last, tracks });
  return Object.keys(tracks).length;
}

// ---------- brani nuovi → dove metterli (le playlist di «Ordina» già create) ----------
async function proposte(L) {
  passo('Cerco brani nuovi', 0, 0);
  const fatte = leggiMem('sp_ordina_fatte', {});
  const idOrdina = new Set(Object.values(fatte));
  const via = idMixPc();
  const nomi = new Map(L.tutte.filter(Boolean).map((p) => [p.id, p.name]));
  const giaOrdinati = new Set([...idOrdina].flatMap((id) => (L.perPl.get(id) || []).map((t) => t.uri)));
  // da dove arrivano: Brani che ti piacciono e playlist fatte a mano da te (mai toccate)
  const aMano = L.mie.filter((p) => !idOrdina.has(p.id) && !via.has(p.id) && !String(p.description || '').includes(DESCRIZIONE));
  const da = new Map();
  for (const t of L.liked) if (!giaOrdinati.has(t.uri)) da.set(t.uri, { t, da: 'Cuore' });
  for (const p of aMano) for (const t of L.perPl.get(p.id) || []) if (!giaOrdinati.has(t.uri) && !da.has(t.uri)) da.set(t.uri, { t, da: p.name });
  // il PC ascolta le anteprime anche dei brani nuovi (lingua e mood), come fa il telefono
  const pool = poolDi(L);
  try {
    const brani = pool.map((t) => ({ uri: t.uri, t: t.name, a: t.artists[0]?.name || '', aa: t.artists.map((a) => a.name), ms: t.ms || 0 }));
    for (let i = 0; i < brani.length; i += 400) await servizio('/api/ordina', { brani: brani.slice(i, i + 400) });
    ordina.salvaDalPC(await servizio('/api/ordina'));
  } catch { /* servizio occupato: si usano i numeri già noti */ }
  const { radice } = ordina.albero(pool);
  const percorso = new Map();
  for (const [g, lingue] of radice) for (const [l, art] of lingue) for (const [aid, x] of art) for (const [m, brani] of x.moods) for (const t of brani) percorso.set(t.uri, [g, l, aid, m].join('|'));
  const scarti = leggiFile('scelte.json', {}).scarti || {};
  const lista = [];
  let senzaPosto = 0;
  for (const [uri, { t, da: origine }] of da) {
    const id = fatte[percorso.get(uri)];
    if (!id || !nomi.has(id)) { senzaPosto++; continue; }
    if ((scarti[id] || []).includes(uri)) continue;
    lista.push({ uri, t: t.name, a: t.artists.map((a) => a.name).join(', '), img: t.image || '', da: origine, id, nome: nomi.get(id) });
  }
  const playlist = [...idOrdina].filter((id) => nomi.has(id)).map((id) => ({ id, nome: nomi.get(id) })).sort((a, b) => a.nome.localeCompare(b.nome));
  const vecchie = leggiFile('proposte.json', { lista: [] }).lista.filter((p) => p.ricerca);   // quelle di «Chiedi» restano
  scriviFile('proposte.json', { quando: Date.now(), lista: [...lista, ...vecchie.filter((v) => !lista.some((x) => x.uri === v.uri))], playlist, senzaPosto });
  return lista.length;
}

// ---------- mix di ogni giorno ----------
const tuttiIMix = () => {
  const nuovi = leggiFile('mix_nuovi.json', []);
  const tel = leggiMem('sp_moods', []);
  return [...tel, ...nuovi.filter((n) => !tel.some((m) => m.id === n.id))];
};
async function rifaiMix(L, soloId = null) {
  const accesi = leggiFile('scelte.json', {}).ogni_giorno || {};
  const mix = tuttiIMix().filter((m) => (soloId ? m.id === soloId : accesi[m.id]));
  const mixpc = leggiFile('mixpc.json', {});
  const fatti = [], undo = [];
  let n = 0;
  for (const m of mix) {
    passo('Rifaccio i mix', n++, mix.length);
    const c = { ...crit.empty(), ...(m.criteria || {}) };
    const pool = poolDi(L, c.source || 'all');
    await preparaFiltri(pool);
    const uris = crit.pick(crit.filter(pool, c), c, MAX_MIX).map((t) => t.uri);
    if (!uris.length) continue;
    const vecchia = mixpc[m.id]?.playlist;
    let fatta = false;
    if (vecchia) {
      const prima = (L.perPl.get(vecchia) || []).map((t) => t.uri);
      try { await api.sostituisciBrani(vecchia, uris); undo.push({ op: 'rimetti', id: vecchia, uris: prima }); fatta = true; } catch (e) { if (e.status !== 404) throw e; }
    }
    if (!fatta) {
      const p = await api.creaPlaylist(m.name, uris, DESCRIZIONE);
      mixpc[m.id] = { playlist: p.id };
      undo.push({ op: 'cancella', id: p.id, mix: m.id });
    }
    Object.assign(mixpc[m.id], { quando: Date.now(), brani: uris.length, nome: m.name });
    scriviFile('mixpc.json', mixpc);
    fatti.push(m.name);
  }
  if (fatti.length) segna(fatti.length === 1 ? 'Mix rifatto' : `${fatti.length} mix rifatti`, fatti.join(', '), undo);
  return fatti.length;
}

// ---------- togliere brani da una playlist (per Annulla) ----------
async function togli(id, uris) {
  for (let i = 0; i < uris.length; i += 100) {
    const parte = uris.slice(i, i + 100);
    try { await api.spotify(`/playlists/${id}/items`, { method: 'DELETE', body: { items: parte.map((uri) => ({ uri })) } }); } catch (e) {
      if (![403, 404, 405].includes(e.status)) throw e;
      await api.spotify(`/playlists/${id}/tracks`, { method: 'DELETE', body: { tracks: parte.map((uri) => ({ uri })) } });
    }
  }
}

// ---------- i lavori ----------
const LAVORI = {
  async giro() {
    const L = await libreria();
    const tieni = new Set([...L.liked, ...[...L.perPl.values()].flat()].map((t) => t.uri));
    const a = await ascolti(tieni);
    const p = await proposte(L);
    const m = await rifaiMix(L);
    return { ascolti: a, proposte: p, mix: m };
  },
  async ascolti() { return { ascolti: await ascolti() }; },
  // mette nelle playlist le proposte scelte (tutte se input.uris manca)
  async applica() {
    const P = leggiFile('proposte.json', { lista: [] });
    const sc = leggiFile('scelte.json', {});
    const scarti = sc.scarti || {}, cambi = sc.cambi || {};
    const voglio = input.uris ? new Set(input.uris) : null;
    const scelte = P.lista.filter((p) => (!voglio || voglio.has(p.uri))).map((p) => ({ ...p, ...(cambi[p.uri] || {}) })).filter((p) => !(scarti[p.id] || []).includes(p.uri));
    const perDest = new Map();
    for (const p of scelte) { if (!perDest.has(p.id)) perDest.set(p.id, []); perDest.get(p.id).push(p.uri); }
    const undo = [];
    let n = 0;
    for (const [id, uris] of perDest) {
      passo('Metto i brani', n, scelte.length);
      if (id === 'cuore') { await lib.buildPool([], { liked: true }).catch(() => {}); const nuovi = uris.filter((u) => !lib.isLiked(u)); if (nuovi.length) { await api.saveToLibrary(nuovi); undo.push({ op: 'togli-cuore', uris: nuovi }); } }
      else { for (let i = 0; i < uris.length; i += 100) await api.aggiungiBrani(id, uris.slice(i, i + 100)); undo.push({ op: 'togli', id, uris }); }
      n += uris.length;
    }
    const fatti = new Set(scelte.map((p) => p.uri));
    scriviFile('proposte.json', { ...P, lista: P.lista.filter((p) => !fatti.has(p.uri)) });
    if (n) segna(n === 1 ? '1 brano messo' : `${n} brani messi`, 'Applicato da te', undo);
    return { messi: n };
  },
  // torna indietro sull'ultima modifica
  async annulla() {
    const f = leggiFile('fatto.json', []);
    const x = f[0]?.undo && !f[0].annullato ? f[0] : null;          // solo l'ultima modifica
    if (!x) return { niente: true };
    for (const u of x.undo) {
      if (u.op === 'togli') await togli(u.id, u.uris);
      else if (u.op === 'rimetti') await api.sostituisciBrani(u.id, u.uris);
      else if (u.op === 'togli-cuore') await api.spotify('/me/library', { method: 'DELETE', query: { uris: u.uris.join(',') } }).catch(() => api.spotify('/me/tracks', { method: 'DELETE', query: { ids: u.uris.map((v) => v.split(':').pop()).join(',') } }));
      else if (u.op === 'cancella') {
        await api.spotify(`/playlists/${u.id}/followers`, { method: 'DELETE' }).catch(() => {});
        const mp = leggiFile('mixpc.json', {}); delete mp[u.mix]; scriviFile('mixpc.json', mp);
      }
    }
    // i brani tolti tornano tra le proposte al prossimo giro
    x.annullato = true;
    scriviFile('fatto.json', f);
    segna('Tornato come prima', x.c);
    return { annullato: x.c };
  },
  // «Chiedi»: anteprima di un mix (criteri già capiti da Claude, che non vede nessun dato di Spotify)
  async anteprima() {
    const L = await libreria();
    const { criteri, artisti } = mixDaRichiesta(L, input);
    const pool = poolDi(L, criteri.source || 'all');
    await preparaFiltri(pool);
    const tutti = crit.filter(pool, criteri);
    const lista = crit.pick(tutti, criteri, MAX_MIX);
    const r = { tipo: 'mix', nome: input.nome, criteri, artisti, n: lista.length, primi: lista.slice(0, 5).map((t) => ({ t: t.name, a: t.artists.map((a) => a.name).join(', ') })) };
    scriviFile('risposta.json', { ...input, ...r, attesa: false, quando: Date.now() });
    return r;
  },
  // «Chiedi» → Cerca: brani nuovi simili (la ricerca di «Scopri» sul PC); finiscono in Proposte, verso il Cuore
  async ricerca() {
    const L = await libreria();
    const { criteri } = mixDaRichiesta(L, input);
    const pool = poolDi(L, criteri.source || 'all');
    await preparaFiltri(pool);
    const base = crit.filter(pool, { ...criteri, vote: 'any' });
    const prof = ordina.profilo(base.length ? base : pool);
    const nomi = (input.artisti || []).length ? input.artisti.map((n) => ({ n, peso: 1 })) : prof.artisti.slice(0, 6);
    if (!nomi.length) return { trovati: 0, motivo: 'Non ho capito da quali artisti partire' };
    const token = await auth.getAccessToken();
    const { id } = await servizio('/api/scopri', { artisti: nomi, novita: 'nuovi', quanti: 40, token, fonte: 'Dal PC', nome: input.nome || 'Ricerca' });
    let st = null;
    for (let i = 0; i < 240; i++) {                       // al massimo 20 minuti
      await new Promise((r) => setTimeout(r, 5000));
      st = await servizio('/api/scopri/' + id).catch(() => null);
      passo(st?.stato ? `Cerco: ${st.stato}` : 'Cerco brani nuovi', 0, 0);
      if (st && (st.stato === 'pronto' || st.stato === 'errore')) break;
    }
    if (!st || st.stato !== 'pronto') return { trovati: 0, motivo: st?.messaggio || 'La ricerca non è finita' };
    const tenuti = scopri.scegli(st.candidati.filter((c) => c.sp?.uri), prof, { ...scopri.opzioni(), quanti: 15, genere: !(input.artisti || []).length, mood: false });
    const P = leggiFile('proposte.json', { lista: [], playlist: [] });
    const gia = new Set(P.lista.map((p) => p.uri));
    const nuove = tenuti.filter((c) => !gia.has(c.sp.uri)).map((c) => ({ uri: c.sp.uri, t: c.sp.name, a: c.sp.artists.map((a) => a.name).join(', '), img: c.sp.image || '', da: 'Ricerca', id: 'cuore', nome: 'Brani che ti piacciono', ricerca: true }));
    scriviFile('proposte.json', { ...P, lista: [...P.lista, ...nuove] });
    segna(`${nuove.length} brani trovati`, input.nome || 'Ricerca', null);
    return { trovati: nuove.length };
  },
};

// criteri del mix: quelli capiti da Claude + gli artisti nominati (nomi → id cercati qui, nella tua libreria)
function mixDaRichiesta(L, x) {
  const criteri = { ...crit.empty(), ...(x.criteri || {}) };
  const pool = poolDi(L);
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const voluti = (x.artisti || []).map(norm);
  const ids = new Set();
  for (const t of pool) for (const a of t.artists) if (voluti.includes(norm(a.name))) ids.add(a.id);
  if (ids.size) criteri.artistsIn = [...ids];
  return { criteri, artisti: x.artisti || [] };
}

// ---------- avvio ----------
try {
  if (!LAVORI[lavoro]) throw new Error('Lavoro sconosciuto: ' + lavoro);
  if (!localStorage.getItem('sp_token')) throw Object.assign(new Error('Il PC non è collegato a Spotify'), { codice: 'accesso' });
  const r = await LAVORI[lavoro]();
  scriviFile('lavoro.json', { lavoro, fine: Date.now(), inizio: avvio, esito: r });
  process.stdout.write(JSON.stringify({ ok: true, ...r }));
} catch (e) {
  const msg = e.reason === 'QUOTA_EXCEEDED' ? 'Limite di richieste a Spotify raggiunto per oggi' : String(e.message || e).slice(0, 200);
  scriviFile('lavoro.json', { lavoro, fine: Date.now(), inizio: avvio, errore: msg, codice: e.codice || '' });
  process.stdout.write(JSON.stringify({ ok: false, errore: msg, codice: e.codice || '' }));
  process.exitCode = 1;
}

// Studio: tutta la canzone come un mare a strati (ogni parte uno strato colorato), righello in basso;
// gesti per accendere/spegnere, scegliere tratti, volume, velocità, ripetere e lavorare su ogni parola o colpo.
// L'ascolto sul telefono usa le parti leggere scaricate dal PC; il remix vero lo fa il PC con "Crea".

import * as EF from './effetti.js?v=45';
import * as ST from './stira.js?v=45';
import { elencoBrani } from './brani.js?v=45';

const LS_PROG = 'sp_studio_progetti';
const PARTI = { vocals: ['🎤', 'Voce'], drums: ['🥁', 'Batteria'], bass: ['🎸', 'Basso'], other: ['🎹', 'Resto'], mix: ['💿', 'Brano intero'] };
const COLORI = { vocals: 330, drums: 30, bass: 200, other: 140, mix: 260 };
const BASI = [['intro', 'Intro'], ['pieno', 'Pieno'], ['pausa', 'Pausa'], ['build', 'Salita'], ['silenzio', 'Silenzio']];
const uid = () => Math.random().toString(36).slice(2, 8);
const leggi = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

export const progettiSalvati = () => Object.values(leggi(LS_PROG, {})).sort((a, b) => b.aggiornato - a.aggiornato);
function salvaLocale(prog) {
  const t = leggi(LS_PROG, {});
  t[prog.id] = { id: prog.id, nome: prog.nome, aggiornato: Date.now(), prog, versioni: t[prog.id]?.versioni || [] };
  localStorage.setItem(LS_PROG, JSON.stringify(t));
}
function aggiungiVersione(prog) {
  const t = leggi(LS_PROG, {});
  if (!t[prog.id]) return;
  t[prog.id].versioni = [{ data: Date.now(), prog: JSON.parse(JSON.stringify(prog)) }, ...(t[prog.id].versioni || [])].slice(0, 20);
  localStorage.setItem(LS_PROG, JSON.stringify(t));
}
export function eliminaProgetto(id) { const t = leggi(LS_PROG, {}); delete t[id]; localStorage.setItem(LS_PROG, JSON.stringify(t)); }

// ---------------------------------------------------------------- bozze
export function bozza(brani, dettagli, stile) {
  // brani: elenco di id; il primo dà la voce, gli altri batteria/basso/resto.
  const [v, ...altri] = brani;
  const base = altri[0] || v;
  const rit = dettagli[base]?.ritornello;
  const battuteBase = rit ? { battute: [rit.inizio, rit.inizio + Math.max(4, rit.battute)] } : { battute: [8, 16] };
  const strumenti = (extra = []) => [
    { id: uid(), brano: base, parte: 'drums', pezzo: battuteBase, volume: 0.9, effetti: [], ripeti: true },
    { id: uid(), brano: altri[1] || base, parte: 'bass', pezzo: battuteBase, volume: 0.9, effetti: [], ripeti: true },
    ...extra];
  const voce = (pezzo, eff = []) => ({ id: uid(), brano: v, parte: 'vocals', pezzo: { voce: pezzo }, volume: 1.1, effetti: eff, ripeti: true });
  return {
    id: 's' + Date.now().toString(36), nome: brani.map((b) => dettagli[b]?.titolo || 'Brano').join(' × '),
    bpm: null, stile: stile || null, tonalita: { modo: 'auto' },
    blocchi: [
      { id: uid(), nome: 'Intro', battute: 8, base: 'intro', vol_base: 0.9, effetti: [{ tipo: 'sweep' }], parti: [strumenti()[0]] },
      { id: uid(), nome: 'Ritornello', battute: 16, base: 'pieno', vol_base: 0.9, effetti: [], parti: [voce('ritornello'), ...strumenti()] },
      { id: uid(), nome: 'Strofa', battute: 16, base: 'pieno', vol_base: 0.9, effetti: [], parti: [voce('strofa1'), ...strumenti([{ id: uid(), brano: base, parte: 'other', pezzo: battuteBase, volume: 0.6, effetti: [], ripeti: true }])] },
      { id: uid(), nome: 'Salita', battute: 4, base: 'build', vol_base: 0.9, effetti: [], parti: [voce('ritornello', [{ tipo: 'chop' }])] },
      { id: uid(), nome: 'Ritornello', battute: 16, base: 'pieno', vol_base: 0.9, effetti: [], parti: [voce('ritornello'), ...strumenti()] },
      { id: uid(), nome: 'Finale', battute: 8, base: 'pieno', vol_base: 0.9, effetti: [{ tipo: 'dissolvenza', uscita: 6 }], parti: [strumenti()[0]] },
    ],
  };
}
export const progettoVuoto = () => ({
  id: 's' + Date.now().toString(36), nome: 'Mix nuovo', bpm: null, stile: null, tonalita: { modo: 'auto' },
  blocchi: [{ id: uid(), nome: 'Blocco 1', battute: 8, base: 'pieno', vol_base: 0.9, effetti: [], parti: [] }],
});

// ---------------------------------------------------------------- Studio
// Tutta la canzone in una schermata: il mare (ogni parte è uno strato, la cresta è il mix) e in basso il righello
// con sezioni e battute. Gesti (uguali dappertutto):
//   righello: trascina = scorri la canzone · tocco = da dove ascoltare · in fondo la canzone in piccolo
//   tocco = scegli la parte (poi ▶ fa sentire solo quella) · trascina di lato = scegli un pezzo (con lente) · trascina su/giù = volume
//   due dita = più lento / più veloce · doppio tocco = ripeti il tratto · tieni premuto = dettaglio (parole, colpi)
// In basso la barra di icone grandi apre un comando alla volta.
export async function apriStudio(ctx, prog) {
  const { app, esc, toast, sheet, askName, confirmSheet, dj } = ctx;
  const here = location.hash;
  const stillHere = () => location.hash === here;
  let storia = [JSON.stringify(prog)], pos = 0;          // annulla / rifai
  const det = {};                                        // dettagli dei brani (tempo, ritornello, strofe, testo, parole)
  let sel = null;                                        // tratto scelto { a, b } in battute
  let corsiaSel = null;                                  // parte scelta col tratto ('brano|parte'), null = tutte
  let fuoco = null;                                      // parte vista nel dettaglio (tieni premuto)
  let strumento = null;                                  // comando aperto in basso
  let testina = 0;                                       // dove parte l'ascolto (battute)
  // la canzone non sta tutta nello schermo: se ne vede un tratto (scorrendo sul righello ci si muove)
  const SPAN = 16;                                       // battute visibili
  let vista = { a: 0, b: SPAN };                          // tratto visibile { a, b } in battute
  let vistaPrima = null;                                  // dove si era prima di guardare una parte da vicino
  const selN = new Set();                                // parole/colpi/note scelti nel dettaglio
  let provaNota = null;                                  // mentre si trascina una nota: { chiavi, d } (semitoni in più)
  const analisi = new Map();                             // note e colpi dei pezzi (dal PC)
  let online = await dj.refresh().catch(() => false);
  document.body.classList.add('s3-attivo');

  let ver = 0;                                           // cambia a ogni modifica: le onde in memoria si rifanno
  const cambia = (fn, msg) => {
    fn(prog); ver++;
    storia = storia.slice(0, pos + 1);
    storia.push(JSON.stringify(prog));
    if (storia.length > 150) storia.shift();
    pos = storia.length - 1;
    salvaLocale(prog);
    ridisegna();
    if (msg) toast(msg, 1600);
    if (online) setTimeout(() => prepara().then(() => disegna()), 300);
  };
  const annulla = (zitto) => { if (pos > 0) { pos--; prog = JSON.parse(storia[pos]); ver++; salvaLocale(prog); ridisegna(); if (!zitto) toast('↶ Annullato', 1000); } };
  const rifai = () => { if (pos < storia.length - 1) { pos++; prog = JSON.parse(storia[pos]); ver++; salvaLocale(prog); ridisegna(); toast('↷ Rifatto', 1000); } };

  async function dettagli(id) {
    if (det[id]) return det[id];
    const cache = leggi('sp_studio_det_' + id, null);
    if (cache) det[id] = cache;
    if (online) {
      try { det[id] = await dj.dettagliBrano(id); localStorage.setItem('sp_studio_det_' + id, JSON.stringify(det[id])); } catch { /* resta la copia */ }
    }
    return det[id] || { id, titolo: dj.cached.brani().find((b) => b.id === id)?.titolo || id, bpm: 120, battuta: 2, primo_tempo: 0, battute: 64, strofe: [], righe: [], parole: [] };
  }
  await Promise.all([...new Set(prog.blocchi.flatMap((b) => b.parti.map((p) => p.brano)))].map(dettagli));

  // ---------------- tempo del mix (come sul PC)
  const tempo = () => {
    const usati = prog.blocchi.flatMap((b) => b.parti.filter((p) => !p.muto).map((p) => [p, b.battute]));
    let guida = prog.tonalita?.modo === 'guida' ? prog.tonalita.guida : null;
    if (!guida) {
      const c = {};
      usati.forEach(([p, n]) => { if (p.parte === 'vocals') c[p.brano] = (c[p.brano] || 0) + n; });
      guida = Object.keys(c).sort((a, b) => c[b] - c[a])[0] || usati[0]?.[0].brano;
    }
    let bpm = Number(prog.bpm) || (guida && det[guida]?.bpm) || 120;
    if (!prog.bpm && prog.stile && ctx.ritmi[prog.stile]) {
      const [lo, hi] = ctx.ritmi[prog.stile];
      bpm = [0.5, 1, 2].map((m) => [Math.abs(Math.log(Math.min(Math.max(bpm * m, lo), hi) / (bpm * m))), Math.min(Math.max(bpm * m, lo), hi)]).sort((a, b) => a[0] - b[0])[0][1];
    }
    return { bpm, guida, bat: 240 / bpm };
  };
  const rapporto = (bpmBrano, bpm) => [0.5, 1, 2].map((m) => bpm / (bpmBrano * m)).sort((a, b) => Math.abs(Math.log(a)) - Math.abs(Math.log(b)))[0];
  const pezzoDi = (p) => {
    const d = det[p.brano];
    const z = p.pezzo || {};
    if (!d) return null;
    if (z.zona) {
      const nome = z.zona;
      const x = nome === 'ritornello' ? (d.ritornello || d.strofe?.[0]) : d.strofe?.[Math.min(+(nome.replace('strofa', '') || 1) - 1, (d.strofe?.length || 1) - 1)] || d.ritornello;
      if (x) {
        if (p.parte === 'vocals') return x;
        const n = Math.max(4, Math.ceil(x.battute / 4) * 4);
        return { inizio: x.inizio, battute: n, da: d.primo_tempo + x.inizio * d.battuta, a: d.primo_tempo + (x.inizio + n) * d.battuta };
      }
    }
    if (z.voce) {
      if (z.voce === 'ritornello' && d.ritornello) return d.ritornello;
      const m = /^strofa(\d+)$/.exec(z.voce);
      if (m && d.strofe?.length) return d.strofe[Math.min(+m[1] - 1, d.strofe.length - 1)];
      return d.ritornello || d.strofe?.[0] || null;
    }
    if (z.battute) return { inizio: z.battute[0], battute: z.battute[1] - z.battute[0], da: d.primo_tempo + z.battute[0] * d.battuta, a: d.primo_tempo + z.battute[1] * d.battuta };
    if (z.da != null) { const k = Math.max(0, Math.floor((z.da - d.primo_tempo) / d.battuta)); return { inizio: k, battute: Math.max(1, Math.ceil((z.a - (d.primo_tempo + k * d.battuta)) / d.battuta)), da: z.da, a: z.a }; }
    return { inizio: 0, battute: d.battute, da: d.primo_tempo, a: d.durata };
  };
  const nomePezzo = (p) => {
    const z = p.pezzo || {};
    if (z.voce || z.zona) { const v = z.voce || z.zona; return v === 'ritornello' ? 'ritornello' : v.replace('strofa', 'strofa '); }
    if (z.battute) return `batt. ${z.battute[0]}–${z.battute[1]}`;
    if (z.da != null) return `${Math.round(z.da)}–${Math.round(z.a)} s`;
    return 'dall\'inizio';
  };

  // ---------------- ascolto sul telefono (Web Audio)
  // Si scarica solo il pezzo che serve (leggero), lo si tiene nella memoria del telefono e si parte
  // appena è pronto il primo blocco: gli altri entrano mentre suona.
  let ac = null, suonano = [], inizioAscolto = 0, bloccoInizio = 0, raf = 0, sessione = 0;
  const buffer = new Map();
  const audioCtx = () => (ac ??= new (window.AudioContext || window.webkitAudioContext)());
  // Su iPhone l'audio si sblocca solo con un tocco vero: lo si fa al primo tocco nello Studio,
  // e si chiede la modalità "musica" così suona anche con l'interruttore silenzioso.
  let sbloccato = false;
  const sblocca = () => {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* non c'è */ }
    const c = audioCtx();
    if (c.state === 'suspended') c.resume().catch(() => {});
    if (!sbloccato) {
      const b = c.createBuffer(1, 1, 22050); const s0 = c.createBufferSource(); s0.buffer = b; s0.connect(c.destination); s0.start(0);
      sbloccato = true;
    }
  };
  const finestra = (p) => { const pz = pezzoDi(p); if (!pz) return null; return { da: Math.max(0, pz.da - 0.3), a: pz.a + 0.6 }; };
  async function carica(brano, parte, f) {
    const k = `${brano}|${parte}|${f.da.toFixed(2)}|${f.a.toFixed(2)}`;
    if (buffer.has(k)) return buffer.get(k);
    const pr = (async () => {
      const url = `${dj.parteUrl(brano, parte)}&da=${f.da.toFixed(2)}&a=${f.a.toFixed(2)}`;
      const chiave = url.replace(/[?&]k=[^&]+/, '');
      let dati = null;
      try { const c = await caches.open('dj-pezzi'); const r = await c.match(chiave); if (r) dati = await r.arrayBuffer(); } catch { /* niente cache */ }
      if (!dati) {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
        let res;
        try { res = await fetch(url, { signal: ctl.signal }).catch(async () => { await new Promise((r) => setTimeout(r, 1200)); return fetch(url, { signal: ctl.signal }); }); } finally { clearTimeout(t); }
        if (!res.ok) throw new Error('parte non disponibile');
        dati = await res.arrayBuffer();
        try { const c = await caches.open('dj-pezzi'); await c.put(chiave, new Response(dati.slice(0), { headers: { 'Content-Type': 'audio/mp4' } })); } catch { /* pazienza */ }
      }
      return audioCtx().decodeAudioData(dati);
    })();
    buffer.set(k, pr);
    pr.catch(() => buffer.delete(k));
    return pr;
  }
  // ---------------- velocità e tono come nel remix vero (senza effetto "giradischi")
  // Ogni pezzo viene rifatto una volta alla velocità e nella tonalità del mix (nel worker, la pagina resta fluida),
  // poi ci si applicano le modifiche a parole, colpi e note come fa il PC. Il risultato resta in memoria.
  let lavoratore = null, idL = 0;
  const attesi = new Map();
  // ms = lunghezza delle finestre: corta per i colpi (restano secchi e a tempo), lunga per voce e basso
  const MS = { drums: 11, other: 22, mix: 22, bass: 45, vocals: 45 };
  function calcola(op, canali, sr, x, ms = 45) {
    const qui = () => Promise.resolve(op === 'trasponi' ? ST.trasponi(canali, sr, x, ms) : ST.stira(canali, sr, x, ms));
    if (lavoratore === null) {
      try {
        lavoratore = new Worker(new URL('./stira.js?v=45', import.meta.url), { type: 'module' });
        lavoratore.onmessage = (ev) => { const a = attesi.get(ev.data.id); attesi.delete(ev.data.id); if (a) { if (ev.data.errore) a[1](new Error(ev.data.errore)); else a[0](ev.data.canali); } };
        lavoratore.onerror = () => { lavoratore = false; attesi.forEach(([, no]) => no(new Error('worker'))); attesi.clear(); };
      } catch { lavoratore = false; }
    }
    if (!lavoratore) return qui();
    return new Promise((ok, no) => { const id = ++idL; attesi.set(id, [ok, no]); lavoratore.postMessage({ id, op, canali, sr, fattore: x, semitoni: x, ms }); }).catch(qui);
  }
  const tonoMix = () => {
    const t = prog.tonalita || {};
    if (t.modo === 'nessuna') return null;
    if (t.modo === 'fissa') return { tonica: Number(t.tonica) || 0, minore: !!t.minore };
    const g = det[tempo().guida];
    return g && g.tonica != null ? { tonica: g.tonica, minore: !!g.minore } : null;
  };
  function semitoniDi(p) {
    let s = 0;
    const d = det[p.brano], m = tonoMix();
    if (m && d && d.tonica != null && p.parte !== 'drums') {
      const pv = (d.tonica + (d.minore ? 3 : 0)) % 12, pb = (m.tonica + (m.minore ? 3 : 0)) % 12;
      s = [0, 7, 5].map((x) => ((((pb + x - pv + 6) % 12) + 12) % 12) - 6).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
    }
    return s + (p.effetti || []).filter((e) => e.tipo === 'tono').reduce((t, e) => t + Number(e.semitoni || 0), 0);
  }
  const canaliDi = (buf) => Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const nuovoBuffer = (canali, sr) => { const b = audioCtx().createBuffer(canali.length, Math.max(1, canali[0].length), sr); canali.forEach((c, i) => b.copyToChannel(c, i)); return b; };
  const ricorda = (m, k, v, max) => { m.delete(k); m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); v.catch(() => m.delete(k)); return v; };
  const basi = new Map(), finiti = new Map();
  // { buf, p (velocità di lettura = tono), a (quanto è stato allungato il pezzo) }
  function pronto(l) {
    const d = det[l.p.brano];
    const { bpm, bat } = tempo();
    const r = d ? rapporto(d.bpm, bpm) : 1, v = l.bl.velocita || 1;
    const semi = semitoniDi(l.p), p0 = Math.pow(2, semi / 12), a0 = p0 / (r * v);
    // quasi uguale: non si rifà il pezzo, si legge solo un filo più veloce/lento (il tono cambia di pochissimo, il tempo resta esatto)
    const uguale = Math.abs(a0 - 1) < 0.002, a = uguale ? 1 : a0, p = uguale ? r * v : p0;
    const kb = `${l.p.brano}|${l.p.parte}|${l.f.da.toFixed(2)}|${l.f.a.toFixed(2)}|${a.toFixed(4)}`;
    const mods = { note: l.p.note || [], ev: [...(l.p.parole || []), ...(l.p.colpi || [])] };
    const conv = p / v;
    const kf = kb + '|' + (mods.note.length || mods.ev.length ? JSON.stringify([mods, l.p.parte === 'vocals', bat.toFixed(4), conv.toFixed(4)]) : '');
    if (finiti.has(kf)) { const x = finiti.get(kf); finiti.delete(kf); finiti.set(kf, x); return x; }
    const giro = carica(l.p.brano, l.p.parte, l.f); giro.catch(() => {});   // PC spento: niente errori in giro, ci pensa chi suona
    let base = basi.get(kb);
    if (!base) {
      base = ricorda(basi, kb, giro.then(async (buf) => {
        if (uguale) return buf;
        try { return nuovoBuffer(await calcola('stira', canaliDi(buf), buf.sampleRate, a, MS[l.p.parte] || 22), buf.sampleRate); } catch { return null; }
      }), 24);
    }
    const fin = base.then(async (bb) => {
      if (!bb) return { buf: await giro, p: r * v, a: 1 };      // non si è riusciti: come prima (cambia un po' il tono)
      if (!mods.note.length && !mods.ev.length) return { buf: bb, p, a };
      try { return { buf: await modifiche(bb, l, a, conv, bat), p, a }; } catch { return { buf: bb, p, a }; }
    });
    return ricorda(finiti, kf, fin, 80);
  }
  // le stesse modifiche che fa il PC (progetto.py _modifiche), sul pezzo già alla velocità del mix
  async function modifiche(bb, l, a, conv, bat) {
    const sr = bb.sampleRate, ch = canaliDi(bb).map((c) => c.slice()), n = ch[0].length;
    const S = (sec) => Math.round(sec * sr);
    const reg = (t0, t1) => [Math.max(0, S((t0 - l.f.da) * a)), Math.min(n, S((t1 - l.f.da) * a))];
    const pezzo = (x0, x1) => ch.map((c) => c.slice(x0, x1));
    const scrivi = (pz, x0) => pz.forEach((c, i) => ch[i].set(c.subarray(0, Math.max(0, Math.min(c.length, n - x0))), x0));
    const metti = (pz, x0) => pz.forEach((c, i) => { const y = ch[i]; for (let j = Math.max(0, -x0); j < c.length && x0 + j < n; j++) y[x0 + j] += c[j]; });
    const zero = (x0, x1) => ch.forEach((c) => c.fill(0, x0, Math.min(n, x1)));
    const sfuma = (m) => { const f = new Float32Array(m), z = Math.max(1, S(0.008)); for (let i = 0; i < m; i++) f[i] = Math.min(1, Math.min(i, m - 1 - i) / z); return f; };
    const dissolvi = (pz, ins, outs) => pz.map((c) => { const y = c.slice(), A = Math.min(y.length, S(ins)), Z = Math.min(y.length, S(outs)); for (let i = 0; i < A; i++) y[i] *= i / A; for (let i = 0; i < Z; i++) y[y.length - 1 - i] *= i / Z; return y; });
    const adatta = (pz, m) => pz.map((c) => { if (c.length >= m) return c.slice(0, m); const y = new Float32Array(m); y.set(c); return y; });
    const voce = l.p.parte === 'vocals', ms = MS[l.p.parte] || 22;
    for (const no of l.p.note || []) {
      const sem = Number(no.semitoni || 0); const [a0, a1] = reg(no.da, no.a);
      if (!sem || a1 - a0 <= 256) continue;
      const y = adatta(await calcola('trasponi', pezzo(a0, a1), sr, sem, ms), a1 - a0), f = sfuma(a1 - a0);
      ch.forEach((c, i) => { for (let j = 0; j < f.length; j++) c[a0 + j] = y[i][j] * f[j] + c[a0 + j] * (1 - f[j]); });
    }
    for (const m of [...(l.p.parole || []), ...(l.p.colpi || []), ...(l.p.note || [])]) {   // le note: anche spente o più piano
      const [a0, a1] = reg(m.da, m.a);
      if (a1 - a0 < 64) continue;
      let pz = pezzo(a0, a1);
      if (m.muto) { const f = sfuma(a1 - a0); ch.forEach((c) => { for (let j = 0; j < f.length; j++) c[a0 + j] *= 1 - f[j]; }); continue; }
      if (m.volume != null && m.volume !== 1) { pz = pz.map((c) => c.map((x) => x * m.volume)); scrivi(pz, a0); }
      if (m.tono) { pz = adatta(await calcola('trasponi', pz, sr, Number(m.tono), ms), a1 - a0); scrivi(pz, a0); }
      if (m.velocita && Math.abs(m.velocita - 1) > 1e-3) {
        const st = await calcola('stira', pz, sr, 1 / m.velocita, ms);
        zero(a0, a1); metti(dissolvi(st, 0.004, 0.01), a0); pz = adatta(st, a1 - a0);
      }
      if ((m.effetti || []).length) {
        const coda = S(2 * bat / 4 * conv);
        const wet = await effettiPezzo(adatta(pz, a1 - a0 + coda), sr, m.effetti, bat * conv);
        scrivi(wet.map((c) => c.subarray(0, a1 - a0)), a0); metti(wet.map((c) => c.subarray(a1 - a0)), a1);
      }
      if (Number(m.ripeti || 0) > 1) {
        const k = Number(m.ripeti), q = S(bat / 8 * conv);
        let passo = Math.max(q, Math.round((a1 - a0) / q) * q);
        if (!voce) passo = Math.max(256, Math.floor((a1 - a0) / k));
        zero(a0, a0 + passo * k);
        const pp = pz.map((c) => c.slice(0, passo));
        for (let j = 0; j < k; j++) metti(dissolvi(pp, 0.002, 0.008), a0 + j * passo);
      }
      if (m.sposta) { const dd = S(Number(m.sposta) * bat / 4 * conv); zero(a0, a1); metti(dissolvi(pz, 0.004, 0.008), a0 + dd); }
    }
    return nuovoBuffer(ch, sr);
  }
  // effetti su una sola parola/colpo: si passa il pezzetto negli stessi effetti dell'ascolto, fuori tempo reale
  async function effettiPezzo(pz, sr, effetti, bat) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new OAC(pz.length, pz[0].length, sr);
    const b = oc.createBuffer(pz.length, pz[0].length, sr); pz.forEach((c, i) => b.copyToChannel(c, i));
    const s0 = oc.createBufferSource(); s0.buffer = b;
    const catena = EF.catena(oc, effetti, { bat, t0: 0, t1: pz[0].length / sr });
    s0.connect(catena.ingresso); catena.uscita.connect(oc.destination); s0.start(0);
    const r = await oc.startRendering();
    return canaliDi(r).map((c) => c.slice());
  }
  // Appena si apre lo Studio si scaricano in sottofondo i pezzi di tutto il progetto (3 alla volta),
  // poi si preparano alla velocità e nella tonalità del mix, così il ▶ parte subito.
  async function prepara() {
    const lista = [];
    prog.blocchi.forEach((bl) => bl.parti.forEach((p) => { const f = finestra(p); if (f && !p.muto) lista.push({ bl, p, f }); }));
    let i = 0;
    const lavora = async () => { while (i < lista.length && stillHere()) { const l = lista[i++]; await carica(l.p.brano, l.p.parte, l.f).catch(() => {}); } };
    await Promise.all([lavora(), lavora(), lavora()]);
    for (const l of lista) { if (!stillHere()) break; await pronto(l).catch(() => {}); }
  }
  let ascolto = false;
  function ferma() {
    sessione++;
    ascolto = false;
    suonano.forEach((s) => { try { s.stop(); } catch { /* già ferma */ } });
    suonano = [];
    cancelAnimationFrame(raf);
    if (mare && !mare.fisso) disegnaPresto();
    const pb = document.getElementById('st-play');
    if (pb) { pb.textContent = '▶'; pb.classList.remove('carica'); }
  }
  // Ascolta da "da" ad "a" (battute del mix). lista/soloParte servono per ascoltare una parte da sola (cassetto).
  // parte da sentire da sola: quella vista da vicino o quella scelta (null = tutto il mix)
  const parteSola = () => fuoco || corsiaSel;
  // ingrandire: f > 1 = più da vicino. "centro" (battuta) resta allo stesso punto dello schermo
  const quanto = (sp) => (sp >= 1.95 ? `${Math.round(sp)} battute` : sp >= 0.95 ? '1 battuta' : `${Math.round(sp * 4)} battiti`);
  function zoomVista(f, centro = null, base = null) {
    const tot = Math.max(1, totale()), b0 = base || { ...vista }, sp0 = b0.b - b0.a;
    const sp = Math.max(fuoco ? 0.5 : 2, Math.min(tot, sp0 / f));
    const c = centro ?? b0.a + sp0 / 2, k = Math.max(0, Math.min(1, (c - b0.a) / sp0));
    vista.a = Math.max(0, Math.min(tot - sp, c - k * sp)); vista.b = vista.a + sp;
    return sp;
  }
  // sentire da sola una parola, un colpo o una nota (solo la parte vista da vicino)
  // sentire solo le note (parole, colpi) scelte: quelle vicine insieme, col silenzio in mezzo;
  // se sono lontane si saltano i vuoti e si passa subito alla successiva
  function sentiScelti(evs) {
    const w = [...new Map(evs.map((e) => [e.chiave, e])).values()].map((e) => ({ a: Math.max(0, e.x0 - 0.02), b: e.x1 + 0.04 })).sort((x, y) => x.a - y.a);
    const gruppi = [];
    for (const f of w) { const g0 = gruppi.at(-1); if (g0 && f.a - g0.at(-1).b <= 0.25) g0.push(f); else gruppi.push([f]); }
    const vai = (i) => { if (i < gruppi.length) suona({ da: gruppi[i][0].a, a: Math.max(...gruppi[i].map((f) => f.b)), corsia: fuoco, finestre: gruppi[i], poi: () => { vai(i + 1); disegnaBarra(); } }); };
    vai(0);
  }
  const sentiEvento = (e) => suona({ da: Math.max(0, e.x0 - 0.02), a: e.x1 + 0.04, corsia: fuoco, segui: false });
  async function suona({ da = 0, a = null, lista = null, soloParte = null, corsia = lista || soloParte ? null : parteSola(), segui = true, finestre = null, poi = null } = {}) {
    ferma();
    const mia = sessione;
    ascolto = true;
    sblocca();
    const c = audioCtx();
    const { bpm, bat } = tempo();
    const blocchi = lista || prog.blocchi;
    const tot = blocchi.reduce((s, b) => s + b.battute, 0);
    const fine = Math.min(a ?? tot, tot);
    const lavori = [];
    { let acc = 0;
      for (const bl of blocchi) {
        if (acc + bl.battute > da + 1e-6 && acc < fine) {
          for (const p of bl.parti) {
            if ((p.muto && !soloParte && !corsia) || (soloParte && p !== soloParte) || (corsia && !diCorsia(corsia)(p))) continue;
            const f = finestra(p);
            if (f) lavori.push({ bl, p, t0: acc * bat, f, primo: acc <= da + 1e-6 });
          }
        }
        acc += bl.battute;
      } }
    window.__s3lavori = lavori.map((l) => l.p.brano + '|' + l.p.parte); window.__s3finestre = finestre; window.__s3giri = (window.__s3giri || 0) + 1;   // per le prove: cosa sta suonando
    if (!lavori.length) { toast('Qui non c\'è niente da ascoltare'); return; }
    const pb = document.getElementById('st-play');
    if (pb) { pb.textContent = '⏳'; pb.classList.add('carica'); }
    const promesse = lavori.map((l) => pronto(l));
    const primi = lavori.map((l, i) => (l.primo ? promesse[i].catch(() => null) : null)).filter(Boolean);
    await Promise.race([Promise.all(primi), new Promise((r) => setTimeout(r, 6000))]);
    if (mia !== sessione) return;
    if (c.state === 'suspended') await c.resume().catch(() => {});
    const errori = (await Promise.all(primi)).filter((x) => !x).length;
    if (primi.length && errori === primi.length) { ferma(); toast(online ? 'Non riesco a scaricare le parti: riprova tra un attimo' : 'Il PC non risponde: è acceso? Tailscale è attivo sull\'iPhone?', 6000); return; }
    // si salta il silenzio iniziale quando si ascolta una parte da sola
    let inizio = da;
    if (soloParte) {
      const l = lavori[0]; const d = det[l.p.brano]; const pz = pezzoDi(l.p);
      if (d && pz) { const r = rapporto(d.bpm, bpm); inizio = Math.max(da, (l.t0 + (Number(l.p.entra || 0) * bat + (pz.da - d.primo_tempo - pz.inizio * d.battuta) / r) / (l.bl.velocita || 1)) / bat); }
    }
    const ora = c.currentTime + 0.04 - inizio * bat;            // il secondo 0 del mix
    const finAss = ora + fine * bat;
    // finestre: si sentono solo questi tratti (le note scelte), il resto è silenzio
    let uscitaFinale = c.destination;
    if (finestre?.length) {
      const gt = c.createGain(); gt.gain.setValueAtTime(0, 0);
      for (const w of finestre) { const t0 = Math.max(c.currentTime, ora + w.a * bat), t1 = ora + w.b * bat; gt.gain.setValueAtTime(0, Math.max(c.currentTime, t0 - 0.006)); gt.gain.linearRampToValueAtTime(1, t0); gt.gain.setValueAtTime(1, t1); gt.gain.linearRampToValueAtTime(0, t1 + 0.008); }
      gt.connect(c.destination); uscitaFinale = gt;
    }
    const bus = new Map(), catene = new Map();
    const busDi = (l) => {
      if (bus.has(l.bl.id)) return bus.get(l.bl.id);
      const t0 = ora + l.t0, t1 = t0 + l.bl.battute * bat;
      const fade = (l.bl.effetti || []).find((e) => e.tipo === 'dissolvenza') || {};
      const ch = EF.catena(c, (l.bl.effetti || []).filter((e) => e.tipo !== 'dissolvenza'), { bat, t0, t1, volume: Number(l.bl.volume ?? 1),
        ent: (fade.entrata_battute || 0) * bat, usc: (fade.uscita_battute || 0) * bat });
      ch.uscita.connect(uscitaFinale);
      bus.set(l.bl.id, ch);
      return ch;
    };
    const metti = (l, pr) => {
      if (mia !== sessione || !pr?.buf) return;
      const buf = pr.buf;
      const d = det[l.p.brano]; const pz = pezzoDi(l.p); if (!d || !pz) return;
      const r = rapporto(d.bpm, bpm);
      const v = l.bl.velocita || 1;                                 // sezione più lenta/veloce
      const tb = d.primo_tempo + pz.inizio * d.battuta;
      const lung = pz.battute * d.battuta / r;                      // secondi (del materiale) di un giro del pezzo
      const ns = l.bl.battute * v;
      const e = Math.min(ns, Number(l.p.entra || 0));
      const fin = Math.min(ns, e + (Number(l.p.per) || ns - e));
      if (fin <= e) return;
      const salta = Number(l.p.salta || 0) * bat, sposta = Number(l.p.sposta || 0) * bat / 4;
      const eff = (l.p.effetti || []).filter((x) => x.tipo !== 'tono');
      if (!catene.has(l)) {
        const t0 = ora + l.t0 + e * bat / v;
        const ch = EF.catena(c, eff.filter((x) => x.tipo !== 'chop'), { bat, t0, t1: ora + l.t0 + fin * bat / v, pan: Number(l.p.pan || 0), volume: Number(l.p.volume ?? 1) });
        ch.uscita.connect(busDi(l).ingresso);
        catene.set(l, ch);
      }
      const dest = catene.get(l).ingresso;
      const chop = eff.some((x) => x.tipo === 'chop');
      for (let k = 0; ; k++) {
        const base = k * lung - salta;
        if (base >= (fin - e) * bat - 0.05) break;
        if (k && l.p.ripeti === false) break;
        let tS = e * bat + base + sposta + (pz.da - tb) / r;          // secondi del materiale dall'inizio della sezione
        let durS = Math.min((pz.a - pz.da + 0.3) / r, fin * bat - tS);
        let off = pz.da - l.f.da;
        if (tS < e * bat) { const cut = e * bat - tS; off += cut * r; durS -= cut; tS = e * bat; }
        if (durS <= 0.02) continue;
        let quando = ora + l.t0 + tS / v, dur = durS / v;
        const tardi = Math.max(0, c.currentTime + 0.02 - quando);   // pezzi arrivati tardi o ascolto da metà: si entra al punto giusto
        if (tardi >= dur) continue;
        quando += tardi; off += tardi * v * r; dur -= tardi;
        dur = Math.min(dur, finAss - quando);
        if (dur <= 0.02) continue;
        const s0 = c.createBufferSource();
        s0.buffer = buf;
        s0.playbackRate.value = pr.p;                          // il pezzo è già alla velocità del mix: qui resta solo il tono
        s0.connect(dest);
        off *= pr.a;                                            // (secondi del brano -> secondi del pezzo rifatto)
        if (chop) { s0.loop = true; s0.loopStart = off; s0.loopEnd = off + bat / 8 * r * pr.a; }
        s0.start(quando, Math.max(0, off));
        s0.stop(quando + dur);
        suonano.push(s0);
      }
    };
    lavori.forEach((l, i) => promesse[i].then((buf) => metti(l, buf)).catch(() => {}));
    inizioAscolto = ora;
    if (pb) { pb.textContent = '⏸'; pb.classList.remove('carica'); }
    const passo = () => {
      if (mia !== sessione) return;
      const x = (c.currentTime - (c.outputLatency || c.baseLatency || 0) - ora) / bat;
      if (x > fine + 0.1) { ferma(); poi?.(); return; }   // poi: il pezzo dopo (note scelte lontane tra loro)
      if (!lista) {
        testina = Math.max(inizio, x);
        if (segui && vista && (testina > vista.b - (vista.b - vista.a) * 0.1 || testina < vista.a)) { const sp = vista.b - vista.a; vista.a = Math.max(0, testina - sp * 0.15); vista.b = vista.a + sp; disegna(); } else disegnaTestina();
      }
      const lab = document.getElementById('st-tempo');
      if (lab) { const sec = Math.max(0, Math.floor(x * bat)); lab.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }
      raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);
  }
  const staSuonando = () => ascolto;

  // ---------------- tempo, tonalità e stile
  function apriTempo() {
    const s = sheet('<div id="st-tempo-box"></div>');
    const box = s.el.querySelector('#st-tempo-box');
    const usati = [...new Set(prog.blocchi.flatMap((b) => b.parti.map((p) => p.brano)))];
    const NOTE = ['Do', 'Do#', 'Re', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Lab', 'La', 'Sib', 'Si'];
    const dis = () => {
      const t = prog.tonalita || { modo: 'auto' };
      const { bpm } = tempo();
      box.innerHTML = `<h3>Tempo, tonalità e stile</h3>
        <h4>Come si mettono d'accordo le canzoni</h4><div class="chips">
          <button class="chip ${t.modo === 'auto' ? 'on' : ''}" data-modo="auto">Automatico</button>
          <button class="chip ${t.modo === 'fissa' ? 'on' : ''}" data-modo="fissa">Decido io</button>
          <button class="chip ${t.modo === 'guida' ? 'on' : ''}" data-modo="guida">Come una canzone</button></div>
        ${t.modo === 'guida' ? `<h4>Canzone guida</h4><div class="chips">${usati.map((id) => `<button class="chip ${t.guida === id ? 'on' : ''}" data-guida="${esc(id)}">${esc(det[id]?.titolo || id)}</button>`).join('')}</div>` : ''}
        ${t.modo === 'fissa' ? `<h4>Tonalità</h4><div class="row"><select id="st-ton">${NOTE.map((n, i) => `<option value="${i}" ${t.tonica === i ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <select id="st-min"><option value="0">maggiore</option><option value="1" ${t.minore ? 'selected' : ''}>minore</option></select></div>` : ''}
        <h4>Velocità (BPM)</h4><div class="row"><input type="number" id="st-bpm" class="st-num" min="60" max="200" placeholder="auto" value="${prog.bpm || ''}">
          <span class="muted small-text">Ora: ${Math.round(bpm)} BPM${prog.bpm ? '' : ' (automatico)'}</span>
          ${prog.bpm ? '<button class="link" data-bpm-auto>automatico</button>' : ''}</div>
        <h4>Base del DJ AI sotto al mix</h4><div class="chips">
          <button class="chip ${!prog.stile ? 'on' : ''}" data-stile="">Nessuna</button>
          ${Object.keys(ctx.ritmi).map((g) => `<button class="chip ${prog.stile === g ? 'on' : ''}" data-stile="${g}">${esc(ctx.nomeStile(g))}</button>`).join('')}</div>
        <p class="muted small-text">Velocità e tonalità si sentono già giuste anche qui; la base del DJ AI si sente nel remix finale fatto dal PC.</p>
        <div class="row"><button class="primary" data-x>Fatto</button></div>`;
    };
    dis();
    box.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t.closest('[data-modo]')) { const m = t.closest('[data-modo]').dataset.modo; cambia((pr) => { pr.tonalita = { ...(pr.tonalita || {}), modo: m, guida: pr.tonalita?.guida || usati[0], tonica: pr.tonalita?.tonica ?? 0 }; }); dis(); }
      else if (t.closest('[data-guida]')) { cambia((pr) => { pr.tonalita.guida = t.closest('[data-guida]').dataset.guida; }); dis(); }
      else if (t.closest('[data-stile]')) { cambia((pr) => { pr.stile = t.closest('[data-stile]').dataset.stile || null; }); dis(); }
      else if (t.closest('[data-bpm-auto]')) { cambia((pr) => { pr.bpm = null; }); dis(); }
      else if (t.closest('[data-x]')) s.close();
    });
    box.addEventListener('change', (ev) => {
      if (ev.target.id === 'st-bpm') { const v = +ev.target.value; cambia((pr) => { pr.bpm = v >= 60 && v <= 200 ? v : null; }); dis(); }
      if (ev.target.id === 'st-ton' || ev.target.id === 'st-min') cambia((pr) => { pr.tonalita.tonica = +box.querySelector('#st-ton').value; pr.tonalita.minore = box.querySelector('#st-min').value === '1'; });
    });
  }

  // ---------------- cassetto: canzoni e loro parti
  function apriCassetto() {
    const s = sheet(`<div class="st-cassetto"><h3>Canzoni e parti</h3>
      <input id="st-q" placeholder="Cerca titolo o artista…" autocomplete="off"><div id="st-lista"></div></div>`);
    const lista = s.el.querySelector('#st-lista');
    const q = s.el.querySelector('#st-q');
    let espanso = null;
    // stesso elenco di "Scegli il brano": generi, filtri, brani divisi per genere; tocchi un brano e compaiono le sue parti
    const { draw: dis } = elencoBrani({ el: lista, esc, hue: ctx.hue, brani: () => dj.cached.brani(), cerca: () => q.value, genereModificabile: false,
      riga: (b, testa) => `
        <li class="st-canzone ${espanso === b.id ? 'aperta' : ''}">
          <div class="row-link tap" data-espandi="${esc(b.id)}">${testa}</div>
          ${espanso === b.id ? `<div class="chips st-parti-cassetto">${Object.entries(PARTI).map(([k, [ico, n]]) => `<button class="st-parte" style="--c:${COLORI[k]}" data-prendi="${k}" data-brano="${esc(b.id)}"><span class="ico">${ico}</span><span class="nome">${n}</span></button>`).join('')}</div>
            <p class="muted small-text">Tocca una parte per metterla nel tratto scelto (o in tutta la canzone). Tieni premuto per ascoltarla.</p>` : ''}
        </li>` });
    q.addEventListener('input', dis);
    lista.addEventListener('click', async (ev) => {
      const e = ev.target.closest('[data-espandi]');
      if (e) { espanso = espanso === e.dataset.espandi ? null : e.dataset.espandi; if (espanso) dettagli(espanso); dis(); return; }
      const pr = ev.target.closest('[data-prendi]');
      if (pr) {
        const d = await dettagli(pr.dataset.brano);
        const parte = pr.dataset.prendi;
        const pezzo = parte === 'vocals' ? { voce: d.ritornello ? 'ritornello' : 'strofa1' }
          : parte === 'mix' ? null : d.ritornello ? { battute: [d.ritornello.inizio, d.ritornello.inizio + Math.max(4, d.ritornello.battute)] } : { battute: [8, 16] };
        const nuovo = { id: uid(), brano: pr.dataset.brano, parte, pezzo, volume: parte === 'vocals' ? 1.1 : 0.9, effetti: [], ripeti: true };
        s.close();
        aggiungiParte(nuovo);
      }
    });
    // tieni premuto una parte nel cassetto = ascoltala
    let timer = null;
    lista.addEventListener('pointerdown', (ev) => {
      const pr = ev.target.closest('[data-prendi]');
      if (!pr) return;
      timer = setTimeout(async () => {
        timer = 'suona';
        const d = await dettagli(pr.dataset.brano);
                const blocco0 = { id: 'x', nome: 'ascolto', battute: 8, parti: [{ id: 'x', brano: pr.dataset.brano, parte: pr.dataset.prendi, pezzo: pr.dataset.prendi === 'vocals' && d.ritornello ? { voce: 'ritornello' } : d.ritornello ? { battute: [d.ritornello.inizio, d.ritornello.inizio + 8] } : null, volume: 1 }] };
        suona({ lista: [blocco0], soloParte: blocco0.parti[0] });
      }, 300);
    });
    const fine = () => { if (timer === 'suona') ferma(); clearTimeout(timer); timer = null; };
    lista.addEventListener('pointerup', fine);
    lista.addEventListener('pointercancel', fine);
    dis();
  }


  // ---------------- menu ⋯: versioni e confronto, impostazione pronta, elimina
  function apriMenu() {
    const s = sheet('<div id="st-menu"></div>');
    const box = s.el.querySelector('#st-menu');
    let A = null, B = null, lato = 'A';
    const versioni = () => dj.cached.remix().filter((v) => v.progetto === prog.id);
    const data = (v) => new Date(v.creato).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const dis = () => {
      const vv = versioni();
      box.innerHTML = `<h3>${esc(prog.nome || 'Mix')}</h3>
        <h4>Versioni create (${vv.length})</h4>
        ${vv.length ? `<p class="muted small-text">Tocca A e B su due versioni per confrontarle: passi dall'una all'altra nello stesso punto.</p>
        <ul class="list">${vv.map((v, i) => `<li><div class="txt"><span class="name">Versione ${vv.length - i}</span><span class="muted small-text">${data(v)} · ${Math.floor(v.durata / 60)}:${String(Math.round(v.durata % 60)).padStart(2, '0')}</span></div>
          <button class="chip ${A === v.file ? 'on' : ''}" data-a="${esc(v.file)}">A</button>
          <button class="chip ${B === v.file ? 'on' : ''}" data-bb="${esc(v.file)}">B</button>
          <button class="small" data-ripristina="${esc(v.id)}">Ripristina</button></li>`).join('')}</ul>
        <div id="st-ab" class="dj-ascolto" ${A || B ? '' : 'hidden'}></div>` : '<p class="muted small-text">Ancora nessuna: premi “Crea” per fare la prima versione.</p>'}
        <h4>Impostazione pronta</h4>
        <p class="muted small-text">Trasforma questo mix in un'impostazione da usare su altre canzoni: stessa struttura, stessi effetti, applicati al ritornello e alle strofe dei brani nuovi.</p>
        <button class="small" data-menu="preset">⭐ Salva come impostazione</button>
        <h4>Progetto</h4>
        <div class="row"><button class="small" data-menu="rinomina">Rinomina</button><button class="small danger-t" data-menu="elimina">Elimina progetto</button></div>
        <div class="row"><button class="primary" data-menu="chiudi">Fatto</button></div>`;
      if (A || B) disAB();
    };
    const disAB = async () => {
      const ab = box.querySelector('#st-ab'); if (!ab) return;
      ab.hidden = false;
      ab.innerHTML = '<span class="muted small-text">Preparo il confronto…</span>';
      try {
        const ua = A ? await dj.audioUrl(A) : null, ub = B ? await dj.audioUrl(B) : null;
        ab.innerHTML = `<div class="row ab-scelta"><button class="chip ${lato === 'A' ? 'on' : ''}" data-lato="A" ${ua ? '' : 'disabled'}>A</button>
          <button class="chip ${lato === 'B' ? 'on' : ''}" data-lato="B" ${ub ? '' : 'disabled'}>B</button>
          <span class="muted small-text">stai sentendo ${lato}</span></div>
          ${ua ? `<audio id="ab-A" src="${ua}" controls playsinline ${lato === 'A' ? '' : 'hidden'}></audio>` : ''}
          ${ub ? `<audio id="ab-B" src="${ub}" controls playsinline ${lato === 'B' ? '' : 'hidden'}></audio>` : ''}`;
      } catch { ab.innerHTML = '<span class="error">Per scaricare le versioni serve il PC acceso.</span>'; }
    };
    dis();
    box.addEventListener('click', async (ev) => {
      const t = ev.target;
      if (t.closest('[data-a]')) { A = t.closest('[data-a]').dataset.a; lato = 'A'; dis(); return; }
      if (t.closest('[data-bb]')) { B = t.closest('[data-bb]').dataset.bb; lato = 'B'; dis(); return; }
      const l = t.closest('[data-lato]');
      if (l) {
        const da = box.querySelector(`#ab-${lato}`), a = box.querySelector(`#ab-${l.dataset.lato}`);
        if (!a) return;
        const tempo = da ? da.currentTime : 0, suonava = da && !da.paused;
        da?.pause(); if (da) da.hidden = true;
        lato = l.dataset.lato; a.hidden = false; a.currentTime = Math.min(tempo, (a.duration || tempo));
        if (suonava) a.play().catch(() => {});
        box.querySelectorAll('[data-lato]').forEach((x) => x.classList.toggle('on', x.dataset.lato === lato));
        box.querySelector('.ab-scelta .muted').textContent = `stai sentendo ${lato}`;
        return;
      }
      const rp = t.closest('[data-ripristina]');
      if (rp) {
        try {
          const v = await dj.versione(rp.dataset.ripristina);
          cambia((pr) => { Object.assign(pr, v, { id: pr.id }); }, 'Versione ripristinata (puoi annullare con ↶)');
          await Promise.all([...new Set(prog.blocchi.flatMap((b) => b.parti.map((p) => p.brano)))].map(dettagli));
          ridisegna(); s.close();
        } catch (e) {
          toast(/404/.test(e.message) ? 'Questa versione è stata creata prima che il DJ AI salvasse le versioni: non si può ripristinare'
            : 'Per ripristinare una versione serve il PC acceso', 6000);
        }
        return;
      }
      const m = t.closest('[data-menu]')?.dataset.menu;
      if (m === 'chiudi') { box.querySelectorAll('audio').forEach((a) => a.pause()); s.close(); }
      if (m === 'rinomina') { const n = await askName('Nome del mix', prog.nome || ''); document.body.classList.add('no-scroll'); if (n) { cambia((pr) => { pr.nome = n; }); dis(); } }
      if (m === 'elimina' && await confirmSheet(`Eliminare il progetto “${prog.nome}”? I remix già creati restano.`, 'Elimina')) { eliminaProgetto(prog.id); ferma(); document.body.classList.remove('s3-attivo'); location.hash = '#/remix'; }
      if (m === 'preset') {
        if (!online) { toast('Per salvare un\'impostazione serve il PC acceso'); return; }
        const n = await askName('Nome della nuova impostazione', prog.nome || '');
        document.body.classList.add('no-scroll');
        if (!n) return;
        try {
          const r = await dj.presetDaProgetto(prog, n);
          toast(`⭐ “${n}” è tra le impostazioni del DJ AI${r.canzoni > 1 ? ` (usa ${r.canzoni} canzoni: la prima dà la voce)` : ''}`, 6000);
        } catch (e) { toast('Non salvata: ' + e.message); }
      }
    });
  }

  // ---------------- Claude
  async function chiediClaude() {
    const nota = await askName('Cosa vuoi cambiare? (Claude)', '');
    document.body.classList.remove('no-scroll');
    if (!nota) return;
    if (!online) { toast('Per chiedere a Claude serve il PC acceso'); return; }
    toast('✨ Claude ci sta pensando…', 30000);
    try {
      const r = await dj.claudeProgetto(prog, nota);
      cambia((pr) => { Object.assign(pr, r.progetto, { id: pr.id }); });
      await Promise.all([...new Set(prog.blocchi.flatMap((b) => b.parti.map((p) => p.brano)))].map(dettagli));
      ridisegna();
      toast('✨ ' + (r.spiegazione || 'Fatto'), 8000);
    } catch (e) { toast('Claude non ha risposto: ' + e.message, 6000); }
  }

  // ---------------- Crea
  async function crea() {
    if (!prog.blocchi.some((b) => b.parti.some((p) => !p.muto))) { toast('Aggiungi almeno una parte'); return; }
    const primo = prog.blocchi.flatMap((b) => b.parti)[0].brano;
    try {
      const a = await dj.send({ preset: 'studio', brano: primo, progetto_dati: prog, nota: '' }, online);
      aggiungiVersione(prog);
      toast(a.via === 'pc' ? '✨ Il PC sta creando il mix: lo trovi in “I miei remix”' : 'Il PC è spento: il mix parte appena lo accendi ✓', 5000);
    } catch (e) { toast('Non sono riuscito a mandarlo: ' + e.message, 6000); }
  }

  // ---------------- cose che servono a disegnare
  const titolo = (id) => det[id]?.titolo || dj.cached.brani().find((b) => b.id === id)?.titolo || 'brano';
  const totale = () => prog.blocchi.reduce((s, b) => s + b.battute, 0);
  const EPS = 1e-6;
  const q4 = (x) => Math.round(x * 4) / 4;
  const fmtB = (x) => { const i = Math.floor(x + EPS), f = Math.round((x - i) * 4); return `${i + 1}${['', '¼', '½', '¾'][f] || ''}`; };
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const corsie = () => {
    const m = [];
    prog.blocchi.forEach((b) => b.parti.forEach((p) => { const k = p.brano + '|' + p.parte; if (!m.some((x) => x.k === k)) m.push({ k, brano: p.brano, parte: p.parte }); }));
    return m;
  };
  const diCorsia = (k) => (p) => p.brano + '|' + p.parte === k;
  // sezioni = sezioni vicine con lo stesso nome (dopo un taglio restano una sola)
  const gruppi = () => {
    const g = []; let acc = 0;
    for (const b of prog.blocchi) {
      const u = g.at(-1);
      if (u && u.nome === b.nome) { u.a += b.battute; u.ids.push(b.id); } else g.push({ nome: b.nome, da: acc, a: acc + b.battute, ids: [b.id] });
      acc += b.battute;
    }
    return g;
  };
  const tinta = (nome) => { let h = 0; for (const ch of String(nome)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const gruppoA = (x) => gruppi().find((g) => x >= g.da - EPS && x < g.a - EPS) || gruppi().at(-1);
  // dove agire: il tratto scelto; se no la sezione sotto il dito; se no tutta la canzone
  const zonaDi = (x) => { if (sel && (x == null || (x >= sel.a - EPS && x <= sel.b + EPS))) return [sel.a, sel.b]; if (x != null) { const g = gruppoA(x); if (g) return [g.da, g.a]; } return [0, totale()]; };
  const descrivi = (a, b) => { if (a <= EPS && b >= totale() - EPS) return 'tutta la canzone'; const g = gruppi().find((x) => Math.abs(x.da - a) < EPS && Math.abs(x.a - b) < EPS); return g ? `“${g.nome}”` : `battute ${fmtB(a)}–${Number.isInteger(b) ? b : fmtB(b - 0.25)}`; };

  // ---------------- tagliare le sezioni: ogni modifica a un tratto taglia le sezioni ai suoi bordi
  function dividi(pr, x) {
    let acc = 0;
    for (let i = 0; i < pr.blocchi.length; i++) {
      const b = pr.blocchi[i];
      if (x > acc + EPS && x < acc + b.battute - EPS) {
        const r = x - acc, v = b.velocita || 1, rs = r * v;       // rs = battute di materiale già suonate
        const sx = JSON.parse(JSON.stringify(b)), dx = JSON.parse(JSON.stringify(b));
        sx.battute = r; dx.battute = b.battute - r; dx.id = uid();
        sx.parti = sx.parti.filter((p) => {
          const e = Number(p.entra || 0); if (e >= rs - EPS) return false;
          if (Number(p.per) && e + Number(p.per) > rs) p.per = rs - e;
          else if (!Number(p.per) || e + Number(p.per) > rs - EPS) p.netto = true;   // continua nella sezione dopo: taglio netto al bordo
          return true;
        });
        dx.parti = dx.parti.filter((p) => {
          const e = Number(p.entra || 0), per = Number(p.per || 0), fatti = Math.max(0, rs - e);
          if (per && per - fatti <= EPS) return false;
          if (fatti > 0) { p.salta = Number(p.salta || 0) + fatti; if (per) p.per = per - fatti; delete p.entra; } else { p.entra = e - rs; if (!p.entra) delete p.entra; }
          p.id = uid();
          return true;
        });
        const fs = (sx.effetti || []).find((e) => e.tipo === 'dissolvenza'); if (fs) delete fs.uscita_battute;
        const fd = (dx.effetti || []).find((e) => e.tipo === 'dissolvenza'); if (fd) delete fd.entrata_battute;
        sx.effetti = (sx.effetti || []).filter((e) => e.tipo !== 'dissolvenza' || e.entrata_battute);
        dx.effetti = (dx.effetti || []).filter((e) => e.tipo !== 'dissolvenza' || e.uscita_battute);
        sx.suoni = (sx.suoni || []).filter((s) => s.dove !== 'fine'); dx.suoni = (dx.suoni || []).filter((s) => s.dove === 'fine');
        delete sx.transizione;
        pr.blocchi.splice(i, 1, sx, dx);
        return;
      }
      acc += b.battute;
    }
  }
  function blocchiTra(pr, a, b) {
    dividi(pr, a); dividi(pr, b);
    const out = []; let acc = 0;
    for (const x of pr.blocchi) { if (acc >= a - EPS && acc + x.battute <= b + EPS) out.push(x); acc += x.battute; }
    return out;
  }
  const conBlocchi = (a, b, fn, msg) => cambia((pr) => { const bl = blocchiTra(pr, a, b); bl.forEach((x, i) => fn(x, i, bl)); }, msg);
  const conParti = (a, b, k, fn, msg) => cambia((pr) => { for (const bl of blocchiTra(pr, a, b)) for (const p of bl.parti) if (!k || diCorsia(k)(p)) fn(p, bl); }, msg);
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const nuovoId = (bl) => { bl.id = uid(); bl.parti.forEach((p) => { p.id = uid(); }); return bl; };
  // stato di una cosa nel tratto, senza toccare il progetto
  const anteprima = (a, b) => blocchiTra(copia(prog), a, b);

  function accendiSpegni(k, a, b) {
    const bl = anteprima(a, b);
    const ci = bl.flatMap((x) => x.parti.filter(diCorsia(k)));
    const accesa = ci.some((p) => !p.muto);
    const [, parte] = k.split('|');
    if (accesa) { conParti(a, b, k, (p) => { p.muto = true; }, `🔇 ${PARTI[parte][1]} spenta in ${descrivi(a, b)}`); return; }
    const modello = prog.blocchi.flatMap((x) => x.parti).find(diCorsia(k));
    cambia((pr) => {
      for (const x of blocchiTra(pr, a, b)) {
        const qui = x.parti.filter(diCorsia(k));
        if (qui.length) qui.forEach((p) => { delete p.muto; });
        else if (modello) { const n = copia(modello); n.id = uid(); delete n.muto; delete n.entra; delete n.per; delete n.salta; x.parti.push(n); }
      }
    }, `🔈 ${PARTI[parte][1]} accesa in ${descrivi(a, b)}`);
  }
  function ripetiTratto(a, b) {
    cambia((pr) => {
      const bl = blocchiTra(pr, a, b); if (!bl.length) return;
      const i = pr.blocchi.indexOf(bl.at(-1));
      pr.blocchi.splice(i + 1, 0, ...bl.map((x) => nuovoId(copia(x))));
    }, `⟳ Ripetuto: ${descrivi(a, b)} ×2`);
  }
  function velocitaTratto(a, b, fattore, assoluta = false) {
    let nuovaFine = a;
    cambia((pr) => {
      for (const x of blocchiTra(pr, a, b)) {
        const src = x.battute * (x.velocita || 1);
        let v = assoluta ? fattore : (x.velocita || 1) / fattore;
        v = Math.max(0.5, Math.min(2, v));
        x.battute = Math.max(0.25, q4(src / v));
        x.velocita = src / x.battute;
        if (Math.abs(x.velocita - 1) < 0.01) delete x.velocita;
        nuovaFine += x.battute;
      }
    });
    if (sel && Math.abs(sel.a - a) < EPS) sel.b = nuovaFine;
    const v = prog.blocchi.find((x) => true) && anteprima(a, nuovaFine)[0]?.velocita || 1;
    toast(v < 0.99 ? `🐢 Più lento (×${v.toFixed(2)})` : v > 1.01 ? `🐇 Più veloce (×${v.toFixed(2)})` : 'Velocità normale', 1400);
    ridisegna();
  }
  function volumeTratto(a, b, k, f) {
    if (k) conParti(a, b, k, (p) => { p.volume = Math.max(0, Math.min(2, Math.round((p.volume ?? 1) * f * 100) / 100)); });
    else conBlocchi(a, b, (x) => { x.volume = Math.max(0, Math.min(2, Math.round((x.volume ?? 1) * f * 100) / 100)); });
  }

  // ---------------- onde: si calcolano dai pezzi già scaricati
  const picchi = new Map();
  function picchiDi(p) {
    const f = finestra(p); if (!f) return null;
    const k = `${p.brano}|${p.parte}|${f.da.toFixed(2)}|${f.a.toFixed(2)}`;
    if (picchi.has(k)) return picchi.get(k);
    picchi.set(k, null);
    // l'onda già vista resta sul telefono: così il mare si vede anche col PC spento
    try {
      const s = localStorage.getItem('sp_s3_onda_' + k);
      if (s) { const b = atob(s), out = new Float32Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i) / 255; const v = { f, out }; picchi.set(k, v); ver++; return v; }
    } catch { /* niente copia */ }
    if (online || buffer.has(k)) carica(p.brano, p.parte, f).then((buf) => {
      const d = buf.getChannelData(0), passo = Math.max(1, Math.round(buf.sampleRate / 50));
      const out = new Float32Array(Math.ceil(d.length / passo));
      for (let i = 0; i < out.length; i++) { let m = 0; const fine = Math.min(d.length, (i + 1) * passo); for (let j = i * passo; j < fine; j += 4) { const x = Math.abs(d[j]); if (x > m) m = x; } out[i] = m; }
      try { let b = ''; for (let i = 0; i < out.length; i++) b += String.fromCharCode(Math.min(255, Math.round(out[i] * 255))); localStorage.setItem('sp_s3_onda_' + k, btoa(b)); } catch { /* telefono pieno: pazienza */ }
      picchi.set(k, { f, out }); ver++;
      disegnaPresto();
    }).catch(() => {});
    return null;
  }
  // istante del brano originale che si sente alla battuta X (dentro la sezione bl che inizia a S)
  function tempoOriginale(bl, S, p, X) {
    const d = det[p.brano], pz = pezzoDi(p); if (!d || !pz) return null;
    const { bpm, bat } = tempo(); const r = rapporto(d.bpm, bpm); const v = bl.velocita || 1;
    const tb = d.primo_tempo + pz.inizio * d.battuta, lung = pz.battute * d.battuta / r;
    const ns = bl.battute * v, e = Number(p.entra || 0), fin = Math.min(ns, e + (Number(p.per) || ns - e));
    const t = (X - S) * bat * v;
    if (t < e * bat || t >= fin * bat) return null;
    let rel = t - e * bat - Number(p.sposta || 0) * bat / 4 + Number(p.salta || 0) * bat - (pz.da - tb) / r;
    if (p.ripeti === false) { if (rel < 0 || rel > (pz.a - pz.da) / r) return null; } else rel = ((rel % lung) + lung) % lung;
    const to = pz.da + rel * r;
    return to > pz.a + 0.05 ? null : to;
  }
  // tutte le battute del mix in cui si sente l'istante "to" del brano
  function posizioni(bl, S, p, to) {
    const d = det[p.brano], pz = pezzoDi(p); if (!d || !pz || to < pz.da - 0.05 || to > pz.a + 0.1) return [];
    const { bpm, bat } = tempo(); const r = rapporto(d.bpm, bpm); const v = bl.velocita || 1;
    const lung = pz.battute * d.battuta / r;
    const ns = bl.battute * v, e = Number(p.entra || 0), fin = Math.min(ns, e + (Number(p.per) || ns - e));
    const out = [];
    for (let k = 0; k < 64; k++) {
      const base = k * lung - Number(p.salta || 0) * bat;
      if (base >= (fin - e) * bat) break;
      if (k && p.ripeti === false) break;
      const t = e * bat + base + Number(p.sposta || 0) * bat / 4 + (to - pz.da) / r + (pz.da - d.primo_tempo - pz.inizio * d.battuta) / r;
      if (t >= e * bat - 0.01 && t < fin * bat) out.push(S + t / v / bat);
    }
    return out;
  }
  // quanto è forte ogni parte, in memoria: 16 campioni per battuta, calcolati la prima volta che servono
  // (così scorrere e scegliere non ricalcola tutto a ogni movimento del dito)
  const RIS = 16; let ampVer = -1; const ampMem = new Map();
  function ampiezzaC(k, x0, x1) {
    if (ampVer !== ver) { ampMem.clear(); ampVer = ver; }
    const n = Math.ceil(totale() * RIS) + 1;
    let a = ampMem.get(k); if (!a || a.length !== n) { a = new Float32Array(n).fill(-1); ampMem.set(k, a); }
    let m = 0;
    const i0 = Math.max(0, Math.floor(x0 * RIS + 1e-6)), i1 = Math.min(n - 1, Math.max(i0, Math.ceil(x1 * RIS - 1e-6) - 1));
    for (let i = i0; i <= i1; i++) { if (a[i] < 0) a[i] = ampiezza(k, i / RIS, (i + 1) / RIS); if (a[i] > m) m = a[i]; }
    return m;
  }
  function ampiezza(k, x0, x1) {        // quanto è forte la parte k tra le battute x0 e x1 (0..1)
    let acc = 0, m = 0;
    for (const bl of prog.blocchi) {
      const S = acc; acc += bl.battute;
      if (acc <= x0 || S >= x1) continue;
      for (const p of bl.parti) {
        if (!diCorsia(k)(p) || p.muto) continue;
        const pk = picchiDi(p);
        const xm = Math.max(S, Math.min(acc - EPS, (x0 + x1) / 2));
        const to0 = tempoOriginale(bl, S, p, Math.max(S, x0)), to1 = tempoOriginale(bl, S, p, Math.min(acc - EPS, x1));
        const tm = tempoOriginale(bl, S, p, xm);
        if (tm == null && to0 == null) continue;
        if (!pk) { m = Math.max(m, 0.25); continue; }
        const a0 = to0 ?? tm, a1 = (to1 != null && to1 > a0) ? to1 : a0 + 0.05;
        const i0 = Math.max(0, Math.floor((a0 - pk.f.da) * 50)), i1 = Math.min(pk.out.length, Math.ceil((Math.min(a1, a0 + 2) - pk.f.da) * 50) + 1);
        let mm = 0, n = 0; for (let i = i0; i < i1; i++) { mm += pk.out[i]; n++; }
        mm = n ? mm / n : 0;
        m = Math.max(m, Math.min(1, mm * 1.7 * Math.sqrt((p.volume ?? 1) * (bl.volume ?? 1))));
      }
    }
    return m;
  }

  // ---------------- dettaglio: parole (voce) e colpi (strumenti) di una parte
  function chiedi(p) {
    const pz = pezzoDi(p); if (!pz) return null;
    const k = `${p.brano}|${p.parte}|${pz.da.toFixed(2)}|${pz.a.toFixed(2)}`;
    if (analisi.has(k)) return analisi.get(k);
    analisi.set(k, null);
    if (online) dj.analisiPezzo(p.brano, p.parte, pz.da, pz.a).then((a) => { analisi.set(k, a); disegnaPresto(); }).catch(() => {});
    return null;
  }
  function eventiCorsia(k) {
    const out = []; let acc = 0;
    for (const bl of prog.blocchi) {
      const S = acc; acc += bl.battute;
      for (const p of bl.parti) {
        if (!diCorsia(k)(p)) continue;
        const pz = pezzoDi(p); if (!pz) continue;
        const an = chiedi(p);
        let evs = p.parte === 'vocals'
          ? (det[p.brano]?.parole || []).filter((w) => w.da >= pz.da - 0.12 && w.a <= pz.a + 0.25).map((w) => ({ tipo: 'parola', i: w.i, p: w.p, da: w.da, a: w.a }))
          : (an?.colpi || []).map((c) => ({ tipo: 'colpo', da: c.da, a: c.a, forza: c.forza }));
        // le note (voce e basso): ognuna si può sentire da sola e spostare su/giù
        if (p.parte === 'vocals' || p.parte === 'bass') evs = evs.concat((an?.note || []).map((n) => ({ tipo: 'nota', da: n.da, a: n.a, midi: n.midi })));
        const { bpm, bat } = tempo(); const r = rapporto(det[p.brano].bpm, bpm); const v = bl.velocita || 1;
        for (const ev of evs) {
          const m = listaMod(p, ev.tipo)?.find((x) => (ev.tipo === 'parola' ? x.i === ev.i : Math.abs(x.da - ev.da) < 0.002));
          const sigla = ev.tipo === 'parola' ? 'w' + ev.i : (ev.tipo === 'nota' ? 'n' : 'c') + ev.da.toFixed(3);
          for (const x0 of posizioni(bl, S, p, ev.da)) {
            const x1 = Math.min(acc, x0 + (ev.a - ev.da) / r / v / bat);
            if (x0 < acc) out.push({ chiave: `${p.id}|${sigla}`, pid: p.id, ev, x0, x1, m: m || {}, nota: ev.tipo === 'nota', midi: ev.midi });
          }
        }
      }
    }
    return out;
  }
  const CAMPO = { parola: 'parole', nota: 'note', colpo: 'colpi' };
  const listaMod = (p, tipo) => p[CAMPO[tipo]];
  const NOMI = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const nomeNota = (m) => `${NOMI[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
  const altezza = (e) => e.midi + Number(e.m.semitoni || 0);          // la nota come suona adesso
  function modEvento(pr, chiave, ev, fn) {
    const pid = chiave.split('|')[0];
    for (const bl of pr.blocchi) {
      const p = bl.parti.find((x) => x.id === pid); if (!p) continue;
      const parola = ev.tipo === 'parola', campo = CAMPO[ev.tipo] || 'colpi';
      const lista = (p[campo] = p[campo] || []);
      let m = lista.find((x) => (parola ? x.i === ev.i : Math.abs(x.da - ev.da) < 0.002));
      if (!m) { m = parola ? { i: ev.i, p: ev.p, da: ev.da, a: ev.a } : ev.tipo === 'nota' ? { da: ev.da, a: ev.a, midi: ev.midi } : { da: ev.da, a: ev.a }; lista.push(m); }
      fn(m);
      const vuoto = (x) => !Object.keys(x).some((kk) => !['i', 'p', 'da', 'a', 'midi'].includes(kk) && x[kk] !== undefined && x[kk] !== false && !(kk === 'volume' && x[kk] === 1) && !(kk === 'velocita' && x[kk] === 1) && !(kk === 'semitoni' && !Number(x[kk])) && !(Array.isArray(x[kk]) && !x[kk].length));
      p[campo] = p[campo].filter((x) => !vuoto(x));
    }
  }
  // su quali parole/colpi agire: quelli scelti, se no quello sotto il dito
  const eventiScelti = (sotto) => { const tutti = eventiCorsia(fuoco); const s = tutti.filter((e) => selN.has(e.chiave)); return s.length ? s : sotto ? [sotto] : []; };
  const unici = (evs) => { const v = new Map(); evs.forEach((e) => v.set(e.chiave, e)); return [...v.values()]; };
  const conEventi = (evs, fn, msg) => cambia((pr) => unici(evs).forEach((e) => modEvento(pr, e.chiave, e.ev, fn)), msg);

  // ---------------- disegno
  let L = null;                                            // misure della tela
  let presto = 0;
  const disegnaPresto = () => { if (!presto) presto = requestAnimationFrame(() => { presto = 0; disegna(); }); };
  function ridisegna() {
    if (!stillHere()) return;
    if (!document.getElementById('s3')) struttura();
    disegnaTop(); disegnaStato(); disegnaStrumento(); disegnaBarra();
    disegna();
  }
  function struttura() {
    app.innerHTML = `<div class="s3" id="s3">
      <header class="s3-top" id="s3-top"></header>
      <div class="s3-area" id="s3-area"><canvas id="s3-c"></canvas><canvas id="s3-lente" class="s3-lente" width="300" height="140" hidden></canvas><div class="s3-bolla" id="s3-bolla" hidden></div></div>
      <div class="s3-stato" id="s3-stato"></div>
      <section class="s3-strumento" id="s3-strumento" hidden></section>
      <nav class="s3-barra" id="s3-barra"></nav>
    </div>`;
    gesti();
    new ResizeObserver(() => disegna()).observe(document.getElementById('s3-area'));
  }
  function disegnaTop() {
    document.getElementById('s3-top').innerHTML = `
      <button class="s3-ic" data-azione="esci" aria-label="Indietro">←</button>
      <button class="s3-nome" data-azione="menu">${esc(prog.nome || 'Mix')}<small>${mmss(totale() * tempo().bat)} · ♩ ${Math.round(tempo().bpm)} · ⋯</small></button>
      <button class="s3-ic" data-azione="annulla" ${pos <= 0 ? 'disabled' : ''} aria-label="Annulla">↶</button>
      <button class="s3-ic" data-azione="rifai" ${pos >= storia.length - 1 ? 'disabled' : ''} aria-label="Rifai">↷</button>
      <button class="s3-ic" data-azione="cassetto" aria-label="Aggiungi canzone o parte">＋</button>
      <button class="s3-ic st-claude" data-azione="claude" aria-label="Chiedi a Claude">✨</button>
      <button class="st-crea" data-azione="crea">Crea</button>`;
  }
  function disegnaStato() {
    const el = document.getElementById('s3-stato');
    const [a, b] = sel ? [sel.a, sel.b] : [0, totale()];
    const parte = corsiaSel ? `${PARTI[corsiaSel.split('|')[1]][0]} ${PARTI[corsiaSel.split('|')[1]][1]} di “${esc(titolo(corsiaSel.split('|')[0]))}”` : 'tutte le parti';
    let t = sel ? `<b>${descrivi(a, b)}</b> · ${parte}${corsiaSel ? ' · ▶ solo questa' : ''}` : `<span class="muted">Scorri sul righello per muoverti nella canzone · trascina sulla canzone per scegliere un pezzo</span>`;
    const conNote = fuoco && /\|(vocals|bass)$/.test(fuoco);
    if (fuoco) t = `<b>🔍 ${PARTI[fuoco.split('|')[1]][1]}</b>${selN.size ? ` · <b>${selN.size} ${selN.size > 1 ? 'scelti' : 'scelto'}</b> · ▶ ${selN.size > 1 ? 'solo quelli' : 'solo quello'}` : conNote ? ' · tocca una nota per sentirla, trascinala su o giù per cambiarla' : ' · tocca una parola o un colpo per sentirlo'}`;
    el.innerHTML = `<span class="s3-stato-t">${t}</span>${fuoco ? '<button class="s3-x" data-azione="zoom-meno" aria-label="Rimpicciolisci">－</button><button class="s3-x" data-azione="zoom-piu" aria-label="Ingrandisci">＋</button><button class="chip" data-azione="esci-fuoco">Esci</button>' : ''}${sel || corsiaSel || selN.size ? '<button class="s3-x" data-azione="desel" aria-label="Togli la scelta">✕</button>' : ''}`;
  }
  function disegnaBarra() {
    const ic = [['effetti', '🎛️', 'Effetti'], ['volume', '🔊', 'Volume'], ['taglia', '✂️', 'Taglia'], ['play', '', ''], ['testo', '💬', 'Testo'], ['suoni', '💥', 'Suoni'], ['tempo', '♩', 'Tempo']];
    document.getElementById('s3-barra').innerHTML = ic.map(([k, i, n]) => k === 'play'
      ? `<button class="play s3-play" id="st-play" data-azione="play" aria-label="Ascolta">${staSuonando() ? '⏸' : '▶'}</button>`
      : `<button class="s3-tasto ${strumento === k ? 'on' : ''}" data-strumento="${k}"><span>${i}</span><small>${n}</small></button>`).join('')
      + '<span id="st-tempo" class="s3-tempo">' + mmss(testina * tempo().bat) + '</span>';
  }

  // Il mix è un mare: ogni parte è uno strato d'acqua colorato (basso in fondo, voce in cresta),
  // lo spessore è quanto si sente. La superficie è l'onda di tutta la canzone. Il mare si muove piano,
  // e mentre suona un'onda lunga accompagna la testina. Il righello (sezioni e battute) è in basso.
  const ORDINE = { bass: 0, drums: 1, other: 2, mix: 3, vocals: 4 };
  const fermo = matchMedia('(prefers-reduced-motion: reduce)');
  function misure() {
    const area = document.getElementById('s3-area'); const cv = document.getElementById('s3-c');
    const W = area.clientWidth, H = area.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);   // 2 pixel per punto bastano: un terzo del lavoro sull'iPhone
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    const lanes = corsie().sort((a, b) => (ORDINE[a.parte] ?? 3) - (ORDINE[b.parte] ?? 3));
    const RH = 68, RY = H - RH;                                   // righello in basso
    const fz = fuoco && lanes.find((l) => l.k === fuoco);
    const MT = 8, MB = fz ? Math.round(MT + Math.max(70, RY * 0.32)) : RY - 2;
    const righe = fz ? [{ ...fz, y: MB + 10, h: Math.max(60, RY - MB - 16) }] : [];
    const X0 = 10, PW = W - 20, tot = Math.max(1, totale());
    if (vista) { const sp = Math.min(tot, vista.b - vista.a); vista.a = Math.max(0, Math.min(tot - sp, vista.a)); vista.b = vista.a + sp; }
    const va = vista ? vista.a : 0, vb = vista ? vista.b : tot, sp = vb - va;
    L = { W, H, dpr, RH, RY, MT, MB, lanes, righe, X0, PW, tot, va, vb, sp, xDi: (bar) => X0 + ((bar - va) / sp) * PW, barDi: (x) => Math.max(va, Math.min(vb, va + ((x - X0) / PW) * sp)), cv };
    return L;
  }
  // colore di uno strato: la parte dà il colore, la canzone lo sposta un po' (due voci = due rosa diversi)
  const tintaDi = (l) => { const b = [...new Set(corsie().map((x) => x.brano))].indexOf(l.brano); const sp = b > 0 ? (b % 2 ? -1 : 1) * Math.ceil(b / 2) * 22 : 0; return ((COLORI[l.parte] ?? 0) + sp + 360) % 360; };
  const liscia = (a) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let d = -2; d <= 2; d++) { const j = i + d; if (j < 0 || j >= a.length) continue; const w = 3 - Math.abs(d); s += a[j] * w; n += w; } o[i] = a[i] ? s / n : 0; } return o; };
  let statico = null, mare = null, tMare = 0, ultimoFrame = 0;
  function disegna() {
    if (!document.getElementById('s3-c')) return;
    const { W, H, dpr, RY, MT, MB, lanes, righe, X0, PW, tot, xDi, cv, va, sp } = misure();
    const barPx = (px) => va + (px / PW) * sp;
    statico = statico || document.createElement('canvas');
    if (statico.width !== cv.width || statico.height !== cv.height) { statico.width = cv.width; statico.height = cv.height; }
    const g = statico.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const scuro = matchMedia('(prefers-color-scheme: dark)').matches;
    const testo = scuro ? '#f3efe8' : '#2a2520', tenue = scuro ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.05)';
    // cielo: ogni sezione ha la sua luce, con una riga sottile dove cambia
    for (const gr of gruppi()) {
      const x0 = xDi(gr.da), x1 = xDi(gr.a), h = tinta(gr.nome);
      const sf = g.createLinearGradient(0, MT, 0, MB);
      sf.addColorStop(0, `hsla(${h} 60% 60% / 0)`); sf.addColorStop(1, `hsla(${h} 60% 60% / ${scuro ? 0.16 : 0.12})`);
      g.fillStyle = sf; g.fillRect(x0, MT, x1 - x0, MB - MT);
      g.fillStyle = scuro ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.08)'; g.fillRect(x0, MT, 1, MB - MT);
    }
    // righello in basso: sezioni grandi e battute
    g.fillStyle = scuro ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.035)'; g.fillRect(0, RY, W, H - RY);
    for (const gr of gruppi()) {
      const x0 = xDi(gr.da), x1 = xDi(gr.a), h = tinta(gr.nome);
      g.fillStyle = `hsl(${h} 65% ${scuro ? 32 : 82}%)`; arrot(g, x0 + 1.5, RY + 6, x1 - x0 - 3, 28, 9); g.fill();
      g.fillStyle = testo; g.font = '700 13px system-ui'; g.textBaseline = 'middle';
      g.save(); g.beginPath(); g.rect(x0 + 3, RY, x1 - x0 - 6, 40); g.clip(); g.fillText(gr.nome, Math.max(x0, X0) + 9, RY + 20.5); g.restore();
    }
    const passoT = sp > 96 ? 16 : sp > 48 ? 8 : sp > 24 ? 4 : sp > 10 ? 2 : 1;
    if (sp <= 24) { g.fillStyle = scuro ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.2)'; for (let q = Math.ceil(va * 4); q <= (va + sp) * 4; q++) if (q % 4) g.fillRect(xDi(q / 4), RY + 41, 1, 3); }   // battiti
    if (sp <= 3) { g.fillStyle = scuro ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.14)'; for (let q = Math.ceil(va * 8); q <= (va + sp) * 8; q++) if (q % 2) g.fillRect(xDi(q / 8), RY + 42, 1, 2); }   // ottavi
    if (sp <= 4) { g.fillStyle = scuro ? '#8d867b' : '#a39a8e'; g.font = '10px system-ui'; g.textBaseline = 'alphabetic'; for (let q = Math.ceil(va * 4); q <= (va + sp) * 4; q++) if (q % 4) g.fillText(`${Math.floor(q / 4) + 1}.${(q % 4) + 1}`, xDi(q / 4) + 2, RY + 50); }   // battiti numerati
    g.fillStyle = scuro ? '#a8a093' : '#8a8074';
    for (let b = Math.ceil(va); b <= va + sp && sp <= 48; b++) g.fillRect(xDi(b), RY + 39, 1, 5);   // battute
    g.fillStyle = scuro ? '#a8a093' : '#8a8074'; g.font = '11px system-ui'; g.textBaseline = 'alphabetic';
    for (let b = Math.ceil(va / passoT) * passoT; b <= va + sp; b += passoT) { const x = xDi(b); g.fillRect(x, RY + 38, 1, 7); if (b < tot) g.fillText(String(b + 1), x + 3, RY + 50); }
    // tutta la canzone in piccolo, in fondo al righello: il tratto chiaro è quello che vedi
    { const y = RY + 58, h = 6, x = (b) => X0 + (b / tot) * PW;
      for (const gr of gruppi()) { g.fillStyle = `hsl(${tinta(gr.nome)} 55% ${scuro ? 35 : 75}%)`; g.fillRect(x(gr.da), y, Math.max(1, x(gr.a) - x(gr.da) - 1), h); }
      g.fillStyle = scuro ? 'rgba(255,255,255,.9)' : 'rgba(40,30,20,.75)'; arrot(g, x(va) - 1, y - 2, Math.max(6, x(va + sp) - x(va) + 2), h + 4, 4); g.lineWidth = 2; g.strokeStyle = g.fillStyle; g.stroke(); g.lineWidth = 1;
      if (sel) { g.fillStyle = '#f0a24a'; g.fillRect(x(sel.a), y, Math.max(2, x(sel.b) - x(sel.a)), h); } }
    g.save(); g.beginPath(); g.rect(X0, 0, PW, RY); g.clip();
    // velocità diverse: un segno in cielo
    { let acc = 0; for (const bl of prog.blocchi) { if (bl.velocita && Math.abs(bl.velocita - 1) > 0.01) { g.fillStyle = testo; g.font = '700 12px system-ui'; g.fillText(bl.velocita < 1 ? '🐢' : '🐇', xDi(acc) + 4, MT + 14); } acc += bl.battute; } }
    // il mare: quanto si sente ogni parte, colonna per colonna
    const COL = 3, nC = Math.ceil(PW / COL) + 1;
    const amp = lanes.map((l) => { const a = new Float32Array(nC); for (let c = 0; c < nC; c++) a[c] = ampiezzaC(l.k, barPx(c * COL), barPx(c * COL + COL)); return liscia(a); });
    const muto = lanes.map((l) => {
      const m = new Uint8Array(nC); let acc = 0;
      for (const bl of prog.blocchi) {
        const S = acc; acc += bl.battute; const ps = bl.parti.filter(diCorsia(l.k));
        if (ps.length && ps.every((p) => p.muto)) for (let c = Math.max(0, Math.floor((xDi(S) - X0) / COL)); c < Math.min(nC, Math.ceil((xDi(acc) - X0) / COL)); c++) m[c] = 1;
      }
      return m;
    });
    const alto = (MB - MT) * 0.8, loud = new Float32Array(nC);
    const th = lanes.map(() => new Float32Array(nC));
    for (let c = 0; c < nC; c++) {
      let s = 0; for (let i = 0; i < lanes.length; i++) s += amp[i][c];
      loud[c] = Math.min(1, s);
      const tot2 = alto * (1 - Math.exp(-1.5 * s));                 // più parti insieme = mare più alto, ma senza uscire
      for (let i = 0; i < lanes.length; i++) th[i][c] = amp[i][c] ? Math.max(3, s ? tot2 * amp[i][c] / s : 0) : 0;
    }
    // dove mettere il nome di ogni strato: nel punto più largo
    const etich = lanes.map((l, i) => { let mc = -1, mv = 0; for (let c = 2; c < nC - 2; c++) if (th[i][c] > mv) { mv = th[i][c]; mc = c; } return mv >= 17 ? mc : -1; });
    mare = { COL, nC, th, muto, loud, etich, scuro, cime: [], basi: [] };
    // dettaglio di una parte (tieni premuto): la sua corsia grande sotto il mare
    for (const r of righe) {
      const [ico] = PARTI[r.parte] || ['•'];
      const hue = COLORI[r.parte] ?? 0;
      g.fillStyle = tenue; arrot(g, X0, r.y, PW, r.h, 10); g.fill();
      const metà = r.y + r.h / 2 - 8, ampR = r.h / 2 - 14, hueR = tintaDi(r);
      { // onda morbida, specchiata: sopra la cresta, sotto il riflesso
        const a = new Float32Array(nC); for (let c = 0; c < nC; c++) a[c] = ampiezzaC(r.k, barPx(c * COL), barPx(c * COL + COL));
        const b = liscia(a), su = [], giu = [];
        for (let c = 0; c < nC; c++) { const h = b[c] ? Math.max(1.5, b[c] * ampR) : 0.5; su.push(metà - h); giu.push(metà + h * 0.8); }
        g.beginPath(); g.moveTo(X0, su[0]);
        for (let c = 0; c < nC - 1; c++) g.quadraticCurveTo(X0 + c * COL, su[c], X0 + (c + 0.5) * COL, (su[c] + su[c + 1]) / 2);
        g.lineTo(X0 + (nC - 1) * COL, giu[nC - 1]);
        for (let c = nC - 1; c > 0; c--) g.quadraticCurveTo(X0 + c * COL, giu[c], X0 + (c - 0.5) * COL, (giu[c] + giu[c - 1]) / 2);
        g.closePath();
        const gr = g.createLinearGradient(0, metà - ampR, 0, metà + ampR);
        gr.addColorStop(0, `hsla(${hueR} 85% ${scuro ? 72 : 68}% / .95)`); gr.addColorStop(0.5, `hsla(${hueR + 10} 75% ${scuro ? 48 : 52}% / .95)`); gr.addColorStop(1, `hsla(${hueR + 20} 70% ${scuro ? 30 : 75}% / .5)`);
        g.fillStyle = gr; g.fill();
        g.beginPath(); g.moveTo(X0, su[0]); for (let c = 0; c < nC - 1; c++) g.quadraticCurveTo(X0 + c * COL, su[c], X0 + (c + 0.5) * COL, (su[c] + su[c + 1]) / 2);
        g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.6; g.stroke(); g.lineWidth = 1;
      }
      const evs = eventiCorsia(r.k);
      // le note: in alto, più su = più acuta (come un pianoforte messo di lato)
      const note = evs.filter((e) => e.nota);
      L.note = []; L.zonaNote = null;
      if (note.length) {
        const ora = (e) => altezza(e) + (provaNota?.chiavi.has(e.chiave) ? provaNota.d : 0);
        const vis = note.filter((n) => n.x1 > va && n.x0 < va + sp), pool = vis.length ? vis : note;
        let mi = Math.min(...pool.map(ora), ...pool.map((n) => n.midi)), ma = Math.max(...pool.map(ora), ...pool.map((n) => n.midi));
        if (ma - mi < 12) { const c = (mi + ma) / 2; mi = Math.floor(c - 6); ma = mi + 12; }
        const nt = r.y + 30, nb = r.y + r.h * 0.6, yDi = (m) => nb - ((m - mi) / (ma - mi)) * (nb - nt);
        const bh = Math.max(9, Math.min(16, ((nb - nt) / (ma - mi)) * 1.6));
        L.zonaNote = { y0: nt - bh, y1: nb + bh };
        g.font = '700 10px system-ui'; g.textBaseline = 'middle';
        for (const n of vis) {
          const x0 = xDi(n.x0), x1 = Math.max(x0 + 4, xDi(n.x1) - 1), y = yDi(ora(n)), scelto = selN.has(n.chiave);
          const spost = ora(n) !== n.midi;
          if (spost) { g.setLineDash([3, 3]); g.strokeStyle = scuro ? 'rgba(255,255,255,.45)' : 'rgba(0,0,0,.35)'; arrot(g, x0, yDi(n.midi) - bh / 2, x1 - x0, bh, 4); g.stroke(); g.setLineDash([]); }
          g.fillStyle = n.m.muto ? (scuro ? 'rgba(255,255,255,.15)' : 'rgba(0,0,0,.12)') : scelto ? '#f0a24a' : `hsl(${hueR} 80% ${scuro ? 70 : 38}%)`;
          arrot(g, x0, y - bh / 2, x1 - x0, bh, 4); g.strokeStyle = scuro ? 'rgba(20,18,16,.75)' : 'rgba(255,255,255,.85)'; g.lineWidth = 2.5; g.stroke(); g.lineWidth = 1; g.fill();
          if (spost || (n.m.volume != null && n.m.volume !== 1) || (n.m.effetti || []).length) { g.strokeStyle = scelto ? '#b36b12' : '#f0a24a'; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; }
          if (x1 - x0 > 30 && bh >= 11) { g.fillStyle = scelto || scuro ? '#2a2520' : '#fff'; g.fillText(nomeNota(ora(n)), x0 + 4, y + 0.5); }
          L.note.push({ e: n, x0, x1, y });
        }
      }
      g.font = '600 11px system-ui'; g.textBaseline = 'middle';
      for (const e of evs.filter((x) => !x.nota)) {
        const x0 = xDi(e.x0), x1 = Math.max(x0 + 3, xDi(e.x1));
        const scelto = selN.has(e.chiave), mod = e.m.ripeti > 1 || (e.m.volume != null && e.m.volume !== 1) || e.m.tono || (e.m.effetti || []).length || e.m.velocita;
        const yb = e.ev.tipo === 'parola' ? r.y + r.h - 24 : r.y + r.h - 16;
        g.fillStyle = e.m.muto ? (scuro ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.08)') : scelto ? '#f0a24a' : `hsl(${hue} 70% ${scuro ? 40 : 88}%)`;
        arrot(g, x0, yb, x1 - x0 - 1, e.ev.tipo === 'parola' ? 20 : 12, 5); g.fill();
        if (mod || scelto) { g.strokeStyle = scelto ? '#b36b12' : '#f0a24a'; g.lineWidth = 2; g.stroke(); g.lineWidth = 1; }
        if (e.ev.tipo === 'parola' && x1 - x0 > 16) { g.save(); g.beginPath(); g.rect(x0, yb, x1 - x0, 20); g.clip(); g.fillStyle = e.m.muto ? '#999' : testo; g.fillText(e.ev.p + (e.m.ripeti > 1 ? ` ×${e.m.ripeti}` : ''), x0 + 3, yb + 10); g.restore(); }
      }
      if (!evs.length) { g.fillStyle = testo; g.font = '12px system-ui'; g.fillText(online ? 'Cerco parole e colpi…' : 'Serve il PC acceso per vedere i dettagli', X0 + 10, r.y + 30); }
      const et = `${ico} ${PARTI[r.parte]?.[1] || r.parte} · ${titolo(r.brano).slice(0, 18)} · da vicino`;
      const lw = Math.min(PW - 4, g.measureText(et).width + 12);
      g.fillStyle = scuro ? 'rgba(30,27,24,.75)' : 'rgba(255,255,255,.8)'; arrot(g, X0 + 2, r.y + 3, lw, 18, 7); g.fill();
      g.fillStyle = testo; g.fillText(et, X0 + 8, r.y + 12.5);
    }
    g.restore();
    mare.fisso = !staSuonando();
    if (mare.fisso && lanes.length) disegnaMare(g, tMare, false);      // da fermo il mare sta nello sfondo: niente lavoro a ogni fotogramma
    if (!lanes.length) { g.fillStyle = testo; g.font = '14px system-ui'; g.textBaseline = 'middle'; g.fillText('Tocca ＋ in alto per aggiungere una canzone o una parte', X0 + 6, (MT + MB) / 2); }
    disegnaTestina(true);
  }
  // disegna il mare al tempo t (secondi): strati dal fondo alla cresta, con increspature che scorrono
  function disegnaMare(g, t, suona) {
    const { X0, PW, MB, RY, lanes, xDi } = L; const { COL, nC, th, muto, loud, etich, scuro } = mare;
    const xt = xDi(Math.min(testina, L.tot));
    const forza = suona ? 1 : 0.45;
    let base = new Float32Array(nC).fill(MB);
    mare.cime = []; mare.basi = [];
    g.save(); g.beginPath(); g.rect(X0, 0, PW, RY); g.clip();
    const curva = (ys, dx) => {                                  // linea morbida tra i punti (curve, non scalini)
      if (dx > 0) { g.lineTo(X0, ys[0]); for (let c = 0; c < nC - 1; c++) g.quadraticCurveTo(X0 + c * COL, ys[c], X0 + (c + 0.5) * COL, (ys[c] + ys[c + 1]) / 2); g.lineTo(X0 + (nC - 1) * COL, ys[nC - 1]); }
      else { g.lineTo(X0 + (nC - 1) * COL, ys[nC - 1]); for (let c = nC - 1; c > 0; c--) g.quadraticCurveTo(X0 + c * COL, ys[c], X0 + (c - 0.5) * COL, (ys[c] + ys[c - 1]) / 2); g.lineTo(X0, ys[0]); }
    };
    for (let i = 0; i < lanes.length; i++) {
      const l = lanes[i], hue = tintaDi(l), quota = (i + 1) / lanes.length;
      const top = new Float32Array(nC);
      for (let c = 0; c < nC; c++) {
        let h = th[i][c] || (muto[i][c] ? 6 : 0);
        if (h > 0) {
          const x = X0 + c * COL, ld = loud[c];
          h += forza * (Math.sin(x * 0.045 - t * 1.9 + i * 1.3) * 0.6 + Math.sin(x * 0.12 + t * 2.7 + i * 0.7) * 0.4) * (1 + 3.2 * ld) * (0.4 + 0.6 * quota);
          if (suona) { const d = (x - xt) / 28; h += 16 * ld * Math.exp(-d * d) * quota; }
          h = Math.max(1, h);
        }
        top[c] = base[c] - h;
      }
      g.beginPath(); g.moveTo(X0, base[0]); curva(top, 1); curva(base, -1); g.closePath();
      let cima = MB; for (let c = 0; c < nC; c++) if (top[c] < cima) cima = top[c];
      const gr = g.createLinearGradient(0, cima, 0, MB);
      gr.addColorStop(0, `hsla(${hue} 90% ${scuro ? 74 : 72}% / .93)`);
      gr.addColorStop(0.35, `hsla(${hue + 8} 78% ${scuro ? 55 : 58}% / .9)`);
      gr.addColorStop(1, `hsla(${hue + 22} 72% ${scuro ? 20 : 30}% / .95)`);
      g.fillStyle = gr; g.fill();
      // dentro l'acqua: increspature chiare che seguono la cresta e scorrono
      g.save(); g.clip();
      g.strokeStyle = scuro ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.28)'; g.lineWidth = 1.2;
      for (let k = 1; k <= 2; k++) {
        const off = k * 10, ys = new Float32Array(nC);
        for (let c = 0; c < nC; c++) ys[c] = top[c] + off + Math.sin((X0 + c * COL) * 0.07 - t * (1.1 + k * 0.4) + k * 2 + i) * (1.5 + k);
        g.beginPath(); g.moveTo(X0, ys[0]); curva(ys, 1); g.stroke();
      }
      g.restore();
      // cresta schiumosa di ogni strato
      g.beginPath(); g.moveTo(X0, top[0]); curva(top, 1);
      g.strokeStyle = scuro ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.7)'; g.lineWidth = 1.3; g.stroke(); g.lineWidth = 1;
      if (muto[i].some((x) => x)) {                              // parte spenta: acqua grigia e ferma
        g.save(); g.clip(); g.fillStyle = scuro ? 'rgba(60,60,60,.85)' : 'rgba(190,190,190,.9)';
        let c0 = -1; for (let c = 0; c <= nC; c++) { const on = c < nC && muto[i][c] && !th[i][c]; if (on && c0 < 0) c0 = c; if (!on && c0 >= 0) { g.fillRect(X0 + c0 * COL - 1, 0, (c - c0) * COL + 2, MB); c0 = -1; } }
        g.restore();
      }
      if (corsiaSel === l.k) { g.strokeStyle = '#f0a24a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(X0, base[0]); curva(top, 1); curva(base, -1); g.closePath(); g.stroke(); g.lineWidth = 1; }
      mare.cime.push(top); mare.basi.push(base);
      base = top;
    }
    // schiuma sulla cresta
    if (lanes.length) {
      g.beginPath(); g.moveTo(X0, base[0]); curva(base, 1);
      g.strokeStyle = scuro ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.95)'; g.lineWidth = 2; g.stroke();
      g.strokeStyle = scuro ? 'rgba(255,255,255,0)' : 'rgba(40,70,100,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X0, base[0] - 1.5); curva(base.map((y) => y - 1.5), 1); g.stroke();
      if (suona) {                                               // spruzzi dove passa la testina
        const c = Math.max(0, Math.min(nC - 1, Math.round((xt - X0) / COL))), ld = loud[c];
        g.fillStyle = 'rgba(255,255,255,.85)';
        for (let k = 0; k < 7; k++) { const x = xt + Math.sin(t * 5 + k * 2.1) * 16, y = base[c] - 4 - Math.abs(Math.sin(t * 3.3 + k * 1.7)) * 18 * ld; g.beginPath(); g.arc(x, y, 1.2 + (k % 3) * 0.6, 0, 7); g.fill(); }
      }
      // nomi degli strati
      g.font = '600 11px system-ui'; g.textBaseline = 'middle';
      const posti = [];
      lanes.forEach((l, i) => {
        const c = etich[i]; if (c < 0) return;
        const y = (mare.cime[i][c] + mare.basi[i][c]) / 2, et = `${PARTI[l.parte]?.[0] || '•'} ${PARTI[l.parte]?.[1] || l.parte}${new Set(lanes.map((x) => x.brano)).size > 1 ? ' · ' + titolo(l.brano).slice(0, 12) : ''}`;
        const w = g.measureText(et).width + 12, x = Math.max(X0 + 2, Math.min(X0 + PW - w - 2, X0 + c * COL - w / 2));
        if (posti.some((q) => x < q.x + q.w + 4 && q.x < x + w + 4 && Math.abs(q.y - y) < 22)) return;   // niente nomi uno sopra l'altro
        posti.push({ x, y, w });
        g.fillStyle = scuro ? 'rgba(20,18,16,.55)' : 'rgba(255,255,255,.7)'; arrot(g, x, y - 9, w, 18, 9); g.fill();
        g.fillStyle = scuro ? '#fff' : '#2a2520'; g.fillText(et, x + 6, y + 0.5);
      });
    }
    g.restore();
  }
  function disegnaTestina(forza) {
    if (!L || !statico || !mare) return;
    const now = performance.now(), suona = staSuonando();
    if (suona && !forza && now - ultimoFrame < 30) return;          // mentre suona: 30 fotogrammi al secondo bastano
    if (suona && mare.fisso) { disegna(); return; }                 // è appena partito: il mare esce dallo sfondo
    if (!suona && !mare.fisso) { disegna(); return; }               // si è appena fermato: torna nello sfondo
    if (suona && !fermo.matches) tMare += Math.min(0.05, (now - (ultimoFrame || now)) / 1000);
    ultimoFrame = now;
    const g = L.cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, L.cv.width, L.cv.height); g.drawImage(statico, 0, 0);
    g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    if (!mare.fisso) disegnaMare(g, tMare, suona);
    // tratto scelto
    if (sel) {
      const x0 = L.xDi(sel.a), x1 = L.xDi(sel.b);
      g.fillStyle = 'rgba(240,162,74,.2)'; g.fillRect(x0, 0, x1 - x0, L.H);
      g.fillStyle = '#f0a24a'; g.fillRect(x0 - 1, 0, 2.5, L.H); g.fillRect(x1 - 1.5, 0, 2.5, L.H);
    }
    const x = L.xDi(Math.min(testina, L.tot));
    if (x >= L.X0 - 1 && x <= L.X0 + L.PW + 1) {
      g.fillStyle = '#e5484d'; g.fillRect(x - 1, 0, 2, L.RY + 6);
      g.beginPath(); g.arc(x, L.RY + 6, 6, 0, 7); g.fill();
    }
    const lab = document.getElementById('st-tempo'); if (lab && !suona) lab.textContent = mmss(testina * tempo().bat);
  }
  // da fermo il mare non si muove: lo schermo non lavora e la batteria dura di più
  // chi c'è sotto il dito: righello, uno strato del mare (una parte), il cielo (tutto il mix) o la corsia da vicino
  const sottoDito = (x, y) => {
    if (y >= L.RY) return { tipo: 'righello' };
    const r = L.righe.find((q) => y >= q.y - 3 && y < q.y + q.h + 3); if (r) return { tipo: 'corsia', k: r.k, r };
    if (y > L.MB + 4) return { tipo: 'vuoto' };
    if (!mare || !mare.cime.length) return { tipo: 'onda' };
    const c = Math.max(0, Math.min(mare.nC - 1, Math.round((x - L.X0) / mare.COL)));
    let vicino = null, dist = 9;
    for (let i = L.lanes.length - 1; i >= 0; i--) {
      const top = mare.cime[i][c], bot = mare.basi[i][c]; if (bot - top < 0.5) continue;
      if (y >= top && y <= bot) return { tipo: 'corsia', k: L.lanes[i].k, mare: true };
      const d = y < top ? top - y : y - bot; if (d < dist) { dist = d; vicino = L.lanes[i].k; }
    }
    if (vicino) return { tipo: 'corsia', k: vicino, mare: true };
    return { tipo: 'onda' };
  };
  function arrot(g, x, y, w, h, r) { w = Math.max(0, w); r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  // ---------------- comandi (barra di icone)
  const aperti = new Set();
  const PREFERITI = [['passabasso', 'Filtro'], ['eco', 'Eco'], ['riverbero', 'Riverbero'], ['sweep_su', 'Sweep'], ['gate', 'Taglio ritmico'], ['radio', 'Radio']];
  const zonaAttiva = () => (sel ? [sel.a, sel.b] : [0, totale()]);
  function disegnaStrumento() {
    const el = document.getElementById('s3-strumento');
    if (!strumento) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const [a, b] = zonaAttiva();
    const dove = `<p class="s3-dove">Su: <b>${descrivi(a, b)}</b> · ${corsiaSel ? esc(PARTI[corsiaSel.split('|')[1]][1]) : 'tutte le parti'}${fuoco && selN.size && strumento === 'effetti' ? ` · <b>${selN.size} parole/colpi scelti</b>` : ''}</p>`;
    const sc = el.querySelector('.s3-str-corpo')?.scrollTop || 0;
    el.innerHTML = `<div class="s3-str-testa"><b>${{ effetti: '🎛️ Effetti', volume: '🔊 Volume e parti', taglia: '✂️ Taglia e durata', testo: '💬 Testo', suoni: '💥 Suoni e passaggi' }[strumento]}</b><button class="s3-x" data-chiudi-str aria-label="Chiudi">✕</button></div>
      <div class="s3-str-corpo">${dove}${corpoStrumento(a, b)}</div>`;
    el.querySelector('.s3-str-corpo').scrollTop = sc;
  }
  function corpoStrumento(a, b) {
    const bl = anteprima(a, b);
    if (strumento === 'effetti') {
      let eff;
      if (fuoco && selN.size) { const e = eventiScelti()[0]; eff = e?.m.effetti || []; }
      else if (corsiaSel) eff = bl.flatMap((x) => x.parti.filter(diCorsia(corsiaSel)))[0]?.effetti?.filter((e) => e.tipo !== 'tono') || [];
      else eff = (bl[0]?.effetti || []).filter((e) => e.tipo !== 'dissolvenza');
      const att = new Map(eff.map((e) => [e.tipo === 'sweep' ? 'sweep_su' : e.tipo, e]));
      return `<div class="s3-pref">${PREFERITI.map(([t, n]) => { const e = att.get(t); const q = e?.quanto ?? 0.5; return `<button class="s3-eff ${e ? 'on' : ''}" data-pref="${t}"><span class="i">${EF.ICONA[t] || '•'}</span><span class="n">${n}</span>${e ? `<span class="q"><i style="width:${Math.round(q * 100)}%"></i></span><small>${Math.round(q * 100)}% · trascina su/giù</small>` : '<small>tocca per accendere</small>'}</button>`; }).join('')}</div>
        ${fuoco && selN.size ? '' : `<details class="s3-altro" ${aperti.has('altro') ? 'open' : ''} data-altro><summary>Altri effetti</summary><div class="eff-box" data-eff-tutti>${EF.pannello(eff, aperti, 's3')}</div></details>`}`;
    }
    if (strumento === 'volume') {
      const righe = corsie().map((l) => {
        const ps = bl.flatMap((x) => x.parti.filter(diCorsia(l.k)));
        const accesa = ps.some((p) => !p.muto), vol = ps.find((p) => !p.muto)?.volume ?? ps[0]?.volume ?? 1;
        return `<div class="s3-vol"><button class="s3-onoff ${accesa ? 'on' : ''}" data-onoff="${esc(l.k)}">${accesa ? 'ON' : 'OFF'}</button>
          <span class="s3-vol-n">${PARTI[l.parte][0]} ${PARTI[l.parte][1]}<small>${esc(titolo(l.brano))}</small></span>
          <input type="range" min="0" max="1.6" step="0.05" value="${vol}" data-vol-corsia="${esc(l.k)}" ${ps.length ? '' : 'disabled'}><b>${Math.round(vol * 100)}%</b></div>`;
      }).join('');
      const vm = bl[0]?.volume ?? 1;
      return righe + `<div class="s3-vol"><span class="s3-vol-n">🎚️ Tutto il mix<small>${descrivi(a, b)}</small></span><input type="range" min="0" max="1.6" step="0.05" value="${vm}" data-vol-mix><b>${Math.round(vm * 100)}%</b></div>
        <p class="muted small-text">Sull'onda puoi anche trascinare su o giù col dito: su = più forte.</p>`;
    }
    if (strumento === 'taglia') {
      const v = bl[0]?.velocita || 1;
      const p0 = corsiaSel ? bl.flatMap((x) => x.parti.filter(diCorsia(corsiaSel)))[0] : null;
      const d = p0 ? det[p0.brano] || {} : {};
      return `<div class="s3-griglia">
          <button class="s3-big" data-taglia="ripeti">⟳<small>Ripeti dopo (×2)</small></button>
          <button class="s3-big" data-taglia="elimina">🗑️<small>Elimina il tratto</small></button>
          <button class="s3-big" data-taglia="corto">−1<small>Una battuta in meno</small></button>
          <button class="s3-big" data-taglia="lungo">+1<small>Una battuta in più</small></button>
          <button class="s3-big" data-taglia="prima">◀<small>Sposta prima</small></button>
          <button class="s3-big" data-taglia="dopo">▶<small>Sposta dopo</small></button>
          <button class="s3-big" data-taglia="nome">✏️<small>Nome della sezione</small></button>
          <button class="s3-big" data-taglia="vuota">＋<small>Sezione vuota dopo</small></button></div>
        <h4>Velocità</h4><div class="chips">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => `<button class="chip ${Math.abs(v - x) < 0.02 ? 'on' : ''}" data-vel="${x}">${x === 1 ? 'Normale' : (x < 1 ? '🐢 ' : '🐇 ') + '×' + x}</button>`).join('')}</div>
        <p class="muted small-text">Anche con due dita: allarga = più lento, stringi = più veloce. Il tono resta uguale.</p>
        ${p0 ? `<h4>${PARTI[p0.parte][1]}: che pezzo della canzone usa</h4><div class="chips">
          ${d.ritornello ? `<button class="chip" data-pz="ritornello">🔁 Ritornello</button>` : ''}${(d.strofe || []).map((x, i) => `<button class="chip" data-pz="strofa${i + 1}">Strofa ${i + 1}</button>`).join('')}<button class="chip" data-pz="tutto">Dall'inizio</button></div>
          <h4>Sposta ${PARTI[p0.parte][1].toLowerCase()} di poco</h4><div class="row"><button class="small" data-sposta="-1">◀ ¼ di battito</button><b>${(p0.sposta || 0) > 0 ? '+' : ''}${p0.sposta || 0}</b><button class="small" data-sposta="1">¼ di battito ▶</button></div>` : '<p class="muted small-text">Per cambiare il pezzo di una parte, trascina il dito di lato sulla sua onda.</p>'}`;
    }
    if (strumento === 'testo') return testoHtml(bl);
    if (strumento === 'suoni') {
      const primo = bl[0] || {}, ultimo = bl.at(-1) || {};
      const su = (bb, d) => new Map((bb.suoni || []).filter((s) => s.dove === d).map((s) => [s.tipo, s]));
      const ini = su(primo, 'inizio'), fin = su(ultimo, 'fine');
      const fi = (primo.effetti || []).find((e) => e.tipo === 'dissolvenza')?.entrata_battute || 0, fu = (ultimo.effetti || []).find((e) => e.tipo === 'dissolvenza')?.uscita_battute || 0;
      const S = [['riser', '🚀', 'Riser'], ['impatto', '💥', 'Impatto'], ['sirena', '🚨', 'Sirena'], ['tromba', '📯', 'Tromba']];
      return `<h4>All'inizio del tratto</h4><div class="s3-griglia">${S.map(([t, i, n]) => `<button class="s3-big ${ini.has(t) ? 'on' : ''}" data-suono="${t}|inizio">${i}<small>${n}</small></button>`).join('')}</div>
        <h4>Alla fine del tratto</h4><div class="s3-griglia">${S.map(([t, i, n]) => `<button class="s3-big ${fin.has(t) ? 'on' : ''}" data-suono="${t}|fine">${i}<small>${n}</small></button>`).join('')}</div>
        <h4>Entra piano</h4><div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${fi === v ? 'on' : ''}" data-fade="entrata_battute|${v}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>
        <h4>Esce piano</h4><div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${fu === v ? 'on' : ''}" data-fade="uscita_battute|${v}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>
        <h4>Passaggio a quello che viene dopo</h4><div class="chips">${[['nessuna', 'Nessuno'], ['stop', '⏹ Stop giradischi'], ['eco', '◌ Eco che sfuma'], ['riverbero', '≋ Coda di riverbero'], ['roll', '⟳ Roll'], ['filtro', '↘ Filtro che si chiude']].map(([v, n]) => `<button class="chip ${(ultimo.transizione || 'nessuna') === v ? 'on' : ''}" data-trans="${v}">${n}</button>`).join('')}</div>`;
    }
    return '';
  }
  // Testo: le parole della voce nel tratto, una per una
  const selW = new Set();
  function paroleTratto(bl) {
    const k = corsiaSel?.endsWith('|vocals') ? corsiaSel : corsie().find((l) => l.parte === 'vocals')?.k;
    if (!k) return { k: null, ws: [] };
    const visti = new Map();
    for (const x of bl) for (const p of x.parti.filter(diCorsia(k))) {
      const pz = pezzoDi(p); if (!pz) continue;
      (det[p.brano]?.parole || []).filter((w) => w.da >= pz.da - 0.12 && w.a <= pz.a + 0.25).forEach((w) => { if (!visti.has(w.i)) visti.set(w.i, { ...w, m: (p.parole || []).find((m) => m.i === w.i) || {}, p: w.p, pid: p.id }); });
    }
    return { k, ws: [...visti.values()].sort((x, y) => x.da - y.da) };
  }
  function testoHtml(bl) {
    const { k, ws } = paroleTratto(bl);
    if (!k) return '<p class="muted small-text">Nel mix non c\'è una voce.</p>';
    if (!ws.length) return '<p class="muted small-text">In questo tratto la voce non dice parole riconosciute (o il testo non è ancora pronto: serve il PC acceso).</p>';
    return `${selW.size ? `<div class="s2-azioni"><span class="muted small-text">${selW.size} ${selW.size === 1 ? 'parola' : 'parole'}</span>
      <button class="chip" data-w="ascolta">▶</button><button class="chip" data-w="muto">🔇 Spegni / riaccendi</button>
      <button class="chip" data-w="ripeti|2">×2</button><button class="chip" data-w="ripeti|3">×3</button><button class="chip" data-w="ripeti|4">×4</button><button class="chip" data-w="ripeti|0">×1</button>
      <button class="chip" data-w="tono|-1">♭ Tono giù</button><button class="chip" data-w="tono|1">♯ Tono su</button>
      <button class="chip" data-w="sposta|-1">◀ ¼</button><button class="chip" data-w="sposta|1">¼ ▶</button>
      <button class="chip" data-w="volume|-0.2">🔉</button><button class="chip" data-w="volume|0.2">🔊</button>
      <button class="chip" data-w="eff|eco">◌ Eco</button><button class="chip" data-w="eff|riverbero">≋ Riverbero</button><button class="chip" data-w="eff|radio">📻 Radio</button><button class="chip" data-w="eff|distorsione">🔥 Sporca</button>
      <button class="chip" data-w="reset">↺ Togli modifiche</button><button class="chip" data-w="nessuna">Deseleziona</button></div>`
      : '<p class="muted small-text">Tocca le parole per sceglierle (anche tante), tieni premuto per ascoltarne una. Oppure tieni premuto sull\'onda della voce per lavorarci direttamente lì.</p>'}
      <div class="s2-parole">${ws.map((w) => { const m = w.m; const segni = [m.ripeti > 1 ? `×${m.ripeti}` : '', m.tono ? (m.tono > 0 ? '+' : '') + m.tono : '', m.sposta ? '↔' : '', (m.effetti || []).map((e) => EF.ICONA[e.tipo]).join(''), m.volume && m.volume !== 1 ? `${Math.round(m.volume * 100)}%` : ''].filter(Boolean).join(' ');
        return `<button class="s2-parola ${selW.has(w.i) ? 'sel' : ''} ${m.muto ? 'muto' : ''} ${segni ? 'mod' : ''}" data-parola="${w.i}">${esc(w.p)}${segni ? `<small>${esc(segni)}</small>` : ''}</button>`; }).join('')}</div>`;
  }
  function azioneParole(az) {
    const [a, b] = zonaAttiva();
    const { k, ws } = paroleTratto(anteprima(a, b));
    const scelte = ws.filter((w) => selW.has(w.i));
    if (az === 'nessuna') { selW.clear(); disegnaStrumento(); return; }
    if (az === 'ascolta') { const p = prog.blocchi.flatMap((x) => x.parti).find(diCorsia(k)); if (p && scelte.length) suonaRegione(p, scelte[0].da, scelte.at(-1).a); return; }
    if (!scelte.length) return;
    const [tipo, val] = az.split('|');
    cambia((pr) => {
      for (const x of blocchiTra(pr, a, b)) for (const p of x.parti.filter(diCorsia(k))) {
        for (const w of scelte) {
          const pz = pezzoDi(p); if (!pz || w.da < pz.da - 0.12 || w.a > pz.a + 0.25) continue;
          p.parole = p.parole || [];
          let m = p.parole.find((y) => y.i === w.i);
          if (!m) { m = { i: w.i, p: w.p, da: w.da, a: w.a }; p.parole.push(m); }
          if (tipo === 'muto') m.muto = !(w.m.muto);
          if (tipo === 'ripeti') m.ripeti = +val > 1 ? +val : undefined;
          if (tipo === 'tono') m.tono = Math.max(-12, Math.min(12, (w.m.tono || 0) + +val)) || undefined;
          if (tipo === 'sposta') m.sposta = Math.max(-8, Math.min(8, (w.m.sposta || 0) + +val)) || undefined;
          if (tipo === 'volume') m.volume = Math.max(0, Math.min(2, Math.round(((w.m.volume ?? 1) + +val) * 100) / 100));
          if (tipo === 'eff') { const ha = (w.m.effetti || []).some((e) => e.tipo === val); m.effetti = ha ? (m.effetti || []).filter((e) => e.tipo !== val) : [...(m.effetti || []).filter((e) => e.tipo !== val), { tipo: val, quanto: 0.6 }]; }
          if (tipo === 'reset') Object.keys(m).forEach((kk) => { if (!['i', 'p', 'da', 'a'].includes(kk)) delete m[kk]; });
        }
        p.parole = p.parole.filter((m) => Object.keys(m).some((kk) => !['i', 'p', 'da', 'a'].includes(kk) && m[kk] !== undefined && m[kk] !== false && !(kk === 'volume' && m[kk] === 1) && !(Array.isArray(m[kk]) && !m[kk].length)));
      }
    });
  }
  // Ascolta solo una parola / un colpo: dal pezzo già scaricato
  async function suonaRegione(p, da, a) {
    ferma(); sblocca();
    const mia = sessione;
    const c = audioCtx();
    const fp = finestra(p);
    const f = fp && da >= fp.da && a <= fp.a ? fp : { da: Math.max(0, da - 0.05), a: a + 0.12 };
    try {
      const buf = await carica(p.brano, p.parte, f);
      if (mia !== sessione) return;
      if (c.state === 'suspended') await c.resume();
      const s0 = c.createBufferSource(); s0.buffer = buf; s0.connect(c.destination);
      const off = Math.max(0, da - 0.03 - f.da);
      s0.start(0, off); s0.stop(c.currentTime + (a - da + 0.15)); suonano.push(s0);
    } catch { toast('Per ascoltare serve il PC acceso'); }
  }

  // ---------------- eventi dei comandi
  function eventiStrumento() {
    const el = document.getElementById('s3-strumento');
    el.addEventListener('click', async (ev) => {
      const t = ev.target;
      if (t.closest('[data-chiudi-str]')) { strumento = null; ridisegna(); return; }
      const [a, b] = zonaAttiva();
      if (t.closest('[data-parola]')) { const i = +t.closest('[data-parola]').dataset.parola; selW.has(i) ? selW.delete(i) : selW.add(i); disegnaStrumento(); return; }
      if (t.closest('[data-w]')) { azioneParole(t.closest('[data-w]').dataset.w); return; }
      const pr = t.closest('[data-pref]');
      if (pr && !pr._trascinato) { attivaEffetto(pr.dataset.pref); return; }
      if (t.closest('[data-eff-tutti]')) { modificaEffetti((lista) => EF.evento(lista, t, 'click')); return; }
      if (t.closest('[data-onoff]')) { accendiSpegni(t.closest('[data-onoff]').dataset.onoff, a, b); return; }
      const tg = t.closest('[data-taglia]')?.dataset.taglia;
      if (tg === 'ripeti') ripetiTratto(a, b);
      if (tg === 'elimina') { if (b - a >= totale() - EPS) { toast('Non puoi eliminare tutta la canzone'); return; } sel = null; cambia((pr2) => { const via = new Set(blocchiTra(pr2, a, b)); pr2.blocchi = pr2.blocchi.filter((x) => !via.has(x)); }, `🗑️ Eliminato: ${descrivi(a, b)} (↶ per annullare)`); }
      if (tg === 'corto' || tg === 'lungo') { const d = tg === 'lungo' ? 1 : -1; if (b - a + d < 0.25) return; cambia((pr2) => { const x = blocchiTra(pr2, a, b).at(-1); x.battute = Math.max(0.25, x.battute + d); }); if (sel) sel.b = b + d; ridisegna(); }
      if (tg === 'prima' || tg === 'dopo') {
        cambia((pr2) => {
          const bl = blocchiTra(pr2, a, b); const i0 = pr2.blocchi.indexOf(bl[0]);
          pr2.blocchi.splice(i0, bl.length);
          const gs = []; pr2.blocchi.forEach((x, i) => { const u = gs.at(-1); if (u && u.nome === x.nome && u.fine === i) u.fine = i + 1; else gs.push({ nome: x.nome, ini: i, fine: i + 1 }); });
          let j;
          if (tg === 'prima') { const gg = gs.filter((x) => x.ini < i0).at(-1); j = gg ? gg.ini : 0; }
          else { const gg = gs.find((x) => x.fine > i0); j = gg ? gg.fine : pr2.blocchi.length; }
          pr2.blocchi.splice(j, 0, ...bl);
          let s0 = 0; for (const x of pr2.blocchi) { if (x === bl[0]) break; s0 += x.battute; } sel = { a: s0, b: s0 + (b - a) };
        }, tg === 'prima' ? '◀ Spostato prima' : 'Spostato dopo ▶');
      }
      if (tg === 'nome') { const n = await askName('Nome di questo tratto', anteprima(a, b)[0]?.nome || ''); document.body.classList.remove('no-scroll'); if (n) conBlocchi(a, b, (x) => { x.nome = n; }, 'Nome cambiato'); }
      if (tg === 'vuota') { cambia((pr2) => { const bl = blocchiTra(pr2, a, b); const i = pr2.blocchi.indexOf(bl.at(-1)); pr2.blocchi.splice(i + 1, 0, { id: uid(), nome: 'Nuova', battute: 8, base: 'pieno', vol_base: 0.9, effetti: [], parti: [] }); }, 'Sezione vuota aggiunta: mettici una parte con ＋'); }
      if (t.closest('[data-vel]')) velocitaTratto(a, b, +t.closest('[data-vel]').dataset.vel, true);
      const pz = t.closest('[data-pz]')?.dataset.pz;
      if (pz && corsiaSel) conParti(a, b, corsiaSel, (p) => { if (pz === 'tutto') p.pezzo = null; else p.pezzo = p.parte === 'vocals' ? { voce: pz } : { zona: pz }; delete p.salta; }, 'Pezzo cambiato');
      if (t.closest('[data-sposta]') && corsiaSel) { const d = +t.closest('[data-sposta]').dataset.sposta; conParti(a, b, corsiaSel, (p) => { p.sposta = Math.max(-8, Math.min(8, (p.sposta || 0) + d)); if (!p.sposta) delete p.sposta; }); }
      const so = t.closest('[data-suono]');
      if (so) { const [tipo, dove] = so.dataset.suono.split('|'); conBlocchi(a, b, (x, i, arr) => { if ((dove === 'inizio' && i === 0) || (dove === 'fine' && i === arr.length - 1)) { const c = (x.suoni || []).some((s) => s.tipo === tipo && s.dove === dove); x.suoni = (x.suoni || []).filter((s) => !(s.tipo === tipo && s.dove === dove)); if (!c) x.suoni.push({ tipo, dove, volume: 0.6 }); } }); }
      const fa = t.closest('[data-fade]');
      if (fa) { const [k, v] = fa.dataset.fade.split('|'); conBlocchi(a, b, (x, i, arr) => { if ((k === 'entrata_battute' && i === 0) || (k === 'uscita_battute' && i === arr.length - 1)) { x.effetti = x.effetti || []; let f = x.effetti.find((e) => e.tipo === 'dissolvenza'); if (!f) { f = { tipo: 'dissolvenza' }; x.effetti.push(f); } f[k] = +v; if (!f.entrata_battute && !f.uscita_battute) x.effetti = x.effetti.filter((e) => e !== f); } }); }
      if (t.closest('[data-trans]')) { const v = t.closest('[data-trans]').dataset.trans; conBlocchi(a, b, (x, i, arr) => { if (i === arr.length - 1) x.transizione = v; }); }
    });
    el.addEventListener('change', (ev) => {
      const t = ev.target; const [a, b] = zonaAttiva();
      if (t.dataset.volCorsia) conParti(a, b, t.dataset.volCorsia, (p) => { p.volume = +t.value; });
      if (t.dataset.volMix != null) conBlocchi(a, b, (x) => { x.volume = +t.value; });
      if (t.closest('[data-eff-tutti]')) modificaEffetti((lista) => EF.evento(lista, t, 'change'));
    });
    el.addEventListener('toggle', (ev) => { const d = ev.target; if (!(d instanceof HTMLDetailsElement)) return; const k = d.dataset.altro != null ? 'altro' : 's3' + d.dataset.gruppo; d.open ? aperti.add(k) : aperti.delete(k); }, true);
    // tieni premuto una parola = ascoltala; trascina su/giù un effetto preferito = quantità
    let timer = null, tr = null;
    el.addEventListener('pointerdown', (ev) => {
      const w = ev.target.closest('[data-parola]');
      if (w) {
        timer = setTimeout(() => {
          timer = 'ok';
          const [a, b] = zonaAttiva(); const { k, ws } = paroleTratto(anteprima(a, b)); const x = ws.find((y) => y.i === +w.dataset.parola);
          const p = prog.blocchi.flatMap((y) => y.parti).find(diCorsia(k)); if (x && p) suonaRegione(p, x.da, x.a);
        }, 300);
      }
      const pf = ev.target.closest('[data-pref].on');
      if (pf) { tr = { el: pf, y: ev.clientY, q0: Number(pf.querySelector('.q i')?.style.width.replace('%', '') || 50) / 100, id: ev.pointerId }; pf._trascinato = false; }
    });
    el.addEventListener('pointermove', (ev) => {
      if (!tr || ev.pointerId !== tr.id) return;
      const dy = tr.y - ev.clientY; if (Math.abs(dy) < 8 && !tr.el._trascinato) return;
      tr.el._trascinato = true; ev.preventDefault();
      tr.q = Math.max(0.05, Math.min(1, tr.q0 + dy / 150));
      tr.el.querySelector('.q i').style.width = Math.round(tr.q * 100) + '%'; tr.el.querySelector('small').textContent = Math.round(tr.q * 100) + '%';
    });
    const su = (ev) => {
      if (timer === 'ok') { ev.preventDefault(); } clearTimeout(timer); setTimeout(() => { timer = null; }, 50);
      if (tr) { const x = tr; tr = null; if (x.el._trascinato && x.q != null) { const tipo = x.el.dataset.pref; modificaEffetti((lista) => lista.map((e) => ((e.tipo === 'sweep' ? 'sweep_su' : e.tipo) === tipo ? { ...e, quanto: Math.round(x.q * 100) / 100 } : e))); setTimeout(() => { x.el._trascinato = false; }, 50); } }
    };
    el.addEventListener('pointerup', su); el.addEventListener('pointercancel', su);
    el.addEventListener('click', (ev) => { if (timer === 'ok') { ev.stopPropagation(); ev.preventDefault(); } }, true);
    el.addEventListener('touchmove', (ev) => { if (tr?.el._trascinato) ev.preventDefault(); }, { passive: false });
  }
  // effetti: sulle parole/colpi scelti nel dettaglio, sulla parte scelta, o su tutto il tratto
  const chiaveEff = (e) => (e.tipo === 'sweep' ? 'sweep_su' : e.tipo);
  const deltaEff = (vecchia, nuova, lista) => {
    const v = new Map(vecchia.map((e) => [chiaveEff(e), e])), n = new Map(nuova.map((e) => [chiaveEff(e), e]));
    let out = (lista || []).map((e) => ({ ...e }));
    for (const [k, e] of n) { const o = v.get(k); if (!o || JSON.stringify(o) !== JSON.stringify(e)) { out = out.filter((x) => chiaveEff(x) !== k); out.push({ ...e }); } }
    for (const k of v.keys()) if (!n.has(k)) out = out.filter((x) => chiaveEff(x) !== k);
    return out;
  };
  function modificaEffetti(fn) {
    const [a, b] = zonaAttiva();
    if (fuoco && selN.size) {
      const evs = eventiScelti(); const vec = evs[0]?.m.effetti || []; const nuovi = fn(vec); if (!nuovi) return;
      conEventi(evs, (m) => { m.effetti = deltaEff(vec, nuovi, m.effetti); if (!m.effetti.length) delete m.effetti; }, `Effetto su ${evs.length} ${evs.length === 1 ? 'parola/colpo' : 'parole/colpi'}`);
      return;
    }
    const bl = anteprima(a, b);
    if (corsiaSel) {
      const vec = (bl.flatMap((x) => x.parti.filter(diCorsia(corsiaSel)))[0]?.effetti || []).filter((e) => e.tipo !== 'tono');
      const nuovi = fn(vec); if (!nuovi) return;
      conParti(a, b, corsiaSel, (p) => { p.effetti = deltaEff(vec, nuovi, p.effetti); });
    } else {
      const vec = (bl[0]?.effetti || []).filter((e) => e.tipo !== 'dissolvenza');
      const nuovi = fn(vec); if (!nuovi) return;
      conBlocchi(a, b, (x) => { x.effetti = deltaEff(vec, nuovi, x.effetti); });
    }
  }
  function attivaEffetto(tipo) {
    modificaEffetti((lista) => {
      const c = lista.find((e) => chiaveEff(e) === tipo);
      if (c) return lista.filter((e) => e !== c);
      const n = { tipo, quanto: 0.5 }; if (tipo === 'eco') n.divisione = '3/16'; if (tipo === 'gate') n.divisione = '1/16';
      return [...lista, n];
    });
  }

  // ---------------- azioni della barra in alto e delle icone
  async function azione(az) {
    if (az === 'esci') { ferma(); document.body.classList.remove('s3-attivo'); location.hash = '#/remix'; }
    if (az === 'menu') apriMenu();
    if (az === 'crea') crea();
    if (az === 'play') {
      if (staSuonando()) ferma();
      else {
        const k = parteSola();
        if (k) toast(`🎧 Solo ${PARTI[k.split('|')[1]][1].toLowerCase()} di “${titolo(k.split('|')[0])}”`, 1400);
        const sc = fuoco && selN.size ? eventiCorsia(fuoco).filter((e) => selN.has(e.chiave)) : [];
        if (sc.length) sentiScelti(sc);                    // note scelte: si sentono solo quelle
        else if (sel) suona({ da: sel.a, a: sel.b });
        else if (fuoco) {                                  // da vicino: dall'inizio del pezzo che si sta guardando, non della canzone
          { const gr = gruppoA((vista.a + vista.b) / 2); suona({ da: gr.da, a: gr.a }); }
        } else suona({ da: testina >= totale() - 0.1 ? 0 : testina });
      }
      disegnaBarra();
    }
    if (az === 'cassetto') apriCassetto();
    if (az === 'annulla') annulla();
    if (az === 'rifai') rifai();
    if (az === 'claude') chiediClaude();
    if (az === 'desel') { sel = null; corsiaSel = null; selN.clear(); selW.clear(); ridisegna(); }
    if (az === 'esci-fuoco') { fuoco = null; vista = vistaPrima || { a: 0, b: SPAN }; vistaPrima = null; selN.clear(); ridisegna(); }
    if (az === 'zoom-piu' || az === 'zoom-meno') { const s0 = eventiCorsia(fuoco).filter((e) => selN.has(e.chiave)); zoomVista(az === 'zoom-piu' ? 2 : 0.5, s0.length ? (s0[0].x0 + s0.at(-1).x1) / 2 : null); disegna(); }
    if (az === 'vista-sx' || az === 'vista-dx') { const sp = vista.b - vista.a; vista.a += (az === 'vista-sx' ? -1 : 1) * sp * 0.75; vista.b = vista.a + sp; disegna(); }
  }
  // dal cassetto: la parte va nel tratto scelto (o in tutta la canzone)
  function aggiungiParte(nuovo) {
    const [a, b] = zonaAttiva();
    if (!prog.blocchi.length) { cambia((pr) => pr.blocchi.push({ id: uid(), nome: 'Intro', battute: 8, base: 'pieno', vol_base: 0.9, effetti: [], parti: [{ ...nuovo, id: uid() }] }), 'Aggiunta ✓'); return; }
    cambia((pr) => blocchiTra(pr, a, b).forEach((x) => x.parti.push({ ...copia(nuovo), id: uid() })), `${PARTI[nuovo.parte][1]} aggiunta in ${descrivi(a, b)} ✓`);
  }

  // ---------------- gesti sulla tela
  function gesti() {
    const s3 = document.getElementById('s3');
    s3.addEventListener('click', (ev) => {
      const az = ev.target.closest('[data-azione]')?.dataset.azione; if (az) { azione(az); return; }
      const st = ev.target.closest('[data-strumento]')?.dataset.strumento;
      if (st) { if (st === 'tempo') { apriTempo(); return; } strumento = strumento === st ? null : st; selW.clear(); ridisegna(); }
    });
    eventiStrumento();
    const cv = document.getElementById('s3-c'), lente = document.getElementById('s3-lente'), bolla = document.getElementById('s3-bolla');
    const dita = new Map();
    let g = null, pz = null, ultimoTap = null;
    const riga = sottoDito;
    const dentro = (r) => r?.tipo === 'corsia' && r.k === fuoco && !r.mare;   // sulla corsia vista da vicino
    const punto = (ev) => { const rc = cv.getBoundingClientRect(); return { x: ev.clientX - rc.left, y: ev.clientY - rc.top }; };
    const eventoA = (k, bar) => eventiCorsia(k).filter((e) => !e.nota).find((e) => bar >= e.x0 - 0.06 && bar <= e.x1 + 0.06);
    // la nota sotto il dito (la più vicina, con un po' di margine: le note piccole si prendono lo stesso)
    const notaA = (x, y) => { let mig = null, dm = 1e9; for (const n of L?.note || []) { if (x < n.x0 - 8 || x > n.x1 + 8) continue; const d = Math.abs(y - n.y) + Math.max(0, n.x0 - x, x - n.x1); if (d < 16 && d < dm) { dm = d; mig = n.e; } } return mig; };
    const suNote = (y) => !!L?.zonaNote && y >= L.zonaNote.y0 && y <= L.zonaNote.y1;
    // le note da spostare: quelle scelte (se il dito è su una di loro), se no solo quella sotto il dito
    const noteDa = (e) => (selN.has(e.chiave) ? eventiCorsia(fuoco).filter((x) => x.nota && selN.has(x.chiave)) : [e]);
    const mostraBolla = (testo, x, y) => { bolla.hidden = false; bolla.textContent = testo; bolla.style.transform = `translate(${Math.max(4, Math.min(L.W - 150, x - 70))}px, ${Math.max(4, y - 70)}px)`; };
    const snap = (bar, fine) => (fine ? q4(bar) : Math.round(bar));
    function lenteA(x, y, bar) {
      lente.hidden = false;
      const lw = 150, lh = 70, z = 3;
      lente.style.width = lw + 'px'; lente.style.height = lh + 'px';
      lente.style.transform = `translate(${Math.max(2, Math.min(L.W - lw - 2, x - lw / 2))}px, ${Math.max(2, Math.min(y - lh - 40, L.H - lh))}px)`;
      const c2 = lente.getContext('2d'), d = L.dpr;
      lente.width = lw * d; lente.height = lh * d;
      c2.fillStyle = getComputedStyle(document.body).getPropertyValue('--surface') || '#fff'; c2.fillRect(0, 0, lente.width, lente.height);
      const sw = lw / z, sh = lh / z;
      const sy = Math.max(0, Math.min(L.H - sh, y - sh / 2));
      c2.drawImage(L.cv, (x - sw / 2) * d, sy * d, sw * d, sh * d, 0, 0, lente.width, lente.height);
      c2.fillStyle = '#f0a24a'; c2.fillRect(lente.width / 2 - 2 * d, 0, 3 * d, lente.height);
      c2.fillStyle = '#000a'; c2.fillRect(0, lente.height - 18 * d, lente.width, 18 * d);
      c2.fillStyle = '#fff'; c2.font = `${11 * d}px system-ui`; c2.fillText(`battuta ${fmtB(bar)}${g.fine ? ' · battiti' : ''}`, 6 * d, lente.height - 5 * d);
    }
    // scegliere un pezzo trascinando sulla canzone; vicino al bordo la canzone scorre da sola
    function selezionaA(p, now) {
      const vel = g.ult.length > 1 ? Math.abs(g.ult.at(-1).x - g.ult[0].x) / ((g.ult.at(-1).t - g.ult[0].t) / 1000 || 1) : 999;
      if (!g.fine && now - g.inizioLente > 300 && vel < 45) g.fine = true;
      if (g.fine && vel > 260) g.fine = false;
      const b0 = snap(Math.min(g.bar0, L.barDi(p.x)), g.fine), b1raw = Math.max(g.bar0, L.barDi(p.x));
      let b1 = g.fine ? Math.ceil(b1raw * 4 - EPS) / 4 : Math.ceil(b1raw - EPS);
      const a0 = g.fine ? Math.floor(Math.min(g.bar0, L.barDi(p.x)) * 4 + EPS) / 4 : Math.floor(Math.min(g.bar0, L.barDi(p.x)) + EPS);
      if (b1 <= a0) b1 = a0 + (g.fine ? 0.25 : 1);
      sel = { a: Math.max(0, a0), b: Math.min(L.tot, b1) }; void b0;
      if (g.eventi) { selN.clear(); eventiCorsia(fuoco).filter((e) => !!e.nota === !!g.suNote && e.x1 > sel.a && e.x0 < sel.b).forEach((e) => selN.add(e.chiave)); }   // partendo dalle note si scelgono note, se no parole/colpi
      disegnaPresto(); disegnaStato();
      lenteA(p.x, p.y, L.barDi(p.x) < g.bar0 ? sel.a : sel.b);
    }
    let bordoT = null;
    const bordo = () => {
      if (!g || g.stato !== 'seleziona' || !g.p) { bordoT = null; return; }
      const z = 36, x = g.p.x, sp = vista.b - vista.a;
      const v = x < L.X0 + z ? -(L.X0 + z - x) / z : x > L.X0 + L.PW - z ? (x - (L.X0 + L.PW - z)) / z : 0;
      if (v) { vista.a = Math.max(0, Math.min(L.tot - sp, vista.a + v * sp * 0.015)); vista.b = vista.a + sp; selezionaA(g.p, performance.now()); }
      bordoT = requestAnimationFrame(bordo);
    };
    // dopo aver fatto scorrere il righello, la canzone scivola ancora un po'
    let scivolo = 0;
    const fermaScivolo = () => { cancelAnimationFrame(scivolo); scivolo = 0; };
    const scivola = (vel) => {
      let t0 = performance.now();
      const passo = (t) => {
        const dt = Math.min(0.05, (t - t0) / 1000); t0 = t; vel *= Math.pow(0.04, dt);
        if (Math.abs(vel) < 25 || !L) { scivolo = 0; return; }
        const sp = vista.b - vista.a; vista.a = Math.max(0, Math.min(L.tot - sp, vista.a - vel * dt / L.PW * sp)); vista.b = vista.a + sp; disegna();
        scivolo = requestAnimationFrame(passo);
      };
      scivolo = requestAnimationFrame(passo);
    };
    cv.addEventListener('pointerdown', (ev) => {
      try { cv.setPointerCapture(ev.pointerId); } catch { /* dito già alzato */ }
      const p = punto(ev);
      dita.set(ev.pointerId, p); fermaScivolo();
      if (dita.size === 2) {                              // due dita: più lento / più veloce (sul righello: ingrandisci)
        const [u, v] = [...dita.values()];
        const zoom = g?.riga?.tipo === 'righello' || (u.y >= L.RY - 12 && v.y >= L.RY - 12);
        clearTimeout(g?.timer); if (g?.ascolto) ferma(); g = null;
        pz = { d0: Math.hypot(u.x - v.x, u.y - v.y) || 1, x: (u.x + v.x) / 2, y: (u.y + v.y) / 2, f: 1, zoom, base: { ...vista }, c: L.barDi((u.x + v.x) / 2) };
        return;
      }
      if (dita.size > 2) return;
      g = { x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), stato: 'attesa', riga: riga(p.x, p.y), bar0: L.barDi(p.x), ult: [] };
      if (dentro(g.riga)) { g.nota = notaA(p.x, p.y); g.suNote = !!g.nota || suNote(p.y); }
      g.timer = setTimeout(() => {
        if (!g || g.stato !== 'attesa') return;
        if (dentro(g.riga)) return;                          // da vicino tenere premuto non riporta alla canzone intera (si esce con "Esci")
        navigator.vibrate?.(10);
        if (g.riga.tipo === 'corsia') {
          fuoco = fuoco === g.riga.k ? null : g.riga.k; selN.clear(); g.stato = 'fatto';
          if (fuoco) { if (!vistaPrima) vistaPrima = { ...vista }; const sp = Math.min(8, totale()); const c0 = Math.floor(g.bar0 - sp / 2); vista = { a: Math.max(0, c0), b: Math.max(0, c0) + sp }; } else { vista = vistaPrima || { a: 0, b: SPAN }; vistaPrima = null; }
          ridisegna(); toast(fuoco ? `🔍 ${PARTI[fuoco.split('|')[1]][1]} da vicino — ＋ o due dita sul righello per ingrandire` : 'Fuori dal dettaglio', 2200); }
        else if (g.riga.tipo === 'onda') { g.stato = 'ascolto'; g.ascolto = true; suona({ da: snap(g.bar0, true), corsia: null }); disegnaBarra(); }
      }, 450);
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!dita.has(ev.pointerId)) return;
      const p = punto(ev); dita.set(ev.pointerId, p);
      if (pz && dita.size === 2 && pz.zoom) {
        const [u, v] = [...dita.values()];
        const sp = zoomVista(Math.hypot(u.x - v.x, u.y - v.y) / pz.d0, pz.c, pz.base);
        mostraBolla(`🔍 ${quanto(sp)}`, pz.x, Math.min(pz.y, L.RY));
        disegnaPresto(); return;
      }
      if (pz && dita.size === 2) {
        const [u, v] = [...dita.values()];
        pz.f = Math.max(0.5, Math.min(2, Math.hypot(u.x - v.x, u.y - v.y) / pz.d0));
        mostraBolla(pz.f > 1.05 ? `🐢 più lento ×${(1 / pz.f).toFixed(2)}` : pz.f < 0.95 ? `🐇 più veloce ×${(1 / pz.f).toFixed(2)}` : 'velocità uguale', pz.x, pz.y);
        return;
      }
      if (!g) return;
      const now = performance.now();
      g.ult.push({ x: p.x, t: now }); g.ult = g.ult.filter((u) => now - u.t < 220);
      const dx = p.x - g.x0, dy = p.y - g.y0;
      if (g.stato === 'attesa' && Math.hypot(dx, dy) > 9) {
        clearTimeout(g.timer);
        if (g.riga.tipo === 'righello') { g.stato = 'scorri'; g.va0 = vista.a; fermaScivolo(); }
        else if (g.nota && Math.abs(dy) > Math.abs(dx)) { g.stato = 'tono'; g.semi = 0; g.sposta = noteDa(g.nota); }
        else if (Math.abs(dx) >= Math.abs(dy)) {
          g.stato = 'seleziona'; g.inizioLente = now; if (!bordoT) bordoT = requestAnimationFrame(bordo);
          if (dentro(g.riga)) { g.eventi = true; selN.clear(); }
          else if (!(corsiaSel && g.riga.k === corsiaSel)) corsiaSel = null;   // un pezzo di tutta la canzone (o della parte già scelta col tocco)
        } else if (g.riga.tipo === 'onda' || g.riga.tipo === 'corsia') { g.stato = 'volume'; }
        else g.stato = 'niente';
      }
      if (g.stato === 'ascolto' && Math.hypot(dx, dy) > 12) { ferma(); g.stato = 'niente'; }
      if (g.stato === 'scorri') { const sp = vista.b - vista.a; vista.a = g.y0 >= L.RY + 50 ? g.va0 + (dx / L.PW) * L.tot : g.va0 - (dx / L.PW) * sp; vista.a = Math.max(0, Math.min(L.tot - sp, vista.a)); vista.b = vista.a + sp; disegnaPresto(); return; }   // sulla canzone in piccolo si trascina il riquadro
      if (g.stato === 'seleziona') { g.p = p; selezionaA(p, now); }
      if (g.stato === 'tono') {                           // nota su/giù: un semitono ogni 14 punti
        const d = Math.max(-12, Math.min(12, Math.round(-dy / 14)));
        if (d !== g.semi) { g.semi = d; navigator.vibrate?.(4); provaNota = { chiavi: new Set(g.sposta.map((e) => e.chiave)), d }; disegnaPresto(); }
        const h = altezza(g.nota);
        mostraBolla(`🎵 ${nomeNota(h)} → ${nomeNota(h + d)}${g.sposta.length > 1 ? ` · ${unici(g.sposta).length} note` : ''}`, p.x, p.y);
      }
      if (g.stato === 'volume') {
        const f = Math.pow(2, -dy / 140);
        g.f = Math.max(0.1, Math.min(4, f));
        let chi = g.riga.tipo === 'onda' ? 'Tutto il mix' : PARTI[g.riga.k.split('|')[1]][1];
        if (dentro(g.riga)) chi = 'Parola/colpo';
        mostraBolla(`${dy < 0 ? '🔊' : '🔉'} ${chi} ${g.f >= 1 ? '+' : ''}${Math.round((g.f - 1) * 100)}%`, p.x, p.y);
      }
    });
    cv.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
    const fine = (ev) => {
      if (!dita.has(ev.pointerId)) return;
      dita.delete(ev.pointerId);
      lente.hidden = true;
      if (pz) {
        if (dita.size === 0) {
          const q = pz; pz = null; bolla.hidden = true;
          if (q.zoom) { disegna(); return; }
          if (Math.abs(q.f - 1) > 0.05) {
            const bar = L.barDi(q.x);
            const r0 = dentro(riga(q.x, q.y)) ? eventoA(fuoco, bar) : null;
            if (r0 || (selN.size && dentro(riga(q.x, q.y)))) { const evs = eventiScelti(r0); conEventi(evs, (m) => { m.velocita = Math.max(0.5, Math.min(2, Math.round((m.velocita || 1) / q.f * 100) / 100)); }, q.f > 1 ? '🐢 Più lento' : '🐇 Più veloce'); }
            else { const [a, b] = zonaDi(bar); velocitaTratto(a, b, q.f); }
          }
        }
        return;
      }
      if (!g) return;
      const q = g; g = null; clearTimeout(q.timer); bolla.hidden = true;
      if (q.stato === 'ascolto') { ferma(); disegnaBarra(); return; }
      if (q.stato === 'scorri') { const u = q.ult; if (u.length > 1 && q.y0 < L.RY + 50) { const v = (u.at(-1).x - u[0].x) / ((u.at(-1).t - u[0].t) / 1000 || 1); if (Math.abs(v) > 150) scivola(v); } return; }
      if (q.stato === 'seleziona') { disegnaStato(); if (strumento) disegnaStrumento(); return; }
      if (q.stato === 'tono') {
        provaNota = null;
        if (!q.semi) { disegna(); return; }
        const h = altezza(q.nota);
        conEventi(q.sposta, (m) => { const s = Math.max(-12, Math.min(12, Number(m.semitoni || 0) + q.semi)); if (s) m.semitoni = s; else delete m.semitoni; }, `🎵 ${nomeNota(h)} → ${nomeNota(h + q.semi)}`);
        sentiEvento(q.nota);                              // si risente subito com'è adesso
        return;
      }
      if (q.stato === 'volume') {
        if (Math.abs(q.f - 1) < 0.04) return;
        if (dentro(q.riga)) { const e = eventoA(fuoco, q.bar0); const evs = eventiScelti(e); if (evs.length) conEventi(evs, (m) => { m.volume = Math.max(0, Math.min(2, Math.round((m.volume ?? 1) * q.f * 100) / 100)); }, `${q.f > 1 ? '🔊' : '🔉'} Volume di ${unici(evs).length} parole/colpi`); return; }
        const [a, b] = zonaDi(q.bar0);
        volumeTratto(a, b, q.riga.tipo === 'corsia' ? q.riga.k : null, q.f);
        toast(`${q.f > 1 ? '🔊 Più forte' : '🔉 Più piano'}: ${q.riga.tipo === 'corsia' ? PARTI[q.riga.k.split('|')[1]][1] : 'tutto'} in ${descrivi(a, b)}`, 1400);
        return;
      }
      if (q.stato !== 'attesa') return;
      // tocco (e doppio tocco)
      const now = performance.now();
      const doppio = ultimoTap && now - ultimoTap.t < 330 && Math.abs(ultimoTap.x - q.x0) < 30 && ultimoTap.riga.tipo === q.riga.tipo && ultimoTap.riga.k === q.riga.k;
      if (doppio) {
        const u = ultimoTap; ultimoTap = null;
        sel = u.selPrima; corsiaSel = u.corsiaPrima;            // il primo tocco non deve cambiare il tratto da ripetere
        if (u.fatto && pos === u.pos + 1) annulla(true);          // il primo tocco aveva acceso/spento: si torna indietro
        if (dentro(q.riga)) { const e = q.nota || eventoA(fuoco, q.bar0); if (e) { const n = ((e.m.ripeti || 1) % 4) + 1; conEventi(eventiScelti(e), (m) => { m.ripeti = n > 1 ? n : undefined; }, n > 1 ? `⟳ “${e.ev.p || (e.nota ? nomeNota(altezza(e)) : 'colpo')}” ×${n}` : 'Ripetizione tolta'); } return; }
        if (q.riga.tipo === 'onda' || q.riga.tipo === 'corsia') { const [a, b] = zonaDi(q.bar0); ripetiTratto(a, b); }
        return;
      }
      ultimoTap = { t: now, x: q.x0, riga: q.riga, pos, fatto: false, selPrima: sel && { ...sel }, corsiaPrima: corsiaSel };
      if (q.riga.tipo === 'righello' && q.y0 >= L.RY + 50) {   // tocco sulla canzone in piccolo: si salta lì
        const sp = vista.b - vista.a, b = Math.max(0, Math.min(L.tot, ((q.x0 - L.X0) / L.PW) * L.tot));
        vista.a = Math.max(0, Math.min(L.tot - sp, b - sp / 2)); vista.b = vista.a + sp; testina = Math.floor(b); disegna(); if (staSuonando()) suona({ da: testina }); return;
      }
      if (q.riga.tipo === 'righello') { testina = snap(q.bar0, true); if (staSuonando()) suona(sel && testina >= sel.a && testina < sel.b ? { da: testina, a: sel.b } : { da: testina }); else disegnaTestina(); return; }
      if (q.riga.tipo === 'onda') {
        const gr = gruppoA(q.bar0);
        if (sel && Math.abs(sel.a - gr.da) < EPS && Math.abs(sel.b - gr.a) < EPS && !corsiaSel) sel = null; else sel = { a: gr.da, b: gr.a };
        corsiaSel = null; ridisegna(); return;
      }
      if (q.riga.tipo === 'corsia') {
        // il tocco non accende né spegne più niente: sceglie (per spegnere ci sono Volume e Testo)
        // da vicino il tocco sceglie la nota (o la parola, il colpo) e la fa sentire da sola
        if (dentro(q.riga)) { const e = q.nota || (q.suNote ? null : eventoA(fuoco, q.bar0)); if (e) { if (selN.has(e.chiave)) selN.delete(e.chiave); else selN.add(e.chiave); disegna(); disegnaStato(); sentiEvento(e); } return; }
        const gr = gruppoA(q.bar0);
        if (corsiaSel === q.riga.k && sel && Math.abs(sel.a - gr.da) < EPS && Math.abs(sel.b - gr.a) < EPS) { sel = null; corsiaSel = null; }
        else { corsiaSel = q.riga.k; if (!sel || q.bar0 < sel.a - EPS || q.bar0 > sel.b + EPS) sel = { a: gr.da, b: gr.a }; }
        ridisegna();
      }
    };
    cv.addEventListener('pointerup', fine);
    cv.addEventListener('pointercancel', (ev) => { dita.delete(ev.pointerId); if (provaNota) { provaNota = null; disegnaPresto(); } if (g?.ascolto) ferma(); clearTimeout(g?.timer); g = null; pz = null; lente.hidden = true; bolla.hidden = true; });
    s3.addEventListener('contextmenu', (ev) => ev.preventDefault());
    s3.addEventListener('selectstart', (ev) => { if (!ev.target.closest('input, textarea')) ev.preventDefault(); });
  }

  // per le prove: come sono stati preparati i pezzi (durata, tono, tempo di calcolo)
  window.__s3pronti = async () => { const out = []; let acc = 0; for (const bl of prog.blocchi) { for (const p of bl.parti) { const f = finestra(p); if (!f || p.muto) continue; const t = performance.now(); const pr = await pronto({ bl, p, f }); const o = await carica(p.brano, p.parte, f); out.push({ parte: p.parte, battuta: acc, v: bl.velocita || 1, semi: semitoniDi(p), p: +pr.p.toFixed(4), a: +pr.a.toFixed(4), durOrig: +o.duration.toFixed(3), dur: +pr.buf.duration.toFixed(3), ms: Math.round(performance.now() - t), mod: (p.parole || []).length + (p.colpi || []).length, worker: !!lavoratore }); } acc += bl.battute; } return out; };
  window.__s3prepara = () => prepara();
  window.__s3tempi = (n = 20) => {   // per le prove: quanto costa disegnare (ms)
    const t = (fn) => { const t0 = performance.now(); for (let i = 0; i < n; i++) fn(); return +((performance.now() - t0) / n).toFixed(2); };
    const g = L.cv.getContext('2d');
    return { tutto: t(() => disegna()), soloSfondo: t(() => { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(statico, 0, 0); }), mare: t(() => { g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0); disegnaMare(g, performance.now() / 1000, true); }) };
  };
  window.__s3vista = () => (L ? { va: +L.va.toFixed(2), vb: +L.vb.toFixed(2), tot: L.tot, sel: sel && { ...sel }, testina } : null);
  window.__s3sotto = (x, y) => (L ? sottoDito(x, y) : null);
  window.__s3note = () => (L?.note || []).map((n) => ({ x: (n.x0 + n.x1) / 2, y: n.y, nome: nomeNota(altezza(n.e)), semi: Number(n.e.m.semitoni || 0), chiave: n.e.chiave }));
  window.__s3eventi = () => { if (!fuoco || !L) return []; const r = L.righe.find((x) => x.k === fuoco); return eventiCorsia(fuoco).filter((e) => !e.nota && e.x0 >= L.va && e.x1 <= L.vb).map((e) => ({ x: L.xDi((e.x0 + e.x1) / 2), y: r.y + r.h - 14, p: e.ev.p || 'colpo', chiave: e.chiave })); };
  salvaLocale(prog);
  ridisegna();
  document.addEventListener('touchend', sblocca, { once: true, capture: true });
  document.addEventListener('click', sblocca, { once: true, capture: true });
  if (online) setTimeout(() => prepara().then(() => disegna()), 300);
  const via = () => { if (!stillHere()) { ferma(); document.body.classList.remove('s3-attivo'); window.removeEventListener('hashchange', via); } };
  window.addEventListener('hashchange', via);
}

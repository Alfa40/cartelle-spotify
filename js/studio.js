// Studio: linea del tempo a tracce (in alto) e pannello a schede (in basso) per mixare a piacere più canzoni,
// fino alla singola parola, nota cantata o colpo.
// L'ascolto sul telefono usa le parti leggere scaricate dal PC; il remix vero lo fa il PC con "Crea".

import * as EF from './effetti.js?v=29';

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
// Schermata fissa (la pagina non scorre più): in alto la linea del tempo a tracce, in basso il pannello
// con le schede di quello che hai toccato. Tocco = seleziona; tieni premuto = ascolta (e muovendo il dito trascini);
// pizzica la linea del tempo = zoom; trascina il bordo destro di una sezione = cambia le battute.
export async function apriStudio(ctx, prog) {
  const { app, esc, toast, sheet, askName, confirmSheet, dj } = ctx;
  const here = location.hash;
  const stillHere = () => location.hash === here;
  let storia = [JSON.stringify(prog)], pos = 0;          // annulla / rifai
  const det = {};                                        // dettagli dei brani (tempo, ritornello, strofe, testo, parole)
  let sel = null;                                        // { tipo: 'blocco'|'clip'|'cella', id, corsia }
  const scheda = { blocco: 'blocco', voce: 'pezzo', strumento: 'pezzo', cella: 'aggiungi', mix: 'mix' };
  let zoom = Number(localStorage.getItem('sp_s2_zoom')) || 22;   // pixel per battuta
  let altezza = Number(localStorage.getItem('sp_s2_h')) || Math.round(innerHeight * 0.46);
  const selW = new Set(), selC = new Set(), selN = new Set();   // parole, colpi, note selezionati
  const analisi = new Map();                             // note e colpi dei pezzi (dal PC)
  const corsieExtra = [];
  let ambito = 'qui';                                    // 'qui' | 'alcune' | 'tutto': dove valgono le modifiche
  const sezScelte = new Set();                           // sezioni scelte con "Alcune sezioni"                                // tracce aggiunte ancora senza pezzi
  let online = await dj.refresh().catch(() => false);
  document.body.classList.add('s2-attivo');

  const cambia = (fn, msg) => {
    fn(prog);
    storia = storia.slice(0, pos + 1);
    storia.push(JSON.stringify(prog));
    if (storia.length > 120) storia.shift();
    pos = storia.length - 1;
    salvaLocale(prog);
    ridisegna();
    if (msg) toast(msg, 1500);
    if (online) setTimeout(() => prepara(), 300);
  };
  const annulla = () => { if (pos > 0) { pos--; prog = JSON.parse(storia[pos]); salvaLocale(prog); ridisegna(); toast('↶ Annullato', 1000); } };
  const rifai = () => { if (pos < storia.length - 1) { pos++; prog = JSON.parse(storia[pos]); salvaLocale(prog); ridisegna(); toast('↷ Rifatto', 1000); } };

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
        try { res = await fetch(url, { signal: ctl.signal }); } finally { clearTimeout(t); }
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
  // Appena si apre lo Studio si scaricano in sottofondo i pezzi di tutto il progetto (3 alla volta).
  async function prepara() {
    const lista = [];
    prog.blocchi.forEach((b) => b.parti.forEach((p) => { const f = finestra(p); if (f) lista.push([p.brano, p.parte, f]); }));
    let i = 0;
    const lavora = async () => { while (i < lista.length && stillHere()) { const [b, pt, f] = lista[i++]; await carica(b, pt, f).catch(() => {}); } };
    await Promise.all([lavora(), lavora(), lavora()]);
  }
  function ferma() {
    sessione++;
    suonano.forEach((s) => { try { s.stop(); } catch { /* già ferma */ } });
    suonano = [];
    cancelAnimationFrame(raf);
    document.querySelectorAll('.s2-sez.suona, .s2-clip.suona, .s2-clip.carica').forEach((x) => x.classList.remove('suona', 'carica'));
    const ts = document.getElementById('s2-testina'); if (ts) ts.hidden = true;
    const pb = document.getElementById('st-play');
    if (pb) { pb.textContent = '▶'; pb.classList.remove('carica'); }
  }
  async function suona({ daBlocco = 0, soloBlocco = null, soloParte = null } = {}) {
    ferma();
    const mia = sessione;
    sblocca();
    const c = audioCtx();
    const { bpm, bat } = tempo();
    const blocchi = soloBlocco ? [soloBlocco] : prog.blocchi.slice(daBlocco);
    const lavori = [];
    let t = 0;
    for (const bl of blocchi) {
      for (const p of bl.parti) {
        if ((p.muto && !soloParte) || (soloParte && p !== soloParte)) continue;
        const f = finestra(p);
        if (f) lavori.push({ bl, p, t0: t, f });
      }
      t += bl.battute * bat;
    }
    if (!lavori.length) { toast('Niente da ascoltare: aggiungi una parte'); return; }
    // quando parte davvero il primo suono (le frasi cantate spesso iniziano dopo l'inizio della battuta):
    // si salta il silenzio, così il suono parte subito al tocco e la barra rossa parte da lì
    const attacco = (l) => {
      const d = det[l.p.brano]; const pz = pezzoDi(l.p); if (!d || !pz) return l.t0;
      const r = rapporto(d.bpm, bpm);
      return l.t0 + Math.min(l.bl.battute, Number(l.p.entra || 0)) * bat + Number(l.p.sposta || 0) * bat / 4 + (pz.da - (d.primo_tempo + pz.inizio * d.battuta)) / r;
    };
    const salto = Math.max(0, Math.min(...lavori.map(attacco)));
    const pb = document.getElementById('st-play');
    if (pb) { pb.textContent = '⏳'; pb.classList.add('carica'); }
    if (soloParte) document.querySelector(`[data-clip="${soloParte.id}"]`)?.classList.add('carica');
    const promesse = lavori.map((l) => carica(l.p.brano, l.p.parte, l.f));
    // si parte quando è pronto il primo blocco (o al massimo dopo 6 secondi)
    const primi = lavori.filter((l) => l.t0 === lavori[0].t0).map((l) => promesse[lavori.indexOf(l)].catch(() => null));
    await Promise.race([Promise.all(primi), new Promise((r) => setTimeout(r, 6000))]);
    if (mia !== sessione) return;
    if (c.state === 'suspended') await c.resume().catch(() => {});
    const errori = (await Promise.all(primi)).filter((x) => !x).length;
    if (errori === primi.length) { ferma(); toast(online ? 'Non riesco a scaricare le parti: riprova tra un attimo' : 'Il PC non risponde: è acceso? Tailscale è attivo sull\'iPhone?', 6000); return; }
    const ora = c.currentTime + 0.04 - salto;
    // un "bus" per blocco con i suoi effetti, e una catena per ogni parte (effetti, panning, volume)
    const bus = new Map(), catene = new Map();
    const inizioBlocco = new Map();
    { let acc = 0; for (const b of blocchi) { inizioBlocco.set(b.id, acc); acc += b.battute * bat; } }
    const busDi = (bl) => {
      if (bus.has(bl.id)) return bus.get(bl.id);
      const t0 = ora + inizioBlocco.get(bl.id), t1 = t0 + bl.battute * bat;
      const fade = (bl.effetti || []).find((e) => e.tipo === 'dissolvenza') || {};
      const ch = EF.catena(c, (bl.effetti || []).filter((e) => e.tipo !== 'dissolvenza'), { bat, t0, t1, volume: Number(bl.volume ?? 1),
        ent: (fade.entrata_battute || 0) * bat, usc: (fade.uscita_battute || 0) * bat });
      ch.uscita.connect(c.destination);
      bus.set(bl.id, ch);
      return ch;
    };
    const metti = (l, buf) => {
      if (mia !== sessione || !buf) return;
      const d = det[l.p.brano]; const pz = pezzoDi(l.p); if (!d || !pz) return;
      const r = rapporto(d.bpm, bpm);
      const q = (d.battuta / r) / bat;
      const tb = d.primo_tempo + pz.inizio * d.battuta;
      const lung = pz.battute * q * bat;
      const entra = Math.min(l.bl.battute, Number(l.p.entra || 0)) * bat;
      const fineBl = Math.min(l.bl.battute, Number(l.p.entra || 0) + (Number(l.p.per) || l.bl.battute)) * bat - entra;
      if (fineBl <= 0) return;
      const sposta = Number(l.p.sposta || 0) * bat / 4;
      const eff = (l.p.effetti || []).filter((e) => e.tipo !== 'tono');
      if (!catene.has(l)) {
        const t0 = ora + l.t0 + entra;
        const ch = EF.catena(c, eff.filter((e) => e.tipo !== 'chop'), { bat, t0, t1: t0 + fineBl, pan: Number(l.p.pan || 0), volume: Number(l.p.volume ?? 1) });
        ch.uscita.connect(busDi(l.bl).ingresso);
        catene.set(l, ch);
      }
      const dest = catene.get(l).ingresso;
      const chop = eff.some((e) => e.tipo === 'chop');
      for (let k = 0; k * lung < fineBl - 0.1; k++) {
        if (k && l.p.ripeti === false) break;
        const quando = ora + l.t0 + entra + sposta + k * lung + (pz.da - tb) / r;
        const durata = Math.min((pz.a - pz.da + 0.3) / r, fineBl - k * lung - (pz.da - tb) / r);
        if (durata <= 0) continue;
        const ritardo = Math.max(0, c.currentTime + 0.03 - quando);           // pezzi arrivati tardi entrano al punto giusto
        if (ritardo >= durata) continue;
        const s0 = c.createBufferSource();
        s0.buffer = buf;
        s0.playbackRate.value = r;                         // (cambia un po' anche il tono: il remix vero no)
        // parole e colpi spenti o col volume cambiato (si sentono già qui)
        const mod = [...(l.p.parole || []), ...(l.p.colpi || [])].filter((m) => m.muto || (m.volume != null && m.volume !== 1));
        if (mod.length) {
          const g = c.createGain(); s0.connect(g); g.connect(dest);
          for (const m of mod) {
            const a0 = quando + (m.da - pz.da) / r, a1 = quando + (m.a - pz.da) / r;
            if (a1 < c.currentTime) continue;
            g.gain.setValueAtTime(m.muto ? 0 : m.volume, Math.max(c.currentTime, a0));
            g.gain.setValueAtTime(1, Math.max(c.currentTime, a1));
          }
        } else s0.connect(dest);
        const off = pz.da - l.f.da;                         // il pezzo scaricato parte un filo prima
        if (chop) { s0.loop = true; s0.loopStart = off; s0.loopEnd = off + bat / 8 * r; }
        s0.start(quando + ritardo, off + ritardo * r, durata - ritardo);
        suonano.push(s0);
      }
    };
    lavori.forEach((l, i) => promesse[i].then((buf) => metti(l, buf)).catch(() => {}));
    inizioAscolto = ora; bloccoInizio = soloBlocco ? prog.blocchi.indexOf(soloBlocco) : daBlocco;
    if (pb) { pb.textContent = '⏸'; pb.classList.remove('carica'); }
    if (soloParte) { const el = document.querySelector(`[data-clip="${soloParte.id}"]`); el?.classList.remove('carica'); el?.classList.add('suona'); }
    const lunghezza = blocchi.reduce((sum, b) => sum + b.battute * bat, 0);
    const passo = () => {
      if (mia !== sessione) return;
      const tt = c.currentTime - (c.outputLatency || c.baseLatency || 0) - inizioAscolto;
      if (tt < salto) { raf = requestAnimationFrame(passo); return; }
      if (tt > lunghezza + 0.3) { ferma(); return; }
      let acc = 0, idx = bloccoInizio;
      for (const b of blocchi) { if (tt < acc + b.battute * bat) break; acc += b.battute * bat; idx++; }
      document.querySelectorAll('.s2-sez').forEach((el, i) => el.classList.toggle('suona', i === idx && !soloParte));
      const ts = document.getElementById('s2-testina');
      if (ts) {
        const [ini0] = inizi();
        const x0 = ini0.get(blocchi[0].id) || 0;
        const px = 96 + (x0 + tt / bat) * zoom;
        ts.hidden = false; ts.style.left = px + 'px';
        const sc = document.getElementById('s2-scroll');
        if (sc && !soloParte && (px > sc.scrollLeft + sc.clientWidth - 30 || px < sc.scrollLeft + 96)) sc.scrollLeft = px - 140;
      }
      const sec = Math.max(0, Math.floor(tt));
      const lab = document.getElementById('st-tempo'); if (lab) lab.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);
  }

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
        <p class="muted small-text">La base del DJ AI e il cambio di tonalità si sentono nel remix finale fatto dal PC.</p>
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
      <input id="st-q" placeholder="Cerca titolo, artista o genere…" autocomplete="off"><div id="st-lista"></div></div>`);
    const lista = s.el.querySelector('#st-lista');
    const q = s.el.querySelector('#st-q');
    let espanso = null;
    const dis = async () => {
      const t = q.value.trim().toLowerCase();
      const brani = dj.cached.brani().filter((b) => !t || `${b.titolo} ${b.artista} ${b.genere || ''}`.toLowerCase().includes(t));
      lista.innerHTML = `<ul class="list">${brani.map((b) => `
        <li class="st-canzone ${espanso === b.id ? 'aperta' : ''}">
          <div class="row-link tap" data-espandi="${esc(b.id)}"><div class="cover folder-ico" style="--h:${ctx.hue(b.genere || b.id)}">💿</div>
            <span class="txt"><span class="name">${esc(b.titolo)}</span><span class="muted small-text">${esc(b.artista)} · ${esc(b.genere || '')}${b.bpm ? ' · ' + Math.round(b.bpm) + ' BPM' : ''}</span></span></div>
          ${espanso === b.id ? `<div class="chips st-parti-cassetto">${Object.entries(PARTI).map(([k, [ico, n]]) => `<button class="st-parte" style="--c:${COLORI[k]}" data-prendi="${k}" data-brano="${esc(b.id)}"><span class="ico">${ico}</span><span class="nome">${n}</span></button>`).join('')}</div>
            <p class="muted small-text">Tocca una parte per metterla nella sezione selezionata. Tieni premuto per ascoltarla.</p>` : ''}
        </li>`).join('') || '<li class="muted small-text">Nessun brano</li>'}</ul>`;
    };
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
        const dest = sel?.tipo === 'blocco' ? sel.id : sel?.tipo === 'cella' ? sel.id : sel?.tipo === 'clip' ? clipDi(sel.id)[0]?.id : prog.blocchi[0]?.id;
        if (!dest) { toast('Prima aggiungi una sezione'); return; }
        const nuovo = { id: uid(), brano: pr.dataset.brano, parte, pezzo, volume: parte === 'vocals' ? 1.1 : 0.9, effetti: [], ripeti: true };
        s.close();
        cambia((x) => { x.blocchi.find((b) => b.id === dest).parti.push(nuovo); }, `Aggiunto in “${blocco(dest).nome}” ✓`);
        sel = { tipo: 'clip', id: nuovo.id }; ridisegna();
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
        suona({ soloBlocco: blocco0, soloParte: blocco0.parti[0] });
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
      if (m === 'elimina' && await confirmSheet(`Eliminare il progetto “${prog.nome}”? I remix già creati restano.`, 'Elimina')) { eliminaProgetto(prog.id); ferma(); document.body.classList.remove('s2-attivo'); location.hash = '#/remix'; }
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
  const inizi = () => { const m = new Map(); let acc = 0; prog.blocchi.forEach((b) => { m.set(b.id, acc); acc += b.battute; }); return [m, acc]; };
  const corsie = () => {
    const m = [];
    prog.blocchi.forEach((b) => b.parti.forEach((p) => { const k = p.brano + '|' + p.parte; if (!m.some((x) => x.k === k)) m.push({ k, brano: p.brano, parte: p.parte }); }));
    corsieExtra.forEach((x) => { if (!m.some((y) => y.k === x.k)) m.push(x); });
    return m;
  };
  const clipDi = (id) => { for (const b of prog.blocchi) { const p = b.parti.find((x) => x.id === id); if (p) return [b, p]; } return [null, null]; };
  const blocco = (id) => prog.blocchi.find((b) => b.id === id);
  // Su cosa agiscono i comandi: la sezione/il pezzo toccato, alcune sezioni o tutta la canzone
  const bloccoSel = () => sel?.tipo === 'clip' ? clipDi(sel.id)[0]?.id : sel?.id;
  const bloccoIds = () => {
    const b0 = bloccoSel();
    if (ambito === 'tutto') return prog.blocchi.map((b) => b.id);
    if (ambito === 'alcune') return prog.blocchi.map((b) => b.id).filter((id) => id === b0 || sezScelte.has(id));
    return [b0];
  };
  const bersagli = (pr = prog) => {      // [pezzo, sezione] su cui agire quando è selezionato un pezzo
    const [, p0] = clipDi(sel.id); if (!p0) return [];
    if (ambito === 'qui') return pr.blocchi.flatMap((b) => b.parti.filter((x) => x.id === p0.id).map((x) => [x, b]));
    const ids = bloccoIds();
    return pr.blocchi.filter((b) => ids.includes(b.id)).flatMap((b) => b.parti.filter((x) => x.brano === p0.brano && x.parte === p0.parte).map((x) => [x, b]));
  };
  // applica a un'altra lista solo gli effetti cambiati (aggiunti, tolti o regolati) nella lista mostrata
  const chiaveEff = (e) => (e.tipo === 'sweep' ? 'sweep_su' : e.tipo);
  const deltaEff = (vecchia, nuova, lista) => {
    const v = new Map(vecchia.map((e) => [chiaveEff(e), e])), n = new Map(nuova.map((e) => [chiaveEff(e), e]));
    let out = (lista || []).map((e) => ({ ...e }));
    for (const [k, e] of n) { const o = v.get(k); if (!o || JSON.stringify(o) !== JSON.stringify(e)) { out = out.filter((x) => chiaveEff(x) !== k); out.push({ ...e }); } }
    for (const k of v.keys()) if (!n.has(k)) out = out.filter((x) => chiaveEff(x) !== k);
    return out;
  };
  const tipoSel = () => {
    if (!sel) return 'mix';
    if (sel.tipo === 'clip') { const [, p] = clipDi(sel.id); if (!p) { sel = null; return 'mix'; } return p.parte === 'vocals' ? 'voce' : 'strumento'; }
    if (sel.tipo === 'blocco' && !blocco(sel.id)) { sel = null; return 'mix'; }
    return sel.tipo;
  };
  const SCHEDE = {
    mix: [['mix', 'Mix']],
    blocco: [['blocco', 'Sezione'], ['effetti', 'Effetti'], ['suoni', 'Suoni'], ['passaggio', 'Passaggio']],
    voce: [['pezzo', 'Pezzo'], ['parole', 'Parole'], ['note', 'Note'], ['effetti', 'Effetti'], ['posizione', 'Posizione'], ['volume', 'Volume']],
    strumento: [['pezzo', 'Pezzo'], ['colpi', 'Colpi'], ['effetti', 'Effetti'], ['posizione', 'Posizione'], ['volume', 'Volume']],
    cella: [['aggiungi', 'Aggiungi']],
  };
  const NOTE_NOMI = ['Do', 'Do#', 'Re', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Lab', 'La', 'Sib', 'Si'];
  const nomeNota = (m) => `${NOTE_NOMI[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
  const durataMix = () => { const [, tot] = inizi(); return Math.round(tot * 240 / tempo().bpm); };
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

  // ---------------- disegno (solo le zone che cambiano, tenendo le posizioni)
  function ridisegna() {
    if (!stillHere()) return;
    if (!document.getElementById('s2')) { struttura(); }
    const sc = document.getElementById('s2-scroll'), co = document.getElementById('s2-cont');
    const [sx, sy, cy] = [sc?.scrollLeft || 0, sc?.scrollTop || 0, co?.scrollTop || 0];
    disegnaTop(); disegnaLinea(); disegnaIspettore();
    const sc2 = document.getElementById('s2-scroll'), co2 = document.getElementById('s2-cont');
    if (sc2) { sc2.scrollLeft = sx; sc2.scrollTop = sy; }
    if (co2) co2.scrollTop = cy;
  }
  function struttura() {
    app.innerHTML = `<div class="s2" id="s2">
      <header class="s2-top" id="s2-top"></header>
      <div class="s2-scroll" id="s2-scroll"></div>
      <section class="s2-isp" id="s2-isp" style="height:${altezza}px">
        <div class="s2-maniglia" id="s2-man" aria-label="Trascina per allargare"><span></span></div>
        <div class="s2-trasp">
          <button class="play" id="st-play" data-azione="play" aria-label="Ascolta">▶</button>
          <span id="st-tempo" class="muted small-text">0:00</span>
          <button class="s2-agg" data-azione="cassetto">＋ Aggiungi</button>
          <button class="round" data-azione="annulla" aria-label="Annulla">↶</button>
          <button class="round" data-azione="rifai" aria-label="Rifai">↷</button>
          <button class="st-claude" data-azione="claude" aria-label="Chiedi a Claude">✨</button>
        </div>
        <div class="s2-sel" id="s2-sel"></div>
        <nav class="s2-schede" id="s2-schede"></nav>
        <div class="s2-amb" id="s2-amb"></div>
        <div class="s2-cont" id="s2-cont"></div>
      </section>
    </div>`;
    document.body.style.setProperty('--isp-h', altezza + 'px');
    gesti();
  }
  function disegnaTop() {
    const { bpm } = tempo();
    document.getElementById('s2-top').innerHTML = `
      <button class="round" data-azione="esci" aria-label="Indietro">←</button>
      <button class="st-nome" data-azione="rinomina">${esc(prog.nome || 'Mix')}<small>${mmss(durataMix())} · ${prog.blocchi.length} sezioni</small></button>
      <button class="pill on" data-azione="tempo">♩ ${Math.round(bpm)}${prog.stile ? ' · ' + esc(ctx.nomeStile(prog.stile)) : ''}</button>
      <button class="round st-menu" data-azione="menu" aria-label="Altro">⋯</button>
      <button class="st-crea" data-azione="crea">Crea</button>`;
    const pb = document.querySelector('[data-azione="annulla"]'); if (pb) pb.disabled = pos <= 0;
    const rb = document.querySelector('[data-azione="rifai"]'); if (rb) rb.disabled = pos >= storia.length - 1;
  }
  function disegnaLinea() {
    const [ini, tot] = inizi();
    const lanes = corsie();
    const px = zoom;
    const tacche = []; for (let b = 0; b <= tot; b += 4) tacche.push(`<span class="s2-tacca" style="left:${b * px}px">${b + 1}</span>`);
    const riga = (etic, area, extra = '', k = '') => `<div class="s2-riga ${extra}"><div class="s2-etic" ${k ? `data-etic="${esc(k)}"` : ''}>${etic}</div><div class="s2-area" style="width:${tot * px + 40}px">${area}</div></div>`;
    const ids = sel && ambito !== 'qui' && sel.tipo !== 'cella' ? new Set(bloccoIds()) : new Set();
    const bers = sel?.tipo === 'clip' && ambito !== 'qui' ? new Set(bersagli().map(([x]) => x.id)) : new Set();
    const sezioni = prog.blocchi.map((b) => `<div class="s2-sez ${sel?.tipo === 'blocco' && sel.id === b.id ? 'sel' : ''} ${ids.has(b.id) ? 'scelta' : ''}" data-blocco="${esc(b.id)}" style="left:${ini.get(b.id) * px}px;width:${b.battute * px}px">
      <span class="nome">${esc(b.nome)}</span><small>${b.battute}</small>${(b.effetti || []).length || (b.suoni || []).length ? '<i>✨</i>' : ''}<span class="s2-bordo" data-bordo="${esc(b.id)}"></span></div>`).join('');
    const clipHtml = (b, p) => {
      const x = (ini.get(b.id) + Number(p.entra || 0)) * px;
      const n = Math.max(0.5, Math.min(b.battute - Number(p.entra || 0), Number(p.per) || b.battute));
      const mod = (p.parole || []).length + (p.colpi || []).length + (p.note || []).filter((x) => x.semitoni).length;
      const ic = (p.effetti || []).map((e) => EF.ICONA[e.tipo] || '').join('');
      const gemelli = b.parti.filter((y) => y.brano === p.brano && y.parte === p.parte);
      const gi = gemelli.indexOf(p), gn = gemelli.length;
      const alto = gn > 1 ? `top:${4 + gi * Math.floor(50 / gn)}px;bottom:auto;height:${Math.floor(50 / gn) - 2}px;` : '';
      return `<div class="s2-clip ${bers.has(p.id) && p.id !== sel?.id ? 'bersaglio' : ''} ${gn > 1 ? 'fitto' : ''} ${p.muto ? 'muto' : ''} ${sel?.tipo === 'clip' && sel.id === p.id ? 'sel' : ''}" data-clip="${esc(p.id)}" style="left:${x}px;width:${n * px - 2}px;${alto}--c:${COLORI[p.parte] || 0}">
        <span>${esc(nomePezzo(p))}</span>${ic || mod ? `<small>${ic}${mod ? ' ✎' + mod : ''}</small>` : ''}</div>`;
    };
    const corsieHtml = lanes.map((l) => {
      const celle = prog.blocchi.map((b) => `<div class="s2-cella ${sel?.tipo === 'cella' && sel.id === b.id && sel.corsia === l.k ? 'sel' : ''}" data-cella="${esc(b.id)}" data-corsia="${esc(l.k)}" style="left:${ini.get(b.id) * px}px;width:${b.battute * px}px"></div>`).join('');
      const clips = prog.blocchi.flatMap((b) => b.parti.filter((p) => p.brano + '|' + p.parte === l.k).map((p) => clipHtml(b, p))).join('');
      const [ico, nome] = PARTI[l.parte] || ['•', l.parte];
      return riga(`<span class="ico" style="--c:${COLORI[l.parte]}">${ico}</span><span class="t"><b>${esc(titolo(l.brano))}</b><small>${nome}</small></span>`, celle + clips, '', l.k);
    }).join('');
    const baseHtml = prog.stile ? riga(`<span class="ico" style="--c:170">🎛️</span><span class="t"><b>Base DJ AI</b><small>${esc(ctx.nomeStile(prog.stile))}</small></span>`,
      prog.blocchi.map((b) => `<div class="s2-clip base ${b.base === 'silenzio' ? 'muto' : ''}" data-blocco="${esc(b.id)}" style="left:${ini.get(b.id) * px}px;width:${b.battute * px - 2}px;--c:170"><span>${esc((BASI.find((x) => x[0] === b.base) || ['', 'Pieno'])[1])}</span></div>`).join('')) : '';
    document.getElementById('s2-scroll').innerHTML = `<div class="s2-tela" style="--px:${px}px">
      ${riga('<span class="muted small-text">battute</span>', tacche.join('') + sezioni, 'righello')}
      ${corsieHtml || riga('', '<div class="s2-vuoto">Tocca “＋ Aggiungi” per mettere la prima parte</div>')}
      ${baseHtml}
      <div class="s2-testina" id="s2-testina" hidden></div>
    </div>`;
  }
  function disegnaIspettore() {
    const t = tipoSel();
    const tabs = SCHEDE[t];
    if (!tabs.some(([k]) => k === scheda[t])) scheda[t] = tabs[0][0];
    let titoloSel = '<span class="muted">Niente selezionato: tocca una sezione o un pezzo</span>';
    if (t === 'blocco') { const b = blocco(sel.id); titoloSel = ambito === 'qui' ? `<b>${esc(b.nome)}</b> <span class="muted small-text">sezione · ${b.battute} battute</span>` : `<b>${ambito === 'tutto' ? 'Tutta la canzone' : bloccoIds().map((id) => esc(blocco(id).nome)).join(' + ')}</b> <span class="muted small-text">${bloccoIds().length} sezioni</span>`; }
    if (t === 'voce' || t === 'strumento') { const [b, p] = clipDi(sel.id); titoloSel = `<span class="ico" style="--c:${COLORI[p.parte]}">${PARTI[p.parte][0]}</span> <b>${esc(titolo(p.brano))}</b> <span class="muted small-text">${PARTI[p.parte][1]} · ${ambito === 'tutto' ? 'tutta la canzone' : ambito === 'alcune' ? `${bloccoIds().length} sezioni` : `in “${esc(b.nome)}”`}</span>${p.muto ? ' <span class="badge">spenta</span>' : ''}`; }
    if (t === 'cella') { const [, part] = sel.corsia.split('|'); titoloSel = `<b>${esc(titolo(sel.corsia.split('|')[0]))}</b> <span class="muted small-text">${PARTI[part][1]} · in “${esc(blocco(sel.id).nome)}”</span>`; }
    document.getElementById('s2-sel').innerHTML = titoloSel + (sel ? ' <button class="link" data-azione="desel">✕</button>' : '');
    document.getElementById('s2-schede').innerHTML = tabs.length > 1 ? tabs.map(([k, n]) => `<button class="${scheda[t] === k ? 'on' : ''}" data-scheda="${k}">${n}</button>`).join('') : '';
    const conAmbito = ['blocco', 'voce', 'strumento'].includes(t) && !['parole', 'note', 'colpi'].includes(scheda[t]);
    document.getElementById('s2-amb').innerHTML = conAmbito ? ambitoHtml(t) : '';
    const cont = document.getElementById('s2-cont');
    cont.innerHTML = contenuto(t, scheda[t]);
    if (t === 'voce' && scheda.voce === 'note') caricaAnalisi('note');
    if (t === 'strumento' && scheda.strumento === 'colpi') caricaAnalisi('colpi');
  }

  function ambitoHtml(t) {
    const b0 = bloccoSel();
    const qui = 'Solo qui';
    let info = '';
    if (ambito !== 'qui') {
      const ids = bloccoIds();
      if (t === 'blocco') info = `Le modifiche valgono per <b>${ids.length} ${ids.length === 1 ? 'sezione' : 'sezioni'}</b>`;
      else {
        const n = bersagli().length, manca = ids.length - new Set(bersagli().map(([, b]) => b.id)).size;
        info = `Le modifiche valgono per <b>${n} ${n === 1 ? 'pezzo' : 'pezzi'}</b> di questa traccia${manca ? ` · in ${manca} ${manca === 1 ? 'sezione manca' : 'sezioni manca'}: <button class="link" data-clip-az="metti">mettilo</button>` : ''}`;
      }
    }
    return `<div class="chips s2-amb-scelta">${[['qui', qui], ['alcune', 'Alcune sezioni'], ['tutto', 'Tutta la canzone']].map(([v, l]) => `<button class="chip ${ambito === v ? 'on' : ''}" data-ambito="${v}">${l}</button>`).join('')}</div>
      ${ambito === 'alcune' ? `<div class="chips s2-amb-sez">${prog.blocchi.map((b) => `<button class="chip ${b.id === b0 || sezScelte.has(b.id) ? 'on' : ''}" data-ambito-sez="${esc(b.id)}" ${b.id === b0 ? 'disabled' : ''}>${b.id === b0 ? '✓ ' : ''}${esc(b.nome)}</button>`).join('')}</div>` : ''}
      ${info ? `<p class="s2-amb-info">${info}${ambito === 'alcune' ? ' · tocca le sezioni qui sopra o nella riga in alto' : ''}</p>` : ''}`;
  }

  // ---------------- contenuto delle schede
  const sez = (titolo2, corpo) => `<div class="s2-gruppo"><h4>${titolo2}</h4>${corpo}</div>`;
  function contenuto(t, k) {
    if (t === 'mix') return mixHtml();
    if (t === 'cella') return cellaHtml();
    if (t === 'blocco') return bloccoHtml(blocco(sel.id), k);
    const [b, p] = clipDi(sel.id);
    if (k === 'pezzo') return pezzoHtml(p);
    if (k === 'parole') return paroleHtml(p);
    if (k === 'note') return '<div id="s2-note"><p class="muted small-text">Cerco le note cantate…</p></div>';
    if (k === 'colpi') return '<div id="s2-colpi"><p class="muted small-text">Cerco i colpi e le note…</p></div>';
    if (k === 'effetti') return `<div class="eff-box" data-eff-clip="1">${EF.pannello(p.effetti || [], aperti, 'p')}</div>`;
    if (k === 'posizione') return posizioneHtml(b, p);
    if (k === 'volume') return volumeHtml(p);
    return '';
  }
  const aperti = new Set();
  function mixHtml() {
    const [ini] = inizi();
    return sez('Sezioni del mix', `<ul class="list s2-lista">${prog.blocchi.map((b) => `<li class="tap" data-vai-blocco="${esc(b.id)}"><span class="txt"><span class="name">${esc(b.nome)}</span><span class="muted small-text">dalla battuta ${ini.get(b.id) + 1} · ${b.battute} battute · ${b.parti.length} pezzi</span></span></li>`).join('')}</ul>
      <button class="small" data-azione="nuovo-blocco">＋ Nuova sezione</button>`)
      + sez('Tempo e stile', `<button class="small" data-azione="tempo">♩ Velocità, tonalità e base del DJ AI</button>`)
      + `<p class="muted small-text">Tocca una sezione (riga in alto) o un pezzo colorato per vederne i comandi. Tieni premuto per ascoltare, e muovi il dito per spostare. Pizzica la linea del tempo per ingrandire, trascina il bordo destro di una sezione per allungarla.</p>`;
  }
  function cellaHtml() {
    const [brano, parte] = sel.corsia.split('|');
    const d = det[brano] || {};
    const opz = parte === 'vocals'
      ? [['ritornello', '🔁 Ritornello'], ...(d.strofe || []).map((x, i) => [`strofa${i + 1}`, `Strofa ${i + 1}`])]
      : [['zona:ritornello', 'Battute del ritornello'], ...(d.strofe || []).slice(0, 4).map((x, i) => [`zona:strofa${i + 1}`, `Battute strofa ${i + 1}`]), ['tutto', 'Dall\'inizio']];
    return sez(`Metti ${PARTI[parte][1].toLowerCase()} di “${esc(titolo(brano))}” in questa sezione`,
      `<div class="chips">${opz.map(([v, n]) => `<button class="chip" data-metti="${v}">${n}</button>`).join('')}</div>`);
  }
  function bloccoHtml(bl, k) {
    const i = prog.blocchi.indexOf(bl);
    if (k === 'blocco') return sez('Durata', `<div class="row"><button class="small" data-batt="-2">−</button><b>${bl.battute} battute</b><button class="small" data-batt="2">+</button>
        <button class="small" data-batt="-${bl.battute > 8 ? 8 : 0}">−8</button><button class="small" data-batt="8">+8</button></div>`)
      + sez('Volume', `<label class="st-slider">Sezione <input type="range" min="0" max="1.5" step="0.05" value="${bl.volume ?? 1}" data-campo-b="volume"> <b>${Math.round((bl.volume ?? 1) * 100)}%</b></label>
        <div class="row"><button class="small" data-volb="-0.1">🔉 Abbassa</button><button class="small" data-volb="0.1">🔊 Alza</button></div>
        ${prog.stile ? `<label class="st-slider">Base DJ AI <input type="range" min="0" max="1.2" step="0.05" value="${bl.vol_base ?? 0.9}" data-campo-b="vol_base"></label>
          <div class="chips">${BASI.map(([v, l]) => `<button class="chip ${bl.base === v ? 'on' : ''}" data-base="${v}">${l}</button>`).join('')}</div>` : ''}`)
      + sez('Sezione', `<div class="row">
        <button class="small" data-sezione="ascolta">▶ Ascolta</button><button class="small" data-sezione="rinomina">Rinomina</button>
        <button class="small" data-sezione="duplica">Duplica</button>
        <button class="small" data-sezione="sx" ${i ? '' : 'disabled'}>◀ Sposta</button><button class="small" data-sezione="dx" ${i < prog.blocchi.length - 1 ? '' : 'disabled'}>Sposta ▶</button>
        <button class="small danger-t" data-sezione="elimina">Elimina</button></div>`);
    if (k === 'effetti') return `<div class="eff-box" data-eff-sez="1">${EF.pannello((bl.effetti || []).filter((e) => e.tipo !== 'dissolvenza'), aperti, 'b')}</div>`;
    if (k === 'suoni') {
      const s = new Map((bl.suoni || []).map((x) => [x.tipo, x]));
      return sez('Suoni speciali', `<p class="muted small-text">Scegli dove: all'inizio o alla fine della sezione.</p>
        ${[['riser', '🚀 Riser'], ['impatto', '💥 Impatto'], ['sirena', '🚨 Sirena'], ['tromba', '📯 Tromba']].map(([t2, n]) => `<div class="row s2-suono"><span>${n}</span>
          ${['no', 'inizio', 'fine'].map((d) => `<button class="chip ${(s.get(t2)?.dove || 'no') === d ? 'on' : ''}" data-suono="${t2}|${d}">${d === 'no' ? 'No' : d === 'inizio' ? 'Inizio' : 'Fine'}</button>`).join('')}
          ${s.has(t2) ? `<input type="range" min="0.1" max="1.2" step="0.05" value="${s.get(t2).volume ?? 0.6}" data-suono-vol="${t2}">` : ''}</div>`).join('')}`);
    }
    if (k === 'passaggio') {
      const f = (bl.effetti || []).find((e) => e.tipo === 'dissolvenza') || {};
      return sez('Entra piano', `<div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${(f.entrata_battute || 0) === v ? 'on' : ''}" data-fade="entrata_battute|${v}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>`)
        + sez('Esce piano', `<div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${(f.uscita_battute || 0) === v ? 'on' : ''}" data-fade="uscita_battute|${v}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>`)
        + sez('Passaggio alla sezione dopo', `<div class="chips">${[['nessuna', 'Nessuno'], ['stop', '⏹ Stop giradischi'], ['eco', '◌ Eco che sfuma'], ['riverbero', '≋ Coda di riverbero'], ['roll', '⟳ Roll'], ['filtro', '↘ Filtro che si chiude']].map(([v, n]) => `<button class="chip ${(bl.transizione || 'nessuna') === v ? 'on' : ''}" data-trans="${v}">${n}</button>`).join('')}</div>`);
    }
    return '';
  }
  function pezzoHtml(p) {
    const d = det[p.brano] || {}; const z = p.pezzo || {};
    const voce = p.parte === 'vocals';
    const pre = voce ? 'voce' : 'zona';
    return sez('Che pezzo usare', `<div class="chips">
        ${d.ritornello ? `<button class="chip ${z[pre] === 'ritornello' || z.voce === 'ritornello' ? 'on' : ''}" data-pz="${pre}:ritornello">🔁 Ritornello</button>` : ''}
        ${(d.strofe || []).map((x, i) => `<button class="chip ${z[pre] === 'strofa' + (i + 1) || z.voce === 'strofa' + (i + 1) ? 'on' : ''}" data-pz="${pre}:strofa${i + 1}">Strofa ${i + 1}</button>`).join('')}
        <button class="chip ${!p.pezzo ? 'on' : ''}" data-pz="tutto">Dall'inizio</button></div>`)
      + ((d.righe || []).length ? sez('Oppure scegli le frasi', `<p class="muted small-text">Tocca la prima e l'ultima frase.</p>
        <ul class="list st-righe">${d.righe.map((r, i) => `<li class="tap" data-riga="${i}"><span class="muted small-text">${mmss(r.da)}</span> ${esc(r.testo)}</li>`).join('')}</ul>`) : '')
      + sez('Oppure scegli le battute', `<div class="row">dalla <input type="number" min="0" max="${d.battute || 200}" value="${z.battute?.[0] ?? 0}" id="s2-b0" class="st-num"> alla
        <input type="number" min="1" max="${d.battute || 200}" value="${z.battute?.[1] ?? 8}" id="s2-b1" class="st-num"><button class="small" data-pz="battute">Usa</button></div>
        <p class="muted small-text">Il brano ha ${d.battute || '?'} battute a ${Math.round(d.bpm || 0)} BPM.</p>`);
  }
  // Parole del pezzo, una per una
  const paroleDel = (p) => { const d = det[p.brano]; const pz = pezzoDi(p); if (!d?.parole || !pz) return []; return d.parole.filter((w) => w.da >= pz.da - 0.12 && w.a <= pz.a + 0.25); };
  const modW = (p, i) => (p.parole || []).find((x) => x.i === i);
  function paroleHtml(p) {
    const ws = paroleDel(p);
    if (!ws.length) return '<p class="muted small-text">In questo pezzo non ci sono parole riconosciute (oppure il testo non è ancora stato trascritto: serve il PC acceso).</p>';
    const azioni = selW.size ? `<div class="s2-azioni">
      <span class="muted small-text">${selW.size} ${selW.size === 1 ? 'parola' : 'parole'}</span>
      <button class="chip" data-w="ascolta">▶</button>
      <button class="chip" data-w="muto">🔇 Spegni / riaccendi</button>
      <button class="chip" data-w="ripeti|2">×2</button><button class="chip" data-w="ripeti|3">×3</button><button class="chip" data-w="ripeti|4">×4</button><button class="chip" data-w="ripeti|0">×1</button>
      <button class="chip" data-w="tono|-1">♭</button><button class="chip" data-w="tono|1">♯</button>
      <button class="chip" data-w="sposta|-1">◀ ¼</button><button class="chip" data-w="sposta|1">¼ ▶</button>
      <button class="chip" data-w="volume|-0.2">vol −</button><button class="chip" data-w="volume|0.2">vol +</button>
      <button class="chip" data-w="eff|eco">◌ Eco</button><button class="chip" data-w="eff|riverbero">≋ Riverbero</button><button class="chip" data-w="eff|radio">📻 Radio</button><button class="chip" data-w="eff|distorsione">🔥 Sporca</button>
      <button class="chip" data-w="solo">✂ Usa solo queste</button><button class="chip" data-w="reset">↺ Togli modifiche</button><button class="chip" data-w="nessuna">Deseleziona</button>
    </div>` : '<p class="muted small-text">Tocca le parole per selezionarle (anche più di una), tieni premuto per ascoltarne una. Le modifiche si sentono nel remix finale; spegnere e volume anche qui.</p>';
    return azioni + `<div class="s2-parole">${ws.map((w) => {
      const m = modW(p, w.i) || {};
      const segni = [m.ripeti > 1 ? `×${m.ripeti}` : '', m.tono ? (m.tono > 0 ? '+' : '') + m.tono : '', m.sposta ? '↔' : '', (m.effetti || []).map((e) => EF.ICONA[e.tipo]).join(''), m.volume && m.volume !== 1 ? `${Math.round(m.volume * 100)}%` : ''].filter(Boolean).join(' ');
      return `<button class="s2-parola ${selW.has(w.i) ? 'sel' : ''} ${m.muto ? 'muto' : ''} ${segni ? 'mod' : ''}" data-parola="${w.i}">${esc(w.p)}${segni ? `<small>${esc(segni)}</small>` : ''}</button>`;
    }).join('')}</div>`;
  }
  function posizioneHtml(b, p) {
    const tono = (p.effetti || []).find((e) => e.tipo === 'tono')?.semitoni || 0;
    return sez('Quando entra', `<div class="row"><span class="muted small-text">Dopo</span><button class="small" data-pos="entra|-1">−</button><b>${p.entra || 0} batt.</b><button class="small" data-pos="entra|1">+</button></div>`)
      + sez('Quanto dura', `<div class="chips">${[0, 1, 2, 4, 8, 16].map((v) => `<button class="chip ${(p.per || 0) === v ? 'on' : ''}" data-per="${v}">${v ? v + ' batt.' : 'Tutta la sezione'}</button>`).join('')}</div>
        <label class="check st-rip"><input type="checkbox" data-campo-p="ripeti" ${p.ripeti !== false ? 'checked' : ''}> Ripeti il pezzo per tutta la durata</label>`)
      + sez('Spostamento fine', `<div class="row"><button class="small" data-pos="sposta|-1">◀ ¼</button><b>${(p.sposta || 0) > 0 ? '+' : ''}${p.sposta || 0}/4 di battito</b><button class="small" data-pos="sposta|1">¼ ▶</button></div>`)
      + sez('Sinistra / destra', `<label class="st-slider">S <input type="range" min="-1" max="1" step="0.1" value="${p.pan || 0}" data-campo-p="pan"> D</label>`)
      + sez('Tono di tutto il pezzo', `<div class="row"><button class="small" data-tono="-1">−</button><b>${tono > 0 ? '+' : ''}${tono} semitoni</b><button class="small" data-tono="1">+</button></div>`)
      + sez('Spostalo in un\'altra sezione', `<div class="chips">${prog.blocchi.map((x) => `<button class="chip ${x === b ? 'on' : ''}" data-in-sezione="${esc(x.id)}">${esc(x.nome)}</button>`).join('')}</div>`);
  }
  function volumeHtml(p) {
    return sez('Volume', `<label class="st-slider"><input type="range" min="0" max="1.5" step="0.05" value="${p.volume ?? 1}" data-campo-p="volume"> <b>${Math.round((p.volume ?? 1) * 100)}%</b></label>
        <div class="row"><button class="small" data-vol="-0.1">🔉 Abbassa</button><button class="small" data-vol="0.1">🔊 Alza</button></div>`)
      + sez('Pezzo', `<div class="row"><button class="small" data-clip-az="ascolta">▶ Ascolta da solo</button>
        <button class="small" data-clip-az="muto">${p.muto ? '🔈 Riaccendi' : '🔇 Spegni'}</button>
        ${ambito === 'qui' ? '<button class="small" data-clip-az="tutte">Metti in tutte le sezioni</button>' : '<button class="small" data-clip-az="metti">Metti dove manca</button>'}
        <button class="small danger-t" data-clip-az="togli">${ambito === 'qui' ? 'Togli dal mix' : 'Togli da queste sezioni'}</button></div>`);
  }

  // ---------------- note cantate e colpi (chiesti al PC)
  async function caricaAnalisi(tipo) {
    const [, p] = clipDi(sel.id); const pz = pezzoDi(p); if (!pz) return;
    const k = `${p.brano}|${p.parte}|${pz.da.toFixed(2)}|${pz.a.toFixed(2)}`;
    let a = analisi.get(k);
    if (!a) {
      if (!online) { const el = document.getElementById(tipo === 'note' ? 's2-note' : 's2-colpi'); if (el) el.innerHTML = '<p class="muted small-text">Serve il PC acceso.</p>'; return; }
      try { a = await dj.analisiPezzo(p.brano, p.parte, pz.da, pz.a); analisi.set(k, a); } catch { return; }
    }
    if (tipo === 'note') disegnaNote(p, a.note || []); else disegnaColpi(p, a.colpi || []);
  }
  function disegnaNote(p, note) {
    const el = document.getElementById('s2-note'); if (!el) return;
    if (!note.length) { el.innerHTML = '<p class="muted small-text">Nessuna nota cantata trovata in questo pezzo.</p>'; return; }
    const mod = new Map((p.note || []).map((x) => [x.da.toFixed(3), x]));
    const mi = Math.min(...note.map((n) => n.midi)) - 2, ma = Math.max(...note.map((n) => n.midi)) + 2;
    const t0 = note[0].da, sc = 90;
    const ws = paroleDel(p);
    el.innerHTML = (selN.size ? `<div class="s2-azioni"><span class="muted small-text">${selN.size} ${selN.size === 1 ? 'nota' : 'note'}</span>
        <button class="chip" data-n="ascolta">▶</button><button class="chip" data-n="-1">▼ semitono</button><button class="chip" data-n="1">▲ semitono</button>
        <button class="chip" data-n="-12">▼ ottava</button><button class="chip" data-n="12">▲ ottava</button><button class="chip" data-n="0">↺ Riporta</button><button class="chip" data-n="nessuna">Deseleziona</button></div>`
      : '<p class="muted small-text">Ogni rettangolo è una nota cantata. Toccale per sceglierle, poi alzale o abbassale. Si sente nel remix finale.</p><button class="chip" data-n="tutte">Seleziona tutte</button>')
      + `<div class="s2-rullo"><div class="s2-rullo-tela" style="width:${(note.at(-1).a - t0) * sc + 60}px;height:${(ma - mi) * 9 + 40}px">
        ${ws.map((w) => `<span class="s2-rullo-parola" style="left:${(w.da - t0) * sc}px">${esc(w.p)}</span>`).join('')}
        ${note.map((n) => { const m = mod.get(n.da.toFixed(3)); const s = m?.semitoni || 0; return `<button class="s2-nota ${selN.has(n.da.toFixed(3)) ? 'sel' : ''} ${s ? 'mod' : ''}" data-nota="${n.da.toFixed(3)}" style="left:${(n.da - t0) * sc}px;width:${Math.max(10, (n.a - n.da) * sc)}px;top:${(ma - (n.midi + s)) * 9 + 22}px">${nomeNota(n.midi + s)}${s ? `<small>${s > 0 ? '+' : ''}${s}</small>` : ''}</button>`; }).join('')}
      </div></div>`;
    el._note = note;
  }
  function disegnaColpi(p, colpi) {
    const el = document.getElementById('s2-colpi'); if (!el) return;
    if (!colpi.length) { el.innerHTML = '<p class="muted small-text">Nessun colpo trovato in questo pezzo.</p>'; return; }
    const mod = new Map((p.colpi || []).map((x) => [x.da.toFixed(3), x]));
    const t0 = colpi[0].da, sc = 70;
    el.innerHTML = (selC.size ? `<div class="s2-azioni"><span class="muted small-text">${selC.size} ${selC.size === 1 ? 'colpo' : 'colpi'}</span>
        <button class="chip" data-c="ascolta">▶</button><button class="chip" data-c="muto">🔇 Spegni / riaccendi</button>
        <button class="chip" data-c="ripeti|2">×2</button><button class="chip" data-c="ripeti|3">×3</button><button class="chip" data-c="ripeti|4">×4</button><button class="chip" data-c="ripeti|0">×1</button>
        <button class="chip" data-c="volume|-0.25">vol −</button><button class="chip" data-c="volume|0.25">vol +</button>
        <button class="chip" data-c="reset">↺ Togli modifiche</button><button class="chip" data-c="nessuna">Deseleziona</button></div>`
      : '<p class="muted small-text">Ogni barra è un colpo o una nota. Toccali per sceglierli; tieni premuto per ascoltarne uno.</p>')
      + `<div class="chips"><button class="chip" data-c="sel|1">Tutti</button><button class="chip" data-c="sel|2">Uno sì e uno no</button><button class="chip" data-c="sel|4">Uno ogni 4</button><button class="chip" data-c="sel|forti">Solo i forti</button></div>
      <div class="s2-rullo"><div class="s2-colpi-tela" style="width:${(colpi.at(-1).a - t0) * sc + 30}px">
        ${colpi.map((c, i) => { const m = mod.get(c.da.toFixed(3)) || {}; return `<button class="s2-colpo ${selC.has(c.da.toFixed(3)) ? 'sel' : ''} ${m.muto ? 'muto' : ''} ${m.ripeti > 1 || (m.volume && m.volume !== 1) ? 'mod' : ''}" data-colpo="${c.da.toFixed(3)}" style="left:${(c.da - t0) * sc}px;width:${Math.max(8, (c.a - c.da) * sc - 2)}px"><i style="height:${Math.round(20 + c.forza * 70)}%"></i>${m.ripeti > 1 ? `<small>×${m.ripeti}</small>` : ''}</button>`; }).join('')}
      </div></div>`;
    el._colpi = colpi;
  }

  // ---------------- modifiche a parole, note, colpi
  const conUno = (fn, msg) => cambia((pr) => { for (const b of pr.blocchi) { const x = b.parti.find((y) => y.id === sel.id); if (x) fn(x, b); } }, msg);
  const conClip = (fn, msg) => { const n = bersagli().length; cambia((pr) => { for (const [x, b] of bersagli(pr)) fn(x, b); }, msg || (n > 1 ? `Fatto su ${n} pezzi` : '')); };
  function azioneParole(az) {
    const [, p] = clipDi(sel.id);
    const ws = paroleDel(p).filter((w) => selW.has(w.i));
    if (az === 'nessuna') { selW.clear(); disegnaIspettore(); return; }
    if (az === 'ascolta') { if (ws.length) suonaRegione(p.brano, 'vocals', ws[0].da, ws.at(-1).a); return; }
    if (!ws.length) return;
    if (az === 'solo') { conUno((x) => { x.pezzo = { da: ws[0].da, a: ws.at(-1).a }; }, 'Il pezzo ora sono solo queste parole'); selW.clear(); return; }
    const [tipo, val] = az.split('|');
    conUno((x) => {
      x.parole = x.parole || [];
      for (const w of ws) {
        let m = x.parole.find((y) => y.i === w.i);
        if (!m) { m = { i: w.i, p: w.p, da: w.da, a: w.a }; x.parole.push(m); }
        if (tipo === 'muto') m.muto = !m.muto;
        if (tipo === 'ripeti') m.ripeti = +val > 1 ? +val : undefined;
        if (tipo === 'tono') m.tono = Math.max(-12, Math.min(12, (m.tono || 0) + +val)) || undefined;
        if (tipo === 'sposta') m.sposta = Math.max(-8, Math.min(8, (m.sposta || 0) + +val)) || undefined;
        if (tipo === 'volume') m.volume = Math.max(0, Math.min(2, Math.round(((m.volume ?? 1) + +val) * 100) / 100));
        if (tipo === 'eff') { m.effetti = m.effetti || []; m.effetti = m.effetti.some((e) => e.tipo === val) ? m.effetti.filter((e) => e.tipo !== val) : [...m.effetti, { tipo: val, quanto: 0.6 }]; }
        if (tipo === 'reset') Object.keys(m).forEach((kk) => { if (!['i', 'p', 'da', 'a'].includes(kk)) delete m[kk]; });
      }
      x.parole = x.parole.filter((m) => Object.keys(m).some((kk) => !['i', 'p', 'da', 'a'].includes(kk) && m[kk] !== undefined && m[kk] !== false && !(kk === 'volume' && m[kk] === 1) && !(Array.isArray(m[kk]) && !m[kk].length)));
    });
  }
  function azioneNote(az) {
    const el = document.getElementById('s2-note'); const note = el?._note || [];
    if (az === 'nessuna') { selN.clear(); disegnaIspettore(); return; }
    if (az === 'tutte') { note.forEach((n) => selN.add(n.da.toFixed(3))); disegnaIspettore(); return; }
    const scelte = note.filter((n) => selN.has(n.da.toFixed(3)));
    const [, p] = clipDi(sel.id);
    if (az === 'ascolta') { if (scelte.length) suonaRegione(p.brano, 'vocals', scelte[0].da, scelte.at(-1).a); return; }
    conUno((x) => {
      x.note = x.note || [];
      for (const n of scelte) {
        let m = x.note.find((y) => y.da.toFixed(3) === n.da.toFixed(3));
        if (!m) { m = { da: n.da, a: n.a, midi: n.midi, semitoni: 0 }; x.note.push(m); }
        m.semitoni = +az === 0 ? 0 : Math.max(-12, Math.min(12, m.semitoni + +az));
      }
      x.note = x.note.filter((m) => m.semitoni);
    });
  }
  function azioneColpi(az) {
    const el = document.getElementById('s2-colpi'); const colpi = el?._colpi || [];
    const [tipo, val] = az.split('|');
    if (az === 'nessuna') { selC.clear(); disegnaIspettore(); return; }
    if (tipo === 'sel') {
      selC.clear();
      colpi.forEach((c, i) => { if (val === 'forti' ? c.forza > 0.5 : i % +val === 0) selC.add(c.da.toFixed(3)); });
      disegnaIspettore(); return;
    }
    const scelti = colpi.filter((c) => selC.has(c.da.toFixed(3)));
    const [, p] = clipDi(sel.id);
    if (az === 'ascolta') { if (scelti.length) suonaRegione(p.brano, p.parte, scelti[0].da, scelti.at(-1).a); return; }
    conUno((x) => {
      x.colpi = x.colpi || [];
      for (const c of scelti) {
        let m = x.colpi.find((y) => y.da.toFixed(3) === c.da.toFixed(3));
        if (!m) { m = { da: c.da, a: c.a }; x.colpi.push(m); }
        if (tipo === 'muto') m.muto = !m.muto;
        if (tipo === 'ripeti') m.ripeti = +val > 1 ? +val : undefined;
        if (tipo === 'volume') m.volume = Math.max(0, Math.min(2, Math.round(((m.volume ?? 1) + +val) * 100) / 100));
        if (tipo === 'reset') { delete m.muto; delete m.ripeti; delete m.volume; }
      }
      x.colpi = x.colpi.filter((m) => m.muto || m.ripeti > 1 || (m.volume != null && m.volume !== 1));
    });
  }
  // Ascolta solo una parola / nota / colpo (con un filo di margine)
  // Ascolta solo una parola / nota / colpo: si usa il pezzo già scaricato (parte subito), se no lo si chiede al PC
  async function suonaRegione(brano, parte, da, a) {
    ferma(); sblocca();
    const mia = sessione;
    const c = audioCtx();
    const [, p] = sel?.tipo === 'clip' ? clipDi(sel.id) : [];
    const fp = p && p.brano === brano && p.parte === parte ? finestra(p) : null;
    const f = fp && da >= fp.da && a <= fp.a ? fp : { da: Math.max(0, da - 0.05), a: a + 0.12 };
    try {
      const buf = await carica(brano, parte, f);
      if (mia !== sessione) return;
      if (c.state === 'suspended') await c.resume();
      const s0 = c.createBufferSource(); s0.buffer = buf; s0.connect(c.destination);
      const off = Math.max(0, da - 0.03 - f.da);
      s0.start(0, off, Math.min(buf.duration - off, a - da + 0.12)); suonano.push(s0);
    } catch { toast('Per ascoltare serve il PC acceso'); }
  }

  // ---------------- eventi del pannello
  function eventiPannello() {
    const isp = document.getElementById('s2-isp');
    isp.addEventListener('click', async (ev) => {
      const t = ev.target;
      const sch = t.closest('[data-scheda]');
      if (sch) { scheda[tipoSel()] = sch.dataset.scheda; disegnaIspettore(); document.getElementById('s2-cont').scrollTop = 0; return; }
      const az = t.closest('[data-azione]')?.dataset.azione;
      if (az) { azione(az); return; }
      if (t.closest('[data-ambito]')) { ambito = t.closest('[data-ambito]').dataset.ambito; ridisegna(); return; }
      if (t.closest('[data-ambito-sez]')) { const id = t.closest('[data-ambito-sez]').dataset.ambitoSez; sezScelte.has(id) ? sezScelte.delete(id) : sezScelte.add(id); ridisegna(); return; }
      const vb = t.closest('[data-vai-blocco]');
      if (vb) { sel = { tipo: 'blocco', id: vb.dataset.vaiBlocco }; ridisegna(); scorriA(vb.dataset.vaiBlocco); return; }
      if (t.closest('[data-parola]')) { const i = +t.closest('[data-parola]').dataset.parola; selW.has(i) ? selW.delete(i) : selW.add(i); disegnaIspettore(); return; }
      if (t.closest('[data-w]')) { azioneParole(t.closest('[data-w]').dataset.w); return; }
      if (t.closest('[data-nota]')) { const k = t.closest('[data-nota]').dataset.nota; selN.has(k) ? selN.delete(k) : selN.add(k); caricaAnalisi('note'); return; }
      if (t.closest('[data-n]')) { azioneNote(t.closest('[data-n]').dataset.n); return; }
      if (t.closest('[data-colpo]')) { const k = t.closest('[data-colpo]').dataset.colpo; selC.has(k) ? selC.delete(k) : selC.add(k); caricaAnalisi('colpi'); return; }
      if (t.closest('[data-c]')) { azioneColpi(t.closest('[data-c]').dataset.c); return; }
      // sezione
      if (sel?.tipo === 'blocco') {
        const b = blocco(sel.id);
        const conB = (fn, msg) => { const ids = bloccoIds(); cambia((pr) => pr.blocchi.filter((x) => ids.includes(x.id)).forEach((x) => fn(x, pr)), msg || (ids.length > 1 ? `Fatto su ${ids.length} sezioni` : '')); };
        if (t.closest('[data-volb]')) { const d = +t.closest('[data-volb]').dataset.volb; conB((x) => { x.volume = Math.max(0, Math.min(1.5, Math.round(((x.volume ?? 1) + d) * 100) / 100)); }); return; }
        if (t.closest('[data-batt]')) { const d = +t.closest('[data-batt]').dataset.batt; conB((x) => { x.battute = Math.max(1, Math.min(128, x.battute + d)); }); return; }
        if (t.closest('[data-base]')) { conB((x) => { x.base = t.closest('[data-base]').dataset.base; }); return; }
        if (t.closest('[data-eff-sez]')) { const vec = (b.effetti || []).filter((e) => e.tipo !== 'dissolvenza'); const nuovi = EF.evento(vec, t, 'click'); if (nuovi) conB((x) => { x.effetti = deltaEff(vec, nuovi, x.effetti); }); return; }
        if (t.closest('[data-suono]')) { const [tipo, dove] = t.closest('[data-suono]').dataset.suono.split('|'); conB((x) => { x.suoni = (x.suoni || []).filter((s) => s.tipo !== tipo); if (dove !== 'no') x.suoni.push({ tipo, dove, volume: 0.6 }); }); return; }
        if (t.closest('[data-fade]')) { const [k, v] = t.closest('[data-fade]').dataset.fade.split('|'); conB((x) => { x.effetti = x.effetti || []; let f = x.effetti.find((e) => e.tipo === 'dissolvenza'); if (!f) { f = { tipo: 'dissolvenza' }; x.effetti.push(f); } f[k] = +v; if (!f.entrata_battute && !f.uscita_battute) x.effetti = x.effetti.filter((e) => e !== f); }); return; }
        if (t.closest('[data-trans]')) { conB((x) => { x.transizione = t.closest('[data-trans]').dataset.trans; }); return; }
        const sa = t.closest('[data-sezione]')?.dataset.sezione;
        if (sa === 'ascolta') suona({ soloBlocco: b });
        if (sa === 'rinomina') { const n = await askName('Nome della sezione', b.nome); if (n) conB((x) => { x.nome = n; }); }
        if (sa === 'duplica') cambia((pr) => { const i = pr.blocchi.findIndex((x) => x.id === b.id); const c = JSON.parse(JSON.stringify(pr.blocchi[i])); c.id = uid(); c.parti.forEach((x) => { x.id = uid(); }); pr.blocchi.splice(i + 1, 0, c); sel = { tipo: 'blocco', id: c.id }; }, 'Sezione duplicata');
        if (sa === 'sx' || sa === 'dx') cambia((pr) => { const i = pr.blocchi.findIndex((x) => x.id === b.id); const j = sa === 'sx' ? i - 1 : i + 1; [pr.blocchi[i], pr.blocchi[j]] = [pr.blocchi[j], pr.blocchi[i]]; });
        if (sa === 'elimina' && await confirmSheet(`Eliminare la sezione “${b.nome}”?`, 'Elimina')) { sel = null; cambia((pr) => { pr.blocchi = pr.blocchi.filter((x) => x.id !== b.id); }, 'Sezione eliminata'); }
        return;
      }
      // cella vuota: metti la traccia in questa sezione
      if (sel?.tipo === 'cella' && t.closest('[data-metti]')) {
        const v = t.closest('[data-metti]').dataset.metti;
        const [brano, parte] = sel.corsia.split('|');
        const pezzo = v === 'tutto' ? null : v.startsWith('zona:') ? { zona: v.slice(5) } : { voce: v };
        const nuovo = { id: uid(), brano, parte, pezzo, volume: parte === 'vocals' ? 1.1 : 0.9, effetti: [], ripeti: true };
        const bid = sel.id;
        cambia((pr) => { pr.blocchi.find((x) => x.id === bid).parti.push(nuovo); }, 'Pezzo aggiunto ✓');
        sel = { tipo: 'clip', id: nuovo.id }; ridisegna();
        return;
      }
      // pezzo selezionato
      if (sel?.tipo === 'clip') {
        const [b, p] = clipDi(sel.id);
        const z = t.closest('[data-pz]');
        if (z) {
          const v = z.dataset.pz;
          conClip((x) => {
            if (v === 'tutto') x.pezzo = null;
            else if (v === 'battute') { const a0 = +document.getElementById('s2-b0').value, a1 = +document.getElementById('s2-b1').value; if (a1 > a0) x.pezzo = { battute: [a0, a1] }; }
            else { const [k, n] = v.split(':'); x.pezzo = { [k]: n }; }
          });
          return;
        }
        const rg = t.closest('[data-riga]');
        if (rg) {
          const d = det[p.brano]; const i = +rg.dataset.riga;
          if (!rg.parentElement._prima && rg.parentElement._prima !== 0) { rg.parentElement._prima = i; rg.classList.add('sel'); toast('Ora tocca l\'ultima frase', 1500); return; }
          const a0 = Math.min(rg.parentElement._prima, i), a1 = Math.max(rg.parentElement._prima, i);
          conClip((x) => { x.pezzo = { da: d.righe[a0].da, a: d.righe[a1].a }; }, 'Frasi scelte ✓');
          return;
        }
        if (t.closest('[data-eff-clip]')) { const vec = (p.effetti || []).filter((e) => e.tipo !== 'tono'); const nuovi = EF.evento(vec, t, 'click'); if (nuovi) conClip((x) => { x.effetti = deltaEff(vec, nuovi, x.effetti); }); return; }
        if (t.closest('[data-vol]')) { const d = +t.closest('[data-vol]').dataset.vol; conClip((x) => { x.volume = Math.max(0, Math.min(1.5, Math.round(((x.volume ?? 1) + d) * 100) / 100)); }); return; }
        const ps = t.closest('[data-pos]');
        if (ps) { const [k, d] = ps.dataset.pos.split('|'); conClip((x, bb) => { const lim = k === 'entra' ? [0, bb.battute - 1] : [-8, 8]; x[k] = Math.max(lim[0], Math.min(lim[1], (x[k] || 0) + +d)); if (!x[k]) delete x[k]; }); return; }
        if (t.closest('[data-per]')) { const v = +t.closest('[data-per]').dataset.per; conClip((x) => { if (v) x.per = v; else delete x.per; }); return; }
        if (t.closest('[data-tono]')) { const d = +t.closest('[data-tono]').dataset.tono; conClip((x) => { const cur = (x.effetti || []).find((e) => e.tipo === 'tono')?.semitoni || 0; x.effetti = (x.effetti || []).filter((e) => e.tipo !== 'tono'); const nv = Math.max(-12, Math.min(12, cur + d)); if (nv) x.effetti.push({ tipo: 'tono', semitoni: nv }); }); return; }
        if (t.closest('[data-in-sezione]')) { const dest = t.closest('[data-in-sezione]').dataset.inSezione; if (dest !== b.id) cambia((pr) => { let m; pr.blocchi.forEach((x) => { const i = x.parti.findIndex((y) => y.id === p.id); if (i >= 0) m = x.parti.splice(i, 1)[0]; }); pr.blocchi.find((x) => x.id === dest).parti.push(m); }, 'Spostato'); return; }
        const ca = t.closest('[data-clip-az]')?.dataset.clipAz;
        if (ca === 'ascolta') suona({ soloBlocco: b, soloParte: p });
        if (ca === 'muto') { const v = !p.muto; conClip((x) => { x.muto = v; if (!v) delete x.muto; }, v ? 'Spento' : 'Riacceso'); }
        if (ca === 'metti') { const ids = bloccoIds(); cambia((pr) => pr.blocchi.forEach((x) => { if (ids.includes(x.id) && !x.parti.some((y) => y.brano === p.brano && y.parte === p.parte)) x.parti.push({ ...JSON.parse(JSON.stringify(p)), id: uid() }); }), 'Messo nelle sezioni scelte'); }
        if (ca === 'tutte') cambia((pr) => pr.blocchi.forEach((x) => { if (x.id !== b.id && !x.parti.some((y) => y.brano === p.brano && y.parte === p.parte)) x.parti.push({ ...JSON.parse(JSON.stringify(p)), id: uid() }); }), 'Messo in tutte le sezioni');
        if (ca === 'togli') { const via = new Set(bersagli().map(([x]) => x.id)); sel = null; ambito = 'qui'; cambia((pr) => pr.blocchi.forEach((x) => { x.parti = x.parti.filter((y) => !via.has(y.id)); }), via.size > 1 ? `Tolto da ${via.size} sezioni (↶ per annullare)` : 'Pezzo tolto (↶ per annullare)'); }
      }
    });
    isp.addEventListener('change', (ev) => {
      const t = ev.target;
      if (sel?.tipo === 'blocco') {
        const ids = bloccoIds(); const tutti = (pr) => pr.blocchi.filter((x) => ids.includes(x.id));
        if (t.dataset.campoB) cambia((pr) => tutti(pr).forEach((x) => { x[t.dataset.campoB] = +t.value; }));
        if (t.dataset.suonoVol) cambia((pr) => tutti(pr).forEach((x) => { const s = (x.suoni || []).find((y) => y.tipo === t.dataset.suonoVol); if (s) s.volume = +t.value; }));
        if (t.closest('[data-eff-sez]')) { const b = blocco(sel.id); const vec = (b.effetti || []).filter((e) => e.tipo !== 'dissolvenza'); const nuovi = EF.evento(vec, t, 'change'); if (nuovi) cambia((pr) => tutti(pr).forEach((x) => { x.effetti = deltaEff(vec, nuovi, x.effetti); })); }
      }
      if (sel?.tipo === 'clip') {
        if (t.dataset.campoP === 'ripeti') conClip((x) => { x.ripeti = t.checked; });
        else if (t.dataset.campoP) conClip((x) => { x[t.dataset.campoP] = +t.value; if (t.dataset.campoP === 'pan' && !x.pan) delete x.pan; });
        if (t.closest('[data-eff-clip]')) { const [, p] = clipDi(sel.id); const vec = (p.effetti || []).filter((e) => e.tipo !== 'tono'); const nuovi = EF.evento(vec, t, 'change'); if (nuovi) conClip((x) => { x.effetti = deltaEff(vec, nuovi, x.effetti); }); }
      }
    });
    isp.addEventListener('toggle', (ev) => { const d = ev.target; if (d instanceof HTMLDetailsElement && d.dataset.gruppo) { const k = (d.closest('[data-eff-sez]') ? 'b' : 'p') + d.dataset.gruppo; d.open ? aperti.add(k) : aperti.delete(k); } }, true);
    // tieni premuto una parola o un colpo = ascoltalo
    let timer = null;
    isp.addEventListener('pointerdown', (ev) => {
      const w = ev.target.closest('[data-parola], [data-colpo]'); if (!w) return;
      timer = setTimeout(() => {
        timer = 'ok';
        const [, p] = clipDi(sel.id);
        if (w.dataset.parola) { const x = paroleDel(p).find((y) => y.i === +w.dataset.parola); if (x) suonaRegione(p.brano, 'vocals', x.da, x.a); }
        else { const c = (document.getElementById('s2-colpi')?._colpi || []).find((y) => y.da.toFixed(3) === w.dataset.colpo); if (c) suonaRegione(p.brano, p.parte, c.da, c.a); }
      }, 300);
    });
    const fine = (ev) => { if (timer === 'ok') { ev.preventDefault(); ev.stopPropagation(); } clearTimeout(timer); setTimeout(() => { timer = null; }, 50); };
    isp.addEventListener('pointerup', fine, true);
    isp.addEventListener('click', (ev) => { if (timer === 'ok') { ev.stopPropagation(); ev.preventDefault(); } }, true);
    // maniglia: trascina per allargare/stringere il pannello
    const man = document.getElementById('s2-man');
    man.addEventListener('pointerdown', (ev) => {
      man.setPointerCapture(ev.pointerId);
      const y0 = ev.clientY, h0 = altezza;
      const muovi = (e) => { altezza = Math.max(150, Math.min(innerHeight - 160, h0 - (e.clientY - y0))); isp.style.height = altezza + 'px'; document.body.style.setProperty('--isp-h', altezza + 'px'); };
      const su = () => { man.removeEventListener('pointermove', muovi); localStorage.setItem('sp_s2_h', altezza); };
      man.addEventListener('pointermove', muovi);
      man.addEventListener('pointerup', su, { once: true });
      man.addEventListener('pointercancel', su, { once: true });
    });
  }
  const scorriA = (bid) => { const el = document.querySelector(`.s2-sez[data-blocco="${bid}"]`); const sc = document.getElementById('s2-scroll'); if (el && sc) sc.scrollTo({ left: Math.max(0, el.offsetLeft - 40), behavior: 'smooth' }); };

  async function azione(az) {
    if (az === 'esci') { ferma(); document.body.classList.remove('s2-attivo'); location.hash = '#/remix'; }
    if (az === 'rinomina') { const n = await askName('Nome del mix', prog.nome || ''); if (n) cambia((pr) => { pr.nome = n; }); }
    if (az === 'tempo') apriTempo();
    if (az === 'menu') apriMenu();
    if (az === 'crea') crea();
    if (az === 'play') { if (suonano.length) ferma(); else { const bid = sel?.tipo === 'blocco' || sel?.tipo === 'cella' ? sel.id : sel?.tipo === 'clip' ? clipDi(sel.id)[0]?.id : null; suona({ daBlocco: Math.max(0, prog.blocchi.findIndex((b) => b.id === bid)) }); } }
    if (az === 'cassetto') apriCassetto();
    if (az === 'annulla') annulla();
    if (az === 'rifai') rifai();
    if (az === 'claude') chiediClaude();
    if (az === 'desel') { sel = null; ambito = 'qui'; sezScelte.clear(); selW.clear(); selC.clear(); selN.clear(); ridisegna(); }
    if (az === 'nuovo-blocco') { const nb = { id: uid(), nome: `Sezione ${prog.blocchi.length + 1}`, battute: 8, base: 'pieno', vol_base: 0.9, effetti: [], parti: [] }; cambia((pr) => pr.blocchi.push(nb), 'Sezione aggiunta'); sel = { tipo: 'blocco', id: nb.id }; ridisegna(); scorriA(nb.id); }
  }

  // ---------------- gesti sulla linea del tempo
  function gesti() {
    const s2 = document.getElementById('s2');
    s2.addEventListener('click', (ev) => { const az = ev.target.closest('.s2-top [data-azione]')?.dataset.azione; if (az) azione(az); });
    eventiPannello();
    const sc = document.getElementById('s2-scroll');
    const dita = new Map();
    let p = null, pizzico = null, fantasma = null;
    const sotto = (x, y) => { const el = document.elementFromPoint(x, y); return { sez: el?.closest('.s2-sez, .s2-cella, .s2-clip.base')?.dataset.blocco || el?.closest('.s2-cella')?.dataset.cella, el }; };
    const bloccoA = (x) => { const r = sc.getBoundingClientRect(); const xx = x - r.left + sc.scrollLeft - 96; const [ini] = inizi(); let id = null; for (const b of prog.blocchi) { if (xx >= ini.get(b.id) * zoom) id = b.id; } return id; };
    sc.addEventListener('pointerdown', (ev) => {
      dita.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (dita.size === 2) { clearTimeout(p?.timer); p = null; const [a, b] = [...dita.values()]; pizzico = { d0: Math.abs(a.x - b.x) || 1, z0: zoom }; return; }
      const bordo = ev.target.closest('[data-bordo]');
      if (bordo) {
        ev.preventDefault();
        const b = blocco(bordo.dataset.bordo);
        p = { tipo: 'bordo', id: b.id, x: ev.clientX, n0: b.battute, stato: 'bordo' };
        sc.setPointerCapture(ev.pointerId);
        return;
      }
      const etic = ev.target.closest('[data-etic]');
      if (etic) { p = { el: etic, tipo: 'etic', id: etic.dataset.etic, x: ev.clientX, y: ev.clientY, stato: 'attesa' }; return; }
      const clip = ev.target.closest('.s2-clip:not(.base)'), sezE = ev.target.closest('.s2-sez'), cella = ev.target.closest('.s2-cella'), base = ev.target.closest('.s2-clip.base');
      const el = clip || sezE || base || cella; if (!el) return;
      p = { el, tipo: clip ? 'clip' : (sezE || base) ? 'blocco' : 'cella', id: clip ? clip.dataset.clip : (sezE || base) ? (sezE || base).dataset.blocco : cella.dataset.cella, corsia: cella?.dataset.corsia, x: ev.clientX, y: ev.clientY, stato: 'attesa' };
      if (p.tipo === 'cella') return;
      p.timer = setTimeout(() => {
        if (!p || p.stato !== 'attesa') return;
        p.stato = 'ascolto'; el.classList.add('premuto'); navigator.vibrate?.(10);
        if (p.tipo === 'clip') { const [b, x] = clipDi(p.id); suona({ soloBlocco: b, soloParte: x }); } else suona({ soloBlocco: blocco(p.id) });
      }, 300);
    });
    sc.addEventListener('pointermove', (ev) => {
      const d = dita.get(ev.pointerId); if (!d) return;
      d.x = ev.clientX; d.y = ev.clientY;
      if (pizzico && dita.size === 2) {
        const [a, b] = [...dita.values()];
        zoom = Math.max(8, Math.min(90, Math.round(pizzico.z0 * Math.abs(a.x - b.x) / pizzico.d0)));
        document.querySelector('.s2-tela')?.style.setProperty('--px', zoom + 'px');
        disegnaLinea(); return;
      }
      if (!p) return;
      if (p.stato === 'bordo') {
        const n = Math.max(1, Math.min(128, Math.round(p.n0 + (ev.clientX - p.x) / zoom)));
        p.n = n;
        const el = document.querySelector(`.s2-sez[data-blocco="${p.id}"]`);
        if (el) { el.style.width = n * zoom + 'px'; el.querySelector('small').textContent = n; }
        return;
      }
      const dx = ev.clientX - p.x, dy = ev.clientY - p.y;
      if (p.stato === 'attesa' && Math.hypot(dx, dy) > 10) { clearTimeout(p.timer); p.stato = 'scorre'; }
      if (p.stato === 'ascolto' && Math.hypot(dx, dy) > 12) {
        ferma(); p.stato = 'trascina';
        fantasma = p.el.cloneNode(true); fantasma.classList.add('st-fantasma'); fantasma.style.width = Math.min(220, p.el.offsetWidth) + 'px';
        document.body.appendChild(fantasma);
      }
      if (p.stato === 'trascina' && fantasma) {
        fantasma.style.transform = `translate(${ev.clientX - 30}px, ${ev.clientY - 20}px)`;
        const dest = bloccoA(ev.clientX);
        document.querySelectorAll('.s2-sez').forEach((x) => x.classList.toggle('sopra', x.dataset.blocco === dest));
        const r = sc.getBoundingClientRect();
        if (ev.clientX > r.right - 40) sc.scrollLeft += 12; else if (ev.clientX < r.left + 110) sc.scrollLeft -= 12;
      }
    });
    sc.addEventListener('touchmove', (ev) => { if (pizzico || (p && ['trascina', 'ascolto', 'bordo'].includes(p.stato))) ev.preventDefault(); }, { passive: false });
    const finisci = (ev) => {
      dita.delete(ev.pointerId);
      if (pizzico) { if (dita.size < 2) { pizzico = null; localStorage.setItem('sp_s2_zoom', zoom); } return; }
      if (!p) return;
      const q = p; p = null;
      clearTimeout(q.timer);
      q.el?.classList.remove('premuto');
      if (q.stato === 'bordo') { if (q.n && q.n !== q.n0) cambia((pr) => { pr.blocchi.find((x) => x.id === q.id).battute = q.n; }, `${q.n} battute`); return; }
      if (q.stato === 'ascolto') { ferma(); return; }
      if (q.stato === 'trascina') {
        fantasma?.remove(); fantasma = null;
        document.querySelectorAll('.s2-sez.sopra').forEach((x) => x.classList.remove('sopra'));
        const dest = bloccoA(ev.clientX); if (!dest) return;
        if (q.tipo === 'clip') { const [b] = clipDi(q.id); if (dest !== b.id) cambia((pr) => { let m; pr.blocchi.forEach((x) => { const i = x.parti.findIndex((y) => y.id === q.id); if (i >= 0) m = x.parti.splice(i, 1)[0]; }); pr.blocchi.find((x) => x.id === dest).parti.push(m); }, 'Pezzo spostato'); }
        else if (q.tipo === 'blocco' && dest !== q.id) cambia((pr) => { const i = pr.blocchi.findIndex((x) => x.id === q.id); const [bb] = pr.blocchi.splice(i, 1); pr.blocchi.splice(pr.blocchi.findIndex((x) => x.id === dest), 0, bb); }, 'Sezione spostata');
        return;
      }
      if (q.stato !== 'attesa') return;
      // tocco: seleziona subito (niente attese)
      if (q.tipo === 'etic') {   // nome della traccia: tutta la traccia in tutta la canzone
        const [b0, x0] = prog.blocchi.flatMap((b) => b.parti.filter((y) => y.brano + '|' + y.parte === q.id).map((y) => [b, y]))[0] || [];
        if (!x0) { toast('Questa traccia è ancora vuota'); return; }
        sel = { tipo: 'clip', id: x0.id }; ambito = 'tutto'; sezScelte.clear();
        selW.clear(); selC.clear(); selN.clear();
        if (['parole', 'note', 'colpi'].includes(scheda[x0.parte === 'vocals' ? 'voce' : 'strumento'])) scheda[x0.parte === 'vocals' ? 'voce' : 'strumento'] = 'effetti';
        ridisegna(); toast('Tutta la traccia selezionata', 1200); return;
      }
      // con "Alcune sezioni": toccare una sezione (o un pezzo della stessa traccia) la aggiunge o la toglie
      if (ambito === 'alcune' && sel && sel.tipo !== 'cella') {
        let id = null;
        if (q.tipo === 'blocco') id = q.id;
        if (q.tipo === 'clip' && sel.tipo === 'clip') { const [bq, xq] = clipDi(q.id), [, x0] = clipDi(sel.id); if (xq && x0 && xq.brano === x0.brano && xq.parte === x0.parte) id = bq.id; }
        if (id && id !== bloccoSel()) { sezScelte.has(id) ? sezScelte.delete(id) : sezScelte.add(id); ridisegna(); return; }
        if (id === bloccoSel()) return;
      }
      ambito = 'qui'; sezScelte.clear();
      if (q.tipo === 'clip') sel = { tipo: 'clip', id: q.id };
      else if (q.tipo === 'blocco') sel = { tipo: 'blocco', id: q.id };
      else sel = { tipo: 'cella', id: q.id, corsia: q.corsia };
      selW.clear(); selC.clear(); selN.clear();
      ridisegna();
    };
    sc.addEventListener('pointerup', finisci);
    sc.addEventListener('pointercancel', (ev) => { dita.delete(ev.pointerId); if (p?.stato === 'ascolto') ferma(); fantasma?.remove(); fantasma = null; p = null; pizzico = null; });
    s2.addEventListener('contextmenu', (ev) => ev.preventDefault());
    s2.addEventListener('selectstart', (ev) => { if (!ev.target.closest('input, textarea')) ev.preventDefault(); });
  }

  salvaLocale(prog);
  ridisegna();
  document.addEventListener('touchend', sblocca, { once: true, capture: true });
  document.addEventListener('click', sblocca, { once: true, capture: true });
  if (online) setTimeout(() => prepara(), 400);
  const via = () => { if (!stillHere()) { ferma(); document.body.classList.remove('s2-attivo'); window.removeEventListener('hashchange', via); } };
  window.addEventListener('hashchange', via);
}

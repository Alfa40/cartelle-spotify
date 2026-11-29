// Studio: editor a blocchi per mixare a piacere più canzoni.
// Gesti: tieni premuto = ascolta da solo (e se poi muovi il dito, trascini); scorri di lato = togli/rimetti;
// pizzica = allunga/accorcia il blocco; doppio tocco = duplica; due dita di lato = annulla/rifai.
// L'ascolto sul telefono usa le parti leggere scaricate dal PC; il remix vero lo fa il PC con "Crea".

import * as EF from './effetti.js?v=26';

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
export async function apriStudio(ctx, prog) {
  const { app, esc, toast, sheet, askName, confirmSheet, dj } = ctx;
  const here = location.hash;
  const stillHere = () => location.hash === here;
  let storia = [JSON.stringify(prog)], pos = 0;          // annulla / rifai
  const det = {};                                        // dettagli dei brani (tempo, ritornello, strofe, testo)
  let aperto = null;                                     // blocco col pannello aperto
  let inserisci = null;                                  // parte scelta nel cassetto, da mettere in un blocco
  let online = await dj.refresh().catch(() => false);

  const cambia = (fn, msg) => {
    fn(prog);
    storia = storia.slice(0, pos + 1);
    storia.push(JSON.stringify(prog));
    if (storia.length > 80) storia.shift();
    pos = storia.length - 1;
    salvaLocale(prog);
    disegna();
    if (msg) toast(msg, 1600);
    if (online) setTimeout(() => prepara(), 300);
  };
  const annulla = () => { if (pos > 0) { pos--; prog = JSON.parse(storia[pos]); salvaLocale(prog); disegna(); toast('↶ Annullato', 1200); } };
  const rifai = () => { if (pos < storia.length - 1) { pos++; prog = JSON.parse(storia[pos]); salvaLocale(prog); disegna(); toast('↷ Rifatto', 1200); } };

  async function dettagli(id) {
    if (det[id]) return det[id];
    const cache = leggi('sp_studio_det_' + id, null);
    if (cache) det[id] = cache;
    if (online) {
      try { det[id] = await dj.dettagliBrano(id); localStorage.setItem('sp_studio_det_' + id, JSON.stringify(det[id])); } catch { /* resta la copia */ }
    }
    return det[id] || { id, titolo: dj.cached.brani().find((b) => b.id === id)?.titolo || id, bpm: 120, battuta: 2, primo_tempo: 0, battute: 64, strofe: [], righe: [] };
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
    if (z.voce) return z.voce === 'ritornello' ? 'ritornello' : z.voce.replace('strofa', 'strofa ');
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
    document.querySelectorAll('.st-blocco.suona, .st-parte.suona, .st-parte.carica').forEach((x) => x.classList.remove('suona', 'carica'));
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
    const pb = document.getElementById('st-play');
    if (pb) { pb.textContent = '⏳'; pb.classList.add('carica'); }
    if (soloParte) document.querySelector(`[data-parte="${soloParte.id}"]`)?.classList.add('carica');
    const promesse = lavori.map((l) => carica(l.p.brano, l.p.parte, l.f));
    // si parte quando è pronto il primo blocco (o al massimo dopo 6 secondi)
    const primi = lavori.filter((l) => l.t0 === 0).map((l) => promesse[lavori.indexOf(l)].catch(() => null));
    await Promise.race([Promise.all(primi), new Promise((r) => setTimeout(r, 6000))]);
    if (mia !== sessione) return;
    if (c.state === 'suspended') await c.resume().catch(() => {});
    const errori = (await Promise.all(primi)).filter((x) => !x).length;
    if (errori === primi.length) { ferma(); toast(online ? 'Non riesco a scaricare le parti: riprova tra un attimo' : 'Il PC non risponde: è acceso? Tailscale è attivo sull\'iPhone?', 6000); return; }
    const ora = c.currentTime + 0.12;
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
        s0.connect(dest);
        const off = pz.da - l.f.da;                         // il pezzo scaricato parte un filo prima
        if (chop) { s0.loop = true; s0.loopStart = off; s0.loopEnd = off + bat / 8 * r; }
        s0.start(quando + ritardo, off + ritardo * r, durata - ritardo);
        suonano.push(s0);
      }
    };
    lavori.forEach((l, i) => promesse[i].then((buf) => metti(l, buf)).catch(() => {}));
    inizioAscolto = ora; bloccoInizio = soloBlocco ? prog.blocchi.indexOf(soloBlocco) : daBlocco;
    if (pb) { pb.textContent = '⏸'; pb.classList.remove('carica'); }
    if (soloParte) { const el = document.querySelector(`[data-parte="${soloParte.id}"]`); el?.classList.remove('carica'); el?.classList.add('suona'); }
    const lunghezza = blocchi.reduce((sum, b) => sum + b.battute * bat, 0);
    const passo = () => {
      if (mia !== sessione) return;
      const tt = c.currentTime - inizioAscolto;
      if (tt > lunghezza + 0.3) { ferma(); return; }
      let acc = 0, idx = bloccoInizio;
      for (const b of blocchi) { if (tt < acc + b.battute * bat) break; acc += b.battute * bat; idx++; }
      document.querySelectorAll('.st-blocco').forEach((el, i) => el.classList.toggle('suona', i === idx && !soloParte));
      const sec = Math.max(0, Math.floor(tt));
      const lab = document.getElementById('st-tempo'); if (lab) lab.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);
  }

  // ---------------- disegno
  const etichetta = (p) => {
    const [ico, nome] = PARTI[p.parte] || ['•', p.parte];
    const t = det[p.brano]?.titolo || dj.cached.brani().find((b) => b.id === p.brano)?.titolo || 'brano';
    const e = (p.effetti || []).map((x) => EF.ICONA[x.tipo] || '').join('') + (p.pan ? (p.pan < 0 ? ' ◀' : ' ▶') : '') + (p.entra ? ` ⤓${p.entra}` : '');
    return `<span class="st-parte ${p.muto ? 'muto' : ''}" data-parte="${esc(p.id)}" style="--c:${COLORI[p.parte] || 0}">
      <span class="ico">${ico}</span><span class="nome">${esc(t)}</span><span class="dove">${esc(nome)} · ${esc(nomePezzo(p))}${e ? ' ' + e : ''}</span></span>`;
  };
  function disegna() {
    if (!stillHere()) return;
    const { bpm } = tempo();
    const tot = prog.blocchi.reduce((s, b) => s + b.battute, 0);
    const durata = Math.round(tot * 240 / bpm);
    app.innerHTML = `<div class="studio" id="studio">
      <header class="st-top">
        <button class="round" data-azione="esci" aria-label="Indietro">←</button>
        <button class="st-nome" data-azione="rinomina">${esc(prog.nome || 'Mix')}<small>${Math.floor(durata / 60)}:${String(durata % 60).padStart(2, '0')} · ${prog.blocchi.length} blocchi</small></button>
        <button class="pill on" data-azione="tempo">♩ ${Math.round(bpm)}${prog.stile ? ' · ' + esc(ctx.nomeStile(prog.stile)) : ''}</button>
        <button class="round st-menu" data-azione="menu" aria-label="Altro">⋯</button>
        <button class="st-crea" data-azione="crea">Crea</button>
      </header>
      ${inserisci ? `<div class="st-avviso">Tocca il blocco dove mettere <b>${esc(PARTI[inserisci.parte][1])} di ${esc(det[inserisci.brano]?.titolo || '')}</b> <button class="link" data-azione="annulla-ins">annulla</button></div>` : ''}
      <div class="st-blocchi" id="st-blocchi">
        ${prog.blocchi.map((bl, i) => `
        <section class="st-blocco ${aperto === bl.id ? 'aperto' : ''} ${inserisci ? 'bersaglio' : ''}" data-blocco="${esc(bl.id)}" style="--n:${bl.battute}">
          <div class="st-testa" data-testa="${esc(bl.id)}">
            <span class="maniglia">⠿</span><b>${esc(bl.nome)}</b>
            <span class="st-batt" data-batt="${esc(bl.id)}">${bl.battute} batt.</span>
            ${prog.stile ? `<span class="st-base">${esc((BASI.find((x) => x[0] === bl.base) || ['', ''])[1])}</span>` : ''}
            ${(bl.effetti || []).filter((e) => e.tipo !== 'dissolvenza').length ? `<span class="st-base">${bl.effetti.filter((e) => e.tipo !== 'dissolvenza').map((e) => (EF.ICONA[e.tipo] || '') + ' ' + EF.nomeEffetto(e.tipo)).join(' · ')}</span>` : ''}
            ${(bl.suoni || []).length ? `<span class="st-base">🔊 ${bl.suoni.length}</span>` : ''}
            ${bl.transizione && bl.transizione !== 'nessuna' ? '<span class="st-base">→</span>' : ''}
          </div>
          <div class="st-parti">${bl.parti.map(etichetta).join('') || '<span class="st-vuoto">Vuoto: apri il cassetto ⌃ e scegli una parte</span>'}</div>
          ${aperto === bl.id ? pannelloBlocco(bl, i) : ''}
        </section>`).join('')}
        <button class="st-aggiungi" data-azione="nuovo-blocco">+ Blocco</button>
        <p class="muted small-text st-aiuto">Tieni premuto per ascoltare · trascina per spostare · scorri di lato per togliere · pizzica per allungare · doppio tocco per duplicare · due dita di lato per annullare.</p>
      </div>
      <footer class="st-sotto">
        <button class="play" id="st-play" data-azione="play">▶</button>
        <span id="st-tempo" class="muted small-text">0:00</span>
        <button class="st-cassetto-btn" data-azione="cassetto">⌃ Canzoni e parti</button>
        <button class="round" data-azione="annulla" ${pos > 0 ? '' : 'disabled'} aria-label="Annulla">↶</button>
        <button class="round" data-azione="rifai" ${pos < storia.length - 1 ? '' : 'disabled'} aria-label="Rifai">↷</button>
        <button class="st-claude" data-azione="claude" aria-label="Chiedi a Claude">✨</button>
      </footer>
    </div>`;
    gesti();
  }
  const sezAperte = new Set(['durata']);              // sezioni aperte dei pannelli (restano aperte ridisegnando)
  const SUONI = [['riser', '🚀 Riser'], ['impatto', '💥 Impatto'], ['sirena', '🚨 Sirena'], ['tromba', '📯 Tromba']];
  const TRANS = [['nessuna', 'Nessuna'], ['stop', '⏹ Stop giradischi'], ['eco', '◌ Eco che sfuma'], ['riverbero', '≋ Coda di riverbero'], ['roll', '⟳ Roll'], ['filtro', '↘ Filtro che si chiude']];
  const sez = (id, titolo, corpo, extra = '') => `<details class="st-sez" data-sez="${id}" ${sezAperte.has(id) ? 'open' : ''}><summary>${titolo}${extra}</summary>${corpo}</details>`;
  function pannelloBlocco(bl, i) {
    const fade = (bl.effetti || []).find((e) => e.tipo === 'dissolvenza') || {};
    const suoni = new Map((bl.suoni || []).map((x) => [x.tipo, x.dove]));
    const nEff = (bl.effetti || []).filter((e) => e.tipo !== 'dissolvenza').length;
    return `<div class="st-pannello" data-pannello-b="${esc(bl.id)}">
      ${sez('durata', '⏱️ Durata e volume', `
        <div class="row"><span class="muted small-text">Durata</span>
          <button class="small" data-batt-meno="${esc(bl.id)}">−</button><b>${bl.battute} battute</b><button class="small" data-batt-piu="${esc(bl.id)}">+</button></div>
        <label class="st-slider">Volume del blocco <input type="range" min="0" max="1.5" step="0.05" value="${bl.volume ?? 1}" data-volblocco="${esc(bl.id)}"></label>
        ${prog.stile ? `<h4>Base del DJ AI</h4><div class="chips">${BASI.map(([v, l]) => `<button class="chip ${bl.base === v ? 'on' : ''}" data-base="${v}" data-b="${esc(bl.id)}">${l}</button>`).join('')}</div>
          <label class="st-slider">Volume base <input type="range" min="0" max="1.2" step="0.05" value="${bl.vol_base ?? 0.9}" data-volbase="${esc(bl.id)}"></label>` : ''}`)}
      ${sez('effetti', '✨ Effetti sul blocco', `<div class="eff-box" data-eff-blocco="${esc(bl.id)}">${EF.pannello(bl.effetti, sezAperte, 'b')}</div>`, nEff ? ` <span class="badge">${nEff}</span>` : '')}
      ${sez('suoni', '🔊 Suoni speciali', `<p class="muted small-text">Tocca per metterlo all'inizio, di nuovo per la fine, di nuovo per toglierlo.</p>
        <div class="chips">${SUONI.map(([t, n]) => `<button class="chip ${suoni.has(t) ? 'on' : ''}" data-suono="${t}" data-b="${esc(bl.id)}">${n}${suoni.has(t) ? ` · ${suoni.get(t) === 'fine' ? 'fine' : 'inizio'}` : ''}</button>`).join('')}</div>`, suoni.size ? ` <span class="badge">${suoni.size}</span>` : '')}
      ${sez('entrata', '↕️ Entrata, uscita e passaggio', `
        <h4>Entra piano (dissolvenza)</h4><div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${(fade.entrata_battute || 0) === v ? 'on' : ''}" data-fade="entrata_battute|${v}" data-b="${esc(bl.id)}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>
        <h4>Esce piano</h4><div class="chips">${[0, 1, 2, 4, 8].map((v) => `<button class="chip ${(fade.uscita_battute || 0) === v ? 'on' : ''}" data-fade="uscita_battute|${v}" data-b="${esc(bl.id)}">${v ? v + ' batt.' : 'No'}</button>`).join('')}</div>
        <h4>Passaggio al blocco dopo</h4><div class="chips">${TRANS.map(([v, n]) => `<button class="chip ${(bl.transizione || 'nessuna') === v ? 'on' : ''}" data-trans="${v}" data-b="${esc(bl.id)}">${n}</button>`).join('')}</div>`)}
      <div class="row st-azioni-blocco">
        <button class="small" data-azione-b="ascolta" data-b="${esc(bl.id)}">▶ Ascolta</button>
        <button class="small" data-azione-b="rinomina" data-b="${esc(bl.id)}">Rinomina</button>
        <button class="small" data-azione-b="duplica" data-b="${esc(bl.id)}">Duplica</button>
        <button class="small" data-azione-b="su" data-b="${esc(bl.id)}" ${i ? '' : 'disabled'}>↑</button>
        <button class="small" data-azione-b="giu" data-b="${esc(bl.id)}" ${i < prog.blocchi.length - 1 ? '' : 'disabled'}>↓</button>
        <button class="small danger-t" data-azione-b="elimina" data-b="${esc(bl.id)}">Elimina</button>
      </div></div>`;
  }

  // ---------------- trova blocchi e parti
  const blocco = (id) => prog.blocchi.find((b) => b.id === id);
  const parteCon = (id) => { for (const b of prog.blocchi) { const p = b.parti.find((x) => x.id === id); if (p) return [b, p]; } return [null, null]; };

  // ---------------- pannello di una parte
  async function apriParte(pid) {
    const [bl, p] = parteCon(pid);
    if (!p) return;
    const d = await dettagli(p.brano);
    const s = sheet('<div id="st-parte"></div>');
    const box = s.el.querySelector('#st-parte');
    let scelta = null; // frasi del testo: [prima, ultima]
    const aperteP = new Set();
    const disegnaP = () => {
      const [, q] = parteCon(pid); if (!q) { s.close(); return; }
      const eff = new Set((q.effetti || []).map((e) => e.tipo));
      const tono = (q.effetti || []).find((e) => e.tipo === 'tono')?.semitoni || 0;
      const pz = q.pezzo || {};
      box.innerHTML = `<h3>${PARTI[q.parte][0]} ${esc(PARTI[q.parte][1])} · ${esc(d.titolo)}</h3>
        <p class="muted small-text">Nel blocco “${esc(bl.nome)}” · ${esc(nomePezzo(q))}</p>
        <h4>Che pezzo</h4><div class="chips">
          ${d.ritornello ? `<button class="chip ${pz.voce === 'ritornello' ? 'on' : ''}" data-pz="ritornello">🔁 Ritornello</button>` : ''}
          ${(d.strofe || []).map((x, i) => `<button class="chip ${pz.voce === 'strofa' + (i + 1) ? 'on' : ''}" data-pz="strofa${i + 1}">Strofa ${i + 1}</button>`).join('')}
          <button class="chip ${!q.pezzo ? 'on' : ''}" data-pz="tutto">Dall'inizio</button>
        </div>
        ${(d.righe || []).length ? `<details ${pz.da != null ? 'open' : ''}><summary>Scegli le frasi del testo</summary>
          <p class="muted small-text">Tocca la prima e l'ultima frase da usare.</p>
          <ul class="list st-righe">${d.righe.map((r, i) => `<li class="tap ${scelta && i >= scelta[0] && i <= (scelta[1] ?? scelta[0]) ? 'sel' : ''}" data-riga="${i}"><span class="muted small-text">${Math.floor(r.da / 60)}:${String(Math.floor(r.da % 60)).padStart(2, '0')}</span> ${esc(r.testo)}</li>`).join('')}</ul></details>` : ''}
        <details><summary>Scegli le battute</summary><div class="row">
          dalla <input type="number" min="0" max="${d.battute}" value="${pz.battute?.[0] ?? 0}" id="st-b0" class="st-num"> alla
          <input type="number" min="1" max="${d.battute}" value="${pz.battute?.[1] ?? 8}" id="st-b1" class="st-num">
          <button class="small" data-pz="battute">Usa</button></div>
          <p class="muted small-text">Il brano ha ${d.battute} battute (${Math.round(d.bpm)} BPM).</p></details>
        <label class="st-slider">Volume <input type="range" min="0" max="1.5" step="0.05" value="${q.volume ?? 1}" id="st-vol"></label>
        <details class="st-sez" ${aperteP.has('pos') ? 'open' : ''} data-sezp="pos"><summary>📍 Posizione nel blocco</summary>
          <div class="row"><span class="muted small-text">Entra dopo</span><button class="small" data-entra="-1">−</button><b>${q.entra || 0} batt.</b><button class="small" data-entra="1">+</button></div>
          <h4>Quanto dura</h4><div class="chips">${[0, 1, 2, 4, 8, 16].map((v) => `<button class="chip ${(q.per || 0) === v ? 'on' : ''}" data-per="${v}">${v ? v + ' batt.' : 'Tutto il blocco'}</button>`).join('')}</div>
          <div class="row"><span class="muted small-text">Sposta un filo</span><button class="small" data-sposta="-1">◀ ¼</button><b>${(q.sposta || 0) > 0 ? '+' : ''}${q.sposta || 0}/4 di battito</b><button class="small" data-sposta="1">¼ ▶</button></div>
          <label class="st-slider">Sinistra <input type="range" min="-1" max="1" step="0.1" value="${q.pan || 0}" id="st-pan"> Destra</label>
          <div class="row"><span class="muted small-text">Tono</span><button class="small" data-tono="-1">−</button><b>${tono > 0 ? '+' : ''}${tono}</b><button class="small" data-tono="1">+</button>
            <label class="check st-rip"><input type="checkbox" id="st-rip" ${q.ripeti !== false ? 'checked' : ''}> Ripeti per tutto il blocco</label></div>
        </details>
        <details class="st-sez" open><summary>✨ Effetti${(q.effetti || []).filter((e) => e.tipo !== 'tono').length ? ` <span class="badge">${q.effetti.filter((e) => e.tipo !== 'tono').length}</span>` : ''}</summary>
          <div class="eff-box" data-eff-parte="1">${EF.pannello((q.effetti || []).filter((e) => e.tipo !== 'tono'), aperteP, 'p')}</div></details>
        <div class="row st-azioni">
          <button class="ghost" data-pa="ascolta">▶ Ascolta</button>
          <button class="ghost" data-pa="muto">${q.muto ? 'Rimetti' : 'Spegni'}</button>
          <button class="ghost" data-pa="elimina">Togli</button>
          <button class="primary" data-pa="fatto">Fatto</button></div>`;
    };
    disegnaP();
    const conParte = (fn, msg) => cambia((pr) => { for (const b of pr.blocchi) { const x = b.parti.find((y) => y.id === pid); if (x) fn(x, b); } }, msg);
    box.addEventListener('click', (ev) => {
      const t = ev.target;
      const z = t.closest('[data-pz]');
      if (z) {
        const v = z.dataset.pz;
        conParte((x) => {
          if (v === 'tutto') x.pezzo = null;
          else if (v === 'battute') { const a = +box.querySelector('#st-b0').value, b = +box.querySelector('#st-b1').value; if (b > a) x.pezzo = { battute: [a, b] }; }
          else x.pezzo = { voce: v };
        });
        disegnaP(); return;
      }
      const rg = t.closest('[data-riga]');
      if (rg) {
        const i = +rg.dataset.riga;
        if (!scelta || scelta[1] != null) scelta = [i, null];
        else {
          scelta = [Math.min(scelta[0], i), Math.max(scelta[0], i)];
          const a = d.righe[scelta[0]], b = d.righe[scelta[1]];
          conParte((x) => { x.pezzo = { da: a.da, a: b.a }; }, 'Frasi scelte ✓');
        }
        disegnaP(); return;
      }
      if (t.closest('[data-eff-parte]')) {
        const [, q0] = parteCon(pid);
        const tono = (q0.effetti || []).filter((e) => e.tipo === 'tono');
        const nuovi = EF.evento((q0.effetti || []).filter((e) => e.tipo !== 'tono'), t, 'click');
        if (nuovi) { conParte((x) => { x.effetti = [...nuovi, ...tono]; }); disegnaP(); return; }
      }
      const en = t.closest('[data-entra]');
      if (en) { conParte((x, b) => { x.entra = Math.max(0, Math.min(b.battute - 1, (x.entra || 0) + +en.dataset.entra)); if (!x.entra) delete x.entra; }); disegnaP(); return; }
      const pe = t.closest('[data-per]');
      if (pe) { conParte((x) => { x.per = +pe.dataset.per || undefined; if (!x.per) delete x.per; }); disegnaP(); return; }
      const sp = t.closest('[data-sposta]');
      if (sp) { conParte((x) => { x.sposta = Math.max(-8, Math.min(8, (x.sposta || 0) + +sp.dataset.sposta)); if (!x.sposta) delete x.sposta; }); disegnaP(); return; }
      const tn = t.closest('[data-tono]');
      if (tn) { conParte((x) => { x.effetti = (x.effetti || []).filter((e) => e.tipo !== 'tono'); const cur = (parteCon(pid)[1].effetti || []).find((e) => e.tipo === 'tono')?.semitoni || 0; const nv = Math.max(-12, Math.min(12, cur + +tn.dataset.tono)); if (nv) x.effetti.push({ tipo: 'tono', semitoni: nv }); }); disegnaP(); return; }
      const pa = t.closest('[data-pa]');
      if (pa) {
        const a = pa.dataset.pa;
        if (a === 'ascolta') suona({ soloBlocco: bl, soloParte: parteCon(pid)[1] });
        if (a === 'muto') { conParte((x) => { x.muto = !x.muto; }); disegnaP(); }
        if (a === 'elimina') { cambia((pr) => pr.blocchi.forEach((b) => { b.parti = b.parti.filter((x) => x.id !== pid); }), 'Parte tolta'); s.close(); }
        if (a === 'fatto') { ferma(); s.close(); }
      }
    });
    box.addEventListener('change', (ev) => {
      const t = ev.target;
      if (t.id === 'st-vol') conParte((x) => { x.volume = +t.value; });
      if (t.id === 'st-rip') conParte((x) => { x.ripeti = t.checked; });
      if (t.id === 'st-pan') conParte((x) => { x.pan = +t.value || undefined; if (!x.pan) delete x.pan; });
      if (t.closest('[data-eff-parte]')) {
        const [, q0] = parteCon(pid);
        const tono = (q0.effetti || []).filter((e) => e.tipo === 'tono');
        const nuovi = EF.evento((q0.effetti || []).filter((e) => e.tipo !== 'tono'), t, 'change');
        if (nuovi) { conParte((x) => { x.effetti = [...nuovi, ...tono]; }); disegnaP(); }
      }
    });
    box.addEventListener('toggle', (ev) => {
      const d = ev.target; if (!(d instanceof HTMLDetailsElement)) return;
      const k = d.dataset.sezp || (d.dataset.gruppo ? 'p' + d.dataset.gruppo : null); if (!k) return;
      d.open ? aperteP.add(k) : aperteP.delete(k);
    }, true);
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
            <p class="muted small-text">Tocca una parte e poi il blocco dove metterla. Tieni premuto per ascoltarla.</p>` : ''}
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
        inserisci = { brano: pr.dataset.brano, parte, pezzo };
        s.close();
        disegna();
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
      }, 380);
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
          disegna(); s.close();
        } catch (e) {
          toast(/404/.test(e.message) ? 'Questa versione è stata creata prima che il DJ AI salvasse le versioni: non si può ripristinare'
            : 'Per ripristinare una versione serve il PC acceso', 6000);
        }
        return;
      }
      const m = t.closest('[data-menu]')?.dataset.menu;
      if (m === 'chiudi') { box.querySelectorAll('audio').forEach((a) => a.pause()); s.close(); }
      if (m === 'rinomina') { const n = await askName('Nome del mix', prog.nome || ''); document.body.classList.add('no-scroll'); if (n) { cambia((pr) => { pr.nome = n; }); dis(); } }
      if (m === 'elimina' && await confirmSheet(`Eliminare il progetto “${prog.nome}”? I remix già creati restano.`, 'Elimina')) { eliminaProgetto(prog.id); ferma(); location.hash = '#/remix'; }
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
      disegna();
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

  // ---------------- gesti
  function gesti() {
    const root = document.getElementById('studio');
    if (!root || root.dataset.gesti) return;
    root.dataset.gesti = '1';
    const dita = new Map();
    let premuto = null; // { el, tipo, id, x, y, t, timer, stato: 'attesa'|'ascolto'|'trascina'|'scorri' }
    let pizzico = null, dueDita = null, ultimoTocco = { id: null, t: 0 }, fantasma = null;
    const sopra = (x, y) => document.elementFromPoint(x, y)?.closest('.st-blocco');

    root.addEventListener('pointerdown', (ev) => {
      dita.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY });
      if (dita.size === 2) {
        clearTimeout(premuto?.timer); premuto = null;
        const [a, b] = [...dita.values()];
        const bl = sopra((a.x + b.x) / 2, (a.y + b.y) / 2);
        pizzico = bl ? { id: bl.dataset.blocco, d0: Math.hypot(a.x - b.x, a.y - b.y), n0: blocco(bl.dataset.blocco)?.battute } : null;
        dueDita = { x0: (a.x + b.x) / 2, y0: (a.y + b.y) / 2 };
        return;
      }
      const parte = ev.target.closest('.st-blocchi .st-parte');
      const testa = ev.target.closest('.st-testa');
      if (!parte && !testa) return;
      const el = parte || testa;
      premuto = { el, tipo: parte ? 'parte' : 'blocco', id: parte ? parte.dataset.parte : testa.dataset.testa, x: ev.clientX, y: ev.clientY, stato: 'attesa' };
      premuto.timer = setTimeout(() => {
        if (!premuto || premuto.stato !== 'attesa') return;
        premuto.stato = 'ascolto';
        el.classList.add('premuto');
        navigator.vibrate?.(10);
        if (premuto.tipo === 'parte') { const [b, p] = parteCon(premuto.id); suona({ soloBlocco: b, soloParte: p }); }
        else suona({ soloBlocco: blocco(premuto.id) });
      }, 380);
    });
    root.addEventListener('pointermove', (ev) => {
      const d = dita.get(ev.pointerId); if (!d) return;
      d.x = ev.clientX; d.y = ev.clientY;
      if (dita.size === 2 && pizzico) {
        const [a, b] = [...dita.values()];
        const r = Math.hypot(a.x - b.x, a.y - b.y) / pizzico.d0;
        const n = Math.max(2, Math.min(64, Math.round((pizzico.n0 * r) / 2) * 2));
        pizzico.n = n;
        const lab = document.querySelector(`[data-batt="${pizzico.id}"]`); if (lab) lab.textContent = `${n} batt.`;
        return;
      }
      if (!premuto) return;
      const dx = ev.clientX - premuto.x, dy = ev.clientY - premuto.y;
      if (premuto.stato === 'attesa' && Math.hypot(dx, dy) > 10) {
        clearTimeout(premuto.timer);
        premuto.stato = Math.abs(dx) > Math.abs(dy) * 1.5 && premuto.tipo === 'parte' ? 'scorri' : 'nulla';
      }
      if (premuto.stato === 'ascolto' && Math.hypot(dx, dy) > 14) {
        ferma();
        premuto.stato = 'trascina';
        fantasma = premuto.el.cloneNode(true);
        fantasma.classList.add('st-fantasma');
        document.body.appendChild(fantasma);
      }
      if (premuto.stato === 'trascina' && fantasma) {
        fantasma.style.transform = `translate(${ev.clientX - 40}px, ${ev.clientY - 20}px)`;
        // vicino ai bordi la pagina scorre da sola, per arrivare ai blocchi fuori schermo
        const h = window.innerHeight;
        if (ev.clientY < 130) window.scrollBy(0, -Math.max(4, (130 - ev.clientY) / 4));
        else if (ev.clientY > h - 150) window.scrollBy(0, Math.max(4, (ev.clientY - (h - 150)) / 4));
        document.querySelectorAll('.st-blocco').forEach((x) => x.classList.toggle('sopra', x === sopra(ev.clientX, ev.clientY)));
      }
      if (premuto.stato === 'scorri') premuto.el.style.transform = `translateX(${Math.max(-80, Math.min(80, dx))}px)`;
    });
    // durante il trascinamento la pagina non deve scorrere
    root.addEventListener('touchmove', (ev) => { if (premuto && (premuto.stato === 'trascina' || premuto.stato === 'ascolto' || premuto.stato === 'scorri') || pizzico) ev.preventDefault(); }, { passive: false });
    const finisci = (ev) => {
      const d = dita.get(ev.pointerId);
      dita.delete(ev.pointerId);
      if (pizzico && dita.size < 2) {
        const pz = pizzico; pizzico = null;
        if (pz.n && pz.n !== pz.n0) cambia((pr) => { const b = pr.blocchi.find((x) => x.id === pz.id); if (b) b.battute = pz.n; }, `${pz.n} battute`);
        if (d && dueDita) {
          const dx = d.x - d.x0;
          if (Math.abs(dx) > 70 && (!pz.n || pz.n === pz.n0)) { dx < 0 ? annulla() : rifai(); }
        }
        dueDita = null;
        return;
      }
      if (dueDita && dita.size === 0) {
        if (d) { const dx = d.x - d.x0; if (Math.abs(dx) > 70) dx < 0 ? annulla() : rifai(); }
        dueDita = null;
        return;
      }
      if (!premuto) return;
      const p = premuto; premuto = null;
      clearTimeout(p.timer);
      p.el.classList.remove('premuto');
      if (p.stato === 'ascolto') { ferma(); return; }
      if (p.stato === 'trascina') {
        fantasma?.remove(); fantasma = null;
        document.querySelectorAll('.st-blocco.sopra').forEach((x) => x.classList.remove('sopra'));
        const dest = sopra(ev.clientX, ev.clientY)?.dataset.blocco;
        if (!dest) return;
        if (p.tipo === 'parte') cambia((pr) => {
          let mossa; pr.blocchi.forEach((b) => { const i = b.parti.findIndex((x) => x.id === p.id); if (i >= 0) mossa = b.parti.splice(i, 1)[0]; });
          if (mossa) pr.blocchi.find((b) => b.id === dest).parti.push(mossa);
        }, 'Parte spostata');
        else if (dest !== p.id) cambia((pr) => {
          const i = pr.blocchi.findIndex((b) => b.id === p.id); const [b] = pr.blocchi.splice(i, 1);
          pr.blocchi.splice(pr.blocchi.findIndex((x) => x.id === dest), 0, b);
        }, 'Blocco spostato');
        return;
      }
      if (p.stato === 'scorri') {
        const dx = ev.clientX - p.x;
        p.el.style.transform = '';
        if (Math.abs(dx) > 50) cambia((pr) => { pr.blocchi.forEach((b) => b.parti.forEach((x) => { if (x.id === p.id) x.muto = dx < 0; })); }, dx < 0 ? 'Parte spenta (scorri a destra per rimetterla)' : 'Parte rimessa');
        return;
      }
      if (p.stato !== 'attesa') return;
      if (inserisci) return;          // si sta mettendo una parte: il tocco serve solo a scegliere il blocco
      // tocco semplice / doppio tocco
      const ora = Date.now();
      if (p.tipo === 'blocco' && ultimoTocco.id === p.id && ora - ultimoTocco.t < 320) {
        ultimoTocco = { id: null, t: 0 };
        cambia((pr) => { const i = pr.blocchi.findIndex((b) => b.id === p.id); const copia = JSON.parse(JSON.stringify(pr.blocchi[i])); copia.id = uid(); copia.parti.forEach((x) => { x.id = uid(); }); pr.blocchi.splice(i + 1, 0, copia); }, 'Blocco duplicato');
        return;
      }
      ultimoTocco = { id: p.id, t: ora };
      if (p.tipo === 'parte') apriParte(p.id);
      else setTimeout(() => { if (ultimoTocco.id === p.id && Date.now() - ultimoTocco.t >= 300) { aperto = aperto === p.id ? null : p.id; disegna(); } }, 330);
    };
    root.addEventListener('pointerup', finisci);
    root.addEventListener('pointercancel', (ev) => { dita.delete(ev.pointerId); if (premuto?.stato === 'ascolto') ferma(); fantasma?.remove(); fantasma = null; premuto = null; pizzico = null; });
    root.addEventListener('contextmenu', (ev) => ev.preventDefault());

    // tocchi su pulsanti
    root.addEventListener('click', async (ev) => {
      const t = ev.target;
      const bersaglio = inserisci && t.closest('.st-blocco');
      if (bersaglio && !t.closest('button')) {
        const ins = inserisci; inserisci = null;
        cambia((pr) => pr.blocchi.find((b) => b.id === bersaglio.dataset.blocco).parti.push({ id: uid(), brano: ins.brano, parte: ins.parte, pezzo: ins.pezzo, volume: ins.parte === 'vocals' ? 1.1 : 0.9, effetti: [], ripeti: true }), 'Parte aggiunta ✓');
        return;
      }
      const az = t.closest('[data-azione]')?.dataset.azione;
      if (az === 'esci') { ferma(); location.hash = '#/remix'; }
      if (az === 'rinomina') { const n = await askName('Nome del mix', prog.nome || ''); document.body.classList.remove('no-scroll'); if (n) cambia((pr) => { pr.nome = n; }); }
      if (az === 'tempo') apriTempo();
      if (az === 'menu') apriMenu();
      if (az === 'crea') crea();
      if (az === 'play') { if (suonano.length) ferma(); else suona({ daBlocco: Math.max(0, prog.blocchi.findIndex((b) => b.id === aperto)) }); }
      if (az === 'cassetto') apriCassetto();
      if (az === 'annulla') annulla();
      if (az === 'rifai') rifai();
      if (az === 'claude') chiediClaude();
      if (az === 'annulla-ins') { inserisci = null; disegna(); }
      if (az === 'nuovo-blocco') cambia((pr) => pr.blocchi.push({ id: uid(), nome: `Blocco ${pr.blocchi.length + 1}`, battute: 8, base: 'pieno', vol_base: 0.9, effetti: [], parti: [] }), 'Blocco aggiunto');
      const b = t.closest('[data-b]')?.dataset.b;
      if (t.closest('[data-batt-meno]')) cambia((pr) => { const x = pr.blocchi.find((y) => y.id === t.closest('[data-batt-meno]').dataset.battMeno); x.battute = Math.max(2, x.battute - 2); });
      if (t.closest('[data-batt-piu]')) cambia((pr) => { const x = pr.blocchi.find((y) => y.id === t.closest('[data-batt-piu]').dataset.battPiu); x.battute = Math.min(64, x.battute + 2); });
      if (t.closest('[data-base]')) cambia((pr) => { pr.blocchi.find((y) => y.id === b).base = t.closest('[data-base]').dataset.base; });
      const eb = t.closest('[data-eff-blocco]');
      if (eb) { const nuovi = EF.evento(blocco(eb.dataset.effBlocco).effetti, t, 'click'); if (nuovi) { cambia((pr) => { pr.blocchi.find((y) => y.id === eb.dataset.effBlocco).effetti = nuovi; }); return; } }
      if (t.closest('[data-suono]')) {
        const tipo = t.closest('[data-suono]').dataset.suono;
        cambia((pr) => { const x = pr.blocchi.find((y) => y.id === b); x.suoni = x.suoni || []; const c = x.suoni.find((y) => y.tipo === tipo);
          if (!c) x.suoni.push({ tipo, dove: 'inizio' }); else if (c.dove === 'inizio') c.dove = 'fine'; else x.suoni = x.suoni.filter((y) => y !== c); });
      }
      if (t.closest('[data-fade]')) {
        const [k, v] = t.closest('[data-fade]').dataset.fade.split('|');
        cambia((pr) => { const x = pr.blocchi.find((y) => y.id === b); x.effetti = x.effetti || []; let f = x.effetti.find((e) => e.tipo === 'dissolvenza');
          if (!f) { f = { tipo: 'dissolvenza' }; x.effetti.push(f); } f[k] = +v; if (!f.entrata_battute && !f.uscita_battute) x.effetti = x.effetti.filter((e) => e !== f); });
      }
      if (t.closest('[data-trans]')) cambia((pr) => { pr.blocchi.find((y) => y.id === b).transizione = t.closest('[data-trans]').dataset.trans; });
      const ab = t.closest('[data-azione-b]')?.dataset.azioneB;
      if (ab === 'ascolta') suona({ soloBlocco: blocco(b) });
      if (ab === 'rinomina') { const n = await askName('Nome del blocco', blocco(b).nome); document.body.classList.remove('no-scroll'); if (n) cambia((pr) => { pr.blocchi.find((y) => y.id === b).nome = n; }); }
      if (ab === 'duplica') cambia((pr) => { const i = pr.blocchi.findIndex((y) => y.id === b); const c = JSON.parse(JSON.stringify(pr.blocchi[i])); c.id = uid(); c.parti.forEach((x) => { x.id = uid(); }); pr.blocchi.splice(i + 1, 0, c); }, 'Blocco duplicato');
      if (ab === 'su' || ab === 'giu') cambia((pr) => { const i = pr.blocchi.findIndex((y) => y.id === b); const j = ab === 'su' ? i - 1 : i + 1; [pr.blocchi[i], pr.blocchi[j]] = [pr.blocchi[j], pr.blocchi[i]]; });
      if (ab === 'elimina' && await confirmSheet(`Eliminare il blocco “${blocco(b).nome}”?`, 'Elimina')) { aperto = null; cambia((pr) => { pr.blocchi = pr.blocchi.filter((y) => y.id !== b); }, 'Blocco eliminato'); }
    });
    root.addEventListener('change', (ev) => {
      const t = ev.target;
      if (t.dataset.volbase) cambia((pr) => { pr.blocchi.find((y) => y.id === t.dataset.volbase).vol_base = +t.value; });
      if (t.dataset.volblocco) cambia((pr) => { pr.blocchi.find((y) => y.id === t.dataset.volblocco).volume = +t.value; });
      const eb = t.closest('[data-eff-blocco]');
      if (eb) { const nuovi = EF.evento(blocco(eb.dataset.effBlocco).effetti, t, 'change'); if (nuovi) cambia((pr) => { pr.blocchi.find((y) => y.id === eb.dataset.effBlocco).effetti = nuovi; }); }
    });
    // le sezioni aperte/chiuse dei pannelli restano come le lasci
    root.addEventListener('toggle', (ev) => {
      const d = ev.target; if (!(d instanceof HTMLDetailsElement)) return;
      const k = d.dataset.sez || (d.dataset.gruppo ? 'b' + d.dataset.gruppo : null); if (!k) return;
      d.open ? sezAperte.add(k) : sezAperte.delete(k);
    }, true);
  }

  salvaLocale(prog);
  disegna();
  document.addEventListener('touchend', sblocca, { once: true, capture: true });
  document.addEventListener('click', sblocca, { once: true, capture: true });
  if (online) setTimeout(() => prepara(), 400);
  // girando il telefono la linea del tempo riparte dall'inizio
  const gira = () => { if (!stillHere()) { window.removeEventListener('orientationchange', gira); window.removeEventListener('resize', giraR); return; } window.scrollTo(0, 0); document.getElementById('st-blocchi')?.scrollTo(0, 0); };
  let ultimaOr = innerWidth > innerHeight;
  const giraR = () => { const o = innerWidth > innerHeight; if (o !== ultimaOr) { ultimaOr = o; gira(); } };
  window.addEventListener('orientationchange', gira);
  window.addEventListener('resize', giraR);
  window.addEventListener('hashchange', ferma, { once: true });
}

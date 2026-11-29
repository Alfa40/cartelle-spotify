// Effetti dello Studio: elenco a gruppi, pannello per sceglierli e regolarli, e la loro versione "veloce"
// per l'ascolto sul telefono (Web Audio). Alcuni si sentono solo nel remix finale fatto dal PC.

export const GRUPPI = [
  ['🎛️ Filtri', [['passabasso', 'Passa-basso'], ['passaalto', 'Passa-alto'], ['filtro', 'Filtro medio'], ['radio', 'Radio / telefono'], ['sweep_su', 'Sweep che si apre'], ['sweep_giu', 'Sweep che si chiude']]],
  ['🌌 Spazio', [['eco', 'Eco a tempo'], ['riverbero', 'Riverbero'], ['coda_riverbero', 'Coda di riverbero']]],
  ['🥁 Ritmo', [['gate', 'Gate ritmico'], ['chop', 'Chop'], ['roll', 'Roll finale'], ['pompa', 'Pompa (sidechain)']]],
  ['🎨 Colore', [['distorsione', 'Distorsione'], ['lofi', 'Lo-fi'], ['phaser', 'Phaser'], ['chorus', 'Chorus'], ['bassi', 'Bassi'], ['acuti', 'Acuti']]],
  ['🌀 Movimento', [['mezzo_tempo', 'Metà tempo'], ['reverse', 'Al contrario'], ['stop_nastro', 'Stop giradischi'], ['avvio_nastro', 'Avvio giradischi'], ['autopan', 'Autopan']]],
];
const NOMI = Object.fromEntries(GRUPPI.flatMap(([, l]) => l));
export const nomeEffetto = (t) => NOMI[t] || ({ sweep: 'Sweep', tono: 'Tono', volume: 'Volume', dissolvenza: 'Dissolvenza' }[t] || t);
const CON_DIVISIONE = new Set(['eco', 'gate']);
const IN_DB = new Set(['bassi', 'acuti']);
const SOLO_NEL_REMIX = new Set(['phaser', 'chorus', 'reverse', 'stop_nastro', 'avvio_nastro', 'roll', 'coda_riverbero', 'mezzo_tempo']);
export const ICONA = { passabasso: '◐', passaalto: '◑', filtro: '◐', radio: '📻', sweep: '↗', sweep_su: '↗', sweep_giu: '↘', eco: '◌', riverbero: '≋', coda_riverbero: '≋', gate: '▚', chop: '⚡', roll: '⟳', pompa: '♒', distorsione: '🔥', lofi: '📼', phaser: '〰', chorus: '〰', bassi: '🔈', acuti: '🔔', mezzo_tempo: '🐢', reverse: '⏪', stop_nastro: '⏹', avvio_nastro: '⏯', autopan: '↔', tono: '♯' };

// Pannello: gruppi che si aprono, etichette da accendere, e per quelle accese il cursore "quanto" (o i dB, o la divisione).
export function pannello(effetti, aperti, chiave) {
  const att = new Map((effetti || []).map((e) => [e.tipo === 'sweep' ? 'sweep_su' : e.tipo, e]));
  return GRUPPI.map(([g, lista]) => {
    const quanti = lista.filter(([t]) => att.has(t)).length;
    return `<details class="eff-gruppo" ${quanti || aperti.has(chiave + g) ? 'open' : ''} data-gruppo="${g}">
      <summary>${g}${quanti ? ` <span class="badge">${quanti}</span>` : ''}</summary>
      <div class="chips">${lista.map(([t, n]) => `<button class="chip ${att.has(t) ? 'on' : ''}" data-eff="${t}">${ICONA[t] || ''} ${n}</button>`).join('')}</div>
      ${lista.filter(([t]) => att.has(t)).map(([t, n]) => {
        const e = att.get(t);
        const q = e.quanto ?? 0.5;
        return `<div class="eff-param">
          <span class="eff-nome">${n}${SOLO_NEL_REMIX.has(t) ? ' <small class="muted">(si sente nel remix)</small>' : ''}</span>
          ${IN_DB.has(t) ? `<input type="range" min="-12" max="12" step="1" value="${e.valore ?? (t === 'bassi' ? 6 : 4)}" data-eff-db="${t}"><b>${(e.valore ?? (t === 'bassi' ? 6 : 4)) > 0 ? '+' : ''}${e.valore ?? (t === 'bassi' ? 6 : 4)} dB</b>`
            : `<input type="range" min="0" max="1" step="0.05" value="${q}" data-eff-q="${t}"><b>${Math.round(q * 100)}%</b>`}
          ${CON_DIVISIONE.has(t) ? `<div class="chips eff-div">${['1/4', '1/8', '3/16', '1/16'].map((d) => `<button class="chip ${(e.divisione || (t === 'eco' ? '3/16' : '1/16')) === d ? 'on' : ''}" data-eff-div="${t}|${d}">${d}</button>`).join('')}</div>` : ''}
        </div>`;
      }).join('')}
    </details>`;
  }).join('');
}

// Applica un tocco/cursore del pannello alla lista di effetti. Restituisce la lista nuova (o null se non c'entra).
export function evento(effetti, t, tipoEvento) {
  const lista = (effetti || []).map((e) => ({ ...e }));
  const trova = (tipo) => lista.find((e) => e.tipo === tipo || (tipo === 'sweep_su' && e.tipo === 'sweep'));
  const b = t.closest?.('[data-eff]');
  if (b && tipoEvento === 'click') {
    const tipo = b.dataset.eff;
    const c = trova(tipo);
    if (c) return lista.filter((e) => e !== c);
    const nuovo = { tipo, quanto: 0.5 };
    if (tipo === 'eco') nuovo.divisione = '3/16';
    if (tipo === 'gate') nuovo.divisione = '1/16';
    if (IN_DB.has(tipo)) { nuovo.valore = tipo === 'bassi' ? 6 : 4; delete nuovo.quanto; }
    return [...lista, nuovo];
  }
  const d = t.closest?.('[data-eff-div]');
  if (d && tipoEvento === 'click') { const [tipo, v] = d.dataset.effDiv.split('|'); const c = trova(tipo); if (c) c.divisione = v; return lista; }
  if (t.dataset?.effQ && tipoEvento === 'change') { const c = trova(t.dataset.effQ); if (c) c.quanto = +t.value; return lista; }
  if (t.dataset?.effDb && tipoEvento === 'change') { const c = trova(t.dataset.effDb); if (c) c.valore = +t.value; return lista; }
  return null;
}

// ---------------------------------------------------------------- ascolto sul telefono
let impulso = null;
function riverbero(c, secondi = 2.2) {
  if (impulso && impulso.sampleRate === c.sampleRate) return impulso;
  const n = Math.floor(c.sampleRate * secondi);
  impulso = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = impulso.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  }
  return impulso;
}
const curva = (fn) => { const k = new Float32Array(1024); for (let i = 0; i < 1024; i++) k[i] = fn((i / 1023) * 2 - 1); return k; };

// Catena di effetti: restituisce { ingresso, uscita }. t0/t1 = quando suona (secondi del contesto audio).
export function catena(c, effetti, { bat, t0, t1, pan = 0, volume = 1, ent = 0, usc = 0 }) {
  const ingresso = c.createGain();
  let nodo = ingresso;
  const attacca = (n) => { nodo.connect(n); nodo = n; return n; };
  const battito = bat / 4;
  for (const e of effetti || []) {
    const q = e.quanto ?? 0.5;
    const div = { '1/4': 1, '1/8': 0.5, '3/16': 0.75, '1/16': 0.25 }[e.divisione] || null;
    switch (e.tipo) {
      case 'passabasso': { const f = attacca(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.value = 8000 * Math.pow(0.04, q); break; }
      case 'passaalto': { const f = attacca(c.createBiquadFilter()); f.type = 'highpass'; f.frequency.value = 100 * Math.pow(30, q); break; }
      case 'filtro': { const f = attacca(c.createBiquadFilter()); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.5; break; }
      case 'radio': { const f = attacca(c.createBiquadFilter()); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.4; const w = attacca(c.createWaveShaper()); w.curve = curva((x) => Math.tanh(x * (2 + 4 * q))); break; }
      case 'sweep': case 'sweep_su': case 'sweep_giu': {
        const f = attacca(c.createBiquadFilter()); f.type = 'lowpass';
        const [a, b] = e.tipo === 'sweep_giu' ? [16000, 300] : [300, 16000];
        f.frequency.setValueAtTime(a, t0); f.frequency.exponentialRampToValueAtTime(b, Math.max(t0 + 0.1, t1)); break;
      }
      case 'eco': {
        const d = c.createDelay(4); d.delayTime.value = battito * (div || 0.75);
        const fb = c.createGain(); fb.gain.value = 0.25 + 0.5 * q;
        const wet = c.createGain(); wet.gain.value = 0.25 + 0.35 * q;
        const somma = c.createGain();
        nodo.connect(somma); nodo.connect(d); d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(somma);
        nodo = somma; break;
      }
      case 'riverbero': {
        const cv = c.createConvolver(); cv.buffer = riverbero(c);
        const wet = c.createGain(); wet.gain.value = 0.15 + 0.5 * q;
        const somma = c.createGain();
        nodo.connect(somma); nodo.connect(cv); cv.connect(wet); wet.connect(somma);
        nodo = somma; break;
      }
      case 'gate': case 'chop': {
        const g = attacca(c.createGain());
        const passo = battito * (div || 0.25);
        const prof = 0.5 + 0.5 * q;
        for (let t = t0, on = true; t < t1 && t < t0 + 120; t += passo / 2, on = !on) g.gain.setValueAtTime(on ? 1 : 1 - prof, t);
        break;
      }
      case 'pompa': {
        const g = attacca(c.createGain());
        const prof = 0.3 + 0.6 * q;
        for (let t = t0; t < t1 && t < t0 + 120; t += battito) { g.gain.setValueAtTime(1 - prof, t); g.gain.linearRampToValueAtTime(1, t + battito * 0.6); }
        break;
      }
      case 'distorsione': { const w = attacca(c.createWaveShaper()); w.curve = curva((x) => Math.tanh(x * (1.5 + 8 * q)) * (1 - 0.4 * q)); break; }
      case 'lofi': {
        const passi = Math.pow(2, 12 - 7 * q);
        const w = attacca(c.createWaveShaper()); w.curve = curva((x) => Math.round(x * passi) / passi);
        const f = attacca(c.createBiquadFilter()); f.type = 'lowpass'; f.frequency.value = 9000 - 5000 * q; break;
      }
      case 'bassi': { const f = attacca(c.createBiquadFilter()); f.type = 'lowshelf'; f.frequency.value = 120; f.gain.value = e.valore ?? 6; break; }
      case 'acuti': { const f = attacca(c.createBiquadFilter()); f.type = 'highshelf'; f.frequency.value = 6000; f.gain.value = e.valore ?? 4; break; }
      case 'autopan': {
        if (!c.createStereoPanner) break;
        const p = attacca(c.createStereoPanner());
        const o = c.createOscillator(); o.frequency.value = 1 / (bat / 2);
        const g = c.createGain(); g.gain.value = 0.3 + 0.6 * q; o.connect(g); g.connect(p.pan); o.start(t0); o.stop(t1 + 1);
        break;
      }
      case 'volume': { const g = attacca(c.createGain()); g.gain.value = e.valore ?? 1; break; }
      default: break; // gli altri si sentono nel remix fatto dal PC
    }
  }
  if (pan && c.createStereoPanner) { const p = attacca(c.createStereoPanner()); p.pan.value = Math.max(-1, Math.min(1, pan)); }
  const g = attacca(c.createGain());
  g.gain.setValueAtTime(ent ? 0 : volume, t0);
  if (ent) g.gain.linearRampToValueAtTime(volume, t0 + ent);
  if (usc) { g.gain.setValueAtTime(volume, Math.max(t0, t1 - usc)); g.gain.linearRampToValueAtTime(0, t1); }
  return { ingresso, uscita: nodo };
}

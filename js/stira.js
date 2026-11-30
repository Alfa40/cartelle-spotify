// Cambiare durata o tono di un suono sul telefono senza l'effetto "giradischi".
// Metodo WSOLA: si prendono finestre corte del suono e si ricuciono più fitte o più rade,
// cercando ogni volta il punto in cui l'onda combacia meglio con la precedente (niente scatti).
// Funziona su array di canali (Float32Array), così va bene sia nel worker sia nella pagina.

const finestre = new Map();
function hann(n) {
  if (!finestre.has(n)) { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); finestre.set(n, w); }
  return finestre.get(n);
}

// fattore = quanto deve durare il risultato rispetto all'originale (2 = il doppio, più lento; 0.5 = metà, più veloce)
export function stira(canali, sr, fattore, ms = 45) {
  const len = canali[0].length;
  if (Math.abs(fattore - 1) < 0.002 || len < 64) return canali.map((c) => c.slice());
  let N = 256; while (N * 2 <= sr * ms / 1000 * 1.2) N *= 2;   // 45 ms per la voce, più corta per i colpi
  while (N > 64 && N > len / 2) N >>= 1;
  const H = N >> 1, Ha = H / fattore, tol = Math.min(N >> 2, Math.max(8, Math.round(sr * 0.011)));
  const w = hann(N);
  const pad = H;                                            // silenzio prima e dopo: niente sfumatura all'inizio
  const lenP = len + 2 * pad + N + tol;
  const ing = canali.map((c) => { const x = new Float32Array(lenP); x.set(c, pad); return x; });
  const mono = new Float32Array(lenP);
  for (const x of ing) for (let i = 0; i < lenP; i++) mono[i] += x[i];
  const lenOut = Math.round((len + 2 * pad) * fattore);
  const out = canali.map(() => new Float32Array(lenOut + N));
  const L = H, maxPos = lenP - N - 1;
  let prec = 0;
  for (let k = 0, o = 0; o < lenOut; k++, o += H) {
    const nominale = Math.round(k * Ha);
    let pos = Math.min(nominale, maxPos);
    if (k > 0) {
      const t = prec + H;                                     // come continuerebbe naturalmente la finestra di prima
      let meglio = -Infinity, scelto = pos;
      const prova = (p) => {
        if (p < 0 || p > maxPos) return;
        let xy = 0, yy = 1e-9;
        for (let i = 0; i < L; i += 4) { const y = mono[p + i]; xy += mono[t + i] * y; yy += y * y; }
        const s = xy / Math.sqrt(yy);
        if (s > meglio) { meglio = s; scelto = p; }
      };
      for (let d = -tol; d <= tol; d += 3) prova(nominale + d);  // ricerca grossa
      const g = scelto;
      for (let d = -2; d <= 2; d++) if (d) prova(g + d);           // e poi fine
      pos = Math.max(0, Math.min(maxPos, scelto));
    }
    for (let c = 0; c < ing.length; c++) {
      const x = ing[c], y = out[c];
      for (let i = 0; i < N; i++) y[o + i] += x[pos + i] * w[i];
    }
    prec = pos;
  }
  const togli = Math.round(pad * fattore), n = Math.max(1, Math.round(len * fattore));
  return out.map((y) => y.slice(togli, togli + n));
}

// letto più veloce (rapporto > 1) o più lento, come un nastro: serve per il tono
export function ricampiona(canali, rapporto, n) {
  return canali.map((x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i * rapporto, j = Math.floor(t);
      if (j + 1 >= x.length) { if (j < x.length) y[i] = x[j]; continue; }
      const f = t - j; y[i] = x[j] * (1 - f) + x[j + 1] * f;
    }
    return y;
  });
}

// cambia il tono di "semitoni" lasciando la durata uguale
export function trasponi(canali, sr, semitoni, ms = 45) {
  if (!semitoni) return canali.map((c) => c.slice());
  const p = Math.pow(2, semitoni / 12), n = canali[0].length;
  return ricampiona(stira(canali, sr, p, ms), p, n);
}

// nel worker: { id, op, canali, sr, fattore | semitoni, ms } -> { id, canali }
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (ev) => {
    const { id, op, canali, sr, fattore, semitoni, ms } = ev.data;
    try {
      const r = op === 'trasponi' ? trasponi(canali, sr, semitoni, ms) : stira(canali, sr, fattore, ms);
      self.postMessage({ id, canali: r }, r.map((c) => c.buffer));
    } catch (e) { self.postMessage({ id, errore: String(e) }); }
  };
}

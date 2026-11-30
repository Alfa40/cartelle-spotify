// Elenco dei brani della libreria del PC, uguale dappertutto ("Scegli il brano" e lo Studio):
// generi in alto, filtri a comparsa (velocità, lingua, ritornello, artisti), brani divisi per genere.
import * as tags from './tags.js?v=35';

const FK = 'sp_dj_filtri';
export const LINGUE = { it: '🇮🇹 Italiano', en: '🇬🇧 Inglese', pt: '🇧🇷 Portoghese', es: '🇪🇸 Spagnolo', fr: '🇫🇷 Francese', de: '🇩🇪 Tedesco' };
const VEL = [['lento', 'Lenti (sotto 90)'], ['medio', 'Medi (90–110)'], ['veloce', 'Veloci (110–128)'], ['molto', 'Molto veloci (128+)']];

export const famiglie = (b) => {
  const g = String(b.genere || '').toLowerCase().replace(/[-_/]+/g, ' ');
  const out = g ? tags.FAMILIES.filter((x) => x.re.test(g)).map((x) => x.id) : [];
  return out.length ? out : ['_altro'];
};
const nomeFam = (id) => (id === '_altro' ? 'Altro / senza genere' : tags.familyName(id));
const velocita = (b) => {
  let x = Number(b.bpm) || 0;
  if (!x) return '';
  while (x >= 140) x /= 2;               // es. 172 → 86: nel rap spesso il tempo si legge doppio
  return x < 90 ? 'lento' : x < 110 ? 'medio' : x < 128 ? 'veloce' : 'molto';
};

// el: dove disegnare · brani(): la libreria · cerca(): testo cercato · riga(b, testa): <li> di un brano
// (testa = copertina + titolo + artista/BPM/lingua + genere) · dopo(t): altro in fondo (es. Spotify)
export function elencoBrani({ el, esc, hue, brani, cerca, riga, dopo = () => '', genereModificabile = true }) {
  const f = (() => { try { return { gen: [], vel: [], lingua: [], artisti: [], rit: false, ...JSON.parse(localStorage.getItem(FK)) }; } catch { return { gen: [], vel: [], lingua: [], artisti: [], rit: false }; } })();
  let apertiFiltri = false;
  const salvaF = () => localStorage.setItem(FK, JSON.stringify(f));
  const passa = (b, t) => (!t || `${b.titolo} ${b.artista} ${b.genere || ''}`.toLowerCase().includes(t))
    && (!f.gen.length || famiglie(b).some((x) => f.gen.includes(x)))
    && (!f.vel.length || f.vel.includes(velocita(b)))
    && (!f.lingua.length || f.lingua.includes(b.lingua || ''))
    && (!f.artisti.length || f.artisti.includes(b.artista))
    && (!f.rit || b.ha_ritornello);
  const testa = (b) => `<div class="cover folder-ico" style="--h:${hue(famiglie(b)[0])}">💿</div>
      <div class="txt"><span class="name">${esc(b.titolo)}</span>
        <span class="muted small-text">${esc(b.artista)}${b.bpm ? ` · ${Math.round(b.bpm)} BPM` : ''}${b.lingua && LINGUE[b.lingua] ? ' · ' + LINGUE[b.lingua].split(' ')[0] : ''}</span>
        <span class="gen-tag" ${genereModificabile ? `data-gen="${esc(b.id)}"` : ''}>🏷 ${esc(b.genere || 'genere?')}</span></div>`;
  const draw = () => {
    const t = cerca().trim().toLowerCase();
    const tutti = brani();
    const conta = (fn) => { const m = new Map(); tutti.forEach((b) => [].concat(fn(b)).forEach((k) => k && m.set(k, (m.get(k) || 0) + 1))); return m; };
    const gen = [...conta(famiglie)].sort((x, y) => y[1] - x[1]);
    const lingue = [...conta((b) => b.lingua)].filter(([k]) => LINGUE[k]);
    const artisti = [...conta((b) => b.artista)].sort((x, y) => y[1] - x[1]);
    const velC = conta(velocita);
    const lib = tutti.filter((b) => passa(b, t));
    const attivi = f.vel.length + f.lingua.length + f.artisti.length + (f.rit ? 1 : 0);
    const chip = (gruppo, v, label, n, on) => `<button class="chip ${on ? 'on' : ''}" data-f="${gruppo}" data-v="${esc(v)}">${esc(label)}${n != null ? ` <span class="muted">${n}</span>` : ''}</button>`;
    const r = (b) => riga(b, testa(b));
    // divisi per genere quando non si cerca e non si filtra il genere
    let elenco;
    if (!t && !f.gen.length) {
      const gruppi = gen.map(([g]) => [g, lib.filter((b) => famiglie(b)[0] === g)]).filter(([, l]) => l.length);
      elenco = gruppi.map(([g, l]) => `<h4>${esc(nomeFam(g))} (${l.length})</h4><ul class="list">${l.map(r).join('')}</ul>`).join('');
    } else {
      elenco = `<ul class="list">${lib.slice(0, 60).map(r).join('')}</ul>`;
    }
    el.innerHTML = `
      <div class="chips gen-chips">
        ${chip('tutti', '', 'Tutti', tutti.length, !f.gen.length)}
        ${gen.map(([g, n]) => chip('gen', g, nomeFam(g), n, f.gen.includes(g))).join('')}
      </div>
      <button class="link filtri-btn" data-apri-filtri>${apertiFiltri ? '▴' : '▾'} Filtri${attivi ? ` (${attivi})` : ''}</button>
      <div class="filtri-box" ${apertiFiltri ? '' : 'hidden'}>
        <h4>Velocità</h4><div class="chips">${VEL.map(([v, l]) => chip('vel', v, l, velC.get(v) || 0, f.vel.includes(v))).join('')}</div>
        ${lingue.length ? `<h4>Lingua</h4><div class="chips">${lingue.map(([v, n]) => chip('lingua', v, LINGUE[v], n, f.lingua.includes(v))).join('')}</div>` : ''}
        <h4>Testo</h4><div class="chips">${chip('rit', '1', '🔁 Solo con ritornello', null, f.rit)}</div>
        <h4>Artisti</h4><div class="chips">${artisti.map(([v, n]) => chip('artisti', v, v, n, f.artisti.includes(v))).join('')}</div>
        ${attivi || f.gen.length ? '<button class="link" data-azzera>Azzera i filtri</button>' : ''}
      </div>
      <h4>Nella libreria del PC (${lib.length}${lib.length !== tutti.length ? ` di ${tutti.length}` : ''})</h4>
      ${lib.length ? elenco : '<p class="muted small-text">Nessun brano con questi filtri.</p>'}
      ${dopo(t)}`;
  };
  // i tocchi su generi e filtri li gestisce l'elenco (prima di chi lo usa)
  el.addEventListener('click', (ev) => {
    const fb = ev.target.closest('[data-f]');
    const apri = ev.target.closest('[data-apri-filtri]'), azz = ev.target.closest('[data-azzera]');
    if (!fb && !apri && !azz) return;
    ev.stopImmediatePropagation();
    if (fb) {
      const { f: gruppo, v } = fb.dataset;
      if (gruppo === 'tutti') f.gen = [];
      else if (gruppo === 'rit') f.rit = !f.rit;
      else f[gruppo] = f[gruppo].includes(v) ? f[gruppo].filter((x) => x !== v) : [...f[gruppo], v];
      salvaF();
    } else if (apri) apertiFiltri = !apertiFiltri;
    else Object.assign(f, { gen: [], vel: [], lingua: [], artisti: [], rit: false }), salvaF();
    draw();
  });
  return { draw };
}

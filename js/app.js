import * as auth from './auth.js?v=56';
import * as api from './api.js?v=56';
import * as folders from './folders.js?v=56';
import * as lib from './library.js?v=56';
import * as crit from './criteria.js?v=56';
import * as catalog from './catalog.js?v=56';
import * as tags from './tags.js?v=56';
import { ICONS } from './icons.js?v=56';
import * as dj from './dj.js?v=56';
import * as spesa from './spesa.js?v=56';
import * as studio from './studio.js?v=56';
import { elencoBrani } from './brani.js?v=56';
import * as ordina from './ordina.js?v=56';
import * as scopri from './scopri.js?v=56';

const app = document.getElementById('app');
const showError = (msg) => toast(`Errore: ${msg}`, 8000);
window.addEventListener('error', (e) => showError(e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason?.message || String(e.reason)));
const btnLogout = document.getElementById('btn-logout');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, ms = 3500) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

// avviso in basso con il tasto "Annulla" (per qualche secondo)
function annullabile(msg, annulla, ms = 5000) {
  document.getElementById('annulla-barra')?.remove();
  const el = document.createElement('div');
  el.id = 'annulla-barra'; el.className = 'annulla-barra';
  el.innerHTML = `<span></span><button class="small">Annulla</button>`;
  el.querySelector('span').textContent = msg;
  document.body.appendChild(el);
  const via = () => { el.classList.add('via'); setTimeout(() => el.remove(), 250); };
  const t = setTimeout(via, ms);
  el.querySelector('button').addEventListener('click', () => { clearTimeout(t); via(); annulla(); });
}

btnLogout.addEventListener('click', () => {
  auth.logout();
  start();
});

// ---------- Schermata 1: inserire il Client ID ----------
function showSetup(message) {
  btnLogout.hidden = true;
  const uri = auth.redirectUri();
  app.innerHTML = `
    <section class="card">
      <h2>Collega la tua app Spotify</h2>
      ${message ? `<p class="error">${esc(message)}</p>` : ''}
      <ol class="steps">
        <li>Apri <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> ed entra con il tuo account Spotify.</li>
        <li>Premi <b>Create app</b>. Nome e descrizione come vuoi.</li>
        <li>In <b>Redirect URIs</b> incolla questo indirizzo e premi <b>Add</b>:
          <div class="copy"><code id="uri">${esc(uri)}</code><button id="btn-copy" class="small">Copia</button></div>
        </li>
        <li>In <b>Which API/SDKs</b> spunta <b>Web API</b>, accetta le condizioni e salva.</li>
        <li>Apri <b>Settings</b> dell'app, copia il <b>Client ID</b> e incollalo qui sotto.</li>
      </ol>
      <label for="client-id">Client ID</label>
      <input id="client-id" autocomplete="off" spellcheck="false" placeholder="es. 1a2b3c4d…" value="${esc(auth.getClientId())}">
      <button id="btn-save" class="primary">Salva e collegati</button>
    </section>`;

  document.getElementById('btn-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(uri); toast('Indirizzo copiato'); }
    catch { toast('Tieni premuto sull\'indirizzo per copiarlo'); }
  };
  document.getElementById('btn-save').onclick = () => {
    const id = document.getElementById('client-id').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) {
      toast('Il Client ID è fatto di 32 caratteri (numeri e lettere a-f)');
      return;
    }
    auth.setClientId(id);
    auth.login();
  };
}

// ---------- Schermata 2: collegarsi ----------
function showLogin(message) {
  btnLogout.hidden = true;
  app.innerHTML = `
    <section class="card center">
      <h2>Accedi a Spotify</h2>
      ${message ? `<p class="error">${esc(message)}</p>` : ''}
      <p class="muted">L'app ti chiederà il permesso di leggere le tue playlist, i tuoi ascolti e di comandare la riproduzione.</p>
      <button id="btn-login" class="primary">Collegati a Spotify</button>
      <button id="btn-change" class="link">Cambia Client ID</button>
    </section>`;
  document.getElementById('btn-login').onclick = () => auth.login();
  document.getElementById('btn-change').onclick = () => showSetup();
}

// ---------- Riproduzione: trova un dispositivo, se non c'è apre Spotify ----------
// Spotify si può comandare solo dove la sua app è accesa. Se non c'è nessun dispositivo,
// apriamo l'app Spotify e, quando l'utente torna qui, facciamo partire la musica.
let pendingPlay = null; // { run: (deviceId) => Promise, label }

const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const SPOTIFY_APP = IS_IOS
  ? 'spotify:'
  : 'intent://open#Intent;scheme=spotify;package=com.spotify.music;S.browser_fallback_url=https%3A%2F%2Fopen.spotify.com%2F;end';

function pickDevice(list) {
  return list.find((d) => d.is_active)
    || list.find((d) => d.type === 'Smartphone')
    || list[0];
}

async function play(run, label) {
  try {
    const device = pickDevice(await api.devices());
    if (!device) {
      pendingPlay = { run, label, since: Date.now() };
      toast('Apro Spotify… torna qui e la musica parte da sola', 6000);
      location.href = SPOTIFY_APP;
      return;
    }
    const msg = await run(device.id);
    toast(msg || `▶ ${label}`);
  } catch (e) {
    toast(e.reason === 'PREMIUM_REQUIRED' ? 'Per far partire la musica serve Spotify Premium' : `Non parte: ${e.message}`);
  }
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !pendingPlay) return;
  const job = pendingPlay;
  pendingPlay = null;
  if (Date.now() - job.since > 5 * 60_000) return; // richiesta troppo vecchia, lasciamo stare
  toast('Cerco Spotify…', 10000);
  // Appena aperta, l'app Spotify può metterci qualche secondo a farsi vedere.
  for (let i = 0; i < 8; i++) {
    try {
      const device = pickDevice(await api.devices());
      if (device) {
        const msg = await job.run(device.id);
        toast(msg || `▶ ${job.label}`);
        return;
      }
    } catch (e) {
      // Su iPhone Spotify in secondo piano a volte non risponde subito ("dispositivo non trovato"): si riprova.
      if (!(e.status === 404 || e.status === 502 || e.status === 503) || i === 7) {
        toast(`Non parte: ${e.message}`);
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  toast(IS_IOS
    ? 'Spotify non risponde: aprilo, fai partire un brano qualsiasi, torna qui e premi di nuovo ▶'
    : 'Spotify non risponde: fai partire un brano qualsiasi in Spotify e riprova');
});

// ---------- Dati dell'account ----------
let state = { profile: null, playlists: [] };

const isMine = (p) => p.owner?.id === state.profile.id || p.collaborative;
const byId = (id) => state.playlists.find((p) => p.id === id);
const cover = (images, cls = 'cover') => images?.length
  ? `<img class="${cls}" src="${esc((cls === 'big-cover' ? images[0] : images.at(-1)).url)}" alt="" loading="lazy">`
  : `<div class="${cls}"></div>`;
const plSub = (p) => `${api.trackCount(p)} brani${isMine(p) ? '' : ' · di ' + esc(p.owner?.display_name || 'altri')}`;
const nPlaylist = (n) => `${n} playlist`;
// Colore pastello sempre uguale per lo stesso nome.
const hue = (s) => [...String(s)].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) % 360, 7);

async function loadAccount() {
  app.innerHTML = '<p class="muted center">Leggo il tuo account…</p>';
  const [profile, playlists] = await Promise.all([api.me(), api.myPlaylists()]);
  state = { profile, playlists };
  folders.prune(playlists.map((p) => p.id));
}

// ---------- Casuale su più playlist ----------
const MAX_MIX = 400; // brani mandati a Spotify in una volta

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Mescola i brani delle playlist scelte e li fa partire. Le playlist di altri non si possono
// leggere: se ci sono solo quelle se ne fa partire una a caso, altrimenti si saltano.
async function playMix(pls, deviceId) {
  if (pls.length === 1) { await api.playShuffled(pls[0], deviceId); return null; }
  const readable = pls.filter(isMine);
  const skipped = pls.length - readable.length;
  if (!readable.length) {
    const p = pls[Math.floor(Math.random() * pls.length)];
    await api.playShuffled(p, deviceId);
    return `▶ ${p.name} (scelta a caso: le playlist di altri non si possono mescolare)`;
  }
  const lists = await Promise.all(readable.map((p) => api.playlistTracksCached(p)));
  const uris = shuffle([...new Set(lists.flat().map((t) => t.uri))]).slice(0, MAX_MIX);
  if (!uris.length) return 'Le playlist scelte sono vuote';
  await api.playUris(uris, deviceId);
  return `▶ ${uris.length} brani mescolati da ${nPlaylist(readable.length)}`
    + (skipped ? ` · ${skipped} di altri ${skipped === 1 ? 'saltata' : 'saltate'}` : '');
}

function playFolder(f) {
  const pls = f.playlists.filter((id) => !f.off.includes(id)).map(byId).filter(Boolean);
  if (!pls.length) { toast('Spunta almeno una playlist della cartella'); return; }
  if (pls.length > 1) toast('Preparo il mix…', 10000);
  play((d) => playMix(pls, d), `${f.name} in casuale`);
}

// ---------- Finestrelle (nome cartella, conferme, scelta playlist) ----------
function sheet(html) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  document.body.append(wrap);
  document.body.classList.add('no-scroll');
  const close = () => { wrap.remove(); document.body.classList.remove('no-scroll'); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  return { el: wrap.querySelector('.sheet'), close };
}

function askName(title, initial = '') {
  return new Promise((resolve) => {
    const s = sheet(`
      <h3>${esc(title)}</h3>
      <input id="sheet-name" maxlength="60" placeholder="es. Palestra, Viaggio, Relax" value="${esc(initial)}">
      <div class="row"><button class="ghost" data-x>Annulla</button><button class="primary" data-ok>Salva</button></div>`);
    const input = s.el.querySelector('input');
    const done = (v) => { s.close(); resolve(v); };
    s.el.querySelector('[data-x]').onclick = () => done(null);
    s.el.querySelector('[data-ok]').onclick = () => { const v = input.value.trim(); if (v) done(v); else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') s.el.querySelector('[data-ok]').click(); });
    setTimeout(() => input.focus(), 50);
  });
}

function confirmSheet(text, okLabel) {
  return new Promise((resolve) => {
    const s = sheet(`<p>${esc(text)}</p>
      <div class="row"><button class="ghost" data-x>Annulla</button><button class="primary danger" data-ok>${esc(okLabel)}</button></div>`);
    s.el.querySelector('[data-x]').onclick = () => { s.close(); resolve(false); };
    s.el.querySelector('[data-ok]').onclick = () => { s.close(); resolve(true); };
  });
}

// Elenco di tutte le playlist con le spunte: scegli quali stanno nella cartella.
function pickPlaylists(f) {
  return new Promise((resolve) => {
    const inside = new Set(f.playlists);
    const s = sheet(`
      <h3>Playlist in “${esc(f.name)}”</h3>
      <input id="pick-filter" placeholder="Cerca…" autocomplete="off">
      <ul class="list pick">
        ${state.playlists.map((p) => `
          <li data-name="${esc(p.name.toLowerCase())}">
            <label class="check">
              <input type="checkbox" value="${esc(p.id)}" ${inside.has(p.id) ? 'checked' : ''}>
              ${cover(p.images)}
              <span class="txt"><span class="name">${esc(p.name)}</span><span class="muted small-text">${plSub(p)}</span></span>
            </label>
          </li>`).join('')}
      </ul>
      <div class="row"><button class="primary" data-ok>Fatto</button></div>`);
    s.el.querySelector('#pick-filter').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      s.el.querySelectorAll('.pick li').forEach((li) => { li.hidden = q && !li.dataset.name.includes(q); });
    });
    s.el.querySelector('[data-ok]').onclick = () => {
      for (const cb of s.el.querySelectorAll('.pick input[type=checkbox]')) {
        if (cb.checked !== inside.has(cb.value)) folders.setMember(f.id, cb.value, cb.checked);
      }
      s.close();
      resolve();
    };
  });
}

async function newFolder(withPlaylist) {
  const name = await askName('Nuova cartella');
  if (!name) return null;
  const f = folders.create(name, withPlaylist ? [withPlaylist] : []);
  toast(`Cartella “${name}” creata`);
  return f;
}

// ---------- Pagina principale ----------
function showHome() {
  btnLogout.hidden = false;
  const { profile, playlists } = state;
  const all = folders.list();
  const hour = new Date().getHours();
  const hi = hour < 6 ? 'Buonanotte' : hour < 13 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const firstName = String(profile.display_name || profile.id).split(' ')[0];
  const mixes = crit.moods();
  app.innerHTML = `
    <section class="hello">
      ${profile.images?.[0]?.url ? `<img src="${esc(profile.images[0].url)}" alt="">` : `<div class="avatar">${ICONS.headphones}</div>`}
      <div>
        <h2>${hi}, ${esc(firstName)}</h2>
        <p class="muted small-text online">Collegato a Spotify</p>
      </div>
    </section>

    <div class="tiles">
      <button id="btn-criteria" class="tile t1"><span class="ico">${ICONS.dice}</span><b>Casuale con filtri</b><small>anni, generi, mood…</small></button>
      <button id="btn-rate" class="tile t2"><span class="ico">${ICONS.headphones}</span><b>Valuta</b><small>il brano in ascolto</small></button>
      <button id="btn-new" class="tile t3"><span class="ico">${ICONS.folderPlus}</span><b>Nuova cartella</b><small>di playlist</small></button>
      <button id="btn-catalog" class="tile t4"><span class="ico">${ICONS.deck}</span><b>DJ AI</b><small>${catalogRun ? 'ricerca in corso…' : 'remix e mashup'}</small></button>
      <button id="btn-scopri" class="tile t3 tile-largo"><span class="ico">${ICONS.dice}</span><b>Scopri musica nuova</b><small>simile alle tue playlist</small></button>
      <button id="btn-ordina" class="tile t5 tile-largo"><span class="ico">${ICONS.folder}</span><b>Ordina la mia musica</b><small>genere · lingua · artista · mood</small></button>
      <button id="btn-dalpc" class="tile t2 tile-largo"><span class="ico">${DP_ICO.pc}</span><b>Dal PC</b><small>brani nuovi e mix di ogni giorno</small></button>
    </div>

    <section class="card">
      <div class="card-head"><h3>Cartelle <span class="count">${all.length || ''}</span></h3><button class="small" data-go="#/casuale">🎛️ Filtri</button></div>
      ${all.length ? '' : '<p class="muted small-text">Crea una cartella e mettici le playlist che vuoi: la stessa playlist può stare in più cartelle.</p>'}
      <ul class="list folders">
        ${all.map((f) => `
          <li data-f="${esc(f.id)}" class="tap">
            <div class="cover folder-ico" style="--h:${hue(f.name)}">${ICONS.folder}</div>
            <div class="txt">
              <span class="name">${esc(f.name)}</span>
              <span class="muted small-text">${nPlaylist(f.playlists.length)}${f.off.length ? ` · ${f.playlists.length - f.off.length} spuntate` : ''}</span>
            </div>
            <button class="play" data-play-f="${esc(f.id)}" aria-label="Casuale su ${esc(f.name)}">▶</button>
          </li>`).join('')}
      </ul>
    </section>

    <section class="card" ${mixes.length ? '' : 'hidden'}>
      <div class="card-head"><h3>I tuoi mix <span class="count">${mixes.length || ''}</span></h3></div>
      <ul class="list moods">
        ${mixes.map((m) => `
          <li data-m="${esc(m.id)}" class="tap">
            <div class="cover folder-ico" style="--h:${hue(m.name)}">${ICONS.dice}</div>
            <div class="txt"><span class="name">${esc(m.name)}</span><span class="muted small-text">${esc(describe(m.criteria))}</span></div>
            <button class="play" data-play-m="${esc(m.id)}" aria-label="Fai partire ${esc(m.name)}">▶</button>
          </li>`).join('')}
      </ul>
    </section>

    <section class="card">
      <div class="card-head"><h3>Le tue playlist <span class="count">${playlists.length}</span></h3></div>
      <ul class="list playlists">
        ${playlists.map((p, i) => `
          <li data-i="${i}" class="tap">
            ${cover(p.images)}
            <div class="txt"><span class="name">${esc(p.name)}</span><span class="muted small-text">${plSub(p)}</span></div>
            <button class="play" data-play="${i}" aria-label="Fai partire ${esc(p.name)} in casuale">▶</button>
          </li>`).join('')}
      </ul>
    </section>`;

  document.getElementById('btn-criteria').onclick = () => { location.hash = '#/casuale'; };
  app.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { location.hash = b.dataset.go; }; });
  document.getElementById('btn-rate').onclick = () => rateNowPlaying();
  document.getElementById('btn-catalog').onclick = () => { location.hash = '#/remix'; };
  document.getElementById('btn-ordina').onclick = () => { location.hash = '#/ordina'; };
  document.getElementById('btn-dalpc').onclick = () => { location.hash = '#/dalpc'; };
  document.getElementById('btn-scopri').onclick = () => {
    const mie = state.playlists.filter(isMine), cart = folders.list();
    const s = sheet(`<h3>🔭 Scopri musica nuova simile a…</h3>
      <div id="sc-ultime"></div>
      <button class="primary" data-da="ora">🎧 Il brano in ascolto</button>
      <p class="muted small-text">Oppure parti da un genere, una lingua o un artista in “Ordina la mia musica” (tasto 🔭 Scopri).</p>
      ${cart.length ? `<h4>Cartelle</h4><div class="chips">${cart.map((f) => `<button class="chip" data-da="cart:${esc(f.id)}">📁 ${esc(f.name)}</button>`).join('')}</div>` : ''}
      <h4>Playlist</h4><div class="chips">${mie.map((p) => `<button class="chip" data-da="pl:${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>`);
    s.el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-da]'); if (b) { s.close(); location.hash = '#/scopri/' + encodeURIComponent(b.dataset.da); } });
    // le ricerche già fatte restano sul PC: si riaprono da qui per ascoltarle e votarle
    if (dj.configured()) dj.scopriElenco().then((l) => {
      const box = s.el.querySelector('#sc-ultime'); if (!box || !l?.length) return;
      const quando = (t) => { const d = new Date(t * 1000), oggi = new Date(); const ore = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
        return d.toDateString() === oggi.toDateString() ? `oggi ${ore}` : d.toDateString() === new Date(Date.now() - 864e5).toDateString() ? `ieri ${ore}` : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' }); };
      box.innerHTML = `<h4>Le tue ricerche</h4><ul class="list">${l.slice(0, 6).map((x) => `<li class="tap" data-da="id:${esc(x.id)}"><div class="txt"><span class="name">${esc(x.nome || x.artisti.join(', '))}</span><span class="muted small-text">${quando(x.creato)} · ${x.stato === 'pronto' ? `${x.n} canzoni` : esc(x.stato)}</span></div></li>`).join('')}</ul>`;
    }).catch(() => {});
  };
  app.querySelector('.moods').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-play-m]');
    if (btn) { playMood(crit.moods().find((m) => m.id === btn.dataset.playM)); return; }
    const row = ev.target.closest('li[data-m]');
    if (row) location.hash = `#/casuale/${row.dataset.m}`;
  });
  document.getElementById('btn-new').onclick = async () => {
    const f = await newFolder();
    if (f) location.hash = `#/cartella/${f.id}`;
  };
  app.querySelector('.folders').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-play-f]');
    if (btn) { playFolder(folders.get(btn.dataset.playF)); return; }
    const row = ev.target.closest('li[data-f]');
    if (row) location.hash = `#/cartella/${row.dataset.f}`;
  });
  app.querySelector('.playlists').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-play]');
    if (btn) {
      const p = playlists[btn.dataset.play];
      play((id) => api.playShuffled(p, id), `${p.name} in casuale`);
      return;
    }
    const row = ev.target.closest('li[data-i]');
    if (row) location.hash = `#/playlist/${playlists[row.dataset.i].id}`;
  });
}

// ---------- Pagina di una cartella ----------
function showFolder(id) {
  btnLogout.hidden = false;
  const f = folders.get(id);
  if (!f) { location.hash = ''; return; }
  const pls = f.playlists.map(byId).filter(Boolean);
  const on = pls.filter((p) => !f.off.includes(p.id));
  const others = on.filter((p) => !isMine(p)).length;

  app.innerHTML = `
    <button class="link back" onclick="location.hash=''">← Home</button>
    <section class="card">
      <h2>📁 ${esc(f.name)}</h2>
      <p class="muted small-text">${nPlaylist(pls.length)} · ${on.length} spuntate per il casuale</p>
      <button id="btn-play" class="primary" ${on.length ? '' : 'disabled'}>▶ Casuale ${on.length === pls.length ? 'su tutto' : `su ${nPlaylist(on.length)}`}</button>
      <button id="btn-filters" class="primary soft" ${pls.length ? '' : 'disabled'}>🎛️ Casuale con filtri</button>
      <button class="ghost" ${pls.length ? '' : 'disabled'} onclick="location.hash='#/scopri/cart:${esc(id)}'">🔭 Scopri musica nuova simile</button>
      ${others && on.length > 1 ? `<p class="muted small-text note">${others === 1 ? '1 playlist spuntata è' : `${others} playlist spuntate sono`} di altri: Spotify non ci fa leggere i loro brani, quindi nel mix vengono saltate.</p>` : ''}
      <div class="row tools">
        <button id="btn-edit" class="small">+ Aggiungi / togli playlist</button>
        <button id="btn-rename" class="small">Rinomina</button>
        <button id="btn-delete" class="small">Elimina</button>
      </div>
    </section>

    ${pls.length ? `
    <section class="card">
      <div class="row between">
        <h3>Playlist</h3>
        <span><button class="link" id="btn-all">Tutte</button><button class="link" id="btn-none">Nessuna</button></span>
      </div>
      <ul class="list in-folder">
        ${pls.map((p) => `
          <li>
            <label class="check-only" aria-label="Includi ${esc(p.name)} nel casuale">
              <input type="checkbox" value="${esc(p.id)}" ${f.off.includes(p.id) ? '' : 'checked'}>
            </label>
            <a class="row-link" href="#/playlist/${esc(p.id)}">
              ${cover(p.images)}
              <span class="txt"><span class="name">${esc(p.name)}</span><span class="muted small-text">${plSub(p)}</span></span>
            </a>
          </li>`).join('')}
      </ul>
    </section>` : '<section class="card"><p class="muted">La cartella è vuota: premi “+ Aggiungi / togli playlist”.</p></section>'}`;
  window.scrollTo(0, 0);

  document.getElementById('btn-play').onclick = () => playFolder(folders.get(id));
  document.getElementById('btn-filters').onclick = () => { location.hash = `#/casuale/cartella/${id}`; };
  document.getElementById('btn-edit').onclick = async () => { await pickPlaylists(folders.get(id)); showFolder(id); };
  document.getElementById('btn-rename').onclick = async () => {
    const name = await askName('Rinomina cartella', f.name);
    if (name) { folders.rename(id, name); showFolder(id); }
  };
  document.getElementById('btn-delete').onclick = async () => {
    if (await confirmSheet(`Eliminare la cartella “${f.name}”? Le playlist su Spotify non vengono toccate.`, 'Elimina')) {
      folders.remove(id);
      location.hash = '';
    }
  };
  if (!pls.length) return;
  document.getElementById('btn-all').onclick = () => { folders.setAllIncluded(id, true); showFolder(id); };
  document.getElementById('btn-none').onclick = () => { folders.setAllIncluded(id, false); showFolder(id); };
  app.querySelector('.in-folder').addEventListener('change', (ev) => {
    folders.setIncluded(id, ev.target.value, ev.target.checked);
    const y = window.scrollY;
    showFolder(id);
    window.scrollTo(0, y);
  });
}

// ---------- Pagina di una playlist ----------
async function showPlaylist(id) {
  btnLogout.hidden = false;
  const p = byId(id);
  if (!p) { location.hash = ''; return; }

  app.innerHTML = `
    <button class="link back" onclick="history.length > 1 ? history.back() : (location.hash='')">← Indietro</button>
    <section class="card pl-head">
      ${cover(p.images, 'big-cover')}
      <div>
        <h2>${esc(p.name)}</h2>
        <p class="muted small-text">${plSub(p)}</p>
        <button id="btn-shuffle" class="primary">▶ Casuale</button>
        ${isMine(p) ? `<button class="ghost" onclick="location.hash='#/scopri/pl:${esc(p.id)}'">🔭 Scopri simili</button>` : ''}
      </div>
    </section>
    <section class="card">
      <h3>Nelle cartelle</h3>
      <div id="chips" class="chips"></div>
    </section>
    <p id="loading" class="muted center">Carico i brani…</p>`;
  window.scrollTo(0, 0);
  document.getElementById('btn-shuffle').onclick = () => play((d) => api.playShuffled(p, d), `${p.name} in casuale`);

  const renderChips = () => {
    const box = document.getElementById('chips');
    if (!box) return;
    box.innerHTML = folders.list().map((f) => `
      <button class="chip ${f.playlists.includes(p.id) ? 'on' : ''}" data-f="${esc(f.id)}" aria-pressed="${f.playlists.includes(p.id)}">
        ${f.playlists.includes(p.id) ? '✓ ' : ''}${esc(f.name)}</button>`).join('')
      + '<button class="chip add" data-new>+ Nuova</button>';
  };
  renderChips();
  document.getElementById('chips').addEventListener('click', async (ev) => {
    const chip = ev.target.closest('button');
    if (!chip) return;
    if (chip.dataset.new !== undefined) { await newFolder(p.id); renderChips(); return; }
    const f = folders.get(chip.dataset.f);
    folders.setMember(f.id, p.id, !f.playlists.includes(p.id));
    renderChips();
  });

  if (!isMine(p)) {
    document.getElementById('loading').outerHTML = `<section class="card"><p class="muted">Questa playlist è di ${esc(p.owner?.display_name || 'un altro utente')}: dal 2026 Spotify non fa più vedere i brani delle playlist di altri alle app come questa. Puoi comunque farla partire con ▶ Casuale.</p></section>`;
    return;
  }

  let tracks;
  try {
    tracks = await api.playlistTracksCached(p);
  } catch (e) {
    const el = document.getElementById('loading');
    if (el) el.textContent = `Non riesco a leggere i brani: ${e.message}`;
    return;
  }
  const loading = document.getElementById('loading');
  if (!loading || location.hash !== `#/playlist/${id}`) return; // l'utente è già andato altrove

  loading.outerHTML = `
    <section class="card">
      <h3>Brani</h3>
      <ul class="list tracks">
        ${tracks.map((t, i) => `
          <li data-t="${i}" class="tap">
            ${cover(t.album?.images)}
            <div class="txt">
              <span class="name">${esc(t.name)}</span>
              <span class="muted small-text">${esc(t.artists?.map((a) => a.name).join(', '))}</span>
            </div>
            <span class="muted small-text">${fmtTime(t.duration_ms)}</span>
          </li>`).join('') || '<li class="muted">Playlist vuota</li>'}
      </ul>
    </section>`;

  app.querySelector('.tracks').addEventListener('click', (ev) => {
    const row = ev.target.closest('li[data-t]');
    if (!row) return;
    const t = tracks[row.dataset.t];
    play((d) => api.playFromTrack(p, t.uri, d), t.name);
  });
}

// ---------- Casuale con criteri ----------
const LAST_KEY = 'sp_last_criteria';
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY)) || {}; } catch { return {}; } };

const DECADE_LABEL = (d) => (d < 2000 ? `Anni '${String(d).slice(2)}` : `Anni ${d}`);
const yearsText = (c) => [...(c.decades || []).map((d) => (d < 2000 ? `'${String(d).slice(2)}` : String(d).slice(0, 3) + '0')), ...(c.years || [])].join(', ');

const OPTIONS = {
  origin: [['any', 'Indifferente'], ['it', '🇮🇹 Italiani'], ['foreign', '🌍 Stranieri']],
  explicit: [['any', 'Indifferente'], ['no', 'Senza parolacce'], ['only', 'Solo espliciti 🅴']],
  versions: [['any', 'Tutte'], ['orig', 'Solo originali'], ['only', 'Solo remix, live, sped up…']],
  feat: [['any', 'Indifferente'], ['solo', 'Artista da solo'], ['feat', 'Solo collaborazioni (feat.)']],
  liked: [['any', 'Indifferente'], ['yes', '💚 Solo quelli che ti piacciono'], ['no', 'Solo quelli non salvati']],
  vote: [['nodown', 'Salta i 👎'], ['up', 'Solo i 👍'], ['any', 'Tutti']],
  added: [['any', 'Indifferente'], ['month', 'Nell\'ultimo mese'], ['half', 'Negli ultimi 6 mesi'], ['old', 'Più di un anno fa']],
  pop: [['any', 'Indifferente'], ['hit', '🔝 Successi'], ['niche', '💎 Poco conosciuti']],
  listen: [['any', 'Indifferente'], ['fav', '⭐ I miei preferiti'], ['forgotten', '💤 Non li sento da tanto']],
  lengths: [['short', 'Corti (meno di 3 min)'], ['mid', 'Medi (3–5 min)'], ['long', 'Lunghi (più di 5 min)']],
  limit: [[0, 'Tutti'], [20, '20'], [50, '50'], [100, '100'], [200, '200']],
  minutes: [[0, 'Senza limite'], [30, '30 min'], [60, '1 ora'], [120, '2 ore'], [180, '3 ore']],
};
const optLabel = (k, v) => OPTIONS[k].find(([x]) => x === v)?.[1] || '';

function describe(c) {
  c = { ...crit.empty(), ...c };
  const p = [];
  if (c.source?.startsWith('folder:')) p.push('📁 ' + (folders.get(c.source.slice(7))?.name || 'cartella eliminata'));
  else if (c.source === 'liked') p.push('Brani che ti piacciono');
  if (c.decades.length || c.years.length) p.push(yearsText(c));
  if (c.yearFrom || c.yearTo) p.push(`${c.yearFrom || '…'}–${c.yearTo || '…'}`);
  const fams = c.famIn.map((f) => (f === crit.NO_GENRE ? 'senza genere' : tags.familyName(f)));
  const named = [...fams, ...c.genresIn];
  if (named.length) p.push(named.slice(0, 3).join(', ') + (named.length > 3 ? '…' : ''));
  if (c.moodsIn.length) p.push(c.moodsIn.map(tags.moodName).join(', '));
  if (c.artistsIn.length) p.push(`${c.artistsIn.length} ${c.artistsIn.length === 1 ? 'artista' : 'artisti'}`);
  if (c.genresOut.length || c.famOut.length || c.moodsOut.length || c.artistsOut.length) p.push('con esclusioni');
  for (const k of ['origin', 'explicit', 'versions', 'feat', 'liked', 'added', 'pop', 'listen']) if (c[k] !== 'any') p.push(optLabel(k, c[k]).replace(/^[^\p{L}\d']+/u, '').toLowerCase());
  if (c.vote === 'up') p.push('solo 👍');
  if (c.lengths.length) p.push(c.lengths.map((l) => optLabel('lengths', l).split(' (')[0].toLowerCase()).join('/'));
  if (c.skipRecent) p.push('niente ascolti recenti');
  if (c.limit) p.push(`${c.limit} brani`);
  if (c.minutes) p.push(optLabel('minutes', c.minutes));
  return p.join(' · ') || 'Tutto in casuale';
}

function poolFor(source, onProgress) {
  if (source === 'liked') return lib.buildPool([], { liked: true }, onProgress);
  if (source.startsWith('folder:')) {
    const f = folders.get(source.slice(7));
    return lib.buildPool((f?.playlists || []).map(byId).filter((p) => p && isMine(p)), {}, onProgress);
  }
  return lib.buildPool(state.playlists.filter(isMine), { liked: true }, onProgress);
}

let listenReady = null;
const loadListening = () => (listenReady ??= Promise.all([lib.loadTop(), lib.syncHistory()]).catch(() => { listenReady = null; }));

// Prima di filtrare: generi degli artisti se servono, Brani che ti piacciono se servono.
const needsGenres = (c) => c.genresIn.length || c.genresOut.length || c.famIn.length || c.famOut.length
  || c.moodsIn.length || c.moodsOut.length || c.origin !== 'any';
const needsLiked = (c) => c.liked !== 'any' && !lib.likedKnown();

async function playFiltered(pool, c, deviceId) {
  const list = crit.pick(crit.filter(pool, c), c, MAX_MIX);
  if (!list.length) return 'Nessun brano corrisponde ai filtri';
  await api.playUris(list.map((t) => t.uri), deviceId);
  const min = Math.round(list.reduce((s, t) => s + (t.ms || 210_000), 0) / 60_000);
  return `▶ ${list.length} ${list.length === 1 ? 'brano' : 'brani'} in casuale (${min >= 90 ? `${Math.round(min / 6) / 10} ore` : `${min} min`})`;
}

// Fa partire un mix salvato direttamente dalla pagina principale.
function playMood(m) {
  if (!m) return;
  toast(`Preparo “${m.name}”…`, 15000);
  play(async (d) => {
    const c = { ...crit.empty(), ...m.criteria };
    const [pool] = await Promise.all([poolFor(c.source), loadListening(), needsLiked(c) ? lib.likedTracks().catch(() => {}) : null]);
    if (needsGenres(c)) await lib.fetchGenres(lib.missingArtists(pool)).catch(() => {});
    return playFiltered(pool, c, d);
  }, m.name);
}

// Tocco su un'etichetta a tre stati: niente → voglio (verde) → escludo (rosso) → niente.
function cycle(c, inKey, outKey, value) {
  if (c[inKey].includes(value)) {
    c[inKey] = c[inKey].filter((x) => x !== value);
    c[outKey] = [...c[outKey], value];
  } else if (c[outKey].includes(value)) {
    c[outKey] = c[outKey].filter((x) => x !== value);
  } else {
    c[inKey] = [...c[inKey], value];
  }
}

function triChip(label, value, c, inKey, outKey, n, extra = '') {
  const st = c[inKey].includes(value) ? 'on' : c[outKey].includes(value) ? 'off' : '';
  const mark = st === 'on' ? '✓ ' : st === 'off' ? '✕ ' : '';
  return `<button class="chip ${st} ${extra}" data-act="tri" data-in="${inKey}" data-out="${outKey}" data-v="${esc(value)}">${mark}${esc(label)}${n != null ? ` <span class="muted">${n}</span>` : ''}</button>`;
}
// Una sola scelta (es. Italiani / Stranieri).
const oneChips = (c, k) => OPTIONS[k].map(([v, l]) =>
  `<button class="chip ${c[k] === v ? 'on' : ''}" data-act="one" data-k="${k}" data-v="${v}" data-num="${typeof v === 'number' ? 1 : ''}">${l}</button>`).join('');
// Più scelte insieme (es. anni '80 e '90).
const manyChip = (c, k, v, label, n) =>
  `<button class="chip ${c[k].includes(v) ? 'on' : ''}" data-act="many" data-k="${k}" data-v="${v}" data-num="${typeof v === 'number' ? 1 : ''}">${c[k].includes(v) ? '✓ ' : ''}${esc(label)}${n != null ? ` <span class="muted">${n}</span>` : ''}</button>`;

async function showCriteria(moodId, source) {
  btnLogout.hidden = false;
  const mood = moodId ? crit.moods().find((m) => m.id === moodId) : null;
  const c = { ...crit.empty(), ...(mood ? mood.criteria : readLast()) };
  if (source) c.source = source;
  if (c.source.startsWith('folder:') && !folders.get(c.source.slice(7))) c.source = 'all';
  let here = location.hash;
  const stillHere = () => location.hash === here;
  const ctrl = new AbortController();
  window.addEventListener('hashchange', () => ctrl.abort(), { once: true });

  let pool = [], tl = crit.tally([]), genreStatus = '', loadId = 0;
  const showAll = { genres: false, years: false, fams: false };

  app.innerHTML = `
    <button class="link back" onclick="location.hash=''">← Home</button>
    <section class="card">
      <h2>🎲 ${mood ? esc(mood.name) : 'Casuale con filtri'}</h2>
      <label for="src">Da dove prendo i brani</label>
      <select id="src">
        <option value="all">Tutte le tue playlist + Brani che ti piacciono</option>
        <option value="liked">Solo Brani che ti piacciono</option>
        ${folders.list().map((f) => `<option value="folder:${esc(f.id)}">📁 ${esc(f.name)}</option>`).join('')}
      </select>
      <div class="row between" style="margin-top:6px">
        <button id="btn-reset" class="link">Azzera i filtri</button>
        ${mood ? '<button id="btn-del-mood" class="link">Elimina questo mix</button>' : ''}
      </div>
    </section>
    <section class="card">
      <button id="btn-filters" class="primary filters-btn">🎛️ Scegli i filtri</button>
      <div id="crit-status" class="muted small-text" style="margin-top:12px"></div>
      <div id="active" class="chips" style="margin-top:12px"></div>
    </section>
    <div class="bottom-bar">
      <button id="btn-save" class="ghost">💾 Salva</button>
      <button id="btn-go" class="primary" disabled>▶ Ascolta</button>
    </div>
    <div id="fpanel" class="fpanel" hidden>
      <div class="fpanel-head">
        <button id="fp-close" class="round" aria-label="Chiudi">✕</button>
        <h2>Filtri</h2>
        <button id="fp-reset" class="link">Azzera</button>
      </div>
      <div id="crit-body"><p class="muted center">Carico i tuoi brani…</p></div>
      <div class="fpanel-foot"><button id="fp-done" class="primary">Fatto</button></div>
    </div>`;
  window.scrollTo(0, 0);
  const body = document.getElementById('crit-body');
  const src = document.getElementById('src');
  src.value = c.source;
  const panel = document.getElementById('fpanel');
  const openPanel = () => { panel.hidden = false; document.body.classList.add('no-scroll'); panel.scrollTop = 0; };
  const closePanel = () => { panel.hidden = true; document.body.classList.remove('no-scroll'); };
  document.getElementById('btn-filters').onclick = openPanel;
  document.getElementById('fp-close').onclick = closePanel;
  document.getElementById('fp-done').onclick = closePanel;
  window.addEventListener('hashchange', () => document.body.classList.remove('no-scroll'), { once: true });

  // Filtri attivi, come etichette con la ✕ per toglierli.
  const artistName = (id) => tl.artists.find((a) => a.id === id)?.name || 'artista';
  const famLabel = (f) => (f === crit.NO_GENRE ? 'Senza genere' : tags.familyName(f));
  const activeList = () => {
    const E = crit.empty(), out = [];
    const arr = (k, label, no = false) => c[k].forEach((v) => out.push({ label: (no ? 'No ' : '') + label(v), off: no, clear: () => { c[k] = c[k].filter((x) => x !== v); } }));
    arr('decades', DECADE_LABEL); arr('years', String);
    if (c.yearFrom) out.push({ label: `Dal ${c.yearFrom}`, clear: () => { c.yearFrom = null; } });
    if (c.yearTo) out.push({ label: `Fino al ${c.yearTo}`, clear: () => { c.yearTo = null; } });
    arr('famIn', famLabel); arr('famOut', famLabel, true);
    arr('genresIn', String); arr('genresOut', String, true);
    arr('moodsIn', tags.moodName); arr('moodsOut', tags.moodName, true);
    arr('artistsIn', artistName); arr('artistsOut', artistName, true);
    arr('lengths', (v) => optLabel('lengths', v).split(' (')[0]);
    for (const k of ['origin', 'explicit', 'versions', 'feat', 'liked', 'vote', 'added', 'pop', 'listen', 'limit', 'minutes']) {
      if (c[k] !== E[k]) out.push({ label: k === 'limit' ? `Max ${c[k]} brani` : optLabel(k, c[k]), clear: () => { c[k] = E[k]; } });
    }
    if (c.skipRecent) out.push({ label: 'Niente ascolti recenti', clear: () => { c.skipRecent = false; } });
    return out;
  };
  let actives = [];
  const renderActive = () => {
    actives = activeList();
    const n = actives.length;
    document.getElementById('btn-filters').innerHTML = `🎛️ Scegli i filtri${n ? ` <span class="badge light">${n}</span>` : ''}`;
    document.getElementById('active').innerHTML = n
      ? actives.map((a, i) => `<button class="chip ${a.off ? 'off' : 'on'} removable" data-rm="${i}">${esc(a.label)} <span class="x">✕</span></button>`).join('')
      : '<span class="muted small-text">Nessun filtro: suona tutto in casuale. Premi “Scegli i filtri” per scegliere anni, generi, mood e altro.</span>';
  };
  renderActive();
  document.getElementById('active').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-rm]');
    if (!b) return;
    actives[b.dataset.rm]?.clear();
    refresh();
  });

  const count = (k) => {
    const v = c[k];
    if (Array.isArray(v)) return v.length;
    return v && v !== crit.empty()[k] ? 1 : 0;
  };
  const sum = (...ks) => ks.reduce((s, k) => s + count(k), 0);
  const badge = (n) => (n ? `<span class="badge">${n}</span>` : '');

  // ---- Sezioni ----
  const secYears = () => {
    const ys = [...tl.years.keys()].sort((a, b) => b - a);
    const decades = new Map();
    for (const [y, n] of tl.years) { const d = Math.floor(y / 10) * 10; decades.set(d, (decades.get(d) || 0) + n); }
    const yList = showAll.years ? ys : ys.filter((y, i) => i < 12 || c.years.includes(y));
    const yMin = ys.at(-1) || 1950, yMax = ys[0] || new Date().getFullYear();
    const yOpts = (sel) => `<option value="">Qualsiasi</option>` + Array.from({ length: yMax - yMin + 1 }, (_, i) => yMin + i)
      .map((y) => `<option ${y === sel ? 'selected' : ''}>${y}</option>`).join('');
    return `
      <p class="muted small-text">Puoi sceglierne quanti vuoi: per esempio anni '80, anni '90 e il 2017.</p>
      <h4>Decenni</h4>
      <div class="chips">${[...decades.keys()].sort().map((d) => manyChip(c, 'decades', d, DECADE_LABEL(d), decades.get(d))).join('')}</div>
      <h4>Anni singoli</h4>
      <div class="chips">${yList.map((y) => manyChip(c, 'years', y, String(y), tl.years.get(y))).join('')}
        ${ys.length > 12 && !showAll.years ? `<button class="chip add" data-act="all" data-k="years">Tutti gli anni (${ys.length})</button>` : ''}</div>
      <h4>Oppure un intervallo</h4>
      <div class="row years"><label>Dal <select data-sel="yearFrom">${yOpts(c.yearFrom)}</select></label>
      <label>al <select data-sel="yearTo">${yOpts(c.yearTo)}</select></label></div>`;
  };

  const secGenres = () => {
    const chosen = new Set([...c.genresIn, ...c.genresOut]);
    const gList = showAll.genres ? tl.genres : tl.genres.filter((g, i) => i < 20 || chosen.has(g.name));
    const fams = tl.fams.filter((f) => f.name !== crit.NO_GENRE);
    const none = tl.fams.find((f) => f.name === crit.NO_GENRE);
    return `
      <p class="muted small-text">Tocca una volta per volerlo (✓), un'altra per escluderlo (✕), un'altra per tornare neutro.</p>
      <p class="muted small-text">${esc(genreStatus)}</p>
      <div class="chips">
        ${fams.map((f) => triChip(tags.familyName(f.name), f.name, c, 'famIn', 'famOut', f.n)).join('')}
        ${none ? triChip('Senza genere', crit.NO_GENRE, c, 'famIn', 'famOut', none.n) : ''}
      </div>
      ${none && !genreStatus ? `<p class="muted small-text">${none.n === 1 ? '1 brano non ha' : `${none.n} brani non hanno`} un genere su Spotify: quando li ascolti puoi indicarlo tu con “🎧 Valuta il brano in ascolto”.</p>` : ''}
      <details ${chosen.size ? 'open' : ''}>
        <summary>Generi precisi di Spotify (${tl.genres.length})</summary>
        <div class="chips">
          ${gList.map((g) => triChip(g.name, g.name, c, 'genresIn', 'genresOut', g.n)).join('')}
          ${tl.genres.length > 20 && !showAll.genres ? `<button class="chip add" data-act="all" data-k="genres">Mostra tutti (${tl.genres.length})</button>` : ''}
        </div>
      </details>`;
  };

  const secMoods = () => `
    <p class="muted small-text">Spotify non dice più se un brano è energico o tranquillo: il mood parte da un'ipotesi fatta sul genere e diventa preciso con le tue valutazioni. Hai valutato <b>${tags.ratedCount()}</b> ${tags.ratedCount() === 1 ? 'brano' : 'brani'}.</p>
    <div class="chips">${tags.allMoods().map((m) => triChip(m.name, m.id, c, 'moodsIn', 'moodsOut', tl.moods.get(m.id) || 0)).join('')}</div>
    <button class="small" data-act="rate">🎧 Valuta il brano in ascolto</button>`;

  const secArtists = () => {
    const q = (document.getElementById('a-q')?.value || '').trim().toLowerCase();
    const chosen = new Set([...c.artistsIn, ...c.artistsOut]);
    const list = q
      ? tl.artists.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 30)
      : tl.artists.filter((a, i) => i < 20 || chosen.has(a.id));
    return list.map((a) => triChip(a.name, a.id, c, 'artistsIn', 'artistsOut', a.n)).join('')
      || '<span class="muted small-text">Nessun artista trovato</span>';
  };

  const secListen = () => `
    <h4>Quanto li ascolti</h4><div class="chips">${oneChips(c, 'listen')}</div>
    <label class="check" style="margin-top:12px"><input type="checkbox" data-chk="skipRecent" ${c.skipRecent ? 'checked' : ''}> Salta i brani ascoltati da poco</label>
    <h4>Brani che ti piacciono</h4><div class="chips">${oneChips(c, 'liked')}</div>
    <h4>Le tue valutazioni</h4><div class="chips">${oneChips(c, 'vote')}</div>
    <h4>Messi in playlist</h4><div class="chips">${oneChips(c, 'added')}</div>
    <p class="muted small-text">Spotify fa vedere solo i tuoi 50 brani più ascoltati e gli ultimi 50 ascolti. Ogni volta che apri l'app li aggiungo a uno storico sul telefono, quindi questi filtri diventano più precisi col tempo.</p>`;

  const secOther = () => `
    <h4>Provenienza</h4><div class="chips">${oneChips(c, 'origin')}</div>
    <p class="muted small-text">Secondo i generi di Spotify (es. “rap italiano”).</p>
    <h4>Durata</h4><div class="chips">${OPTIONS.lengths.map(([v, l]) => manyChip(c, 'lengths', v, l, pool.filter((t) => crit.lengthOf(t) === v).length)).join('')}</div>
    <h4>Versione</h4><div class="chips">${oneChips(c, 'versions')}</div>
    <h4>Artisti</h4><div class="chips">${oneChips(c, 'feat')}</div>
    <h4>Testi</h4><div class="chips">${oneChips(c, 'explicit')}</div>
    ${pool.some((t) => t.popularity != null) ? `<h4>Fama</h4><div class="chips">${oneChips(c, 'pop')}</div>` : ''}`;

  const secHow = () => `
    <h4>Quanti brani</h4><div class="chips">${oneChips(c, 'limit')}</div>
    <h4>Quanto deve durare</h4><div class="chips">${oneChips(c, 'minutes')}</div>
    <label class="check" style="margin-top:12px"><input type="checkbox" data-chk="spread" ${c.spread ? 'checked' : ''}> Mai lo stesso artista due volte di fila</label>`;

  const SECTIONS = [
    ['years', '📅 Anni', secYears, () => sum('decades', 'years', 'yearFrom', 'yearTo'), true],
    ['genres', '🎵 Generi', secGenres, () => sum('famIn', 'famOut', 'genresIn', 'genresOut'), true],
    ['moods', '🌈 Mood', secMoods, () => sum('moodsIn', 'moodsOut'), true],
    ['artists', '🎤 Artisti', secArtists, () => sum('artistsIn', 'artistsOut'), false],
    ['listen', '⭐ Ascolti e valutazioni', secListen, () => sum('listen', 'skipRecent', 'liked', 'added') + (c.vote === 'up' ? 1 : 0), false],
    ['other', '🧩 Altri filtri', secOther, () => sum('origin', 'lengths', 'versions', 'feat', 'explicit', 'pop'), false],
    ['how', '⏱️ Quanti e come', secHow, () => sum('limit', 'minutes'), false],
  ];

  const update = () => {
    localStorage.setItem(LAST_KEY, JSON.stringify(c));
    const n = crit.filter(pool, c).length;
    const go = document.getElementById('btn-go');
    go.disabled = !n;
    const shown = crit.pick(crit.filter(pool, c), c, MAX_MIX).length;
    go.textContent = n ? `▶ Ascolta ${shown} ${shown === 1 ? 'brano' : 'brani'}` : 'Nessun brano';
    document.getElementById('fp-done').textContent = n ? `Mostra ${n} ${n === 1 ? 'brano' : 'brani'}` : 'Nessun brano: togli qualche filtro';
    renderActive();
    go.title = shown < n ? `${shown} scelti a caso tra ${n}` : '';
  };

  const refresh = (only) => {
    for (const [id, , fn, badgeFn] of SECTIONS) {
      if (only && !only.includes(id)) continue;
      const box = document.getElementById(`sec-${id}`);
      if (!box) continue;
      box.innerHTML = fn();
      document.getElementById(`b-${id}`).innerHTML = badge(badgeFn());
    }
    update();
  };

  const render = () => {
    body.innerHTML = SECTIONS.map(([id, title, , , open]) => `
      <details class="card sec" ${open ? 'open' : ''}>
        <summary><h3>${title} <span id="b-${id}"></span></h3></summary>
        ${id === 'artists' ? '<input id="a-q" placeholder="Cerca un artista…" autocomplete="off" style="margin-bottom:10px">' : ''}
        <div id="sec-${id}" class="${id === 'artists' ? 'chips' : ''}"></div>
      </details>`).join('');
    refresh();
    document.getElementById('a-q').addEventListener('input', () => refresh(['artists']));
  };

  body.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    const { act, k } = b.dataset;
    const v = b.dataset.num ? Number(b.dataset.v) : b.dataset.v;
    if (act === 'tri') cycle(c, b.dataset.in, b.dataset.out, v);
    else if (act === 'one') c[k] = v;
    else if (act === 'many') c[k] = c[k].includes(v) ? c[k].filter((x) => x !== v) : [...c[k], v];
    else if (act === 'all') showAll[k] = true;
    else if (act === 'rate') { rateNowPlaying(() => { if (stillHere()) { tl = crit.tally(pool); refresh(); } }); return; }
    if (k === 'liked' && needsLiked(c)) {
      b.textContent = 'Leggo i Brani che ti piacciono…';
      await lib.likedTracks().catch(() => toast('Non riesco a leggere i Brani che ti piacciono'));
    }
    refresh();
  });
  body.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset.sel) { c[el.dataset.sel] = Number(el.value) || null; refresh(['years']); }
    if (el.dataset.chk) { c[el.dataset.chk] = el.checked; refresh(); }
  });

  const loadGenres = async () => {
    const missing = lib.missingArtists(pool);
    if (!missing.length) return;
    let last = 0;
    try {
      await lib.fetchGenres(missing, (d, t) => {
        genreStatus = `Leggo i generi degli artisti: ${d} di ${t} (solo la prima volta)`;
        if (!stillHere()) return;
        if (d - last >= 25 || d === t) { last = d; tl = crit.tally(pool); refresh(['genres', 'moods']); }
      }, ctrl.signal);
      genreStatus = '';
    } catch (e) {
      genreStatus = e.reason === 'QUOTA_EXCEEDED'
        ? 'Spotify ha messo in pausa le richieste: i generi che mancano li leggo la prossima volta.'
        : '';
    }
    if (stillHere()) { tl = crit.tally(pool); refresh(); }
  };

  const load = async () => {
    const myLoad = ++loadId;
    body.innerHTML = `<section class="card">
      <h3>Leggo i tuoi brani…</h3>
      <div class="progress"><div id="load-bar" style="width:3%"></div></div>
      <p id="load-txt" class="muted small-text">Chiedo a Spotify le tue playlist. La prima volta può volerci un po' se hai tanti brani.</p>
    </section>`;
    document.getElementById('btn-go').disabled = true;
    const onProgress = (d, t) => {
      if (myLoad !== loadId || !stillHere()) return;
      const bar = document.getElementById('load-bar'), txt = document.getElementById('load-txt');
      if (bar) bar.style.width = `${Math.max(3, Math.round((d / Math.max(t, 1)) * 100))}%`;
      if (txt) txt.textContent = `Letti ${d} elenchi di brani su ${t}…`;
      const st = document.getElementById('crit-status');
      if (st) st.textContent = `Leggo i tuoi brani: ${d} di ${t}…`;
    };
    try {
      [pool] = await Promise.all([poolFor(c.source, onProgress), loadListening(), needsLiked(c) ? lib.likedTracks().catch(() => {}) : null]);
      if (myLoad !== loadId || !stillHere()) return;
      tl = crit.tally(pool);
      document.getElementById('crit-status').textContent = `${pool.length} brani tra cui scegliere`;
      render();
      if (pool.failed) toast(`${pool.failed} ${pool.failed === 1 ? 'playlist non si è letta' : 'playlist non si sono lette'}: le salto`);
    } catch (e) {
      if (myLoad !== loadId || !stillHere()) return;
      body.innerHTML = `<section class="card"><p class="error">Non riesco a leggere i brani: ${esc(e.message)}</p>
        <button class="primary" id="btn-retry">Riprova</button></section>`;
      document.getElementById('btn-retry').onclick = load;
      return;
    }
    loadGenres();
  };

  src.onchange = () => { c.source = src.value; load(); };
  document.getElementById('fp-reset').onclick = () => document.getElementById('btn-reset').click();
  document.getElementById('btn-reset').onclick = () => {
    Object.assign(c, crit.empty(), { source: c.source });
    refresh();
    toast('Filtri azzerati');
  };
  document.getElementById('btn-go').onclick = () => {
    const label = mood?.name || 'Casuale con filtri';
    play((d) => playFiltered(pool, c, d), label);
  };
  document.getElementById('btn-save').onclick = async () => {
    const name = await askName('Salva come mix', mood?.name || '');
    if (!name) return;
    const m = crit.saveMood(name, structuredClone(c));
    history.replaceState(null, '', `#/casuale/${m.id}`);
    here = location.hash;
    toast(`Mix “${name}” salvato: lo trovi nella pagina principale`);
  };
  document.getElementById('btn-del-mood')?.addEventListener('click', async () => {
    if (await confirmSheet(`Eliminare il mix “${mood.name}”?`, 'Elimina')) {
      crit.removeMood(mood.id);
      location.hash = '';
    }
  });

  load();
}

// ---------- Valuta il brano in ascolto: 👍/👎, mood e genere dell'artista ----------
async function rateNowPlaying(onSaved) {
  let t;
  try { t = await api.nowPlaying(); } catch (e) { toast(`Non riesco a sapere cosa stai ascoltando: ${e.message}`); return; }
  if (!t?.uri || t.type === 'episode') { toast('In questo momento non sta suonando nessun brano'); return; }
  const track = { uri: t.uri, name: t.name, artists: (t.artists || []).map((a) => ({ id: a.id, name: a.name })) };
  await lib.fetchGenres(lib.missingArtists([track])).catch(() => {});

  const old = tags.ratingOf(track.uri) || { v: 0, m: [], x: [] };
  const r = { v: old.v, m: [...old.m], x: [...old.x] };
  const main = track.artists[0];
  let fams = [...tags.artistFamilies(main?.id)];
  const spotifyFams = new Set(tags.familiesOf({ ...track, artists: track.artists.map((a) => ({ id: a.id })) }).filter((f) => !fams.includes(f)));
  const guessed = new Set(tags.moodsOf(track));

  const s = sheet('<div id="rate"></div>');
  const box = s.el.querySelector('#rate');
  const draw = () => {
    box.innerHTML = `
      <div class="pl-head" style="margin-bottom:10px">
        ${t.album?.images?.length ? `<img class="cover" style="width:64px;height:64px;border-radius:6px" src="${esc(t.album.images.at(-1).url)}" alt="">` : ''}
        <div><b>${esc(track.name)}</b><p class="muted small-text">${esc(track.artists.map((a) => a.name).join(', '))}</p></div>
      </div>
      <div class="row">
        <button class="chip big ${r.v === 1 ? 'on' : ''}" data-v="1">👍 Mi piace</button>
        <button class="chip big ${r.v === -1 ? 'off' : ''}" data-v="-1">👎 Non mi piace</button>
      </div>
      <h4>Che mood ha?</h4>
      <p class="muted small-text">✓ = sì, ✕ = no. Quelli tratteggiati sono un'ipotesi dell'app.</p>
      <div class="chips" id="r-moods">
        ${tags.allMoods().map((m) => {
          const st = r.m.includes(m.id) ? 'on' : r.x.includes(m.id) ? 'off' : guessed.has(m.id) ? 'guess' : '';
          return `<button class="chip ${st}" data-m="${esc(m.id)}">${st === 'on' ? '✓ ' : st === 'off' ? '✕ ' : ''}${esc(m.name)}</button>`;
        }).join('')}
        <button class="chip add" data-newm>+ Nuovo mood</button>
      </div>
      ${main ? `<h4>Genere di ${esc(main.name)}</h4>
      <p class="muted small-text">${spotifyFams.size ? 'Quelli tratteggiati li dice già Spotify; puoi aggiungerne altri.' : 'Spotify non indica un genere per questo artista: sceglilo tu.'}</p>
      <div class="chips" id="r-fams">
        ${tags.FAMILIES.map((f) => `<button class="chip ${fams.includes(f.id) ? 'on' : spotifyFams.has(f.id) ? 'guess' : ''}" data-f="${f.id}">${fams.includes(f.id) ? '✓ ' : ''}${esc(f.name)}</button>`).join('')}
      </div>` : ''}
      <div class="row">
        <button class="ghost" data-x>Annulla</button>
        <button class="primary" data-ok>Salva</button>
      </div>
      <button class="small" data-next style="width:100%">Salva e passa al prossimo ⏭</button>`;
  };
  draw();

  box.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.v) { const v = Number(b.dataset.v); r.v = r.v === v ? 0 : v; draw(); return; }
    if (b.dataset.m) {
      const id = b.dataset.m;
      const st = r.m.includes(id) ? 'on' : r.x.includes(id) ? 'off' : '';
      r.m = r.m.filter((x) => x !== id); r.x = r.x.filter((x) => x !== id);
      if (st === '') r.m.push(id); else if (st === 'on') r.x.push(id);
      draw(); return;
    }
    if (b.dataset.newm !== undefined) {
      s.el.parentElement.hidden = true;
      const name = await askName('Nuovo mood');
      s.el.parentElement.hidden = false;
      document.body.classList.add('no-scroll');
      if (name) { const id = tags.addMood(name); if (!r.m.includes(id)) r.m.push(id); }
      draw(); return;
    }
    if (b.dataset.f) { const f = b.dataset.f; fams = fams.includes(f) ? fams.filter((x) => x !== f) : [...fams, f]; draw(); return; }
    if (b.dataset.x !== undefined) { s.close(); return; }
    if (b.dataset.ok !== undefined || b.dataset.next !== undefined) {
      tags.rate(track, r);
      if (main) tags.setArtistFamilies(main.id, fams);
      s.close();
      let msg = 'Valutazione salvata';
      if (r.v === 1 && old.v !== 1 && !lib.isLiked(track.uri)) {
        try { await api.saveToLibrary([track.uri]); lib.markLiked(track.uri); msg += ' e aggiunto ai Brani che ti piacciono 💚'; }
        catch (e) { msg += ` (non sono riuscito ad aggiungerlo ai Brani che ti piacciono: ${e.message})`; }
      }
      if (b.dataset.next !== undefined) await api.nextTrack().catch(() => {});
      toast(msg);
      onSaved?.();
    }
  });
}

// ---------- DJ AI: I miei remix ----------
const STATI = {
  'in attesa del PC': ['⏳', 'Aspetta che accendi il PC'], 'in coda': ['⏳', 'In coda sul PC'],
  'in lavorazione': ['⚙️', 'Il PC ci sta lavorando…'], fatto: ['✅', 'Pronto'], manca: ['🛒', 'Brano da comprare'], errore: ['⚠️', 'Errore'],
};
const durata = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const nomeBrano = (b) => (typeof b === 'string'
  ? (dj.cached.brani().find((x) => x.id === b)?.titolo || b)
  : `${b.titolo}${b.artisti?.length ? ' – ' + b.artisti.join(', ') : ''}`);

let djPlayer = null; // { file, url }

function showDjSetup() {
  app.innerHTML = `
    <button class="link back" onclick="location.hash=''">← Home</button>
    <section class="card">
      <h2>🎛️ DJ AI</h2>
      <p class="muted">Per collegare l'app al PC di casa serve una chiave di GitHub che vede solo la cartella privata delle richieste. Si fa una volta sola:</p>
      <ol class="steps">
        <li>Apri <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → nuova chiave (fine-grained)</a> ed entra con l'account <b>Alfa40</b>.</li>
        <li><b>Token name</b>: Cartelle. <b>Expiration</b>: la più lunga possibile.</li>
        <li><b>Repository access</b>: <i>Only select repositories</i> → scegli <b>dj-coda</b>.</li>
        <li><b>Permissions</b> → <b>Repository permissions</b> → <b>Contents</b>: <i>Read and write</i>.</li>
        <li>Premi <b>Generate token</b>, copia la chiave (inizia con <code>github_pat_</code>) e incollala qui.</li>
      </ol>
      <label for="dj-token">Chiave GitHub</label>
      <input id="dj-token" autocomplete="off" spellcheck="false" placeholder="github_pat_…">
      <button id="dj-save" class="primary">Collega</button>
      <p class="muted small-text">Sull'iPhone deve essere acceso Tailscale per parlare col PC. Anche senza, le richieste partono e il PC le fa quando si accende.</p>
    </section>`;
  document.getElementById('dj-save').onclick = async () => {
    const v = document.getElementById('dj-token').value.trim();
    if (!v) return;
    toast('Controllo la chiave…', 8000);
    try { await dj.setToken(v); toast('Collegato ✓'); showRemix(); } catch (e) { toast(`Non va: ${e.message}`, 6000); }
  };
}

async function showRemix() {
  btnLogout.hidden = false;
  if (!dj.configured()) { showDjSetup(); return; }
  const here = location.hash;
  const req = { preset: dj.cached.preset()[0]?.id || 'sporca', brano: null, con: null, nota: '' };
  let online = null, saved = new Set(), lastPresets = JSON.stringify(dj.cached.preset());

  app.innerHTML = `<div id="dj-root">
    <button class="link back" onclick="location.hash=''">← Home</button>
    <section class="card">
      <div class="card-head"><h2>🎛️ DJ AI</h2><span id="dj-pc" class="pill">…</span></div>
      <p class="muted small-text">Scegli cosa fare e su quale brano: il PC di casa prepara il remix e lo trovi qui sotto.</p>
    </section>
    <section class="card" id="dj-new"></section>
    <section class="card" id="dj-studio"></section>
    <section class="card" id="dj-wait" hidden></section>
    <section class="card" id="dj-list"></section>
    <section class="card">
      <h3>Altro</h3>
      <div class="row">
        <button class="small" onclick="location.hash='#/spesa'">🛒 Lista della spesa</button>
        <button class="small" onclick="location.hash='#/catalogo'">🔎 Cosa è in vendita</button>
        <button class="small" id="dj-forget">Scollega</button>
      </div>
    </section>
    <div id="dj-player" class="dj-player" hidden></div></div>`;
  window.scrollTo(0, 0);
  const root = document.getElementById('dj-root');
  const stillHere = () => location.hash === here;

  // Pannelli a comparsa: si apre/chiude toccando il titolo; il telefono si ricorda quali sono aperti.
  const PK = 'sp_dj_pannelli';
  const aperti = (() => { try { return JSON.parse(localStorage.getItem(PK)) || {}; } catch { return {}; } })();
  const pannello = (k, titolo, corpo, azione = '') => `
      <div class="card-head pann-testa ${aperti[k] ? 'aperto' : ''}" data-pann="${k}" role="button" aria-expanded="${!!aperti[k]}">
        <h3>${titolo}</h3><span class="pann-dx">${azione}<span class="pann-frec" aria-hidden="true">▾</span></span></div>
      <div class="pann-corpo" ${aperti[k] ? '' : 'hidden'}>${corpo}</div>`;
  // Scorri una riga verso sinistra per eliminarla (remix e progetti dello Studio). Per qualche secondo si può annullare.
  const inUscita = new Map();                    // 'remix:id' / 'prog:id' -> timer
  const elimina = (chiave) => {
    const [tipo, id] = [chiave.slice(0, chiave.indexOf(':')), chiave.slice(chiave.indexOf(':') + 1)];
    const v = tipo === 'remix' ? dj.cached.remix().find((x) => x.id === id) : studio.progettiSalvati().find((x) => x.id === id);
    if (!v) return;
    const nome = tipo === 'remix' ? v.titolo : v.nome;
    const vero = async () => {
      inUscita.delete(chiave);
      if (tipo === 'prog') studio.eliminaProgetto(id);
      else { saved.delete(v.file); const ok = await dj.togliRemix(v); if (!ok) toast('Tolto dal telefono: dal PC lo tolgo appena è acceso'); }
      if (stillHere()) { drawStudio(); drawList(); }
    };
    inUscita.set(chiave, setTimeout(vero, 5000));
    if (tipo === 'prog') drawStudio(); else drawList();
    annullabile(`🗑 ${tipo === 'remix' ? 'Remix' : 'Mix'} “${nome}” eliminato`, () => {
      clearTimeout(inUscita.get(chiave)); inUscita.delete(chiave);
      if (stillHere()) { drawStudio(); drawList(); }
    });
  };
  {
    let s = null;
    root.addEventListener('pointerdown', (ev) => {
      const li = ev.target.closest('li[data-scorri]');
      if (!li || ev.button > 0) return;                // si può partire anche dai tasti della riga: se scorre, il tasto non scatta
      s = { li, x0: ev.clientX, y0: ev.clientY, dx: 0, via: false, id: ev.pointerId };
    });
    root.addEventListener('pointermove', (ev) => {
      if (!s || ev.pointerId !== s.id) return;
      const dx = ev.clientX - s.x0, dy = ev.clientY - s.y0;
      if (!s.via) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }   // scorre la pagina
        if (dx > -12) return;
        s.via = true; s.li.classList.add('scorre'); try { s.li.setPointerCapture(ev.pointerId); } catch { /* */ }
      }
      s.dx = Math.min(0, dx);
      const w = s.li.offsetWidth;
      s.li.style.setProperty('--dx', s.dx + 'px');
      s.li.classList.toggle('pronto', -s.dx > w * 0.4);
    });
    const fine = (ev) => {
      if (!s || ev.pointerId !== s.id) return;
      const q = s; s = null;
      if (!q.via) return;
      // il tocco che chiude lo scorrimento non deve aprire la riga
      const ferma = (e) => { e.stopPropagation(); e.preventDefault(); };
      root.addEventListener('click', ferma, { capture: true, once: true }); setTimeout(() => root.removeEventListener('click', ferma, { capture: true }), 400);
      if (ev.type === 'pointerup' && -q.dx > q.li.offsetWidth * 0.4) {
        q.li.style.setProperty('--dx', -q.li.offsetWidth + 'px'); q.li.classList.add('esce');
        navigator.vibrate?.(10);
        setTimeout(() => elimina(q.li.dataset.scorri), 220);
      } else { q.li.style.setProperty('--dx', '0px'); q.li.classList.add('torna'); setTimeout(() => q.li.classList.remove('scorre', 'pronto', 'torna'), 220); }
    };
    root.addEventListener('pointerup', fine);
    root.addEventListener('pointercancel', fine);
  }
  const presetOf = (id) => dj.cached.preset().find((p) => p.id === id) || { id, nome: id, tipo: '' };

  const drawNew = () => {
    const p = presetOf(req.preset);
    const isMash = p.tipo === 'mashup' || (p.tipo === 'modello' && (p.canzoni || 1) > 1);
    document.getElementById('dj-new').innerHTML = pannello('nuovo', '✨ Nuovo remix', `
      <h4>Cosa faccio</h4>
      <div class="chips" id="dj-presets">${dj.cached.preset().map((x) =>
        `<button class="chip ${x.id === req.preset ? 'on' : ''}" data-p="${esc(x.id)}">${x.tuo ? '⭐ ' : ''}${esc(x.nome)}</button>`).join('')}</div>
      ${p.descrizione ? `<p class="muted small-text">${esc(p.descrizione)}${p.tuo ? ' · <button class="link" data-togli-preset>elimina questa impostazione</button>' : ''}</p>` : ''}
      <h4>${isMash ? 'Voce da' : 'Brano'}</h4>
      <button class="pick-song ${req.brano ? 'set' : ''}" data-pick="brano">${req.brano ? '🎵 ' + esc(nomeBrano(req.brano)) : '+ Scegli il brano'}</button>
      ${isMash ? `<h4>Base da</h4>
      <button class="pick-song ${req.con ? 'set' : ''}" data-pick="con">${req.con ? '🎵 ' + esc(nomeBrano(req.con)) : '+ Scegli il brano per la base'}</button>` : ''}
      <h4>Indicazioni (facoltativo)</h4>
      <textarea id="dj-nota" rows="2" placeholder="es. più cattivo, bassi pesanti, voce più alta">${esc(req.nota)}</textarea>
      <button id="dj-send" class="primary" ${req.brano && (!isMash || req.con) ? '' : 'disabled'}>✨ Chiedi il remix</button>`);
    document.getElementById('dj-nota').oninput = (e) => { req.nota = e.target.value; };
  };

  const drawWait = () => {
    const list = dj.cached.attesa().filter((a) => a.stato !== 'fatto' || Date.now() - Date.parse(a.creata) < 6 * 3600e3);
    const box = document.getElementById('dj-wait');
    box.hidden = !list.length;
    box.innerHTML = `<h3>Richieste</h3><ul class="list">${list.map((a) => {
      const [ico, txt] = STATI[a.stato] || ['•', a.stato];
      return `<li><div class="cover folder-ico" style="--h:${hue(a.preset)}">${ico}</div>
        <div class="txt"><span class="name">${a.progetto_dati ? `🎚️ Studio · ${esc(a.progetto_dati.nome || 'mix')}` : `${esc(presetOf(a.preset).nome)} · ${esc(nomeBrano(a.brano))}${a.con ? ' × ' + esc(nomeBrano(a.con)) : ''}`}</span>
        <span class="muted small-text">${esc(txt)}${a.messaggio ? ' — ' + esc(a.messaggio) : ''}</span></div>
        ${['fatto', 'manca', 'errore'].includes(a.stato) ? `<button class="link" data-dismiss="${esc(a.id)}" aria-label="Togli">✕</button>` : ''}</li>`;
    }).join('')}</ul>`;
  };

  const drawList = () => {
    const rem = dj.cached.remix().filter((v) => !inUscita.has('remix:' + v.id));
    document.getElementById('dj-list').innerHTML = pannello('remix', `🎧 I miei remix <span class="count">${rem.length || ''}</span>`, `
      ${rem.length ? '' : '<p class="muted small-text">Ancora niente: chiedi il primo remix qui sopra.</p>'}
      <ul class="list">${rem.map((v) => `
        <li class="tap" data-file="${esc(v.file)}" data-scorri="remix:${esc(v.id)}">
          <div class="cover folder-ico" style="--h:${hue(v.preset)}">${djPlayer?.file === v.file ? '🔊' : '🎧'}</div>
          <div class="txt"><span class="name">${esc(v.titolo)}</span>
            <span class="muted small-text">${durata(v.durata)} · ${saved.has(v.file) ? '📱 sul telefono' : online ? 'sul PC' : 'sul PC (spento)'}</span>
            ${v.spiegazione ? `<span class="muted small-text dj-note">💬 ${esc(v.spiegazione)}</span>` : ''}</div>
          ${v.progetto ? `<button class="round st-apri" data-apri-prog="${esc(v.progetto)}" aria-label="Apri nello Studio">🎚️</button>` : ''}
          <button class="play" data-play-file="${esc(v.file)}" aria-label="Ascolta">▶</button>
        </li>`).join('')}</ul>`);
  };

  const drawPc = () => {
    const el = document.getElementById('dj-pc');
    el.textContent = online == null ? 'controllo il PC…' : online ? '🟢 PC acceso' : '⚪ PC spento';
    el.className = `pill ${online ? 'on' : ''}`;
  };

  const drawStudio = () => {
    const pr = studio.progettiSalvati();
    document.getElementById('dj-studio').innerHTML = pannello('studio', `🎚️ Studio <span class="count">${pr.length || ''}</span>`, `
      <p class="muted small-text">Mixa a mano più canzoni a blocchi: scegli le parti (voce, batteria, basso…), ascoltale, spostale e aggiungi effetti.</p>
      ${pr.length ? `<ul class="list">${pr.filter((x) => !inUscita.has('prog:' + x.id)).slice(0, 8).map((x) => `<li class="tap" data-apri-prog="${esc(x.id)}" data-scorri="prog:${esc(x.id)}"><div class="cover folder-ico" style="--h:${hue(x.nome)}">🎚️</div>
        <div class="txt"><span class="name">${esc(x.nome)}</span><span class="muted small-text">${x.prog.blocchi.length} blocchi${x.versioni?.length ? ` · ${x.versioni.length} ${x.versioni.length === 1 ? 'versione creata' : 'versioni create'}` : ''}</span></div></li>`).join('')}</ul>` : ''}`, '<button class="small" data-nuovo-mix>+ Nuovo mix</button>');
  };
  const drawAll = () => { drawPc(); drawNew(); drawStudio(); drawWait(); drawList(); };

  const suonaRemix = async (file) => {
    const v = dj.cached.remix().find((x) => x.file === file);
    const box = document.getElementById('dj-player');
    if (!saved.has(file) && !online) { toast('Questo remix è sul PC: accendilo per scaricarlo sul telefono'); return; }
    box.hidden = false;
    box.innerHTML = `<b>${esc(v?.titolo || '')}</b><span class="muted small-text">${saved.has(file) ? '' : 'Scarico sul telefono…'}</span>`;
    try {
      const url = await dj.audioUrl(file);
      if (djPlayer?.url) URL.revokeObjectURL(djPlayer.url);
      djPlayer = { file, url };
      saved.add(file);
      box.innerHTML = `<b>${esc(v?.titolo || '')}</b><audio controls autoplay src="${url}"></audio>
        <p class="muted small-text">Remix privato: solo per te, non condividerlo.</p>`;
      drawList();
    } catch (e) {
      box.innerHTML = `<span class="error">Non riesco a scaricarlo: ${esc(e.message)}</span>`;
    }
  };

  // Scelta del brano: dalla libreria del PC o da Spotify.
  const pickSong = (field) => {
    const s = sheet(`<h3>Scegli il brano</h3>
      <input id="dj-q" placeholder="Cerca titolo o artista…" autocomplete="off">
      <div id="dj-ascolto" class="dj-ascolto" hidden></div>
      <div id="dj-res"></div>
      <div class="row"><button class="ghost" data-x>Chiudi</button></div>`);
    const q = s.el.querySelector('#dj-q');
    const res = s.el.querySelector('#dj-res');
    const box = s.el.querySelector('#dj-ascolto');
    let ascolto = null; // id del brano che sta suonando
    const ferma = () => { const a = box.querySelector('audio'); if (a) a.pause(); box.hidden = true; box.innerHTML = ''; ascolto = null; segna(); };
    const segna = () => res.querySelectorAll('[data-ascolta]').forEach((b) => { b.textContent = b.dataset.ascolta === ascolto ? '⏸' : '▶'; });
    const ascolta = (b) => {
      if (ascolto === b.id) { ferma(); return; }
      if (!online) { toast('Per ascoltare i brani della libreria serve il PC acceso'); return; }
      ascolto = b.id;
      box.hidden = false;
      box.innerHTML = `<b>${esc(b.titolo)}</b><span class="muted small-text">${esc(b.artista)}${b.ritornello_da ? ' · parte dal ritornello' : ''}</span>
        <audio controls autoplay playsinline src="${esc(dj.anteprimaUrl(b.id))}"></audio>`;
      const a = box.querySelector('audio');
      a.addEventListener('loadedmetadata', () => { if (b.ritornello_da) a.currentTime = Math.max(0, b.ritornello_da - 1); }, { once: true });
      a.addEventListener('error', () => toast('Non riesco a farlo sentire: il PC è acceso?'), { once: true });
      a.play().catch(() => {});
      segna();
    };
    let spot = [], timer = null, seq = 0;
    const riga = (b, testa) => `<li class="tap" data-lib="${esc(b.id)}">${testa}
      <button class="play small-play" data-ascolta="${esc(b.id)}" aria-label="Ascolta ${esc(b.titolo)}">${ascolto === b.id ? '⏸' : '▶'}</button></li>`;
    const spotify = (t) => (t ? `<h4>Su Spotify</h4>
        <p class="muted small-text">Se il brano non è ancora nella libreria, il PC lo segna nella lista della spesa.</p>
        <ul class="list">${spot.map((x, i) => `<li class="tap" data-sp="${i}">${cover(x.album?.images)}
          <div class="txt"><span class="name">${esc(x.name)}</span><span class="muted small-text">${esc(x.artists.map((a) => a.name).join(', '))}</span></div>
          <button class="play small-play spotify" data-sp-play="${i}" aria-label="Ascolta su Spotify">▶</button></li>`).join('')
          || '<li class="muted small-text">…</li>'}</ul>` : '');
    const { draw } = elencoBrani({ el: res, esc, hue, brani: () => dj.cached.brani(), cerca: () => q.value, riga, dopo: spotify });
    q.addEventListener('input', () => {
      draw();
      clearTimeout(timer);
      const t = q.value.trim();
      if (!t) return;
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const r = await api.spotify('/search', { query: { q: t, type: 'track', limit: 10, market: 'IT' } });
          if (my === seq) { spot = r.tracks?.items || []; draw(); }
        } catch { /* ricerca non disponibile */ }
      }, 350);
    });
    res.addEventListener('click', async (ev) => {
      const gt = ev.target.closest('[data-gen]');
      if (gt) {
        const b = dj.cached.brani().find((x) => x.id === gt.dataset.gen);
        if (!online) { toast('Per cambiare il genere serve il PC acceso'); return; }
        const nuovo = await askName(`Genere di “${b.titolo}”`, b.genere || '');
        document.body.classList.add('no-scroll');
        if (nuovo) {
          try { await dj.setGenere(b.id, nuovo); toast('Genere salvato ✓'); draw(); } catch (e) { toast(`Non salvato: ${e.message}`); }
        }
        return;
      }
      const pa = ev.target.closest('[data-ascolta]');
      if (pa) { ascolta(dj.cached.brani().find((b) => b.id === pa.dataset.ascolta)); return; }
      const ps = ev.target.closest('[data-sp-play]');
      if (ps) {
        const x = spot[ps.dataset.spPlay];
        ferma();
        play((d) => api.playUris([x.uri], d), `${x.name} su Spotify`);
        return;
      }
      const li = ev.target.closest('li[data-lib], li[data-sp]');
      if (!li) return;
      if (li.dataset.lib) req[field] = li.dataset.lib;
      else {
        const x = spot[li.dataset.sp];
        req[field] = { titolo: x.name, artisti: x.artists.map((a) => a.name), isrc: x.external_ids?.isrc || '', uri: x.uri };
      }
      ferma();
      s.close();
      drawNew();
    });
    s.el.querySelector('[data-x]').onclick = () => { ferma(); s.close(); };
    s.el.parentElement.addEventListener('click', (e) => { if (e.target === s.el.parentElement) ferma(); });
    draw();
  };

  root.addEventListener('click', async (ev) => {
    if (!stillHere()) return;
    const t = ev.target;
    const pn = t.closest('[data-pann]');
    if (pn && !t.closest('[data-pann] button')) {
      const k = pn.dataset.pann; aperti[k] = !aperti[k]; localStorage.setItem(PK, JSON.stringify(aperti));
      pn.classList.toggle('aperto', aperti[k]); pn.setAttribute('aria-expanded', aperti[k]); pn.nextElementSibling.hidden = !aperti[k];
      return;
    }
    const pb = t.closest('[data-p]');
    if (pb) { req.preset = pb.dataset.p; const pp = presetOf(req.preset); if (!(pp.tipo === 'mashup' || (pp.tipo === 'modello' && (pp.canzoni || 1) > 1))) req.con = null; drawNew(); return; }
    if (t.closest('[data-togli-preset]')) {
      const pp = presetOf(req.preset);
      if (await confirmSheet(`Eliminare l'impostazione “${pp.nome}”?`, 'Elimina')) {
        try { await dj.togliPreset(pp.id); req.preset = dj.cached.preset()[0]?.id || 'sporca'; drawNew(); toast('Impostazione eliminata'); } catch (e) { toast('Non eliminata: ' + e.message); }
      }
      return;
    }
    const ps = t.closest('[data-pick]');
    if (ps) { pickSong(ps.dataset.pick); return; }
    if (t.closest('#dj-send')) {
      const btn = t.closest('#dj-send');
      btn.disabled = true;
      try {
        const a = await dj.send({ preset: req.preset, brano: req.brano, con: req.con, nota: req.nota }, online);
        toast(a.via === 'pc' ? 'Richiesta mandata al PC ✓' : 'Il PC è spento: la richiesta aspetta e parte appena lo accendi ✓', 5000);
        req.brano = null; req.con = null; req.nota = '';
        drawNew(); drawWait();
      } catch (e) { toast(`Non sono riuscito a mandarla: ${e.message}`, 6000); btn.disabled = false; }
      return;
    }
    if (t.closest('[data-nuovo-mix]')) { nuovoMix(); return; }
    const ap = t.closest('[data-apri-prog]');
    if (ap) { location.hash = `#/studio/${ap.dataset.apriProg}`; return; }
    const d = t.closest('[data-dismiss]');
    if (d) { dj.dismiss(d.dataset.dismiss); drawWait(); return; }
    const pf = t.closest('[data-play-file]') || t.closest('li[data-file]');
    if (pf) { suonaRemix(pf.dataset.playFile || pf.dataset.file); return; }
    if (t.closest('#dj-forget') && await confirmSheet('Scollegare il DJ AI da questo telefono? I remix scaricati restano.', 'Scollega')) {
      dj.forget(); showRemix();
    }
  });

  drawAll();
  saved = await dj.savedFiles().catch(() => new Set());
  drawList();
  // controllo del PC: ogni 20 s (5 s se sta lavorando), mai con l'app chiusa o in sottofondo;
  // le parti della pagina si ridisegnano solo se è cambiato qualcosa (niente scatti mentre scorri)
  let firma = '';
  const poll = async () => {
    if (!stillHere()) return;
    if (document.hidden) { document.addEventListener('visibilitychange', poll, { once: true }); return; }
    online = await dj.refresh().catch(() => false);
    if (!stillHere()) return;
    const nuova = JSON.stringify([online, dj.cached.remix().map((v) => v.id), dj.cached.attesa().map((a) => a.id + a.stato + (a.messaggio || ''))]);
    drawPc();
    if (nuova !== firma && !document.querySelector('li.scorre')) { firma = nuova; drawWait(); drawList(); }
    const pj = JSON.stringify(dj.cached.preset());
    if (pj !== lastPresets && !document.querySelector('.sheet')) { lastPresets = pj; drawNew(); }
    const busy = dj.cached.attesa().some((a) => ['in coda', 'in lavorazione'].includes(a.stato));
    setTimeout(poll, busy ? 5000 : 20000);
  };
  poll();
}

// ---------- Studio (editor a blocchi) ----------
const RITMI = { drill: [138, 146], trap: [130, 150], reggaeton: [88, 100], afrohouse: [118, 126], jerseyclub: [135, 145], techno: [124, 135], house: [120, 128] };
const NOMI_STILE = { drill: 'Drill', trap: 'Trap', reggaeton: 'Reggaeton', afrohouse: 'Afro house', jerseyclub: 'Jersey club', techno: 'Techno', house: 'House' };
const ctxStudio = () => ({ app, esc, toast, sheet, askName, confirmSheet, dj, api, hue, ritmi: RITMI, nomeStile: (g) => NOMI_STILE[g] || g });

async function showStudio(id) {
  btnLogout.hidden = true;
  if (!dj.configured()) { location.hash = '#/remix'; return; }
  app.innerHTML = '<p class="muted center">Apro lo Studio…</p>';
  let prog = studio.progettiSalvati().find((x) => x.id === id)?.prog;
  const appena = JSON.parse(localStorage.getItem('sp_studio_nuovo') || 'null');
  if (!prog && appena?.id === id) { prog = appena; localStorage.removeItem('sp_studio_nuovo'); }
  if (!prog) {
    try { prog = await dj.caricaProgetto(id); } catch { app.innerHTML = '<section class="card"><p class="error">Non trovo questo progetto: per aprire un remix nello Studio serve il PC acceso.</p><button class="primary" onclick="location.hash=\'#/remix\'">Indietro</button></section>'; return; }
  }
  if (location.hash !== `#/studio/${id}`) return;
  studio.apriStudio(ctxStudio(), prog);
}

// Nuovo mix: bozza del DJ AI (scegli canzoni e stile) oppure da zero.
async function nuovoMix() {
  const scelti = [];
  let stile = null;
  // stesso elenco di "Scegli il brano" (generi, filtri, divisi per genere); si toccano le canzoni nell'ordine
  const s = sheet(`<div id="nm"><h3>🎚️ Nuovo mix</h3>
    <p class="muted small-text">Scegli le canzoni nell'ordine: dalla prima prendo la voce, dalle altre batteria, basso e resto. Poi cambi tutto come vuoi.</p>
    <div id="nm-scelte"></div>
    <input id="nm-q" placeholder="Cerca titolo o artista…" autocomplete="off">
    <div id="nm-lista"></div>
    <h4>Base del DJ AI (facoltativa)</h4><div class="chips" id="nm-stili"></div>
    <textarea id="nm-nota" rows="2" placeholder="Idee per Claude (facoltativo): es. drop lungo, voce a raffica nella salita"></textarea>
    <div class="row"><button class="ghost" data-nm="zero">Da zero</button><button class="primary" data-nm="bozza" disabled>✨ Fammi una bozza</button></div></div>`);
  const box = s.el.querySelector('#nm');
  const q = box.querySelector('#nm-q');
  const titolo = (id) => dj.cached.brani().find((b) => b.id === id)?.titolo || id;
  const { draw } = elencoBrani({ el: box.querySelector('#nm-lista'), esc, hue, brani: () => dj.cached.brani(), cerca: () => q.value, genereModificabile: false,
    riga: (b, testa) => { const i = scelti.indexOf(b.id); return `<li class="tap ${i >= 0 ? 'nm-scelto' : ''}" data-nb="${esc(b.id)}">${testa}<span class="nm-num ${i >= 0 ? 'on' : ''}">${i >= 0 ? i + 1 : '+'}</span></li>`; } });
  const dis = () => {
    box.querySelector('#nm-scelte').innerHTML = scelti.length ? `<h4>Scelte</h4><div class="chips">${scelti.map((id, i) => `<button class="chip on" data-nb="${esc(id)}">${i + 1}. ${esc(titolo(id))}${i === 0 ? ' 🎤' : ''} ✕</button>`).join('')}</div>` : '';
    box.querySelector('#nm-stili').innerHTML = `<button class="chip ${!stile ? 'on' : ''}" data-ns="">Nessuna</button>
        ${Object.keys(RITMI).map((g) => `<button class="chip ${stile === g ? 'on' : ''}" data-ns="${g}">${NOMI_STILE[g]}</button>`).join('')}`;
    box.querySelector('[data-nm="bozza"]').disabled = !scelti.length;
    draw();
  };
  q.addEventListener('input', draw);
  dis();
  box.addEventListener('click', async (ev) => {
    const nb = ev.target.closest('[data-nb]');
    if (nb) { const id = nb.dataset.nb; const i = scelti.indexOf(id); i >= 0 ? scelti.splice(i, 1) : scelti.push(id); dis(); return; }
    const ns = ev.target.closest('[data-ns]');
    if (ns) { stile = ns.dataset.ns || null; dis(); return; }
    const a = ev.target.closest('[data-nm]')?.dataset.nm;
    if (!a) return;
    if (a === 'zero') { const p = studio.progettoVuoto(); s.close(); location.hash = `#/studio/${p.id}`; localStorage.setItem('sp_studio_nuovo', JSON.stringify(p)); return; }
    const nota = box.querySelector('#nm-nota').value.trim();
    ev.target.closest('button').disabled = true;
    toast('Preparo la bozza…', 20000);
    try {
      const det = {};
      for (const id of scelti) det[id] = await dj.dettagliBrano(id);
      let p = studio.bozza(scelti, det, stile);
      if (nota) {
        toast('✨ Claude sistema la bozza…', 60000);
        const r = await dj.claudeProgetto(p, nota);
        p = { ...r.progetto, id: p.id };
        toast('✨ ' + (r.spiegazione || 'Bozza pronta'), 7000);
      }
      localStorage.setItem('sp_studio_nuovo', JSON.stringify(p));
      s.close();
      location.hash = `#/studio/${p.id}`;
    } catch (e) { toast('Non riesco a fare la bozza: il PC è acceso? (' + e.message + ')', 6000); ev.target.closest('button').disabled = false; }
  });
}

// Tasto 🔎 accanto al titolo: apre un campo per cercare una canzone o un artista.
const testaCerca = (titolo, id) => `<div class="testa-cerca"><h2>${titolo}</h2><button class="ic-cerca" data-cerca="${id}" aria-label="Cerca una canzone">🔎</button></div>
  <input id="${id}" class="campo-cerca" type="search" placeholder="Cerca una canzone o un artista…" autocomplete="off" hidden>`;
const normCerca = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function attivaCerca(root, id, su) {
  const q = root.querySelector('#' + id);
  root.querySelector(`[data-cerca="${id}"]`).addEventListener('click', () => {
    q.hidden = !q.hidden;
    if (q.hidden) { q.value = ''; su(''); } else q.focus();
  });
  q.addEventListener('input', () => su(normCerca(q.value.trim()), q.value.trim()));
}

// ---------- Lista della spesa ----------
async function showSpesa() {
  btnLogout.hidden = false;
  const here = location.hash;
  app.innerHTML = `<div id="spesa-root">
    <button class="link back" onclick="history.length > 1 ? history.back() : (location.hash='#/remix')">← Indietro</button>
    <section class="card">
      ${testaCerca('🛒 Lista della spesa', 'spesa-q')}
      <p class="muted small-text">I brani che ascolti di più, divisi tra <b>album da cercare come CD usato</b> (conviene quando ti piacciono più brani dello stesso album) e <b>brani da comprare in digitale</b> (singoli e uscite recenti). In ordine di importanza: prima quello che ascolti di più e costa meno.</p>
    </section>
    <div id="spesa-body"><p class="muted center">Guardo cosa ascolti…</p></div></div>`;
  window.scrollTo(0, 0);
  const body = document.getElementById('spesa-body');
  const stillHere = () => location.hash === here;
  if (dj.configured()) dj.refresh().catch(() => {});

  let top, groups;
  try {
    ({ top, groups } = await gruppiAscolti((d, n) => {
      if (stillHere()) body.innerHTML = `<p class="muted center">Leggo le tue playlist: ${d} di ${n}…</p>`;
    }));
  } catch (e) {
    body.innerHTML = `<section class="card"><p class="error">Non riesco a leggere i tuoi ascolti: ${esc(e.message)}</p></section>`;
    return;
  }
  if (!stillHere()) return;

  // Brani chiesti al DJ AI che non erano nella libreria: vanno in cima.
  const mancanti = dj.cached.attesa().filter((x) => x.stato === 'manca');
  const richiesti = [];
  for (const m of mancanti) {
    for (const b of [m.brano, m.con]) {
      if (!b || typeof b === 'string' || !b.uri) continue;
      try { richiesti.push(await api.spotify(`/tracks/${b.uri.split(':').pop()}`)); }
      catch { richiesti.push({ uri: b.uri, name: b.titolo, artists: (b.artisti || []).map((n) => ({ name: n })), external_ids: { isrc: b.isrc } }); }
    }
  }
  if (richiesti.length) groups.unshift({ key: 'dj', label: '🎛️ Chiesti al DJ AI', tracks: richiesti, on: true, score: 200 });

  const short = new Set(top.short_term), medium = new Set(top.medium_term);
  const righe = () => {
    const m = new Map();
    for (const g of groups.filter((x) => x.on)) {
      for (const t of g.tracks) {
        if (!t?.uri || t.is_local) continue;
        const r = m.get(t.uri) || { t, sources: [], punti: 0 };
        r.sources.push(g.label);
        if (t.album && !r.t.album) r.t = t;
        m.set(t.uri, r);
      }
    }
    for (const r of m.values()) {
      const u = r.t.uri;
      r.punti = 1 + r.sources.length + (short.has(u) ? 5 : 0) + (medium.has(u) ? 3 : 0)
        + 2 * Math.min(lib.historyOf(u)?.n || 0, 10) + (r.sources.includes('🎛️ Chiesti al DJ AI') ? 20 : 0);
    }
    return [...m.values()];
  };

  const euro = (n) => n.toFixed(2).replace('.', ',') + ' €';
  let mostra = 30, cerca = '', cercaT = '';
  const chi = (t) => normCerca(`${t?.name} ${(t?.artists || []).map((a) => a.name).join(' ')} ${t?.album?.name || ''}`);
  const trova = (v) => !cerca || normCerca(`${v.titolo} ${v.artisti}`).includes(cerca) || v.brani.some((r) => chi(r.t).includes(cerca));
  const render = () => {
    const tutto = spesa.prepara(righe(), { brani: dj.cached.brani(), esito: (u) => catalog.resultOf(u) });
    const { giaInLibreria } = tutto;
    const voci = tutto.voci.filter(trova), nonInVendita = tutto.nonInVendita.filter((r) => !cerca || chi(r.t).includes(cerca));
    const inLib = cerca ? giaInLibreria.filter((r) => chi(r.t).includes(cerca)) : [];
    const daPrendere = voci.filter((v) => !v.preso);
    const cd = daPrendere.filter((v) => v.come === 'cd'), dig = daPrendere.filter((v) => v.come === 'digitale');
    const tot = daPrendere.reduce((s, v) => s + v.costo, 0);
    const braniTot = daPrendere.reduce((s, v) => s + v.brani.length, 0);
    const budget = [25, 50, 100, 200].filter((e) => e < tot).map((e) => ({ e, ...spesa.conBudget(voci, e) })).filter((x) => x.brani);
    if (tot > 0) budget.push({ e: 'Tutto', brani: braniTot, voci: daPrendere.length, spesa: tot });
    if (cerca) {
      body.innerHTML = `<section class="card"><h3>Risultati per “${esc(cercaT)}”</h3>
        ${voci.length ? `<ul class="list spesa">${voci.map((v) => voce(v)).join('')}</ul>` : ''}
        ${inLib.length ? `<p class="muted small-text">✓ Già nella libreria del PC: ${esc(inLib.map((r) => r.t.name).join(', '))}</p>` : ''}
        ${nonInVendita.length ? `<h4>Non in vendita</h4><ul class="list plain">${nonInVendita.map(nonVende).join('')}</ul>` : ''}
        ${!voci.length && !inLib.length && !nonInVendita.length ? '<p class="muted">Nessuna canzone trovata tra quelle che ascolti. Prova con un\'altra parola o accendi altre fonti qui sotto.</p>' : ''}
      </section>
      <section class="card"><h3>Da dove prendo i brani</h3>
        <div class="chips" id="spesa-gruppi">${groups.map((g, i) => `<button class="chip ${g.on ? 'on' : ''}" data-g="${i}">${esc(g.label)}</button>`).join('')}</div></section>`;
      return;
    }
    body.innerHTML = `
      <section class="card">
        <h3>Da dove prendo i brani</h3>
        <div class="chips" id="spesa-gruppi">${groups.map((g, i) => `<button class="chip ${g.on ? 'on' : ''}" data-g="${i}">${esc(g.label)}</button>`).join('')}</div>
      </section>
      <section class="card">
        <div class="stats">
          <div><b>${cd.length}</b><span>CD usati da cercare</span></div>
          <div><b>${dig.length}</b><span>brani digitali</span></div>
          <div><b>${euro(tot)}</b><span>circa, per ${braniTot} brani</span></div>
        </div>
        ${budget.length ? `<h4>Con un budget di…</h4><ul class="list plain">${budget.map((x) => `<li><span class="txt"><span class="name">${typeof x.e === 'number' ? x.e + ' €' : x.e}</span><span class="muted small-text">${x.brani} brani (${x.voci} acquisti, ${euro(x.spesa)})</span></span></li>`).join('')}</ul>` : ''}
        <p class="muted small-text">Prezzi stimati: CD usato circa 6 € (di solito 3–8 €), brano digitale circa 1,29 €. ${giaInLibreria.length ? (giaInLibreria.length === 1 ? '1 brano è già nella libreria del PC.' : `${giaInLibreria.length} brani sono già nella libreria del PC.`) : ''}</p>
      </section>
      <section class="card">
        <h3>Da prendere</h3>
        <ul class="list spesa">${daPrendere.slice(0, mostra).map((v) => voce(v)).join('') || '<li class="muted">Niente da prendere 🎉</li>'}</ul>
        ${daPrendere.length > mostra ? `<button class="small" id="spesa-altri">Mostra altri ${Math.min(30, daPrendere.length - mostra)}</button>` : ''}
      </section>
      ${voci.some((v) => v.preso) ? `<section class="card"><details><summary>Già presi (${voci.filter((v) => v.preso).length})</summary>
        <ul class="list spesa">${voci.filter((v) => v.preso).map((v) => voce(v)).join('')}</ul></details></section>` : ''}
      ${nonInVendita.length ? `<section class="card"><details><summary>Non in vendita (${nonInVendita.length})</summary>
        <p class="muted small-text">Il controllo del catalogo non li ha trovati in vendita (per esempio mixtape usciti solo online). Prova a cercarli su Bandcamp o tra i download gratuiti degli artisti.</p>
        <ul class="list plain">${nonInVendita.map(nonVende).join('')}</ul></details></section>` : ''}
      <section class="card"><p class="muted small-text">Quando hai i file, mettili nella cartella <b>“Brani per il DJ AI”</b> sul desktop del PC: il PC li aggiunge da solo alla libreria e li prepara per i remix.</p></section>`;
  };
  const nonVende = (r) => `<li><span class="txt"><span class="name">${esc(r.t.name)}</span><span class="muted small-text">${esc((r.t.artists || []).map((a) => a.name).join(', '))}</span></span>
          <a class="chip" href="${spesa.link.bandcamp((r.t.artists?.[0]?.name || '') + ' ' + r.t.name)}" target="_blank" rel="noopener">Bandcamp ↗</a></li>`;
  const voce = (v) => {
    const brani = v.brani.map((r) => r.t.name);
    const sotto = v.come === 'cd'
      ? `💿 CD usato · ${v.totale ? `${v.totale} brani, di cui ` : ''}${v.brani.length} che ascolti: ${esc(brani.slice(0, 3).join(', '))}${brani.length > 3 ? '…' : ''}`
      : `🎵 Digitale${v.nota ? ' · ' + v.nota : ''}`;
    const negozi = v.come === 'cd'
      ? [['Vinted', spesa.link.vinted(v.cerca)], ['eBay', spesa.link.ebay(v.cerca)], ['Subito', spesa.link.subito(v.cerca)]]
      : [['Amazon', spesa.link.amazon(v.cerca)], ['Qobuz', spesa.link.qobuz(v.cerca)], ['Bandcamp', spesa.link.bandcamp(v.cerca)]];
    return `<li class="spesa-voce ${v.preso ? 'presa' : ''}">
      <div class="spesa-testa">
        ${v.immagine ? `<img class="cover" src="${esc(v.immagine)}" alt="" loading="lazy">` : `<div class="cover folder-ico">${v.come === 'cd' ? '💿' : '🎵'}</div>`}
        <div class="txt"><span class="name">${esc(v.titolo)}</span><span class="muted small-text">${esc(v.artisti)}${v.uscita ? ' · ' + esc(v.uscita.slice(0, 4)) : ''}</span>
          <span class="muted small-text">${sotto}</span></div>
        <label class="check-only" aria-label="Preso"><input type="checkbox" data-preso="${esc(v.id)}" ${v.preso ? 'checked' : ''}></label>
      </div>
      <div class="chips">${negozi.map(([n, u]) => `<a class="chip" href="${u}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}
        <span class="muted small-text">~${euro(v.costo)}</span></div>
    </li>`;
  };
  document.getElementById('spesa-root').addEventListener('click', (ev) => {
    const g = ev.target.closest('[data-g]');
    if (g) { groups[g.dataset.g].on = !groups[g.dataset.g].on; render(); return; }
    if (ev.target.closest('#spesa-altri')) { mostra += 30; render(); }
  });
  document.getElementById('spesa-root').addEventListener('change', (ev) => {
    const cb = ev.target.closest('[data-preso]');
    if (cb) { spesa.segna(cb.dataset.preso, cb.checked); render(); toast(cb.checked ? 'Segnato come preso ✓' : 'Tolto dai presi'); }
  });
  attivaCerca(document.getElementById('spesa-root'), 'spesa-q', (t, raw) => { cerca = t; cercaT = raw || ''; render(); });
  render();
}

// Cartelle e playlist ascoltate ultimamente, in ordine (usate dal catalogo e dalla lista della spesa).
async function gruppiAscolti(onProgress) {
  await loadListening();
  const top = await lib.loadTop();
  const topRecent = new Set([...top.short_term, ...top.medium_term]);
  // Punteggio "ascoltata ultimamente" di ogni playlist tua: 5 punti per ogni ultimo ascolto
  // partito da lì, 1 punto per ogni suo brano tra i tuoi più ascoltati dell'ultimo periodo.
  const mine = state.playlists.filter(isMine);
  const plTracks = new Map();
  let done = 0;
  await api.mapLimit(mine, 3, async (p) => {
    try { plTracks.set(p.id, await api.playlistTracksCached(p)); } catch { plTracks.set(p.id, []); }
    onProgress?.(++done, mine.length);
  });
  const plScore = (p) => 5 * lib.playsFrom(p.id) + (plTracks.get(p.id) || []).filter((t) => topRecent.has(t.uri)).length;
  const groups = [];
  const topTracks = [...top.items.short_term, ...top.items.medium_term];
  groups.push({ key: 'top', label: '⭐ I tuoi più ascoltati (ultimo mese e ultimi 6 mesi)', tracks: topTracks, on: true, score: 99 });
  groups.push({ key: 'recent', label: '🕑 I tuoi ultimi 50 ascolti', tracks: lib.recentList(), on: true, score: 98 });
  const inFolders = new Set();
  for (const f of folders.list()) {
    const pls = f.playlists.map(byId).filter((p) => p && isMine(p));
    pls.forEach((p) => inFolders.add(p.id));
    const score = pls.reduce((sum, p) => sum + plScore(p), 0);
    groups.push({ key: 'f:' + f.id, label: `📁 ${f.name}`, tracks: pls.flatMap((p) => plTracks.get(p.id) || []), on: score > 0, score, folder: true });
  }
  const others = mine.filter((p) => !inFolders.has(p.id) && plScore(p) > 0).sort((x, y) => plScore(y) - plScore(x));
  for (const p of others) {
    groups.push({ key: 'p:' + p.id, label: `🎵 ${p.name}`, tracks: plTracks.get(p.id) || [], on: true, score: plScore(p) });
  }
  groups.sort((x, y) => y.score - x.score);
  return { top, groups };
}

// ---------- Catalogo per remix e mashup ----------
let catalogRun = null; // ricerca in corso: { stop: bool }

async function showCatalog() {
  btnLogout.hidden = false;
  const here = location.hash;
  app.innerHTML = `
    <button class="link back" onclick="location.hash=''">← Home</button>
    <section class="card" id="cat-testa">
      ${testaCerca('🎛️ Catalogo per remix', 'cat-q')}
      <p class="muted small-text">Controllo quali dei brani che ascolti di più si possono <b>comprare e scaricare</b> su iTunes Italia, per creare la tua libreria personale da remixare. A iTunes mando solo artista e titolo.</p>
    </section>
    <div id="cat-body"><p class="muted center">Guardo cosa hai ascoltato ultimamente…</p></div>`;
  window.scrollTo(0, 0);
  const body = document.getElementById('cat-body');

  let top, groups;
  try {
    ({ top, groups } = await gruppiAscolti((d, n) => {
      if (location.hash === here) body.innerHTML = `<p class="muted center">Leggo le tue playlist: ${d} di ${n}…</p>`;
    }));
  } catch (e) {
    body.innerHTML = `<section class="card"><p class="error">Non riesco a leggere i tuoi ascolti: ${esc(e.message)}</p></section>`;
    return;
  }
  if (location.hash !== here) return;

  const stars = (s) => (s >= 98 ? '' : s >= 20 ? ' · ascoltata molto di recente' : s >= 5 ? ' · ascoltata di recente' : s > 0 ? ' · ascoltata un po\'' : ' · non ascoltata di recente');

  const selection = () => {
    const rows = new Map();
    for (const g of groups.filter((x) => x.on)) {
      for (const t of g.tracks) {
        if (!t?.uri || t.is_local) continue;
        const r = rows.get(t.uri) || { t, sources: [] };
        r.sources.push(g.label.replace(/^\S+\s/, ''));
        rows.set(t.uri, r);
      }
    }
    return [...rows.values()];
  };

  let cerca = '', cercaT = '';
  const render = () => {
    const rows = selection();
    const todo = rows.filter((r) => !catalog.isChecked(r.t.uri));
    const checked = rows.filter((r) => catalog.isChecked(r.t.uri));
    const found = checked.filter((r) => catalog.resultOf(r.t.uri).found);
    const priced = found.filter((r) => catalog.resultOf(r.t.uri).price);
    const cost = priced.reduce((s, r) => s + catalog.resultOf(r.t.uri).price, 0);
    const minutes = Math.ceil((todo.length * catalog.PAUSE_MS) / 60000);
    const running = !!catalogRun;
    const euro = (n) => n.toFixed(2).replace('.', ',') + ' €';
    const line = (r) => {
      const res = catalog.resultOf(r.t.uri);
      const who = esc((r.t.artists || []).map((a) => a.name).join(', '));
      return `<li><span class="txt"><span class="name">${esc(r.t.name)}</span><span class="muted small-text">${who}${res?.price ? ' · ' + euro(res.price) : ''}${res?.variant ? ' · c’è solo una versione live/remix' : res?.found && !res.sameLength ? ' · durata diversa, da verificare' : ''}</span></span>
        ${res?.url ? `<a class="chip" href="${esc(res.url)}" target="_blank" rel="noopener">iTunes ↗</a>` : ''}</li>`;
    };

    const chi = (r) => normCerca(`${r.t.name} ${(r.t.artists || []).map((a) => a.name).join(' ')} ${r.t.album?.name || ''}`);
    const trovate = cerca ? rows.filter((r) => chi(r).includes(cerca)) : [];
    const stato = (r) => { const res = catalog.resultOf(r.t.uri); return !catalog.isChecked(r.t.uri) ? '⏳ da controllare' : res?.found ? '✓ in vendita' : '✗ non trovato'; };
    body.innerHTML = `
      ${cerca ? `<section class="card"><h3>Risultati per “${esc(cercaT)}”</h3>
        ${trovate.length ? `<ul class="list plain">${trovate.slice(0, 60).map((r) => line(r).replace('<span class="muted small-text">', `<span class="muted small-text"><b>${stato(r)}</b> · `)).join('')}</ul>` : '<p class="muted">Nessuna canzone trovata tra quelle scelte qui sotto.</p>'}
      </section>` : ''}
      <section class="card">
        <h3>Da dove prendo i brani</h3>
        <p class="muted small-text">Ho messo in ordine le cartelle e le playlist da quelle che hai ascoltato di più ultimamente.</p>
        <ul class="list pick-groups">
          ${groups.map((g, i) => `
            <li><label class="check">
              <input type="checkbox" data-g="${i}" ${g.on ? 'checked' : ''} ${running ? 'disabled' : ''}>
              <span class="txt"><span class="name">${esc(g.label)}</span>
              <span class="muted small-text">${new Set(g.tracks.map((t) => t?.uri)).size} brani${stars(g.score)}</span></span>
            </label></li>`).join('')}
        </ul>
      </section>

      <section class="card">
        <h3>Ricerca su iTunes</h3>
        <p><b>${rows.length}</b> brani scelti · <b>${checked.length}</b> già controllati · <b>${todo.length}</b> da controllare</p>
        ${running ? `
          <div class="progress"><div style="width:${rows.length ? (100 * checked.length) / rows.length : 0}%"></div></div>
          <p class="muted small-text">Tieni l'app aperta e lo schermo acceso. Se la chiudi, la prossima volta riparto da dove ero arrivato.</p>
          <button id="btn-stop" class="ghost">Ferma</button>`
        : todo.length ? `<button id="btn-run" class="primary">🔎 Controlla ${todo.length} brani (circa ${minutes} min)</button>` : ''}
      </section>

      ${checked.length ? `
      <section class="card">
        <h3>Risultato${todo.length ? ' (parziale)' : ''}</h3>
        <div class="stats">
          <div><b>${found.length}</b><span>su ${checked.length} trovati</span></div>
          <div><b>${checked.length ? Math.round((100 * found.length) / checked.length) : 0}%</b><span>scaricabili</span></div>
          <div><b>${euro(cost)}</b><span>per comprarli tutti</span></div>
        </div>
        <table class="by-group">
          <tr><th>Da dove</th><th>Trovati</th></tr>
          ${groups.filter((g) => g.on).map((g) => {
            const uris = [...new Set(g.tracks.map((t) => t?.uri).filter(Boolean))].filter((u) => catalog.isChecked(u));
            const f = uris.filter((u) => catalog.resultOf(u).found).length;
            return `<tr><td>${esc(g.label)}</td><td>${f} / ${uris.length}</td></tr>`;
          }).join('')}
        </table>
        <details><summary>Non trovati (${checked.length - found.length})</summary><ul class="list plain">${checked.filter((r) => !catalog.resultOf(r.t.uri).found).map(line).join('')}</ul></details>
        <details><summary>Trovati (${found.length})</summary><ul class="list plain">${found.map(line).join('')}</ul></details>
        <button id="btn-csv" class="small">📄 Scarica l'elenco (Excel)</button>
      </section>` : ''}`;

    body.querySelectorAll('input[data-g]').forEach((cb) => {
      cb.onchange = () => { groups[cb.dataset.g].on = cb.checked; render(); };
    });
    document.getElementById('btn-stop')?.addEventListener('click', () => { if (catalogRun) catalogRun.stop = true; });
    document.getElementById('btn-csv')?.addEventListener('click', () => {
      const blob = new Blob([catalog.csv(rows)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `catalogo-remix-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
    document.getElementById('btn-run')?.addEventListener('click', () => run(todo));
  };

  const run = async (todo) => {
    const job = { stop: false, redraw: render };
    catalogRun = job;
    let lock = null;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* non supportato */ }
    render();
    let lastDraw = 0;
    for (const r of todo) {
      if (job.stop) break;
      await catalog.check(r.t);
      if (location.hash === '#/catalogo' && Date.now() - lastDraw > 1500) { lastDraw = Date.now(); job.redraw(); }
      await new Promise((res) => setTimeout(res, catalog.PAUSE_MS));
    }
    catalogRun = null;
    lock?.release?.().catch(() => {});
    if (location.hash === '#/catalogo') { job.redraw(); toast(job.stop ? 'Ricerca fermata: riprendi quando vuoi' : 'Ricerca finita ✓'); }
  };

  attivaCerca(document.getElementById('cat-testa'), 'cat-q', (t, raw) => { cerca = t; cercaT = raw || ''; render(); });
  if (catalogRun) catalogRun.redraw = render; // ricerca partita prima: questa pagina mostra il suo avanzamento
  render();
}

function fmtTime(ms) {
  const s = Math.round((ms || 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- Ordina la musica: genere → lingua → artista → mood ----------
let ordPool = null, ordQuando = 0, ordInviato = false, ordSync = null, ordGiro = 0;
const ordHash = (parti) => '#/ordina' + parti.map((x) => '/' + encodeURIComponent(x)).join('');
const senzaEmoji = (t) => String(t).replace(/^[^\p{L}\p{N}]+/u, '').trim();
const ORD_FATTE = 'sp_ordina_fatte';
// playlist scelte per il casuale (anche da livelli diversi): percorsi come "trap|it|idArtista|vivaci"
const ORD_SCELTE = 'sp_ordina_scelte';
const ordScelte = () => { try { return JSON.parse(sessionStorage.getItem(ORD_SCELTE)) || []; } catch { return []; } };
const ordSalvaScelte = (x) => sessionStorage.setItem(ORD_SCELTE, JSON.stringify(x));
const ordFatte = () => { try { return JSON.parse(localStorage.getItem(ORD_FATTE)) || {}; } catch { return {}; } };

async function showOrdina(parti) {
  btnLogout.hidden = false;
  const here = location.hash;
  const stillHere = () => location.hash === here;
  app.innerHTML = `<button class="link back" id="ord-su">${parti.length ? '← Indietro' : '← Home'}</button>
    <section class="card" id="ord-testa"></section><div id="ord-corpo"><p class="muted center" id="ord-carico">Leggo la tua musica…</p></div>
    <div class="bottom-bar" id="ord-barra" hidden></div>`;
  document.getElementById('ord-su').onclick = () => { location.hash = parti.length ? ordHash(parti.slice(0, -1)) : ''; };
  // 1) i brani (tutte le tue playlist + Brani che ti piacciono), ricordati per 15 minuti
  if (!ordPool || Date.now() - ordQuando > 15 * 60_000) {
    try {
      ordPool = await poolFor('all', (d, n) => { const el = document.getElementById('ord-carico'); if (el) el.textContent = `Leggo le tue playlist: ${d} di ${n}…`; });
      ordQuando = Date.now();
    } catch (e) { if (stillHere()) document.getElementById('ord-corpo').innerHTML = `<section class="card"><p class="error">${esc(e.message)}</p></section>`; return; }
    if (!stillHere()) return;
    const mancano = lib.missingArtists(ordPool);
    if (mancano.length) {
      await lib.fetchGenres(mancano, (d, n) => { const el = document.getElementById('ord-carico'); if (el) el.textContent = `Leggo i generi degli artisti: ${d} di ${n} (solo la prima volta)…`; }).catch(() => {});
      if (!stillHere()) return;
    }
  }
  disegnaOrdina(parti);
  // 2) lingua e mood: il PC ascolta le anteprime (in sottofondo; si aggiorna da solo)
  ordinaSync();
  // finché il PC ha brani da ascoltare, ogni minuto si guarda a che punto è (solo con la pagina aperta)
  if (dj.configured() && !ordGiro) {
    ordGiro = setInterval(() => {
      if (!location.hash.startsWith('#/ordina')) { clearInterval(ordGiro); ordGiro = 0; return; }
      if (!document.hidden && (ordina.statoPC().attesa || !ordina.statoPC().totale)) ordinaSync();
    }, 60_000);
  }
}
function ordinaSync() {
  if (ordSync || !dj.configured() || !ordPool) return;
  ordSync = (async () => {
    try {
      if (!ordInviato) {
        if (!(await dj.refresh().catch(() => false))) return;
        await dj.ordinaInvia(ordPool); ordInviato = true;
      }
      const prima = JSON.stringify(ordina.statoPC());
      ordina.salvaDalPC(await dj.ordinaStato());
      if (JSON.stringify({ ...ordina.statoPC(), quando: 0 }) !== JSON.stringify({ ...JSON.parse(prima), quando: 0 })) disegnaOrdina(null);
    } catch { /* PC spento o lento: si riprova tra un minuto */ } finally { ordSync = null; }
  })();
}

function disegnaOrdina(parti) {
  if (!location.hash.startsWith('#/ordina') || !ordPool) return;
  if (!parti) { const m = location.hash.match(/^#\/ordina(?:\/(.*))?$/); parti = m?.[1] ? m[1].split('/').map(decodeURIComponent) : []; }
  const { radice, info } = ordina.albero(ordPool);
  // il nodo dove sei
  let nodo = radice;
  const nomi = [];
  const nomeLiv = [ordina.genereNome, ordina.linguaNome, (id, n) => n?.nome || id, ordina.moodNome];
  for (let i = 0; i < parti.length; i++) {
    const figlio = i === 3 ? nodo.moods?.get(parti[i]) : nodo.get?.(parti[i]);
    if (!figlio) { location.hash = ordHash(parti.slice(0, i)); return; }
    nomi.push(i === 2 ? figlio.nome : nomeLiv[i](parti[i]));
    nodo = figlio;
  }
  const liv = parti.length;
  const scelte = ordScelte();
  const pc = ordina.statoPC();
  const q = ordina.quanti(nodo);
  const fatte = ordFatte();
  const nomePl = (p) => [ordina.genereNome(p[0]), senzaEmoji(ordina.linguaNome(p[1])), p[2] === ordina.ALTRI ? 'Altri artisti' : (radice.get(p[0])?.get(p[1])?.get(p[2])?.nome || ''), senzaEmoji(ordina.moodNome(p[3]))].join(' · ');
  const testa = document.getElementById('ord-testa');
  const statoPc = !dj.configured() ? 'Lingua e mood li capisce il PC del DJ AI: collegalo nella pagina DJ AI.'
    : pc.totale ? `${pc.attesa ? 'Generi in arrivo (prima un brano per artista). ' : ''}Il PC ha ascoltato ${pc.ascoltati} brani su ${pc.totale}${pc.senza ? ` · ${pc.senza} senza anteprima (prendono lingua e mood dall'artista)` : ''}${pc.attesa ? ` · ancora ${pc.attesa} da ascoltare, si aggiorna da solo` : ''}`
      : 'Il PC non ha ancora ascoltato niente: deve essere acceso (si aggiorna da solo).';
  const statoClaude = pc.artisti ? (pc.controllati < pc.artisti ? `Claude ha controllato genere e lingua di ${pc.controllati} artisti su ${pc.artisti}.` : `Claude ha controllato tutti i ${pc.artisti} artisti ✓`) : '';
  const crumbs = nomi.slice(0, -1).map((n, i) => ` › <button class="link" data-vai="${i + 1}">${esc(n)}</button>`).join('');
  testa.innerHTML = liv === 0
    ? `<h2>🗂️ La tua musica in ordine</h2><p class="muted small-text">${q.brani} brani in ${q.playlist} playlist: genere → lingua → artista → mood.</p><p class="small-text">Tocca il cerchio accanto a una playlist per sceglierla: puoi sceglierne quante vuoi, anche da generi diversi, e farle partire insieme in casuale.</p><p class="muted small-text">${esc(statoPc)}</p>${statoClaude ? `<p class="muted small-text">${esc(statoClaude)}</p>` : ''}`
    : `<p class="small-text crumbs"><button class="link" data-vai="0">Tutto</button>${crumbs}</p>
       <h2>${esc(nomi.at(-1))}</h2><p class="muted small-text">${q.brani} brani${liv < 4 ? ` · ${q.playlist} playlist` : ''}</p>
       <div class="row"><button class="primary" data-ord-play>▶ Casuale</button>
       ${liv >= 3 ? `<button class="ghost" data-ord-crea>＋ ${liv === 4 ? (fatte[parti.join('|')] ? 'Aggiorna su Spotify' : 'Crea su Spotify') : `Crea su Spotify (${q.playlist})`}</button>` : ''}
       ${liv === 3 && parti[2] !== ordina.ALTRI ? '<button class="ghost" data-ord-genere>Genere…</button>' : ''}
       <button class="ghost" data-ord-scopri>🔭 Scopri</button></div>`;
  // le righe
  let righe;
  if (liv < 4) {
    const figli = liv === 3 ? [...nodo.moods] : [...nodo].sort((a, b) => (a[0] === ordina.ALTRI) - (b[0] === ordina.ALTRI) || ordina.quanti(b[1]).brani - ordina.quanti(a[1]).brani);
    righe = figli.map(([k, v]) => {
      const n = ordina.quanti(v), nome = liv === 0 ? ordina.genereNome(k) : liv === 1 ? ordina.linguaNome(k) : liv === 2 ? v.nome : ordina.moodNome(k);
      const fatta = liv === 3 && fatte[[...parti, k].join('|')];
      const chiave = [...parti, k].join('|');
      const on = scelte.includes(chiave), sopra = !on && scelte.some((x) => chiave.startsWith(x + '|'));
      return `<li class="tap" data-k="${esc(k)}"><button class="ord-sel ${on ? 'on' : sopra ? 'sopra' : ''}" style="--h:${hue(nome)}" data-sel="${esc(k)}" aria-label="${on ? 'Togli dalla scelta' : 'Scegli per il casuale'}" aria-pressed="${on}">${on || sopra ? '✓' : ''}</button>
        <div class="txt"><span class="name">${esc(nome)}</span><span class="muted small-text">${n.brani} brani${liv < 3 ? ` · ${n.playlist} playlist` : ''}${fatta ? ' · ✓ su Spotify' : ''}</span></div>
        <button class="play" data-play-k="${esc(k)}" aria-label="Ascolta ${esc(nome)}">▶</button></li>`;
    }).join('');
  } else {
    righe = nodo.map((t, i) => `<li class="tap" data-i="${i}"><img class="cover" src="${esc(t.image)}" alt="" loading="lazy">
      <div class="txt"><span class="name">${esc(t.name)}</span><span class="muted small-text">${esc(t.artists.map((a) => a.name).join(', '))}${info.get(t.uri).auto ? '' : ' · scelto da te'}</span></div>
      <button class="small" data-cor="${i}" aria-label="Cambia mood o lingua">⋯</button></li>`).join('');
  }
  // barra in basso: casuale su tutte le playlist scelte (anche da generi, lingue e artisti diversi)
  const barra = document.getElementById('ord-barra');
  const branoDi = (p) => { let n = radice; for (let i = 0; i < p.length && n; i++) n = i === 3 ? n.moods?.get(p[i]) : n.get?.(p[i]); return n ? ordina.tuttiIBrani(n) : null; };
  const valide = scelte.filter((x) => branoDi(x.split('|')));
  if (valide.length !== scelte.length) ordSalvaScelte(valide);
  const daSuonare = () => [...new Map(valide.flatMap((x) => branoDi(x.split('|'))).map((t) => [t.uri, t])).values()];
  if (barra) {
    barra.hidden = !valide.length;
    barra.innerHTML = valide.length ? `<button class="ghost" data-sel-via aria-label="Togli tutte le scelte">✕</button><button class="primary" data-sel-play>▶ Casuale · ${valide.length} ${valide.length === 1 ? 'scelta' : 'scelte'} (${daSuonare().length} brani)</button>` : '';
    barra.onclick = (ev) => {
      if (ev.target.closest('[data-sel-via]')) { ordSalvaScelte([]); disegnaOrdina(parti); return; }
      if (ev.target.closest('[data-sel-play]')) suona(daSuonare(), `${valide.length} ${valide.length === 1 ? 'playlist' : 'playlist insieme'} in casuale`);
    };
  }
  const corpo = document.getElementById('ord-corpo');
  corpo.innerHTML = `<section class="card"><ul class="list ord">${righe || '<p class="muted">Niente qui.</p>'}</ul></section>`;
  const vai = (p) => { location.hash = ordHash(p); };
  testa.querySelectorAll('[data-vai]').forEach((b) => { b.onclick = () => vai(parti.slice(0, Number(b.dataset.vai))); });
  const suona = (brani, label, da = null) => {
    const uris = brani.map((t) => t.uri);
    const lista = da == null ? shuffle(uris) : [...uris.slice(da), ...uris.slice(0, da)];
    play((id) => api.playUris(lista.slice(0, MAX_MIX), id), label);
  };
  testa.querySelector('[data-ord-play]')?.addEventListener('click', () => suona(ordina.tuttiIBrani(nodo), `${nomi.at(-1)} in casuale`));
  testa.querySelector('[data-ord-crea]')?.addEventListener('click', async () => {
    const foglie = liv === 4 ? [[parti, nodo]] : [...nodo.moods].map(([m, b]) => [[...parti, m], b]);
    if (foglie.length > 1 && !(await confirmSheet(`Creo ${foglie.length} playlist private sul tuo Spotify (una per mood)?`, 'Crea'))) return;
    let ok = 0;
    for (const [p, brani] of foglie) {
      const chiave = p.join('|'), f = ordFatte();
      try {
        if (f[chiave]) await api.sostituisciBrani(f[chiave], brani.map((t) => t.uri));
        else { const pl = await api.creaPlaylist(nomePl(p), brani.map((t) => t.uri), 'Fatta da Cartelle Spotify'); f[chiave] = pl.id; localStorage.setItem(ORD_FATTE, JSON.stringify(f)); }
        ok++;
      } catch (e) {
        if (e.status === 404 && f[chiave]) { delete f[chiave]; localStorage.setItem(ORD_FATTE, JSON.stringify(f)); }
        toast(`Non riesco: ${e.message}`); break;
      }
    }
    if (ok) { toast(`✓ ${ok === 1 ? 'Playlist pronta' : `${ok} playlist pronte`} su Spotify`); state.playlists = await api.myPlaylists().catch(() => state.playlists); disegnaOrdina(parti); }
  });
  testa.querySelector('[data-ord-scopri]')?.addEventListener('click', () => { location.hash = '#/scopri/' + encodeURIComponent('ord:' + parti.join('|')); });
  testa.querySelector('[data-ord-genere]')?.addEventListener('click', () => {
    const s = sheet(`<h3>Genere di ${esc(nodo.nome)}</h3><div class="chips">${tags.FAMILIES.map((f) => `<button class="chip" data-g="${f.id}">${esc(f.name)}</button>`).join('')}</div>
      <div class="row"><button class="ghost" data-auto>Automatico</button></div>`);
    s.el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-g],[data-auto]'); if (!b) return;
      ordina.scegliGenereArtista(nodo.id, b.dataset.g || null); s.close();
      const g2 = ordina.albero(ordPool).info.get(nodo.brani[0].uri).g;
      vai([g2, parti[1], parti[2]]);
    });
  });
  corpo.onclick = (ev) => {                 // onclick (non addEventListener): la pagina si ridisegna spesso, un solo ascoltatore
    const sb = ev.target.closest('[data-sel]');
    if (sb) {
      const ch = [...parti, sb.dataset.sel].join('|');
      let x = ordScelte();
      if (x.includes(ch)) x = x.filter((y) => y !== ch);
      else if (x.some((y) => ch.startsWith(y + '|'))) { toast('È già dentro una scelta più grande'); return; }
      else x = [...x.filter((y) => !y.startsWith(ch + '|')), ch];   // scegliendo il genere intero, le sue parti scelte prima non servono più
      ordSalvaScelte(x); disegnaOrdina(parti); return;
    }
    const pk = ev.target.closest('[data-play-k]');
    if (pk) { const k = pk.dataset.playK; const v = liv === 3 ? nodo.moods.get(k) : nodo.get(k); suona(ordina.tuttiIBrani(v), 'in casuale'); return; }
    const cor = ev.target.closest('[data-cor]');
    if (cor) {
      const t = nodo[Number(cor.dataset.cor)], c = ordina.correzione(t.uri), i = info.get(t.uri);
      const s = sheet(`<h3>${esc(t.name)}</h3><p class="muted small-text">${esc(t.artists.map((a) => a.name).join(', '))}</p>
        <h4>Mood</h4><div class="chips">${ordina.MOODS.filter(([m]) => m !== '?').map(([m, n]) => `<button class="chip ${i.m === m ? 'on' : ''}" data-m="${m}">${n}</button>`).join('')}</div>
        <h4>Lingua</h4><div class="chips">${ordina.LINGUE_SCELTA.map((l) => `<button class="chip ${i.l === l ? 'on' : ''}" data-l="${l}">${ordina.linguaNome(l)}</button>`).join('')}</div>
        ${c.m || c.l ? '<div class="row"><button class="ghost" data-auto>Torna automatico</button></div>' : ''}`);
      s.el.addEventListener('click', (e2) => {
        const b = e2.target.closest('[data-m],[data-l],[data-auto]'); if (!b) return;
        if (b.dataset.m) ordina.correggi(t.uri, 'm', b.dataset.m);
        else if (b.dataset.l) ordina.correggi(t.uri, 'l', b.dataset.l);
        else { ordina.correggi(t.uri, 'm', null); ordina.correggi(t.uri, 'l', null); }
        s.close(); toast('✓ Spostato'); disegnaOrdina(parti);
      });
      return;
    }
    const li = ev.target.closest('li.tap');
    if (!li) return;
    if (liv === 4) { const i = Number(li.dataset.i); suona(nodo, nodo[i].name, i); return; }
    vai([...parti, li.dataset.k]);
  };
}

// ---------- Scopri musica nuova ----------
async function showScopri(fonte) {
  btnLogout.hidden = false;
  const here = location.hash;
  const stillHere = () => location.hash === here;
  app.innerHTML = `<button class="link back" onclick="history.length > 1 ? history.back() : (location.hash='')">← Indietro</button>
    <section class="card" id="sc-testa"><p class="muted">Guardo da dove partire…</p></section>
    <section class="card" id="sc-ris" hidden></section>
    <div class="bottom-bar" id="sc-barra" hidden></div>`;
  const testa = document.getElementById('sc-testa'), ris = document.getElementById('sc-ris'), barra = document.getElementById('sc-barra');
  if (!dj.configured()) { testa.innerHTML = '<p>Per scoprire musica nuova serve il PC del DJ AI: collegalo nella pagina DJ AI.</p>'; return; }
  // 1) i brani di partenza
  let nome = '', pool = [], plDest = null, riapri = null, semeArt = null;
  const ULT = 'sp_scopri_ultime';
  const ultime = () => { try { return JSON.parse(localStorage.getItem(ULT)) || {}; } catch { return {}; } };
  try {
    const [tipo, ...resto] = fonte.split(':'), id = resto.join(':');
    if (tipo === 'id') {                 // una ricerca già fatta (da "Le tue ricerche")
      const st = await dj.scopriStato(id); if (!st) throw new Error('Ricerca non trovata sul PC');
      const f = st.seme?.fonte;
      if (f && f !== 'ora') { const u = ultime(); u[f] = { id, quando: Date.now() }; localStorage.setItem(ULT, JSON.stringify(u)); location.replace('#/scopri/' + encodeURIComponent(f)); return; }
      riapri = id; nome = st.seme?.nome || (st.seme?.artisti || []).slice(0, 3).map((a) => a.n).join(', '); semeArt = st.seme?.artisti || [];
    } else if (tipo === 'pl') { const p = byId(id); if (!p) throw new Error('Playlist non trovata'); nome = p.name; plDest = isMine(p) ? p : null; pool = await lib.buildPool([p]); }
    else if (tipo === 'cart') { const f = folders.get(id); if (!f) throw new Error('Cartella non trovata'); nome = '📁 ' + f.name; pool = await lib.buildPool(f.playlists.map(byId).filter((p) => p && isMine(p))); }
    else if (tipo === 'ord') {
      if (!ordPool) { testa.innerHTML = '<p class="muted">Leggo la tua musica…</p>'; ordPool = await poolFor('all'); ordQuando = Date.now(); }
      const parti = id.split('|'); let n = ordina.albero(ordPool).radice; const nomi = [];
      for (let i = 0; i < parti.length && n; i++) { n = i === 3 ? n.moods?.get(parti[i]) : n.get(parti[i]); if (n) nomi.push(i === 0 ? ordina.genereNome(parti[i]) : i === 1 ? ordina.linguaNome(parti[i]) : i === 2 ? n.nome : ordina.moodNome(parti[i])); }
      if (!n) throw new Error('Non trovo questo gruppo in “Ordina”'); nome = nomi.join(' · '); pool = ordina.tuttiIBrani(n);
    } else if (tipo === 'ora') {
      const t = await api.nowPlaying(); if (!t) throw new Error('Su Spotify non sta suonando niente');
      nome = `${t.name} – ${t.artists.map((a) => a.name).join(', ')}`; pool = [{ uri: t.uri, name: t.name, artists: t.artists.map((a) => ({ id: a.id, name: a.name })) }];
    }
  } catch (e) { if (stillHere()) testa.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  if (!stillHere()) return;
  if (!pool.length && !riapri) { testa.innerHTML = '<p>Qui non ci sono brani da cui partire.</p>'; return; }
  const prof = riapri ? { generi: new Set(), lingue: new Set(), moods: new Set(), artisti: semeArt } : ordina.profilo(pool);
  if (fonte === 'ora') prof.artisti = pool[0].artists.map((a) => ({ n: a.name, peso: 1 }));
  const o = scopri.opzioni();
  let candidati = null, scelte = [], cercaId = 0;
  const chip = (k, v, t) => `<button class="chip ${String(o[k]) === String(v) ? 'on' : ''}" data-o="${k}" data-v="${v}">${t}</button>`;
  const tog = (k, t, fra) => `<button class="chip ${o[k] ? 'on' : ''}" data-t="${k}">${o[k] ? '✓ ' : ''}${t}${fra ? ` <small>${esc(fra)}</small>` : ''}</button>`;
  const elenco = (set, f) => [...set].map(f).join(', ');
  const disegnaTesta = () => {
    testa.innerHTML = `<h2>🔭 Scopri musica nuova</h2>
      <p class="muted small-text">Simile a <b>${esc(nome)}</b>${pool.length ? ` · ${pool.length} brani` : ''} · artisti di partenza: ${esc(prof.artisti.slice(0, 5).map((a) => a.n).join(', '))}${prof.artisti.length > 5 ? '…' : ''}</p>
      <h4>Quanta novità</h4><div class="chips">${chip('novita', 'nuovi', 'Solo artisti nuovi')}${chip('novita', 'misto', 'Misto')}${chip('novita', 'noti', 'Anche dei miei artisti')}</div>
      ${pool.length ? `<h4>Tue canzoni in mezzo</h4><div class="chips">${chip('mix', 0, 'Nessuna')}${chip('mix', 4, '1 ogni 4')}${chip('mix', 2, '1 ogni 2')}</div>
      <h4>Simili per</h4><div class="chips">${tog('genere', 'Genere', elenco(prof.generi, ordina.genereNome))}${tog('lingua', 'Lingua', elenco(prof.lingue, (l) => senzaEmoji(ordina.linguaNome(l))))}${tog('mood', 'Mood', elenco(prof.moods, (m) => senzaEmoji(ordina.moodNome(m))))}</div>` : ''}
      <h4>Quante</h4><div class="chips">${chip('quanti', 15, '15')}${chip('quanti', 30, '30')}${chip('quanti', 60, '60')}</div>
      <button class="primary" id="sc-cerca">🔭 ${candidati ? 'Cerca di nuovo' : 'Cerca'}</button>`;
  };
  disegnaTesta();
  const tag = (c) => [c.cls.g && ordina.genereNome(c.cls.g), c.cls.l && senzaEmoji(ordina.linguaNome(c.cls.l)), c.cls.m && ordina.moodNome(c.cls.m)].filter(Boolean).join(' · ');
  const disegnaRis = () => {
    const trovate = scelte.filter((c) => c.sp);
    ris.hidden = false;
    ris.innerHTML = `<div class="card-head"><h3>Trovate <span class="count">${trovate.length}</span></h3></div>
      <p class="muted small-text">👍 / 👎 insegnano cosa ti piace (l'artista e il genere contano per le prossime volte) · ＋ aggiunge ${plDest ? `a “${esc(plDest.name)}”` : 'a una playlist'}</p>
      <ul class="list sc">${scelte.map((c, i) => `<li class="tap ${c.sp === null ? 'sc-no' : ''}" data-i="${i}">
        <img class="cover" src="${esc(c.sp?.image || c.cover || '')}" alt="" loading="lazy">
        <div class="txt"><span class="name">${esc(c.t)}</span><span class="muted small-text">${esc(c.a)}${c.noto ? ' · lo conosci' : ''}${tag(c) ? ' · ' + esc(tag(c)) : ''}${c.sp === undefined ? ' · cerco su Spotify…' : c.sp === null ? ' · non è su Spotify' : ''}</span></div>
        ${c.sp ? `<div class="sc-voti"><button class="small ${c.v > 0 ? 'on' : ''}" data-v="1" aria-label="Mi piace">👍</button><button class="small" data-v="-1" aria-label="Non mi piace">👎</button><button class="small" data-add aria-label="Aggiungi alla playlist">＋</button></div>` : ''}</li>`).join('')}</ul>`;
    barra.hidden = !trovate.length;
    barra.innerHTML = trovate.length ? `<button class="primary" data-sc-play>▶ Ascolta ${trovate.length} nuove${o.mix && pool.length ? ' + tue' : ''}</button>` : '';
  };
  const suona = (da = 0) => {
    const nuove = scelte.filter((c) => c.sp).map((c) => c.sp.uri);
    const lista = scopri.mescola([...nuove.slice(da), ...nuove.slice(0, da)], pool.map((t) => t.uri), Number(o.mix));
    play((id) => api.playUris(lista.slice(0, MAX_MIX), id), `${nuove.length} brani nuovi`);
  };
  const filtra = async () => {
    scelte = scopri.scegli(candidati || [], prof, o).map((c) => ({ ...c, v: scopri.votoDi(c.k) }));
    disegnaRis();
    const mio = ++cercaId;
    let i = 0;
    const lavora = async () => { while (i < scelte.length && mio === cercaId && stillHere()) { const c = scelte[i++]; if (c.sp !== undefined) continue; try { c.sp = await scopri.suSpotify(c); } catch { c.sp = undefined; return; } disegnaRis(); } };
    await Promise.all([lavora(), lavora(), lavora()]);
  };
  // l'ultima ricerca di ogni partenza resta sul PC: tornando nella pagina (anche dopo aver chiuso l'app) si ritrova
  const cerca = async (ripresa = null) => {
    ris.hidden = false; barra.hidden = true; candidati = null;
    ris.innerHTML = `<p class="muted" id="sc-stato">${ripresa ? 'Riprendo l’ultima ricerca…' : 'Chiedo al PC…'}</p><p class="muted small-text">Puoi anche uscire dall'app: il PC continua da solo e quando torni qui trovi il risultato.</p>`;
    try {
      let id = ripresa;
      if (!id) {
        const token = await auth.getAccessToken().catch(() => '');      // il PC cerca anche su Spotify (permesso valido un'ora, non salvato)
        id = (await dj.scopriAvvia({ artisti: prof.artisti, novita: o.novita, quanti: o.quanti, token, fonte: riapri ? '' : fonte, nome })).id;
        const u = ultime(); u[fonte] = { id, quando: Date.now() };
        for (const [k, v] of Object.entries(u)) if (Date.now() - v.quando > 7 * 864e5) delete u[k];
        localStorage.setItem(ULT, JSON.stringify(u));
      }
      for (let k = 0; k < 400 && stillHere(); k++) {
        if (k) await new Promise((r) => setTimeout(r, 2500));
        const st = await dj.scopriStato(id).catch(() => null);
        if (!st) continue;
        const el = document.getElementById('sc-stato'); if (el) el.textContent = `Il PC sta lavorando: ${st.stato}…`;
        if (st.stato === 'errore') throw new Error(st.messaggio || 'errore sul PC');
        if (st.stato === 'pronto') { candidati = st.candidati.map((c) => ('sp' in c ? c : { ...c, sp: undefined })); break; }
      }
      if (!candidati) throw new Error('il PC ci mette troppo, riprova');
    } catch (e) { if (stillHere()) ris.innerHTML = `<p class="error">Non riesco: ${esc(e.message)}. Il PC è acceso?</p>`; return; }
    if (!stillHere()) return;
    disegnaTesta();
    if (!candidati.length) { ris.innerHTML = '<p>Nessuna canzone nuova trovata: prova con “Misto” o “Anche dei miei artisti”.</p>'; return; }
    filtra();
  };
  if (riapri) cerca(riapri);
  else if (fonte !== 'ora') { const u = ultime()[fonte]; if (u && Date.now() - u.quando < 7 * 864e5) cerca(u.id); }   // "brano in ascolto": ogni volta è un brano diverso
  testa.onclick = (ev) => {
    const b = ev.target.closest('[data-o],[data-t],#sc-cerca'); if (!b) return;
    if (b.id === 'sc-cerca') { cerca(); return; }
    if (b.dataset.o) o[b.dataset.o] = b.dataset.o === 'novita' ? b.dataset.v : Number(b.dataset.v);
    if (b.dataset.t) o[b.dataset.t] = !o[b.dataset.t];
    scopri.salvaOpzioni(o); disegnaTesta();
    if (candidati && b.dataset.o !== 'novita') filtra();          // genere/lingua/mood/quante: si rifiltra subito, senza richiedere al PC
  };
  ris.onclick = async (ev) => {
    const li = ev.target.closest('li[data-i]'); if (!li) return;
    const c = scelte[Number(li.dataset.i)];
    const v = ev.target.closest('[data-v]');
    if (v) {
      c.v = scopri.vota(c, Number(v.dataset.v));
      if (c.v < 0) { scelte = scelte.filter((x) => x !== c); toast('👎 Non la riproporrò'); } else if (c.v > 0) toast('👍 Ne terrò conto');
      disegnaRis(); return;
    }
    if (ev.target.closest('[data-add]')) {
      const aggiungi = async (p) => { try { await api.aggiungiBrani(p.id, [c.sp.uri]); toast(`＋ Aggiunta a “${p.name}”`); } catch (e) { toast(`Non riesco: ${e.message}`); } };
      if (plDest) { aggiungi(plDest); return; }
      const mie = state.playlists.filter(isMine);
      const s = sheet(`<h3>Aggiungi “${esc(c.t)}” a…</h3><div class="chips">${mie.map((p, i) => `<button class="chip" data-p="${i}">${esc(p.name)}</button>`).join('')}</div>`);
      s.el.addEventListener('click', (e2) => { const b = e2.target.closest('[data-p]'); if (b) { s.close(); aggiungi(mie[Number(b.dataset.p)]); } });
      return;
    }
    if (c.sp) suona(scelte.filter((x) => x.sp).indexOf(c));
  };
  barra.onclick = (ev) => { if (ev.target.closest('[data-sc-play]')) suona(0); };
}

// ---------- Suono del PC (equalizzatore) ----------
// Cambia il suono che esce dalla cassa del PC, mentre esce (motore: Equalizer APO sul PC). Non salva suoni.
// 3 cursori (Bassi, Voci, Acuti) + una barra dove si scrive a parole cosa si vuole: ci pensa Claude sul PC.
const EQ_ICO = {
  titolo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 4v16M12 4v16M19 4v16"/><circle cx="5" cy="14" r="2.4" fill="currentColor"/><circle cx="12" cy="8" r="2.4" fill="currentColor"/><circle cx="19" cy="16" r="2.4" fill="currentColor"/></svg>',
  go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
  bassi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  voci: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>',
  acuti: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.4 5.6L20 9.5l-4.3 3.9L17 19l-5-3-5 3 1.3-5.6L4 9.5l5.6-.9z"/></svg>',
};
const EQ_CURS = [['bassi', 'Bassi'], ['voci', 'Voci'], ['acuti', 'Acuti']];

// Pannello «Suono del PC»: sta nella scheda «Suono» di «Dal PC». qui() = la pagina è ancora aperta.
// Restituisce { ricarica }: la usa il «DJ del suono» quando cambia la regolazione (i cursori scorrono al valore nuovo).
async function eqPannello(box, qui) {
  box.innerHTML = '<p class="muted">Chiedo al PC…</p>';
  let s;
  try { s = await dj.eqStato(); } catch (e) { box.innerHTML = `<p class="error">Il PC non risponde: ${esc(e.message)}</p>`; return null; }
  if (!qui()) return null;
  let avanzate = sessionStorage.getItem('sp_eq_avanzate') !== '0', timer = null;
  let fase = '', risposta = null, testo = '';             // fase: '' | 'pensa' | 'fatto'
  const segno = (g) => (g > 0 ? '+' : '') + g;
  const extra = () => [
    ...(s.volume ? [`Volume ${segno(s.volume)}`] : []),
    ...(s.stereo !== 'normale' ? [s.nomi_stereo[s.stereo]] : []),
    ...(s.ritocchi.length ? ['Ritocco fine'] : []),
  ];
  const mio = () => s.pronte.find((p) => p.mio && p.id === s.preset);
  const disegna = () => {
    if (s.collegato === 'manca') { box.innerHTML = '<h2>Suono del PC</h2><p>Sul PC manca ancora il motore (Equalizer APO).</p>'; return; }
    if (s.collegato === 'permesso') { box.innerHTML = '<h2>Suono del PC</h2><p>Sul PC serve ancora un permesso di Windows.</p>'; return; }
    const ex = extra(), m = mio();
    box.innerHTML = `<div class="card-head"><h2 class="eq-titolo">${EQ_ICO.titolo} Suono del PC</h2>
        <button class="eq-interr ${s.acceso ? 'on' : ''}" data-eq-acceso>${s.acceso ? 'Acceso' : 'Spento'}</button></div>
      <div class="chips">${s.pronte.map((p) => `<button class="chip ${p.mio ? 'eq-mio' : ''} ${s.acceso && s.preset === p.id ? 'on' : ''}" data-eq-p="${esc(p.id)}">${esc(p.nome)}</button>`).join('')}
        ${s.acceso && !s.preset ? '<button class="chip on">Su misura</button>' : ''}</div>
      ${m && s.acceso ? `<button class="link eq-elimina" data-eq-elimina>Elimina «${esc(m.nome)}»</button>` : ''}
      <form class="eq-chiedi" data-eq-form><input id="eq-testo" placeholder="Che suono vuoi?" value="${esc(testo)}" maxlength="300" enterkeyhint="send" autocomplete="off">
        <button class="eq-go" aria-label="Chiedi a Claude" ${fase === 'pensa' ? 'disabled' : ''}>${EQ_ICO.go}</button></form>
      ${fase === 'pensa' ? '<div class="eq-pensa"><span class="eq-punti"><i></i><i></i><i></i></span> Claude ci pensa…</div>' : ''}
      ${fase === 'fatto' ? `<div class="eq-risposta"><p>${esc(risposta.frase)}</p>
        ${risposta.niente ? '<div class="row"><button class="ghost" data-eq-ok>Ok</button></div>'
          : `<div class="eq-tag">${EQ_CURS.map(([k, n]) => `<span>${n} ${segno(s.v[k])}</span>`).join('')}${ex.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
            <div class="row"><button class="ghost" data-eq-annulla>Annulla</button><button class="primary" data-eq-salva>Salva</button></div>`}</div>` : ''}
      <div class="eq-sotto"><button class="link" data-eq-av>${avanzate ? '▾' : '▸'} Avanzate</button><button class="eq-aiuto" data-eq-aiuto aria-label="Come funziona">?</button></div>
      ${avanzate ? `<div class="eq-cursori">${EQ_CURS.map(([k, n]) => `<label class="eq-cursore">${EQ_ICO[k]}<span>${n}</span>
          <input type="range" min="${s.min}" max="${s.max}" step="1" value="${s.v[k]}" data-eq-c="${k}"><b>${segno(s.v[k])}</b></label>`).join('')}</div>
        ${ex.length ? `<div class="eq-tag eq-extra">${ex.map((t) => `<span>${esc(t)}</span>`).join('')}<button class="chip" data-eq-normale>Togli</button></div>` : ''}` : ''}`;
  };
  // i cursori scorrono fino al valore nuovo (dopo una risposta di Claude o una regolazione pronta)
  const anima = (da) => {
    const t0 = performance.now();
    const passo = (t) => {
      const k = Math.min(1, (t - t0) / 600), e = 1 - (1 - k) ** 3;
      for (const [c] of EQ_CURS) {
        const r = box.querySelector(`[data-eq-c="${c}"]`); if (!r) continue;
        const val = Math.round(da[c] + (s.v[c] - da[c]) * e);
        r.value = val; r.nextElementSibling.textContent = segno(val);
      }
      if (k < 1 && qui()) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  };
  const manda = async (corpo, ridisegna = true) => {        // mentre trascini un cursore non si ridisegna (il dito non perde il cursore)
    try { const n = await dj.eqImposta(corpo); if (ridisegna) s = n; } catch (e) { toast(`Non riesco: ${e.message}`); }
    if (ridisegna && qui()) disegna();
  };
  const chiedi = async () => {
    testo = (box.querySelector('#eq-testo')?.value || '').trim();
    if (!testo || fase === 'pensa') return;
    fase = 'pensa'; disegna();
    const da = { ...s.v };
    try { risposta = await dj.eqChiedi(testo); } catch (e) { risposta = { niente: true, frase: `Il PC non risponde: ${e.message}` }; }
    if (!qui()) return;
    if (risposta.stato) s = risposta.stato;
    fase = 'fatto'; avanzate = true; disegna();
    if (!risposta.niente) anima(da);
  };
  disegna();
  box.onsubmit = (ev) => { ev.preventDefault(); chiedi(); };
  box.onclick = async (ev) => {
    const b = ev.target.closest('[data-eq-acceso],[data-eq-p],[data-eq-av],[data-eq-annulla],[data-eq-salva],[data-eq-ok],[data-eq-normale],[data-eq-elimina],[data-eq-aiuto]');
    if (!b) return;
    if (b.dataset.eqP) {
      const p = s.pronte.find((x) => x.id === b.dataset.eqP), da = { ...s.v };
      Object.assign(s, { preset: p.id, acceso: true, v: { ...p.v }, volume: p.volume, stereo: p.stereo, ritocchi: p.ritocchi });
      fase = ''; testo = ''; disegna(); anima(da); manda({ preset: p.id }, false);
    } else if ('eqAcceso' in b.dataset) { s.acceso = !s.acceso; disegna(); manda({ acceso: s.acceso }); }
    else if ('eqAv' in b.dataset) { avanzate = !avanzate; sessionStorage.setItem('sp_eq_avanzate', avanzate ? '1' : '0'); disegna(); }
    else if ('eqAnnulla' in b.dataset) {
      const da = { ...s.v }; fase = ''; testo = '';
      Object.assign(s, risposta.prima, { preset: risposta.prima_preset }); disegna(); anima(da);
      await manda({ regolazione: risposta.prima, preset: risposta.prima_preset }); toast('Tornato come prima', 2000);
    } else if ('eqOk' in b.dataset) { fase = ''; testo = ''; disegna(); }
    else if ('eqSalva' in b.dataset) {
      const nome = await askName('Nome della regolazione', testo.slice(0, 24));
      if (!nome) return;
      fase = ''; testo = ''; await manda({ salva: nome.slice(0, 24) }); toast('Salvata', 2000);
    } else if ('eqNormale' in b.dataset) { Object.assign(s, { volume: 0, stereo: 'normale', ritocchi: [], preset: '' }); disegna(); manda({ normale: true }); }
    else if ('eqElimina' in b.dataset) {
      const m = mio(); if (!m) return;
      await manda({ elimina: m.id });
      annullabile(`Eliminata «${m.nome}»`, async () => {        // la rimette com'era, con lo stesso nome
        await manda({ regolazione: m, preset: '' }); await manda({ salva: m.nome });
      });
    } else if ('eqAiuto' in b.dataset) {
      const f = sheet(`<h3>Come funziona</h3><ul class="eq-aiuto-lista"><li>Cambia il suono della cassa del PC.</li>
        <li>Tocca una regolazione pronta.</li><li>Oppure scrivi che suono vuoi: ci pensa Claude.</li>
        <li>Annulla torna come prima. Salva la tiene tra quelle pronte.</li><li>Eco e riverbero non si possono fare.</li></ul>
        <div class="row"><button class="primary" data-x>Ok</button></div>`);
      f.el.querySelector('[data-x]').onclick = f.close;
    }
  };
  box.oninput = (ev) => {
    const r = ev.target.closest('[data-eq-c]'); if (!r) return;
    s.v[r.dataset.eqC] = Number(r.value); s.preset = ''; s.acceso = true;
    r.nextElementSibling.textContent = segno(Number(r.value));
    clearTimeout(timer); timer = setTimeout(() => manda({ v: s.v }, false), 250);   // il suono cambia mentre trascini
  };
  box.onchange = (ev) => { if (ev.target.closest('[data-eq-c]')) { tocco = false; if (fase === 'fatto') fase = ''; disegna(); } };
  let tocco = false;                                        // mentre il dito è su un cursore il DJ non ridisegna
  box.onpointerdown = (ev) => { if (ev.target.closest('[data-eq-c]')) tocco = true; };
  box.onpointerup = box.onpointercancel = () => { tocco = false; };
  return {
    ricarica: async () => {
      if (tocco || fase === 'pensa') return;
      const da = { ...s.v };
      try { s = await dj.eqStato(); } catch { return; }
      if (!qui() || tocco) return;
      if (fase === 'fatto') fase = '';
      disegna(); anima(da);
    },
  };
}

// ---------- Dal PC: il PC lavora da solo con Spotify (brani nuovi, mix di ogni giorno, Chiedi) ----------
const dpI = (d, w = 22) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DP_ICO = {
  pc: dpI('<rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8 20h8M12 16v4"/>', 26),
  chiedi: dpI('<path d="M4 5h16v11H9l-5 4z"/><path d="M9 10.5h.01M12 10.5h.01M15 10.5h.01"/>', 24),
  nota: dpI('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  x: dpI('<path d="M6 6l12 12M18 6L6 18"/>'),
  freccia: dpI('<path d="M5 12h14M13 6l6 6-6 6"/>', 14),
  ok: dpI('<path d="M5 13l4 4L19 7"/>', 34),
};
// chiavi del telefono che servono al PC (le stesse elencate in dj/motore/dalpc.py)
const DP_CHIAVI = ['sp_moods', 'sp_ordina_mio', 'sp_folders', 'sp_ordina_fatte', 'sp_ratings', 'sp_artist_families', 'sp_mood_tags', 'sp_client_id', 'sp_ordina'];
const DP_TESTI = {
  lavori: { giro: 'Faccio il giro', ascolti: 'Segno gli ascolti', applica: 'Metto i brani', annulla: 'Torno indietro', anteprima: 'Preparo il mix', ricerca: 'Cerco brani nuovi', accesso: 'Mi collego a Spotify' },
  aiuto: ['Il PC lavora da solo alle 5 di mattina.', 'Trova i brani nuovi e ti dice dove metterli. Tu tocchi Applica.',
    'La scritta verde è la playlist. Toccala per cambiarla.', 'La X toglie il brano solo da quella playlist. Per le altre può ancora tornare.',
    'I mix accesi si rifanno da soli ogni giorno.', 'Il fumetto in alto serve a chiedere. Scrivi un mix o una ricerca, con parole tue.',
    'Le tue playlist fatte a mano non le tocca mai.'],
  aiuto_suono: ['Cambia il suono della cassa del PC.', 'Il DJ sceglie il suono di ogni canzone. Ci pensa Claude.',
    'La curva mostra 10 zone del suono: a sinistra i bassi profondi, a destra l\'aria.',
    'Dopo 20 secondi il PC ascolta la canzone e la ritocca. Pareggia anche il volume, così tutte suonano forti uguali.',
    'Il compressore rende il suono più compatto e pieno.',
    'Prepara la canzone dopo, prima che parta. Così non aspetti.', 'Una canzone già sentita è subito pronta.',
    'Se muovi tu i cursori, vinci tu fino alla canzone dopo.', 'In «Indicazioni» scrivi le tue regole. Il DJ le segue sempre.',
    'Festa: Claude sceglie i brani e dove tagliarli. Il PC taglia a fine battuta e sfuma piano. Mai tagli netti.',
    'Funziona solo se la musica suona sul PC.'],
};
const dpQuando = (t) => {
  if (!t) return '';
  const d = new Date(t), oggi = new Date(), ieri = new Date(Date.now() - 86_400_000);
  const ora = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === oggi.toDateString() ? `Oggi ${ora}` : d.toDateString() === ieri.toDateString() ? `Ieri ${ora}` : `${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })} ${ora}`;
};
let dpScheda = 'proposte';
const dpMinuti = (ms) => { const x = Math.floor((ms || 0) / 1000); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };

async function showDalPC() {
  btnLogout.hidden = false;
  const here = location.hash;
  app.innerHTML = `<div class="dp-top"><button class="dp-tondo" data-dp-su aria-label="Indietro">${dpI('<path d="M15 5l-7 7 7 7"/>')}</button><h1>Dal PC</h1>
      <button class="dp-tondo dp-chiedi" data-dp-chiedi aria-label="Chiedi al PC" hidden>${DP_ICO.chiedi}</button><button class="dp-tondo" data-dp-aiuto aria-label="Come funziona">?</button></div>
    <div id="dp"><p class="muted center">Chiedo al PC…</p></div>`;
  app.querySelector('[data-dp-su]').onclick = () => { location.hash = ''; };
  app.querySelector('[data-dp-aiuto]').onclick = () => sheet(`<h3>Come funziona</h3>${DP_TESTI[dpScheda === 'suono' ? 'aiuto_suono' : 'aiuto'].map((t) => `<p>${esc(t)}</p>`).join('')}<div class="row"><button class="primary" onclick="this.closest('.sheet-wrap').click()">Ok</button></div>`);
  const box = document.getElementById('dp');
  if (!dj.configured()) { box.innerHTML = '<section class="card"><p>Serve il PC del DJ AI: collegalo nella pagina DJ AI.</p></section>'; return; }
  const qui = () => location.hash === here;
  let s;
  // i mix creati con «Chiedi» entrano nei tuoi mix del telefono (stesso id)
  const prendiMixNuovi = () => {
    const mie = crit.moods(), nuovi = (s.mix_nuovi || []).filter((m) => !mie.some((x) => x.id === m.id));
    if (nuovi.length) localStorage.setItem('sp_moods', JSON.stringify([...mie, ...nuovi]));
    return nuovi.length;
  };
  const manda = () => dj.dalpcTelefono(Object.fromEntries(DP_CHIAVI.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v != null)));
  try { s = await manda(); if (prendiMixNuovi()) s = await manda(); } catch (e) { if (qui()) box.innerHTML = `<section class="card"><p class="error">Il PC non risponde: ${esc(e.message)}</p></section>`; return; }
  if (!qui()) return;
  let giro = 0;
  const segui = () => {   // finché il PC lavora, ogni 3 secondi si guarda a che punto è
    clearTimeout(giro);
    if (!s.fila?.length) return;
    giro = setTimeout(async () => {
      if (!qui()) return;
      if (document.hidden) return segui();
      try { const prima = s.fila.length; s = await dj.dalpcStato(); if (prendiMixNuovi()) s = await manda(); if (!qui()) return; disegna(); if (prima && !s.fila.length) finito(); } catch { /* riprova */ }
      segui();
    }, 3000);
  };
  const finito = () => {
    const u = s.ultimo || {};
    if (u.ok === false) toast(u.codice === 'accesso' ? 'Il PC non è collegato a Spotify' : 'Errore: ' + (u.errore || ''));
    else if (u.lavoro === 'applica') toast(`${u.messi || 0} brani messi`);
    else if (u.lavoro === 'annulla') toast(u.niente ? 'Niente da annullare' : 'Tornato come prima');
    else if (u.lavoro === 'ricerca') toast(u.trovati ? `${u.trovati} proposte nuove` : (u.motivo || 'Nessun brano nuovo'));
    else if (u.lavoro === 'giro') toast(`${u.proposte || 0} proposte · ${u.mix || 0} mix`);
    else if (u.lavoro === 'accesso') toast('PC collegato a Spotify');
    if (u.lavoro === 'anteprima' && chiedi) chiedi.ridisegna();
  };
  const fai = async (corpo) => {
    try { s = await dj.dalpcAzione(corpo); } catch (e) { toast('Il PC non risponde: ' + e.message); return null; }
    if (qui()) { disegna(); segui(); }
    return s;
  };

  const stato = () => {
    if (s.fila?.length) {
      const l = s.lavoro || {}, nome = DP_TESTI.lavori[s.fila[0].lavoro] || 'Lavoro';
      const pc = l.di ? Math.round(100 * l.n / l.di) : 0;
      return `<b>${esc(l.testo || nome)}</b><small>${l.di ? `${l.n} di ${l.di}` : 'un momento…'}</small><div class="dp-barra"><i style="width:${pc}%"></i></div>`;
    }
    const l = s.lavoro || {};
    if (l.errore) return `<b>Errore</b><small>${esc(l.errore)}</small>`;
    return `<b>${esc(dpQuando(s.quando) || 'Mai fatto')}</b><small>${s.ascolti} ascolti segnati</small>`;
  };
  const riga = (p, i) => `<div class="dp-riga" style="animation-delay:${i * 40}ms">
      <div class="dp-cop" style="--h:${hue(p.a)}">${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : DP_ICO.nota}</div>
      <div class="dp-testo"><b>${esc(p.t)}</b><small>${esc(p.a)} · da ${esc(p.da)}</small>
        <button class="dp-chip ${p.mia ? 'mia' : ''}" data-dp-cambia="${esc(p.uri)}">${DP_ICO.freccia}${esc(p.nome)}</button></div>
      <button class="dp-x" data-dp-scarta="${esc(p.uri)}" aria-label="Scarta">${DP_ICO.x}</button></div>`;
  const disegna = () => {
    app.querySelector('[data-dp-chiedi]').hidden = !s.collegato;
    if (!s.collegato) {
      const lav = s.fila?.length;
      box.innerHTML = `<section class="card dp-collega"><div class="dp-pc">${DP_ICO.pc}</div><h2>Collega il PC a Spotify</h2>
        <p>Si fa una volta sola.</p>
        <ol><li>Nella tua app Spotify (developer.spotify.com → Dashboard → la tua app → Edit) aggiungi l'indirizzo:<br><code>${esc(s.ritorno)}</code></li>
          <li>Tocca Collega. Sul PC si apre Spotify: se chiede il permesso, va dato lì.</li></ol>
        ${lav ? '<p class="muted">Aspetto Spotify sul PC…</p>' : '<button class="primary" data-dp-collega>Collega</button>'}
        ${s.lavoro?.errore ? `<p class="error">${esc(s.lavoro.errore)}</p>` : ''}</section><div class="dp-suono-solo"></div>`;
      montaSuono(box.querySelector('.dp-suono-solo'));       // «Suono del PC» funziona anche senza Spotify
      return;
    }
    const n = s.proposte.length;
    let corpo;
    if (dpScheda === 'proposte') corpo = n ? s.proposte.map(riga).join('') : `<div class="dp-vuoto">${DP_ICO.ok}<span>Tutto in ordine</span></div>`;
    else if (dpScheda === 'mix') corpo = (s.feste || []).map((f, i) => `<div class="dp-riga" style="animation-delay:${i * 40}ms">
        <div class="dp-cop" style="--h:${hue(f.nome)}">${DP_ICO.nota}</div>
        <div class="dp-testo"><b>${esc(f.nome)}</b><small>${f.n} brani · ${f.ore} ${f.ore > 1 ? 'ore' : 'ora'}</small></div>
        <button class="dp-mini" data-dp-rifai="${esc(f.id)}">Rifai</button><button class="dp-mini rosso" data-dp-cancella="${esc(f.id)}">Cancella</button></div>`).join('')
      + (s.mix.length || s.feste?.length ? s.mix.map((m, i) => `<div class="dp-riga" style="animation-delay:${i * 40}ms">
        <div class="dp-cop" style="--h:${hue(m.nome)}">${DP_ICO.nota}</div>
        <div class="dp-testo"><b>${esc(m.nome)}</b><small>${m.acceso ? (m.quando ? `${esc(dpQuando(m.quando))} · ${m.brani} brani` : 'Da domani 5:00') : 'Spento'}</small></div>
        <button class="dp-int" role="switch" aria-checked="${m.acceso}" aria-label="Ogni giorno: ${esc(m.nome)}" data-dp-mix="${esc(m.id)}"><i></i></button></div>`).join('')
      : `<div class="dp-vuoto">${DP_ICO.nota}<span>Nessun mix: crealo con il fumetto</span></div>`);
    else if (dpScheda === 'suono') corpo = '';
    else corpo = s.fatto.length ? s.fatto.map((f, i) => `<div class="dp-riga" style="animation-delay:${i * 40}ms">
        <div class="dp-testo"><b>${esc(f.c)}</b><small>${esc(dpQuando(f.q))} · ${esc(f.annullato ? 'annullato' : f.s)}</small></div>
        ${f.annulla && !s.fila?.length ? '<button class="dp-annulla" data-dp-annulla>Annulla</button>' : ''}</div>`).join('')
      : `<div class="dp-vuoto">${DP_ICO.ok}<span>Ancora niente</span></div>`;
    const lista = box.querySelector('.dp-lista'), su = lista?.scrollTop || 0;
    box.innerHTML = `<div class="dp-stato"><div class="dp-pc">${DP_ICO.pc}</div><div class="dp-dove">${stato()}</div>
        ${s.fila?.length ? '' : '<button class="dp-tasto chiaro" data-dp-adesso>Fai adesso</button>'}</div>
      <div class="dp-seg" role="tablist">${[['proposte', 'Proposte'], ['mix', 'Mix'], ['suono', 'Suono'], ['fatto', 'Fatto']].map(([k, t]) => `<button role="tab" data-dp-s="${k}" aria-selected="${dpScheda === k}">${t}${k === 'proposte' && n ? ` <span class="dp-num">${n}</span>` : ''}</button>`).join('')}</div>
      <div class="dp-lista">${corpo}</div>
      ${dpScheda === 'proposte' && n && !s.fila?.length ? `<div class="dp-piede"><button class="dp-tasto" data-dp-applica>Applica ${n}</button></div>` : ''}`;
    if (dpScheda === 'suono') montaSuono(box.querySelector('.dp-lista'));
    if (lista) box.querySelector('.dp-lista').scrollTop = su;
  };

  // ---- scheda «Suono»: «DJ del suono» + «Suono del PC». Resta la stessa anche quando la pagina si ridisegna ----
  let suono = null, djGiro = 0;
  const djTag = (v) => v ? EQ_CURS.map(([k, n]) => `<span>${n} ${v[k] > 0 ? '+' : ''}${v[k]}</span>`).join('') : '';
  const djPensa = (d) => d.errore ? '<span class="dp-dj-avviso">Claude non risponde</span>' : '<span class="dp-dj-pensa"><i></i>Claude ci pensa…</span>';
  const djDisegna = () => {
    const el = suono.el.querySelector('.dp-dj'), d = suono.d;
    el.hidden = !s.collegato || !d;
    if (el.hidden) return;
    const a = d.adesso, b = d.dopo;
    let ora = '';
    if (a) ora = !d.sul_pc ? `<span class="dp-dj-avviso">Suona su «${esc(d.dispositivo || 'altro')}»</span>`
      : a.mio ? '<span class="mia">Scelta tua · fino al brano dopo</span>' : a.pronto ? `<span>${esc(a.perche)}</span>` : djPensa(d);
    if (a?.taglio && d.sul_pc) ora += `<span class="mia">Taglio a ${dpMinuti(a.taglio)} · fine battuta</span>`;
    const nr = (d.regole || []).length;
    el.innerHTML = `<div class="dp-dj-testa"><b>DJ del suono</b>
        <button class="dp-indic" data-dj-festa>Festa</button>
        <button class="dp-indic" data-dj-regole>Indicazioni${nr ? ` <span class="dp-num">${nr}</span>` : ''}</button>
        <button class="dp-int" role="switch" aria-checked="${d.acceso}" aria-label="DJ del suono" data-dj-int><i></i></button></div>
      ${!d.acceso ? '' : !a ? '<p class="dp-dj-vuoto">Niente in riproduzione</p>' : `
      <div class="dp-dj-brano"><div class="dp-cop" style="--h:${hue(a.a)}">${DP_ICO.nota}</div>
        <div class="dp-testo"><span class="dp-dj-quando">Adesso</span><b>${esc(a.t)}</b><small>${esc(a.a)}</small><div class="dp-dj-tag">${ora}</div></div></div>
      <div class="dp-dj-tempo"><span data-dj-pos></span><div class="dp-barra"><i data-dj-bar></i></div><span>${dpMinuti(a.dur)}</span></div>
      ${d.sul_pc ? djCurva(a, d) : ''}
      ${b ? `<div class="dp-dj-sep"></div><div class="dp-dj-brano"><div class="dp-cop" style="--h:${hue(b.a)}">${DP_ICO.nota}</div>
        <div class="dp-testo"><span class="dp-dj-quando">Dopo</span><b>${esc(b.t)}</b><small>${esc(b.a)}</small>
          <div class="dp-dj-tag">${b.pronto ? `<span class="pronta">Pronta</span>${djTag(b.v)}` : djPensa(d)}</div></div></div>` : ''}`}`;
    djTempo();
    djMuovi();
  };
  // ---- curva del DJ: 10 zone, da 32 Hz (bassi profondi) a 16k (aria). Si muove piano fino alla forma nuova ----
  const CURVA_HZ = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
  const CURVA_W = 300, CURVA_H = 84;
  const curvaY = (db) => CURVA_H / 2 - db * (CURVA_H / 2 - 6) / 8, curvaX = (i) => 14 + i * (CURVA_W - 28) / 9;
  const da3 = (v) => [v.bassi, v.bassi, v.bassi * .6, v.bassi * .2, v.voci * .3, v.voci * .8, v.voci, v.voci * .6 + v.acuti * .3, v.acuti, v.acuti];
  const curvaD = (a) => a.map((db, i) => [curvaX(i), curvaY(db)]).reduce((s, p, i, P) => {
    if (!i) return `M${p[0]},${p[1]}`;
    const mx = (P[i - 1][0] + p[0]) / 2;
    return `${s} C${mx},${P[i - 1][1]} ${mx},${p[1]} ${p[0]},${p[1]}`;
  }, '');
  const DJ_STEREO = { largo: 'Stereo largo', stretto: 'Stereo stretto' };
  const djCurva = (a, d) => {
    const meta = a.mio ? da3(d.eq_v || { bassi: 0, voci: 0, acuti: 0 }) : a.bande;
    if (!meta) return '';
    suono.meta = meta;
    if (!suono.curva) suono.curva = meta.slice();
    const c = suono.curva, path = curvaD(c);
    const sotto = a.mio ? '<span>La curva segue i tuoi cursori</span>'
      : a.ascolta ? '<span class="dp-onda"><i></i><i></i><i></i><i></i></span><span>Il PC ascolta…</span>'
      : a.orecchio ? `<span class="ok">${esc(a.orecchio)}</span>`
      : `<span>Scelta da Claude · il PC ascolta dopo ${d.orecchio_da || 20} s</span>`;
    const tag = a.mio ? '' : [a.vol ? `Volume ${a.vol > 0 ? '+' : ''}${a.vol}` : 'Volume pari', DJ_STEREO[a.stereo],
      a.comp && a.comp !== 'no' ? `Compressore ${a.comp}` : 'Niente compressore'].filter(Boolean).map((t) => `<span>${t}</span>`).join('');
    return `<div class="dp-curva" aria-label="Curva del suono"><svg viewBox="0 0 ${CURVA_W} ${CURVA_H}">
        <line class="zero" x1="6" x2="${CURVA_W - 6}" y1="${CURVA_H / 2}" y2="${CURVA_H / 2}"/>
        <path class="area" data-c-area d="${path} L${curvaX(9)},${CURVA_H / 2} L${curvaX(0)},${CURVA_H / 2} Z"/>
        <path class="linea" data-c-linea d="${path}"/>
        ${c.map((v, i) => `<circle class="pt" data-c-p="${i}" cx="${curvaX(i)}" cy="${curvaY(v)}" r="3.5"/>`).join('')}</svg>
      <div class="dp-curva-hz">${CURVA_HZ.map((h) => `<span>${h}</span>`).join('')}</div>
      <div class="dp-curva-sotto">${sotto}</div></div>
      ${tag ? `<div class="dp-dj-tag">${tag}</div>` : ''}`;
  };
  const djMuovi = () => {
    if (!suono?.meta || !suono.curva || suono.curvaGira) return;
    if (suono.meta.every((v, i) => Math.abs(v - suono.curva[i]) < .01)) return;
    const da = suono.curva.slice(), t0 = performance.now();
    suono.curvaGira = true;
    const passo = (t) => {
      const k = Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3, meta = suono.meta;
      suono.curva = da.map((x, i) => x + (meta[i] - x) * e);
      const el = suono.el, l = el.querySelector('[data-c-linea]');
      if (l) {
        const p = curvaD(suono.curva);
        l.setAttribute('d', p);
        el.querySelector('[data-c-area]').setAttribute('d', `${p} L${curvaX(9)},${CURVA_H / 2} L${curvaX(0)},${CURVA_H / 2} Z`);
        suono.curva.forEach((v, i) => el.querySelector(`[data-c-p="${i}"]`)?.setAttribute('cy', curvaY(v)));
      }
      if (k < 1) requestAnimationFrame(passo);
      else { suono.curvaGira = false; djMuovi(); }
    };
    requestAnimationFrame(passo);
  };
  const djTempo = () => {        // la barra avanza da sola tra una domanda al PC e l'altra
    const a = suono?.d?.adesso, bar = suono?.el.querySelector('[data-dj-bar]');
    if (!a || !bar) return;
    const pos = Math.min(a.dur, a.pos + (a.suona ? Date.now() - suono.preso : 0));
    bar.style.width = `${a.dur ? (100 * pos) / a.dur : 0}%`;
    suono.el.querySelector('[data-dj-pos]').textContent = dpMinuti(pos);
  };
  const djChiedi = async () => {
    clearTimeout(djGiro);
    if (!qui() || !suono?.el.isConnected || !s.collegato) return;
    if (!document.hidden) {
      try {
        const d = await dj.dalpcSuono();
        if (!qui()) return;
        const cambiato = suono.d && d.applicato !== suono.d.applicato;
        suono.d = d; suono.preso = Date.now(); djDisegna();
        if (cambiato) suono.eq?.ricarica();                   // il DJ ha cambiato il suono: i cursori scorrono
      } catch { /* riprova */ }
    }
    djGiro = setTimeout(djChiedi, 2000);
  };
  // «Indicazioni»: regole fisse scritte dal proprietario; cambiarle rifà le canzoni già regolate
  const djRegole = () => {
    const sh = sheet('<div id="dp-rg"></div>'), el = sh.el.querySelector('#dp-rg');
    const ridisegna = () => {
      const r = suono.d?.regole || [];
      el.innerHTML = `<div class="dp-sh-testa"><h3>Indicazioni</h3><button class="dp-tondo" data-x aria-label="Chiudi">${DP_ICO.x}</button></div>
        <div class="dp-regole">${r.length ? r.map((x, i) => `<div class="dp-regola"><span>${esc(x)}</span><button class="dp-x" data-togli="${i}" aria-label="Togli">${DP_ICO.x}</button></div>`).join('')
          : '<p class="muted">Nessuna indicazione</p>'}</div>
        <textarea class="dp-campo dp-campo-basso" maxlength="150" placeholder="Es. la sera più morbido"></textarea>
        <div class="row"><button class="primary" data-aggiungi>Aggiungi</button></div>`;
    };
    const manda = async (corpo, msg) => {
      try { suono.d = await dj.dalpcSuonoImposta(corpo); suono.preso = Date.now(); } catch (e) { toast('Il PC non risponde: ' + e.message); return; }
      ridisegna(); djDisegna(); toast(msg, 2000);
    };
    el.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-x')) return sh.close();
      if (b.dataset.togli) return manda({ togli: Number(b.dataset.togli) }, 'Tolta: rifaccio');
      if (b.hasAttribute('data-aggiungi')) {
        const c = el.querySelector('textarea'), v = c.value.trim();
        if (!v) return c.focus();
        manda({ regola: v }, 'Aggiunta: rifaccio');
      }
    };
    ridisegna();
  };
  // «Festa»: Claude sceglie brani e ordine da tutto Spotify, e dove tagliare; il PC la fa partire
  const djFesta = () => {
    let stile = '', ore = 3, f = null, giro = 0, aperto = true;
    const sh = sheet('<div id="dp-fe"></div>'), el = sh.el.querySelector('#dp-fe');
    const chiudi = () => { aperto = false; clearTimeout(giro); sh.close(); };
    sh.el.parentElement.addEventListener('click', (ev) => { if (ev.target === sh.el.parentElement) { aperto = false; clearTimeout(giro); } });
    const testa = (t) => `<div class="dp-sh-testa"><h3>${esc(t)}</h3><button class="dp-tondo" data-x aria-label="Chiudi">${DP_ICO.x}</button></div>`;
    const ridisegna = () => {
      const fase = f?.fase || '', b = f?.bozza;
      if (fase === 'pensa' || fase === 'cerca' || fase === 'parte') {
        el.innerHTML = testa('Festa') + `<div class="dp-pensa"><i></i>${fase === 'pensa' ? 'Claude sceglie i brani…' : fase === 'cerca' ? 'Cerco i brani su Spotify…' : 'La faccio partire…'}</div>`;
      } else if (fase === 'pronta' && b) {
        el.innerHTML = testa(b.nome) + `<div class="dp-risposta"><b>${b.brani.length} brani · ${b.ore} h</b><small>${esc(b.stile)}${b.persi?.length ? ` · ${b.persi.length} non trovati` : ''}</small></div>
          <div class="dp-festa-lista">${b.brani.map((x, i) => `<div class="dp-festa-riga"><span class="n">${i + 1}</span><span class="tt">${esc(x.t)}<small>${esc(x.a)} · sfuma ${x.sfuma} s</small></span>
            ${x.taglio ? `<button class="dp-taglio" data-taglio="${i}" aria-label="Togli il taglio">Taglio ${dpMinuti(x.taglio)} ${dpI('<path d="M6 6l12 12M18 6L6 18"/>', 14)}</button>` : ''}</div>`).join('')}</div>
          ${f.errore ? `<p class="error">${esc(f.errore)}</p>` : ''}
          <div class="row"><button class="ghost" data-cambia>Cambia</button><button class="primary" data-parti>Fai partire</button></div>`;
      } else {
        el.innerHTML = testa('Festa') + `<textarea class="dp-campo dp-campo-basso" maxlength="200" placeholder="Es. festa disco anni 80">${esc(stile)}</textarea>
          <div class="dp-durate">${[1, 2, 3, 4].map((h) => `<button data-ore="${h}" aria-pressed="${ore === h}">${h} h</button>`).join('')}</div>
          ${f?.errore ? `<p class="error">${esc(f.errore)}</p>` : ''}
          <div class="row"><button class="primary" data-prepara>Prepara</button></div>`;
      }
    };
    const segui = async () => {
      clearTimeout(giro);
      if (!aperto || !qui()) return;
      try { f = await dj.dalpcFesta(); } catch { /* riprova */ }
      if (!aperto) return;
      ridisegna();
      if (['pensa', 'cerca', 'parte'].includes(f?.fase)) giro = setTimeout(segui, 2000);
    };
    const fai = async (corpo) => {
      try { f = await dj.dalpcFestaAzione(corpo); } catch (e) { toast('Il PC non risponde: ' + e.message); return null; }
      return f;
    };
    el.onclick = async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-x')) return chiudi();
      if (b.dataset.ore) { stile = el.querySelector('textarea').value; ore = Number(b.dataset.ore); return ridisegna(); }
      if (b.hasAttribute('data-prepara')) {
        stile = el.querySelector('textarea').value.trim();
        if (!stile) return el.querySelector('textarea').focus();
        if (await fai({ op: 'prepara', stile, ore })) { if (f.errore && !f.fase) return ridisegna(); segui(); }
        return;
      }
      if (b.dataset.taglio) { if (await fai({ op: 'togli_taglio', i: Number(b.dataset.taglio) })) { ridisegna(); toast('Niente taglio', 1500); } return; }
      if (b.hasAttribute('data-cambia')) { stile = f?.bozza?.stile || stile; ore = f?.bozza?.ore || ore; if (await fai({ op: 'lascia' })) ridisegna(); return; }
      if (b.hasAttribute('data-parti')) {
        if (!(await fai({ op: 'parti' }))) return;
        ridisegna();
        // aspetta che parta: poi chiude, aggiorna la scheda Mix e avvisa
        const aspetta = async () => {
          try { f = await dj.dalpcFesta(); } catch { /* riprova */ }
          if (!aperto) return;
          if (f.fase === 'parte') { giro = setTimeout(aspetta, 1500); return; }
          if (f.errore) return ridisegna();
          s.feste = f.feste; chiudi(); disegna(); toast('Festa partita sul PC', 2500);
        };
        giro = setTimeout(aspetta, 1500);
      }
    };
    el.innerHTML = testa('Festa') + '<div class="dp-pensa"><i></i>Chiedo al PC…</div>';
    segui();
  };
  const montaSuono = (slot) => {
    if (!suono) {
      const el = document.createElement('div');
      el.className = 'dp-suono';
      el.innerHTML = '<section class="dp-dj" hidden></section><section class="card" id="eq"></section>';
      suono = { el, eq: null, d: null, preso: 0 };
      eqPannello(el.querySelector('#eq'), qui).then((p) => { if (suono) suono.eq = p; });
      el.addEventListener('click', async (ev) => {
        if (ev.target.closest('[data-dj-regole]')) { djRegole(); return; }
        if (ev.target.closest('[data-dj-festa]')) { djFesta(); return; }
        if (!ev.target.closest('[data-dj-int]')) return;
        const acceso = !suono.d?.acceso;
        try { suono.d = await dj.dalpcSuonoImposta({ acceso }); suono.preso = Date.now(); djDisegna(); toast(acceso ? 'DJ acceso' : 'DJ spento', 2000); }
        catch (e) { toast('Il PC non risponde: ' + e.message); }
      });
      const t = setInterval(() => { if (!qui()) clearInterval(t); else if (suono.el.isConnected && !document.hidden) djTempo(); }, 500);
    }
    slot.replaceChildren(suono.el);
    if (suono.d) djDisegna();
    djChiedi();
  };

  box.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.dpS) { dpScheda = b.dataset.dpS; disegna(); return; }
    if (b.hasAttribute('data-dp-collega')) { fai({ op: 'accesso' }); return; }
    if (b.hasAttribute('data-dp-adesso')) { fai({ op: 'adesso' }); return; }
    if (b.hasAttribute('data-dp-applica')) { fai({ op: 'applica' }); return; }
    if (b.hasAttribute('data-dp-annulla')) { fai({ op: 'annulla' }); return; }
    if (b.dataset.dpScarta) {
      const p = s.proposte.find((x) => x.uri === b.dataset.dpScarta);
      b.closest('.dp-riga').classList.add('via');
      setTimeout(async () => {
        if (!(await fai({ op: 'scarta', uri: p.uri, id: p.id }))) return;
        annullabile(`Mai più in ${p.nome}`, () => fai({ op: 'riprendi', uri: p.uri, id: p.id }));
      }, 250);
      return;
    }
    if (b.dataset.dpCambia) {
      const p = s.proposte.find((x) => x.uri === b.dataset.dpCambia);
      const scelte = [...s.playlist, { id: 'cuore', nome: 'Brani che ti piacciono' }];
      const sh = sheet(`<h3>${esc(p.t)}</h3><div class="dp-scelte">${scelte.map((x) => `<button class="dp-scelta" data-id="${esc(x.id)}">${esc(x.nome)}${x.id === p.id ? '<small>adesso</small>' : ''}</button>`).join('')}</div>`);
      sh.el.onclick = async (ev) => {
        const c = ev.target.closest('[data-id]');
        if (!c) return;
        sh.close();
        const x = scelte.find((y) => y.id === c.dataset.id);
        if (await fai({ op: 'cambia', uri: p.uri, id: x.id, nome: x.nome })) toast('Scelta tua', 2000);
      };
      return;
    }
    if (b.dataset.dpRifai) {
      try { await dj.dalpcFestaAzione({ op: 'rifai', id: b.dataset.dpRifai }); } catch (e) { toast('Il PC non risponde: ' + e.message); return; }
      djFesta(); return;
    }
    if (b.dataset.dpCancella) {
      const f = s.feste.find((x) => x.id === b.dataset.dpCancella);
      const sh = sheet(`<h3>Cancellare?</h3><p>«${esc(f.nome)}» si toglie da Spotify. Non si può riavere.</p>
        <div class="row"><button class="ghost" data-no>No</button><button class="primary dp-rosso" data-si>Cancella</button></div>`);
      sh.el.querySelector('[data-no]').onclick = sh.close;
      sh.el.querySelector('[data-si]').onclick = async () => {
        sh.close();
        let r;
        try { r = await dj.dalpcFestaAzione({ op: 'cancella', id: f.id }); } catch (e) { toast('Il PC non risponde: ' + e.message); return; }
        if (r.errore) { toast(r.errore); return; }
        s.feste = r.feste; disegna(); toast('Cancellata', 2000);
      };
      return;
    }
    if (b.dataset.dpMix) {
      const m = s.mix.find((x) => x.id === b.dataset.dpMix);
      if (await fai({ op: 'ogni_giorno', mix: m.id, acceso: !m.acceso })) toast(m.acceso ? 'Spento' : 'Ogni giorno', 2000);
    }
  };

  // «Chiedi»: un mix o una ricerca scritti a parole (Claude sul PC legge solo la frase)
  let chiedi = null;
  app.querySelector('[data-dp-chiedi]').onclick = () => {
    let fase = 'scrivi', testo = s.risposta?.testo || '';
    const sh = sheet('<div id="dp-ch"></div>');
    const el = sh.el.querySelector('#dp-ch');
    const chiudi = () => { chiedi = null; sh.close(); };
    sh.el.parentElement.addEventListener('click', (ev) => { if (ev.target === sh.el.parentElement) chiedi = null; });
    const r = () => s.risposta || {};
    const ridisegna = () => {
      if (fase === 'pensa' && r().tipo === 'mix' && !r().attesa) fase = 'mix';
      const x = r();
      el.innerHTML = `<div class="dp-sh-testa"><h3>Chiedi al PC</h3><button class="dp-tondo" data-x aria-label="Chiudi">${DP_ICO.x}</button></div>
        ${fase === 'scrivi' ? `<textarea class="dp-campo" maxlength="300" placeholder="Es. rap italiano veloce per correre">${esc(testo)}</textarea>
          <div class="row"><button class="primary" data-invia>Chiedi</button></div>`
        : fase === 'pensa' ? '<div class="dp-pensa"><i></i>Ci penso…</div>'
        : fase === 'mix' ? `<div class="dp-risposta"><b>${esc(x.nome)}</b><small>Mix · ${x.n} brani</small><p>${esc(x.frase)}</p>
            ${x.n ? `<ol>${(x.primi || []).map((t) => `<li>${esc(t.t)} · ${esc(t.a)}</li>`).join('')}</ol>` : '<p class="error">Nessun brano corrisponde.</p>'}</div>
          <div class="row"><button class="ghost" data-cambia>Cambia</button>${x.n ? '<button class="primary" data-crea>Crea</button>' : ''}</div>`
        : fase === 'ricerca' ? `<div class="dp-risposta"><b>${esc(x.nome)}</b><small>Ricerca · li metto nelle Proposte</small><p>${esc(x.frase)}</p></div>
          <div class="row"><button class="ghost" data-cambia>Cambia</button><button class="primary" data-cerca>Cerca</button></div>`
        : `<div class="dp-risposta"><p>${esc(x.niente || '')}</p></div><div class="row"><button class="ghost" data-cambia>Cambia</button></div>`}`;
      el.querySelector('textarea')?.focus();
    };
    chiedi = { ridisegna };
    el.onclick = async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-x')) return chiudi();
      if (b.hasAttribute('data-cambia')) { fase = 'scrivi'; return ridisegna(); }
      if (b.hasAttribute('data-invia')) {
        testo = el.querySelector('textarea').value.trim();
        if (!testo) return el.querySelector('textarea').focus();
        fase = 'pensa'; ridisegna();
        const res = await fai({ op: 'chiedi', testo });
        if (!res || !chiedi) return;
        if (res.errore) { fase = 'scrivi'; ridisegna(); return toast(res.errore); }
        if (res.niente) { s.risposta = { niente: res.niente }; fase = 'niente'; }
        else if (res.risposta?.tipo === 'ricerca') fase = 'ricerca';
        return ridisegna();
      }
      if (b.hasAttribute('data-crea')) {
        const res = await fai({ op: 'crea' });
        if (!res?.creato) return toast(res?.errore || 'Non riuscito');
        prendiMixNuovi(); manda().catch(() => {});
        chiudi(); dpScheda = 'mix'; disegna(); toast('Mix creato', 2000);
      }
      if (b.hasAttribute('data-cerca')) {
        const res = await fai({ op: 'cerca' });
        if (!res || res.errore) return toast(res?.errore || 'Non riuscito');
        chiudi(); dpScheda = 'proposte'; disegna(); toast('Cerco: ci vuole qualche minuto', 2500);
      }
    };
    ridisegna();
  };

  disegna();
  segui();
}

function route() {
  const h = location.hash;
  app.classList.remove('enter');
  void app.offsetWidth; // riavvia l'animazione
  app.classList.add('enter');
  let m;
  if ((m = h.match(/^#\/playlist\/(\w+)/))) showPlaylist(m[1]);
  else if ((m = h.match(/^#\/cartella\/(\w+)/))) showFolder(m[1]);
  else if ((m = h.match(/^#\/casuale\/cartella\/(\w+)$/))) showCriteria(null, `folder:${m[1]}`);
  else if ((m = h.match(/^#\/casuale(?:\/(\w+))?$/))) showCriteria(m[1]);
  else if (h === '#/catalogo') showCatalog();
  else if (h === '#/remix') showRemix();
  else if (h === '#/eq') { dpScheda = 'suono'; location.replace('#/dalpc'); }   // «Suono del PC» ora sta in «Dal PC»
  else if (h === '#/dalpc') showDalPC();
  else if (h === '#/spesa') showSpesa();
  else if ((m = h.match(/^#\/scopri\/(.+)$/))) showScopri(decodeURIComponent(m[1]));
  else if ((m = h.match(/^#\/ordina(?:\/(.*))?$/))) showOrdina(m[1] ? m[1].split('/').map(decodeURIComponent) : []);
  else if ((m = h.match(/^#\/studio\/([\w]+)$/))) showStudio(m[1]);
  else showHome();
}

async function showConnected() {
  await loadAccount();
  window.onhashchange = route;
  route();
}

// ---------- Avvio ----------
async function start() {
  const redirectError = await auth.handleRedirect();
  if (!auth.getClientId()) return showSetup(redirectError);
  if (!auth.isLoggedIn()) return showLogin(redirectError);
  try {
    await showConnected();
  } catch (e) {
    if (!auth.isLoggedIn()) return showLogin('Il collegamento è scaduto, collegati di nuovo.');
    app.innerHTML = `<section class="card"><p class="error">Errore: ${esc(e.message)}</p><button id="btn-retry" class="primary">Riprova</button></section>`;
    document.getElementById('btn-retry').onclick = start;
  }
}

start();

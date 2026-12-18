// DJ AI: collegamento tra l'app e il PC di casa.
// - Col PC acceso: si parla direttamente col PC tramite Tailscale (indirizzo e chiave stanno nella cartella privata GitHub).
// - Col PC spento: la richiesta va nella cartella privata GitHub Alfa40/dj-coda e il PC la prende appena si accende.
// - I remix scaricati restano sul telefono (IndexedDB) e si ascoltano anche col PC spento.

const REPO = 'Alfa40/dj-coda';
const K = { token: 'sp_dj_token', cfg: 'sp_dj_cfg', brani: 'sp_dj_brani', preset: 'sp_dj_preset', remix: 'sp_dj_remix', attesa: 'sp_dj_attesa', tolti: 'sp_dj_tolti' };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const PRESET_BASE = [
  ['sporca', 'Sporca', 'edit'], ['edit-dj', 'Edit per DJ', 'edit'], ['remix-drill', 'Remix drill', 'remix'],
  ['remix-trap', 'Remix trap', 'remix'], ['remix-afrohouse', 'Remix afro house', 'remix'], ['remix-reggaeton', 'Remix reggaeton', 'remix'],
  ['remix-jerseyclub', 'Remix jersey club', 'remix'], ['remix-techno', 'Remix techno', 'remix'], ['remix-house', 'Remix house', 'remix'],
  ['mashup', 'Mashup', 'mashup'], ['sped-up', 'Sped up', 'velocita'], ['slowed-reverb', 'Slowed + reverb', 'velocita'], ['bassi', 'Bassi pesanti', 'velocita'],
].map(([id, nome, tipo]) => ({ id, nome, tipo, descrizione: '' }));

export const token = () => localStorage.getItem(K.token) || '';
export const configured = () => !!token() && !!read(K.cfg, null);
export const cached = {
  brani: () => read(K.brani, []),
  preset: () => read(K.preset, null) || PRESET_BASE,
  remix: () => { const via = new Set(read(K.tolti, [])); return read(K.remix, []).filter((v) => !via.has(v.id)); },
  attesa: () => read(K.attesa, []),
};

// ---------- GitHub (cartella privata) ----------
async function gh(path, opts = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  if (!res.ok) {
    const msg = res.status === 401 ? 'la chiave GitHub non è valida o è scaduta'
      : res.status === 404 ? 'la chiave GitHub non vede la cartella dj-coda (controlla i permessi)'
        : `GitHub risponde ${res.status}`;
    throw new Error(msg);
  }
  return res.json();
}
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

// Salva la chiave GitHub e legge da lì indirizzo del PC e chiave del servizio.
export async function setToken(t) {
  localStorage.setItem(K.token, t.trim());
  try {
    const f = await gh('contents/config.json');
    write(K.cfg, JSON.parse(unb64(f.content)));
  } catch (e) {
    localStorage.removeItem(K.token);
    throw e;
  }
}
export function forget() { Object.values(K).forEach((k) => localStorage.removeItem(k)); }

// ---------- PC (tramite Tailscale) ----------
async function pc(path, { method = 'GET', body, timeout = 6000, raw = false } = {}) {
  const cfg = read(K.cfg, null);
  if (!cfg) throw new Error('DJ AI non configurato');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(cfg.pc + path, {
      method, signal: ctl.signal,
      headers: { 'X-Chiave': cfg.chiave, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`Il PC risponde ${res.status}`);
    return raw ? res : res.json();
  } finally { clearTimeout(t); }
}

// Il PC è acceso? Se sì aggiorna anche brani, preset, remix e stato delle richieste.
export async function refresh() {
  try {
    await pc('/api/stato', { timeout: 4000 });
  } catch { return false; }
  const [brani, preset, remix, richieste] = await Promise.all([pc('/api/brani'), pc('/api/preset'), pc('/api/remix'), pc('/api/richieste')]);
  write(K.brani, brani);
  write(K.preset, preset);
  write(K.remix, remix);
  // remix tolti dal telefono mentre il PC era spento: si tolgono adesso anche dal PC
  const via = read(K.tolti, []);
  if (via.length) {
    const ci = new Set(remix.map((v) => v.id));
    for (const id of via.filter((x) => ci.has(x))) await pc(`/api/remix/${encodeURIComponent(id)}/togli`, { method: 'POST', body: {} }).catch(() => {});
    write(K.tolti, via.filter((x) => ci.has(x)));
  }
  const stato = new Map(richieste.map((r) => [r.id, r]));
  write(K.attesa, cached.attesa().map((a) => (stato.has(a.id) ? { ...a, ...pick(stato.get(a.id)) } : a)));
  return true;
}
const pick = (r) => ({ stato: r.stato, messaggio: r.messaggio || '', remix: r.remix || null });

// Manda una richiesta: al PC se è acceso, altrimenti nella cartella GitHub.
export async function send(req, online) {
  const r = { ...req, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), creata: new Date().toISOString() };
  let via = 'pc';
  if (online) {
    try { await pc('/api/richiesta', { method: 'POST', body: r }); } catch { via = 'github'; }
  } else via = 'github';
  if (via === 'github') {
    await gh(`contents/richieste/${r.id}.json`, { method: 'PUT', body: JSON.stringify({ message: 'Richiesta dal telefono', content: b64(JSON.stringify(r)) }) });
  }
  const a = { ...r, stato: via === 'pc' ? 'in coda' : 'in attesa del PC', via };
  write(K.attesa, [a, ...cached.attesa()].slice(0, 60));
  return a;
}
export function dismiss(id) { write(K.attesa, cached.attesa().filter((a) => a.id !== id)); }

// ---------- Audio salvato sul telefono ----------
let dbp = null;
const db = () => (dbp ??= new Promise((ok, ko) => {
  const r = indexedDB.open('dj-ai', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('audio');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
}));
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((ok, ko) => {
    const t = d.transaction('audio', mode);
    const req = fn(t.objectStore('audio'));
    t.oncomplete = () => ok(req?.result);
    t.onerror = () => ko(t.error);
  });
};
export const savedFiles = async () => new Set(await tx('readonly', (s) => s.getAllKeys()));
export async function audioUrl(file) {
  let blob = await tx('readonly', (s) => s.get(file));
  if (!blob) {
    const res = await pc(`/api/audio/${file}`, { raw: true, timeout: 120000 });
    blob = await res.blob();
    await tx('readwrite', (s) => s.put(blob, file));
  }
  return URL.createObjectURL(blob);
}
export const removeAudio = (file) => tx('readwrite', (s) => s.delete(file));
// toglie un remix: subito dal telefono (anche la copia salvata), dal PC appena risponde (lì va nel cestino)
export async function togliRemix(v) {
  write(K.tolti, [...new Set([...read(K.tolti, []), v.id])]);
  removeAudio(v.file).catch(() => {});
  try { await pc(`/api/remix/${encodeURIComponent(v.id)}/togli`, { method: 'POST', body: {} }); write(K.remix, read(K.remix, []).filter((x) => x.id !== v.id)); write(K.tolti, read(K.tolti, []).filter((x) => x !== v.id)); return true; } catch { return false; }
}

// Indirizzo per ascoltare un brano della libreria del PC (versione leggera). La chiave va nell'indirizzo
// perché il lettore audio del telefono non può mandarla in altro modo; il PC si raggiunge solo da Tailscale.
export function anteprimaUrl(id) {
  const cfg = read(K.cfg, null);
  return cfg ? `${cfg.pc}/api/anteprima/${encodeURIComponent(id)}.m4a?k=${encodeURIComponent(cfg.chiave)}` : '';
}

// Cambia il genere di un brano della libreria (lo ricorda il PC).
export async function setGenere(id, genere) {
  await pc(`/api/brano/${encodeURIComponent(id)}/genere`, { method: 'POST', body: { genere } });
  write(K.brani, cached.brani().map((b) => (b.id === id ? { ...b, genere } : b)));
}

// ---------- Studio ----------
export const dettagliBrano = (id) => pc(`/api/brano/${encodeURIComponent(id)}/dettagli`, { timeout: 30000 });
export function parteUrl(brano, parte) {
  const cfg = read(K.cfg, null);
  return cfg ? `${cfg.pc}/api/parte/${encodeURIComponent(brano)}/${parte}.m4a?k=${encodeURIComponent(cfg.chiave)}` : '';
}
export const caricaProgetto = (id) => pc(`/api/progetto/${encodeURIComponent(id)}`, { timeout: 15000 });
export const claudeProgetto = (progetto, nota) => pc('/api/progetto/claude', { method: 'POST', body: { progetto, nota }, timeout: 240000 });
export const versione = (remixId) => pc(`/api/versione/${encodeURIComponent(remixId)}`, { timeout: 15000 });
export async function presetDaProgetto(progetto, nome) {
  const r = await pc('/api/preset/da-progetto', { method: 'POST', body: { progetto, nome } });
  await refresh().catch(() => {});
  return r;
}
export async function togliPreset(id) {
  await pc(`/api/preset/${encodeURIComponent(id)}/togli`, { method: 'POST', body: {} });
  await refresh().catch(() => {});
}
export const analisiPezzo = (brano, parte, da, a) => pc(`/api/brano/${encodeURIComponent(brano)}/pezzo?parte=${parte}&da=${da.toFixed(2)}&a=${a.toFixed(2)}`, { timeout: 60000 });

// ---------- Ordina la musica ----------
// Manda al PC i brani da ascoltare (solo uri, titolo, artista principale e durata) e legge a che punto è.
export async function ordinaInvia(pool) {
  const brani = pool.map((t) => ({ uri: t.uri, t: t.name, a: t.artists[0]?.name || '', aa: t.artists.map((a) => a.name), ms: t.ms || 0 }));
  let r = null;
  for (let i = 0; i < brani.length; i += 400) r = await pc('/api/ordina', { method: 'POST', body: { brani: brani.slice(i, i + 400) }, timeout: 20000 });
  return r;
}
export const ordinaStato = () => pc('/api/ordina', { timeout: 20000 });

// ---------- Scopri musica nuova ----------
export const scopriAvvia = (seme) => pc('/api/scopri', { method: 'POST', body: seme, timeout: 15000 });
export const eqStato = () => pc('/api/eq', { timeout: 15000 });
export const eqImposta = (corpo) => pc('/api/eq', { method: 'POST', body: corpo, timeout: 15000 });
// ---------- Dal PC ----------
export const dalpcStato = () => pc('/api/dalpc', { timeout: 15000 });
export const dalpcAzione = (corpo) => pc('/api/dalpc', { method: 'POST', body: corpo, timeout: corpo.op === 'chiedi' ? 150000 : 20000 });
export const dalpcSuono = () => pc('/api/dalpc/suono', { timeout: 10000 });
export const dalpcSuonoImposta = (corpo) => pc('/api/dalpc/suono', { method: 'POST', body: corpo, timeout: 15000 });
export const dalpcFesta = () => pc('/api/dalpc/festa', { timeout: 10000 });
export const dalpcFestaAzione = (corpo) => pc('/api/dalpc/festa', { method: 'POST', body: corpo, timeout: 20000 });
export const dalpcTelefono = (chiavi) => pc('/api/dalpc/telefono', { method: 'POST', body: { chiavi }, timeout: 20000 });
export const eqChiedi = (testo) => pc('/api/eq/chiedi', { method: 'POST', body: { testo }, timeout: 150000 });
export const scopriElenco = () => pc('/api/scopri', { timeout: 15000 });
export const scopriStato = (id) => pc(`/api/scopri/${encodeURIComponent(id)}`, { timeout: 15000 });

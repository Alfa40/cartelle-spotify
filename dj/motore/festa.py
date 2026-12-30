"""«Festa» del DJ del suono (decisione del 18/12/2026 nel CLAUDE.md del progetto).

- Il proprietario scrive lo stile (es. «festa disco anni 80») e la durata (1-4 ore).
- Claude sceglie brani di tutto Spotify, l'ordine e, per ogni brano, dove tagliarlo (o niente) e quanto sfumare
  (scelta del proprietario, sapendo che va contro i Termini Spotify). Claude scrive solo titoli e artisti:
  il PC cerca ogni brano su Spotify.
- «Fai partire»: il PC crea la playlist «Festa · …» (o rifà quella di prima) e la fa partire sul PC.
- Le feste restano in dati/dalpc/feste.json: le vede la scheda Mix (Rifai, Cancella) e il DJ del suono le usa
  per sapere dove tagliare (dj_suono.py).
"""
import json
import re
import subprocess
import threading
import time
import urllib.parse

from . import dalpc, dj_suono

BOZZA = dalpc.CART / "festa_bozza.json"      # la festa preparata, prima di «Fai partire»
FESTE = dalpc.CART / "feste.json"            # le feste fatte partire
MIN_PER_ORA = 17                             # brani per ora (durata media ~3,5 minuti)
SFUMA_MIN, SFUMA_MAX = 3, 10                 # secondi di sfumatura che può scegliere Claude
DESCRIZIONE = "Fatta da Cartelle Spotify · festa"

ISTRUZIONI = """Sei un DJ. Prepara la scaletta di una festa per la richiesta qui sotto.
Scegli brani veri, che esistono su Spotify, adatti allo stile. Non mettere lo stesso artista due volte di fila.
Ordine da DJ: inizio pi\u00f9 tranquillo, l'energia sale, un picco, un finale.
Per ogni brano:
- "taglio": "m:ss" dall'inizio, il punto in cui conviene passare al brano dopo (fine di un ritornello o di una
  frase musicale), quando il finale \u00e8 lungo, lento o ripetitivo; altrimenti null (finisce da solo).
- "sfuma": secondi della sfumatura nel passaggio, da 3 a 10 (corta per rap e pezzi secchi, lunga per disco e house).
Rispondi SOLO con un oggetto JSON, senza altro testo:
{"nome": "2-4 parole per la playlist", "brani": [{"titolo": "...", "artista": "...", "taglio": "2:47", "sfuma": 6}]}
"""

_blocco = threading.Lock()
_stato = {"fase": "", "errore": "", "quando": 0.0}       # fase: '' | 'pensa' | 'cerca' | 'pronta' | 'errore' | 'parte'
_tagli_cache = {"mtime": 0.0, "dati": {}}


def _leggi(f, d):
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return d


def _scrivi(f, v) -> None:
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def _ms(x) -> int | None:
    m = re.match(r"^\s*(\d+):(\d{1,2})\s*$", str(x or ""))
    return (int(m.group(1)) * 60 + int(m.group(2))) * 1000 if m else None


def _somiglia(y: dict, titolo: str, artista: str) -> int:
    """Punteggio per scegliere tra i risultati di Spotify: titolo e artista giusti, niente remix se non chiesti."""
    n, tl = (y.get("name") or "").lower(), titolo.lower()
    artisti = " ".join(x.get("name", "") for x in y.get("artists", [])).lower()
    p = 4 if n == tl else 2 if n.startswith(tl) else 0
    p += 3 if artista.lower().split(",")[0].strip() in artisti else 0
    if re.search(r"remix|\bmix\b|live|karaoke|instrumental|sped up|slowed", n) and not re.search(r"remix|mix|live", tl):
        p -= 3
    return p


def _tok() -> str:
    t = dj_suono._token()
    if not t:
        raise RuntimeError("Il PC non è collegato a Spotify")
    return t


# ---------- prepara: Claude sceglie, il PC cerca su Spotify ----------
def _prepara(stile: str, ore: int, rifai: str) -> None:
    n = ore * MIN_PER_ORA
    regole = dj_suono._regole()
    prompt = ISTRUZIONI + (("\nIndicazioni del proprietario (valgono sempre):\n" + "\n".join("- " + r for r in regole) + "\n")
                           if regole else "") + f"\nDurata: {ore} ore, circa {n} brani.\nRichiesta: {stile}"
    try:
        r = subprocess.run([dalpc.CLAUDE, "-p", "--output-format", "json"], input=prompt, capture_output=True, text=True,
                           encoding="utf-8", timeout=600, cwd=str(dalpc.CART), creationflags=dalpc.NASCOSTO)
        risposta = json.loads(re.search(r"\{.*\}", json.loads(r.stdout).get("result", ""), re.S).group(0))
        lista = [x for x in risposta.get("brani", []) if isinstance(x, dict) and x.get("titolo")][: n + 10]
        if not lista:
            raise ValueError("nessun brano")
    except Exception as e:
        with _blocco:
            _stato.update(fase="errore", errore=f"Claude non ha risposto ({str(e)[:60]})")
        return
    with _blocco:
        _stato.update(fase="cerca")
    brani, persi = [], []
    try:
        tok = _tok()
        for x in lista:
            t, a = str(x["titolo"])[:100], str(x.get("artista") or "")[:100]
            trovato = None
            for q in (f'track:"{t}" artist:"{a}"', f"{t} {a}"):
                d = dj_suono._spotify("/search?" + urllib.parse.urlencode({"q": q, "type": "track", "limit": 5}), tok) or {}
                items = (d.get("tracks") or {}).get("items") or []
                if items:
                    trovato = max(items, key=lambda y: _somiglia(y, t, a))
                    break
            if not trovato or any(b["id"] == trovato["id"] for b in brani):
                persi.append(f"{t} · {a}")
                continue
            dur = trovato.get("duration_ms", 0)
            taglio = _ms(x.get("taglio"))
            # il taglio deve lasciare il brano partire e stare prima della dissolvenza finale
            if taglio is not None and not (45_000 <= taglio <= dur - (dj_suono.DISSOLVENZA + 10) * 1000):
                taglio = None
            sfuma = max(SFUMA_MIN, min(SFUMA_MAX, int(round(float(x.get("sfuma") or 6)))))
            brani.append({"id": trovato["id"], "uri": trovato["uri"], "t": trovato.get("name", t),
                          "a": ", ".join(y.get("name", "") for y in trovato.get("artists", [])), "dur": dur,
                          "taglio": taglio, "sfuma": sfuma})
            time.sleep(0.1)                     # gentile con Spotify
    except Exception as e:
        with _blocco:
            _stato.update(fase="errore", errore=str(e)[:120])
        return
    nome = str(risposta.get("nome") or stile)[:40]
    _scrivi(BOZZA, {"stile": stile, "ore": ore, "nome": nome, "rifai": rifai, "brani": brani, "persi": persi[:20],
                    "quando": time.time()})
    with _blocco:
        _stato.update(fase="pronta" if brani else "errore", errore="" if brani else "Nessun brano trovato su Spotify")


# ---------- fai partire ----------
def _metti_brani(tok: str, pid: str, uris: list[str], sostituisci: bool) -> None:
    for i in range(0, len(uris), 100):
        parte = uris[i:i + 100]
        metodo = "PUT" if sostituisci and i == 0 else "POST"
        try:
            dj_suono._spotify(f"/playlists/{pid}/items", tok, metodo, {"uris": parte})
        except Exception:
            dj_suono._spotify(f"/playlists/{pid}/tracks", tok, metodo, {"uris": parte})


def _dispositivo_pc(tok: str) -> str | None:
    """Il lettore del PC: prima l'app Spotify (ha la dissolvenza), poi il lettore nel browser."""
    ds = (dj_suono._spotify("/me/player/devices", tok) or {}).get("devices", [])
    pc = [d for d in ds if d.get("type") == "Computer"]
    pc.sort(key=lambda d: "web player" in (d.get("name") or "").lower())
    return pc[0]["id"] if pc else None


def _parti() -> None:
    b = _leggi(BOZZA, None)
    try:
        tok = _tok()
        uris = [x["uri"] for x in b["brani"]]
        nome = "Festa · " + re.sub(r"^\s*festa\s*", "", b["nome"], flags=re.I).strip()
        feste = _leggi(FESTE, [])
        vecchia = next((f for f in feste if f["id"] == b.get("rifai")), None)
        if vecchia:
            pid = vecchia["id"]
            dj_suono._spotify(f"/playlists/{pid}", tok, "PUT", {"name": nome})
            _metti_brani(tok, pid, uris, True)
        else:
            p = dj_suono._spotify("/me/playlists", tok, "POST", {"name": nome, "public": False, "description": DESCRIZIONE})
            pid = p["id"]
            b["rifai"] = pid                  # se poi non parte, «Fai partire» riusa questa playlist (niente doppioni)
            _scrivi(BOZZA, b)
            _metti_brani(tok, pid, uris, False)
        festa = {"id": pid, "nome": nome, "stile": b["stile"], "ore": b["ore"], "n": len(uris), "quando": time.time(),
                 "tagli": {x["id"]: {"taglio": x["taglio"], "sfuma": x["sfuma"]} for x in b["brani"]}}
        _scrivi(FESTE, [festa] + [f for f in feste if f["id"] != pid])
        disp = _dispositivo_pc(tok)
        if not disp:
            raise RuntimeError("Spotify non è aperto sul PC")
        q = "?" + urllib.parse.urlencode({"device_id": disp})
        dj_suono._spotify("/me/player/shuffle?" + urllib.parse.urlencode({"state": "false", "device_id": disp}), tok, "PUT")
        dj_suono._spotify("/me/player/play" + q, tok, "PUT", {"context_uri": f"spotify:playlist:{pid}"})
        BOZZA.unlink(missing_ok=True)
        with _blocco:
            _stato.update(fase="", errore="")
    except Exception as e:
        with _blocco:
            _stato.update(fase="pronta", errore=f"Non partita: {str(e)[:100]}")


# ---------- per il DJ del suono ----------
def tagli() -> dict:
    """id brano → {taglio (ms o None), sfuma (s)} di tutte le feste."""
    try:
        m = FESTE.stat().st_mtime
    except OSError:
        return {}
    if m != _tagli_cache["mtime"]:
        d = {}
        for f in reversed(_leggi(FESTE, [])):          # le feste più nuove vincono
            d.update(f.get("tagli", {}))
        _tagli_cache.update(mtime=m, dati=d)
    return _tagli_cache["dati"]


def elenco() -> list[dict]:
    return [{k: f[k] for k in ("id", "nome", "stile", "ore", "n", "quando")} for f in _leggi(FESTE, [])]


# ---------- per il telefono ----------
def stato() -> dict:
    with _blocco:
        s = dict(_stato)
    b = _leggi(BOZZA, None) if s["fase"] in ("pronta", "parte") or (not s["fase"] and BOZZA.exists()) else None
    if b and not s["fase"]:
        s["fase"] = "pronta"
    return {**s, "bozza": b, "feste": elenco()}


def azione(corpo: dict) -> dict:
    op = corpo.get("op")
    with _blocco:
        occupato = _stato["fase"] in ("pensa", "cerca", "parte")
    if op == "prepara" and not occupato:
        stile = " ".join(str(corpo.get("stile") or "").split())[:200]
        ore = max(1, min(4, int(corpo.get("ore") or 3)))
        if not stile:
            return {**stato(), "errore": "Scrivi lo stile della festa"}
        with _blocco:
            _stato.update(fase="pensa", errore="", quando=time.time())
        threading.Thread(target=_prepara, args=(stile, ore, str(corpo.get("rifai") or "")), daemon=True).start()
    elif op == "rifai" and not occupato:
        f = next((x for x in _leggi(FESTE, []) if x["id"] == corpo.get("id")), None)
        if f:
            return azione({"op": "prepara", "stile": f["stile"], "ore": f["ore"], "rifai": f["id"]})
    elif op == "togli_taglio":
        b = _leggi(BOZZA, None)
        i = corpo.get("i")
        if b and isinstance(i, int) and 0 <= i < len(b["brani"]):
            b["brani"][i]["taglio"] = None
            _scrivi(BOZZA, b)
    elif op == "lascia":                       # «Cambia»: si torna a scrivere, la bozza si butta
        if not occupato:
            BOZZA.unlink(missing_ok=True)
            with _blocco:
                _stato.update(fase="", errore="")
    elif op == "parti" and not occupato and BOZZA.exists():
        with _blocco:
            _stato.update(fase="parte", errore="")
        threading.Thread(target=_parti, daemon=True).start()
    elif op == "cancella":
        feste = _leggi(FESTE, [])
        f = next((x for x in feste if x["id"] == corpo.get("id")), None)
        if f:
            try:
                dj_suono._spotify(f"/playlists/{f['id']}/followers", _tok(), "DELETE")
            except Exception as e:
                return {**stato(), "errore": f"Spotify non l'ha tolta: {str(e)[:80]}"}
            _scrivi(FESTE, [x for x in feste if x["id"] != f["id"]])
    return stato()

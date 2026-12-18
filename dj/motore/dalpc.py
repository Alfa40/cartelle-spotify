"""«Dal PC»: il PC lavora da solo con Spotify (decisioni del 18/12/2026 nel CLAUDE.md del progetto).

Il lavoro con Spotify lo fa dj/dalpc/dalpc.mjs (Node, riusa i file js/ del telefono). Qui:
- una fila di lavori, uno alla volta (giro delle 5, ascolti ogni ora, Applica, Annulla, Chiedi...);
- le scelte veloci del telefono (scarta, cambia playlist, «Ogni giorno»), salvate in dati/dalpc/scelte.json;
- i dati mandati dal telefono (mix, correzioni di Ordina, cartelle, voti), in dati/dalpc/telefono.json;
- «Chiedi»: Claude riceve SOLO la frase scritta dal proprietario (mai brani o dati di Spotify) e la trasforma in criteri;
- il primo collegamento del PC a Spotify (spotipy, PKCE: niente chiave segreta).
I file di Node (proposte, fatto, mixpc, libreria, lavoro) qui si leggono soltanto.
"""
import json
import queue
import re
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from .percorsi import DATI

CART = DATI / "dalpc"
CART.mkdir(parents=True, exist_ok=True)
RUNNER = Path(__file__).resolve().parent.parent / "dalpc" / "dalpc.mjs"
NODE = "node"
CLAUDE = str(Path.home() / ".local" / "bin" / ("claude.exe" if sys.platform == "win32" else "claude"))
NASCOSTO = 0x08000000 if sys.platform == "win32" else 0
# indirizzo di ritorno del collegamento del PC (va aggiunto nell'app Spotify; la porta 8000 è già usata da un altro programma)
RITORNO = "http://127.0.0.1:8791/callback"
# gli stessi permessi del telefono (js/auth.js): così Spotify non chiede un sì nuovo
SCOPES = ("user-read-private playlist-read-private playlist-read-collaborative playlist-modify-private user-library-read "
          "user-library-modify user-top-read user-read-recently-played user-read-playback-state user-modify-playback-state "
          "user-read-currently-playing")
# chiavi della memoria del telefono che servono al PC (scelte del proprietario, niente accessi del telefono)
CHIAVI_TELEFONO = ("sp_moods", "sp_ordina_mio", "sp_folders", "sp_ordina_fatte", "sp_ratings", "sp_artist_families",
                   "sp_mood_tags", "sp_client_id", "sp_ordina")
ORA_GIRO = 5                      # ogni giorno alle 5
_fila: "queue.Queue[tuple[str, dict, str]]" = queue.Queue()
_in_fila: list[dict] = []
_blocco = threading.Lock()
# il token del PC lo rinnovano sia Node sia il «DJ del suono»: mentre Node lavora, il DJ non lo tocca
blocco_token = threading.Lock()
node_in_corso = threading.Event()
_log = print


def _leggi(nome: str, d):
    try:
        return json.loads((CART / nome).read_text(encoding="utf-8"))
    except Exception:
        return d


def _scrivi(nome: str, v) -> None:
    f = CART / nome
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(v, ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def collegato() -> bool:
    m = _leggi("memoria.json", {})
    try:
        return bool(json.loads(m.get("sp_token") or "null").get("refresh_token"))
    except Exception:
        return False


# ---------- fila dei lavori ----------
def metti_in_fila(lavoro: str, dati: dict | None = None) -> str:
    with _blocco:
        if lavoro in ("giro", "ascolti") and any(x["lavoro"] in ("giro", lavoro) for x in _in_fila):
            return next(x["id"] for x in _in_fila if x["lavoro"] in ("giro", lavoro))
        id_ = uuid.uuid4().hex[:8]
        _in_fila.append({"id": id_, "lavoro": lavoro, "quando": time.time()})
    _fila.put((lavoro, dati or {}, id_))
    return id_


def _esegui(lavoro: str, dati: dict) -> dict:
    if lavoro == "accesso":
        return _accedi()
    f = CART / "dati-lavoro.json"
    f.write_text(json.dumps(dati, ensure_ascii=False), encoding="utf-8")
    with blocco_token:
        node_in_corso.set()
    try:
        r = subprocess.run([NODE, str(RUNNER), lavoro, str(f)], capture_output=True, text=True, encoding="utf-8",
                           timeout=60 * 60, cwd=str(RUNNER.parent), creationflags=NASCOSTO)
    finally:
        node_in_corso.clear()
    try:
        return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception:
        return {"ok": False, "errore": (r.stderr or "nessuna risposta")[-200:]}


def _lavoratore() -> None:
    while True:
        lavoro, dati, id_ = _fila.get()
        try:
            r = _esegui(lavoro, dati)
            if not r.get("ok", True):
                _log(f"Dal PC {lavoro}: {r.get('errore')}")
            _scrivi("ultimo.json", {"id": id_, "lavoro": lavoro, "fine": time.time(), **r})
        except Exception as e:
            _log(f"Dal PC {lavoro}: {str(e)[:200]}")
            _scrivi("ultimo.json", {"id": id_, "lavoro": lavoro, "fine": time.time(), "ok": False, "errore": str(e)[:200]})
        finally:
            with _blocco:
                _in_fila[:] = [x for x in _in_fila if x["id"] != id_]


def _orologio() -> None:
    """Ogni giorno alle 5 il giro completo; ogni ora gli ascolti (Spotify ricorda solo gli ultimi 50)."""
    ultimo_giro = _leggi("orologio.json", {}).get("giro", "")
    ultima_ora = -1
    while True:
        t = time.localtime()
        oggi = time.strftime("%Y-%m-%d", t)
        if collegato():
            if t.tm_hour >= ORA_GIRO and ultimo_giro != oggi:
                ultimo_giro = oggi
                _scrivi("orologio.json", {"giro": oggi})
                metti_in_fila("giro")
            elif t.tm_hour != ultima_ora and t.tm_min >= 7:
                metti_in_fila("ascolti")
            if t.tm_min >= 7:
                ultima_ora = t.tm_hour
        time.sleep(60)


def avvia(log=print) -> None:
    global _log
    _log = log
    threading.Thread(target=_lavoratore, daemon=True).start()
    threading.Thread(target=_orologio, daemon=True).start()


# ---------- primo collegamento a Spotify (spotipy, PKCE) ----------
def _accedi() -> dict:
    tel = _leggi("telefono.json", {}).get("chiavi", {})
    client_id = (tel.get("sp_client_id") or "").strip()
    if not client_id:
        return {"ok": False, "errore": "Manca il Client ID: apri «Dal PC» sul telefono una volta"}
    from spotipy.oauth2 import SpotifyPKCE
    from spotipy.cache_handler import MemoryCacheHandler
    acc = SpotifyPKCE(client_id=client_id, redirect_uri=RITORNO, scope=SCOPES, cache_handler=MemoryCacheHandler(), open_browser=True)
    acc.get_access_token()                       # apre il browser del PC e aspetta il sì di Spotify
    tok = acc.cache_handler.get_cached_token()
    m = _leggi("memoria.json", {})
    m["sp_client_id"] = client_id
    m["sp_token"] = json.dumps({"access_token": tok["access_token"], "refresh_token": tok["refresh_token"],
                                "expires_at": int(tok["expires_at"]) * 1000, "scope": tok.get("scope", "")})
    _scrivi("memoria.json", m)
    return {"ok": True, "collegato": True}


# ---------- dal telefono ----------
def telefono(corpo: dict) -> dict:
    chiavi = {k: v for k, v in (corpo.get("chiavi") or {}).items() if k in CHIAVI_TELEFONO and isinstance(v, str)}
    vecchio = _leggi("telefono.json", {}).get("chiavi", {})
    _scrivi("telefono.json", {"quando": time.time(), "chiavi": {**vecchio, **chiavi}})
    # i mix creati con «Chiedi» che il telefono ha già preso si tolgono dalla lista del PC
    try:
        sul_tel = {m["id"] for m in json.loads(chiavi.get("sp_moods") or "[]")}
        nuovi = _leggi("mix_nuovi.json", [])
        if sul_tel and any(m["id"] in sul_tel for m in nuovi):
            _scrivi("mix_nuovi.json", [m for m in nuovi if m["id"] not in sul_tel])
    except Exception:
        pass
    return stato()


def _mix() -> list:
    tel = _leggi("telefono.json", {}).get("chiavi", {})
    try:
        lista = json.loads(tel.get("sp_moods") or "[]")
    except Exception:
        lista = []
    lista += [m for m in _leggi("mix_nuovi.json", []) if m["id"] not in {x["id"] for x in lista}]
    accesi = _leggi("scelte.json", {}).get("ogni_giorno", {})
    mixpc = _leggi("mixpc.json", {})
    return [{"id": m["id"], "nome": m.get("name", ""), "acceso": bool(accesi.get(m["id"])),
             "brani": (mixpc.get(m["id"]) or {}).get("brani", 0), "quando": (mixpc.get(m["id"]) or {}).get("quando", 0)}
            for m in lista]


def stato() -> dict:
    sc = _leggi("scelte.json", {})
    scarti, cambi = sc.get("scarti", {}), sc.get("cambi", {})
    P = _leggi("proposte.json", {"lista": [], "playlist": []})
    lista = [{**p, **cambi.get(p["uri"], {}), "mia": p["uri"] in cambi} for p in P.get("lista", [])]
    lista = [p for p in lista if p["uri"] not in scarti.get(p["id"], [])]
    fatto = _leggi("fatto.json", [])[:20]
    ultimo_annullabile = 0 if fatto and fatto[0].get("undo") and not fatto[0].get("annullato") else None   # solo l'ultima modifica
    lav = _leggi("lavoro.json", {})
    with _blocco:
        fila = [dict(x) for x in _in_fila]
    return {
        "collegato": collegato(), "ritorno": RITORNO,
        "lavoro": lav if fila else {k: lav.get(k) for k in ("lavoro", "fine", "errore", "codice", "esito") if k in lav},
        "fila": fila, "ultimo": _leggi("ultimo.json", {}),
        "proposte": lista, "playlist": P.get("playlist", []), "senza_posto": P.get("senzaPosto", 0), "quando": P.get("quando", 0),
        "mix": _mix(), "mix_nuovi": _leggi("mix_nuovi.json", []),
        "fatto": [{"q": e["q"], "c": e["c"], "s": e.get("s", ""), "annulla": i == ultimo_annullabile, "annullato": bool(e.get("annullato"))}
                  for i, e in enumerate(fatto)],
        "ascolti": len(json.loads(_leggi("memoria.json", {}).get("sp_history") or '{"tracks":{}}').get("tracks", {})),
        "risposta": _leggi("risposta.json", {}),
        "feste": _feste(),
    }


def _feste() -> list:
    from . import festa                  # le feste del DJ del suono (scheda Mix)
    return festa.elenco()


def _cambia_scelte(fn) -> None:
    with _blocco:
        sc = _leggi("scelte.json", {})
        fn(sc)
        _scrivi("scelte.json", sc)


def azione(corpo: dict) -> dict:
    op = corpo.get("op")
    if op == "adesso":
        return {"id": metti_in_fila("giro"), **stato()}
    if op == "accesso":
        return {"id": metti_in_fila("accesso"), **stato()}
    if op == "applica":
        return {"id": metti_in_fila("applica", {"uris": corpo.get("uris")} if corpo.get("uris") else {}), **stato()}
    if op == "annulla":
        return {"id": metti_in_fila("annulla"), **stato()}
    if op == "scarta":
        # non si ripropone più per quella playlist (per le altre sì)
        def f(sc):
            s = sc.setdefault("scarti", {}).setdefault(str(corpo["id"]), [])
            if corpo["uri"] not in s:
                s.append(corpo["uri"])
        _cambia_scelte(f)
        return stato()
    if op == "riprendi":
        _cambia_scelte(lambda sc: sc.setdefault("scarti", {}).__setitem__(
            str(corpo["id"]), [u for u in sc["scarti"].get(str(corpo["id"]), []) if u != corpo["uri"]]))
        return stato()
    if op == "cambia":
        _cambia_scelte(lambda sc: sc.setdefault("cambi", {}).__setitem__(corpo["uri"], {"id": corpo["id"], "nome": corpo["nome"]}))
        return stato()
    if op == "ogni_giorno":
        _cambia_scelte(lambda sc: sc.setdefault("ogni_giorno", {}).__setitem__(corpo["mix"], bool(corpo.get("acceso"))))
        return stato()
    if op == "chiedi":
        return chiedi(str(corpo.get("testo") or ""))
    if op == "crea":
        r = _leggi("risposta.json", {})
        if r.get("tipo") != "mix":
            return {"errore": "Niente da creare", **stato()}
        nome = (corpo.get("nome") or r.get("nome") or "Mix").strip()[:60]
        mix = {"id": time.strftime("%y%m%d%H%M%S") + uuid.uuid4().hex[:4], "name": nome, "criteria": r["criteri"]}
        with _blocco:
            _scrivi("mix_nuovi.json", [*_leggi("mix_nuovi.json", []), mix])
            _scrivi("risposta.json", {})
        return {"creato": mix, **stato()}
    if op == "cerca":
        r = _leggi("risposta.json", {})
        if r.get("tipo") != "ricerca":
            return {"errore": "Niente da cercare", **stato()}
        _scrivi("risposta.json", {})
        return {"id": metti_in_fila("ricerca", r), **stato()}
    return {"errore": "Comando sconosciuto", **stato()}


# ---------- «Chiedi»: Claude capisce la frase (riceve solo la frase) ----------
ISTRUZIONI = """Sei dentro una web app personale di musica. Il proprietario scrive a parole un mix che vuole
o una ricerca di brani nuovi. Tu NON vedi la sua musica: trasformi solo la frase in criteri. Rispondi SOLO con un JSON:
{"tipo": "mix" | "ricerca" | "niente", "nome": "nome breve in italiano (max 30 caratteri)",
 "frase": "una frase corta e gentile che spiega cosa farà il PC",
 "artisti": ["nomi di artisti citati nella frase, se ce ne sono"],
 "criteri": { solo le chiavi che servono tra queste:
   "source": "all" | "liked",
   "decades": [1980, 1990, ...], "yearFrom": 2015, "yearTo": 2020,
   "famIn": [famiglie], "famOut": [famiglie],
   "moodsIn": [mood], "moodsOut": [mood],
   "origin": "any" | "it" | "foreign",
   "explicit": "any" | "no",
   "lengths": ["short" (<3 min) | "mid" (3-5) | "long" (>5)],
   "versions": "any" | "orig" | "only" (live, remix, sped up),
   "feat": "any" | "solo" | "feat",
   "liked": "any" | "yes" | "no",
   "vote": "any" | "nodown" | "up",
   "added": "any" | "month" | "half" | "old",
   "pop": "any" | "hit" | "niche",
   "listen": "any" | "fav" | "forgotten" (non sentiti da tanto),
   "skipRecent": true | false,
   "limit": numero di brani (es. 40), "minutes": durata in minuti } }
"ricerca" = cercare brani NUOVI che non ha (parole come cerca, trova, scopri, nuovi, simili a). Per la ricerca
usa "artisti" (simili a chi) e/o "criteri" (famiglie, origin) per dire da quale parte della sua musica partire.
"mix" = scegliere tra i brani che ha già. Se la richiesta non c'entra con la musica: tipo "niente" e spiega in "frase".
Famiglie possibili: FAMIGLIE
Mood possibili: MOOD
"""


def _vocabolario() -> tuple[str, str]:
    """Famiglie e mood dell'app, letti da js/tags.js (un solo posto)."""
    t = (Path(__file__).resolve().parent.parent.parent / "js" / "tags.js").read_text(encoding="utf-8")
    fam = re.findall(r"\{ id: '(\w+)', name: '([^']+)'", t)
    moods = re.findall(r"\['(\w+)', '[^\w\s]*\s*([^']+)'\]", t.split("BASE_MOODS", 1)[1].split("];", 1)[0])
    return ", ".join(f"{i} ({n})" for i, n in fam), ", ".join(f"{i} ({n})" for i, n in moods)


def chiedi(testo: str) -> dict:
    testo = testo.strip()[:300]
    if not testo:
        return {"errore": "Scrivi cosa vuoi", **stato()}
    fam, moods = _vocabolario()
    prompt = ISTRUZIONI.replace("FAMIGLIE", fam).replace("MOOD", moods) + "\nRichiesta del proprietario: " + testo
    try:
        r = subprocess.run([CLAUDE, "-p", "--output-format", "json"], input=prompt, capture_output=True, text=True,
                           encoding="utf-8", timeout=120, cwd=str(DATI), creationflags=NASCOSTO)
        x = json.loads(re.search(r"\{.*\}", json.loads(r.stdout).get("result", ""), re.S).group(0))
    except Exception as e:
        return {"errore": f"Claude non ha risposto ({str(e)[:60]})", **stato()}
    tipo = x.get("tipo")
    base = {"tipo": tipo, "nome": str(x.get("nome") or "Mix")[:30], "frase": str(x.get("frase") or "")[:300],
            "artisti": [str(a)[:60] for a in (x.get("artisti") or [])][:8], "criteri": x.get("criteri") or {}, "testo": testo}
    if tipo == "mix":
        _scrivi("risposta.json", {**base, "attesa": True, "quando": time.time()})
        return {"id": metti_in_fila("anteprima", base), **stato()}
    if tipo == "ricerca":
        _scrivi("risposta.json", {**base, "quando": time.time()})
        return stato()
    _scrivi("risposta.json", {})
    return {"niente": base["frase"] or "Questo non lo so fare.", **stato()}

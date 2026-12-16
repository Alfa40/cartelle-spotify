"""Scopri musica nuova simile a una playlist (o a un genere, un artista, il brano in ascolto).

Spotify non dà più consigli e artisti simili alle app nuove: le candidate vengono da Deezer (artisti simili e "radio"
degli artisti di partenza, API pubblica, solo nomi di artisti). Poi passano dallo stesso esame di "Ordina la mia musica":
anteprima ascoltata dal PC (lingua, mood) e controllo di Claude su genere e lingua dell'artista.
Il telefono sceglie cosa tenere secondo le regole dell'utente e trova i brani su Spotify per farli partire.
"""
import json
import threading
import time
import urllib.parse
import urllib.request
import uuid
from collections import deque

from . import ordina
from .ordina import CART, ANTE, RICHIESTI, TROVATI, leggi, scrivi, _norm, _deezer, _chiave

SCOPERTE = CART / "scoperte"
SCOPERTE.mkdir(parents=True, exist_ok=True)
_lavori: dict = {}


def _salva(id_: str, d: dict) -> None:
    _lavori[id_] = d
    scrivi(SCOPERTE / f"{id_}.json", d)


def _conosciuti():
    """Artisti e brani che l'utente ha già (dalle sue playlist mandate per "Ordina")."""
    artisti, brani = set(), set()
    for u, b in leggi(RICHIESTI).items():
        if not u.startswith("spotify:"):
            continue
        for a in [b.get("a", "")] + list(b.get("aa") or []):
            if a:
                artisti.add(_norm(a))
        brani.add((_norm(b.get("a", "")), _norm(b.get("t", ""))))
    return artisti, brani


def _artista_deezer(nome: str) -> dict | None:
    d = ordina._deezer("search/artist?" + urllib.parse.urlencode({"q": nome, "limit": "5"})) or {}
    time.sleep(0.12)
    lista = d.get("data") or []
    return next((x for x in lista if _norm(x.get("name")) == _norm(nome)), lista[0] if lista else None)


def _su_spotify(t: str, a: str, token: str):
    """Il brano giusto su Spotify (col permesso del telefono, valido un'ora): dict, None (non c'è) o "stop"."""
    import re
    import urllib.error
    q = f"track:{re.sub(r'\s*[\(\[].*?[\)\]]', '', t)} artist:{a}"
    url = "https://api.spotify.com/v1/search?" + urllib.parse.urlencode({"q": q, "type": "track", "limit": "10"})
    for _ in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=20) as r:
                d = json.loads(r.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(min(30, int(e.headers.get("Retry-After") or 3)))
                continue
            return "stop"                             # permesso scaduto o limite di Spotify: ci pensa il telefono
        except Exception:
            time.sleep(2)
    else:
        return "stop"
    nt, na = _norm(t), _norm(a)
    for x in (d.get("tracks") or {}).get("items") or []:
        n = _norm(x.get("name"))
        if (n == nt or n.startswith(nt) or nt.startswith(n)) and any(na in _norm(y["name"]) or _norm(y["name"]) in na for y in x.get("artists", [])):
            imm = (x.get("album") or {}).get("images") or []
            return {"uri": x["uri"], "name": x["name"], "artists": [{"id": y["id"], "name": y["name"]} for y in x["artists"]],
                    "image": imm[-1]["url"] if imm else ""}
    return None


def _lavora(id_: str, seme: dict, log) -> None:
    token = seme.pop("token", "") or ""          # il permesso di Spotify non si salva da nessuna parte
    d = {"stato": "cerco", "creato": time.time(), "seme": seme, "candidati": []}
    _salva(id_, d)
    noti_a, noti_b = _conosciuti()
    novita = seme.get("novita", "misto")
    quanti = max(10, min(120, int(seme.get("quanti") or 50)))
    pesi = {}                                     # chiave deezer → punteggio
    da_seme, seme_ora = {}, [0]                   # punteggi per ogni artista di partenza (per le quote)
    info = {}
    def aggiungi_candidato(x: dict, peso: float):
        if not x or not x.get("id") or not x.get("title"):
            return
        a = (x.get("artist") or {}).get("name", "")
        k = f"deezer:{x['id']}"
        if (_norm(a), _norm(x["title"])) in noti_b:
            return                                # ce l'hai già
        pesi[k] = pesi.get(k, 0) + peso
        da_seme.setdefault(seme_ora[0], {})[k] = da_seme.get(seme_ora[0], {}).get(k, 0) + peso
        info.setdefault(k, {"t": x["title"], "a": a, "ms": int(x.get("duration") or 0) * 1000,
                            "preview": x.get("preview") or "", "album": (x.get("album") or {}).get("id"),
                            "cover": (x.get("album") or {}).get("cover_small") or "", "noto": _norm(a) in noti_a})
    artisti = sorted(seme.get("artisti") or [], key=lambda x: -float(x.get("peso") or 1))[:12]
    tot = sum(float(x.get("peso") or 1) for x in artisti) or 1
    for i, s in enumerate(artisti):
        d["stato"] = f"cerco ({i + 1} di {len(artisti)} artisti)"
        _salva(id_, d)
        p = float(s.get("peso") or 1) / tot
        seme_ora[0] = i
        a = _artista_deezer(s["n"])
        if not a:
            continue
        for k, x in enumerate((_deezer(f"artist/{a['id']}/radio?limit=40") or {}).get("data", [])):
            aggiungi_candidato(x, p * (1.5 - k / 40))
        time.sleep(0.12)
        # artisti simili, a cerchi sempre più larghi: gli artisti che conosci già fanno da ponte verso i loro simili,
        # così le novità restano vicine alla partenza (chi ha già tutto un genere trova i nomi meno noti di quel genere)
        voglio = max(3, round(quanti * p))            # artisti nuovi da trovare per questo artista di partenza
        coda, visti_art, nuovi_trovati, chiamate = deque(), {a["id"]}, 0, 0
        for r in (_deezer(f"artist/{a['id']}/related?limit=12") or {}).get("data", []):
            coda.append((r, 1))
        while coda and chiamate < 60 and nuovi_trovati < voglio:
            r, liv = coda.popleft()
            if r["id"] in visti_art:
                continue
            visti_art.add(r["id"])
            noto = _norm(r.get("name")) in noti_a
            if not noto or (novita != "nuovi" and liv == 1):
                time.sleep(0.12); chiamate += 1
                for k, x in enumerate((_deezer(f"artist/{r['id']}/top?limit=4") or {}).get("data", [])):
                    aggiungi_candidato(x, p * (1.2 / liv) * (1 - k / 6))
                nuovi_trovati += not noto
            if noto and liv < 4:
                time.sleep(0.12); chiamate += 1
                for r2 in (_deezer(f"artist/{r['id']}/related?limit=10") or {}).get("data", []):
                    coda.append((r2, liv + 1))
    # novità: solo artisti nuovi / misto (al massimo 40% di artisti che conosci) / anche i tuoi artisti
    # ogni artista di partenza ha la sua quota (in proporzione al suo peso), così un artista con tanti simili
    # sconosciuti non riempie tutto; poi si riempie col resto in ordine di punteggio
    ordinati, visti = [], set()
    quote = {i: max(1, round(quanti * 2 * float(s.get("peso") or 1) / tot)) for i, s in enumerate(artisti)}
    for i in range(len(artisti)):
        for k in sorted(da_seme.get(i, {}), key=lambda k: -da_seme[i][k])[:quote[i] * 2]:
            if k not in visti:
                ordinati.append(k); visti.add(k)
    ordinati += [k for k in sorted(pesi, key=lambda k: -pesi[k]) if k not in visti]
    scelti, per_artista, noti = [], {}, 0
    for k in ordinati:
        x = info[k]
        if novita == "nuovi" and x["noto"]:
            continue
        if novita == "misto" and x["noto"] and noti >= 0.4 * quanti * 2:
            continue
        na = _norm(x["a"])
        if per_artista.get(na, 0) >= 3:           # varietà: al massimo 3 brani per artista
            continue
        per_artista[na] = per_artista.get(na, 0) + 1
        noti += x["noto"]
        scelti.append(k)
        if len(scelti) >= quanti * 2:             # il doppio: il telefono poi filtra
            break
    # genere dell'album, anteprima scaricata, brani messi nell'esame di "Ordina" (ascolto + controllo di Claude)
    d["stato"] = "preparo le anteprime"
    _salva(id_, d)
    r, tr = leggi(RICHIESTI), leggi(TROVATI)
    for k in scelti:
        x = info[k]
        if k not in r:
            r[k] = {"t": x["t"], "a": x["a"], "ms": x["ms"], "aa": [x["a"]], "scoperta": 1}
        if k not in tr:
            aid = x["album"]
            if aid and aid not in ordina._generi_album:
                al = _deezer(f"album/{aid}") or {}
                time.sleep(0.12)
                ordina._generi_album[aid] = [g.get("name", "") for g in (al.get("genres") or {}).get("data", [])]
            voce = {"file": None, "g": ", ".join(ordina._generi_album.get(aid) or []), "da": "deezer"}
            if x["preview"]:
                f = ANTE / f"{_chiave(k)}.mp3"
                try:
                    with urllib.request.urlopen(x["preview"], timeout=30) as res:
                        f.write_bytes(res.read())
                    voce["file"] = f.name
                except Exception:
                    pass
            tr[k] = voce
    scrivi(RICHIESTI, r)
    scrivi(TROVATI, tr)
    # Claude: genere e lingua degli artisti nuovi (pochi secondi a gruppo)
    d["stato"] = "Claude controlla gli artisti"
    _salva(id_, d)
    try:
        nuovi = {_norm(info[k]["a"]) for k in scelti}
        for gr in ordina._gruppi_controllo():
            gr = [a for a in gr if _norm(a["n"]) in nuovi]
            if gr:
                ordina.controlla_gruppo(gr, log)
    except Exception as e:
        log(f"Scopri (controllo): {str(e)[:150]}")
    cand = [{"k": k, "p": round(pesi[k], 4), "cover": info[k]["cover"], "noto": info[k]["noto"]} for k in scelti]
    # su Spotify: così la ricerca finisce anche se sul telefono l'app è chiusa o in sottofondo
    if token:
        for i, c in enumerate(cand):
            d["stato"] = f"cerco su Spotify ({i + 1} di {len(cand)})"
            if i % 5 == 0:
                _salva(id_, d)
            sp = _su_spotify(info[c["k"]]["t"], info[c["k"]]["a"], token)
            if sp == "stop":
                break
            c["sp"] = sp
            time.sleep(0.1)
    d.update(stato="pronto", candidati=cand)
    _salva(id_, d)


def avvia(seme: dict, log=print) -> str:
    id_ = uuid.uuid4().hex[:10]
    threading.Thread(target=lambda: _prova(id_, seme, log), daemon=True).start()
    return id_


def _prova(id_, seme, log):
    try:
        _lavora(id_, seme, log)
    except Exception as e:
        log(f"Scopri: {str(e)[:200]}")
        _salva(id_, {"stato": "errore", "messaggio": str(e)[:150], "candidati": []})


def elenco(n: int = 12) -> list:
    """Le ultime ricerche (le più nuove prima), per ritrovarle dal telefono."""
    out = []
    for f in sorted(SCOPERTE.glob("*.json"), key=lambda f: -f.stat().st_mtime):
        try:
            d = leggi(f)
        except Exception:
            continue
        if not d.get("creato"):
            continue
        s = d.get("seme") or {}
        out.append({"id": f.stem, "creato": d["creato"], "stato": d.get("stato", ""), "n": len(d.get("candidati") or []),
                    "fonte": s.get("fonte", ""), "nome": s.get("nome", ""), "artisti": [a.get("n", "") for a in (s.get("artisti") or [])[:4]]})
        if len(out) >= n:
            break
    return out


def risultato(id_: str) -> dict | None:
    d = _lavori.get(id_) or (leggi(SCOPERTE / f"{id_}.json") if (SCOPERTE / f"{id_}.json").exists() else None)
    if not d:
        return None
    st = ordina.stato(chiavi=[c["k"] for c in d.get("candidati", [])])
    r = leggi(RICHIESTI)
    out = []
    for c in d.get("candidati", []):
        b = r.get(c["k"], {})
        out.append({**c, "t": b.get("t", ""), "a": b.get("a", ""), "ms": b.get("ms", 0), **(st["brani"].get(c["k"]) or {})})
    s = d.get("seme") or {}
    return {"stato": d.get("stato"), "messaggio": d.get("messaggio", ""), "candidati": out, "attesa": st["attesa"],
            "seme": {"fonte": s.get("fonte", ""), "nome": s.get("nome", ""), "artisti": s.get("artisti") or []}}

"""«DJ del suono» (decisione del 18/12/2026 nel CLAUDE.md del progetto): il PC cambia l'equalizzatore di
«Suono del PC» per ogni canzone che suona sulla cassa del PC, e prepara prima la canzone dopo in coda.

- Guarda su Spotify cosa suona e la coda (accesso del PC di «Dal PC», in dati/dalpc/memoria.json).
- La regolazione di ogni brano la sceglie Claude: riceve titolo e artista (scelta del proprietario, sapendo che va
  contro i Termini Spotify). Un brano già sentito riusa la regolazione salvata (dati/dalpc/suono_brani.json),
  così Claude non si richiama.
- Il cambio parte un attimo prima della fine della canzone, così la canzone dopo comincia già col suono giusto.
- Se il proprietario tocca l'equalizzatore (cursori, regolazioni pronte, «Che suono vuoi?»), vince lui fino al
  brano dopo (funzione mano()).
- Funziona solo se la musica esce dal PC (dispositivo Spotify di tipo «Computer»).
"""
import json
import math
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from . import dalpc, equalizzatore

STATO = dalpc.CART / "suono.json"            # {acceso}
BRANI = dalpc.CART / "suono_brani.json"      # id brano → {v, perche, t}
REGOLE = dalpc.CART / "suono_regole.json"    # indicazioni del proprietario: ["al rap più bassi", ...]
MAX_REGOLE, LUNGA = 20, 150                  # quante indicazioni e quanto lunghe
MAX_BRANI = 3000                             # quanti brani ricordare
MODELLO = "haiku"                            # il modello più veloce di Claude: risponde in pochi secondi
QUANTI = 3                                   # brani chiesti a Claude in una volta (adesso + i prossimi in coda)
LIMITE = 8                                   # dB massimi che sceglie il DJ (l'equalizzatore arriva a ±12)
ANTICIPO = 0.15                              # secondi prima della fine in cui si cambia il suono
# Tagli delle feste (festa.py): il volume scende piano, la canzone salta agli ultimi secondi e l'app Spotify
# sovrappone quella dopo con la sua dissolvenza; poi il volume risale. Il punto si allinea a fine battuta.
DISSOLVENZA = 8                              # secondi di dissolvenza impostati nell'app Spotify del PC
FONDO = 30                                   # dB in meno nel punto più basso della sfumatura
CAVO = "CABLE Output (VB-Audio Virtual Cable)"   # da qui si ascolta il ritmo (non si registra né si salva)
ASCOLTO = 6                                  # secondi di ascolto per trovare le battute
API = "https://api.spotify.com/v1"
TOKEN_URL = "https://accounts.spotify.com/api/token"

ISTRUZIONI = f"""Sei il DJ del suono: per ogni canzone scegli come regolare l'equalizzatore della cassa di un PC.
Tre cursori in dB, numeri interi da -{LIMITE} a +{LIMITE} (0 = normale):
- bassi: tutto sotto ~110 Hz (cassa, basso, 808);
- voci: zona larga intorno a 2000 Hz (voce, chitarre, presenza);
- acuti: tutto sopra ~6000 Hz (piatti, aria, brillantezza).
Pensa al genere e a come suona di solito quel brano o quell'artista. Cambi moderati: di solito tra -4 e +5.
"perche": 2-4 parole in italiano, semplici, come «Trap: bassi pieni» o «Ballata: voce avanti».
Rispondi SOLO con un oggetto JSON, senza altro testo:
{{"brani": [{{"id": "...", "bassi": 0, "voci": 0, "acuti": 0, "perche": "..."}}]}}
"""

_blocco = threading.Lock()
_vivo = {"adesso": None, "dopo": [], "dispositivo": "", "sul_pc": False, "suona": False, "misurato": 0.0,
         "applicato": "", "mio": "", "pensa": [], "errore": "", "aggiornato": 0.0}
_sveglia = threading.Event()
_log = print
_falliti: dict[str, float] = {}               # brano → quando Claude ha sbagliato (si riprova dopo un minuto)
_giro = [0]                                   # cresce quando cambiano le indicazioni: le risposte vecchie si buttano
_tagliati: set[str] = set()                   # brani già tagliati in questo passaggio


# ---------- file ----------
def _acceso() -> bool:
    try:
        return bool(json.loads(STATO.read_text(encoding="utf-8")).get("acceso"))
    except Exception:
        return False


def _regole() -> list[str]:
    try:
        return [str(x) for x in json.loads(REGOLE.read_text(encoding="utf-8"))][:MAX_REGOLE]
    except Exception:
        return []


def _brani() -> dict:
    try:
        return json.loads(BRANI.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _salva_brani(b: dict) -> None:
    if len(b) > MAX_BRANI:                    # tiene i più recenti
        b = dict(sorted(b.items(), key=lambda kv: kv[1].get("t", 0))[-MAX_BRANI:])
    tmp = BRANI.with_suffix(".tmp")
    tmp.write_text(json.dumps(b, ensure_ascii=False), encoding="utf-8")
    tmp.replace(BRANI)


# ---------- accesso a Spotify (lo stesso del PC per «Dal PC») ----------
def _token() -> str | None:
    """Il token del PC; se è scaduto lo rinnova. Mentre Node lavora non lo rinnova (lo fa lui), aspetta."""
    with dalpc.blocco_token:
        m = dalpc._leggi("memoria.json", {})
        try:
            tok = json.loads(m.get("sp_token") or "null")
        except Exception:
            tok = None
        if not tok or not tok.get("refresh_token"):
            return None
        if time.time() * 1000 < tok.get("expires_at", 0) - 60_000:
            return tok["access_token"]
        if dalpc.node_in_corso.is_set():
            return None
        client_id = (m.get("sp_client_id") or "").strip()
        corpo = urllib.parse.urlencode({"grant_type": "refresh_token", "refresh_token": tok["refresh_token"],
                                        "client_id": client_id}).encode()
        req = urllib.request.Request(TOKEN_URL, data=corpo, headers={"Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read())
        nuovo = {"access_token": d["access_token"], "refresh_token": d.get("refresh_token") or tok["refresh_token"],
                 "expires_at": int(time.time() * 1000 + d.get("expires_in", 3600) * 1000), "scope": d.get("scope", tok.get("scope", ""))}
        m = dalpc._leggi("memoria.json", {})      # riletto: si cambia solo il token
        m["sp_token"] = json.dumps(nuovo)
        dalpc._scrivi("memoria.json", m)
        return nuovo["access_token"]


def _spotify(percorso: str, tok: str, metodo: str = "GET", corpo=None):
    dati = json.dumps(corpo).encode() if corpo is not None else (b"" if metodo in ("PUT", "POST") else None)
    req = urllib.request.Request(API + percorso, data=dati, method=metodo,
                                 headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            testo = r.read()
            return json.loads(testo) if testo else None
    except urllib.error.HTTPError as e:
        if e.code == 429:                     # troppe richieste: Spotify dice quanto aspettare
            time.sleep(min(60, int(e.headers.get("Retry-After") or 5)))
            return None
        if e.code == 401:                     # token rifiutato: al prossimo giro si rinnova
            m = dalpc._leggi("memoria.json", {})
            try:
                t = json.loads(m.get("sp_token") or "null")
                t["expires_at"] = 0
                m["sp_token"] = json.dumps(t)
                dalpc._scrivi("memoria.json", m)
            except Exception:
                pass
            return None
        raise


def _brano(x: dict | None) -> dict | None:
    if not x or x.get("type") != "track" or not x.get("id"):
        return None
    return {"id": x["id"], "t": x.get("name", ""), "a": ", ".join(a.get("name", "") for a in x.get("artists", [])),
            "dur": x.get("duration_ms", 0)}


# ---------- Claude sceglie la regolazione ----------
def _chiedi_claude(lista: list[dict]) -> None:
    giro = _giro[0]
    regole = _regole()
    extra = ("\nIndicazioni del proprietario: valgono sempre e vincono sui tuoi gusti.\n" +
             "\n".join("- " + r for r in regole) + "\n") if regole else ""
    prompt = ISTRUZIONI + extra + "\nCanzoni:\n" + json.dumps([{"id": b["id"], "titolo": b["t"], "artisti": b["a"]} for b in lista],
                                                      ensure_ascii=False)
    try:
        r = subprocess.run([dalpc.CLAUDE, "-p", "--model", MODELLO, "--output-format", "json"], input=prompt,
                           capture_output=True, text=True, encoding="utf-8", timeout=120, cwd=str(dalpc.CART),
                           creationflags=dalpc.NASCOSTO)
        risposta = json.loads(re.search(r"\{.*\}", json.loads(r.stdout).get("result", ""), re.S).group(0))
        scelte = {str(x.get("id")): x for x in risposta.get("brani", []) if isinstance(x, dict)}
    except Exception as e:
        with _blocco:
            _vivo["errore"] = "Claude non risponde"
        for b in lista:
            _falliti[b["id"]] = time.time()
        _log(f"DJ del suono: Claude non risponde ({str(e)[:80]})")
        return
    if giro != _giro[0]:                      # intanto le indicazioni sono cambiate: si rifà
        return
    tutti = _brani()
    lim = lambda n: max(-LIMITE, min(LIMITE, int(round(float(n or 0)))))  # noqa: E731
    for b in lista:
        x = scelte.get(b["id"])
        if not x:
            _falliti[b["id"]] = time.time()
            continue
        tutti[b["id"]] = {"v": {k: lim(x.get(k)) for k in equalizzatore.CURSORI}, "perche": str(x.get("perche") or "")[:40],
                          "t": time.time()}
    _salva_brani(tutti)
    with _blocco:
        _vivo["errore"] = ""


def _pensatore() -> None:
    """Uno alla volta: prende i brani di adesso e della coda che non hanno ancora una regolazione."""
    while True:
        _sveglia.wait(5)
        _sveglia.clear()
        if not _acceso():
            continue
        with _blocco:
            candidati = [b for b in [_vivo["adesso"], *_vivo["dopo"]] if b]
        noti = _brani()
        manca = [b for b in candidati if b["id"] not in noti and time.time() - _falliti.get(b["id"], 0) > 60][:QUANTI]
        if not manca:
            continue
        with _blocco:
            _vivo["pensa"] = [b["id"] for b in manca]
        _chiedi_claude(manca)
        with _blocco:
            _vivo["pensa"] = []
        _sveglia.set()                        # ricontrolla subito: magari il brano di adesso è pronto


# ---------- il suono cambia ----------
def _applica(id_: str) -> bool:
    r = _brani().get(id_)
    if not r:
        return False
    s = equalizzatore._leggi_stato()
    s.update(v=r["v"], preset="", acceso=True)
    equalizzatore._salva_stato(s)
    with _blocco:
        _vivo["applicato"] = id_
    return True


def mano() -> None:
    """Il proprietario ha toccato l'equalizzatore: vince lui fino al brano dopo."""
    with _blocco:
        if _vivo["adesso"]:
            _vivo["mio"] = _vivo["adesso"]["id"]


# ---------- tagli delle feste: fine battuta + sfumatura ----------
def _battute() -> tuple[float, list[float]] | None:
    """Ascolta per qualche secondo il suono che esce dal PC (cassa virtuale) e trova l'inizio delle battute.
    Restituisce (ora del primo campione, tempi degli inizi di battuta in secondi). Niente si salva."""
    ff = shutil.which("ffmpeg")
    if not ff:
        return None
    sr = 22050
    try:
        r = subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-f", "dshow", "-i", f"audio={CAVO}",
                            "-t", str(ASCOLTO), "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                           capture_output=True, timeout=ASCOLTO + 15, creationflags=dalpc.NASCOSTO)
        fine = time.time()
        import librosa
        import numpy as np
        y = np.frombuffer(r.stdout, dtype=np.float32)
        if len(y) < sr * 3 or float(np.abs(y).max()) < 1e-3:
            return None
        forza = librosa.onset.onset_strength(y=y, sr=sr)
        _, colpi = librosa.beat.beat_track(onset_envelope=forza, sr=sr)
        if len(colpi) < 8:
            return None
        # il primo colpo della battuta è quello più forte, di solito: si sceglie il gruppo di 4 più forte
        fase = max(range(4), key=lambda f: float(forza[colpi[f::4]].mean()))
        tempi = librosa.frames_to_time(colpi, sr=sr)
        return fine - len(y) / sr, [float(x) for x in tempi[fase::4]]
    except Exception as e:
        _log(f"DJ del suono: ritmo non trovato ({str(e)[:80]})")
        return None


def _rampa(da: float, a: float, secondi: float) -> None:
    passi = max(1, int(secondi / 0.1))
    for i in range(1, passi + 1):
        k = i / passi
        equalizzatore.attenua(da + (a - da) * (1 - math.cos(math.pi * k)) / 2)   # parte e arriva piano
        time.sleep(secondi / passi)


def _taglia(b: dict, info: dict, pos_ms: int, misurato: float, web: bool) -> None:
    giu = max(2.0, info["sfuma"] * 0.6)                 # quanto scende il volume
    su = max(2.0, info["sfuma"] - giu + 1)              # quanto risale, mentre parte la canzone dopo
    punto = misurato + (info["taglio"] - pos_ms) / 1000
    attesa = punto - giu - ASCOLTO - 8 - time.time()       # 8 s di margine: aprire l'ascolto e capire il ritmo
    if attesa > 0:
        time.sleep(attesa)
    bt = _battute()
    if bt:                                              # sposta il punto alla fine battuta più vicina
        inizio, barre = bt
        if len(barre) >= 2:
            ultima, battuta = inizio + barre[-1], (barre[-1] - barre[0]) / (len(barre) - 1)
            if 1.0 < battuta < 6.0:
                punto = ultima + round((punto - ultima) / battuta) * battuta
                while punto - time.time() < giu + 0.3:
                    punto += battuta
    with _blocco:
        ancora = (_vivo["adesso"] or {}).get("id") == b["id"] and _vivo["suona"]
    if not ancora:
        return
    time.sleep(max(0, punto - giu - time.time()))
    try:
        _rampa(0, FONDO, giu)
        tok = _token()
        if tok:
            if web:                                     # il lettore del browser non ha la dissolvenza: si passa e basta
                _spotify("/me/player/next", tok, "POST")
            else:
                _spotify(f"/me/player/seek?position_ms={max(0, b['dur'] - DISSOLVENZA * 1000 - 500)}", tok, "PUT")
            with _blocco:
                dopo = _vivo["dopo"][0]["id"] if _vivo["dopo"] else ""
            if dopo:
                _applica(dopo)
        time.sleep(0.4)
        _rampa(FONDO, 0, su)
    finally:
        equalizzatore.attenua(0)


def _guardiano() -> None:
    ultima_coda = 0.0
    while True:
        attesa = 3.0
        try:
            if not _acceso() or not dalpc.collegato():
                time.sleep(3)
                continue
            tok = _token()
            if not tok:
                time.sleep(10)
                continue
            p = _spotify("/me/player", tok)
            ora = time.time()
            adesso = _brano((p or {}).get("item"))
            disp = (p or {}).get("device") or {}
            with _blocco:
                cambiato = (adesso or {}).get("id") != (_vivo["adesso"] or {}).get("id")
                _vivo.update(adesso=adesso, dispositivo=disp.get("name", ""), sul_pc=disp.get("type") == "Computer",
                             suona=bool((p or {}).get("is_playing")), misurato=ora, aggiornato=ora,
                             pos=(p or {}).get("progress_ms", 0))
                if cambiato:
                    _vivo["mio"] = ""
            if not adesso:
                with _blocco:
                    _vivo["dopo"] = []
                time.sleep(5)
                continue
            if cambiato or ora - ultima_coda > 30:
                q = _spotify("/me/player/queue", tok) or {}
                dopo = [b for b in (_brano(x) for x in q.get("queue", [])[:QUANTI]) if b]
                with _blocco:
                    _vivo["dopo"] = dopo
                ultima_coda = ora
                _sveglia.set()
            with _blocco:
                sul_pc, mio, applicato = _vivo["sul_pc"], _vivo["mio"], _vivo["applicato"]
                dopo = _vivo["dopo"][0] if _vivo["dopo"] else None
            if cambiato:
                _tagliati.intersection_update({adesso["id"]})
            if sul_pc and (p or {}).get("is_playing") and adesso["id"] not in _tagliati:
                from . import festa
                info = festa.tagli().get(adesso["id"])
                pos = (p or {}).get("progress_ms", 0)
                if info and info.get("taglio") and 0 < info["taglio"] - pos < (ASCOLTO + 30) * 1000:
                    _tagliati.add(adesso["id"])
                    web = "web player" in (disp.get("name") or "").lower()
                    threading.Thread(target=_taglia, args=(adesso, info, pos, ora, web), daemon=True).start()
            if sul_pc and mio != adesso["id"] and applicato != adesso["id"]:
                if not _applica(adesso["id"]):
                    _sveglia.set()
            # vicino alla fine: aspetta l'ultimo attimo e mette già il suono della canzone dopo
            resta = (adesso["dur"] - (p or {}).get("progress_ms", 0)) / 1000 - (time.time() - ora)
            if (p or {}).get("is_playing") and resta < 4:
                if sul_pc and dopo and dopo["id"] in _brani() and resta > 0:
                    time.sleep(max(0, resta - ANTICIPO))
                    _applica(dopo["id"])
                attesa = 0.5
            elif (p or {}).get("is_playing"):
                attesa = min(3.0, max(0.5, resta - 3.5))
        except Exception as e:
            _log(f"DJ del suono: {str(e)[:120]}")
            attesa = 10
        time.sleep(attesa)


# ---------- per il telefono ----------
def stato() -> dict:
    noti = _brani()
    with _blocco:
        v = dict(_vivo)
        adesso, dopo = v["adesso"], v["dopo"][0] if v["dopo"] else None

    def info(b):
        if not b:
            return None
        r = noti.get(b["id"])
        return {**b, "pronto": bool(r), "v": r["v"] if r else None, "perche": r["perche"] if r else "",
                "pensa": b["id"] in v["pensa"]}
    a = info(adesso)
    if a:
        from . import festa
        tg = festa.tagli().get(adesso["id"]) or {}
        a.update(taglio=tg.get("taglio"), sfuma=tg.get("sfuma"))
        a.update(pos=v.get("pos", 0) + (int((time.time() - v["misurato"]) * 1000) if v["suona"] else 0),
                 suona=v["suona"], mio=v["mio"] == adesso["id"], applicato=v["applicato"] == adesso["id"])
    return {"acceso": _acceso(), "collegato": dalpc.collegato(), "sul_pc": v["sul_pc"], "dispositivo": v["dispositivo"],
            "adesso": a, "dopo": info(dopo), "applicato": v["applicato"], "errore": v["errore"], "regole": _regole()}


def _rifai(regole: list[str]) -> None:
    """Indicazioni cambiate: si salvano e le regolazioni già fatte si cancellano (si rifanno con quelle nuove)."""
    tmp = REGOLE.with_suffix(".tmp")
    tmp.write_text(json.dumps(regole, ensure_ascii=False), encoding="utf-8")
    tmp.replace(REGOLE)
    _giro[0] += 1
    _salva_brani({})
    _falliti.clear()
    with _blocco:
        _vivo["applicato"] = ""
    _sveglia.set()


def imposta(corpo: dict) -> dict:
    """Dal telefono: {acceso} | {regola: testo} (aggiunge) | {togli: numero} (toglie l'indicazione)."""
    if str(corpo.get("regola") or "").strip():
        regole = _regole()
        if len(regole) < MAX_REGOLE:
            _rifai([*regole, " ".join(str(corpo["regola"]).split())[:LUNGA]])
    if isinstance(corpo.get("togli"), int):
        regole = _regole()
        if 0 <= corpo["togli"] < len(regole):
            _rifai(regole[:corpo["togli"]] + regole[corpo["togli"] + 1:])
    if "acceso" in corpo:
        STATO.write_text(json.dumps({"acceso": bool(corpo["acceso"])}), encoding="utf-8")
        with _blocco:
            _vivo["applicato"] = ""            # riaccendendo, rimette subito il suono della canzone di adesso
            _vivo["mio"] = ""
        _sveglia.set()
    return stato()


def avvia(log=print) -> None:
    global _log
    _log = log
    threading.Thread(target=_guardiano, daemon=True).start()
    threading.Thread(target=_pensatore, daemon=True).start()
    threading.Thread(target=_prepara_ritmo, daemon=True).start()


def _prepara_ritmo() -> None:
    """librosa ci mette qualche secondo a caricarsi: si carica subito, così il primo taglio non è in ritardo."""
    try:
        import librosa  # noqa: F401
    except Exception:
        pass

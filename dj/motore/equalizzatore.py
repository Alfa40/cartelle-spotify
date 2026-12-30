"""Equalizzatore del PC: cambia il suono che esce dalla cassa del PC, mentre esce. Non registra e non salva suoni.

Il "motore" è Equalizer APO (gratis, si installa una volta). Lui legge un file di regole e lo applica subito
appena cambia. Qui si scrive quel file (cartelle-spotify.txt nella cartella config di Equalizer APO, collegato
a config.txt con una riga "Include:"; deve stare lì perché l'audio di Windows non può leggere la cartella utente) e si ricorda l'ultima regolazione (dati/equalizzatore.json): al riavvio del PC
il suono riparte com'era. "Spento" = file senza regole = suono normale.

Una regolazione = 3 cursori (bassi, voci, acuti) + volume + stereo + "ritocchi" fini (li mette solo Claude).
Il «DJ del suono» (dj_suono.py) mette in più "dj": 10 zone (GraphicEQ), volume, stereo e compressore del brano.
Appena il proprietario tocca qualcosa, "dj" si toglie e vincono i suoi 3 cursori.
"""
import json
import re
import subprocess
import sys
import threading
import time
import winreg
from pathlib import Path

from .percorsi import DATI, RADICE

STATO = DATI / "equalizzatore.json"
VECCHIE_REGOLE = DATI / "equalizzatore_apo.txt"            # posto vecchio: l'audio di Windows non lo legge
MIN_DB, MAX_DB = -12, 12
VOL_MIN, VOL_MAX = -20, 6
CURSORI = ("bassi", "voci", "acuti")

# Dove agisce ogni cursore (i ritocchi si fanno qui).
FILTRO = {
    "bassi": "LS Fc 110 Hz",            # tutto sotto ~110 Hz
    "voci": "PK Fc 2000 Hz",             # la zona della voce, larga (Q sotto)
    "acuti": "HS Fc 6000 Hz",           # tutto sopra ~6000 Hz
}
# Stereo: come si mescolano i due canali (Copy di Equalizer APO).
STEREO = {
    "normale": None,
    "largo": "Copy: L=1.3*L+-0.3*R R=1.3*R+-0.3*L",
    "stretto": "Copy: L=0.7*L+0.3*R R=0.7*R+0.3*L",
    "mono": "Copy: L=0.5*L+0.5*R R=0.5*L+0.5*R",
    "scambia": "Copy: L=R R=L",
}
NOMI_STEREO = {"normale": "Normale", "largo": "Stereo largo", "stretto": "Stereo stretto", "mono": "Mono",
               "scambia": "Destra ↔ sinistra"}

# «DJ del suono»: le 10 zone (Hz) e il compressore (Pressure5 di Airwindows, licenza MIT, in config/vst).
BANDE = (32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)
COMPRESSORE = ("no", "leggero", "medio", "forte")
PRESSIONE = {"leggero": 0.3, "medio": 0.5, "forte": 0.75}     # quanto stringe il compressore (0-1)
DJ_STEREO = ("normale", "largo", "stretto")

# «Recupero del volume» (scelta del proprietario del 30/12/2026): quando l'equalizzatore abbassa tutto per non far
# gracchiare (es. bassi alti), il PC alza della stessa quantità la cassa vera, che sta DOPO l'equalizzatore.
CASSA_BASE = -6.0          # dB della cassa vera (Altoparlanti Realtek) quando non serve recuperare niente (era al 67%)
CASSA_NOME = "Altoparlanti*"                                  # nome della cassa vera in Windows
CASSA_SCRIPT = RADICE / "strumenti" / "audio" / "cassa-volume.ps1"

# Regolazioni pronte. I ritocchi si fanno qui.
PRONTE = {
    "bassi": {"nome": "Bassi al massimo", "v": {"bassi": 10, "voci": 0, "acuti": 1}},
    "voci_meno_acute": {"nome": "Voci meno acute", "v": {"bassi": 0, "voci": -2, "acuti": -5}},
    "voci_chiare": {"nome": "Voci più chiare", "v": {"bassi": -2, "voci": 4, "acuti": 1}},
    "notte": {"nome": "Notte", "v": {"bassi": -7, "voci": 0, "acuti": -2}},
}

NASCOSTO = 0x08000000 if sys.platform == "win32" else 0
CLAUDE = str(Path.home() / ".local" / "bin" / ("claude.exe" if sys.platform == "win32" else "claude"))


def _cartella_apo() -> Path | None:
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\EqualizerAPO") as k:
            p = Path(winreg.QueryValueEx(k, "ConfigPath")[0])
    except OSError:
        p = Path(r"C:\Program Files\EqualizerAPO\config")
    return p if (p / "config.txt").exists() else None


# file delle regole: nella cartella di Equalizer APO (leggibile dal servizio audio di Windows)
_APO = _cartella_apo()
REGOLE = (_APO / "cartelle-spotify.txt") if _APO else VECCHIE_REGOLE


def _riga_include() -> str:
    return "Include: cartelle-spotify.txt" if _APO else f"Include: {REGOLE}"


def _num(x, lo, hi, d=0.0) -> float:
    try:
        return max(lo, min(hi, round(float(x) * 2) / 2))
    except (TypeError, ValueError):
        return d


def _pulisci(r: dict) -> dict:
    """Una regolazione con valori sicuri (anche se arriva dal telefono o da Claude)."""
    v = r.get("v") if isinstance(r.get("v"), dict) else {}
    rit = []
    for x in (r.get("ritocchi") or [])[:4]:
        if isinstance(x, dict):
            f = _num(x.get("hz"), 20, 20000, 0)
            g = _num(x.get("db"), -8, 8, 0)
            if f and g:
                rit.append({"hz": int(f), "db": g, "q": _num(x.get("q", 1.4), 0.3, 4, 1.4)})
    return {"v": {k: _num(v.get(k, 0), MIN_DB, MAX_DB) for k in CURSORI},
            "volume": _num(r.get("volume", 0), VOL_MIN, VOL_MAX),
            "stereo": r.get("stereo") if r.get("stereo") in STEREO else "normale",
            "ritocchi": rit}


def pulisci_dj(d) -> dict | None:
    """Regolazione del DJ con valori sicuri: {bande: 10 dB, vol, stereo, comp}."""
    if not isinstance(d, dict) or not isinstance(d.get("bande"), list) or len(d["bande"]) != len(BANDE):
        return None
    return {"bande": [_num(x, -10, 10) for x in d["bande"]], "vol": _num(d.get("vol", 0), -10, 6),
            "stereo": d.get("stereo") if d.get("stereo") in DJ_STEREO else "normale",
            "comp": d.get("comp") if d.get("comp") in COMPRESSORE else "no"}


def tre_da_bande(b: list) -> dict:
    """I 3 cursori più vicini alle 10 zone (per mostrarli sul telefono)."""
    return {"bassi": _num((b[0] + b[1] + b[2]) / 3, MIN_DB, MAX_DB), "voci": _num((b[5] + b[6] + b[7]) / 3, MIN_DB, MAX_DB),
            "acuti": _num((b[8] + b[9]) / 2, MIN_DB, MAX_DB)}


def _leggi_stato() -> dict:
    try:
        d = json.loads(STATO.read_text(encoding="utf-8"))
    except Exception:
        d = {}
    mie = [{"id": str(m["id"]), "nome": str(m.get("nome", ""))[:24], **_pulisci(m)}
           for m in (d.get("mie") or []) if isinstance(m, dict) and m.get("id")]
    return {"acceso": bool(d.get("acceso")), "preset": d.get("preset") or "", **_pulisci(d), "mie": mie,
            "dj": pulisci_dj(d.get("dj"))}


def _salva_stato(s: dict) -> None:
    STATO.write_text(json.dumps(s, ensure_ascii=False), encoding="utf-8")
    _scrivi_regole(s)


_abbassa = [0.0]          # dB tolti per un attimo dal «DJ del suono» durante le sfumature (non si salva)


def attenua(db: float) -> None:
    """Sfumatura del DJ: abbassa il volume di db (0 = normale), senza toccare la regolazione salvata."""
    _abbassa[0] = max(0.0, float(db))
    _scrivi_regole(_leggi_stato())


def _vst() -> Path | None:
    p = (_APO / "vst" / "Pressure564.dll") if _APO else None
    return p if p and p.exists() else None


def _riga_compressore(comp: str) -> str | None:
    """Pressure5 prende le impostazioni solo tutte insieme (ChunkData: 6 numeri 0-1, provato col Benchmark)."""
    dll = _vst()
    if comp not in PRESSIONE or not dll:
        return None
    import base64
    import struct
    blocco = base64.b64encode(struct.pack("<6f", PRESSIONE[comp], 0.5, 0.5, 0.5, 0.5, 1.0)).decode()
    return f'VSTPlugin: Library "{dll}" ChunkData "{blocco}"'


_cassa = {"proc": None, "db": None, "vero": None, "errore_t": 0.0}
_cassa_blocco = threading.Lock()
recupero = [0.0]          # dB che la cassa vera sta recuperando adesso (lo usa l'«orecchio» del DJ del suono)


def _metti_cassa(db: float) -> float | None:
    """Mette il volume della cassa vera (dB). Un PowerShell resta acceso e cambia il volume in un attimo.
    Restituisce il volume vero messo (la cassa Realtek va a scatti di 2 dB), o None se non riesce."""
    db = round(min(0.0, db), 1)
    with _cassa_blocco:
        if _cassa["db"] == db:
            return _cassa["vero"]
        p = _cassa["proc"]
        try:
            if p is None or p.poll() is not None:
                if time.time() - _cassa["errore_t"] < 60 or not CASSA_SCRIPT.exists():
                    return None
                p = subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(CASSA_SCRIPT),
                                      "-Nome", CASSA_NOME], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, text=True, creationflags=NASCOSTO)
                if not p.stdout.readline().startswith("pronto"):
                    raise RuntimeError("cassa vera non trovata")
                _cassa["proc"] = p
            p.stdin.write(f"{db}\n")
            p.stdin.flush()
            risposta = p.stdout.readline().split()
            if risposta[:1] != ["ok"]:
                raise RuntimeError("volume non cambiato")
            _cassa["db"], _cassa["vero"] = db, float(risposta[1].replace(",", "."))
            return _cassa["vero"]
        except Exception:
            _cassa["errore_t"] = time.time()
            _cassa["proc"] = _cassa["db"] = None
            if p:
                p.kill()
            return None


def _scrivi_regole(s: dict) -> None:
    giu = f"Preamp: {-_abbassa[0]:.1f} dB"          # la sfumatura del DJ: in fondo, dopo il compressore
    if not s["acceso"]:
        _scrivi_e_recupera(giu + "\n" if _abbassa[0] else "# Equalizzatore spento: suono normale\n", 0.0)
        return
    d = s.get("dj")
    if d:
        spinta = max([0.0, *d["bande"]]) + (2.5 if d["stereo"] == "largo" else 0)
        righe = ["# Scritto dal DJ del suono", f"Preamp: {s['volume'] + d['vol'] - spinta - 0.5:.1f} dB",
                 "GraphicEQ: " + "; ".join(f"{f} {g:.1f}" for f, g in zip(BANDE, d["bande"], strict=True))]
        if STEREO.get(d["stereo"]):
            righe.append(STEREO[d["stereo"]])
        comp = _riga_compressore(d["comp"])
        if comp:
            righe.append(comp)
    else:
        v = s["v"]
        # il volume generale scende quanto la spinta più alta: così i bassi al massimo non gracchiano (niente distorsione)
        spinta = max([0.0, *v.values(), *(x["db"] for x in s["ritocchi"])])
        if s["stereo"] == "largo":
            spinta += 2.5
        righe = ["# Scritto dalla web app (Suono del PC)", f"Preamp: {s['volume'] - spinta - 0.5:.1f} dB"]
        righe += [f"Filter: ON {FILTRO[k]} Gain {v[k]:.1f} dB" + (" Q 0.7" if k == "voci" else "") for k in CURSORI if v[k]]
        righe += [f"Filter: ON PK Fc {x['hz']} Hz Gain {x['db']:.1f} dB Q {x['q']:.2f}" for x in s["ritocchi"]]
        if STEREO[s["stereo"]]:
            righe.append(STEREO[s["stereo"]])
    if _abbassa[0]:
        righe.append(giu)
    _scrivi_e_recupera("\n".join(righe) + "\n", min(-CASSA_BASE, spinta + 0.5))


def _scrivi_e_recupera(testo: str, rec: float) -> None:
    """Scrive le regole e recupera sulla cassa vera quello che l'equalizzatore ha tolto.
    L'ordine evita un attimo di volume troppo alto: se la cassa deve scendere, scende prima delle regole nuove."""
    rec = max(0.0, rec)
    vero = None
    if rec < recupero[0]:
        vero = _metti_cassa(CASSA_BASE + rec)
    REGOLE.write_text(testo, encoding="utf-8")
    if rec >= recupero[0]:
        vero = _metti_cassa(CASSA_BASE + rec)
    recupero[0] = max(0.0, vero - CASSA_BASE) if vero is not None else 0.0


def sincronizza() -> None:
    """All'avvio: riscrive le regole, così anche il volume della cassa vera torna giusto (recupero del volume)."""
    try:
        _scrivi_regole(_leggi_stato())
    except OSError:
        pass


def collega() -> str:
    """Aggiunge una volta sola, in config.txt di Equalizer APO, la riga che legge le nostre regole."""
    cart = _cartella_apo()
    if not cart:
        return "manca"
    cfg = cart / "config.txt"
    testo = cfg.read_text(encoding="utf-8", errors="replace")
    vecchia = f"Include: {VECCHIE_REGOLE}"
    if _riga_include() in testo and vecchia not in testo:
        return "ok"
    if not REGOLE.exists():
        _scrivi_regole(_leggi_stato())
    righe = [r for r in testo.splitlines() if r.strip() not in (vecchia, _riga_include(), "# Web app Cartelle Spotify")]
    righe += ["# Web app Cartelle Spotify", _riga_include()]
    try:
        cfg.write_text("\n".join(righe) + "\n", encoding="utf-8")
    except PermissionError:
        return "permesso"
    return "ok"


def stato() -> dict:
    s = _leggi_stato()
    pronte = [{"id": k, "nome": p["nome"], **_pulisci(p)} for k, p in PRONTE.items()]
    return {**s, "collegato": collega(), "min": MIN_DB, "max": MAX_DB, "nomi_stereo": NOMI_STEREO,
            "pronte": pronte + [{**m, "mio": True} for m in s["mie"]]}


def imposta(corpo: dict) -> dict:
    """Dal telefono: {acceso} | {preset} | {v: {bassi, voci, acuti}} | {regolazione: {...}, preset} (Annulla)
    | {salva: nome} | {elimina: id} | {normale: true} (toglie volume, stereo e ritocchi)."""
    s = _leggi_stato()
    tutte = {k: {**_pulisci(p)} for k, p in PRONTE.items()} | {m["id"]: _pulisci(m) for m in s["mie"]}
    if "acceso" in corpo:
        s["acceso"] = bool(corpo["acceso"])
    if any(k in corpo for k in ("preset", "regolazione", "v", "normale")):
        s["dj"] = None                                        # tocca il proprietario: vince lui
    if corpo.get("preset") in tutte and "regolazione" not in corpo:
        s.update(tutte[corpo["preset"]], preset=corpo["preset"], acceso=True)
    elif isinstance(corpo.get("regolazione"), dict):          # Annulla: torna esattamente a prima
        s.update(_pulisci(corpo["regolazione"]), preset=str(corpo.get("preset") or ""))
        if "acceso" in corpo["regolazione"]:
            s["acceso"] = bool(corpo["regolazione"]["acceso"])
    elif isinstance(corpo.get("v"), dict):
        s["v"] = _pulisci({"v": corpo["v"]})["v"]
        s.update(preset="", acceso=True)
    if corpo.get("normale"):
        s.update(volume=0.0, stereo="normale", ritocchi=[], preset="")
    if corpo.get("salva"):
        nome = str(corpo["salva"]).strip()[:24] or "La mia"
        mid = "mio" + str(int(time.time() * 1000))
        s["mie"].append({"id": mid, "nome": nome, **_pulisci(s)})
        s["preset"] = mid
    if corpo.get("elimina"):
        s["mie"] = [m for m in s["mie"] if m["id"] != corpo["elimina"]]
        if s["preset"] == corpo["elimina"]:
            s["preset"] = ""
    _salva_stato(s)
    return stato()


ISTRUZIONI = """Regoli l'equalizzatore della cassa di un PC (Equalizer APO). L'utente scrive a parole che suono vuole.
Ti do la regolazione attuale. Rispondi SOLO con un oggetto JSON, senza altro testo, così:
{"regolazione": {"v": {"bassi": dB, "voci": dB, "acuti": dB}, "volume": dB, "stereo": "...", "ritocchi": [...]},
 "frase": "una o due frasi semplici in italiano, per un principiante, su cosa hai cambiato"}

Cosa puoi usare:
- "v": tre cursori da -12 a +12 dB. bassi = tutto sotto ~110 Hz; voci = zona larga intorno a 2000 Hz;
  acuti = tutto sopra ~6000 Hz.
- "volume": volume generale da -20 a +6 dB (0 = normale). Il programma abbassa già da solo il volume quanto serve
  per non far gracchiare il suono: non compensare tu.
- "stereo": "normale" | "largo" | "stretto" | "mono" | "scambia" (destra e sinistra invertite).
- "ritocchi": al massimo 4 correzioni fini, ognuna {"hz": frequenza, "db": da -8 a +8, "q": larghezza 0.3-4
  (alto = stretto)}. Per esempio il rimbombo sta tra 150 e 300 Hz, il suono "nasale" o "di scatola" tra 400 e 1000 Hz,
  il fastidio delle "s" tra 5000 e 8000 Hz. Usa i ritocchi solo se servono davvero.
Parti dalla regolazione attuale se l'utente chiede un cambiamento ("più", "meno"); ricomincia da zero se descrive
un suono nuovo. Non si possono fare eco, riverbero, effetto stanza, autotune o altri effetti che non sono qui:
in quel caso lascia la regolazione com'è (metti "regolazione": null) e dillo nella frase, proponendo cosa si può fare.
"""


def chiedi(testo: str) -> dict:
    """Claude legge la frase, la regolazione nuova si applica subito. Restituisce lo stato, la frase e
    la regolazione di prima (per Annulla)."""
    s = _leggi_stato()
    prima = {"acceso": s["acceso"], "v": s["v"], "volume": s["volume"], "stereo": s["stereo"], "ritocchi": s["ritocchi"]}
    attuale = prima if s["acceso"] else {"v": {k: 0 for k in CURSORI}, "volume": 0, "stereo": "normale", "ritocchi": []}
    prompt = ISTRUZIONI + "\nRegolazione attuale:\n" + json.dumps(attuale, ensure_ascii=False) + \
        "\n\nRichiesta dell'utente: " + testo[:300]
    try:
        r = subprocess.run([CLAUDE, "-p", "--output-format", "json"], input=prompt, capture_output=True, text=True,
                           encoding="utf-8", timeout=120, cwd=str(DATI), creationflags=NASCOSTO)
        risposta = json.loads(re.search(r"\{.*\}", json.loads(r.stdout).get("result", ""), re.S).group(0))
    except Exception as e:
        return {"stato": stato(), "frase": f"Claude non ha risposto ({str(e)[:60]}). Il suono è rimasto com'era.",
                "niente": True, "prima_preset": s["preset"], "prima": prima}
    frase = str(risposta.get("frase") or "")[:400]
    reg = risposta.get("regolazione")
    if not isinstance(reg, dict):
        return {"stato": stato(), "frase": frase or "Questo non si può fare.", "niente": True,
                "prima_preset": s["preset"], "prima": prima}
    prima_preset = s["preset"]
    s.update(_pulisci(reg), acceso=True, preset="", dj=None)
    _salva_stato(s)
    return {"stato": stato(), "frase": frase, "niente": False, "prima_preset": prima_preset, "prima": prima}

"""Equalizzatore del PC: cambia il suono che esce dalla cassa del PC, mentre esce. Non registra e non salva suoni.

Il "motore" è Equalizer APO (gratis, si installa una volta). Lui legge un file di regole e lo applica subito
appena cambia. Qui si scrive quel file (dati/equalizzatore_apo.txt, collegato a config.txt di Equalizer APO
con una riga "Include:") e si ricorda l'ultima regolazione (dati/equalizzatore.json): al riavvio del PC
il suono riparte com'era. "Spento" = file vuoto = suono normale.
"""
import json
import winreg
from pathlib import Path

from .percorsi import DATI

STATO = DATI / "equalizzatore.json"
REGOLE = DATI / "equalizzatore_apo.txt"
FREQ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
MIN_DB, MAX_DB = -12, 12

# Regolazioni pronte (dB per ognuna delle 10 bande). I ritocchi si fanno qui.
PRONTE = {
    "bassi": {"nome": "Bassi al massimo", "bande": [10, 10, 7, 2, 0, 0, 0, 0, 1, 1]},
    "voci_meno_acute": {"nome": "Voci meno acute", "bande": [0, 0, 0, 0, 0, -1, -3, -6, -5, -2]},
    "voci_chiare": {"nome": "Voci più chiare", "bande": [-2, -2, -2, -2, 0, 2, 4, 3, 1, 0]},
    "notte": {"nome": "Notte", "bande": [-8, -6, -3, -1, 0, 0, 0, -1, -2, -3]},
}


def _cartella_apo() -> Path | None:
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\EqualizerAPO") as k:
            p = Path(winreg.QueryValueEx(k, "ConfigPath")[0])
    except OSError:
        p = Path(r"C:\Program Files\EqualizerAPO\config")
    return p if (p / "config.txt").exists() else None


def _riga_include() -> str:
    return f"Include: {REGOLE}"


def _leggi_stato() -> dict:
    try:
        d = json.loads(STATO.read_text(encoding="utf-8"))
    except Exception:
        d = {}
    b = d.get("bande") if isinstance(d.get("bande"), list) and len(d.get("bande")) == len(FREQ) else [0] * len(FREQ)
    return {"acceso": bool(d.get("acceso")), "preset": d.get("preset") or "", "bande": [float(x) for x in b]}


def _scrivi_regole(s: dict) -> None:
    if not s["acceso"]:
        REGOLE.write_text("# Equalizzatore spento: suono normale\n", encoding="utf-8")
        return
    b = s["bande"]
    # il volume generale scende quanto la banda più alta: così i bassi al massimo non gracchiano (niente distorsione)
    pre = -max(0.0, max(b)) - 0.5
    REGOLE.write_text("# Scritto dalla web app (Equalizzatore del PC)\n"
                      f"Preamp: {pre:.1f} dB\n"
                      "GraphicEQ: " + "; ".join(f"{f} {g:.1f}" for f, g in zip(FREQ, b)) + "\n", encoding="utf-8")


def collega() -> str:
    """Aggiunge una volta sola, in config.txt di Equalizer APO, la riga che legge le nostre regole."""
    cart = _cartella_apo()
    if not cart:
        return "manca"
    cfg = cart / "config.txt"
    testo = cfg.read_text(encoding="utf-8", errors="replace")
    if _riga_include() in testo:
        return "ok"
    if not REGOLE.exists():
        _scrivi_regole(_leggi_stato())
    try:
        with cfg.open("a", encoding="utf-8") as f:
            f.write(("" if testo.endswith("\n") or not testo else "\n") + "# Web app Cartelle Spotify\n" + _riga_include() + "\n")
    except PermissionError:
        return "permesso"
    return "ok"


def stato() -> dict:
    s = _leggi_stato()
    return {**s, "collegato": collega(), "frequenze": FREQ, "min": MIN_DB, "max": MAX_DB,
            "pronte": [{"id": k, **v} for k, v in PRONTE.items()]}


def imposta(corpo: dict) -> dict:
    s = _leggi_stato()
    if "acceso" in corpo:
        s["acceso"] = bool(corpo["acceso"])
    if corpo.get("preset") in PRONTE:
        s.update(preset=corpo["preset"], bande=[float(x) for x in PRONTE[corpo["preset"]]["bande"]], acceso=True)
    elif isinstance(corpo.get("bande"), list) and len(corpo["bande"]) == len(FREQ):
        s.update(preset="", bande=[max(MIN_DB, min(MAX_DB, round(float(x) * 2) / 2)) for x in corpo["bande"]], acceso=True)
    STATO.write_text(json.dumps(s), encoding="utf-8")
    _scrivi_regole(s)
    return stato()

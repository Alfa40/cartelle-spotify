"""Servizio del DJ AI sul PC.

- Risponde all'app Cartelle sull'iPhone (tramite Tailscale, solo dai tuoi dispositivi) su http://127.0.0.1:8790.
- Ogni minuto guarda se ci sono richieste nella cartella privata GitHub Alfa40/dj-coda (fatte col PC spento).
- Fa i remix uno alla volta, passando dalla coda dei lavori pesanti del PC.

Si avvia da solo all'accensione (Utilità di pianificazione, attività "DJ AI").
"""
import base64
import json
import re
import subprocess
import sys
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

if sys.stdout:  # con pythonw (senza finestra) non c'è uscita
    sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).parent))
from motore import libreria, preset as presets, progetto as progetti, rendi  # noqa: E402
from motore.percorsi import ANALISI, DATI, REMIX  # noqa: E402

PORTA = 8790
CHIAVE = (DATI / "servizio_chiave.txt").read_text(encoding="utf-8").strip()
REPO = "Alfa40/dj-coda"
RICHIESTE = DATI / "richieste.json"
LOG = DATI / "servizio.log"
PYTHON = str(Path(sys.executable).with_name("python.exe"))
DJ = str(Path(__file__).with_name("dj.py"))
CODA = r"C:\Progetti\coda\coda.mjs"
NASCOSTO = 0x08000000 if sys.platform == "win32" else 0  # niente finestre nere che si aprono
ORIGINI = re.compile(r"^(https://alfa40\.github\.io|http://127\.0\.0\.1(:\d+)?|http://localhost(:\d+)?)$")
CARTELLA = Path.home() / "Desktop" / "Brani per il DJ AI"
lock = threading.Lock()
da_preparare: list[str] = []
sveglia = threading.Event()
sveglia_ordina = threading.Event()     # brani nuovi da ordinare


def log(msg: str) -> None:
    riga = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    if sys.stdout:
        print(riga, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(riga + "\n")


# ---------------------------------------------------------------- richieste
def leggi() -> list[dict]:
    return json.loads(RICHIESTE.read_text(encoding="utf-8")) if RICHIESTE.exists() else []


def scrivi(r: list[dict]) -> None:
    RICHIESTE.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")


def aggiungi(req: dict, origine: str) -> dict:
    with lock:
        tutte = leggi()
        rid = str(req.get("id") or uuid.uuid4().hex[:10])
        if any(x["id"] == rid for x in tutte):
            return next(x for x in tutte if x["id"] == rid)
        x = {"id": rid, "preset": req.get("preset"), "brano": req.get("brano"), "con": req.get("con"),
             "nota": req.get("nota", ""), "stato": "in coda", "origine": origine,
             "ricevuta": time.strftime("%Y-%m-%dT%H:%M:%S")}
        if isinstance(req.get("progetto_dati"), dict):
            x["progetto"] = progetti.salva(dict(req["progetto_dati"]))
            x["preset"] = "studio"
        tutte.append(x)
        scrivi(tutte)
    log(f"Nuova richiesta {rid} ({origine}): {x['preset']} {x['brano']}")
    sveglia.set()
    return x


def aggiorna(rid: str, **campi) -> None:
    with lock:
        tutte = leggi()
        for x in tutte:
            if x["id"] == rid:
                x.update(campi)
        scrivi(tutte)


def _trova(b: dict | str | None) -> dict | None:
    """Il brano può essere un id della libreria oppure un brano di Spotify {titolo, artisti, isrc}."""
    if not b:
        return None
    brani = libreria.leggi_indice()
    if isinstance(b, str):
        esatto = next((x for x in brani if x["id"] == b), None)
        if esatto or len(b) < 4:
            return esatto
        try:
            return libreria.trova(b)
        except LookupError:
            return None
    if b.get("id"):
        hit = next((x for x in brani if x["id"] == b["id"]), None)
        if hit:
            return hit
    if b.get("isrc"):
        hit = next((x for x in brani if x.get("isrc") and x["isrc"].upper() == b["isrc"].upper()), None)
        if hit:
            return hit
    norm = lambda s: re.sub(r"[^a-z0-9]+", " ", re.sub(r"\(.*?\)|\[.*?\]|feat\..*", "", (s or "").lower())).strip()
    t = norm(b.get("titolo"))
    artisti = [norm(a) for a in b.get("artisti", [])]
    for x in brani:
        if norm(x["titolo"]) == t and (not artisti or any(a and a in norm(x["artista"]) for a in artisti)):
            return x
    return None


def esegui(x: dict) -> None:
    if x.get("progetto"):
        aggiorna(x["id"], stato="in lavorazione")
        cmd = f'"{PYTHON}" -W ignore "{DJ}" progetto {x["progetto"]}'
        t = time.time()
        r = subprocess.run(["node", CODA, "--ram=8", "--gruppo=gpu", "--", cmd], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", creationflags=NASCOSTO)
        fatto = re.search(r"dati/remix/(\S+\.m4a)", r.stdout or "")
        if r.returncode == 0 and fatto:
            rem = next((v for v in rendi.leggi_indice() if v["file"] == fatto.group(1)), None)
            aggiorna(x["id"], stato="fatto", remix=rem["id"] if rem else None, secondi=round(time.time() - t))
            log(f"Progetto {x['progetto']} fatto in {time.time() - t:.0f} s")
        else:
            err = (r.stderr or r.stdout or "").strip().splitlines()[-1:] or ["errore sconosciuto"]
            aggiorna(x["id"], stato="errore", messaggio=err[0][:300])
            log(f"Progetto {x['progetto']} errore: {err[0][:300]}")
        return
    b = _trova(x["brano"])
    con = _trova(x["con"]) if x.get("con") else None
    mancano = [d for d, v in ((x["brano"], b), (x.get("con"), con)) if d and v is None]
    if mancano:
        nomi = [m if isinstance(m, str) else f"{', '.join(m.get('artisti', []))} – {m.get('titolo')}" for m in mancano]
        aggiorna(x["id"], stato="manca", messaggio="Non è ancora nella libreria: " + "; ".join(nomi))
        log(f"Richiesta {x['id']}: manca {nomi}")
        return
    aggiorna(x["id"], stato="in lavorazione")
    cmd = f'"{PYTHON}" -W ignore "{DJ}" fai {x["preset"]} {b["id"]}' + (f" --con {con['id']}" if con else "")
    if x.get("nota"):
        nf = DATI / "note" / f"{x['id']}.txt"
        nf.parent.mkdir(exist_ok=True)
        nf.write_text(x["nota"], encoding="utf-8")
        cmd += f' --nota-file "{nf}"'
        aggiorna(x["id"], stato="in lavorazione", messaggio="Claude legge le tue indicazioni…")
    t = time.time()
    r = subprocess.run(["node", CODA, "--ram=8", "--gruppo=gpu", "--", cmd], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", creationflags=NASCOSTO)
    fatto = re.search(r"dati/remix/(\S+\.m4a)", r.stdout or "")
    if r.returncode == 0 and fatto:
        rem = next((v for v in rendi.leggi_indice() if v["file"] == fatto.group(1)), None)
        aggiorna(x["id"], stato="fatto", remix=rem["id"] if rem else None, secondi=round(time.time() - t),
                 messaggio=(rem or {}).get("spiegazione", ""))
        log(f"Richiesta {x['id']} fatta in {time.time() - t:.0f} s")
    else:
        errore = (r.stderr or r.stdout or "").strip().splitlines()[-1:] or ["errore sconosciuto"]
        aggiorna(x["id"], stato="errore", messaggio=errore[0][:300])
        log(f"Richiesta {x['id']} errore: {errore[0][:300]}")


def prepara(bid: str) -> None:
    cmd = f'"{PYTHON}" -W ignore "{DJ}" prepara {bid}'
    r = subprocess.run(["node", CODA, "--ram=8", "--gruppo=gpu", "--", cmd], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", creationflags=NASCOSTO)
    riga = next((x for x in (r.stdout or "").splitlines() if x.startswith("Pronto")), (r.stderr or "errore").strip()[-200:])
    log(f"Preparazione {bid}: {riga}")
    b = next((x for x in libreria.leggi_indice() if x["id"] == bid), None)
    if b:
        try:
            anteprima(b)
        except Exception as e:
            log(f"Anteprima {bid}: {str(e)[:150]}")


def anteprime_mancanti() -> None:
    """All'avvio: prepara le versioni leggere che mancano, così l'ascolto dal telefono parte subito."""
    for b in libreria.leggi_indice():
        try:
            anteprima(b)
        except Exception as e:
            log(f"Anteprima {b['id']}: {str(e)[:150]}")


def lavoratore() -> None:
    while True:
        prossima = next((x for x in leggi() if x["stato"] == "in coda"), None)
        if prossima:
            try:
                esegui(prossima)
            except Exception as e:
                aggiorna(prossima["id"], stato="errore", messaggio=str(e)[:300])
                log(traceback.format_exc())
            continue
        if da_preparare:                       # quando non ci sono remix da fare, si preparano i brani nuovi
            prepara(da_preparare.pop(0))
            continue
        sveglia.wait(30)
        sveglia.clear()


def ordina_cerca() -> None:
    """Musica di Spotify da ordinare: cerca e scarica le anteprime su iTunes, una ricerca ogni 3 secondi."""
    from motore import ordina
    while True:
        try:
            if not ordina.da_cercare() or not ordina.scarica_prossime(10, log=log):
                sveglia_ordina.wait(120)
                sveglia_ordina.clear()
        except Exception as e:
            log(f"Ordina (ricerca): {str(e)[:200]}")
            time.sleep(60)


def ordina_controlla() -> None:
    """Claude controlla genere e lingua di ogni artista (e i brani che fanno eccezione), a gruppi."""
    from motore import ordina
    time.sleep(90)
    while True:
        try:
            if ordina._gruppi_controllo():
                ordina.controlla_tutti(log=log)
        except Exception as e:
            log(f"Ordina (controllo): {str(e)[:200]}")
        time.sleep(600)


def ordina_ascolta() -> None:
    """Quando ci sono abbastanza anteprime (o non se ne cercano più), le ascolta tutte dalla coda dei lavori."""
    from motore import ordina
    while True:
        try:
            n = len(ordina.da_ascoltare())
            if n >= 40 or (n and not ordina.da_cercare()):
                cmd = f'"{PYTHON}" -W ignore "{DJ}" ordina'
                r = subprocess.run(["node", CODA, "--ram=6", "--gruppo=gpu", "--nome=ascolto anteprime", "--", cmd],
                                   capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=NASCOSTO)
                righe = [x for x in (r.stdout or "").splitlines() if x.startswith("Ascoltate")]
                log(f"Ordina: {righe[-1] if righe else (r.stderr or 'errore').strip()[-200:]}")
                if r.returncode:
                    time.sleep(600)
                continue
        except Exception as e:
            log(f"Ordina (ascolto): {str(e)[:200]}")
        time.sleep(60)


def guarda_cartella() -> None:
    """Importa da solo i file messi nella cartella "Brani per il DJ AI" sul desktop."""
    fatti = CARTELLA / "Già importati"
    fatti.mkdir(parents=True, exist_ok=True)
    leggimi = CARTELLA / "LEGGIMI.txt"
    if not leggimi.exists():
        leggimi.write_text(
            "Metti qui i brani comprati o copiati dai tuoi CD (mp3, flac, m4a, wav...), anche in sottocartelle.\n"
            "Il PC li aggiunge da solo alla libreria del DJ AI e li sposta in 'Già importati'.\n"
            "Solo file avuti in modo legale, per uso personale.\n", encoding="utf-8")
    while True:
        try:
            adesso = time.time()
            nuovi = [f for f in CARTELLA.rglob("*") if f.is_file() and f.suffix.lower() in libreria.ESTENSIONI
                     and fatti not in f.parents and adesso - f.stat().st_mtime > 15]   # 15 s: copia finita
            for f in nuovi:
                importati = libreria.importa(f)
                dest = fatti / f.relative_to(CARTELLA)
                dest.parent.mkdir(parents=True, exist_ok=True)
                f.replace(dest)
                for b in importati:
                    log(f"Importato dalla cartella: {b['artista']} – {b['titolo']}")
                    da_preparare.append(b["id"])
                    sveglia.set()
        except Exception as e:
            log(f"Cartella brani: {str(e)[:200]}")
        time.sleep(60)


# ---------------------------------------------------------------- coda su GitHub
def gh(*args: str) -> str:
    return subprocess.run(["gh", "api", *args], capture_output=True, text=True, encoding="utf-8", check=True,
                          creationflags=NASCOSTO).stdout


def controlla_github() -> None:
    while True:
        try:
            files = json.loads(gh(f"repos/{REPO}/contents/richieste"))
            for f in files:
                if not f["name"].endswith(".json"):
                    continue
                d = json.loads(gh(f"repos/{REPO}/contents/richieste/{f['name']}"))
                req = json.loads(base64.b64decode(d["content"]).decode("utf-8"))
                aggiungi(req, "github")
                gh("-X", "DELETE", f"repos/{REPO}/contents/richieste/{f['name']}",
                   "-f", "message=Richiesta presa dal PC", "-f", f"sha={d['sha']}")
        except Exception as e:
            log(f"GitHub non raggiungibile: {str(e)[:200]}")
        time.sleep(60)


# ---------------------------------------------------------------- anteprime per il telefono
ANTEPRIME = DATI / "anteprime"


def anteprima(b: dict) -> Path:
    """Versione leggera del brano (AAC 128k) da ascoltare sul telefono mentre lo si sceglie."""
    ANTEPRIME.mkdir(exist_ok=True)
    f = ANTEPRIME / f"{b['id']}.m4a"
    if not f.exists():
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(libreria.percorso(b)), "-vn", "-ac", "2",
                        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(f)],
                       check=True, creationflags=NASCOSTO)
    return f


def dettagli(bid: str) -> dict:
    """Quello che serve allo Studio per un brano: tempo, battute, ritornello, strofe, testo."""
    from motore import analisi, voce
    b = next((x for x in libreria.leggi_indice() if x["id"] == bid), None)
    if not b:
        return {"errore": "non trovato"}
    a = analisi.analizza(b)
    out = {k: a.get(k) for k in ("bpm", "battuta", "primo_tempo", "battute", "durata", "tonica", "minore", "nota", "camelot")}
    out.update(id=bid, titolo=b["titolo"], artista=b["artista"], genere=b.get("genere_tuo") or b.get("genere", ""))
    try:
        dv = voce.analizza_voce(b, a)
        out.update(ritornello=dv.get("ritornello"), strofe=dv.get("strofe", []), righe=dv.get("righe", [])[:200])
        from motore import testo
        tx = testo.trascrivi(b)
        out["parole"] = [{"i": i, "p": w["p"], "da": w["da"], "a": w["a"]} for i, w in enumerate(tx.get("parole", []))]
    except Exception as e:
        out.update(ritornello=None, strofe=[], righe=[], errore_voce=str(e)[:120])
    return out


def analisi_pezzo(bid: str, parte: str, da: float, a: float) -> dict:
    """Per un pezzo: le note cantate (voce) oppure i colpi/note (strumenti), con i tempi del brano originale."""
    import numpy as np
    import librosa
    from motore import stem
    from motore.percorsi import ANALISI as AN
    b = next((x for x in libreria.leggi_indice() if x["id"] == bid), None)
    if not b or a <= da:
        return {"note": [], "colpi": []}
    da, a = max(0.0, round(da, 2)), round(a, 2)
    cart = AN / "pezzi"
    cart.mkdir(exist_ok=True)
    f = cart / f"{bid}.{parte}.{da:.2f}-{a:.2f}{'.v2' if parte == 'bass' else ''}.json"   # v2: il basso ha anche le note
    if f.exists():
        return json.loads(f.read_text(encoding="utf-8"))
    sr = 22050
    if parte == "mix":
        y, _ = librosa.load(str(libreria.percorso(b)), sr=sr, mono=True, offset=da, duration=a - da)
    else:
        stem.separa(b)
        y, _ = librosa.load(str(stem.cartella(b) / f"{parte}.flac"), sr=sr, mono=True, offset=da, duration=a - da)
    out = {"note": [], "colpi": []}
    if parte in ("vocals", "bass"):   # note con la loro altezza: voce e basso suonano una nota alla volta
        fmin, fmax, fl = (70, 1000, 2048) if parte == "vocals" else (30, 400, 4096)
        f0, voiced, _ = librosa.pyin(y, fmin=fmin, fmax=fmax, sr=sr, frame_length=fl, hop_length=256)
        tempi = librosa.times_like(f0, sr=sr, hop_length=256)
        midi = np.where(voiced, librosa.hz_to_midi(np.nan_to_num(f0, nan=1.0)), np.nan)
        cur = None
        for t, m in zip(tempi, midi):
            if np.isnan(m):
                if cur and t - cur["ultimo"] > 0.06:
                    out["note"].append(cur); cur = None
                continue
            r = int(round(m))
            if cur and abs(r - cur["midi"]) <= 0 and t - cur["ultimo"] <= 0.06:
                cur["ultimo"] = t; cur["a"] = t
            else:
                if cur:
                    out["note"].append(cur)
                cur = {"da": t, "a": t, "ultimo": t, "midi": r}
        if cur:
            out["note"].append(cur)
        out["note"] = [{"da": round(da + x["da"], 3), "a": round(da + x["a"] + 0.03, 3), "midi": x["midi"]}
                       for x in out["note"] if x["a"] - x["da"] >= 0.09]
    if parte != "vocals":
        on = librosa.onset.onset_detect(y=y, sr=sr, hop_length=256, units="time", backtrack=True)
        rms = librosa.feature.rms(y=y, hop_length=256)[0]
        tt = list(on) + [len(y) / sr]
        mx = float(rms.max() or 1)
        for i in range(len(on)):
            fr = int(tt[i] * sr / 256)
            out["colpi"].append({"da": round(da + tt[i], 3), "a": round(da + tt[i + 1], 3),
                                 "forza": round(float(rms[fr:fr + 8].max(initial=0)) / mx, 3)})
    f.write_text(json.dumps(out), encoding="utf-8")
    return out


def parte_leggera(bid: str, parte: str) -> Path | None:
    """Parte separata (voce, batteria, basso, resto) in versione leggera per ascoltarla sul telefono."""
    from motore import stem
    b = next((x for x in libreria.leggi_indice() if x["id"] == bid), None)
    if not b:
        return None
    if parte == "mix":
        return anteprima(b)
    cart = ANTEPRIME / "parti"
    cart.mkdir(parents=True, exist_ok=True)
    f = cart / f"{bid}.{parte}.m4a"
    if not f.exists():
        stem.separa(b)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(stem.cartella(b) / f"{parte}.flac"), "-ac", "2",
                        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", str(f)], check=True, creationflags=NASCOSTO)
    return f


def pezzo_leggero(bid: str, parte: str, da: float, a: float) -> Path | None:
    """Solo il pezzo che serve (es. i 15 secondi del ritornello), mono e leggero: si scarica in un attimo."""
    b = next((x for x in libreria.leggi_indice() if x["id"] == bid), None)
    if not b:
        return None
    da, a = max(0.0, round(da, 2)), round(a, 2)
    if a <= da:
        return None
    cart = ANTEPRIME / "pezzi"
    cart.mkdir(parents=True, exist_ok=True)
    f = cart / f"{bid}.{parte}.{da:.2f}-{a:.2f}.m4a"
    with _blocco_file(f):                 # due richieste uguali insieme: la seconda aspetta la prima
        if not f.exists():
            _crea_pezzo(b, parte, da, a, f)
    return f


_BLOCCHI: dict = {}
_BLOCCHI_LOCK = threading.Lock()


def _blocco_file(f: Path):
    with _BLOCCHI_LOCK:
        return _BLOCCHI.setdefault(str(f), threading.Lock())


def _crea_pezzo(b: dict, parte: str, da: float, a: float, f: Path) -> None:
    from motore import stem
    if parte == "mix":
        sorgente = libreria.percorso(b)
    else:
        stem.separa(b)
        sorgente = stem.cartella(b) / f"{parte}.flac"
    tmp = f.with_suffix(f".{threading.get_ident()}.tmp.m4a")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{da:.3f}", "-to", f"{a:.3f}", "-i", str(sorgente),
                    "-ac", "1", "-c:a", "aac", "-b:a", "80k", "-movflags", "+faststart", str(tmp)],
                   check=True, creationflags=NASCOSTO)
    tmp.replace(f)


# ---------------------------------------------------------------- web
class Gestore(BaseHTTPRequestHandler):
    def log_message(self, *a):  # niente righe per ogni richiesta
        pass

    def _cors(self):
        o = self.headers.get("Origin", "")
        if ORIGINI.match(o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Chiave, Range")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Expose-Headers", "Content-Length, Content-Range")

    def _json(self, dati, stato=200):
        corpo = json.dumps(dati, ensure_ascii=False).encode("utf-8")
        self.send_response(stato)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corpo)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _autorizzato(self) -> bool:
        from urllib.parse import parse_qs
        k = parse_qs(urlparse(self.path).query).get("k", [""])[0]
        if self.headers.get("X-Chiave") == CHIAVE or k == CHIAVE:
            return True
        self._json({"errore": "chiave mancante o sbagliata"}, 401)
        return False

    def do_GET(self):
        try:
            self._get()
        except Exception as e:
            log(f"Errore GET {self.path}: {e}")
            self._json({"errore": str(e)[:200]}, 500)

    def do_POST(self):
        try:
            self._post()
        except Exception as e:
            log(f"Errore POST {self.path}: {e}")
            self._json({"errore": str(e)[:200]}, 500)

    def _get(self):
        p = urlparse(self.path).path
        if p == "/api/stato":
            return self._json({"ok": True, "versione": 1})
        if not self._autorizzato():
            return
        if p == "/api/brani":
            out = []
            for b in libreria.leggi_indice():
                x = {k: b.get(k) for k in ("id", "titolo", "artista", "album", "anno", "durata", "isrc", "genere")}
                if b.get("genere_tuo"):
                    x["genere"] = b["genere_tuo"]
                for nome, fz in (("voce", lambda d: {"ritornello_da": (d.get("ritornello") or {}).get("da"),
                                                     "ha_ritornello": bool(d.get("ritornello"))}),
                                 ("", lambda d: {"bpm": d.get("bpm"), "camelot": d.get("camelot"), "nota": d.get("nota")}),
                                 ("testo", lambda d: {"lingua": d.get("lingua", ""), "parole": len(d.get("parole", []))})):
                    fa = ANALISI / (f"{b['id']}.{nome}.json" if nome else f"{b['id']}.json")
                    if fa.exists():
                        try:
                            x.update(fz(json.loads(fa.read_text(encoding="utf-8"))))
                        except ValueError:
                            pass
                out.append(x)
            return self._json(out)
        if p == "/api/preset":
            base = {f.stem for f in presets.PRESET_BASE.glob("*.json")}
            return self._json([{"id": k, "nome": v.get("nome", k), "descrizione": v.get("descrizione", ""), "tipo": v["tipo"],
                                "canzoni": v.get("canzoni", 2 if v["tipo"] == "mashup" else 1), "tuo": k not in base}
                               for k, v in presets.elenco().items()])
        if p == "/api/remix":
            return self._json(rendi.leggi_indice())
        if p == "/api/ordina":
            from motore import ordina
            return self._json(ordina.stato())
        if p == "/api/eq":
            from motore import equalizzatore
            return self._json(equalizzatore.stato())
        if p == "/api/scopri":
            from motore import scopri
            return self._json(scopri.elenco())
        if p == "/api/dalpc":
            from motore import dalpc
            return self._json(dalpc.stato())
        if p == "/api/dalpc/suono":
            from motore import dj_suono
            return self._json(dj_suono.stato())
        if p == "/api/dalpc/festa":
            from motore import festa
            return self._json(festa.stato())
        m = re.match(r"^/api/scopri/(\w+)$", p)
        if m:
            from motore import scopri
            x = scopri.risultato(m.group(1))
            return self._json(x) if x else self._json({"errore": "non trovato"}, 404)
        if p == "/api/richieste":
            return self._json(leggi()[-100:])
        m = re.match(r"^/api/audio/([\w\-]+\.m4a)$", p)
        if m:
            return self._file(REMIX / unquote(m.group(1)))
        m = re.match(r"^/api/versione/([\w\-]+)$", p)
        if m:
            try:
                return self._json(progetti.versione(m.group(1)))
            except FileNotFoundError:
                return self._json({"errore": "versione non trovata"}, 404)
        m = re.match(r"^/api/progetto/([\w\-]+)$", p)
        if m:
            try:
                return self._json(progetti.carica(m.group(1)))
            except FileNotFoundError:
                return self._json({"errore": "progetto non trovato"}, 404)
        m = re.match(r"^/api/brano/([\w\-]+)/pezzo$", p)
        if m:
            from urllib.parse import parse_qs
            q = parse_qs(urlparse(self.path).query)
            return self._json(analisi_pezzo(m.group(1), q.get("parte", ["vocals"])[0], float(q["da"][0]), float(q["a"][0])))
        m = re.match(r"^/api/brano/([\w\-]+)/dettagli$", p)
        if m:
            return self._json(dettagli(m.group(1)))
        m = re.match(r"^/api/parte/([\w\-]+)/(vocals|drums|bass|other|mix)\.m4a$", p)
        if m:
            from urllib.parse import parse_qs
            q = parse_qs(urlparse(self.path).query)
            if "da" in q and "a" in q:
                return self._file(pezzo_leggero(m.group(1), m.group(2), float(q["da"][0]), float(q["a"][0])))
            return self._file(parte_leggera(m.group(1), m.group(2)))
        m = re.match(r"^/api/anteprima/([\w\-]+)\.m4a$", p)
        if m:
            b = next((x for x in libreria.leggi_indice() if x["id"] == m.group(1)), None)
            if not b:
                return self._json({"errore": "non trovato"}, 404)
            return self._file(anteprima(b))
        self._json({"errore": "non trovato"}, 404)

    def _file(self, f: Path):
        if not f or not f.exists():
            return self._json({"errore": "non trovato"}, 404)
        dati = f.read_bytes()
        inizio, fine, stato = 0, len(dati) - 1, 200
        rng = re.match(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if rng and (rng.group(1) or rng.group(2)):
            if rng.group(1):
                inizio = int(rng.group(1))
                fine = min(int(rng.group(2)) if rng.group(2) else len(dati) - 1, len(dati) - 1)
            else:                                   # "bytes=-N": gli ultimi N byte
                inizio = max(0, len(dati) - int(rng.group(2)))
            stato = 206
        self.send_response(stato)
        self._cors()
        self.send_header("Content-Type", "audio/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "private, max-age=86400")
        self.send_header("Content-Length", str(fine - inizio + 1))
        if stato == 206:
            self.send_header("Content-Range", f"bytes {inizio}-{fine}/{len(dati)}")
        self.end_headers()
        self.wfile.write(dati[inizio:fine + 1])

    def _post(self):
        if not self._autorizzato():
            return
        p = urlparse(self.path).path
        lung = int(self.headers.get("Content-Length") or 0)
        try:
            grezzo = self.rfile.read(lung) or b"{}"
            try:
                testo = grezzo.decode("utf-8")
            except UnicodeDecodeError:
                testo = grezzo.decode("cp1252", errors="replace")
            corpo = json.loads(testo)
        except ValueError:
            return self._json({"errore": "richiesta non valida"}, 400)
        m = re.match(r"^/api/brano/([\w\-]+)/genere$", p)
        if m:
            brani = libreria.leggi_indice()
            b = next((x for x in brani if x["id"] == m.group(1)), None)
            if not b:
                return self._json({"errore": "non trovato"}, 404)
            b["genere_tuo"] = str(corpo.get("genere", ""))[:80]
            libreria._salva_indice(brani)
            return self._json({"ok": True})
        if p == "/api/progetto":
            pr = corpo.get("progetto")
            if not isinstance(pr, dict) or not pr.get("blocchi"):
                return self._json({"errore": "progetto non valido"}, 400)
            return self._json({"id": progetti.salva(dict(pr))})
        if p == "/api/preset/da-progetto":
            pr = corpo.get("progetto")
            nome = str(corpo.get("nome", "")).strip()[:40]
            if not isinstance(pr, dict) or not pr.get("blocchi") or not nome:
                return self._json({"errore": "servono progetto e nome"}, 400)
            m = progetti.a_modello(pr)
            pid = "mio-" + (re.sub(r"[^a-z0-9]+", "-", nome.lower()).strip("-") or "mix")
            presets.salva_utente(pid, {"nome": nome, "descrizione": str(corpo.get("descrizione", ""))[:160] or
                                       f"Fatto da te nello Studio ({len(pr['blocchi'])} blocchi)",
                                       "tipo": "modello", "canzoni": m["canzoni"], "progetto": m["modello"]})
            return self._json({"id": pid, "canzoni": m["canzoni"]})
        m = re.match(r"^/api/remix/([\w\-]+)/togli$", p)
        if m:
            # tolto dall'app: il file non si cancella, va nel cestino (dati/remix/cestino) e si può recuperare
            return self._json(rendi.togli(m.group(1)))
        m = re.match(r"^/api/preset/([\w\-]+)/togli$", p)
        if m:
            base = {f.stem for f in presets.PRESET_BASE.glob("*.json")}
            if m.group(1) in base:
                return self._json({"errore": "le impostazioni di base non si eliminano"}, 400)
            f = presets.PRESET_UTENTE / f"{m.group(1)}.json"
            if f.exists():
                f.unlink()
            return self._json({"ok": True})
        if p == "/api/progetto/claude":
            from motore import claude_dj
            nuovo, spieg = claude_dj.interpreta_progetto(str(corpo.get("nota", "")), corpo.get("progetto") or {})
            return self._json({"progetto": nuovo, "spiegazione": spieg})
        if p == "/api/eq":
            from motore import dj_suono, equalizzatore
            dj_suono.mano()                  # il proprietario tocca l'equalizzatore: vince lui fino al brano dopo
            return self._json(equalizzatore.imposta(corpo))
        if p == "/api/eq/chiedi":
            from motore import dj_suono, equalizzatore
            dj_suono.mano()
            return self._json(equalizzatore.chiedi(str(corpo.get("testo", ""))))
        if p == "/api/dalpc/suono":
            from motore import dj_suono
            return self._json(dj_suono.imposta(corpo))
        if p == "/api/dalpc/festa":
            from motore import festa
            return self._json(festa.azione(corpo))
        if p == "/api/scopri":
            from motore import scopri
            return self._json({"id": scopri.avvia(corpo, log=log)})
        if p == "/api/dalpc/telefono":
            from motore import dalpc
            return self._json(dalpc.telefono(corpo))
        if p == "/api/dalpc":
            from motore import dalpc
            return self._json(dalpc.azione(corpo))
        if p == "/api/ordina":
            from motore import ordina
            nuovi = ordina.aggiungi(list(corpo.get("brani") or []))
            sveglia_ordina.set()
            return self._json({"nuovi": nuovi, **{k: v for k, v in ordina.stato().items() if k != "brani"}})
        if p == "/api/richiesta":
            if not corpo.get("preset") or not corpo.get("brano"):
                return self._json({"errore": "servono preset e brano"}, 400)
            return self._json(aggiungi(corpo, "telefono"))
        self._json({"errore": "non trovato"}, 404)


def main() -> None:
    # Le richieste rimaste a metà (PC spento durante il lavoro) ripartono.
    with lock:
        tutte = leggi()
        for x in tutte:
            if x["stato"] == "in lavorazione":
                x["stato"] = "in coda"
        scrivi(tutte)
    threading.Thread(target=lavoratore, daemon=True).start()
    threading.Thread(target=controlla_github, daemon=True).start()
    threading.Thread(target=guarda_cartella, daemon=True).start()
    threading.Thread(target=anteprime_mancanti, daemon=True).start()
    threading.Thread(target=ordina_cerca, daemon=True).start()
    threading.Thread(target=ordina_ascolta, daemon=True).start()
    threading.Thread(target=ordina_controlla, daemon=True).start()
    from motore import dalpc
    dalpc.avvia(log)                     # «Dal PC»: giro delle 5, ascolti ogni ora, lavori chiesti dal telefono
    from motore import dj_suono
    dj_suono.avvia(log)                  # «DJ del suono»: l'equalizzatore cambia per ogni canzone che suona sul PC
    from motore import equalizzatore
    threading.Thread(target=equalizzatore.sincronizza, daemon=True).start()   # regole e cassa vera allineate all'avvio
    try:
        libreria.aggiorna_generi()
    except Exception as e:
        log(f"Generi: {e}")
    log(f"DJ AI in ascolto su 127.0.0.1:{PORTA}")
    ThreadingHTTPServer(("127.0.0.1", PORTA), Gestore).serve_forever()


if __name__ == "__main__":
    main()

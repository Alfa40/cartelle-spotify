"""Ordina la musica di Spotify in tante piccole playlist (genere → lingua → artista → mood).

Spotify non dà più l'audio né le caratteristiche dei brani alle app nuove. Per ogni brano il PC cerca su iTunes
(solo artista e titolo) l'anteprima pubblica di 30 secondi, la ascolta e la cancella subito dopo:
- lingua: Whisper sulla voce separata da Demucs (se la voce quasi non c'è → strumentale);
- energia, ritmo, tonalità maggiore/minore, quanto è "da ballare", quanto è dura/distorta: librosa.
Restano solo questi numeri, in dati/ordina. Il mood lo decide il telefono confrontando i brani tra loro.

Due metà:
- il servizio (leggero, sempre acceso) cerca e scarica le anteprime: scarica_prossime();
- il lavoro pesante (dalla coda, sulla scheda video) le ascolta tutte insieme: python dj.py ordina.
"""
import hashlib
import json
import os
import re
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from .percorsi import DATI

CART = DATI / "ordina"
ANTE = CART / "anteprime"
RICHIESTI = CART / "richiesti.json"     # brani mandati dal telefono {uri: {t, a, ms}}
TROVATI = CART / "trovati.json"         # ricerca su iTunes {uri: {file | None, g: genere iTunes}} (lo scrive il servizio)
RISULTATI = CART / "risultati.json"     # ascolto {uri: {...numeri}} (lo scrive il lavoro pesante)
VERSIONE = 1
PAUSA = 3.2                             # iTunes accetta circa 20 ricerche al minuto

for p in (CART, ANTE):
    p.mkdir(parents=True, exist_ok=True)


def leggi(f: Path) -> dict:
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def scrivi(f: Path, d: dict) -> None:
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, f)


def aggiungi(brani: list[dict]) -> int:
    """Brani dal telefono: [{uri, t (titolo), a (artista principale), ms}]. Torna quanti sono nuovi."""
    r = leggi(RICHIESTI)
    nuovi = 0
    for b in brani:
        u = str(b.get("uri", ""))
        if not u.startswith("spotify:track:") or not b.get("t"):
            continue
        if u not in r:
            nuovi += 1
        r[u] = {"t": str(b["t"])[:200], "a": str(b.get("a", ""))[:120], "ms": int(b.get("ms") or 0),
                "aa": [str(x)[:120] for x in (b.get("aa") or [])][:8]}
    scrivi(RICHIESTI, r)
    return nuovi


def stato(chiavi: list | None = None) -> dict:
    """Per il telefono: i numeri di ogni brano già ascoltato e a che punto è il resto.
    Senza chiavi: i brani delle tue playlist (non le scoperte); con le chiavi: solo quei brani."""
    r, tr, ri, co = leggi(RICHIESTI), leggi(TROVATI), leggi(RISULTATI), leggi(CONTROLLO)
    out, attesa, senza = {}, 0, 0
    tuoi = [u for u in r if u.startswith("spotify:")]
    for u in (chiavi if chiavi is not None else tuoi):
        if u not in r:
            continue
        x = dict(ri.get(u) or {})
        c = co.get((r[u].get("a") or "").lower())
        if c:                                      # controllo di Claude: artista e, se serve, il singolo brano
            e = c["b"].get(_norm(r[u]["t"]), {})
            x.update({k: v for k, v in (("cg", e.get("g") or c.get("g")), ("cl", c.get("l")), ("cle", e.get("l")), ("ca", e.get("a"))) if v})
        t = tr.get(u)
        if t and t.get("g"):
            x["g"] = t["g"]
        if u in ri:
            out[u] = x
        elif t is not None and not t.get("file"):
            senza += 1
            out[u] = {**x, "nt": 1}                 # anteprima non trovata: si ordina solo per genere/artista
        else:
            attesa += 1
            if x.get("g") or x.get("cg"):
                out[u] = x                          # il genere si sa già, lingua e mood ancora no
    artisti = {(r[u].get("a") or "").lower() for u in tuoi}
    return {"brani": out, "attesa": attesa, "senza_anteprima": senza, "totale": len(tuoi) if chiavi is None else len(chiavi),
            "controllati": len(artisti & set(co)), "artisti": len(artisti)}


# ---------------------------------------------------------------- ricerca su iTunes (servizio)
def _norm(s: str) -> str:
    s = unicodedata.normalize("NFD", str(s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"\s*[\(\[].*?[\)\]]", "", s)
    s = re.sub(r"\s+-\s+.*$", "", s)
    s = re.sub(r"\b(feat|ft|featuring)\.?\b.*$", "", s)
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s)).strip()


def _cerca(term: str, paese: str = "IT") -> list | None:
    url = "https://itunes.apple.com/search?" + urllib.parse.urlencode({"term": term, "entity": "song", "country": paese, "limit": "25"})
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as res:
                testo = res.read().decode("utf-8", "replace")
            if not testo.strip():
                time.sleep(20)
                continue
            return json.loads(testo).get("results", [])
        except urllib.error.HTTPError as e:
            time.sleep(60 if e.code in (403, 429) else 5)
        except Exception:
            time.sleep(5)
    return None


def _migliore(b: dict, risultati: list) -> dict | None:
    titolo, artista = _norm(b["t"]), _norm(b["a"])
    meglio, punti = None, -9
    for x in risultati:
        if x.get("kind") != "song" or not x.get("previewUrl"):
            continue
        rt, ra = _norm(x.get("trackName")), _norm(x.get("artistName"))
        if not rt or not (rt == titolo or rt.startswith(titolo) or titolo.startswith(rt)):
            continue
        if artista and not (artista in ra or ra in artista):
            continue
        diff = abs((x.get("trackTimeMillis") or 0) - b.get("ms", 0)) / 1000 if b.get("ms") else 30
        p = (2 if rt == titolo else 1) + (2 if diff < 4 else 1 if diff < 15 else 0)
        if p > punti:
            meglio, punti = x, p
    return meglio


def _chiave(uri: str) -> str:
    return hashlib.sha1(uri.encode()).hexdigest()[:16]


def da_cercare() -> list[str]:
    """Prima un brano per ogni artista (così il genere arriva presto per tutti), poi gli altri."""
    tr, ri, r = leggi(TROVATI), leggi(RISULTATI), leggi(RICHIESTI)
    visti = {r[u]["a"].lower() for u in tr if u in r}
    primi, poi = [], []
    for u in r:
        if u in tr or u in ri:
            continue
        a = r[u]["a"].lower()
        (poi if a in visti else primi).append(u)
        visti.add(a)
    return primi + poi


# ---------------------------------------------------------------- Deezer (più veloce di iTunes: genere + anteprima)
_generi_album: dict = {}


def _deezer(path: str) -> dict | None:
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request("https://api.deezer.com/" + path, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as res:
                d = json.loads(res.read().decode("utf-8", "replace"))
            if isinstance(d, dict) and d.get("error"):
                if d["error"].get("code") == 4:              # troppe richieste: pausa
                    time.sleep(5)
                    continue
                return None
            return d
        except Exception:
            time.sleep(3)
    return None


def _da_deezer(b: dict) -> dict | None:
    """{preview, g} dal brano giusto su Deezer, o None."""
    titolo, artista = _norm(b["t"]), _norm(b["a"])
    crudo = re.sub(r"\s*[\(\[].*?[\)\]]", "", b["t"]).strip()
    for q in (f'artist:"{b["a"]}" track:"{crudo}"', f"{b['a']} {titolo}"):
        d = _deezer("search?" + urllib.parse.urlencode({"q": q, "limit": "10"}))
        time.sleep(0.15)
        meglio, punti = None, -9
        for x in (d or {}).get("data", []):
            rt, ra = _norm(x.get("title")), _norm((x.get("artist") or {}).get("name"))
            if not rt or not (rt == titolo or rt.startswith(titolo) or titolo.startswith(rt)):
                continue
            if artista and not (artista in ra or ra in artista):
                continue
            diff = abs((x.get("duration") or 0) * 1000 - b.get("ms", 0)) / 1000 if b.get("ms") else 30
            pt = (2 if rt == titolo else 1) + (2 if diff < 4 else 1 if diff < 15 else 0) + (1 if x.get("preview") else 0)
            if pt > punti:
                meglio, punti = x, pt
        if meglio:
            aid = (meglio.get("album") or {}).get("id")
            if aid and aid not in _generi_album:
                al = _deezer(f"album/{aid}") or {}
                time.sleep(0.15)
                _generi_album[aid] = [g.get("name", "") for g in (al.get("genres") or {}).get("data", [])]
            return {"preview": meglio.get("preview") or "", "g": ", ".join(_generi_album.get(aid) or [])}
    return None


def scarica_prossime(quante: int = 10, log=print) -> int:
    """Cerca e scarica le prossime anteprime (una ricerca ogni 3 secondi). Torna quante ne ha guardate."""
    r = leggi(RICHIESTI)
    fatte = 0
    for u in da_cercare()[:quante]:
        b = r[u]
        dz = _da_deezer(b)
        if dz and dz["preview"]:
            voce = {"file": None, "g": dz["g"], "da": "deezer"}
            f = ANTE / f"{_chiave(u)}.mp3"
            try:
                with urllib.request.urlopen(dz["preview"], timeout=30) as res:
                    f.write_bytes(res.read())
                voce["file"] = f.name
            except Exception:
                voce = None
            if voce:
                tr = leggi(TROVATI)
                tr[u] = voce
                scrivi(TROVATI, tr)
                fatte += 1
                continue
        ris = _cerca(f"{b['a']} {_norm(b['t'])}".strip())
        if ris is None:
            return fatte                               # iTunes non risponde: si riprova più tardi
        m = _migliore(b, ris)
        crudo = re.sub(r"\s*[\(\[].*?[\)\]]", "", b["t"]).strip()
        for term, paese in ((f"{b['a']} {crudo}", "IT"), (_norm(b["t"]), "IT"), (f"{b['a']} {_norm(b['t'])}".strip(), "US")):   # solo titolo, poi negozio USA
            if m:
                break
            time.sleep(PAUSA)
            m = _migliore(b, _cerca(term, paese) or [])
        voce = {"file": None, "g": (m or {}).get("primaryGenreName", "") or (dz or {}).get("g", "")}
        if m:
            f = ANTE / f"{_chiave(u)}.m4a"
            try:
                with urllib.request.urlopen(m["previewUrl"], timeout=30) as res:
                    f.write_bytes(res.read())
                voce["file"] = f.name
            except Exception as e:
                log(f"Anteprima {b['a']} – {b['t']}: {str(e)[:100]}")
                voce = None                            # si riprova la prossima volta
        if voce is not None:
            tr = leggi(TROVATI)
            tr[u] = voce
            scrivi(TROVATI, tr)
        fatte += 1
        time.sleep(PAUSA)
    return fatte


def da_ascoltare() -> list[str]:
    tr, ri = leggi(TROVATI), leggi(RISULTATI)
    return [u for u, x in tr.items() if x.get("file") and u not in ri and (ANTE / x["file"]).exists()]


# ---------------------------------------------------------------- ascolto (lavoro pesante, dalla coda)
def _tonalita(chroma) -> tuple[float, float]:
    """Quanto la musica è in maggiore e quanto in minore (profili di Krumhansl): torna (maggiore, minore)."""
    import numpy as np
    mag = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    mi = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    c = chroma.mean(axis=1)
    cor = lambda p: max(float(np.corrcoef(c, np.roll(p, k))[0, 1]) for k in range(12))
    return cor(mag), cor(mi)


def numeri(y, sr: int) -> dict:
    """Le caratteristiche che servono per il mood (su 30 s di audio mono)."""
    import librosa
    import numpy as np
    rms = librosa.feature.rms(y=y)[0]
    forte = float(20 * np.log10(np.mean(rms) + 1e-6))
    dinamica = float(np.std(20 * np.log10(rms + 1e-6)))
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=512))
    freq = librosa.fft_frequencies(sr=sr, n_fft=2048)
    tot = S.sum() + 1e-9
    acuti = float(S[freq > 4000].sum() / tot)
    bassi = float(S[freq < 150].sum() / tot)
    centro = float(librosa.feature.spectral_centroid(S=S, sr=sr).mean())
    piatto = float(librosa.feature.spectral_flatness(S=S).mean())
    h, p = librosa.decompose.hpss(S)
    colpi = float((p ** 2).sum() / ((h ** 2).sum() + (p ** 2).sum() + 1e-9))
    on = librosa.onset.onset_strength(S=librosa.amplitude_to_db(S, ref=np.max), sr=sr)
    tempo, battiti = librosa.beat.beat_track(onset_envelope=on, sr=sr)
    tempo = float(np.atleast_1d(tempo)[0])
    densita = float(len(librosa.onset.onset_detect(onset_envelope=on, sr=sr)) / (len(y) / sr))
    # regolarità del ritmo: quanto l'autocorrelazione degli attacchi ha un picco netto (musica "da ballare")
    ac = librosa.autocorrelate(on - on.mean())
    ac = ac / (ac[0] + 1e-9)
    lo, hi = int(0.25 * sr / 512), int(1.5 * sr / 512)
    pulsazione = float(ac[lo:hi].max()) if hi < len(ac) else 0.0
    # cassa dritta (four on the floor): energia bassa sui battiti rispetto a tra un battito e l'altro
    # cassa regolare a ogni battito (four on the floor): gli attacchi dei bassi si ripetono uguali a ogni battito
    cassa = 0.0
    if tempo > 0:
        lb = librosa.onset.onset_strength(S=librosa.amplitude_to_db(S[freq < 150], ref=np.max), sr=sr)
        al = librosa.autocorrelate(lb - lb.mean())
        al = al / (al[0] + 1e-9)
        t = tempo
        while t > 140:
            t /= 2
        while t < 80:
            t *= 2
        lag = int(round(60 / t * sr / 512))
        if lag + 2 < len(al):
            cassa = float(al[max(1, lag - 2):lag + 3].max())
    mag, mi = _tonalita(librosa.feature.chroma_cqt(y=y, sr=sr))
    return {"forte": round(forte, 2), "din": round(dinamica, 2), "acuti": round(acuti, 4), "bassi": round(bassi, 4),
            "centro": round(centro), "piatto": round(piatto, 4), "colpi": round(colpi, 3), "bpm": round(tempo, 1),
            "dens": round(densita, 2), "puls": round(pulsazione, 3), "cassa": round(cassa, 2),
            "mag": round(mag, 3), "min": round(mi, 3)}


def ascolta_tutte(log=print) -> int:
    """Ascolta tutte le anteprime scaricate (voce separata → lingua; mix → numeri). Torna quante."""
    import numpy as np
    import soundfile as sf
    import subprocess
    import torch
    import librosa
    import whisper
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    from .testo import _carica_modello
    lista = da_ascoltare()
    if not lista:
        return 0
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    sep = get_model("htdemucs").to(dev).eval()
    w = _carica_modello()
    tr = leggi(TROVATI)
    fatte = 0
    nuovi = {}
    for u in lista:
        f = ANTE / tr[u]["file"]
        try:
            with tempfile.TemporaryDirectory() as tmp:
                wav = Path(tmp) / "a.wav"
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(f), "-ac", "2", "-ar", "44100", str(wav)],
                               check=True, creationflags=0x08000000)
                y, sr = sf.read(wav, dtype="float32", always_2d=True)
            y = y.T
            x = numeri(librosa.resample(y.mean(axis=0), orig_sr=sr, target_sr=22050), 22050)
            with torch.no_grad():
                t = torch.from_numpy(y).to(dev)
                ref = t.mean(0)
                st = apply_model(sep, ((t - ref.mean()) / (ref.std() + 1e-8))[None], device=dev, progress=False)[0]
                st = st * (ref.std() + 1e-8) + ref.mean()
            voce = st[sep.sources.index("vocals")].mean(0).cpu().numpy()
            tutto = y.mean(axis=0)
            quota = float(np.sqrt(np.mean(voce ** 2)) / (np.sqrt(np.mean(tutto ** 2)) + 1e-9))
            x["voce"] = round(quota, 3)
            if quota > 0.12:
                v16 = librosa.resample(voce, orig_sr=sr, target_sr=16000).astype(np.float32)
                mel = whisper.log_mel_spectrogram(whisper.pad_or_trim(v16), n_mels=w.dims.n_mels).to(w.device)
                _, prob = w.detect_language(mel)
                lingua = max(prob, key=prob.get)
                x["lingua"], x["lp"] = lingua, round(float(prob[lingua]), 3)
            else:
                x["lingua"], x["lp"] = "", 0.0
            x["v"] = VERSIONE
            nuovi[u] = x
        except Exception as e:
            log(f"Ascolto {u}: {str(e)[:150]}")
            nuovi[u] = {"err": str(e)[:80], "v": VERSIONE}
        f.unlink(missing_ok=True)                      # l'anteprima non serve più
        fatte += 1
        if len(nuovi) >= 10:
            ri = leggi(RISULTATI); ri.update(nuovi); scrivi(RISULTATI, ri); nuovi = {}
            log(f"Ascoltate {fatte} di {len(lista)}")
    if nuovi:
        ri = leggi(RISULTATI); ri.update(nuovi); scrivi(RISULTATI, ri)
    return fatte


# ---------------------------------------------------------------- controllo con Claude (genere, lingua, artista)
# Per ogni artista Claude decide genere e lingua principali (se non lo conosce bene cerca sul web) e segna i brani
# che fanno eccezione: lingua diversa, genere molto diverso, oppure artista principale diverso dal primo nome
# (es. album di produttori). Si fa a gruppi di artisti; i risultati restano in dati/ordina/controllo.json.
CONTROLLO = CART / "controllo.json"
GENERI = {"rap": "Rap (moderno, street, mainstream)", "hiphop": "Hip hop (classico, boom bap, old school, conscious, underground)", "trap": "Trap", "drill": "Drill", "pop": "Pop", "rnb": "R&B / Soul", "jazz": "Jazz",
          "smoothjazz": "Smooth jazz", "funk": "Funk / Disco", "dance": "Dance / EDM", "house": "House", "techno": "Techno",
          "electronic": "Elettronica", "latin": "Reggaeton / Latino", "afro": "Afro / Amapiano", "reggae": "Reggae / Dancehall",
          "rock": "Rock", "metal": "Metal", "punk": "Punk / Emo", "indie": "Indie", "cantautori": "Cantautori",
          "neomelodico": "Neomelodico", "lofi": "Lo-fi / Chill", "classical": "Classica", "soundtrack": "Colonne sonore",
          "blues": "Blues", "folk": "Folk / Country", "gospel": "Gospel / Cristiana"}
ISTRUZIONI_CONTROLLO = """Ti do degli artisti presi dalla libreria musicale di un utente italiano, con i loro brani.
Per ogni artista decidi:
- "g": il genere principale, uno di questi id: %(generi)s.
  Sii preciso: trap e drill non sono "rap" generico; "rap" è il rap moderno (street, mainstream, anni 2010-2020),
  "hiphop" è l'hip hop classico (boom bap, old school, conscious, underground, campionamenti jazz/soul);
  la musica napoletana neomelodica è "neomelodico".
- "l": la lingua in cui canta di solito (codice ISO 639-1, es. it, en, es, pt, fr; "strum" se fa musica strumentale).
- "c": quanto sei sicuro, da 1 (poco) a 3 (molto).
- "b": SOLO i brani che fanno eccezione, con il titolo scritto esattamente come te lo do:
  {"<titolo>": {"l": lingua SOLO se sai che il testo è cantato soprattutto in un'altra lingua (la lingua del titolo
   non conta: tanti brani italiani hanno titoli in inglese o spagnolo), "g": genere se è molto diverso,
   "a": nome dell'artista principale se NON è il primo della lista (es. album di produttori come Shablo, Night Skinny,
   Don Joe: l'artista principale è chi canta; oppure il brano è di un altro artista e questo è solo un ospite)}}.
  Metti solo le chiavi che servono; se nessun brano fa eccezione, "b": {}.
Il genere che dà Deezer ("deezer") è solo un indizio e spesso è troppo generico.
Se non conosci bene un artista o un brano, cerca sul web prima di decidere. Non inventare.
Rispondi SOLO con un oggetto JSON, senza altro testo: {"artisti": [{"n": "nome come te l'ho dato", "g": ..., "l": ..., "c": ..., "b": {...}}]}
"""


def _gruppi_controllo(max_artisti: int = 40, max_brani: int = 320) -> list[list[dict]]:
    r, tr, fatti = leggi(RICHIESTI), leggi(TROVATI), leggi(CONTROLLO)
    per = {}
    for u, b in r.items():
        a = b.get("a") or ""
        if not a or a.lower() in fatti:
            continue
        x = per.setdefault(a.lower(), {"n": a, "deezer": {}, "brani": []})
        g = (tr.get(u) or {}).get("g")
        if g:
            x["deezer"][g] = x["deezer"].get(g, 0) + 1
        altri = [n for n in (b.get("aa") or []) if n and n.lower() != a.lower()]
        x["brani"].append({"t": b["t"], **({"con": altri} if altri else {})})
    gruppi, cur, nb = [], [], 0
    for x in sorted(per.values(), key=lambda x: -len(x["brani"])):
        x["deezer"] = max(x["deezer"], key=x["deezer"].get) if x["deezer"] else ""
        x["brani"] = x["brani"][:60]
        if cur and (len(cur) >= max_artisti or nb + len(x["brani"]) > max_brani):
            gruppi.append(cur); cur, nb = [], 0
        cur.append(x); nb += len(x["brani"])
    if cur:
        gruppi.append(cur)
    return gruppi


def controlla_gruppo(gruppo: list[dict], log=print) -> int:
    import subprocess
    import sys
    from .claude_dj import CLAUDE, NASCOSTO
    prompt = (ISTRUZIONI_CONTROLLO % {"generi": ", ".join(f"{k} ({v})" for k, v in GENERI.items())}) + \
        "\nArtisti:\n" + json.dumps(gruppo, ensure_ascii=False)
    r = subprocess.run([CLAUDE, "-p", "--output-format", "json", "--model", "sonnet", "--allowedTools", "WebSearch"],
                       input=prompt, capture_output=True, text=True, encoding="utf-8", timeout=1200, cwd=str(CART),
                       creationflags=NASCOSTO)
    testo = json.loads(r.stdout).get("result", "")
    m = re.search(r"\{.*\}", testo, re.S)
    artisti = json.loads(m.group(0)).get("artisti", [])
    fatti = leggi(CONTROLLO)
    nomi = {x["n"].lower() for x in gruppo}
    n = 0
    for a in artisti:
        k = str(a.get("n", "")).lower()
        if k not in nomi:
            continue
        g = a.get("g") if a.get("g") in GENERI else None
        b = {}
        for t, e in (a.get("b") or {}).items():
            if not isinstance(e, dict):
                continue
            e2 = {kk: str(v)[:80] for kk, v in e.items() if kk in ("l", "a") and v}
            if e.get("g") in GENERI:
                e2["g"] = e["g"]
            if e2:
                b[_norm(t)] = e2
        fatti[k] = {"g": g, "l": str(a.get("l") or "")[:6], "c": int(a.get("c") or 1), "b": b}
        n += 1
    scrivi(CONTROLLO, fatti)
    return n


def controlla_tutti(log=print) -> int:
    fatti = 0
    for gr in _gruppi_controllo():
        try:
            n = controlla_gruppo(gr, log)
            fatti += n
            log(f"Controllo Claude: {n} artisti su {len(gr)}")
        except Exception as e:
            log(f"Controllo Claude: {str(e)[:200]}")
            return fatti
    return fatti

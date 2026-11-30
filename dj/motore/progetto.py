"""Progetti dello Studio: un mix fatto a blocchi, con parti prese da quante canzoni si vuole.

Formato (JSON):
{
  "id": "...", "nome": "Relaxa × Back To It",
  "bpm": 95 | null (automatico),
  "tonalita": {"modo": "auto" | "fissa" | "guida", "tonica": 0-11, "minore": bool, "guida": "id brano"},
  "stile": "afrohouse" | null,            # base del DJ AI sotto a tutti i blocchi
  "blocchi": [
    {"id": "b1", "nome": "Intro", "battute": 8, "base": "intro" | "pieno" | "pausa" | "build" | "silenzio",
     "vol_base": 0.9, "effetti": [ {"tipo": "filtro"} ... ],
     "parti": [
        {"id": "p1", "brano": "id libreria", "parte": "vocals" | "drums" | "bass" | "other" | "mix",
         "pezzo": {"voce": "ritornello" | "strofa1" ...} | {"da": sec, "a": sec} | {"battute": [16, 24]} | null (= dall'inizio),
         "volume": 1.0, "muto": false, "ripeti": true,
         "effetti": [ {"tipo": "filtro" | "sweep" | "eco" | "riverbero" | "chop" | "tono", ...} ] }
     ]}
  ]
}
"""
import json
import uuid

import numpy as np

from .percorsi import DATI, SR
from . import analisi, effetti as fx, libreria, ritmi, stem, suoni, voce as vc

PROGETTI = DATI / "progetti"
PROGETTI.mkdir(parents=True, exist_ok=True)


def _s(sec: float) -> int:
    return int(round(sec * SR))


def nuovo_id() -> str:
    return uuid.uuid4().hex[:10]


def salva(p: dict) -> str:
    p.setdefault("id", nuovo_id())
    (PROGETTI / f"{p['id']}.json").write_text(json.dumps(p, ensure_ascii=False, indent=1), encoding="utf-8")
    return p["id"]


def carica(pid: str) -> dict:
    return json.loads((PROGETTI / f"{pid}.json").read_text(encoding="utf-8"))


# ---------------------------------------------------------------- tempo e tonalità
def _rapporto(bpm_brano: float, bpm: float) -> float:
    """Velocità a cui portare il brano: tempo intero, metà o doppio, il più vicino a 1."""
    return min((bpm / (bpm_brano * m) for m in (0.5, 1, 2)), key=lambda r: abs(np.log(r)))


def _semitoni(a: dict, tonica: int, minore: bool) -> int:
    pv = (a["tonica"] + (3 if a["minore"] else 0)) % 12
    pb = (tonica + (3 if minore else 0)) % 12
    return min((((pb + d - pv + 6) % 12) - 6 for d in (0, 7, 5)), key=abs)


def _brani_usati(prog: dict) -> list[str]:
    visti = []
    for bl in prog["blocchi"]:
        for pt in bl.get("parti", []):
            if pt.get("brano") and pt["brano"] not in visti:
                visti.append(pt["brano"])
    return visti


def decidi_tempo(prog: dict) -> tuple[float, int, bool]:
    """BPM e tonalità del mix secondo le scelte del progetto."""
    usati = _brani_usati(prog)
    an = {bid: analisi.analizza(_brano(bid)) for bid in usati}
    ton = prog.get("tonalita") or {"modo": "auto"}
    guida = ton.get("guida") if ton.get("modo") == "guida" else None
    if not guida:
        # automatico: guida = il brano di cui si usa più voce, altrimenti il primo
        conta = {}
        for bl in prog["blocchi"]:
            for pt in bl.get("parti", []):
                if pt.get("parte") == "vocals" and not pt.get("muto"):
                    conta[pt["brano"]] = conta.get(pt["brano"], 0) + bl["battute"]
        guida = max(conta, key=conta.get) if conta else (usati[0] if usati else None)
    if prog.get("bpm"):
        bpm = float(prog["bpm"])
    elif guida:
        bpm = an[guida]["bpm"]
        if prog.get("stile"):
            # dentro l'intervallo del genere, stirando la voce il meno possibile
            lo, hi = ritmi.GENERI[prog["stile"]]["intervallo"]
            prove = [(abs(np.log(min(max(bpm * m, lo), hi) / (bpm * m))), min(max(bpm * m, lo), hi)) for m in (0.5, 1, 2)]
            bpm = min(prove)[1]
    elif prog.get("stile"):
        bpm = float(ritmi.GENERI[prog["stile"]]["bpm"])
    else:
        bpm = 120.0
    if ton.get("modo") == "fissa":
        return bpm, int(ton.get("tonica", 0)), bool(ton.get("minore"))
    if guida:
        return bpm, an[guida]["tonica"], an[guida]["minore"]
    return bpm, 0, False


_indice = None


def _brano(bid: str) -> dict:
    global _indice
    if _indice is None:
        _indice = {b["id"]: b for b in libreria.leggi_indice()}
    return _indice[bid]


# ---------------------------------------------------------------- pezzi
def _pezzo(pt: dict, b: dict, a: dict) -> dict:
    """Il pezzo del brano da usare, in tempo originale: inizio (battuta), da/a (secondi), fini delle frasi."""
    pz = pt.get("pezzo") or {}
    bo, t0 = a["battuta"], a["primo_tempo"]
    if pz.get("voce"):
        x = vc.pezzo(vc.analizza_voce(b, a), pz["voce"], a)
        if x:
            return x
    if pz.get("zona"):
        x = vc.pezzo(vc.analizza_voce(b, a), pz["zona"], a)
        if x:
            if pt.get("parte") == "vocals":
                return x
            k0, n = x["inizio"], max(4, int(np.ceil(x["battute"] / 4)) * 4)
            return {"inizio": k0, "battute": n, "da": t0 + k0 * bo, "a": t0 + (k0 + n) * bo, "fini": []}
    if "battute" in pz:
        k0, k1 = pz["battute"]
        return {"inizio": int(k0), "battute": int(k1 - k0), "da": t0 + k0 * bo, "a": t0 + k1 * bo, "fini": []}
    if "da" in pz:
        k = int(max(0, (pz["da"] - t0) // bo))
        return {"inizio": k, "battute": max(1, int(np.ceil((pz["a"] - (t0 + k * bo)) / bo))),
                "da": float(pz["da"]), "a": float(pz["a"]), "fini": []}
    return {"inizio": 0, "battute": a["battute"], "da": t0, "a": a["durata"], "fini": []}


class Studio:
    """Monta un progetto: stira e intona le parti, le mette nei blocchi, aggiunge base ed effetti."""

    def __init__(self, prog: dict):
        global _indice
        _indice = None
        self.prog = prog
        self.bpm, self.tonica, self.minore = decidi_tempo(prog)
        self.bat = 240.0 / self.bpm
        self._cache = {}

    def audio_parte(self, bid: str, parte: str, extra_semi: float = 0.0) -> tuple[np.ndarray, dict, float]:
        """Parte del brano già alla velocità e tonalità del mix. Restituisce (audio, analisi, rapporto)."""
        b = _brano(bid)
        a = analisi.analizza(b)
        r = _rapporto(a["bpm"], self.bpm)
        semi = (_semitoni(a, self.tonica, self.minore) if (self.prog.get("tonalita") or {}).get("modo") != "nessuna" else 0)
        if parte == "drums":
            semi = 0
        semi += extra_semi
        chiave = (bid, parte, round(r, 5), semi)
        if chiave not in self._cache:
            if parte == "mix":
                x = libreria.carica(b)
            else:
                stem.separa(b)
                x = stem.carica(b, parte)
            y = fx.stira(x, r, semi, voce=(parte == "vocals"))
            if parte == "vocals":
                y = fx.pulisci_voce(y, 0.06)
            self._cache[chiave] = y
        return self._cache[chiave], a, r

    def monta(self, finalizza: bool = True) -> np.ndarray:
        bl_list = self.prog["blocchi"]
        tot = sum(float(bl["battute"]) for bl in bl_list)   # le sezioni possono finire a ¼ di battuta
        out = np.zeros((2, _s((tot + 2) * self.bat)), dtype=np.float32)
        tipi, radici = [], []
        inizio = 0
        for bl in bl_list:
            n = float(bl["battute"])
            nb = round(inizio + n) - round(inizio)       # battute intere che toccano a questa sezione (per la base)
            tipi += [bl.get("base", "pieno")] * nb
            # velocità della sezione: si suonano n*v battute di materiale e poi si stirano su n battute (tono uguale)
            v = float(bl.get("velocita", 1) or 1)
            ns = n * v
            blocco = np.zeros((2, _s((ns + 2) * self.bat)), dtype=np.float32)
            rad_blocco = None
            for pt in bl.get("parti", []):
                if pt.get("muto") or not pt.get("brano"):
                    continue
                tono = sum(float(e.get("semitoni", 0)) for e in pt.get("effetti", []) if e.get("tipo") == "tono")
                y, a, r = self.audio_parte(pt["brano"], pt.get("parte", "vocals"), tono)
                b = _brano(pt["brano"])
                pz = _pezzo(pt, b, a)
                if rad_blocco is None and pt.get("parte") in ("vocals", "bass", "other", "mix"):
                    dv = vc.analizza_voce(b, a)
                    q = (a["battuta"] / r) / self.bat
                    rad_blocco = [dv["radici"][min(len(dv["radici"]) - 1, pz["inizio"] + int((i % max(1, round(pz["battute"] * q))) / q))]
                                  if dv["radici"] else None for i in range(nb)]
                # dove suona nel blocco: entra dopo "entra" battute, dura "per" battute, spostata di "sposta" quarti
                entra = max(0.0, float(pt.get("entra", 0) or 0))
                per = float(pt.get("per") or 0) or (ns - entra)
                if entra >= ns:
                    continue
                fin = min(ns, entra + per)
                # "salta": il pezzo riprende da dove era arrivato (sezione tagliata in due)
                salta = max(0.0, float(pt.get("salta", 0) or 0))
                if salta:
                    tmp = np.zeros((2, blocco.shape[1] + _s(salta * self.bat)), dtype=np.float32)
                    self._metti(tmp, y, a, r, pz, fin - entra + salta, pt, inizio_s=entra * self.bat)
                    traccia = fx.adatta(tmp[:, _s(salta * self.bat):], blocco.shape[1])
                    traccia[:, :_s(entra * self.bat)] = 0
                else:
                    traccia = np.zeros_like(blocco)
                    self._metti(traccia, y, a, r, pz, fin - entra, pt, inizio_s=entra * self.bat)
                sposta = float(pt.get("sposta", 0) or 0) * self.bat / 4
                if sposta:
                    traccia = np.roll(traccia, _s(sposta), axis=1)
                traccia = self._effetti(traccia, pt.get("effetti", []), zona=(entra * self.bat, fin * self.bat))
                if pt.get("pan"):
                    traccia = fx.panning(traccia, float(pt["pan"]))
                fx.metti(blocco, traccia, 0, float(pt.get("volume", 1.0)))
            radici += rad_blocco or [None] * nb
            if abs(v - 1) > 1e-3:
                blocco = fx.adatta(fx.stira(blocco, v), _s((n + 2) * self.bat))
            blocco = self._effetti(blocco, bl.get("effetti", []), zona=(0, n * self.bat))
            blocco = self._suoni_e_transizione(blocco, bl, n)
            fx.metti(out, blocco, _s(inizio * self.bat), float(bl.get("volume", 1.0)))
            inizio += n
        if self.prog.get("stile"):
            ultimo = None
            for i, x in enumerate(radici):
                radici[i] = ultimo = x if x is not None else ultimo
            beat = ritmi.base(self.prog["stile"], tipi, self.tonica, self.minore, self.bpm, radici)
            vol = np.ones(beat.shape[1], dtype=np.float32)
            pos = 0
            for bl in bl_list:
                n = float(bl["battute"])
                vol[_s(pos * self.bat):_s((pos + n) * self.bat)] = float(bl.get("vol_base", 0.9))
                pos += n
            fx.metti(out, beat * vol[None, :beat.shape[1]], 0)
            # riser sulle salite, colpo sui drop
            pos = 0
            for i, bl in enumerate(bl_list):
                n = float(bl["battute"])
                if bl.get("base") == "build":
                    fx.metti(out, fx.catena(suoni.riser(n * self.bat), fx.LowpassFilter(7000)), _s(pos * self.bat), 0.45)
                elif bl.get("base") == "pieno" and i and bl_list[i - 1].get("base") in ("build", "pausa"):
                    fx.metti(out, suoni.impatto(), _s(pos * self.bat), 0.6)
                pos += n
        out = fx.dissolvi(out[:, :_s(tot * self.bat)], out_s=min(2 * self.bat, tot * self.bat / 4))
        return fx.finalizza(out, float(self.prog.get("volume_rms_db", -14))) if finalizza else out

    def _metti(self, blocco, y, a, r, pz, n, pt, inizio_s: float = 0.0):
        """Il primo battito del pezzo cade sul primo battito del blocco; si ripete se serve; la voce si taglia a fine frase."""
        bo = a["battuta"]
        q = (bo / r) / self.bat
        t_batt = a["primo_tempo"] + pz["inizio"] * bo
        da = pz["da"] - (0.08 if pt.get("parte") == "vocals" else 0)
        lung = pz["battute"] * q * self.bat
        fine_s = n * self.bat
        fini = [] if pt.get("netto") else (pz.get("fini") or [])   # "netto": continua nella sezione dopo, si taglia al bordo
        vol = 1.0
        effetti = pt.get("effetti", [])
        if any(e.get("tipo") == "chop" for e in effetti):
            p0 = _s(max(pz["da"], t_batt) / r)
            pezzetto = fx.dissolvi(y[:, p0:p0 + _s(self.bat / 8)], 0.002, 0.01)
            if pezzetto.shape[1]:
                giro = np.concatenate([pezzetto] * 8 + [np.zeros_like(pezzetto)] * 8, axis=1)
                pieno = np.concatenate([giro] * (_s(fine_s) // giro.shape[1] + 1), axis=1)
                fx.metti(blocco, fx.adatta(pieno, _s(fine_s)), _s(inizio_s), vol)
            return
        copia = 0
        while True:
            base_s = copia * lung
            if base_s >= fine_s - 0.25 * self.bat or (copia and not pt.get("ripeti", True)):
                break
            if fini:
                ok = [f for f in fini if base_s + (f + 0.25 - t_batt) / r <= fine_s + 0.05]
                if not ok:
                    break
                z = ok[-1] + 0.3
            else:
                z = min(pz["a"], t_batt + (fine_s - base_s) * r + 0.0)
            seg = y[:, _s(max(da, 0) / r):_s(z / r)]
            if not seg.shape[1]:
                break
            seg = self._modifiche(seg, pt, max(da, 0), r)
            seg = fx.dissolvi(seg, 0.01, 0.05 if not fini else 0.15)
            fx.metti(blocco, seg, _s(inizio_s + base_s + (da - t_batt) / r), vol)
            copia += 1
            if fini and len(ok) < len(fini):
                break

    def _modifiche(self, seg, pt, t_inizio, r):
        """Modifiche fatte a mano su un pezzo: note della voce (intonazione), parole e colpi/note degli strumenti.
        I tempi sono quelli del brano originale; il pezzo è già stirato (rapporto r) e parte da t_inizio."""
        if not (pt.get("note") or pt.get("parole") or pt.get("colpi")):
            return seg
        seg = seg.copy()
        n = seg.shape[1]
        reg = lambda t0, t1: (max(0, _s((t0 - t_inizio) / r)), min(n, _s((t1 - t_inizio) / r)))
        sfuma = lambda m: np.minimum(1, np.minimum(np.arange(m), np.arange(m)[::-1]) / max(1, _s(0.008)))
        # 1) intonazione: ogni nota cantata alzata/abbassata di qualche semitono
        for no in pt.get("note") or []:
            sem = float(no.get("semitoni", 0))
            a0, a1 = reg(no["da"], no["a"])
            if sem and a1 - a0 > 256:
                y = fx.adatta(fx.stira(seg[:, a0:a1], 1.0, sem, voce=True), a1 - a0)
                f = sfuma(a1 - a0)[None, :]
                seg[:, a0:a1] = y * f + seg[:, a0:a1] * (1 - f)
        # 2) parole e 3) colpi: spegnere, volume, ripetere, spostare, effetti solo su quel pezzetto
        for m in list(pt.get("parole") or []) + list(pt.get("colpi") or []) + list(pt.get("note") or []):   # note: anche spente/volume/effetti
            a0, a1 = reg(m["da"], m["a"])
            if a1 - a0 < 64:
                continue
            pezzo = seg[:, a0:a1].copy()
            if m.get("muto"):
                seg[:, a0:a1] *= (1 - sfuma(a1 - a0))[None, :]
                continue
            if m.get("volume") not in (None, 1, 1.0):
                pezzo = pezzo * float(m["volume"])
                seg[:, a0:a1] = pezzo
            if m.get("tono"):
                pezzo = fx.adatta(fx.stira(pezzo, 1.0, float(m["tono"]), voce=pt.get("parte") == "vocals"), a1 - a0)
                seg[:, a0:a1] = pezzo
            if m.get("velocita") and abs(float(m["velocita"]) - 1) > 1e-3:   # parola/colpo più lento o più veloce
                pezzo = fx.stira(pezzo, float(m["velocita"]), voce=pt.get("parte") == "vocals")
                seg[:, a0:a1] = 0
                fx.metti(seg, fx.dissolvi(pezzo, 0.004, 0.01), a0)
                pezzo = fx.adatta(pezzo, a1 - a0)
            if m.get("effetti"):
                coda = _s(2 * self.bat / 4)
                wet = self._effetti(np.concatenate([pezzo, np.zeros((2, coda), dtype=np.float32)], axis=1), m["effetti"])
                seg[:, a0:a1] = wet[:, :a1 - a0]
                fx.metti(seg, wet[:, a1 - a0:], a1)
            if int(m.get("ripeti", 0) or 0) > 1:
                k = int(m["ripeti"])
                passo = max(_s(self.bat / 8), int(round((a1 - a0) / _s(self.bat / 8))) * _s(self.bat / 8))
                if pt.get("parte") != "vocals":                     # colpo: rullata dentro il suo spazio
                    passo = max(256, (a1 - a0) // k)
                fine = min(n, a0 + passo * k)
                seg[:, a0:fine] = 0
                for j in range(k):
                    fx.metti(seg, fx.dissolvi(pezzo[:, :passo], 0.002, 0.008), a0 + j * passo)
            if m.get("sposta"):
                d = _s(float(m["sposta"]) * self.bat / 4)
                seg[:, a0:a1] = 0
                fx.metti(seg, fx.dissolvi(pezzo, 0.004, 0.008), a0 + d)
        return seg

    def _effetti(self, x, effetti, zona=(0.0, None)):
        """Effetti su una parte o su un blocco. "quanto" va da 0 a 1 (intensità), di solito 0.5."""
        z0, z1 = _s(zona[0]), _s(zona[1]) if zona[1] else x.shape[1]
        battito = self.bat / 4
        DIV = {"1/4": 1.0, "1/8": 0.5, "3/16": 0.75, "1/16": 0.25, "1/2": 2.0}
        for e in effetti or []:
            t = e.get("tipo")
            q = float(e.get("quanto", 0.5))
            dv = DIV.get(e.get("divisione", ""), None)
            if t == "filtro":
                x = fx.catena(x, fx.HighpassFilter(float(e.get("basso", 400))), fx.LowpassFilter(float(e.get("alto", 5000))))
            elif t == "passabasso":
                x = fx.catena(x, fx.LowpassFilter(8000 * (0.04 ** q)))
            elif t == "passaalto":
                x = fx.catena(x, fx.HighpassFilter(100 * (30 ** q)))
            elif t == "radio":
                x = fx.catena(x, fx.HighpassFilter(500 + 400 * q), fx.LowpassFilter(3600 - 1200 * q), fx.Distortion(drive_db=4 + 8 * q), fx.Gain(-4))
            elif t in ("sweep", "sweep_su"):
                x[:, z0:z1] = fx.filtro_sweep(x[:, z0:z1], float(e.get("da", 300)), float(e.get("a", 16000)))
            elif t == "sweep_giu":
                x[:, z0:z1] = fx.filtro_sweep(x[:, z0:z1], 16000, 300)
            elif t == "riverbero":
                x = fx.catena(x, fx.Reverb(room_size=0.5 + 0.45 * q, damping=0.5, wet_level=0.12 + 0.45 * q, dry_level=1.0, width=1.0))
            elif t == "coda_riverbero":
                a0 = max(z0, z1 - _s(battito))
                coda = fx.catena(x[:, a0:z1], fx.Reverb(room_size=0.95, wet_level=0.8, dry_level=0.6))
                x[:, a0:z1] = 0
                fx.metti(x, fx.catena(np.concatenate([coda, np.zeros((2, _s(4 * battito)), dtype=np.float32)], axis=1),
                                      fx.Reverb(room_size=0.95, wet_level=0.9, dry_level=0.0)), a0, 0.7 + 0.4 * q)
            elif t == "eco":
                x = fx.catena(x, fx.Delay(delay_seconds=battito * (dv or float(e.get("battiti", 0.75))),
                                          feedback=0.25 + 0.5 * q, mix=0.2 + 0.35 * q))
            elif t in ("gate", "chop"):
                x[:, z0:z1] = fx.gate(x[:, z0:z1], battito * (dv or 0.25), 0.5 + 0.5 * q)
            elif t == "roll":
                k = max(1, int(round(1 + 3 * q)))
                a0 = max(z0, z1 - _s(k * battito))
                pezzo = x[:, a0:a0 + _s(battito / 4)]
                if pezzo.shape[1]:
                    x[:, a0:z1] = fx.adatta(fx.stutter(pezzo, battito / 4, 4 * k + 1), z1 - a0)
            elif t in ("pompa", "sidechain"):
                x = fx.pompa(x, battito, q)
            elif t == "stop_nastro":
                a0 = max(z0, z1 - _s(battito * (1 + 3 * q)))
                x[:, a0:z1] = fx.stop_nastro(x[:, a0:z1])
            elif t == "avvio_nastro":
                a1 = min(z1, z0 + _s(battito * (1 + 3 * q)))
                x[:, z0:a1] = fx.avvio_nastro(x[:, z0:a1])
            elif t == "reverse":
                x[:, z0:z1] = x[:, z0:z1][:, ::-1]
            elif t == "distorsione":
                x = fx.catena(x, fx.Distortion(drive_db=6 + 24 * q), fx.Gain(-(3 + 9 * q)))
            elif t == "lofi":
                from pedalboard import Bitcrush, Resample
                x = fx.catena(x, Bitcrush(bit_depth=12 - 7 * q), Resample(target_sample_rate=22050 - 14000 * q), fx.LowpassFilter(9000 - 5000 * q))
            elif t == "phaser":
                from pedalboard import Phaser
                x = fx.catena(x, Phaser(rate_hz=0.4 + 0.8 * q, depth=0.3 + 0.6 * q, mix=0.5))
            elif t == "chorus":
                from pedalboard import Chorus
                x = fx.catena(x, Chorus(rate_hz=0.8, depth=0.2 + 0.5 * q, mix=0.5))
            elif t == "bassi":
                x = fx.catena(x, fx.LowShelfFilter(cutoff_frequency_hz=120, gain_db=float(e.get("valore", 6))))
            elif t == "acuti":
                from pedalboard import HighShelfFilter
                x = fx.catena(x, HighShelfFilter(cutoff_frequency_hz=6000, gain_db=float(e.get("valore", 4))))
            elif t == "autopan":
                x = fx.autopan(x, self.bat / 2, 0.3 + 0.6 * q)
            elif t == "mezzo_tempo":
                y = fx.stira(x[:, z0:z1], 0.5)
                x[:, z0:z1] = fx.adatta(y, z1 - z0)
            elif t == "velocita":
                y = fx.velocita_nastro(x[:, z0:z1], float(e.get("fattore", 1.25)))
                x[:, z0:z1] = fx.adatta(y, z1 - z0)
            elif t == "tono" and e.get("blocco"):
                x = fx.stira(x, 1.0, float(e.get("semitoni", 0)))
            elif t == "volume":
                x = x * float(e.get("valore", 1.0))
            elif t == "dissolvenza":
                ent = float(e.get("entrata_battute", 0)) * self.bat or float(e.get("entrata", 0))
                usc = float(e.get("uscita_battute", 0)) * self.bat or float(e.get("uscita", 0))
                if ent:
                    m = min(_s(ent), z1 - z0)
                    x[:, z0:z0 + m] *= np.linspace(0, 1, m)[None, :]
                if usc:
                    m = min(_s(usc), z1 - z0)
                    x[:, z1 - m:z1] *= np.linspace(1, 0, m)[None, :]
                    x[:, z1:] = 0
        return x.astype(np.float32)

    def _suoni_e_transizione(self, blocco, bl, n):
        """Suoni speciali del blocco (riser, impatto, sirena, tromba) e passaggio verso il blocco dopo."""
        fine = _s(n * self.bat)
        for so in bl.get("suoni", []) or []:
            t, dove = so.get("tipo"), so.get("dove", "inizio")
            vol = float(so.get("volume", 0.6))
            if t == "riser":
                lung = min(n, 4) * self.bat
                fx.metti(blocco, fx.catena(suoni.riser(lung), fx.LowpassFilter(8000)), fine - _s(lung) if dove == "fine" else 0, vol)
            elif t == "impatto":
                fx.metti(blocco, suoni.impatto(), fine if dove == "fine" else 0, vol)
            elif t == "sirena":
                fx.metti(blocco, fx.catena(suoni.sirena(2 * self.bat), fx.LowpassFilter(3500)), fine - _s(2 * self.bat) if dove == "fine" else 0, vol * 0.8)
            elif t == "tromba":
                fx.metti(blocco, fx.catena(suoni.tromba(), fx.LowpassFilter(4000)), fine - _s(self.bat) if dove == "fine" else 0, vol * 0.8)
        tr = bl.get("transizione")
        if tr and tr != "nessuna":
            eff = {"stop": [{"tipo": "stop_nastro", "quanto": 0.3}], "roll": [{"tipo": "roll", "quanto": 0.4}],
                   "riverbero": [{"tipo": "coda_riverbero", "quanto": 0.6}], "filtro": []}.get(tr, [])
            if tr == "eco":
                a0 = max(0, fine - _s(self.bat))
                coda = blocco[:, a0:fine].copy()
                blocco[:, a0:fine] *= np.linspace(1, 0.2, fine - a0)[None, :]
                fx.metti(blocco, fx.eco_finale(coda, self.bat / 4)[:, coda.shape[1] // 2:], a0 + (fine - a0) // 2, 0.7)
            elif tr == "filtro":
                a0 = max(0, fine - _s(2 * self.bat))
                blocco[:, a0:fine] = fx.filtro_sweep(blocco[:, a0:fine], 16000, 400)
            else:
                blocco = self._effetti(blocco, eff, zona=(0, n * self.bat))
        return blocco


def rendi(prog: dict) -> np.ndarray:
    return Studio(prog).monta()


# ---------------------------------------------------------------- dai remix fatti al progetto
def da_remix_sezioni(nome: str, b: dict, sezioni: list[dict], stile: str, bpm: float) -> dict:
    """Trasforma il piano di un remix di genere in un progetto da aprire nello Studio."""
    bl = []
    for i, sz in enumerate(sezioni):
        parti = []
        if sz.get("pezzo"):
            pz = sz["pezzo"]
            eff = {"filtro": [{"tipo": "filtro"}, {"tipo": "riverbero", "quanto": 0.35}], "chop": [{"tipo": "chop"}],
                   "eco": [{"tipo": "eco"}]}.get(sz.get("effetto_voce") or "", [])
            parti.append({"id": f"p{i}", "brano": b["id"], "parte": "vocals",
                          "pezzo": {"da": pz["da"], "a": pz["a"]}, "volume": 1.1, "effetti": eff, "ripeti": True,
                          "etichetta": sz.get("voce") or ""})
        bl.append({"id": f"b{i}", "nome": sz.get("nome", f"Blocco {i + 1}").capitalize(), "battute": int(sz["battute"]),
                   "base": sz.get("base", "pieno"), "vol_base": 0.9, "parti": parti, "effetti": []})
    return {"nome": nome, "bpm": round(bpm, 3), "stile": stile, "tonalita": {"modo": "guida", "guida": b["id"]}, "blocchi": bl}


def da_brano_intero(nome: str, b: dict) -> dict:
    """Per sporche, edit e velocità: un progetto col brano intero, diviso in blocchi da 16 battute."""
    a = analisi.analizza(b)
    bl, k = [], 0
    while k < a["battute"]:
        n = min(16, a["battute"] - k)
        bl.append({"id": f"b{len(bl)}", "nome": f"Parte {len(bl) + 1}", "battute": n, "base": "pieno", "effetti": [],
                   "parti": [{"id": f"p{len(bl)}{p}", "brano": b["id"], "parte": p, "pezzo": {"battute": [k, k + n]},
                              "volume": 1.0, "effetti": [], "ripeti": False} for p in ("vocals", "drums", "bass", "other")]})
        k += n
    return {"nome": nome, "bpm": None, "stile": None, "tonalita": {"modo": "guida", "guida": b["id"]}, "blocchi": bl}


def da_mashup(nome: str, voce_b: dict, base_b: dict, entra: int) -> dict:
    """Mashup: base del secondo brano a blocchi da 16 battute, voce del primo dalla battuta "entra"."""
    ab = analisi.analizza(base_b)
    av = analisi.analizza(voce_b)
    dv = vc.analizza_voce(voce_b, av)
    bl, k = [], 0
    voce_da = av["primo_tempo"]
    while k < ab["battute"]:
        n = min(entra if k == 0 and entra else 16, ab["battute"] - k)
        parti = [{"id": f"p{len(bl)}{p}", "brano": base_b["id"], "parte": p, "pezzo": {"battute": [k, k + n]},
                  "volume": 0.9, "effetti": [], "ripeti": False} for p in ("drums", "bass", "other")]
        if k >= entra:
            parti.append({"id": f"p{len(bl)}v", "brano": voce_b["id"], "parte": "vocals",
                          "pezzo": {"voce": "ritornello"} if len(bl) % 2 else {"voce": "strofa1"} if dv["strofe"] else {"voce": "ritornello"},
                          "volume": 1.15, "effetti": [], "ripeti": True})
        bl.append({"id": f"b{len(bl)}", "nome": "Intro" if k == 0 and entra else f"Parte {len(bl) + 1}", "battute": n,
                   "base": "pieno", "effetti": [], "parti": parti})
        k += n
    return {"nome": nome, "bpm": ab["bpm"], "stile": None, "tonalita": {"modo": "guida", "guida": base_b["id"]}, "blocchi": bl}


# ---------------------------------------------------------------- versioni
VERSIONI = PROGETTI / "versioni"
VERSIONI.mkdir(exist_ok=True)


def salva_versione(remix_id: str, prog: dict) -> None:
    (VERSIONI / f"{remix_id}.json").write_text(json.dumps(prog, ensure_ascii=False), encoding="utf-8")


def versione(remix_id: str) -> dict:
    return json.loads((VERSIONI / f"{remix_id}.json").read_text(encoding="utf-8"))


# ---------------------------------------------------------------- modelli (un mix diventa un'impostazione pronta)
def a_modello(prog: dict) -> dict:
    """Toglie i brani precisi: il primo brano usato diventa "$1", il secondo "$2"…; i pezzi presi a battute o a
    secondi diventano "zone" (ritornello, strofa N) così si possono riapplicare a canzoni diverse."""
    usati = _brani_usati(prog)
    # $1 = il brano di cui si usa più voce (la "voce" del mix), poi gli altri nell'ordine in cui compaiono
    voce_n = {}
    for bl in prog["blocchi"]:
        for pt in bl.get("parti", []):
            if pt.get("parte") == "vocals" and not pt.get("muto"):
                voce_n[pt["brano"]] = voce_n.get(pt["brano"], 0) + int(bl["battute"])
    ordine = list(usati)
    usati.sort(key=lambda bid: (-voce_n.get(bid, 0), ordine.index(bid)))
    ruolo = {bid: f"${i + 1}" for i, bid in enumerate(usati)}
    an, dv = {}, {}
    for bid in usati:
        try:
            b = _brano(bid)
            an[bid] = analisi.analizza(b)
            dv[bid] = vc.analizza_voce(b, an[bid])
        except Exception:
            pass
    def zona(pt):
        z = pt.get("pezzo") or {}
        if z.get("voce") or z.get("zona"):
            return {"zona": z.get("voce") or z.get("zona")}
        a, d = an.get(pt["brano"]), dv.get(pt["brano"])
        if not a or not d:
            return {"zona": "ritornello"}
        if "battute" in z:
            k0, k1 = z["battute"]
        elif "da" in z:
            k0 = (z["da"] - a["primo_tempo"]) / a["battuta"]
            k1 = (z["a"] - a["primo_tempo"]) / a["battuta"]
        else:
            return {"zona": "ritornello"}
        cand = [("ritornello", d.get("ritornello"))] + [(f"strofa{i + 1}", x) for i, x in enumerate(d.get("strofe", []))]
        migliore, sovr = "ritornello", -1
        for nome, x in cand:
            if not x:
                continue
            o = min(k1, x["inizio"] + x["battute"]) - max(k0, x["inizio"])
            if o > sovr:
                migliore, sovr = nome, o
        return {"zona": migliore}
    m = json.loads(json.dumps(prog))
    for bl in m["blocchi"]:
        for pt in bl.get("parti", []):
            pt["pezzo"] = zona(pt) if pt.get("parte") != "mix" or pt.get("pezzo") else pt.get("pezzo")
            pt["brano"] = ruolo.get(pt["brano"], "$1")
    if (m.get("tonalita") or {}).get("guida"):
        m["tonalita"]["guida"] = ruolo.get(m["tonalita"]["guida"], "$1")
    m["bpm"] = None if not prog.get("stile") else prog.get("bpm")
    m.pop("id", None)
    return {"modello": m, "canzoni": len(usati) or 1}


def da_modello(modello: dict, brani: list[str], nome: str) -> dict:
    """Applica un modello alle canzoni scelte ($1 = prima, $2 = seconda…; se ne mancano si ripete l'ultima)."""
    p = json.loads(json.dumps(modello))
    sost = lambda r: brani[min(int(r[1:]) - 1, len(brani) - 1)] if isinstance(r, str) and r.startswith("$") else r
    for bl in p["blocchi"]:
        for pt in bl.get("parti", []):
            pt["brano"] = sost(pt["brano"])
    if (p.get("tonalita") or {}).get("guida"):
        p["tonalita"]["guida"] = sost(p["tonalita"]["guida"])
    p["nome"] = nome
    return p

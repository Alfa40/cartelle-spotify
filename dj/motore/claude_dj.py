"""Claude come DJ: legge le tue indicazioni a parole ("più corto", "solo il ritornello", "voce più alta",
"drop più lungo"...) e le traduce in modifiche al preset, sapendo com'è fatto il brano."""
import json
import re
import subprocess
import sys
from pathlib import Path

from .percorsi import DATI
from . import analisi, ricette, ritmi, voce as vc

NASCOSTO = 0x08000000 if sys.platform == "win32" else 0
CLAUDE = str(Path.home() / ".local" / "bin" / ("claude.exe" if sys.platform == "win32" else "claude"))

ISTRUZIONI = """Sei il DJ di un programma che fa remix per uso personale. L'utente ha scritto delle indicazioni
per un remix: traducile in modifiche al preset. Rispondi SOLO con un oggetto JSON, senza altro testo, così:
{"modifiche": {...}, "spiegazione": "una frase semplice in italiano su cosa hai cambiato"}

Chiavi che puoi mettere in "modifiche" (metti solo quelle da cambiare):
- per i remix di genere (tipo "remix"):
  "genere": uno tra %(generi)s
  "bpm": numero (lascia stare se non serve: viene scelto da solo per non stirare la voce)
  "testo": "completo" se l'utente vuole tutto il testo dall'inizio alla fine, altrimenti non metterla
  "struttura": elenco di sezioni nell'ordine in cui suonano. Ogni sezione:
      {"nome": testo libero, "battute": numero (multiplo di 4) oppure "voce" (= lunga quanto la parte di voce),
       "base": "intro" | "pieno" | "pausa" (senza cassa) | "build" (salita col rullante) | "silenzio",
       "voce": null | "ritornello" | "strofa1" | "strofa2" | "strofa3" | "righe:A-B" (frasi del testo numerate, da A a B comprese)
               | "battute:A-B" (battute del brano originale),
       "effetto_voce": null | "filtro" (lontana, filtrata) | "chop" (ripetuta a raffica) | "eco",
       "ripeti": numero (solo con "battute": "voce"), "max": battute originali massime (solo con "battute": "voce")}
  "durata_max_min": minuti massimi (toglie strofe se serve)
  "vol_voce" (normale 1.1), "vol_base" (normale 0.9), "riverbero_voce" (0–0.4, normale 0.08),
  "sporco_808" (0–12, distorsione sul basso), "eq_originale" (0–1)
- per le sporche/edit (tipo "edit"): "intro_battute", "outro_battute", "bassi_db",
  "effetti": elenco tra sirena_inizio, riser_drop, stop_prima_drop, stutter_prima_drop, impatto_drop, tromba_drop, riverbero_pause, eco_finale
- per velocità (tipo "velocita"): "fattore" (es. 1.25 sped up, 0.85 slowed), "mantieni_tono" (true/false), "riverbero", "bassi_db"
- per i mashup (tipo "mashup"): "entra_battuta", "entra_al_drop" (true/false), "vol_voce", "vol_base", "vol_resto", "tonalita" ("adatta" o "fissa"), "semitoni"

Se un'indicazione non si può fare, non inventare chiavi: dillo nella spiegazione.
"""


def _riassunto(b: dict, a: dict) -> dict:
    r = {"titolo": b["titolo"], "artista": b["artista"], "bpm": a["bpm"], "tonalita": a["nota"],
         "durata_secondi": a["durata"], "battute_totali": a["battute"]}
    try:
        dv = vc.analizza_voce(b, a)
        tieni = lambda x: {k: x[k] for k in ("inizio", "battute", "righe") if k in x} if x else None
        r["ritornello"] = tieni(dv["ritornello"])
        r["strofe"] = [{"nome": f"strofa{i + 1}", **tieni(s)} for i, s in enumerate(dv["strofe"])]
        r["testo"] = [{"n": x["n"], "battuta": x["battuta"], "testo": x["testo"]} for x in dv.get("righe", [])][:120]
    except Exception:
        pass
    return r


def interpreta(nota: str, p: dict, b: dict, con: dict | None = None) -> tuple[dict, str]:
    """Restituisce (modifiche, spiegazione). Se Claude non risponde, nessuna modifica."""
    a = analisi.analizza(b)
    preset_ora = dict(p)
    if p["tipo"] == "remix" and not p.get("struttura"):
        g = ritmi.GENERI[p["genere"]]
        preset_ora["struttura"] = ricette.STRUTTURA_RAP if g.get("mezzo_tempo") or p["genere"] in ("reggaeton", "jerseyclub") else ricette.STRUTTURA_CLUB
    dati = {"preset": preset_ora, "brano": _riassunto(b, a)}
    if con:
        dati["brano_base"] = _riassunto(con, analisi.analizza(con))
    prompt = (ISTRUZIONI % {"generi": ", ".join(ritmi.GENERI)}) + \
        "\nDati:\n" + json.dumps(dati, ensure_ascii=False) + "\n\nIndicazioni dell'utente: " + nota
    try:
        r = subprocess.run([CLAUDE, "-p", "--output-format", "json"], input=prompt, capture_output=True, text=True,
                           encoding="utf-8", timeout=180, cwd=str(DATI), creationflags=NASCOSTO)
        testo = json.loads(r.stdout).get("result", "")
        m = re.search(r"\{.*\}", testo, re.S)
        risposta = json.loads(m.group(0))
        modifiche = risposta.get("modifiche") or {}
        return modifiche, risposta.get("spiegazione", "")
    except Exception as e:
        return {}, f"Non sono riuscito a leggere le indicazioni ({str(e)[:80]}): remix fatto col preset normale."


ISTRUZIONI_STUDIO = """Sei il DJ che aiuta l'utente nello Studio, un editor a blocchi per mix personali (uso privato).
Ti do il progetto attuale (JSON), i brani della libreria e le indicazioni dell'utente.
Modifica il progetto come chiede l'utente e rispondi SOLO con un oggetto JSON, senza altro testo, così:
{"progetto": {...progetto completo modificato...}, "spiegazione": "una o due frasi semplici in italiano su cosa hai cambiato"}

Regole del formato del progetto:
- "blocchi": elenco in ordine. Ogni blocco: {"id", "nome", "battute" (numero, meglio multiplo di 4),
  "base": "intro"|"pieno"|"pausa"|"build"|"silenzio" (conta solo se c'è uno "stile"), "vol_base" (0-1.2),
  "effetti": [...], "parti": [...]}
- Ogni parte: {"id", "brano": id della libreria, "parte": "vocals"|"drums"|"bass"|"other"|"mix",
  "pezzo": {"voce": "ritornello"|"strofa1"|"strofa2"|...} oppure {"battute": [inizio, fine]} (battute del brano originale)
           oppure {"da": secondi, "a": secondi} (tempo del brano originale), "volume" (0-1.5), "muto": bool,
  "ripeti": bool, "effetti": [...]}
- Effetti (su blocchi o parti): {"tipo": "filtro"} | {"tipo": "sweep"} | {"tipo": "eco"} | {"tipo": "riverbero", "quanto": 0-0.6}
  | {"tipo": "chop"} | {"tipo": "tono", "semitoni": -12..12} | {"tipo": "volume", "valore": 0-1.5} | {"tipo": "dissolvenza", "entrata": sec, "uscita": sec}
- "stile": null oppure uno tra %(generi)s (base del DJ AI sotto tutti i blocchi). "bpm": numero o null (automatico).
- "tonalita": {"modo": "auto"} | {"modo": "guida", "guida": id brano} | {"modo": "fissa", "tonica": 0-11, "minore": bool}.
- Tieni gli "id" dei blocchi e delle parti che non cambi; per quelli nuovi inventa id brevi e unici.
- Usa solo brani della libreria qui sotto. Se una richiesta non si può fare, lascia il progetto com'è e spiegalo.
"""


def interpreta_progetto(nota: str, prog: dict) -> tuple[dict, str]:
    """Claude modifica un progetto dello Studio secondo le indicazioni. Restituisce (progetto, spiegazione)."""
    from . import libreria
    brani = libreria.leggi_indice()
    usati = {pt.get("brano") for bl in prog.get("blocchi", []) for pt in bl.get("parti", [])}
    elenco = [{"id": b["id"], "titolo": b["titolo"], "artista": b["artista"], "genere": b.get("genere_tuo") or b.get("genere", "")}
              for b in brani]
    dettagli = []
    for b in brani:
        if b["id"] in usati:
            try:
                dettagli.append(_riassunto(b, analisi.analizza(b)))
            except Exception:
                pass
    prompt = (ISTRUZIONI_STUDIO % {"generi": ", ".join(ritmi.GENERI)}) + \
        "\nProgetto attuale:\n" + json.dumps(prog, ensure_ascii=False) + \
        "\n\nLibreria:\n" + json.dumps(elenco, ensure_ascii=False) + \
        "\n\nDettagli dei brani usati (ritornello, strofe, testo con le battute):\n" + json.dumps(dettagli, ensure_ascii=False) + \
        "\n\nIndicazioni dell'utente: " + nota
    try:
        r = subprocess.run([CLAUDE, "-p", "--output-format", "json"], input=prompt, capture_output=True, text=True,
                           encoding="utf-8", timeout=240, cwd=str(DATI), creationflags=NASCOSTO)
        testo = json.loads(r.stdout).get("result", "")
        m = re.search(r"\{.*\}", testo, re.S)
        risposta = json.loads(m.group(0))
        nuovo = risposta.get("progetto")
        if not isinstance(nuovo, dict) or not nuovo.get("blocchi"):
            raise ValueError("risposta senza progetto")
        nuovo["id"] = prog.get("id") or nuovo.get("id")
        return nuovo, risposta.get("spiegazione", "")
    except Exception as e:
        return prog, f"Non sono riuscito a modificare il progetto ({str(e)[:80]}): è rimasto com'era."

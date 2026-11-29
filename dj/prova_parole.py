import json, sys, time, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, ".")
import warnings; warnings.filterwarnings("ignore")
from motore import progetto, libreria, rendi
k = open("../dati/servizio_chiave.txt").read().strip()
get = lambda u: json.load(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8790" + u, headers={"X-Chiave": k}), timeout=300))
b = libreria.trova("sangue")
d = get(f"/api/brano/{b['id']}/dettagli")
rit = d["ritornello"]
parole = [w for w in d["parole"] if rit["da"] - 0.05 <= w["da"] <= rit["a"]]
print("parole del ritornello:", " ".join(w["p"] for w in parole))
t = time.time(); v = get(f"/api/brano/{b['id']}/pezzo?parte=vocals&da={rit['da']}&a={rit['a']}"); print(f"note cantate: {len(v['note'])} ({time.time()-t:.1f} s)", v["note"][:3])
t = time.time(); c = get(f"/api/brano/{b['id']}/pezzo?parte=drums&da={rit['da']}&a={rit['a']}"); print(f"colpi batteria: {len(c['colpi'])} ({time.time()-t:.1f} s)")
mundo = next(w for w in parole if "mundo" in w["p"].lower())
exploda = next(w for w in parole if "explod" in w["p"].lower())
prog = {"nome": "Prova parole", "bpm": None, "stile": None, "tonalita": {"modo": "auto"}, "blocchi": [
  {"id": "b1", "nome": "Ritornello", "battute": 8, "parti": [
    {"id": "v", "brano": b["id"], "parte": "vocals", "pezzo": {"voce": "ritornello"}, "ripeti": False,
     "parole": [dict(mundo, ripeti=3), dict(exploda, muto=True)],
     "note": [dict(v["note"][0], semitoni=3)] if v["note"] else []},
    {"id": "d", "brano": b["id"], "parte": "drums", "pezzo": {"zona": "ritornello"},
     "colpi": [dict(c["colpi"][i], muto=True) for i in range(0, min(8, len(c["colpi"])), 2)] + ([dict(c["colpi"][9], ripeti=4)] if len(c["colpi"]) > 9 else [])}]}]}
y = progetto.Studio(prog).monta()
v2 = rendi.salva(y, "Prova parole: mundo ×3, exploda spenta", {"id": "studio", "nome": "Studio"}, [b])
print("fatto:", v2["file"], round(v2["durata"]), "s")

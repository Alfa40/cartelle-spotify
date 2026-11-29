import json, subprocess, sys
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, ".")
from motore import libreria, progetto
PY = r".venv\Scripts\python.exe"
r = subprocess.run([PY, "-W", "ignore", "dj.py", "fai", "remix-afrohouse", "sangue"], capture_output=True, text=True, encoding="utf-8")
print(r.stdout.strip().splitlines()[-1])
idx = json.load(open("../dati/remix/indice.json", encoding="utf-8"))
pid = idx[0]["progetto"]
print("progetto salvato:", pid, "blocchi:", [(b["nome"], b["battute"]) for b in progetto.carica(pid)["blocchi"]])
r = subprocess.run([PY, "-W", "ignore", "dj.py", "progetto", pid], capture_output=True, text=True, encoding="utf-8")
print("dal progetto:", (r.stdout.strip().splitlines() or [r.stderr[-500:]])[-1])
id_ = lambda t: libreria.trova(t)["id"]
mix = {"nome": "Prova Studio: Relaxa × Back To It × Pode Ser", "bpm": None, "stile": None,
       "tonalita": {"modo": "auto"},
       "blocchi": [
         {"id": "b1", "nome": "Intro", "battute": 8, "base": "intro", "effetti": [{"tipo": "sweep"}],
          "parti": [{"id": "a", "brano": id_("back to it"), "parte": "drums", "pezzo": {"battute": [8, 16]}}]},
         {"id": "b2", "nome": "Ritornello", "battute": 16, "base": "pieno", "effetti": [],
          "parti": [{"id": "b", "brano": id_("relaxa"), "parte": "vocals", "pezzo": {"voce": "ritornello"}, "volume": 1.1},
                    {"id": "c", "brano": id_("back to it"), "parte": "drums", "pezzo": {"battute": [8, 16]}},
                    {"id": "d", "brano": id_("pode ser"), "parte": "bass", "pezzo": {"battute": [8, 16]}}]},
         {"id": "b3", "nome": "Strofa", "battute": 16, "base": "pieno", "effetti": [],
          "parti": [{"id": "e", "brano": id_("relaxa"), "parte": "vocals", "pezzo": {"voce": "strofa1"}, "volume": 1.1},
                    {"id": "f", "brano": id_("back to it"), "parte": "drums", "pezzo": {"battute": [8, 16]}},
                    {"id": "g", "brano": id_("pode ser"), "parte": "other", "pezzo": {"battute": [8, 16]}, "volume": 0.6}]},
         {"id": "b4", "nome": "Finale", "battute": 8, "base": "pieno", "effetti": [{"tipo": "dissolvenza", "uscita": 6}],
          "parti": [{"id": "h", "brano": id_("relaxa"), "parte": "vocals", "pezzo": {"voce": "ritornello"}, "effetti": [{"tipo": "eco"}]},
                    {"id": "i", "brano": id_("back to it"), "parte": "drums", "pezzo": {"battute": [8, 16]}}]}]}
pid2 = progetto.salva(mix)
r = subprocess.run([PY, "-W", "ignore", "dj.py", "progetto", pid2], capture_output=True, text=True, encoding="utf-8")
print("mix a 3 brani:", (r.stdout.strip().splitlines() or [r.stderr[-800:]])[-1])

import json, sys, time, glob, os
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, ".")
import numpy as np
from motore import progetto, libreria
id_ = lambda t: libreria.trova(t)["id"]
EFF = ["passabasso", "passaalto", "radio", "sweep_su", "sweep_giu", "riverbero", "coda_riverbero", "eco", "gate", "roll",
       "pompa", "stop_nastro", "avvio_nastro", "reverse", "distorsione", "lofi", "phaser", "chorus", "autopan", "mezzo_tempo"]
blocchi = []
for i, e in enumerate(EFF):
    blocchi.append({"id": f"b{i}", "nome": e, "battute": 4, "base": "pieno", "effetti": [{"tipo": e, "quanto": 0.6, "divisione": "1/8"}],
                    "suoni": [{"tipo": ["riser", "impatto", "sirena", "tromba"][i % 4], "dove": ["inizio", "fine"][i % 2]}],
                    "transizione": ["nessuna", "stop", "eco", "riverbero", "roll", "filtro"][i % 6], "volume": 1.0,
                    "parti": [{"id": f"v{i}", "brano": id_("relaxa"), "parte": "vocals", "pezzo": {"voce": "ritornello"},
                               "effetti": [{"tipo": EFF[(i + 7) % len(EFF)], "quanto": 0.5}, {"tipo": "bassi", "valore": 4}],
                               "entra": i % 2, "per": 3, "sposta": (i % 3) - 1, "pan": [-0.6, 0, 0.6][i % 3]},
                              {"id": f"d{i}", "brano": id_("back to it"), "parte": "drums", "pezzo": {"zona": "ritornello"}, "volume": 0.9}]})
prog = {"nome": "Prova tutti gli effetti", "bpm": None, "stile": "afrohouse", "tonalita": {"modo": "auto"}, "blocchi": blocchi}
t = time.time()
y = progetto.Studio(prog).monta()
print(f"ok in {time.time() - t:.0f} s: {y.shape[1] / 44100:.0f} s di audio, picco {np.abs(y).max():.2f}, nan {np.isnan(y).any()}")

"""Prova: sezione tagliata in due (con "salta") = sezione intera; velocità 0.5 = durata doppia."""
import copy, sys
import numpy as np
sys.path.insert(0, '.')
from motore import progetto as P, libreria as L
bid = [x['id'] for x in L.leggi_indice() if x['id'].startswith('andreia')][0]
parti = lambda: [{"id": "v", "brano": bid, "parte": "vocals", "pezzo": {"voce": "ritornello"}, "volume": 1.0, "effetti": [], "ripeti": True},
                 {"id": "d", "brano": bid, "parte": "drums", "pezzo": {"zona": "ritornello"}, "volume": 1.0, "effetti": [], "ripeti": True, "entra": 1}]
base = {"id": "t", "nome": "t", "blocchi": [{"id": "a", "nome": "A", "battute": 8, "parti": parti()}]}
diviso = {"id": "t", "nome": "t", "blocchi": [{"id": "a", "nome": "A", "battute": 3, "parti": parti()},
                                               {"id": "b", "nome": "A", "battute": 5, "parti": parti()}]}
for p in diviso["blocchi"][0]["parti"]:
    p["netto"] = True
for p in diviso["blocchi"][1]["parti"]:
    e = p.get("entra", 0); p["salta"] = 3 - e; p.pop("entra", None)
lento = copy.deepcopy(base); lento["blocchi"][0]["battute"] = 16; lento["blocchi"][0]["velocita"] = 0.5
x = P.Studio(base).monta(finalizza=False); y = P.Studio(diviso).monta(finalizza=False); z = P.Studio(lento).monta(finalizza=False)
n = min(x.shape[1], y.shape[1])
d = np.abs(x[:, :n] - y[:, :n]).mean() / (np.abs(x[:, :n]).mean() + 1e-9)
print("intera vs tagliata: differenza relativa", round(float(d), 4), "| durate", x.shape[1] / 44100, y.shape[1] / 44100)
m = int(3 * 60 / P.Studio(base).bpm * 4 * 44100)
for nome, a0, a1 in (("prima parte", 0, m), ("seconda parte", m, n)):
    dd = np.abs(x[:, a0:a1] - y[:, a0:a1]).mean() / (np.abs(x[:, a0:a1]).mean() + 1e-9); print(nome, round(float(dd), 4))
print("velocità 0.5: durata", round(z.shape[1] / 44100, 2), "contro", round(x.shape[1] / 44100, 2))

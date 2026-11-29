import json, subprocess, sys, glob, os, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
k = open("../dati/servizio_chiave.txt").read().strip()
prog = [json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob("../dati/progetti/*.json"), key=os.path.getmtime)
        if "Prova Studio" in json.load(open(f, encoding="utf-8")).get("nome", "")][-1]
req = urllib.request.Request("http://127.0.0.1:8790/api/preset/da-progetto", method="POST",
                             data=json.dumps({"progetto": prog, "nome": "Il mio afro"}).encode("utf-8"),
                             headers={"X-Chiave": k, "Content-Type": "application/json"})
r = json.load(urllib.request.urlopen(req)); print("impostazione:", r)
m = json.load(open("../dati/preset/mio-il-mio-afro.json", encoding="utf-8"))
print("parti nel modello:", [(b["nome"], [(p["brano"], p["parte"], p["pezzo"]) for p in b["parti"]]) for b in m["progetto"]["blocchi"]][:2])
out = subprocess.run([r".venv\Scripts\python.exe", "-W", "ignore", "dj.py", "fai", "mio-il-mio-afro", "brothers", "--con", "atrito"],
                     capture_output=True, text=True, encoding="utf-8")
print((out.stdout.strip().splitlines() or [out.stderr[-600:]])[-1])
idx = json.load(open("../dati/remix/indice.json", encoding="utf-8"))
print("versione salvata:", os.path.exists(f"../dati/progetti/versioni/{idx[0]['id']}.json"), "progetto:", idx[0].get("progetto"))

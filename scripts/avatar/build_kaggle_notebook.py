#!/usr/bin/env python3
"""Build kaggle/evolv_avatar_pilot.ipynb: one self-contained file (code + the two original masters embedded), so it
can be uploaded from an iPhone with no other file. Sources of truth stay in scripts/avatar (warp.py, localgen.py,
pilot.py): rebuild the notebook after changing them.

  python3 -I scripts/avatar/build_kaggle_notebook.py            # writes kaggle/evolv_avatar_pilot.ipynb
"""
import base64
import hashlib
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "kaggle", "evolv_avatar_pilot.ipynb")
SOURCES = ["warp.py", "localgen.py", "pilot.py"]
MASTERS = ["m_bust_master.webp", "f_bust_master.webp"]

# tested together (AVATAR_KAGGLE_PILOT.md §4): Kaggle's own torch is kept
PIP = ("diffusers==0.43.0 transformers==5.26.0 accelerate==1.16.0 huggingface_hub==2.6.0 safetensors==0.8.0 "
       "rembg==2.0.89 onnxruntime==1.32.0 scikit-image")


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.strip().splitlines(True)}


def code(text):
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": text.strip().splitlines(True)}


def main():
    files = {n: open(os.path.join(HERE, n)).read() for n in SOURCES}
    masters = {}
    for n in MASTERS:
        b = open(os.path.join(ROOT, "art", "avatar", "masters", n), "rb").read()
        masters[n] = {"sha256": hashlib.sha256(b).hexdigest(), "b64": base64.b64encode(b).decode()}
    cells = [
        md("""
# EVOLV — Pilota avatar V5 (8 asset × 3 varianti)

Inpainting SDXL **solo dentro le maschere**, pixel originali reincollati fuori, deformazione geometrica per le corporature, BiRefNet per la trasparenza, controlli automatici, selezione, ZIP per `import_batch.py`.

**Prima di avviare:** Settings → Accelerator **GPU T4 x2** (o P100) · Internet **On** (serve un account verificato con il telefono).
**Da iPhone:** Save Version → **Save & Run All** e chiudi pure Safari: gira da solo (~45–70 min). Poi apri la versione → Output → `evolv_pilot/export/*.zip`.

⚠️ Licenze: leggere `AVATAR_KAGGLE_PILOT.md` §5 (i termini di Kaggle limitano l'uso a scopi personali e non commerciali).
"""),
        md("## 1. Impostazioni (le uniche righe da modificare)"),
        code("""
import os
VARIANTS = 3                 # varianti per asset
STEPS = 30                   # passi SDXL per passata
BASE_SEED = 20261207         # stesso seme → stesse immagini (stessa GPU e stesse versioni)
ONLY = []                    # vuoto = tutti gli 8 asset; es. ["m_bust_base_very-full.png"]
OVERRIDE = {}                # scelta manuale dopo aver visto i fogli: {"m_bust_base_very-full.png": 2}
ALLOW_REVIEW_IN_ZIP = True   # esporta anche le varianti "review" (da guardare a vista)
if os.environ.get("EVOLV_SMOKE") == "1":   # collaudo su CPU (non su Kaggle)
    VARIANTS, STEPS = int(os.environ.get("EVOLV_SMOKE_VARIANTS", "2")), 3
    ONLY = [n for n in os.environ.get("EVOLV_SMOKE_ONLY", "").split(",") if n]
"""),
        md("## 2. Ambiente, dipendenze e file"),
        code(f"""
import sys, subprocess, json, base64, hashlib, glob, shutil, time
ON_KAGGLE = os.path.isdir("/kaggle/working")
ON_COLAB = "google.colab" in sys.modules
WORK = "/kaggle/working/evolv_pilot" if ON_KAGGLE else os.environ.get("EVOLV_WORK", os.path.abspath("evolv_pilot"))
CACHE = ("/kaggle/temp/hf" if os.access("/kaggle/temp", os.W_OK) else "/tmp/hf") if ON_KAGGLE else os.environ.get("EVOLV_CACHE", os.path.join(WORK, "..", "hf"))  # pesi fuori dall'output salvato
SRC = os.path.join(WORK, "src"); MASTERS = os.path.join(WORK, "masters")
for d in (WORK, SRC, MASTERS, CACHE): os.makedirs(d, exist_ok=True)
if os.environ.get("EVOLV_SMOKE") != "1":
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *"{PIP}".split()], check=True)
import torch
print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "nessuna (CPU: lentissimo)")
FILES = {json.dumps(files)}
for name, text in FILES.items():
    open(os.path.join(SRC, name), "w").write(text)
EMBEDDED = {json.dumps(masters)}
for name, m in EMBEDDED.items():
    # una master caricata dall'utente (Add Input → dataset con lo stesso nome file) ha la precedenza
    user = sorted(glob.glob(f"/kaggle/input/**/{{name}}", recursive=True)) + sorted(glob.glob(f"/kaggle/input/**/{{name[:-5]}}.png", recursive=True))
    dst = os.path.join(MASTERS, os.path.basename(user[0]) if user else name)
    if user:
        shutil.copy(user[0], dst); print("master caricata:", user[0])
    else:
        data = base64.b64decode(m["b64"]); assert hashlib.sha256(data).hexdigest() == m["sha256"]
        open(dst, "wb").write(data); print("master originale incorporata:", name, m["sha256"][:12])
sys.path.insert(0, SRC)
"""),
        md("## 3. Ripresa da un'interruzione\nSe una sessione si è interrotta: **Add Input → Your Work → Notebook Output** della versione precedente. Le varianti già fatte vengono saltate."),
        code("""
prev = sorted(glob.glob("/kaggle/input/**/evolv_pilot/state.json", recursive=True))
if prev and not os.path.exists(os.path.join(WORK, "state.json")):
    src_dir = os.path.dirname(prev[-1])
    for sub in ("generated", "rgba", "qa"):
        if os.path.isdir(os.path.join(src_dir, sub)):
            shutil.copytree(os.path.join(src_dir, sub), os.path.join(WORK, sub), dirs_exist_ok=True)
    shutil.copy(prev[-1], os.path.join(WORK, "state.json"))
    print("ripresa da", src_dir, "—", len(json.load(open(prev[-1]))["done"]), "passi già completati")
else:
    print("nessuna ripresa: si parte da zero" if not prev else "stato già presente in WORK")
"""),
        md("## 4. Modelli (scaricati una volta per sessione, revisione fissata)"),
        code("""
import localgen as LG, pilot as P
from huggingface_hub import snapshot_download
t = time.time()
snapshot_download(LG.SDXL_INPAINT, revision=LG.SDXL_REVISION, cache_dir=CACHE,
                  allow_patterns=["*.json", "*.txt", "unet/diffusion_pytorch_model.fp16.safetensors", "vae/diffusion_pytorch_model.fp16.safetensors",
                                  "text_encoder/model.fp16.safetensors", "text_encoder_2/model.fp16.safetensors", "tokenizer/*", "tokenizer_2/*"])
u2 = os.path.expanduser("~/.u2net"); os.makedirs(u2, exist_ok=True)
onnx = os.path.join(u2, P.BG_ONNX)
if not os.path.exists(onnx):
    for i in range(5):
        r = subprocess.run(["curl", "-sSL", "-C", "-", "--retry", "5", "-o", onnx, "https://github.com/danielgatis/rembg/releases/download/v0.0.0/" + P.BG_ONNX])
        if r.returncode == 0: break
print(f"modelli pronti in {time.time()-t:.0f}s")
"""),
        md("## 5. Generazione (checkpoint dopo ogni variante)"),
        code("""
pilot = P.Pilot(WORK, MASTERS, steps=STEPS, variants=VARIANTS, base_seed=BASE_SEED, cache=CACHE, only=ONLY)
t = time.time(); pilot.generate(); print(f"generazione: {time.time()-t:.0f}s")
"""),
        md("## 6. Trasparenza, colore della pelle e controlli automatici"),
        code("""
t = time.time(); pilot.finish(); pilot.qa(); print(f"rifinitura e controlli: {time.time()-t:.0f}s")
"""),
        md("## 7. Selezione\nOgni foglio mostra le varianti di un asset con esito e punteggio; ★ = scelta automatica. Per cambiare: imposta `OVERRIDE` nella cella 1 e riesegui solo le celle 1, 7 e 8."),
        code("""
from IPython.display import Image as Show, display
sel = pilot.select(OVERRIDE)
for name, s in sel.items():
    print(f"{name:34s} → {s['variant']}  [{s['status']}] {s['why']} {s.get('warning', '')}")
    display(Show(os.path.join(WORK, "sheets", os.path.splitext(name)[0] + ".jpg"), width=900))
"""),
        md("## 8. Esportazione per l'importatore V5"),
        code("""
zip_path = pilot.export(sel, allow_review=ALLOW_REVIEW_IN_ZIP)
if ON_KAGGLE:  # also at the top of the Output tab, easy to find from a phone
    shutil.copy(zip_path, os.path.join(os.path.dirname(WORK), os.path.basename(zip_path)))
print("ZIP:", zip_path)
print("Importazione (sul computer con il repo): python3 -I scripts/avatar/import_batch.py --from", os.path.basename(zip_path), "--dry-run")
"""),
    ]
    for i, c in enumerate(cells):
        c["id"] = f"evolv-{i:02d}"  # nbformat 4.5 requires cell ids
    nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                                       "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(nb, f, indent=1)
    print(OUT, os.path.getsize(OUT) // 1024, "KB")


if __name__ == "__main__":
    main()

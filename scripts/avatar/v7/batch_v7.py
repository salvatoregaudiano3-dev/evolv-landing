"""V7.1 batch engine for FLUX.2 [klein] 4B (Apache 2.0): resumable, checkpointed, memory-staged.

A spec is a JSON list of jobs:
  {"id": "m_full_slim", "type": "gen",  "prompt": "...", "refs": ["a.png", "b.png"], "w": 768, "h": 1536, "seed": 7, "out": "x.png"}
  {"id": "...",         "type": "heal", "prompt": "...", "image": "crop.png", "mask": "band.png", "refs": [...],
   "strength": 0.75, "seed": 7, "out": "y.png"}
Paths are relative to the spec's folder.

Why it is faster than one process per image: on this 15 GB CPU machine loading costs ~4.5 min per image (text
encoder 8 GB, then transformer + VAE 8 GB). Here every prompt is encoded once in stage 1 (encoder only, then freed)
and cached on disk, and stage 2 keeps the transformer loaded for all jobs.

Resume: a job is done when its output exists and state.json holds the same input hash (spec fields + the bytes of
its input images); anything else is (re)run. State is written after every job (atomic rename), so an interruption
loses at most the job in progress. A failing job is recorded and the batch goes on.
ETA: seconds per job are recorded; the estimate for what is left uses the measured seconds per token.

usage: batch_v7.py SPEC.json [--state STATE.json] [--cache HF] [--only id ...] [--dry]
"""
import argparse, copy, gc, hashlib, json, os, resource, sys, time
import numpy as np

MODEL = "black-forest-labs/FLUX.2-klein-4B"
REVISION = "e7b7dc27f91deacad38e78976d1f2b499d76a294"


def sha(b):
    return hashlib.sha256(b).hexdigest()[:16]


def job_hash(j, root):
    h = hashlib.sha256(json.dumps({k: j[k] for k in sorted(j) if k not in ("out",)}, sort_keys=True).encode())
    for p in j.get("refs", []) + [j[k] for k in ("image", "mask") if k in j]:
        h.update(open(os.path.join(root, p), "rb").read())
    h.update(MODEL.encode() + REVISION.encode())
    return h.hexdigest()[:16]


def tokens(j):
    w, h = (j["w"], j["h"]) if j["type"] == "gen" else j["_size"]
    return (w // 16) * (h // 16)


def atomic_json(obj, p):
    t = p + ".tmp"
    json.dump(obj, open(t, "w"), indent=1)
    os.replace(t, p)


def rss_gb():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 / 1024, 2)


def eta(state, pending):
    rates = [v["seconds"] / max(v["tokens"], 1) for v in state.values() if v.get("status") == "done" and v.get("tokens")]
    if not rates:
        return None
    r = float(np.median(rates))
    return round(sum(r * tokens(j) for j in pending) / 60, 1)


def load_refs(root, refs, ref_max):
    from PIL import Image
    out = []
    for r in refs:
        im = Image.open(os.path.join(root, r)).convert("RGB")
        s = ref_max / max(im.size)
        if s < 1:
            im = im.resize((round(im.width * s / 16) * 16, round(im.height * s / 16) * 16), Image.LANCZOS)
        out.append(im)
    return out


def run_heal(pipe, j, root, emb, ref_max):
    """masked SDEdit + blended latents (see klein_heal.py)."""
    import torch
    from PIL import Image
    from diffusers.pipelines.flux2.pipeline_flux2_klein import compute_empirical_mu, retrieve_timesteps
    im = Image.open(os.path.join(root, j["image"])).convert("RGB")
    W, H = im.size
    dt = pipe.transformer.dtype
    with torch.no_grad():
        x = pipe.image_processor.preprocess(im, height=H, width=W).to(pipe.vae.device, pipe.vae.dtype)
        x0p = pipe._pack_latents(pipe._encode_vae_image(x, generator=None)).to(dt)
    mk = Image.open(os.path.join(root, j["mask"])).convert("L").resize((W // 16, H // 16), Image.BOX)
    m = torch.from_numpy((np.asarray(mk).astype(np.float32) / 255 > 0.02).astype(np.float32)).reshape(1, -1, 1).to(dt)
    n = j.get("steps", 4)
    sig = list(np.linspace(1.0, 1 / n, n)[int(round((1 - j.get("strength", 0.75)) * n)):])
    sch = copy.deepcopy(pipe.scheduler)
    retrieve_timesteps(sch, len(sig), "cpu", sigmas=sig, mu=compute_empirical_mu(image_seq_len=x0p.shape[1], num_steps=len(sig)))
    S = sch.sigmas.cpu().numpy().tolist()
    g = torch.Generator(device="cpu").manual_seed(j.get("seed", 7))
    noise = torch.randn(x0p.shape, generator=g, dtype=torch.float32).to(dt)
    lat0 = ((1 - S[0]) * x0p + S[0] * noise).permute(0, 2, 1).reshape(1, -1, H // 16, W // 16)

    def cb(p, i, t, kw):
        s1 = S[i + 1]
        kw["latents"] = m * kw["latents"] + (1 - m) * ((1 - s1) * x0p + s1 * noise)
        return kw
    refs = load_refs(root, j.get("refs", []), ref_max)
    with torch.no_grad():
        return pipe(image=refs or None, prompt_embeds=emb, width=W, height=H, sigmas=sig, num_inference_steps=len(sig),
                    latents=lat0, guidance_scale=1.0, generator=g, callback_on_step_end=cb).images[0]


def run_gen(pipe, j, root, emb, ref_max):
    import torch
    g = torch.Generator(device="cpu").manual_seed(j.get("seed", 7))
    refs = load_refs(root, j.get("refs", []), ref_max)
    with torch.no_grad():
        return pipe(image=refs or None, prompt_embeds=emb, width=j["w"], height=j["h"], num_inference_steps=j.get("steps", 4),
                    guidance_scale=1.0, generator=g).images[0]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("spec")
    ap.add_argument("--state")
    ap.add_argument("--cache", default=os.environ.get("HF_HOME"))
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--ref-max", type=int, default=768)
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args(argv)
    root = os.path.dirname(os.path.abspath(a.spec))
    jobs = json.load(open(a.spec))
    if a.only:
        jobs = [j for j in jobs if j["id"] in a.only]
    sp = a.state or os.path.join(root, "state.json")
    state = json.load(open(sp)) if os.path.exists(sp) else {}
    from PIL import Image
    pending = []
    for j in jobs:
        if j["type"] == "heal":
            j["_size"] = Image.open(os.path.join(root, j["image"])).size
        j["_hash"] = job_hash({k: v for k, v in j.items() if not k.startswith("_")}, root)
        s = state.get(j["id"], {})
        if not (s.get("status") == "done" and s.get("hash") == j["_hash"] and os.path.exists(os.path.join(root, j["out"]))):
            pending.append(j)
    print(json.dumps({"jobs": len(jobs), "pending": len(pending), "etaMin": eta(state, pending)}), flush=True)
    if a.dry or not pending:
        return
    import torch
    from diffusers import Flux2KleinPipeline
    torch.set_num_threads(os.cpu_count() or 4)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    dt = torch.bfloat16
    emb_dir = os.path.join(root, "emb")
    os.makedirs(emb_dir, exist_ok=True)
    need = sorted({j["prompt"] for j in pending if not os.path.exists(os.path.join(emb_dir, sha(j["prompt"].encode()) + ".pt"))})
    if need:  # stage 1: text encoder only
        t0 = time.time()
        pe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                               transformer=None, vae=None).to(dev)
        for p in need:
            with torch.no_grad():
                e = pe.encode_prompt(prompt=p, device=dev)
            torch.save((e[0] if isinstance(e, tuple) else e).cpu(), os.path.join(emb_dir, sha(p.encode()) + ".pt"))
        del pe
        gc.collect()
        print(json.dumps({"encoded": len(need), "seconds": round(time.time() - t0, 1), "rssGB": rss_gb()}), flush=True)
    t0 = time.time()  # stage 2: transformer + VAE, kept for all jobs
    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                             text_encoder=None, tokenizer=None).to(dev)
    pipe.set_progress_bar_config(disable=True)
    print(json.dumps({"loaded": round(time.time() - t0, 1), "rssGB": rss_gb()}), flush=True)
    for k, j in enumerate(pending):
        t1 = time.time()
        try:
            emb = torch.load(os.path.join(emb_dir, sha(j["prompt"].encode()) + ".pt")).to(dev)
            img = (run_heal if j["type"] == "heal" else run_gen)(pipe, j, root, emb, a.ref_max)
            out = os.path.join(root, j["out"])
            os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
            tmp = out + ".tmp.png"
            img.save(tmp)
            os.replace(tmp, out)
            rec = {"status": "done", "hash": j["_hash"], "seconds": round(time.time() - t1, 1), "tokens": tokens(j),
                   "seed": j.get("seed", 7), "rssGB": rss_gb(), "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
        except Exception as e:  # recorded, batch goes on
            rec = {"status": "failed", "hash": j["_hash"], "error": repr(e)[:300], "seconds": round(time.time() - t1, 1)}
        state[j["id"]] = rec
        atomic_json(state, sp)
        gc.collect()
        print(json.dumps({"id": j["id"], **rec, "left": len(pending) - k - 1, "etaMin": eta(state, pending[k + 1:])}), flush=True)


if __name__ == "__main__":
    main()

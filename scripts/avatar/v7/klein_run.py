"""V7: FLUX.2 [klein] 4B (Apache 2.0) on CPU or GPU, memory-staged for a 15 GB machine.

Stage 1 loads only the text encoder (Qwen3, ~8 GB bf16), encodes the prompt, frees it.
Stage 2 loads only the transformer + VAE (~8 GB) and samples, with optional reference images
(multi-reference editing: the model sees them as context, no mask, no paste).

usage: klein_run.py --prompt "..." [--ref a.png --ref b.png] --w 768 --h 1536 --steps 4 --seed 7 --out x.png
"""
import argparse, gc, json, os, time
import torch
from PIL import Image

MODEL = "black-forest-labs/FLUX.2-klein-4B"
REVISION = "e7b7dc27f91deacad38e78976d1f2b499d76a294"  # pinned snapshot


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--ref", action="append", default=[])
    ap.add_argument("--ref-max", type=int, default=768, help="longest side of each reference image")
    ap.add_argument("--w", type=int, default=768)
    ap.add_argument("--h", type=int, default=1536)
    ap.add_argument("--steps", type=int, default=4)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--cache", default=os.environ.get("HF_HOME"))
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    from diffusers import Flux2KleinPipeline
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    dt = torch.bfloat16
    torch.set_num_threads(os.cpu_count() or 4)
    t0 = time.time()
    pe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                           transformer=None, vae=None).to(dev)
    with torch.no_grad():
        emb = pe.encode_prompt(prompt=a.prompt, device=dev)
    emb = emb[0] if isinstance(emb, tuple) else emb
    del pe; gc.collect()
    t1 = time.time()
    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                             text_encoder=None, tokenizer=None).to(dev)
    refs = []
    for r in a.ref:
        im = Image.open(r).convert("RGB")
        s = a.ref_max / max(im.size)
        if s < 1:
            im = im.resize((round(im.width * s / 16) * 16, round(im.height * s / 16) * 16), Image.LANCZOS)
        refs.append(im)
    g = torch.Generator(device="cpu").manual_seed(a.seed)
    steps_t = []
    def cb(p, i, t, kw):
        steps_t.append(round(time.time() - t2, 1)); print(f"step {i} {steps_t[-1]}s", flush=True); return kw
    t2 = time.time()
    with torch.no_grad():
        img = pipe(image=refs or None, prompt_embeds=emb, width=a.w, height=a.h, num_inference_steps=a.steps,
                   guidance_scale=1.0, generator=g, callback_on_step_end=cb).images[0]
    img.save(a.out)
    meta = {"model": MODEL, "revision": REVISION, "license": "Apache-2.0", "prompt": a.prompt, "refs": a.ref,
            "refMax": a.ref_max, "size": [a.w, a.h], "steps": a.steps, "seed": a.seed, "device": dev,
            "secondsEncode": round(t1 - t0, 1), "secondsSample": round(time.time() - t2, 1), "stepTimes": steps_t}
    json.dump(meta, open(os.path.splitext(a.out)[0] + ".json", "w"), indent=1)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()

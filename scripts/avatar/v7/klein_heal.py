"""V7.1: masked (local) regeneration with FLUX.2 [klein] 4B, Apache 2.0. No inpainting checkpoint needed.

The image is encoded to latents x0. Sampling starts at sigma0 from (1 - sigma0) * x0 + sigma0 * noise (SDEdit), and
after every step the tokens OUTSIDE the mask are reset to x0 noised to the next sigma (blended latent diffusion), so
only the masked band is re-synthesised, coherently with what surrounds it. The caller composites the result back
with a feathered pixel mask, so outside the band the original pixels are kept exactly.

usage: klein_heal.py --image crop.png --mask band.png --prompt "..." [--ref master.png] --strength 0.7 --out healed.png
"""
import argparse, copy, gc, json, os, time
import numpy as np
import torch
from PIL import Image

MODEL = "black-forest-labs/FLUX.2-klein-4B"
REVISION = "e7b7dc27f91deacad38e78976d1f2b499d76a294"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", required=True)
    ap.add_argument("--mask", required=True, help="white = regenerate")
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--ref", action="append", default=[])
    ap.add_argument("--ref-max", type=int, default=768)
    ap.add_argument("--strength", type=float, default=0.7)
    ap.add_argument("--steps", type=int, default=4, help="steps of the full schedule; ~strength of them are run")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--self-ref", action="store_true", help="also pass the image itself as a reference")
    ap.add_argument("--cache", default=os.environ.get("HF_HOME"))
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    from diffusers import Flux2KleinPipeline
    from diffusers.pipelines.flux2.pipeline_flux2_klein import compute_empirical_mu, retrieve_timesteps
    torch.set_num_threads(os.cpu_count() or 4)
    dev, dt = "cpu", torch.bfloat16
    if torch.cuda.is_available():
        dev = "cuda"
    t0 = time.time()
    pe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                           transformer=None, vae=None).to(dev)
    with torch.no_grad():
        emb = pe.encode_prompt(prompt=a.prompt, device=dev)
    emb = emb[0] if isinstance(emb, tuple) else emb
    del pe; gc.collect()
    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, cache_dir=a.cache, torch_dtype=dt,
                                             text_encoder=None, tokenizer=None).to(dev)
    im = Image.open(a.image).convert("RGB")
    W, H = im.size
    assert W % 16 == 0 and H % 16 == 0, "crop must be a multiple of 16"
    with torch.no_grad():
        x = pipe.image_processor.preprocess(im, height=H, width=W).to(dev, pipe.vae.dtype)
        x0 = pipe._encode_vae_image(x, generator=None)  # (1, 128, H/16, W/16), normalised
    x0p = pipe._pack_latents(x0).to(dt)  # (1, HW, 128), row-major like the latent ids
    mk = Image.open(a.mask).convert("L").resize((W // 16, H // 16), Image.BOX)
    m = torch.from_numpy((np.asarray(mk).astype(np.float32) / 255 > 0.02).astype(np.float32)).reshape(1, -1, 1).to(dt)
    # the schedule the pipeline will build: full n-step flow sigmas, shifted with mu; we start part-way
    n = a.steps
    full = np.linspace(1.0, 1 / n, n)
    k = int(round((1 - a.strength) * n))
    sig = list(full[k:])
    mu = compute_empirical_mu(image_seq_len=x0p.shape[1], num_steps=len(sig))
    sch = copy.deepcopy(pipe.scheduler)
    retrieve_timesteps(sch, len(sig), dev, sigmas=sig, mu=mu)
    S = sch.sigmas.cpu().numpy().tolist()  # shifted, with the final 0
    g = torch.Generator(device="cpu").manual_seed(a.seed)
    noise = torch.randn(x0p.shape, generator=g, dtype=torch.float32).to(dt)
    lat0 = (1 - S[0]) * x0p + S[0] * noise
    refs = []
    for r in ([a.image] if a.self_ref else []) + a.ref:
        ri = Image.open(r).convert("RGB")
        s = a.ref_max / max(ri.size)
        if s < 1:
            ri = ri.resize((round(ri.width * s / 16) * 16, round(ri.height * s / 16) * 16), Image.LANCZOS)
        refs.append(ri)

    def cb(p, i, t, kw):
        s1 = S[i + 1]
        keep = (1 - s1) * x0p + s1 * noise
        kw["latents"] = m * kw["latents"] + (1 - m) * keep
        print(f"step {i} sigma_next {s1:.3f} {time.time() - t1:.0f}s", flush=True)
        return kw
    # latents are passed unpacked (B, C, h, w); prepare_latents packs them
    hh, ww = H // 16, W // 16
    lat0_unpacked = lat0.permute(0, 2, 1).reshape(1, -1, hh, ww)
    t1 = time.time()
    with torch.no_grad():
        out = pipe(image=refs or None, prompt_embeds=emb, width=W, height=H, sigmas=sig, num_inference_steps=len(sig),
                   latents=lat0_unpacked, guidance_scale=1.0, generator=g, callback_on_step_end=cb).images[0]
    out.save(a.out)
    meta = {"model": MODEL, "revision": REVISION, "license": "Apache-2.0", "prompt": a.prompt, "strength": a.strength,
            "sigmas": S, "maskTokens": int(m.sum()), "tokens": int(m.numel()), "size": [W, H], "refs": a.ref,
            "selfRef": a.self_ref, "seed": a.seed, "secondsTotal": round(time.time() - t0, 1),
            "secondsSample": round(time.time() - t1, 1)}
    json.dump(meta, open(os.path.splitext(a.out)[0] + ".json", "w"), indent=1)
    print(json.dumps(meta))


if __name__ == "__main__":
    main()

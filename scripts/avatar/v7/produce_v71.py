"""V7.1 production orchestrator: one command, resumable, for the bases (and, with --catalogue, the time estimate of
the whole catalogue). Every stage is idempotent: re-running after an interruption continues where it stopped.

  1 refs + genspec        (v71_bases)                    skipped when present
  2 generation batch      (batch_v7, resumable, state.json checkpoint after every image)
  3 post1 + heal batch    (graft prep, klein masked heal)
  4 post2 + V6 QA         (unchanged thresholds, pilot_v5 --stage qa)
  5 selective regeneration: every base whose QA status is "fail" is generated again with the next seed (7, 1007, 2007,
    ...) up to --max-attempts; the best attempt is kept (pass > review > fail, then fewer findings); rejected renders
    are kept in gen/rejected/ with their QA, nothing is deleted
  6 assets.json           (compose_v71 assets: bases, split rows, head affines, layers, tones)

usage: produce_v71.py --work W --v6 V6WORK --prev V7DIR [--max-attempts 3] [--estimate] [--catalogue 850]
"""
import argparse, json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
PY = sys.executable
RANK = {"pass": 0, "review": 1, "fail": 2}


def sh(*args):
    print("+", " ".join(args), flush=True)
    subprocess.run([PY, "-I", *args], check=True, cwd=HERE)


def qa_of(w, n):
    p = os.path.join(w, "qa_work", "qa", n + ".json")
    return json.load(open(p)) if os.path.exists(p) else None


def score(q):
    return (RANK.get(q["status"], 3), len(q["fails"]) + len(q["reviews"])) if q else (9, 99)


def estimate(w, catalogue):
    rates = {}
    for sp in ("state.json",):
        p = os.path.join(w, sp)
        if not os.path.exists(p):
            continue
        for k, v in json.load(open(p)).items():
            if v.get("status") == "done" and v.get("tokens"):
                kind = "heal" if k.startswith("heal_") else "gen"
                rates.setdefault(kind, []).append(v["seconds"] / v["tokens"])
    import statistics
    r = {k: statistics.median(v) for k, v in rates.items()}
    if "gen" not in r:
        print("no measurements yet")
        return
    full, bust, edit = 4608, 3520, 4096  # tokens: 768x1536, 1024x880, 1024x1024
    heal = r.get("heal", r["gen"]) * 1376
    per_base = {"full": r["gen"] * full + heal, "bust": r["gen"] * bust + heal}
    rep = {"secondsPerToken": {k: round(v, 4) for k, v in r.items()},
           "minutesPerBase": {k: round(v / 60, 2) for k, v in per_base.items()},
           "minutesPerEdit": round(r["gen"] * edit / 60, 2)}
    if catalogue:
        # catalogue = 32 bases + edits (garments x builds x views, hairstyles, colours, tones), with 30 % retries
        edits = catalogue - 32
        hours = (16 * per_base["full"] + 16 * per_base["bust"] + edits * r["gen"] * edit) * 1.3 / 3600
        rep["catalogueImages"] = catalogue
        rep["catalogueHoursThisMachine"] = round(hours, 1)
    print(json.dumps(rep, indent=1))
    return rep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--v6", required=True)
    ap.add_argument("--prev", required=True)
    ap.add_argument("--cache", default=os.environ.get("HF_HOME"))
    ap.add_argument("--max-attempts", type=int, default=3)
    ap.add_argument("--force", nargs="*", default=[], help="bases rejected by the visual review: regenerated once")
    ap.add_argument("--estimate", action="store_true")
    ap.add_argument("--catalogue", type=int, default=850)
    a = ap.parse_args()
    w = a.work
    if a.estimate:
        estimate(w, a.catalogue)
        return
    common = ["--work", w, "--v6", a.v6]
    if not os.path.exists(os.path.join(w, "refs")):
        sh("v71_bases.py", "refs", *common, "--prev", a.prev)
    if not os.path.exists(os.path.join(w, "gen_spec.json")):
        sh("v71_bases.py", "genspec", *common)
    attempts_p = os.path.join(w, "attempts.json")
    attempts = json.load(open(attempts_p)) if os.path.exists(attempts_p) else {}
    for rnd in range(a.max_attempts):
        cache = ["--cache", a.cache] if a.cache else []
        sh("batch_v7.py", os.path.join(w, "gen_spec.json"), *cache)
        sh("v71_bases.py", "post1", *common)
        sh("batch_v7.py", os.path.join(w, "heal_spec.json"), *cache)
        sh("v71_bases.py", "post2", *common)
        sh("skin_v71.py", "--work", w)
        sh("v71_bases.py", "qa", *common)
        spec = json.load(open(os.path.join(w, "gen_spec.json")))
        sys.path.insert(0, HERE)
        import v71_bases as VB
        have = {j["id"] for j in spec}
        spec += [VB.job_for(g, b, v, n) for g, b, v, n in VB.names() if "gen_" + n not in have]  # reused renders too
        redo = []
        for j in spec:
            n = j["id"][4:]
            q = qa_of(w, n)
            hist = attempts.setdefault(n, [])
            seed = j.get("seed", 7)
            if not any(h["seed"] == seed for h in hist):
                hist.append({"seed": seed, "status": q["status"] if q else None, "score": list(score(q)),
                             "findings": (q["fails"] + q["reviews"]) if q else None})
            forced = n in a.force and len(hist) < 2  # a visual-review reject (e.g. tattoos): one more seed
            if q and (q["status"] == "fail" or forced) and len(hist) < a.max_attempts:
                redo.append(j)
        if not redo:
            break
        for j in redo:  # keep the rejected render and its QA, try the next seed
            n = j["id"][4:]
            rej = os.path.join(w, "gen", "rejected")
            os.makedirs(rej, exist_ok=True)
            shutil.move(os.path.join(w, j["out"]), os.path.join(rej, f"{n}@s{j['seed']}.png"))
            j["seed"] = 7 + 1000 * len(attempts[n])
            if "No tattoos" not in j["prompt"]:  # only the redone jobs change, the others keep their hash
                j["prompt"] += " No tattoos, no jewellery, arms relaxed slightly away from the body with both hands fully visible."
        spec = [j for j in spec if j["id"] in have or any(j is r for r in redo)]  # reused renders only when redone
        json.dump(spec, open(os.path.join(w, "gen_spec.json"), "w"), indent=1)
        json.dump(attempts, open(attempts_p, "w"), indent=1)
        print(json.dumps({"round": rnd + 1, "regenerate": [j["id"] for j in redo]}), flush=True)
    # keep the best attempt where a later seed scored worse
    for n, hist in attempts.items():
        best = min(hist, key=lambda h: tuple(h["score"]))
        cur = hist[-1]
        if best is not cur:
            print(json.dumps({"base": n, "kept": best["seed"], "note": "an earlier attempt scored better; restore gen/rejected/"
                              f"{n}@s{best['seed']}.png and re-run to use it"}), flush=True)
    json.dump(attempts, open(attempts_p, "w"), indent=1)
    sh("compose_v71.py", "assets", "--work", w)
    estimate(w, a.catalogue)
    print("PRODUCE_DONE", time.strftime("%Y-%m-%dT%H:%M:%S"), flush=True)


if __name__ == "__main__":
    main()

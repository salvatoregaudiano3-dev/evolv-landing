"""Contract test of server_reference.py with the FakeBackend (no AI): 403 while not authorized, 401, consent, 422 with
issues, 202 -> phases -> done + manifest + files, 429 + Retry-After, cancel, DELETE purge, photo deleted.

usage: test_server_contract.py FAKE_SRC_DIR GOOD_PHOTO   (FAKE_SRC_DIR holds bust_raw.png, full_raw.png)
"""
import io, json, os, sys, tempfile, time, urllib.request, urllib.error, uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server_reference as SR  # noqa: E402
from PIL import Image  # noqa: E402


def req(method, url, token="u1", body=None, ctype=None):
    h = {"Authorization": f"Bearer {token}"} if token else {}
    if ctype:
        h["Content-Type"] = ctype
    r = urllib.request.Request(url, data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as res:
            return res.status, res.read(), dict(res.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(), dict(e.headers)


def form(photo=None, consent=True, build=None):
    b = uuid.uuid4().hex
    parts = []
    def add(name, data, fn=None, ct=None):
        head = f'--{b}\r\nContent-Disposition: form-data; name="{name}"' + (f'; filename="{fn}"' if fn else "") + "\r\n" + (f"Content-Type: {ct}\r\n" if ct else "") + "\r\n"
        parts.append(head.encode() + data + b"\r\n")
    if photo is not None:
        add("photo", photo, "photo.jpg", "image/jpeg")
    if consent is not None:
        add("consent", json.dumps({"given": consent, "at": "2026-12-14T00:00:00Z", "textVersion": "t"}).encode())
    if build:
        add("build", build.encode())
    return b"".join(parts) + f"--{b}--\r\n".encode(), f"multipart/form-data; boundary={b}"


def main(src, good):
    ok = []
    def check(name, cond):
        ok.append((name, bool(cond)))
        print(("PASS " if cond else "FAIL ") + name)
    good_b = open(good, "rb").read()
    tiny = io.BytesIO(); Image.new("RGB", (200, 260), (128, 128, 128)).save(tiny, "JPEG")
    os.environ.pop("EVOLV_AI_AUTHORIZED", None)
    w0 = tempfile.mkdtemp()
    s0, _ = SR.serve(8791, w0, SR.FakeBackend(src))
    body, ct = form(good_b)
    check("not authorized -> 403 disabled", req("POST", "http://127.0.0.1:8791/jobs", body=body, ctype=ct)[0] == 403)
    s0.shutdown()

    os.environ["EVOLV_AI_AUTHORIZED"] = "1"
    w = tempfile.mkdtemp()
    s, jobs = SR.serve(8792, w, SR.FakeBackend(src), per_day=2, per_month=10, cooldown=0)
    U = "http://127.0.0.1:8792"
    check("no token -> 401", req("POST", U + "/jobs", token=None, body=body, ctype=ct)[0] == 401)
    b2, c2 = form(good_b, consent=None)
    check("no consent -> 400", req("POST", U + "/jobs", body=b2, ctype=c2)[0] == 400)
    b3, c3 = form(tiny.getvalue())
    st, rb, _ = req("POST", U + "/jobs", body=b3, ctype=c3)
    check("bad photo -> 422 + issues", st == 422 and "low_resolution" in json.loads(rb)["issues"])
    t0 = time.time()
    st, rb, _ = req("POST", U + "/jobs", body=body, ctype=ct)
    jid = json.loads(rb).get("jobId")
    check("good photo -> 202 jobId", st == 202 and jid)
    check("upload not kept on disk", not os.listdir(os.path.join(w, "uploads")))
    phases = []
    while True:
        st, rb, _ = req("GET", f"{U}/jobs/{jid}")
        j = json.loads(rb)
        phases.append(j["phase"])
        if j["phase"] in ("done", "failed", "cancelled"):
            break
        time.sleep(0.2)
    check("phases end in done", j["phase"] == "done")
    check("other user cannot read the job", req("GET", f"{U}/jobs/{jid}", token="u2")[0] == 404)
    m = j["result"]["manifest"]
    check("manifest schema + boxes", m["schema"] == "evolv.personal-avatar" and len(m["bust"]["figure"]) == 4 and "face" in m["bust"])
    st, img, h = req("GET", j["result"]["bustUrl"])
    check("bust.webp served", st == 200 and img[:4] == b"RIFF")
    d = os.path.join(w, "users", jid)
    check("photo deleted after generation", not os.path.exists(os.path.join(d, "input.png")))
    print(json.dumps({"endToEndS": round(time.time() - t0, 2), "phases": sorted(set(phases), key=phases.index)}))
    st, _, _ = req("POST", U + "/jobs", body=body, ctype=ct)
    st3, _, h3 = req("POST", U + "/jobs", body=body, ctype=ct)
    check("quota -> 429 + Retry-After", st == 202 and st3 == 429 and int(h3.get("Retry-After", 0)) > 0)
    jobs.quota.per_day = 9
    jobs.backend.delay = 2.0
    st, rb, _ = req("POST", U + "/jobs", body=body, ctype=ct)
    j2 = json.loads(rb)["jobId"]
    time.sleep(0.5)
    req("POST", f"{U}/jobs/{j2}/cancel")
    for _ in range(300):
        ph = json.loads(req("GET", f"{U}/jobs/{j2}")[1])["phase"]
        if ph in ("cancelled", "done", "failed"):
            break
        time.sleep(0.2)
    check("cancel -> cancelled, folder removed", ph == "cancelled" and not os.path.exists(os.path.join(w, "users", j2)))
    req("DELETE", f"{U}/jobs/{jid}")
    check("DELETE purges outputs", not os.path.exists(d) and req("GET", f"{U}/jobs/{jid}")[0] == 404)
    s.shutdown()
    print(json.dumps({"passed": sum(c for _, c in ok), "total": len(ok)}))
    sys.exit(0 if all(c for _, c in ok) else 1)


if __name__ == "__main__":
    main(*sys.argv[1:3])

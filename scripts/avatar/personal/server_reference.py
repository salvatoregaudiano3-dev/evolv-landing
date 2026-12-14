"""Reference backend of the personal avatar provider contract (integration/personal-avatar/PROVIDER_CONTRACT.md).
Python standard library only; ONE process, one worker thread, jobs in memory. It is a reference and a test harness,
not a production server: production puts the same contract behind the real auth (Supabase JWT), a persistent queue
and a GPU worker.

The model sits behind a `Backend` (replaceable provider):
  LocalKleinBackend  FLUX.2 klein 4B through scripts/avatar/v7/batch_v7.py (Apache-2.0, runs where this runs)
  FakeBackend        no AI: returns stored images (tests, and the demo of the contract)
Any external API would be one more Backend; it is NOT allowed without the owner's authorization.

Commercial generation is OFF unless the environment says EVOLV_AI_AUTHORIZED=1: every POST /jobs answers 403
"disabled" (the app shows "creation from a photo is not active yet").

usage: server_reference.py --port 8787 --work DIR [--backend fake:DIR | --backend klein] [--per-day 3 --per-month 10]
"""
import argparse, json, os, shutil, subprocess, sys, threading, time, uuid
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import personal_avatar as PA  # noqa: E402

PHASES = ("queued", "checking", "generating_bust", "generating_full", "finishing", "done", "failed", "cancelled")


class Cancelled(Exception):
    pass


class Backend:
    """Makes {bust_raw.png, full_raw.png} in a user folder prepared by personal_avatar.prepare (input.png + record)."""
    name = "abstract"

    def generate(self, work, user, stage, should_stop):
        raise NotImplementedError


class FakeBackend(Backend):
    """Copies <src>/<stage>_raw.png: the contract and the keying run for real, the model does not."""
    name = "fake"

    def __init__(self, src, delay=0.2):
        self.src, self.delay = src, delay

    def generate(self, work, user, stage, should_stop):
        time.sleep(self.delay)
        if should_stop():
            raise Cancelled()
        shutil.copy(os.path.join(self.src, f"{stage}_raw.png"), os.path.join(PA.udir(work, user), f"{stage}_raw.png"))


class LocalKleinBackend(Backend):
    name = "klein-local"

    def generate(self, work, user, stage, should_stop):
        spec = PA.spec(work, stage)
        jobs = [j for j in json.load(open(spec)) if j["id"].startswith(user + "_")]
        one = os.path.join(work, f"spec_{user}_{stage}.json")
        json.dump(jobs, open(one, "w"))
        p = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "..", "v7", "batch_v7.py"), one, "--cache", os.environ.get("HF_HOME", ""),
                              "--state", os.path.join(work, f"state_{user}_{stage}.json")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        while p.poll() is None:
            if should_stop():
                p.kill()
                raise Cancelled()
            time.sleep(0.5)
        if p.returncode != 0:
            raise RuntimeError(f"generation failed ({p.returncode})")


class Quota:
    def __init__(self, per_day, per_month, cooldown_s=30):
        self.per_day, self.per_month, self.cooldown = per_day, per_month, cooldown_s
        self.log, self.lock = {}, threading.Lock()

    def take(self, who, now=None):
        now = now or time.time()
        with self.lock:
            ts = [t for t in self.log.get(who, []) if now - t < 30 * 86400]
            if ts and now - ts[-1] < self.cooldown:
                return int(self.cooldown - (now - ts[-1])) + 1
            day = [t for t in ts if now - t < 86400]
            if len(day) >= self.per_day:
                return int(day[0] + 86400 - now) + 1
            if len(ts) >= self.per_month:
                return int(ts[0] + 30 * 86400 - now) + 1
            ts.append(now)
            self.log[who] = ts
            return 0

    def refund(self, who):
        """A rejected photo does not count (same rule as the app's UsageLimiter)."""
        with self.lock:
            if self.log.get(who):
                self.log[who].pop()


class Jobs:
    def __init__(self, work, backend, quota):
        self.work, self.backend, self.quota = work, backend, quota
        self.jobs, self.lock = {}, threading.Lock()
        self.queue = []
        self.cv = threading.Condition(self.lock)
        threading.Thread(target=self._worker, daemon=True).start()

    def submit(self, who, photo_bytes, consent, build):
        jid = "j_" + uuid.uuid4().hex[:16]
        d = os.path.join(self.work, "uploads")
        os.makedirs(d, exist_ok=True)
        tmp = os.path.join(d, jid + ".jpg")
        with open(tmp, "wb") as f:
            f.write(photo_bytes)
        try:
            q = PA.check(tmp)
            if not q["ok"]:
                return None, q["issues"]
            rec = PA.prepare(tmp, jid, self.work, consent=True, build=build)  # consent checked by the caller
            rec["consentClient"] = consent
            json.dump(rec, open(os.path.join(PA.udir(self.work, jid), "record.json"), "w"), indent=1)
        finally:
            os.remove(tmp)  # the upload: only the sanitised copy (no metadata) lives until generation ends
        with self.cv:
            self.jobs[jid] = {"jobId": jid, "who": who, "phase": "queued", "progress": 0.0, "cancel": False}
            self.queue.append(jid)
            self.cv.notify()
        return jid, None

    def get(self, jid, who):
        j = self.jobs.get(jid)
        return j if j and j["who"] == who else None

    def cancel(self, jid):
        with self.cv:
            j = self.jobs.get(jid)
            if j and jid in self.queue:  # not started: dropped at once, with its sanitised photo
                self.queue.remove(jid)
                j.update(phase="cancelled", cancel=True)
                PA.delete(self.work, jid)
            elif j and j["phase"] not in ("done", "failed", "cancelled"):
                j["cancel"] = True

    def purge(self, jid):
        self.cancel(jid)
        PA.delete(self.work, jid)
        self.jobs.pop(jid, None)

    def _worker(self):
        while True:
            with self.cv:
                while not self.queue:
                    self.cv.wait()
                jid = self.queue.pop(0)
            j = self.jobs.get(jid)
            if not j:
                continue
            stop = lambda: j["cancel"]  # noqa: E731
            try:
                for phase, prog, stage in (("generating_bust", 0.15, "bust"), ("generating_full", 0.55, "full")):
                    if stop():
                        raise Cancelled()
                    j.update(phase=phase, progress=prog)
                    self.backend.generate(self.work, jid, stage, stop)
                j.update(phase="finishing", progress=0.92)
                PA.finish(self.work)  # keying + manifest; deletes input.png
                d = PA.udir(self.work, jid)
                j.update(phase="done", progress=1.0, result={"manifest": json.load(open(os.path.join(d, "avatar.json"))),
                                                              "bustPath": os.path.join(d, "bust.webp"), "fullPath": os.path.join(d, "full.webp"),
                                                              "build": "declared" if json.load(open(os.path.join(d, "record.json")))["buildSource"] == "user" else "neutral"})
            except Cancelled:
                j.update(phase="cancelled")
                PA.delete(self.work, jid)
            except Exception as e:  # noqa: BLE001
                j.update(phase="failed", error={"code": "provider", "retryable": True, "detail": str(e)[:200]})
                PA.delete(self.work, jid)
            finally:
                p = os.path.join(PA.udir(self.work, jid), "input.png")
                if os.path.exists(p):
                    os.remove(p)  # the photo never outlives its job


BUILDS = {"slim": "A slim build", "medium": PA.NEUTRAL_BUILD, "athletic": "An athletic build", "full": "A full, broad build"}


def make_handler(jobs, base_url, authorized, auth):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _json(self, code, body, headers=None):
            b = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def _who(self):
            return auth(self.headers.get("Authorization", ""))

        def _job_view(self, j):
            out = {"jobId": j["jobId"], "phase": j["phase"], "progress": j["progress"]}
            if "error" in j:
                out["error"] = {k: v for k, v in j["error"].items() if k != "detail"}
            if j["phase"] == "done":
                r = j["result"]
                out["result"] = {"manifest": r["manifest"], "build": r["build"],
                                 "bustUrl": f"{base_url}/files/{j['jobId']}/bust.webp", "fullUrl": f"{base_url}/files/{j['jobId']}/full.webp"}
            return out

        def do_POST(self):
            who = self._who()
            if not who:
                return self._json(401, {"error": "unauthorized"})
            parts = self.path.strip("/").split("/")
            if parts == ["jobs"]:
                if not authorized:
                    return self._json(403, {"error": "disabled"})
                n = int(self.headers.get("Content-Length", 0))
                if n > 15 * 1024 * 1024:
                    return self._json(413, {"error": "too_large"})
                raw = self.rfile.read(n)
                msg = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + self.headers.get("Content-Type", "").encode() + b"\r\n\r\n" + raw)
                fields = {p.get_param("name", header="content-disposition"): p.get_payload(decode=True) for p in msg.iter_parts()} if msg.is_multipart() else {}
                try:
                    consent = json.loads(fields.get("consent", b"{}"))
                except ValueError:
                    consent = {}
                if consent.get("given") is not True:
                    return self._json(400, {"error": "consent_required"})
                if "photo" not in fields:
                    return self._json(400, {"error": "photo_required"})
                wait = jobs.quota.take(who)
                if wait:
                    return self._json(429, {"error": "rate_limited"}, {"Retry-After": str(wait)})
                build = BUILDS.get((fields.get("build") or b"").decode()) if fields.get("build") else None
                jid, issues = jobs.submit(who, fields["photo"], consent, build)
                if not jid:
                    jobs.quota.refund(who)
                    return self._json(422, {"error": "photo_rejected", "issues": issues})
                return self._json(202, {"jobId": jid})
            if len(parts) == 3 and parts[0] == "jobs" and parts[2] == "cancel":
                if jobs.get(parts[1], who):
                    jobs.cancel(parts[1])
                return self._json(200, {"ok": True})
            return self._json(404, {"error": "not_found"})

        def do_GET(self):
            who = self._who()
            if not who:
                return self._json(401, {"error": "unauthorized"})
            parts = self.path.strip("/").split("/")
            if len(parts) == 2 and parts[0] == "jobs":
                j = jobs.get(parts[1], who)
                return self._json(200, self._job_view(j)) if j else self._json(404, {"error": "not_found"})
            if len(parts) == 3 and parts[0] == "files" and parts[2] in ("bust.webp", "full.webp"):
                j = jobs.get(parts[1], who)
                if not j or j["phase"] != "done":
                    return self._json(404, {"error": "not_found"})
                b = open(j["result"]["bustPath" if parts[2] == "bust.webp" else "fullPath"], "rb").read()
                self.send_response(200)
                self.send_header("Content-Type", "image/webp")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
                return None
            return self._json(404, {"error": "not_found"})

        def do_DELETE(self):
            who = self._who()
            if not who:
                return self._json(401, {"error": "unauthorized"})
            parts = self.path.strip("/").split("/")
            if len(parts) == 2 and parts[0] == "jobs" and jobs.get(parts[1], who):
                jobs.purge(parts[1])
            return self._json(200, {"ok": True})

    return H


def dev_auth(header):
    """Reference only: 'Bearer <anything>' -> that token as the user id. Production verifies the Supabase JWT."""
    return header[7:].strip() if header.startswith("Bearer ") and len(header) > 7 else None


def serve(port, work, backend, per_day=3, per_month=10, cooldown=30):
    authorized = os.environ.get("EVOLV_AI_AUTHORIZED") == "1"
    jobs = Jobs(work, backend, Quota(per_day, per_month, cooldown))
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(jobs, f"http://127.0.0.1:{port}", authorized, dev_auth))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, jobs


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--work", required=True)
    ap.add_argument("--backend", default="klein", help="klein | fake:DIR")
    ap.add_argument("--per-day", type=int, default=3)
    ap.add_argument("--per-month", type=int, default=10)
    a = ap.parse_args()
    be = FakeBackend(a.backend[5:]) if a.backend.startswith("fake:") else LocalKleinBackend()
    srv, _ = serve(a.port, a.work, be, a.per_day, a.per_month)
    print(json.dumps({"listening": a.port, "backend": be.name, "authorized": os.environ.get("EVOLV_AI_AUTHORIZED") == "1"}))
    threading.Event().wait()

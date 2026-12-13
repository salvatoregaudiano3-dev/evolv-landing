"""Builds the onboarding preview (one self-contained index.html, images inlined as WebP data URLs).

usage: build_preview.py WORK OUT.html
Reads WORK/users/*/record.json, input_shown.png (prototype only), bust.png, full.png and WORK/report.json."""
import base64, io, json, os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
LABEL = {"id1": "Donna, 34, carnagione media", "id2": "Uomo, 52, carnagione scura", "id3": "Uomo, 27, carnagione chiara, occhiali",
         "id4": "Donna, 61, carnagione chiara con lentiggini", "id5": "Uomo, 40, carnagione olivastra", "id6": "Donna, 23, carnagione scura"}


def durl(path, size, q=84):
    im = Image.open(path)
    im = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
    im.thumbnail(size, Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, "WEBP", quality=q, method=6)
    return "data:image/webp;base64," + base64.b64encode(b.getvalue()).decode()


def main(work, out):
    ids = []
    for u in sorted(os.listdir(os.path.join(work, "users"))):
        d = os.path.join(work, "users", u)
        r = json.load(open(os.path.join(d, "record.json")))
        if r.get("status") != "done" or not os.path.exists(os.path.join(d, "input_shown.png")):
            continue
        ids.append({"id": u, "label": LABEL.get(u, u), "quality": r["quality"],
                    "photo": durl(os.path.join(d, "input_shown.png"), (600, 800)),
                    "bust": durl(os.path.join(d, "bust.png"), (900, 900)),
                    "full": durl(os.path.join(d, "full.png"), (520, 1040))})
    rp = os.path.join(work, "report.json")
    rep = json.load(open(rp)) if os.path.exists(rp) else {}
    note = rep.get("note", "")
    tpl = open(os.path.join(HERE, "preview_template.html"), encoding="utf-8").read()
    data = {"ids": ids, "note": note}
    html = tpl.replace("/*__DATA__*/null", json.dumps(data, separators=(",", ":")).replace("</", "<\\/"))
    open(out, "w", encoding="utf-8").write(html)
    print(json.dumps({"ids": len(ids), "MB": round(os.path.getsize(out) / 2**20, 2)}))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

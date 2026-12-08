#!/usr/bin/env python3
"""Standalone interactive preview of the build selector (V5, V6): one HTML file, images embedded (WebP, base64), no
network. Gender switch, 8 build chips, full figure / bust view, the QA verdict of each image and the measured ratios
to medium (builds_fit_report_v5.json). A preview for approval, not the app's UI.

V6: zoom crops at full resolution (face, neck, hands, skin) for every image, and the individual visual review
(--review JSON: name → {"verdict": "approved"|"review"|"rejected", "note": "..."}) next to the automatic QA. An image
counts as usable only when both say so.

  python3 -I scripts/avatar/build_selector_preview.py --work WORK_DIR --report FIT_REPORT --out preview.html
            [--guides GUIDES_V5 --review REVIEW_JSON --title V6]
"""
import argparse
import base64
import io
import json
import os

from PIL import Image

ORDER = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
         "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
LABEL = {"very-slim": "Molto snella", "slim": "Snella", "medium": "Media", "athletic": "Atletica",
         "muscular": "Muscolosa", "stocky": "Robusta", "curvy": "Formosa", "full": "Piena", "very-full": "Molto piena"}


def b64(path, size, bg=(236, 236, 236)):
    im = Image.open(path).convert("RGBA")
    im.thumbnail(size, Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=82, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


def zoom_boxes(work, guides, g, kind, b):
    """name → (x0, y0, x1, y1) crops at full resolution, from the guide anchors (full) or the master anchors (bust)."""
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import pilot_v5 as V
    name = f"{g}_{kind}_{b}"
    p = V.PilotV5(work, guides, only=[name], log=lambda s: None)
    job = p.jobs[0]
    if kind == "full":
        A = p.view_anchors(job)
        head = A["chin"][1] - A["top"][1]
        hand = 0.108 * (A["ground"][1] - A["top"][1])
        cx = (A["wristL"][0] + A["wristR"][0]) / 2
        def box(c, w, h=None):
            h = h or w
            return [int(c[0] - w / 2), int(c[1] - h / 2), int(c[0] + w / 2), int(c[1] + h / 2)]
        hy = max(A["wristL"][1], A["wristR"][1]) + 0.4 * hand
        hw = abs(A["wristL"][0] - A["wristR"][0]) + 2.4 * hand
        knee = (A["kneeL"][1] + A["kneeR"][1]) / 2 if "kneeL" in A else A["chin"][1] + 4.5 * head
        return {"Volto": box((cx, A["top"][1] + 0.55 * head), 1.3 * head),
                "Collo": box((cx, A["chin"][1] + 0.35 * head), 1.5 * head, 1.0 * head),
                "Mani": box((cx, hy), hw, 2.6 * hand),
                "Pelle (gambe)": box((cx, knee - 0.6 * head), 2.4 * head, 2.4 * head)}
    src, an = p.master_of(job)
    head = an["chin"][1] - an["eyeL"][1]
    cx = (an["eyeL"][0] + an["eyeR"][0]) / 2
    return {"Volto": [int(cx - 1.6 * head), int(an["eyeL"][1] - 1.4 * head), int(cx + 1.6 * head), int(an["chin"][1] + 0.4 * head)],
            "Collo": [int(cx - 1.8 * head), int(an["chin"][1] - 0.3 * head), int(cx + 1.8 * head), int(an["chin"][1] + 1.6 * head)],
            "Spalle": [0, int(an["chin"][1] + 0.6 * head), 1536, 1300]}


def crop_b64(path, box, maxw=640):
    im = Image.open(path).convert("RGBA")
    x0, y0, x1, y1 = box
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(im.width, x1), min(im.height, y1)
    c = im.crop((x0, y0, x1, y1))
    bg = Image.new("RGBA", c.size, (236, 236, 236, 255))
    bg.alpha_composite(c)
    c = bg.convert("RGB")
    if c.width > maxw:
        c = c.resize((maxw, int(c.height * maxw / c.width)), Image.LANCZOS)
    buf = io.BytesIO()
    c.save(buf, "WEBP", quality=85, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--report", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--guides")
    ap.add_argument("--review")
    ap.add_argument("--title", default="V5")
    a = ap.parse_args()
    rep = json.load(open(a.report))
    review = json.load(open(a.review)) if a.review else {}
    data = {}
    for g in "mf":
        for b in ORDER[g]:
            e = {"label": LABEL[b]}
            for view, kind, size in (("full", "full", (360, 720)), ("bust", "wbust", (540, 540))):
                p = os.path.join(a.work, "rgba", f"{g}_{kind}_{b}.png")
                if os.path.exists(p):
                    e[view] = b64(p, size)
                    q = os.path.join(a.work, "qa", f"{g}_{kind}_{b}.json")
                    if os.path.exists(q):
                        r = json.load(open(q))
                        e[view + "QA"] = {"status": r["status"], "notes": (r["fails"] + r["reviews"])[:4]}
                    if a.guides:
                        e[view + "Zoom"] = {k: crop_b64(p, bx) for k, bx in zoom_boxes(a.work, a.guides, g, kind, b).items()}
                    rv = review.get(f"{g}_{kind}_{b}")
                    if rv:
                        e[view + "Review"] = rv
            k = f"{g}_{b}"
            if k in rep:
                e["ratio"] = {m: round(v, 2) for m, v in rep[k]["ratio"].items() if m != "stature"}
                e["maxErr"] = round(rep[k]["maxAbsErr"], 3)
            data[f"{g}_{b}"] = e
    html = TEMPLATE.replace("__DATA__", json.dumps(data)).replace("__ORDER__", json.dumps(ORDER)).replace("__TITLE__", a.title)
    with open(a.out, "w") as f:
        f.write(html)
    print(a.out, os.path.getsize(a.out) // 1024, "KB")


TEMPLATE = """<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Selettore corporatura __TITLE__</title>
<meta name="claude:search" content="Anteprima interattiva di un selettore di corporatura per avatar: si sceglie donna o uomo, figura intera o busto, e una delle otto corporature. Mostra l'immagine generata, l'esito del controllo qualità e i rapporti delle misure rispetto alla corporatura media. Simile al pannello corpo di un editor di personaggi.">
<style>
/* VOICE quiet product preview · IDEA a fitting-room selector · PICTURE the figure itself, large
   COLOUR studio grey ground, ink, one dark accent · TYPE system sans · LAYOUT figure then chips, stacked on phones */
:root{color-scheme:light dark;--bg:light-dark(#f3f2ef,#151515);--fg:light-dark(#18181a,#ececea);--mut:light-dark(#6b6a66,#a3a29d);
--line:light-dark(#dcdad5,#333331);--acc:light-dark(#18181a,#ececea);--card:light-dark(#fff,#1f1f1f);--stage:light-dark(#ececec,#262626)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}body{margin:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);overflow-x:clip;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:18px 20px 6px}h1{font-size:18px;margin:0}p.sub{margin:4px 0 0;color:var(--mut);font-size:13px}
.bar{display:flex;gap:8px;flex-wrap:wrap;padding:10px 20px;align-items:center}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;background:var(--card)}
.seg button{border:0;background:none;min-height:44px;padding:8px 16px;font:inherit;cursor:pointer;color:var(--mut)}
button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.seg button[aria-pressed=true]{background:var(--acc);color:var(--bg)}
main{display:grid;grid-template-columns:minmax(260px,420px) 1fr;gap:20px;padding:6px 20px 20px}
@media(max-width:760px){main{grid-template-columns:1fr}.stage{min-height:0}.stage img{max-height:62vh}.chips{grid-template-columns:repeat(4,minmax(0,1fr))}.chip img{height:92px}}
.stage{background:var(--stage);border-radius:16px;display:flex;align-items:center;justify-content:center;min-height:480px;position:relative}
.stage img{max-width:100%;max-height:72vh;display:block}
.chips{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.chip{border:1px solid var(--line);background:var(--card);color:var(--fg);border-radius:12px;padding:6px;cursor:pointer;text-align:center;font:inherit}
.chip img{width:100%;height:120px;object-fit:contain;background:var(--stage);border-radius:8px}
.chip[aria-pressed=true]{outline:2px solid var(--acc)}
.chip span{display:block;font-size:12px;margin-top:4px}
.meta{margin-top:14px;font-size:13px}.meta table{border-collapse:collapse;width:100%}
.meta td{padding:3px 6px;border-bottom:1px solid var(--line)}.meta td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.qa{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;margin-left:6px}
.qa.pass{background:#d8efdc;color:#163}.qa.review{background:#f6e7c4;color:#640}.qa.fail{background:#f4d2cf;color:#711}
.notes{color:var(--mut);font-size:12px;margin-top:4px}
.missing{color:var(--mut);padding:40px;text-align:center}
.verdict{margin:8px 0 4px;padding:8px 10px;border-radius:10px;font-size:13px;border:1px solid var(--line);background:var(--card)}
.verdict b.ok{color:light-dark(#163,#8fd19e)}.verdict b.no{color:light-dark(#711,#f0a29b)}
.zooms{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}
.zooms button{border:1px solid var(--line);background:var(--card);border-radius:10px;padding:4px;cursor:zoom-in;font:inherit;color:var(--fg);text-align:left}
.zooms img{width:100%;height:120px;object-fit:cover;border-radius:6px;display:block}
.zooms span{font-size:12px;display:block;padding:3px 2px 1px}
.lb{position:fixed;inset:0;background:rgba(0,0,0,.88);display:none;align-items:center;justify-content:center;z-index:9;padding:env(safe-area-inset-top) 8px env(safe-area-inset-bottom)}
.lb.on{display:flex}.lb img{max-width:100%;max-height:88vh;touch-action:pinch-zoom}
.lb button{position:absolute;top:calc(env(safe-area-inset-top) + 8px);right:10px;min-width:44px;min-height:44px;border:0;border-radius:999px;background:#fff;color:#111;font:600 15px system-ui}
.lb p{position:absolute;bottom:calc(env(safe-area-inset-bottom) + 10px);left:0;right:0;text-align:center;color:#eee;margin:0;font-size:13px}
</style></head><body>
<header><h1>Selettore corporatura — anteprima __TITLE__</h1>\n<p class="sub">Immagini di validazione (non produzione). Per ogni immagine: QA automatico e revisione visiva. Usabile solo se entrambi la approvano. Tocca uno zoom per vederlo in grande.</p></header>
<div class="bar">
 <div class="seg" id="g"><button data-v="f" aria-pressed="true">Donna</button><button data-v="m">Uomo</button></div>
 <div class="seg" id="v"><button data-v="full" aria-pressed="true">Figura intera</button><button data-v="bust">Busto</button></div>
</div>
<main><div class="stage" id="stage"></div>
<div><div class="chips" id="chips"></div><div class="meta" id="meta"></div><div class="zooms" id="zooms"></div></div></main>
<div class="lb" id="lb" role="dialog" aria-modal="true" aria-label="Zoom"><img id="lbimg" alt=""><button id="lbx" aria-label="Chiudi">✕</button><p id="lbcap"></p></div>
<script>
{const D=__DATA__,O=__ORDER__;let s={g:"f",v:"full",b:"medium"};
const NM={shoulder:"Spalle",chest:"Torace",waist:"Vita",hip:"Fianchi",arm:"Braccio",thigh:"Coscia",calf:"Polpaccio",neck:"Collo"};
function seg(id,key){document.querySelectorAll('#'+id+' button').forEach(b=>b.onclick=()=>{s[key]=b.dataset.v;
 if(key==='g'&&!O[s.g].includes(s.b))s.b='medium';render()})}
function usable(x){const q=x[s.v+'QA'],r=x[s.v+'Review'];if(!q||!r)return null;return q.status!=='fail'&&r.verdict==='approved'}
const lb=document.getElementById('lb');document.getElementById('lbx').onclick=()=>lb.classList.remove('on');
lb.onclick=ev=>{if(ev.target===lb)lb.classList.remove('on')};
function render(){
 document.querySelectorAll('#g button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===s.g));
 document.querySelectorAll('#v button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===s.v));
 const e=D[s.g+'_'+s.b]||{};const st=document.getElementById('stage');
 st.innerHTML=e[s.v]?`<img alt="${e.label}" src="${e[s.v]}">`:'<div class="missing">Immagine non disponibile per questa vista</div>';
 const c=document.getElementById('chips');c.innerHTML='';
 O[s.g].forEach(b=>{const x=D[s.g+'_'+b]||{};const el=document.createElement('button');el.className='chip';
  el.setAttribute('aria-pressed',b===s.b);const ok=usable(x);el.innerHTML=(x[s.v]?`<img alt="" src="${x[s.v]}">`:'<div style="height:120px"></div>')+`<span>${ok===true?'✓ ':ok===false?'⚠ ':''}${x.label||b}</span>`;
  el.onclick=()=>{s.b=b;render()};c.appendChild(el)});
 const q=e[s.v+'QA'];let h=`<b>${e.label||s.b}</b>`+(q?`<span class="qa ${q.status}">QA ${q.status}</span>`:'');
 if(q&&q.notes.length)h+=`<div class="notes">${q.notes.join(' · ')}</div>`;
 if(e.ratio){h+='<table>'+Object.entries(e.ratio).map(([k,v])=>`<tr><td>${NM[k]||k}</td><td>×${v.toFixed(2)}</td></tr>`).join('')+'</table>';
  h+=`<div class="notes">Scarto massimo dal valore obiettivo: ${(e.maxErr*100).toFixed(1)} %</div>`}
 else if(s.b==='medium')h+='<div class="notes">Riferimento (×1,00)</div>';
 const r=e[s.v+'Review'],u=usable(e);
 if(r)h=`<div class="verdict">${u?'<b class="ok">Usabile</b>':'<b class="no">Da rivedere</b>'} · revisione visiva: ${r.verdict==='approved'?'approvata':r.verdict==='review'?'da rivedere':'respinta'}${r.note?' — '+r.note:''}</div>`+h;
 document.getElementById('meta').innerHTML=h;
 const z=document.getElementById('zooms');z.innerHTML='';
 Object.entries(e[s.v+'Zoom']||{}).forEach(([k,src])=>{const bt=document.createElement('button');
  bt.innerHTML=`<img alt="" src="${src}"><span>🔍 ${k}</span>`;bt.setAttribute('aria-label','Zoom '+k);
  bt.onclick=()=>{document.getElementById('lbimg').src=src;document.getElementById('lbcap').textContent=(e.label||s.b)+' · '+k;lb.classList.add('on')};z.appendChild(bt)})}
seg('g','g');seg('v','v');render();}
</script></body></html>"""

if __name__ == "__main__":
    main()

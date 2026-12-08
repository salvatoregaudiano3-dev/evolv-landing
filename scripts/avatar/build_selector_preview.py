#!/usr/bin/env python3
"""Standalone interactive preview of the build selector (V5): one HTML file, images embedded (WebP, base64), no
network. Gender switch, 8 build chips, full figure / bust view, the QA verdict of each image and the measured ratios
to medium (builds_fit_report_v5.json). A preview for approval, not the app's UI.

  python3 -I scripts/avatar/build_selector_preview.py --work WORK_DIR --report FIT_REPORT --out preview.html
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--report", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    rep = json.load(open(a.report))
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
            k = f"{g}_{b}"
            if k in rep:
                e["ratio"] = {m: round(v, 2) for m, v in rep[k]["ratio"].items() if m != "stature"}
                e["maxErr"] = round(rep[k]["maxAbsErr"], 3)
            data[f"{g}_{b}"] = e
    html = TEMPLATE.replace("__DATA__", json.dumps(data)).replace("__ORDER__", json.dumps(ORDER))
    with open(a.out, "w") as f:
        f.write(html)
    print(a.out, os.path.getsize(a.out) // 1024, "KB")


TEMPLATE = """<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Selettore corporatura V5</title>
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
</style></head><body>
<header><h1>Selettore corporatura — anteprima V5</h1>
<p class="sub">Immagini di validazione (non produzione). Rapporti misurati sulla guida MPFB2 rispetto a "Media"; esito QA V5 per immagine.</p></header>
<div class="bar">
 <div class="seg" id="g"><button data-v="f" aria-pressed="true">Donna</button><button data-v="m">Uomo</button></div>
 <div class="seg" id="v"><button data-v="full" aria-pressed="true">Figura intera</button><button data-v="bust">Busto</button></div>
</div>
<main><div class="stage" id="stage"></div>
<div><div class="chips" id="chips"></div><div class="meta" id="meta"></div></div></main>
<script>
{const D=__DATA__,O=__ORDER__;let s={g:"f",v:"full",b:"medium"};
const NM={shoulder:"Spalle",chest:"Torace",waist:"Vita",hip:"Fianchi",arm:"Braccio",thigh:"Coscia",calf:"Polpaccio",neck:"Collo"};
function seg(id,key){document.querySelectorAll('#'+id+' button').forEach(b=>b.onclick=()=>{s[key]=b.dataset.v;
 if(key==='g'&&!O[s.g].includes(s.b))s.b='medium';render()})}
function render(){
 document.querySelectorAll('#g button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===s.g));
 document.querySelectorAll('#v button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===s.v));
 const e=D[s.g+'_'+s.b]||{};const st=document.getElementById('stage');
 st.innerHTML=e[s.v]?`<img alt="${e.label}" src="${e[s.v]}">`:'<div class="missing">Immagine non disponibile per questa vista</div>';
 const c=document.getElementById('chips');c.innerHTML='';
 O[s.g].forEach(b=>{const x=D[s.g+'_'+b]||{};const el=document.createElement('button');el.className='chip';
  el.setAttribute('aria-pressed',b===s.b);el.innerHTML=(x[s.v]?`<img alt="" src="${x[s.v]}">`:'<div style="height:120px"></div>')+`<span>${x.label||b}</span>`;
  el.onclick=()=>{s.b=b;render()};c.appendChild(el)});
 const q=e[s.v+'QA'];let h=`<b>${e.label||s.b}</b>`+(q?`<span class="qa ${q.status}">QA ${q.status}</span>`:'');
 if(q&&q.notes.length)h+=`<div class="notes">${q.notes.join(' · ')}</div>`;
 if(e.ratio){h+='<table>'+Object.entries(e.ratio).map(([k,v])=>`<tr><td>${NM[k]||k}</td><td>×${v.toFixed(2)}</td></tr>`).join('')+'</table>';
  h+=`<div class="notes">Scarto massimo dal valore obiettivo: ${(e.maxErr*100).toFixed(1)} %</div>`}
 else if(s.b==='medium')h+='<div class="notes">Riferimento (×1,00)</div>';
 document.getElementById('meta').innerHTML=h}
seg('g','g');seg('v','v');render();}
</script></body></html>"""

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Approval sheets of the MPFB2 builds (full figure, depth shading): one sheet of the 16 builds, or before/after.

  python3 -I scripts/avatar/mpfb/builds_sheet.py --guides DIR --out sheet.jpg [--before OLD_DIR --out-ba ba.jpg]
            [--report fit_report.json]

DIR holds <g>_<build>@<g>_full_{depth,mask}.png (render_guides.py --spec, export_guides.py layout).
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ORDER = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
         "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
TINT = {"m": np.array([0.62, 0.66, 0.78]), "f": np.array([0.80, 0.62, 0.50])}


def font(size, bold=False):
    try:
        return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/DejaVuSans{'-Bold' if bold else ''}.ttf", size)
    except OSError:
        return None


def tile(d, g, b, size, tint=None):
    dep = np.asarray(Image.open(os.path.join(d, f"{g}_{b}@{g}_full_depth.png")).convert("L")).astype(np.float32) / 255
    msk = np.asarray(Image.open(os.path.join(d, f"{g}_{b}@{g}_full_mask.png")).convert("L")) > 127
    t = TINT[g] if tint is None else tint
    im = np.full(dep.shape + (3,), 242, np.float32)
    im[msk] = (70 + 150 * dep[msk])[:, None] * t / t.max()
    return Image.fromarray(im.clip(0, 255).astype(np.uint8)).resize(size, Image.LANCZOS), msk


def sheet(d, out, title, report=None):
    cw, ch = 260, 520
    S = Image.new("RGB", (cw * 8, 2 * (ch + 56) + 60), (242, 242, 240))
    dr = ImageDraw.Draw(S)
    dr.text((16, 12), title, fill=(20, 20, 20), font=font(26, True))
    for r, g in enumerate("mf"):
        for c, b in enumerate(ORDER[g]):
            t, _ = tile(d, g, b, (cw, ch))
            y = 60 + r * (ch + 56)
            S.paste(t, (c * cw, y))
            dr.text((c * cw + 10, y + ch + 2), f"{'uomo' if g == 'm' else 'donna'} · {b}", fill=(20, 20, 20), font=font(20))
            if report and f"{g}_{b}" in report:
                e = report[f"{g}_{b}"]["maxAbsErr"]
                dr.text((c * cw + 10, y + ch + 26), f"scarto max {e:+.0%}".replace("+", "±"), fill=(90, 90, 90), font=font(16))
    S.save(out, quality=90)


def before_after(old, new, out):
    """Per build: the V3 silhouette in grey under the V4 one in colour (outline overlap)."""
    cw, ch = 260, 520
    S = Image.new("RGB", (cw * 8, 2 * (ch + 40) + 90), (250, 250, 248))
    dr = ImageDraw.Draw(S)
    dr.text((16, 12), "Prima (V3, grigio) e dopo (V4, colore): stessa scala, stessa altezza di tela", fill=(20, 20, 20), font=font(26, True))
    dr.text((16, 48), "rosso = solo V3 (corpo ridotto in V4) · blu = solo V4 (corpo aumentato in V4) · scuro = comune", fill=(60, 60, 60), font=font(18))
    for r, g in enumerate("mf"):
        for c, b in enumerate(ORDER[g]):
            _, mo = tile(old, g, b, (cw, ch))
            _, mn = tile(new, g, b, (cw, ch))
            im = np.full(mo.shape + (3,), 250, np.uint8)
            im[mo & mn] = (70, 70, 80)
            im[mo & ~mn] = (220, 60, 50)
            im[mn & ~mo] = (40, 110, 230)
            t = Image.fromarray(im).resize((cw, ch), Image.LANCZOS)
            y = 90 + r * (ch + 40)
            S.paste(t, (c * cw, y))
            dr.text((c * cw + 10, y + ch + 2), f"{'uomo' if g == 'm' else 'donna'} · {b}", fill=(20, 20, 20), font=font(20))
    S.save(out, quality=90)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--guides", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="Corporature MPFB2 V4 — figura intera, stessa altezza — per approvazione")
    ap.add_argument("--report")
    ap.add_argument("--before")
    ap.add_argument("--out-ba")
    a = ap.parse_args()
    rep = json.load(open(a.report)) if a.report else None
    sheet(a.guides, a.out, a.title, rep)
    if a.before:
        before_after(a.before, a.guides, a.out_ba)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Thin-plate-spline warps between body builds (AVATAR_INCLUSIVE_PLAN.md §2.6 E6, §4 T6). Pure numpy + Pillow.

- `TPS(src, dst)`: the smooth map f with f(src_i) = dst_i (exact interpolation; `reg` > 0 relaxes it), minimum
  bending energy; `f(points)`, `f.jacobian(points)` (analytic).
- `warp_image(img, tps_inv, size)`: backward warp, out(p) = img(tps_inv(p)), premultiplied bilinear; the field is
  evaluated on a coarse grid (`step` px) and interpolated (bilinear) — exact at grid nodes, smooth in between.
- `stretch(tps, pts)`: singular values of the Jacobian (local scale along the principal directions): 1 = no
  stretch; |σ - 1| is the local stretch reported by the lab.
- `pinned_ring(centre, radius, delta, n)`: control points that move one region rigidly (head, hands, feet).
"""
import numpy as np
from PIL import Image


def _U(r2):
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(r2 > 0, r2 * np.log(r2), 0.0)


class TPS:
    def __init__(self, src, dst, reg=0.0):
        src = np.asarray(src, np.float64)
        dst = np.asarray(dst, np.float64)
        if src.shape != dst.shape or src.shape[0] < 3:
            raise ValueError("TPS needs ≥ 3 matching control points")
        n = len(src)
        self.c = src.mean(0)
        self.sc = float(np.abs(src - self.c).max()) or 1.0  # normalised coordinates: better conditioning
        s = (src - self.c) / self.sc
        K = _U(((s[:, None] - s[None]) ** 2).sum(-1))
        P = np.hstack([np.ones((n, 1)), s])
        L = np.zeros((n + 3, n + 3))
        L[:n, :n] = K + reg * np.eye(n)
        L[:n, n:] = P
        L[n:, :n] = P.T
        Y = np.zeros((n + 3, 2))
        Y[:n] = dst
        sol = np.linalg.lstsq(L, Y, rcond=None)[0]
        self.s, self.w, self.a = s, sol[:n], sol[n:]

    def __call__(self, pts):
        p = (np.asarray(pts, np.float64) - self.c) / self.sc
        out = np.empty((len(p), 2))
        for i in range(0, len(p), 65536):
            q = p[i : i + 65536]
            U = _U(((q[:, None] - self.s[None]) ** 2).sum(-1))
            out[i : i + 65536] = self.a[0] + q @ self.a[1:] + U @ self.w
        return out

    def jacobian(self, pts):
        """(N, 2, 2): J[k, i, j] = ∂f_i / ∂x_j at pts[k] (pixel units)."""
        p = (np.asarray(pts, np.float64) - self.c) / self.sc
        out = np.empty((len(p), 2, 2))
        for i in range(0, len(p), 32768):
            q = p[i : i + 32768]
            d = q[:, None] - self.s[None]  # (m, n, 2)
            r2 = (d ** 2).sum(-1)
            with np.errstate(divide="ignore", invalid="ignore"):
                g = np.where(r2 > 0, 2 * (np.log(r2) + 1), 0.0)  # dU/dx_j = g · d_j
            J = np.einsum("mn,mnj,ni->mij", g, d, self.w)
            out[i : i + 32768] = J + self.a[1:].T[None]
        return out / self.sc  # J above is ∂f/∂q with q = (x - c)/sc, so ∂f/∂x = J / sc


def stretch(tps, pts):
    """Singular values (N, 2) of the Jacobian at pts (σ_max, σ_min)."""
    return np.linalg.svd(tps.jacobian(pts), compute_uv=False)


def field(tps, size, step=4):
    """Dense map (H, W, 2) of tps over the pixel grid of `size` = (w, h), evaluated every `step` px."""
    w, h = size
    gx = np.arange(0, w + step, step, dtype=np.float64)
    gy = np.arange(0, h + step, step, dtype=np.float64)
    G = np.stack(np.meshgrid(gx, gy), -1).reshape(-1, 2)
    F = tps(G).reshape(len(gy), len(gx), 2)
    xs, ys = np.arange(w) / step, np.arange(h) / step
    x0, y0 = np.floor(xs).astype(int), np.floor(ys).astype(int)
    fx, fy = (xs - x0)[None, :, None], (ys - y0)[:, None, None]
    a = F[y0][:, x0]
    b = F[y0][:, x0 + 1]
    c = F[y0 + 1][:, x0]
    d = F[y0 + 1][:, x0 + 1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def sample_rgba(img, X, Y):
    """Premultiplied bilinear sample of an RGBA uint8 array at float coords (transparent outside)."""
    a = img.astype(np.float64)
    pm = np.concatenate([a[..., :3] * a[..., 3:] / 255, a[..., 3:]], -1)
    h, w = a.shape[:2]
    pad = np.zeros((h + 2, w + 2, 4))
    pad[1:-1, 1:-1] = pm
    X, Y = X + 1, Y + 1
    inside = (X >= 0) & (Y >= 0) & (X <= w) & (Y <= h)
    X, Y = np.clip(X, 0, w), np.clip(Y, 0, h)
    x0, y0 = np.minimum(np.floor(X).astype(int), w), np.minimum(np.floor(Y).astype(int), h)
    fx, fy = (X - x0)[..., None], (Y - y0)[..., None]
    out = (pad[y0, x0] * (1 - fx) * (1 - fy) + pad[y0, x0 + 1] * fx * (1 - fy) + pad[y0 + 1, x0] * (1 - fx) * fy + pad[y0 + 1, x0 + 1] * fx * fy)
    out *= inside[..., None]
    al = out[..., 3:]
    rgb = np.where(al > 1e-6, out[..., :3] * 255 / np.maximum(al, 1e-6), 0)
    res = np.concatenate([rgb, al], -1)
    return np.clip(np.round(res), 0, 255).astype(np.uint8)


def warp_image(img, tps_inv, size=None, step=4):
    """out(p) = img(tps_inv(p)): `tps_inv` maps OUTPUT pixels to INPUT pixels (fit it dst → src)."""
    a = np.asarray(img.convert("RGBA")) if isinstance(img, Image.Image) else np.asarray(img)
    size = size or (a.shape[1], a.shape[0])
    F = field(tps_inv, size, step)
    return sample_rgba(a, F[..., 0], F[..., 1])


def pinned_ring(centre, radius, delta, n=16):
    """(src, dst) control points: the centre, a ring of n points and an inner ring of n/2 points at half the radius,
    all moved by the same `delta` (rigid). The inner ring keeps the spline from bulging inside the pinned disc when
    the points just outside it move (one ring of 8: up to 9 px inside a 116 px disc on the synthetic build pair)."""
    c = np.asarray(centre, np.float64)
    pts = [c[None]]
    for rad, k in ((radius, n), (0.5 * radius, max(4, n // 2))):
        ang = np.arange(k) * 2 * np.pi / k
        pts.append(c + rad * np.stack([np.cos(ang), np.sin(ang)], -1))
    src = np.vstack(pts)
    return src, src + np.asarray(delta, np.float64)

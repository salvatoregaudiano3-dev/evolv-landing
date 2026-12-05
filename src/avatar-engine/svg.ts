/** Static SVG serialisation (no DOM, no React): exports, server snapshots, tests. */
import { REST, rigTransforms } from "./animation.ts";
import { clipRuns, compose } from "./compose.ts";
import type { AvatarConfig } from "./config.ts";
import type { Paint } from "./types.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function toSvgString(c: AvatarConfig, viewBox: string, opts: { width?: number; height?: number; background?: string; idPrefix?: string; lod?: "high" | "low" } = {}): string {
  const m = compose(c, { lod: opts.lod });
  const P = opts.idPrefix ?? "";
  const tr = rigTransforms(m, REST);
  const grads = new Map<string, string>();
  const defs: string[] = [];
  const paint = (p: Paint | undefined): string => {
    if (!p) return "none";
    if (typeof p === "string") return p;
    const key = JSON.stringify(p);
    let id = grads.get(key);
    if (!id) {
      id = `${P}g${grads.size}`;
      grads.set(key, id);
      const stops = p.stops.map(([o, col, a]) => `<stop offset="${o}" stop-color="${col}" stop-opacity="${a}"/>`).join("");
      defs.push(
        p.t === "lin"
          ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}">${stops}</linearGradient>`
          : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${p.cx}" cy="${p.cy}" r="${p.r}"${p.sy && p.sy !== 1 ? ` gradientTransform="translate(0 ${p.cy}) scale(1 ${p.sy}) translate(0 ${-p.cy})"` : ""}>${stops}</radialGradient>`,
      );
    }
    return `url(#${id})`;
  };
  const body = m.layers
    .filter((l) => l.shapes.length)
    .map((l) => {
      const shapes = clipRuns(l.shapes, m.clips)
        .map((run) => {
          const paths = run.shapes
            .map((s) => {
              const a = [`d="${s.d}"`, `fill="${esc(paint(s.fill))}"`];
              if (s.stroke) a.push(`stroke="${esc(paint(s.stroke))}"`, `stroke-width="${s.sw ?? 1}"`);
              if (s.op !== undefined) a.push(`opacity="${s.op}"`);
              return `<path ${a.join(" ")}/>`;
            })
            .join("");
          return run.clip ? `<g clip-path="url(#${P}c-${run.clip})">${paths}</g>` : paths;
        })
        .join("");
      return `<g data-layer="${l.id}"${tr[l.rig] ? ` transform="${tr[l.rig]}"` : ""}>${shapes}</g>`;
    })
    .join("");
  const clips = Object.entries(m.clips)
    .map(([id, d]) => `<clipPath id="${P}c-${id}" clipPathUnits="userSpaceOnUse"><path d="${d}"/></clipPath>`)
    .join("");
  const [, , w, h] = viewBox.split(/\s+/).map(Number);
  const W = opts.width ?? w;
  const H = opts.height ?? h;
  const bg = opts.background ? `<rect x="-5000" y="-5000" width="20000" height="20000" fill="${opts.background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${W}" height="${H}"><defs>${clips}${defs.join("")}</defs>${bg}<g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}

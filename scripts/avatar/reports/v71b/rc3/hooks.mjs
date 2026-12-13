import fs from "node:fs"; import { fileURLToPath } from "node:url";
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); } catch (e) {
    if ((spec.startsWith(".") || spec.startsWith("/")) && ctx.parentURL) {
      for (const ext of [".ts", ".tsx", "/index.ts"]) { const u = new URL(spec + ext, ctx.parentURL); if (fs.existsSync(fileURLToPath(u))) return next(u.href, ctx); }
    }
    throw e;
  }
}
export async function load(url, ctx, next) {
  if (url.endsWith(".json")) return next(url, { ...ctx, importAttributes: { type: "json" } });
  return next(url, ctx);
}

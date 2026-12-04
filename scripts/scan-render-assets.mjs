// Lists the pre-rendered layers that actually exist in public/avatar/render, so the
// configurator shows real images where available and labelled blueprints elsewhere
// (no 404 requests). Runs automatically before `next build`.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = "public/avatar/render";
const found = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".webp")) found.push("/" + relative("public", p).split(sep).join("/"));
  }
};
walk(root);
found.sort();
writeFileSync("src/lib/render-available.json", JSON.stringify(found, null, 0) + "\n");
console.log(`render assets available: ${found.length}`);

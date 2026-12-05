// Minimal Chrome DevTools Protocol driver for memory probes (tests/avatar-soak.mjs).
//
// Why not Playwright: Playwright always enables the DevTools *Network* domain on its pages, and the inspector's
// network agent keeps a copy of every loaded resource (data: URLs included) in the renderer for
// Network.getResponseBody. In the dev studio every vector thumbnail is an SVG data URL, so under Playwright
// the renderer's partition_alloc "buffer" partition grows by the size of every thumbnail load (113 MB after 400
// option changes) — memory that a real user's browser never holds. This driver only enables Page, Runtime and
// Performance, so what it measures is the page itself.
//
// Uses the Chromium that Playwright installed (no new dependency). Mouse input goes through
// Input.dispatchMouseEvent (real pointerdown/click events, like a user), not element.click().
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

export const IPHONE_15 = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1",
  width: 393,
  height: 659,
  dpr: 3,
};

/** Playwright's headless shell (what chromium.launch() runs headless), else its full Chromium. */
function defaultExe() {
  const full = require("playwright").chromium.executablePath();
  const m = /^(.*)[\\/]chromium-(\d+)[\\/]/.exec(full);
  const shell = m && join(m[1], `chromium_headless_shell-${m[2]}`, "chrome-headless-shell-linux64", "chrome-headless-shell");
  return shell && existsSync(shell) ? shell : full;
}

export async function launch({ device = IPHONE_15, exe } = {}) {
  exe ??= defaultExe();
  const dir = mkdtempSync(join(tmpdir(), "avatar-cdp-"));
  const proc = spawn(exe, [...(exe.includes("headless-shell") ? [] : ["--headless=new"]),"--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--no-sandbox", "--disable-extensions", "--mute-audio", "about:blank"], { stdio: "ignore" });
  let wsUrl;
  for (let i = 0; i < 200 && !wsUrl; i++) {
    await new Promise((r) => setTimeout(r, 50));
    const f = join(dir, "DevToolsActivePort");
    if (existsSync(f)) {
      const [port, path] = readFileSync(f, "utf8").trim().split("\n");
      if (path) wsUrl = `ws://127.0.0.1:${port}${path}`;
    }
  }
  if (!wsUrl) throw new Error("Chromium did not start");
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      const { res, rej } = pending.get(d.id);
      pending.delete(d.id);
      if (d.error) rej(new Error(`${d.error.message} ${d.error.data ?? ""}`));
      else res(d.result);
    } else for (const l of [...listeners]) l(d);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const once = (pred) =>
    new Promise((r) => {
      const l = (d) => pred(d) && (listeners.delete(l), r(d));
      listeners.add(l);
    });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  for (const t of (await send("Target.getTargets")).targetInfos)
    if (t.type === "page" && t.targetId !== targetId) await send("Target.closeTarget", { targetId: t.targetId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  await s("Page.enable");
  await s("Runtime.enable");
  await s("Performance.enable");
  await s("Emulation.setDeviceMetricsOverride", { width: device.width, height: device.height, deviceScaleFactor: device.dpr, mobile: true });
  await s("Emulation.setUserAgentOverride", { userAgent: device.userAgent });
  await s("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const errors = [];
  listeners.add((d) => d.sessionId === sessionId && d.method === "Runtime.exceptionThrown" && errors.push(d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text));

  const evaluate = async (expression) => {
    const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (expression, timeout = 8000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await evaluate(`!!(${expression})`).catch(() => false)) return true;
      await sleep(40);
    }
    return false;
  };
  const goto = async (url) => {
    const loaded = once((d) => d.sessionId === sessionId && d.method === "Page.loadEventFired");
    await s("Page.navigate", { url });
    await loaded;
  };
  /** Click the element returned by `finder` (a JS expression) like a user: scroll it in, press and release the mouse at its centre. */
  const click = async (finder) => {
    const pt = await evaluate(`(() => { const el = ${finder}; if (!el) return null; el.scrollIntoView({ block: "center", inline: "nearest" }); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (!pt) throw new Error(`not found: ${finder}`);
    await sleep(16);
    const [x, y] = await evaluate(`(() => { const r = (${finder}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await s("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await s("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await s("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  };

  const rendererPids = async () => (await send("SystemInfo.getProcessInfo")).processInfo.filter((x) => x.type === "renderer").map((x) => x.id);
  // The page's renderer: the renderer process whose memory dump holds the most DOM nodes (found once, after load).
  let pagePid;
  const findPagePid = async () => {
    let best = [0, undefined];
    for (const e of await traceDump()) {
      const c = e.ph === "v" && e.args?.dumps?.allocators?.["blink_objects/Node"]?.attrs?.object_count;
      if (c && parseInt(c.value, 16) > best[0]) best = [parseInt(c.value, 16), e.pid];
    }
    pagePid = best[1];
    return pagePid;
  };
  /** Resident memory of the page's renderer process only (other processes and Chromium instances are ignored). */
  const rssMB = async () => {
    let kb = 0;
    for (const pid of pagePid ? [pagePid] : await rendererPids()) {
      try {
        kb += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0);
      } catch {
        /* exited */
      }
    }
    return +(kb / 1024).toFixed(1);
  };
  /** Chrome memory-infra dump (detailed) of the renderer(s): MB per allocator, Blink object counts. */
  const traceDump = async () => {
    const events = [];
    const l = (d) => d.method === "Tracing.dataCollected" && events.push(...d.params.value);
    listeners.add(l);
    const done = once((d) => d.method === "Tracing.tracingComplete");
    await send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["disabled-by-default-memory-infra"], excludedCategories: ["*"], memoryDumpConfig: { triggers: [] } } });
    await send("Tracing.requestMemoryDump", { deterministic: true, levelOfDetail: "detailed" });
    await send("Tracing.end");
    await done;
    listeners.delete(l);
    return events;
  };
  const memoryInfra = async () => parseMemoryInfra(await traceDump(), new Set(pagePid ? [pagePid] : await rendererPids()));
  const gc = async () => {
    await s("HeapProfiler.collectGarbage");
    await sleep(100);
  };
  const metrics = async () => Object.fromEntries((await s("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  const close = () => {
    try {
      ws.close();
    } catch {
      /* closed */
    }
    proc.kill("SIGKILL");
    setTimeout(() => rmSync(dir, { recursive: true, force: true }), 500);
  };
  return { send, s, evaluate, waitFor, goto, click, sleep, rssMB, memoryInfra, traceDump, pagePid: () => pagePid, findPagePid, gc, metrics, errors, close };
}

/** memory-infra trace events → { mb: {allocator: MB}, objects: {Blink type: count}, ccImageEntries }. */
export function parseMemoryInfra(events, pids) {
  const mb = {};
  const objects = {};
  let ccImages = 0;
  for (const e of events) {
    if (e.ph !== "v" || (pids && !pids.has(e.pid)) || !e.args?.dumps?.allocators) continue;
    const al = e.args.dumps.allocators;
    const names = Object.keys(al);
    // a node's size is its own `size` attribute, else the sum of its direct children (no double counting:
    // e.g. partition_alloc/allocated_objects is a second view of partition_alloc/partitions)
    const sizeOf = (n) => {
      const sz = al[n]?.attrs?.size;
      if (sz) return parseInt(sz.value, 16);
      const depth = n.split("/").length + 1;
      return names.filter((m) => m.startsWith(n + "/") && m.split("/").length === depth).reduce((a, m) => a + sizeOf(m), 0);
    };
    const add = (k, bytes) => (mb[k] = (mb[k] ?? 0) + bytes / 1048576);
    for (const t of new Set(names.map((n) => n.split("/")[0]))) if (t !== "blink_objects" && t !== "cc") add(t, sizeOf(t));
    for (const n of ["cc/image_memory", "web_cache/Image_resources", "partition_alloc/partitions/buffer", "partition_alloc/partitions/fast_malloc", "partition_alloc/partitions/layout"])
      if (names.some((m) => m === n || m.startsWith(n + "/"))) add(n, sizeOf(n));
    for (const k of ["Node", "Document", "LayoutObject", "Resource", "JSEventListener"]) {
      const c = al[`blink_objects/${k}`]?.attrs?.object_count;
      if (c) objects[k] = (objects[k] ?? 0) + parseInt(c.value, 16);
    }
    ccImages += names.filter((n) => n.startsWith("cc/image_memory/") && /\/image_\d+$/.test(n)).length;
  }
  const out = Object.fromEntries(
    Object.entries(mb)
      .filter(([, v]) => v >= 0.05)
      .sort((a, c) => c[1] - a[1])
      .map(([k, v]) => [k, +v.toFixed(1)]),
  );
  return { mb: out, objects, ccImageEntries: ccImages };
}

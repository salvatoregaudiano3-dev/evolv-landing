// Interaction test (iPhone 15 emulation). Usage: node tests/interaction.mjs <baseUrl>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok) => (results.push([name, ok]), console.log(`${ok ? "PASS" : "FAIL"}  ${name}`));
const b = await chromium.launch();

// 1. customiser + waitlist on iPhone
{
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  await p.goto(base, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  const vb = () => p.locator("#avatar .stage-figure svg").getAttribute("viewBox");
  check("stage starts in close-up", (await vb()) === "80 4 240 300");
  await p.getByRole("tab", { name: "Body" }).click();
  await p.waitForTimeout(1400);
  check("Body category zooms out to full body", (await vb()) === "-160 0 720 900");
  check("build options rendered", (await p.getByRole("button", { name: "Strong" }).count()) === 1);
  await p.getByRole("button", { name: "Strong" }).click();
  check("build option toggles pressed state", (await p.getByRole("button", { name: "Strong" }).getAttribute("aria-pressed")) === "true");
  await p.getByRole("tab", { name: "Hair" }).click();
  await p.getByRole("radio", { name: "Sand blonde" }).click();
  check("hair colour applied to avatar", (await p.locator('#avatar .stage-figure svg [fill="#CDAE82"]').count()) > 0);
  // waitlist
  await p.locator("#waitlist").scrollIntoViewIfNeeded();
  await p.fill("#wl-email", "test@example.com");
  await p.getByRole("button", { name: "Join the waitlist" }).click();
  await p.waitForTimeout(800);
  check("consent required message shown", (await p.locator("#waitlist [role=alert]").textContent())?.includes("confirm"));
  await p.check('input[name="consent"]');
  await p.getByRole("button", { name: "Join the waitlist" }).click();
  await p.waitForTimeout(1000);
  const msg = (await p.locator("#waitlist [role=alert]").textContent()) ?? "";
  check(`honest message when storage not configured ("${msg.slice(0, 40)}…")`, msg.includes("aren't being stored") || process.env.EXPECT_SUPABASE === "1");
  // FAQ
  await p.locator("#faq summary").first().click();
  check("FAQ opens", await p.locator("#faq details").first().evaluate((d) => d.open));
  await ctx.close();
}
// 2. reduced motion: no intro, content visible
{
  const ctx = await b.newContext({ ...devices["iPhone 15"], reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.goto(base, { waitUntil: "networkidle" });
  check("reduced motion skips intro", (await p.locator('[data-testid="intro"]').count()) === 0);
  check("hero headline visible", await p.getByRole("heading", { level: 1 }).isVisible());
  await ctx.close();
}
await b.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);

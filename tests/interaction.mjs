// Interaction test (iPhone 15 emulation). Usage: node tests/interaction.mjs <baseUrl>
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const results = [];
const check = (name, ok) => (results.push([name, ok]), console.log(`${ok ? "PASS" : "FAIL"}  ${name}`));
// SwiftShader = software WebGL, so the 3D studio renders in headless CI (slow but deterministic).
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

// 1. customiser + waitlist on iPhone
{
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  await p.goto(base, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 8000 });
  // Avatar Studio (real-time 3D)
  await p.evaluate(() => document.querySelector("[data-testid=avatar-studio]").scrollIntoView({ block: "start" }));
  const stage = p.locator("[data-testid=avatar-stage]");
  await p.waitForSelector("[data-testid=avatar-stage][data-status=ready]", { timeout: 120000 });
  check("3D character loads (WebGL canvas ready)", (await p.locator("[data-testid=avatar-canvas]").count()) === 1);
  await p.waitForTimeout(600);
  check("nav hides while the studio is under it (iPhone overlap fix)", (await p.locator("nav[aria-label=Main]").getAttribute("data-hidden")) === "true");
  const shot = () => stage.screenshot();
  const before = await shot();
  await p.getByLabel("Rotate avatar").fill("90");
  await p.waitForTimeout(1500);
  check("rotation slider turns the model", !before.equals(await shot()));
  await p.getByRole("radio", { name: "Female" }).click();
  await p.waitForSelector("[data-testid=avatar-stage][data-status=ready]", { timeout: 120000 });
  check("female toggle loads a female character", (await p.getByRole("button", { name: "Sofia" }).getAttribute("aria-pressed")) === "true");
  await p.getByRole("button", { name: "Elin" }).click();
  await p.waitForSelector("[data-testid=avatar-stage][data-status=ready]", { timeout: 120000 });
  check("character description follows selection", ((await p.getByTestId("character-look").textContent()) ?? "").includes("Blonde"));
  await p.getByLabel("Rotate avatar").fill("0");
  await p.getByRole("radio", { name: "Face" }).click();
  await p.waitForTimeout(2500);
  const face = await shot();
  await p.getByRole("tab", { name: "Hair colour" }).click();
  await p.getByRole("radio", { name: "Black" }).click();
  await p.waitForTimeout(1200);
  check("hair colour really changes the rendered hair", !face.equals(await shot()));
  await p.getByRole("tab", { name: "Coming next" }).click();
  check("unbuilt features listed as in production, not simulated", (await p.getByText("not simulated here").count()) === 1);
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

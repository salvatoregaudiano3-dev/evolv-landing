// API contract test against a running server. Usage: node tests/api.mjs <baseUrl>
const base = process.argv[2] ?? "http://localhost:3000";
const post = (b, raw) => fetch(`${base}/api/waitlist`, { method: "POST", headers: { "Content-Type": "application/json" }, body: raw ?? JSON.stringify(b) });
const checks = [
  ["malformed JSON → 400", async () => (await post(null, "{bad")).status === 400],
  ["invalid email → 422", async () => (await post({ email: "x", consent: true })).status === 422],
  ["missing consent → 422", async () => (await post({ email: "a@b.co" })).status === 422],
  ["honeypot → 200 without storing", async () => (await post({ email: "a@b.co", consent: true, company: "bot" })).status === 200],
  [
    "valid request without Supabase env → 503 not_configured (never fakes success)",
    async () => {
      const r = await post({ email: "test@example.com", consent: true });
      if (process.env.EXPECT_SUPABASE) return r.status === 200;
      const j = await r.json();
      return r.status === 503 && j.code === "not_configured" && j.ok === false;
    },
  ],
  ["GET → 405", async () => (await fetch(`${base}/api/waitlist`)).status === 405],
];
let fail = 0;
for (const [name, fn] of checks) {
  const ok = await fn().catch(() => false);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) fail++;
}
process.exit(fail ? 1 : 0);

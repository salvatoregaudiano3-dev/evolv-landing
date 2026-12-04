import { test } from "node:test";
import assert from "node:assert/strict";
import { validateWaitlist } from "../src/lib/waitlist.ts";
import { levelProgress, xpForLevel } from "../src/lib/xp.ts";

test("waitlist: accepts a valid email with consent and normalises it", () => {
  const r = validateWaitlist({ email: "  Me@Example.COM ", consent: true, focus: "Fitness" });
  assert.deepEqual(r, { ok: true, data: { email: "me@example.com", focus: "Fitness" } });
});

test("waitlist: rejects invalid emails", () => {
  for (const email of ["", "nope", "a@b", "a b@c.com", "x".repeat(250) + "@a.com"]) {
    assert.equal(validateWaitlist({ email, consent: true }).ok, false, email);
  }
});

test("waitlist: requires explicit consent", () => {
  assert.equal(validateWaitlist({ email: "a@b.co", consent: false }).ok, false);
  assert.equal(validateWaitlist({ email: "a@b.co" }).ok, false);
});

test("waitlist: ignores unknown focus values", () => {
  const r = validateWaitlist({ email: "a@b.co", consent: true, focus: "<script>" });
  assert.ok(r.ok && r.data.focus === null);
});

test("waitlist: rejects non-object bodies", () => {
  assert.equal(validateWaitlist(null).ok, false);
  assert.equal(validateWaitlist("a@b.co").ok, false);
});

test("xp: curve increases and level progress is consistent", () => {
  assert.ok(xpForLevel(2) > xpForLevel(1));
  assert.deepEqual(levelProgress(0), { level: 1, into: 0, need: 100, ratio: 0 });
  const p = levelProgress(xpForLevel(1) + 10);
  assert.equal(p.level, 2);
  assert.equal(p.into, 10);
});

import { existsSync, statSync } from "node:fs";
import { CHARACTERS, DEFAULT_STUDIO, charactersFor, switchGender } from "../src/lib/avatar3d.ts";

test("avatar3d: 4 male + 4 female characters, every asset present and mobile-sized", () => {
  assert.equal(charactersFor("male").length, 4);
  assert.equal(charactersFor("female").length, 4);
  for (const c of CHARACTERS) {
    const glb = "public" + c.src;
    assert.ok(existsSync(glb), glb);
    assert.ok(statSync(glb).size < 1.2e6, `${glb} must stay under 1.2 MB`);
    assert.ok(existsSync("public" + c.thumb), c.thumb);
  }
  assert.ok(existsSync("public/avatar/3d/LICENSE-Microsoft-Rocketbox.txt"), "MIT notice must ship with the assets");
});

test("avatar3d: gender switch keeps the slot index", () => {
  const s = switchGender({ ...DEFAULT_STUDIO, character: "m-dre" }, "female");
  assert.equal(s.gender, "female");
  assert.equal(s.character, charactersFor("female")[1].id);
  assert.equal(switchGender(s, "female"), s);
});

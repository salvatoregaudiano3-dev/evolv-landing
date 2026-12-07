/**
 * The package has two entries: `src/index.ts` (what runs) and `src/public.d.ts` (what consumers type-check
 * against, so their compiler never enters `vendor/`). This test fails when they drift apart.
 */
import { describe, expect, it } from "vitest";
import * as runtime from "../src/index";

type Runtime = typeof import("../src/index");
type Declared = typeof import("../src/public");
/* compile-time: each entry is assignable to the other */
const declaredFromRuntime: Declared = null as unknown as Runtime;
const runtimeFromDeclared: Runtime = null as unknown as Declared;
void declaredFromRuntime;
void runtimeFromDeclared;

describe("package entry", () => {
  it("exports the port constants, the engine factory and the editor-extension guard, nothing from the vendored engine", () => {
    expect(Object.keys(runtime).sort()).toEqual(["AVATAR_PORT_VERSION", "createAvatarEngine", "editorExtension"]);
    const engine = runtime.createAvatarEngine({ assets: (key) => key });
    expect(engine.info.portVersion).toBe(runtime.AVATAR_PORT_VERSION);
    expect(engine.resolveLayers(engine.defaults("m"), "bust", 3).status).toBe("ok");
  });
});

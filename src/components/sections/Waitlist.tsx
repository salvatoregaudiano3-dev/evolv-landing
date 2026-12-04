"use client";

import { useState } from "react";
import { FOCUS_AREAS } from "@/lib/waitlist";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Mountain } from "@/components/brand/Logo";

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ok"; already: boolean } | { kind: "error"; msg: string; soon?: boolean };

/** 14 — Waitlist (Supabase-ready; reports honestly when storage is not configured). */
export function Waitlist() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [focus, setFocus] = useState<string>("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fd.get("email"), focus: focus || undefined, consent: fd.get("consent") === "on", company: fd.get("company") }),
      });
      const json = await res.json();
      if (json.ok) setState({ kind: "ok", already: json.status === "already" });
      else setState({ kind: "error", msg: json.error ?? "Something went wrong.", soon: json.code === "not_configured" });
    } catch {
      setState({ kind: "error", msg: "Network error. Please try again." });
    }
  }

  return (
    <section id="waitlist" className="relative overflow-hidden py-28 md:py-40" aria-label="Join the waitlist">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(50%_45%_at_50%_60%,rgba(200,162,122,0.14),transparent_70%)]" />
      <div className="container-x flex flex-col items-center">
        <Mountain className="mb-10 w-14 text-ivory" title="" aria-hidden />
        <SectionHeader index="12" eyebrow="Waitlist" title={["Be first to", "become more."]} align="center" body="EVOLV is in development. Join the waitlist for early access and honest progress updates — no spam." />
        <div className="card mt-12 w-full max-w-lg p-5 md:p-8">
          {state.kind === "ok" ? (
            <div className="py-6 text-center" role="status">
              <p className="text-2xl font-semibold tracking-[-0.03em]">{state.already ? "You're already on the list." : "You're on the list."}</p>
              <p className="mt-2 text-ivory-dim">We&apos;ll write when early access opens.</p>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              <label className="sr-only" htmlFor="wl-email">
                Email
              </label>
              <input
                id="wl-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                placeholder="you@email.com"
                className="h-14 w-full rounded-2xl border border-ivory/10 bg-ink/60 px-5 text-[16px] text-ivory placeholder:text-mute focus:border-ivory/40 focus:outline-none"
              />
              <input type="text" name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
              <fieldset>
                <legend className="mb-2.5 text-[13px] text-ivory-dim">What do you want to improve first? (optional)</legend>
                <div className="flex flex-wrap gap-2">
                  {FOCUS_AREAS.map((f) => (
                    <button
                      type="button"
                      key={f}
                      aria-pressed={focus === f}
                      onClick={() => setFocus(focus === f ? "" : f)}
                      className={`rounded-full border px-3.5 py-2 text-[12px] transition-all active:scale-95 ${focus === f ? "border-ivory bg-ivory text-ink" : "border-ivory/10 text-ivory-dim hover:border-ivory/30"}`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="flex items-start gap-3 text-[13px] leading-snug text-ivory-dim">
                <input type="checkbox" name="consent" required className="mt-0.5 size-4 shrink-0 accent-[#F3EEE5]" />
                I agree to receive emails about EVOLV. I can unsubscribe at any time.
              </label>
              <button
                type="submit"
                disabled={state.kind === "loading"}
                className="mt-1 h-14 rounded-2xl bg-ivory text-[15px] font-semibold text-ink transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {state.kind === "loading" ? "Joining…" : "Join the waitlist"}
              </button>
              {state.kind === "error" && (
                <p role="alert" className={`text-center text-[13px] ${state.soon ? "text-ivory-dim" : "text-[#ff8a80]"}`}>
                  {state.msg}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

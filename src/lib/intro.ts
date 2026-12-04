"use client";

/** Tiny event bus so the hero can start right after the logo intro. */
const EVT = "evolv:intro-done";

export function markIntroDone() {
  if (typeof window === "undefined") return;
  (window as unknown as { __evolvIntro?: boolean }).__evolvIntro = true;
  window.dispatchEvent(new Event(EVT));
}

export function onIntroDone(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  if ((window as unknown as { __evolvIntro?: boolean }).__evolvIntro) {
    cb();
    return () => {};
  }
  window.addEventListener(EVT, cb, { once: true });
  return () => window.removeEventListener(EVT, cb);
}

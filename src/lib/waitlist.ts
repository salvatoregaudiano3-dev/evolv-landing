export const FOCUS_AREAS = ["Fitness", "Mind & focus", "Habits", "Nutrition", "Career & study", "Everything"] as const;

export type WaitlistInput = { email: string; focus?: string; consent: boolean; company?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateWaitlist(raw: unknown): { ok: true; data: { email: string; focus: string | null } } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid request." };
  const r = raw as Record<string, unknown>;
  const email = typeof r.email === "string" ? r.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return { ok: false, error: "Please enter a valid email address." };
  if (r.consent !== true) return { ok: false, error: "Please confirm you agree to receive EVOLV updates." };
  const focus = typeof r.focus === "string" && (FOCUS_AREAS as readonly string[]).includes(r.focus) ? r.focus : null;
  return { ok: true, data: { email, focus } };
}

import { createClient } from "@supabase/supabase-js";
import { validateWaitlist } from "@/lib/waitlist";

/**
 * POST /api/waitlist
 * Stores an email in Supabase (table `waitlist`, see supabase/migrations).
 * If Supabase is not configured yet it answers 503 honestly — it never pretends to save.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  // honeypot: bots fill hidden fields
  if (body && typeof body === "object" && (body as Record<string, unknown>).company) {
    return Response.json({ ok: true, status: "joined" });
  }

  const v = validateWaitlist(body);
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 422 });

  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return Response.json(
      { ok: false, code: "not_configured", error: "The waitlist opens very soon — sign-ups aren't being stored yet. Please check back shortly." },
      { status: 503 },
    );
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await supabase.from("waitlist").insert({ email: v.data.email, focus: v.data.focus, source: "landing-v1" });
  if (error) {
    if (error.code === "23505") return Response.json({ ok: true, status: "already" });
    console.error("waitlist insert failed", error.code);
    return Response.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
  }
  return Response.json({ ok: true, status: "joined" });
}

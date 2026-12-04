-- EVOLV waitlist (apply when the Supabase project is created; not applied yet)
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  focus text,
  source text not null default 'landing',
  created_at timestamptz not null default now(),
  constraint waitlist_email_unique unique (email),
  constraint waitlist_email_len check (char_length(email) <= 254)
);

alter table public.waitlist enable row level security;

-- The public (anon) key may only INSERT. Nobody can read the list with it.
drop policy if exists "anon can join waitlist" on public.waitlist;
create policy "anon can join waitlist"
  on public.waitlist for insert
  to anon
  with check (true);

-- Orvan schema — applied to the dedicated Supabase project `orvan` (ref pvslxbiaqpxcxwkusjry).
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  phone text unique,
  role text not null default 'customer' check (role in ('customer','owner')),
  lang text not null default 'ar',
  created_at timestamptz not null default now()
);

create table if not exists public.restaurants (
  k text primary key,
  city text not null,
  area text,
  listing_only boolean not null default false,
  active boolean not null default true,
  data jsonb not null,               -- name, tags, items, branches, source
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  user_id uuid references public.profiles(id) on delete set null,
  restaurant_k text references public.restaurants(k) on delete set null,
  status text not null default 'live' check (status in ('live','done','cancelled')),
  total numeric(10,2) not null,
  data jsonb not null,               -- items, address, fees, notes, payment
  created_at timestamptz not null default now()
);
create index if not exists orders_user_idx on public.orders(user_id, created_at desc);
create index if not exists orders_rest_idx on public.orders(restaurant_k, created_at desc);

create table if not exists public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'new' check (status in ('new','ok','no')),
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.app_config (key text primary key, value jsonb not null);

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, phone)
  values (new.id, coalesce(new.raw_user_meta_data->>'name','Customer'), new.raw_user_meta_data->>'phone');
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.orders enable row level security;
alter table public.partner_requests enable row level security;
alter table public.app_config enable row level security;

create policy "own profile read" on public.profiles for select using (id = auth.uid() or public.is_owner());
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = 'customer');
create policy "owner manages profiles" on public.profiles for all using (public.is_owner());

create policy "anyone reads active restaurants" on public.restaurants for select using (active or public.is_owner());
create policy "owner manages restaurants" on public.restaurants for all using (public.is_owner());

create policy "customer reads own orders" on public.orders for select using (user_id = auth.uid() or public.is_owner());
create policy "customer creates own orders" on public.orders for insert with check (user_id = auth.uid());
create policy "owner manages orders" on public.orders for update using (public.is_owner());
create policy "owner deletes orders" on public.orders for delete using (public.is_owner());

create policy "anyone submits partner request" on public.partner_requests for insert with check (true);
create policy "owner manages partner requests" on public.partner_requests for all using (public.is_owner());

create policy "anyone reads config" on public.app_config for select using (true);
create policy "owner manages config" on public.app_config for all using (public.is_owner());

-- later migrations applied
revoke execute on function public.is_owner() from public;
grant execute on function public.is_owner() to anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
alter table public.orders drop constraint if exists orders_restaurant_k_fkey;
create policy "customer cancels own live order" on public.orders for update using (user_id = auth.uid() and status = 'live') with check (user_id = auth.uid() and status = 'cancelled');
-- Edge Function `orvan-auth` (see orvan-auth.ts): phone signup without email confirmation + owner password reset.
-- To make someone an owner: update public.profiles set role = 'owner' where phone = '07XXXXXXXX';

-- visitor analytics (applied): tables visitors/visits, RPC track_visit (anon), visit_stats (owner only).
-- See migration `orvan_visitor_analytics` in the project.

-- owner password fallback for viewers that block direct network (Claude artifact viewer): applied migrations
-- `orvan_owner_setup_key`, `orvan_owner_setup_fix_and_seed`, `orvan_owner_credential_mcp`
-- (tables owner_setup, owner_cred; functions consume_owner_key, owner_register_mcp, owner_login_mcp, owner_set_pw_mcp — service/admin only).

-- ===== Security hardening (owner sessions, recovery key, tighter inserts) =====
alter table public.owner_cred add column if not exists lock_level int not null default 0;
create table if not exists public.owner_session (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
alter table public.owner_session enable row level security;
revoke all on public.owner_session from anon, authenticated;
-- functions owner_login2_mcp / owner_check_mcp / owner_logout_mcp / owner_set_pw_mcp / owner_reset_mcp:
--  * login issues a random 32-byte token, only its SHA-256 is stored; progressive lockout (15 min doubling, max 24 h)
--  * check: 20 min idle / 8 h absolute expiry; set_pw and reset (one-time recovery key) revoke every session
--  * execute is revoked from anon/authenticated (only the project owner's connector can call them)
-- orders insert: status must be 'live', total 0..1000, data < 20 kB. partner_requests insert: status 'new', data < 6 kB.

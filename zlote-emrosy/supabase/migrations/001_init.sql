-- =====================================================
-- ZŁOTE EMROSY 2026
-- SUPABASE DATABASE MIGRATION
-- =====================================================

create extension if not exists pgcrypto;

-- =====================================================
-- 1. PROFILE UŻYTKOWNIKÓW
-- =====================================================

create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    discord_id text unique,
    username text,
    avatar_url text,
    vip_verified boolean not null default false,
    is_admin boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- Automatyczne utworzenie profilu po rejestracji Discord OAuth

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (
        id,
        discord_id,
        username,
        avatar_url
    )
    values (
        new.id,
        coalesce(
            new.raw_user_meta_data->>'provider_id',
            new.raw_user_meta_data->>'sub'
        ),
        coalesce(
            new.raw_user_meta_data->>'global_name',
            new.raw_user_meta_data->>'full_name',
            new.raw_user_meta_data->>'name'
        ),
        new.raw_user_meta_data->>'avatar_url'
    )
    on conflict (id) do nothing;

    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();


-- =====================================================
-- 2. KATEGORIE
-- =====================================================

create table if not exists public.categories (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    description text,
    sort_order integer not null default 0,
    is_active boolean not null default true,
    created_at timestamptz not null default now()
);


-- =====================================================
-- 3. NOMINOWANI
-- =====================================================

create table if not exists public.nominees (
    id uuid primary key default gen_random_uuid(),
    category_id uuid not null
        references public.categories(id) on delete cascade,
    display_name text not null,
    avatar_url text,
    description text,
    is_active boolean not null default true,
    created_at timestamptz not null default now()
);

create index if not exists nominees_category_idx
on public.nominees(category_id);


-- =====================================================
-- 4. GŁOSY
-- =====================================================

create table if not exists public.votes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null
        references public.profiles(id) on delete cascade,
    category_id uuid not null
        references public.categories(id) on delete cascade,
    nominee_id uuid not null
        references public.nominees(id) on delete cascade,
    created_at timestamptz not null default now(),

    constraint one_vote_per_category
    unique (user_id, category_id)
);

create index if not exists votes_category_idx
on public.votes(category_id);

create index if not exists votes_nominee_idx
on public.votes(nominee_id);


-- =====================================================
-- 5. USTAWIENIA APLIKACJI
-- =====================================================

create table if not exists public.app_settings (
    key text primary key,
    value jsonb not null default 'null'::jsonb,
    updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value)
values ('voting_open', 'false'::jsonb)
on conflict (key) do nothing;


-- =====================================================
-- 6. FUNKCJA SPRAWDZAJĄCA ADMINA
-- =====================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles
        where id = (select auth.uid())
        and is_admin = true
    );
$$;


-- =====================================================
-- 7. ROW LEVEL SECURITY
-- =====================================================

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.nominees enable row level security;
alter table public.votes enable row level security;
alter table public.app_settings enable row level security;


-- PROFILE

drop policy if exists "Users can read own profile" on public.profiles;

create policy "Users can read own profile"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "Admins can update profiles" on public.profiles;

create policy "Admins can update profiles"
on public.profiles
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());


-- CATEGORIES

drop policy if exists "Public can read active categories" on public.categories;

create policy "Public can read active categories"
on public.categories
for select
to anon, authenticated
using (is_active = true or public.is_admin());

drop policy if exists "Admins manage categories" on public.categories;

create policy "Admins manage categories"
on public.categories
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());


-- NOMINEES

drop policy if exists "Public can read active nominees" on public.nominees;

create policy "Public can read active nominees"
on public.nominees
for select
to anon, authenticated
using (is_active = true or public.is_admin());

drop policy if exists "Admins manage nominees" on public.nominees;

create policy "Admins manage nominees"
on public.nominees
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());


-- VOTES
-- Odczyt głosów tylko przez administratora.
-- Zapisywanie głosów realizuje funkcja submit-vote.

drop policy if exists "Admins can read votes" on public.votes;

create policy "Admins can read votes"
on public.votes
for select
to authenticated
using (public.is_admin());


-- APP SETTINGS

drop policy if exists "Users can read settings" on public.app_settings;

create policy "Users can read settings"
on public.app_settings
for select
to anon, authenticated
using (true);

drop policy if exists "Admins manage settings" on public.app_settings;

create policy "Admins manage settings"
on public.app_settings
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());


-- =====================================================
-- 8. UPRAWNIENIA
-- =====================================================

grant usage on schema public to anon, authenticated;

grant select on public.categories to anon, authenticated;
grant select on public.nominees to anon, authenticated;
grant select on public.app_settings to anon, authenticated;

grant select, update on public.profiles to authenticated;

grant insert, update, delete on public.categories to authenticated;
grant insert, update, delete on public.nominees to authenticated;

grant select on public.votes to authenticated;


-- =====================================================
-- KONIEC MIGRACJI
-- =====================================================

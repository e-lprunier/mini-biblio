-- mini-biblio — schéma de la base
-- À exécuter une fois dans Supabase : SQL Editor → New query → coller → Run.

create extension if not exists vector;   -- pgvector, pour les recommandations par similarité

/* ───────────────────────── Profils ───────────────────────── */

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9_.]{3,30}$'),
  display_name text not null default '',
  avatar_url   text,
  bio          text,
  is_public    boolean not null default false,   -- comme Instagram : privé par défaut
  created_at   timestamptz not null default now()
);

-- Un profil est créé automatiquement à l'inscription (pseudo tiré de l'e-mail, rendu unique).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  base text := regexp_replace(lower(split_part(coalesce(new.email, 'lecteur'), '@', 1)), '[^a-z0-9_.]', '', 'g');
  candidate text;
  n int := 0;
begin
  if length(base) < 3 then base := base || 'lecteur'; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;
  insert into public.profiles (id, username, display_name, avatar_url)
  values (
    new.id,
    candidate,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
-- Comme sur Instagram, on peut trouver un profil privé (pseudo, nom, photo), mais pas voir ses livres.
create policy "profils visibles"        on public.profiles for select using (true);
create policy "je modifie mon profil"   on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

/* ───────────────────────── Livres ───────────────────────── */

create type book_status as enum ('wishlist', 'pile', 'en_cours', 'lu', 'abandonne');

create table public.books (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  isbn           text,
  title          text not null,
  author         text not null default '',
  categories     text[] not null default '{}',
  summary        text,
  cover_url      text,
  publisher      text,
  published_year int,
  page_count     int,
  status         book_status not null default 'wishlist',
  owned          boolean not null default false,
  rating         numeric(2,1) check (rating between 0.5 and 5 and rating * 2 = floor(rating * 2)),
  review         text,
  started_at     date,
  finished_at    date,
  -- embedding du résumé (paraphrase-multilingual-MiniLM-L12-v2 → 384 dimensions), rempli par le moteur de recos
  embedding      vector(384),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index books_user_idx on public.books (user_id, created_at desc);
create index books_isbn_idx on public.books (user_id, isbn) where isbn is not null;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger books_touch before update on public.books
for each row execute function public.touch_updated_at();

alter table public.books enable row level security;

-- Je vois mes livres ; tout le monde voit ceux des profils publics.
create policy "lecture des livres" on public.books for select using (
  auth.uid() = user_id
  or exists (select 1 from public.profiles p where p.id = books.user_id and p.is_public)
);
create policy "ajout de mes livres"        on public.books for insert with check (auth.uid() = user_id);
create policy "modification de mes livres" on public.books for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "suppression de mes livres"  on public.books for delete using (auth.uid() = user_id);

/* ───────────────────────── Recommandations ───────────────────────── */

-- Recommandations écartées (« Pas pour moi ») : on ne les repropose plus.
create table public.rec_dismissed (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rec_key    text not null,               -- ISBN, ou « titre|auteur » normalisé
  created_at timestamptz not null default now(),
  primary key (user_id, rec_key)
);

alter table public.rec_dismissed enable row level security;
create policy "mes recos écartées" on public.rec_dismissed for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Recommandations calculées par le moteur Python (niveau 2, similarité des résumés).
create table public.recommendations (
  user_id      uuid not null references auth.users (id) on delete cascade,
  rec_key      text not null,
  isbn         text,
  title        text not null,
  author       text not null default '',
  cover_url    text,
  summary      text,
  categories   text[] not null default '{}',
  score        real not null,
  reason       text,                       -- « Proche de Les ingénieurs du chaos »
  computed_at  timestamptz not null default now(),
  primary key (user_id, rec_key)
);

alter table public.recommendations enable row level security;
create policy "mes recommandations" on public.recommendations for select using (auth.uid() = user_id);

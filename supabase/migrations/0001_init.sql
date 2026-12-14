-- mini-biblio — schéma initial
-- À exécuter dans Supabase : SQL Editor → New query → coller → Run.

create extension if not exists vector;   -- pgvector, pour les recommandations (V2)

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
  -- V2 : embedding du résumé (paraphrase-multilingual-MiniLM-L12-v2 → 384 dimensions)
  embedding      vector(384),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index books_user_idx on public.books (user_id, created_at desc);
create index books_isbn_idx on public.books (user_id, isbn) where isbn is not null;

-- updated_at automatique
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger books_touch before update on public.books
for each row execute function public.touch_updated_at();

-- Sécurité : chacun ne voit et ne modifie que ses propres livres
alter table public.books enable row level security;

create policy "lecture de mes livres"      on public.books for select using (auth.uid() = user_id);
create policy "ajout de mes livres"        on public.books for insert with check (auth.uid() = user_id);
create policy "modification de mes livres" on public.books for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "suppression de mes livres"  on public.books for delete using (auth.uid() = user_id);

/* mini-biblio — 0007 : citations et notes de lecture, prêts.
   Rejouable. Deux tables privées : seul leur propriétaire les lit et les modifie, même quand son profil est
   public ou qu'il a des amis (elles ne sont ni dans le fil d'activité ni sur la page publique).
   La suppression d'un livre ou du compte les efface (on delete cascade). */

begin;

create table if not exists public.quotes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id    uuid not null references public.books (id) on delete cascade,
  text       text not null check (length(trim(text)) between 1 and 2000),
  page       int check (page is null or page between 0 and 100000),
  note       text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists quotes_book_idx on public.quotes (book_id, created_at);
create index if not exists quotes_user_idx on public.quotes (user_id);

create table if not exists public.loans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id     uuid not null references public.books (id) on delete cascade,
  borrower    text not null check (length(trim(borrower)) between 1 and 80),
  lent_on     date not null default current_date,
  returned_on date,
  created_at  timestamptz not null default now(),
  constraint loans_dates_ok check (returned_on is null or returned_on >= lent_on)
);
-- un seul prêt en cours par livre
create unique index if not exists loans_un_en_cours on public.loans (book_id) where returned_on is null;
create index if not exists loans_user_idx on public.loans (user_id, returned_on);

alter table public.quotes enable row level security;
alter table public.loans  enable row level security;

-- Le livre doit appartenir au lecteur : impossible d'attacher une citation ou un prêt au livre d'un autre.
drop policy if exists "mes citations" on public.quotes;
create policy "mes citations" on public.quotes for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );

drop policy if exists "mes prêts" on public.loans;
create policy "mes prêts" on public.loans for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );

revoke all on public.quotes, public.loans from anon;
grant select, insert, update, delete on public.quotes, public.loans to authenticated;

commit;

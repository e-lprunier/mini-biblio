/* mini-biblio — 0016 : journal des lectures (relectures).
   Rejouable, sans doublon. Indépendante de 0015 (tables, fonctions et triggers différents) : l'ordre 0015 puis 0016
   est le bon, mais l'une ne dépend pas de l'autre.

   - readings : une ligne par lecture d'un livre (date, note, avis facultatif). La première lecture d'un livre est sa
     « lecture », les suivantes sont des « relectures ». Rien n'est écrasé : chaque lecture garde sa date et sa note.
   - Visibilité : comme les livres (la politique de lecture passe par books, dont la RLS s'applique) ; écriture par le
     propriétaire du livre seulement.
   - Synchronisation avec books (triggers) :
       * un livre qui passe « Lu » sans lecture reçoit sa première lecture (date de fin, sinon aujourd'hui ; note du livre) ;
       * books.rating = note de la lecture la plus récente ; books.finished_at = date de la première lecture
         (sauf date estimée) ;
       * modifier la note du livre (étoiles de la fiche, ancienne version de l'app) modifie la lecture la plus récente ;
         modifier sa date de fin modifie la première lecture.
   - Impossible de supprimer la dernière lecture d'un livre « Lu » (il faut d'abord changer son statut).
   - Fil des amis : « a relu » (nouveau type d'événement), pour une relecture datée d'il y a deux jours au plus.
   - Reprise de l'existant : chaque livre « Lu » sans lecture en reçoit une. Date = date de fin, sinon le jour où il
     est passé « Lu » (fil d'activité), sinon la date d'ajout, marquée « estimée » (le bilan annuel ne la compte pas
     tant qu'elle n'est pas corrigée). Note = note actuelle du livre.
   - absorb_books (fusion de doublons) déplace aussi les lectures. */

begin;

create table if not exists public.readings (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id    uuid not null references public.books (id) on delete cascade,
  read_on    date not null default current_date,
  rating     numeric(2,1),
  review     text,
  -- Date déduite de la date d'ajout lors de la reprise de l'existant : approximative, à corriger par le lecteur.
  estimated  boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.readings drop constraint if exists readings_ok;
alter table public.readings add constraint readings_ok check (
  (rating is null or (rating between 0.5 and 5 and rating * 2 = floor(rating * 2)))
  and (review is null or length(review) <= 5000)
  and read_on >= date '1000-01-01'
);
-- Une lecture par livre et par jour : évite les doubles (double appui, reprise rejouée).
create unique index if not exists readings_un_par_jour on public.readings (book_id, read_on);
create index if not exists readings_user_idx on public.readings (user_id, read_on);

alter table public.readings enable row level security;

-- Lecture : exactement les livres visibles (la RLS de books s'applique dans la sous-requête).
drop policy if exists "lecture des lectures" on public.readings;
create policy "lecture des lectures" on public.readings for select
  using (exists (select 1 from public.books b where b.id = book_id));

-- Écriture : le propriétaire, sur ses propres livres.
drop policy if exists "mes lectures : ajout" on public.readings;
create policy "mes lectures : ajout" on public.readings for insert
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );
drop policy if exists "mes lectures : correction" on public.readings;
create policy "mes lectures : correction" on public.readings for update
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );
drop policy if exists "mes lectures : suppression" on public.readings;
create policy "mes lectures : suppression" on public.readings for delete
  using ((select auth.uid()) = user_id);

revoke all on public.readings from anon, authenticated;
grant select on public.readings to anon, authenticated;
grant delete on public.readings to authenticated;
grant insert (book_id, read_on, rating, review) on public.readings to authenticated;
-- book_id : pour la fusion de doublons (absorb_books, appelée avec les droits du lecteur), entre ses propres livres.
grant update (book_id, read_on, rating, review) on public.readings to authenticated;

/* ───────── Lectures → livre ───────── */

-- Recalcule la note (lecture la plus récente) et la date de fin (première lecture, si sa date n'est pas estimée).
create or replace function private.book_from_readings(p_book uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  latest public.readings;
  first  public.readings;
begin
  select * into latest from public.readings where book_id = p_book order by read_on desc, created_at desc limit 1;
  if not found then
    return; -- plus aucune lecture (statut changé, puis lectures supprimées) : le livre garde ce qu'il a
  end if;
  select * into first from public.readings where book_id = p_book order by read_on, created_at limit 1;
  update public.books b
     set rating = latest.rating,
         finished_at = case when first.estimated then b.finished_at else first.read_on end
   where b.id = p_book
     and (b.rating is distinct from latest.rating
          or (not first.estimated and b.finished_at is distinct from first.read_on));
end $$;

create or replace function private.readings_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    perform private.book_from_readings(old.book_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.book_id <> old.book_id) then
    perform private.book_from_readings(new.book_id);
  end if;
  return null;
end $$;

-- Une date corrigée par le lecteur n'est plus estimée.
create or replace function private.readings_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.read_on is distinct from old.read_on then
    new.estimated := false;
  end if;
  return new;
end $$;

-- La dernière lecture d'un livre « Lu » ne se supprime pas directement. Passent : la suppression du livre ou du compte
-- (cascade, donc trigger imbriqué) et la fusion de doublons (absorb_books le signale).
create or replace function private.readings_before_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() = 1
     and coalesce(current_setting('mini_biblio.fusion', true), '') <> 'on'
     and exists (select 1 from public.books b where b.id = old.book_id and b.status = 'lu')
     and not exists (select 1 from public.readings r where r.book_id = old.book_id and r.id <> old.id) then
    raise exception 'derniere lecture : changez d''abord le statut du livre' using errcode = 'P0001';
  end if;
  return old;
end $$;

-- « a relu » dans le fil des amis : une relecture (pas la première lecture) datée d'il y a deux jours au plus.
create or replace function private.readings_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b public.books;
begin
  if new.estimated or new.read_on < current_date - 2 then
    return null;
  end if;
  if not exists (select 1 from public.readings r
                  where r.book_id = new.book_id and r.id <> new.id
                    and (r.read_on, r.created_at) < (new.read_on, new.created_at)) then
    return null; -- première lecture : l'événement « a terminé » vient du changement de statut
  end if;
  select * into b from public.books where id = new.book_id;
  if tg_op = 'INSERT' then
    insert into public.activity (user_id, book_id, kind, title, author, cover_url, rating)
    values (b.user_id, b.id, 'relu', b.title, b.author, b.cover_url, new.rating)
    on conflict on constraint activity_un_par_jour do update set rating = excluded.rating, created_at = now();
  elsif new.rating is distinct from old.rating then
    update public.activity set rating = new.rating
     where book_id = new.book_id and kind = 'relu' and day >= current_date - 2;
  end if;
  return null;
end $$;

drop trigger if exists readings_sync on public.readings;
create trigger readings_sync after insert or update or delete on public.readings
for each row execute function private.readings_sync();

drop trigger if exists readings_before_update on public.readings;
create trigger readings_before_update before update on public.readings
for each row execute function private.readings_before_update();

drop trigger if exists readings_before_delete on public.readings;
create trigger readings_before_delete before delete on public.readings
for each row execute function private.readings_before_delete();

drop trigger if exists readings_activity on public.readings;
create trigger readings_activity after insert or update of rating on public.readings
for each row execute function private.readings_activity();

/* ───────── Livre → lectures ───────── */

create or replace function private.readings_from_book() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Modification venue de book_from_readings (trigger imbriqué) : rien à renvoyer.
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  -- Un livre qui passe « Lu » sans lecture reçoit sa première lecture.
  if new.status = 'lu' and (tg_op = 'INSERT' or old.status is distinct from 'lu')
     and not exists (select 1 from public.readings where book_id = new.id) then
    insert into public.readings (user_id, book_id, read_on, rating)
    values (new.user_id, new.id, coalesce(new.finished_at, current_date), new.rating)
    on conflict do nothing;
    return null;
  end if;
  if tg_op = 'UPDATE' then
    -- Étoiles de la fiche : la note de la lecture la plus récente.
    if new.rating is distinct from old.rating then
      update public.readings set rating = new.rating
       where id = (select id from public.readings where book_id = new.id order by read_on desc, created_at desc limit 1);
    end if;
    -- Date de fin : celle de la première lecture (une date vidée ne supprime rien ; un jour déjà pris ne bouge rien).
    if new.finished_at is distinct from old.finished_at and new.finished_at is not null then
      update public.readings set read_on = new.finished_at
       where id = (select id from public.readings where book_id = new.id order by read_on, created_at limit 1)
         and not exists (select 1 from public.readings where book_id = new.id and read_on = new.finished_at);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists books_readings on public.books;
create trigger books_readings after insert or update of status, rating, finished_at on public.books
for each row execute function private.readings_from_book();

revoke all on function private.book_from_readings(uuid) from public, anon, authenticated;
revoke all on function private.readings_sync() from public, anon, authenticated;
revoke all on function private.readings_before_update() from public, anon, authenticated;
revoke all on function private.readings_before_delete() from public, anon, authenticated;
revoke all on function private.readings_activity() from public, anon, authenticated;
revoke all on function private.readings_from_book() from public, anon, authenticated;

/* ───────── Fil des amis : « a relu » ───────── */

alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind in ('commence', 'termine', 'wishlist', 'ajoute', 'relu'));

/* ───────── Fusion de doublons : les lectures suivent ───────── */

create or replace function public.absorb_books(p_keep uuid, p_drop uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'connexion requise';
  end if;
  if p_drop is null or cardinality(p_drop) = 0 or p_keep = any (p_drop) then
    raise exception 'fusion invalide';
  end if;
  -- Toutes les fiches doivent être à l'appelant (la RLS le garantit déjà ; on le vérifie pour échouer franchement).
  if (select count(*) from public.books where id = p_keep or id = any (p_drop)) <> 1 + cardinality(p_drop)
     or exists (select 1 from public.books where (id = p_keep or id = any (p_drop)) and user_id <> me) then
    raise exception 'livre introuvable';
  end if;
  update public.quotes set book_id = p_keep where book_id = any (p_drop);
  -- Un seul prêt en cours par livre : un prêt en cours sur un double est clos s'il y en a déjà un sur la fiche gardée.
  update public.loans set returned_on = greatest(lent_on, current_date)
   where book_id = any (p_drop) and returned_on is null
     and exists (select 1 from public.loans l where l.book_id = p_keep and l.returned_on is null);
  update public.loans set book_id = p_keep where book_id = any (p_drop);
  -- Lectures : une par jour sur la fiche gardée (le même jour sur deux fiches, c'est la même lecture).
  perform set_config('mini_biblio.fusion', 'on', true);
  delete from public.readings d
   where d.book_id = any (p_drop)
     and (exists (select 1 from public.readings k where k.book_id = p_keep and k.read_on = d.read_on)
          or exists (select 1 from public.readings o where o.book_id = any (p_drop) and o.read_on = d.read_on
                       and (o.created_at, o.id) < (d.created_at, d.id)));
  perform set_config('mini_biblio.fusion', 'off', true);
  update public.readings set book_id = p_keep where book_id = any (p_drop);
  delete from public.books where id = any (p_drop);
end $$;
revoke all on function public.absorb_books(uuid, uuid[]) from public, anon;
grant execute on function public.absorb_books(uuid, uuid[]) to authenticated;

/* ───────── Reprise de l'existant ───────── */

insert into public.readings (user_id, book_id, read_on, rating, estimated, created_at)
select b.user_id, b.id,
       coalesce(b.finished_at,
                (select min(a.day) from public.activity a where a.book_id = b.id and a.kind = 'termine'),
                b.created_at::date),
       b.rating,
       b.finished_at is null
         and not exists (select 1 from public.activity a where a.book_id = b.id and a.kind = 'termine'),
       b.created_at
from public.books b
where b.status = 'lu'
  and not exists (select 1 from public.readings r where r.book_id = b.id)
on conflict do nothing;

commit;

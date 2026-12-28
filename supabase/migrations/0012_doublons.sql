/* mini-biblio — 0012 : jamais deux fiches pour le même livre.
   Rejouable. Aucune donnée existante n'est modifiée.
   - Garde-fou : un lecteur ne peut pas avoir deux livres avec le même ISBN (ISBN-10 et ISBN-13 comparés ensemble).
     S'il en a déjà, la migration s'arrête AVANT de créer la contrainte et dit lesquels fusionner (écran « Doublons »).
   - Les quasi-doublons (même titre normalisé + même auteur, ISBN différent ou absent) ne sont pas interdits :
     deux éditions d'un même livre peuvent être voulues. L'app les signale (écran « Doublons » du Profil), avec la
     normalisation unique de l'app (src/lib/normalize.ts) ; une seconde copie en SQL finirait par en diverger.
   - absorb_books : fin d'une fusion. Les citations et prêts des fiches en double passent sur la fiche gardée,
     puis les doubles sont supprimés, en une seule transaction. Droits de l'appelant (RLS) : on ne fusionne que ses livres. */

begin;

create or replace function private.isbn13(raw text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when d ~ '^\d{13}$' then d
    when d ~ '^\d{9}[\dX]$' then
      '978' || left(d, 9) || (
        (10 - (
          (select sum(substr('978' || left(d, 9), i, 1)::int * case when i % 2 = 0 then 3 else 1 end)
           from generate_series(1, 12) as i)
        % 10)) % 10
      )::text
    else nullif(d, '')
  end
  from (select upper(regexp_replace(coalesce(raw, ''), '[^0-9Xx]', '', 'g')) as d) x
$$;
-- Calcul pur, appelé par l'index ci-dessous à chaque ajout d'un livre, avec les droits du lecteur connecté.
revoke all on function private.isbn13(text) from public, anon;
grant execute on function private.isbn13(text) to authenticated;

do $$
declare
  dups text;
begin
  select string_agg(format('%s (%s fiches)', isbn, n), ', ') into dups
  from (
    select private.isbn13(isbn) as isbn, count(*) as n
    from public.books where isbn is not null and private.isbn13(isbn) is not null
    group by user_id, private.isbn13(isbn) having count(*) > 1
  ) d;
  if dups is not null then
    raise exception 'Livres en double à fusionner avant cette migration (même lecteur, même ISBN) : %', dups;
  end if;
end $$;

create unique index if not exists books_isbn_unique
  on public.books (user_id, private.isbn13(isbn)) where isbn is not null;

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
  delete from public.books where id = any (p_drop);
end $$;
revoke all on function public.absorb_books(uuid, uuid[]) from public, anon;
grant execute on function public.absorb_books(uuid, uuid[]) to authenticated;

commit;

/* mini-biblio — 0011 : « a ajouté un livre » dans le fil des amis.
   Rejouable. Aucune donnée existante n'est modifiée.
   - Nouveau type d'événement « ajoute » : un livre ajouté « À lire », ou un livre de la wishlist passé « À lire »
     (il l'a acheté). Les règles de 0005 restent : rien pour un import en lot (plus de 3 livres d'un coup),
     rien pour un ancien livre « Lu », ni pour « Dans ma collection » ou « Abandonné ».
   - friend_activity : le fil avec book_id, pour ouvrir la fiche du livre (les amis voient déjà la bibliothèque,
     la RLS de books ne change pas). friend_feed reste pour la version en ligne avant fusion. */

begin;

alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check check (kind in ('commence', 'termine', 'wishlist', 'ajoute'));

create or replace function private.activity_on_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from new_books) > 3 then
    return null;
  end if;
  insert into public.activity (user_id, book_id, kind, title, author, cover_url, rating)
  select b.user_id, b.id,
    case b.status when 'wishlist' then 'wishlist' when 'en_cours' then 'commence' when 'pile' then 'ajoute' else 'termine' end,
    b.title, b.author, b.cover_url,
    case when b.status = 'lu' then b.rating end
  from new_books b
  where (b.status in ('wishlist', 'pile') and b.created_at > now() - interval '2 days')
     or b.status = 'en_cours'
     or (b.status = 'lu' and b.finished_at >= current_date - 2)
  on conflict on constraint activity_un_par_jour do update set rating = excluded.rating, created_at = now();
  return null;
end $$;

create or replace function private.activity_on_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'en_cours' or (new.status = 'lu' and new.finished_at >= current_date - 2) then
      insert into public.activity (user_id, book_id, kind, title, author, cover_url, rating)
      values (new.user_id, new.id, case when new.status = 'lu' then 'termine' else 'commence' end,
              new.title, new.author, new.cover_url, case when new.status = 'lu' then new.rating end)
      on conflict on constraint activity_un_par_jour do update set rating = excluded.rating, created_at = now();
    elsif old.status = 'wishlist' and new.status = 'pile' then
      insert into public.activity (user_id, book_id, kind, title, author, cover_url)
      values (new.user_id, new.id, 'ajoute', new.title, new.author, new.cover_url)
      on conflict on constraint activity_un_par_jour do update set created_at = now();
    end if;
  elsif new.rating is distinct from old.rating and new.status = 'lu' then
    update public.activity set rating = new.rating
    where book_id = new.id and kind = 'termine' and day >= current_date - 2;
  end if;
  return null;
end $$;

revoke all on function private.activity_on_insert() from public, anon, authenticated;
revoke all on function private.activity_on_update() from public, anon, authenticated;

-- friend_feed (0005) reste tel quel pour la version en ligne ; friend_activity renvoie en plus l'id du livre.
-- Deux fonctions plutôt qu'un type de retour modifié : 0005 reste rejouable.
create or replace function public.friend_activity(p_before bigint default null, p_limit int default 20)
returns table (id bigint, kind text, title text, author text, cover_url text, rating numeric, created_at timestamptz,
               username text, display_name text, avatar_url text, book_id uuid)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.kind, a.title, a.author, a.cover_url, a.rating, a.created_at, p.username, p.display_name, p.avatar_url, a.book_id
  from public.activity a
  join public.profiles p on p.id = a.user_id
  where private.are_friends(auth.uid(), a.user_id)
    and (p_before is null or a.id < p_before)
  order by a.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
revoke all on function public.friend_activity(bigint, int) from public, anon;
grant execute on function public.friend_activity(bigint, int) to authenticated;

commit;

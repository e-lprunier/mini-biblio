/* mini-biblio — 0005 : amis, fil d'activité, blocages
   À exécuter une fois dans Supabase (SQL Editor → New query → coller → Run), après 0004_ouverture.sql.
   Rejouable : « if not exists », « create or replace », politiques et triggers supprimés puis recréés.

   Règles :
   - Amitié réciproque : A envoie une demande, B l'accepte ou la refuse. Une fois amis, chacun voit la bibliothèque
     de l'autre, même privée. Les profils publics restent visibles par tous.
   - Refus et retrait silencieux ; après un refus, pas de nouvelle demande du même lecteur pendant 30 jours.
   - Blocage : plus de demande, plus de profil, plus de livres, plus de résultat de recherche, dans les deux sens.
   - Toutes les écritures passent par des fonctions (RPC) : aucune table d'amitié n'est modifiable directement. */

begin;

/* ───────── 1. Tables ───────── */

create table if not exists public.friendships (
  requester    uuid not null references auth.users (id) on delete cascade,
  addressee    uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester, addressee),
  constraint friendships_pas_soi_meme check (requester <> addressee)
);
-- Une seule relation par paire, quel que soit le sens de la demande.
create unique index if not exists friendships_paire_idx
  on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee_idx on public.friendships (addressee);

-- Refus : connu seulement du serveur (le demandeur n'en est jamais informé).
create table if not exists public.friend_declines (
  requester   uuid not null references auth.users (id) on delete cascade,
  addressee   uuid not null references auth.users (id) on delete cascade,
  declined_at timestamptz not null default now(),
  primary key (requester, addressee)
);

create table if not exists public.blocks (
  blocker    uuid not null references auth.users (id) on delete cascade,
  blocked    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  constraint blocks_pas_soi_meme check (blocker <> blocked)
);
create index if not exists blocks_blocked_idx on public.blocks (blocked);

-- Fil d'activité : copie du titre, de l'auteur, de la couverture et de la note. Jamais le texte de l'avis.
create table if not exists public.activity (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  book_id    uuid not null references public.books (id) on delete cascade,
  kind       text not null check (kind in ('commence', 'termine', 'wishlist')),
  title      text not null,
  author     text not null default '',
  cover_url  text check (cover_url is null or cover_url ~ '^https://[^\s"''<>]+$'),
  rating     numeric(2,1),
  day        date not null default current_date,
  created_at timestamptz not null default now(),
  -- Plusieurs changements de statut le même jour : un seul événement par livre et par type.
  constraint activity_un_par_jour unique (book_id, kind, day)
);
create index if not exists activity_user_idx on public.activity (user_id, id desc);

-- Événements à notifier (« demande reçue », « demande acceptée ») : lus par le futur envoi de notifications (lot 11).
create table if not exists public.notification_events (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade, -- destinataire
  actor_id     uuid not null references auth.users (id) on delete cascade, -- qui a agi
  kind         text not null check (kind in ('friend_request', 'friend_accepted')),
  created_at   timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists notification_events_user_idx on public.notification_events (user_id, created_at desc);
create index if not exists notification_events_actor_idx on public.notification_events (actor_id, kind, created_at desc);

-- Lien d'invitation personnel : un code aléatoire plutôt que le pseudo (qui peut changer).
alter table public.profiles add column if not exists invite_code text;
update public.profiles set invite_code = substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) where invite_code is null;
alter table public.profiles alter column invite_code set default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
alter table public.profiles alter column invite_code set not null;
create unique index if not exists profiles_invite_code_idx on public.profiles (invite_code);
-- Recherche par début de pseudo.
create index if not exists profiles_username_prefix_idx on public.profiles (username text_pattern_ops);

/* ───────── 2. Fonctions internes (schéma « private », non exposé par l'API) ───────── */

create schema if not exists private;
grant usage on schema private to anon, authenticated;

create or replace function private.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a is not null and b is not null and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
  )
$$;

create or replace function private.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select a is not null and b is not null and exists (
    select 1 from public.blocks k
    where (k.blocker = a and k.blocked = b) or (k.blocker = b and k.blocked = a)
  )
$$;

revoke all on function private.are_friends(uuid, uuid) from public;
revoke all on function private.blocked_between(uuid, uuid) from public;
grant execute on function private.are_friends(uuid, uuid) to anon, authenticated;
grant execute on function private.blocked_between(uuid, uuid) to anon, authenticated;

/* ───────── 3. RLS ───────── */

alter table public.friendships         enable row level security;
alter table public.friend_declines     enable row level security; -- aucune politique : invisible côté client
alter table public.blocks              enable row level security;
alter table public.activity            enable row level security;
alter table public.notification_events enable row level security;

drop policy if exists "mes amitiés" on public.friendships;
create policy "mes amitiés" on public.friendships for select
  using ((select auth.uid()) in (requester, addressee));

drop policy if exists "mes blocages" on public.blocks;
create policy "mes blocages" on public.blocks for select
  using ((select auth.uid()) = blocker);

drop policy if exists "activité de mes amis" on public.activity;
create policy "activité de mes amis" on public.activity for select
  using ((select auth.uid()) = user_id or private.are_friends((select auth.uid()), user_id));

drop policy if exists "mes notifications" on public.notification_events;
create policy "mes notifications" on public.notification_events for select
  using ((select auth.uid()) = user_id);

-- Profils : le sien, les profils publics et ceux des amis ; jamais entre lecteurs qui se bloquent.
drop policy if exists "profils visibles" on public.profiles;
create policy "profils visibles" on public.profiles for select using (
  (select auth.uid()) = id
  or (
    (is_public or private.are_friends((select auth.uid()), id))
    and not private.blocked_between((select auth.uid()), id)
  )
);

-- Livres : les miens, ceux des profils publics et ceux de mes amis (même privés) ; rien entre lecteurs qui se bloquent.
drop policy if exists "lecture des livres" on public.books;
create policy "lecture des livres" on public.books for select using (
  (select auth.uid()) = user_id
  or (
    not private.blocked_between((select auth.uid()), user_id)
    and (
      exists (select 1 from public.profiles p where p.id = books.user_id and p.is_public)
      or private.are_friends((select auth.uid()), user_id)
    )
  )
);

/* ───────── 4. Page /u/<pseudo> ─────────
   Nouvelle colonne « relation » : moi, ami, envoyee, recue, aucune (null si non connecté).
   Un profil privé ne révèle son nom, sa photo et sa bio qu'à ses amis. Bloqué (dans un sens ou l'autre) : introuvable.
   L'identifiant est donné quand il sert à répondre à une demande. */

drop function if exists public.profile_lookup(text);
create function public.profile_lookup(p_username text)
returns table (id uuid, username text, display_name text, avatar_url text, bio text, is_public boolean, relation text)
language sql stable security definer set search_path = ''
as $$
  select
    case when v.vis or r.rel in ('envoyee', 'recue') then p.id end,
    p.username,
    case when v.vis then p.display_name else '' end,
    case when v.vis then p.avatar_url end,
    case when v.vis then p.bio end,
    p.is_public,
    r.rel
  from public.profiles p
  cross join lateral (
    select case
      when auth.uid() is null then null
      when p.id = auth.uid() then 'moi'
      when private.are_friends(auth.uid(), p.id) then 'ami'
      when exists (select 1 from public.friendships f where f.requester = auth.uid() and f.addressee = p.id) then 'envoyee'
      when exists (select 1 from public.friendships f where f.requester = p.id and f.addressee = auth.uid()) then 'recue'
      else 'aucune'
    end as rel
  ) r
  cross join lateral (select p.is_public or coalesce(r.rel in ('moi', 'ami'), false) as vis) v
  where p.username = lower(p_username)
    and not private.blocked_between(auth.uid(), p.id)
$$;

revoke all on function public.profile_lookup(text) from public;
grant execute on function public.profile_lookup(text) to anon, authenticated;

/* ───────── 5. Trouver un ami ───────── */

-- Recherche par début de pseudo (3 caractères au moins) : pseudo, nom affiché et photo seulement.
-- Les pseudos par défaut (« lecteur_xxxxxxxx ») ne sont pas listés : ils ne disent rien et permettraient d'énumérer les comptes.
create or replace function public.search_profiles(p_query text)
returns table (username text, display_name text, avatar_url text)
language sql stable security definer set search_path = ''
as $$
  select p.username, p.display_name, p.avatar_url
  from public.profiles p
  where length(lower(trim(p_query))) between 3 and 30
    and lower(trim(p_query)) ~ '^[a-z0-9_.]+$'
    and p.username like replace(lower(trim(p_query)), '_', '\_') || '%'
    and p.username !~ '^lecteur_[0-9a-f]{8}$'
    and p.id is distinct from auth.uid()
    and not private.blocked_between(auth.uid(), p.id)
  order by p.username
  limit 20
$$;

-- Page d'invitation : qui invite (le lecteur a choisi de partager ce lien, même si son profil est privé).
create or replace function public.invite_lookup(p_code text)
returns table (username text, display_name text, avatar_url text)
language sql stable security definer set search_path = ''
as $$
  select p.username, p.display_name, p.avatar_url
  from public.profiles p
  where p.invite_code = p_code
    and not private.blocked_between(auth.uid(), p.id)
$$;

-- Choix du pseudo : libre, pris, invalide ou déjà le sien.
create or replace function public.username_available(p_username text) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when lower(p_username) !~ '^[a-z0-9_.]{3,30}$' then 'invalide'
    when exists (select 1 from public.profiles p where p.username = lower(p_username) and p.id = auth.uid()) then 'actuel'
    when exists (select 1 from public.profiles p where p.username = lower(p_username)) then 'pris'
    else 'libre'
  end
$$;

/* ───────── 6. Demandes, réponses, retrait, blocage ───────── */

/* Résultat : envoyee | amis | introuvable | soi | indisponible.
   - Par pseudo (p_username) ou par lien d'invitation (p_invite).
   - Si l'autre m'avait déjà demandé : on devient amis.
   - Refus de moins de 30 jours : « envoyee », sans rien créer (le refus reste silencieux).
   - Au plus 20 demandes par 24 h. */
create or replace function public.send_friend_request(p_username text default null, p_invite text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target uuid;
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  select p.id into target from public.profiles p
  where (p_username is not null and p.username = lower(p_username))
     or (p_invite is not null and p.invite_code = p_invite)
  limit 1;
  if target is null then return 'introuvable'; end if;
  if target = me then return 'soi'; end if;
  if private.blocked_between(me, target) then return 'indisponible'; end if;
  if private.are_friends(me, target) then return 'amis'; end if;
  if exists (select 1 from public.friendships f where f.requester = me and f.addressee = target) then
    return 'envoyee';
  end if;
  -- Demande croisée : l'autre m'a déjà demandé, on accepte.
  if exists (select 1 from public.friendships f where f.requester = target and f.addressee = me and f.status = 'pending') then
    perform public.respond_friend_request(target, true);
    return 'amis';
  end if;
  if exists (
    select 1 from public.friend_declines d
    where d.requester = me and d.addressee = target and d.declined_at > now() - interval '30 days'
  ) then
    return 'envoyee';
  end if;
  if (
    select count(*) from public.notification_events e
    where e.actor_id = me and e.kind = 'friend_request' and e.created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception 'Trop de demandes envoyées aujourd''hui : réessaie demain.' using errcode = 'P0001';
  end if;
  insert into public.friendships (requester, addressee) values (me, target) on conflict do nothing;
  if found then
    insert into public.notification_events (user_id, actor_id, kind) values (target, me, 'friend_request');
  end if;
  return 'envoyee';
end $$;

-- Accepter (avertit le demandeur) ou refuser (silencieux, bloque les nouvelles demandes 30 jours).
create or replace function public.respond_friend_request(p_requester uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted', responded_at = now()
    where requester = p_requester and addressee = me and status = 'pending';
    if found then
      insert into public.notification_events (user_id, actor_id, kind) values (p_requester, me, 'friend_accepted');
    end if;
  else
    delete from public.friendships where requester = p_requester and addressee = me and status = 'pending';
    if found then
      insert into public.friend_declines (requester, addressee) values (p_requester, me)
      on conflict (requester, addressee) do update set declined_at = now();
    end if;
  end if;
end $$;

-- Retirer un ami ou annuler une demande envoyée, sans prévenir l'autre.
create or replace function public.remove_friend(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  delete from public.friendships
  where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
end $$;

-- Bloquer (par pseudo : utilisable depuis /u/<pseudo>, où l'identifiant d'un profil privé n'est pas connu).
create or replace function public.block_user(p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  target uuid;
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  select p.id into target from public.profiles p where p.username = lower(p_username);
  if target is null or target = me then return; end if;
  insert into public.blocks (blocker, blocked) values (me, target) on conflict do nothing;
  delete from public.friendships
  where (requester = me and addressee = target) or (requester = target and addressee = me);
end $$;

create or replace function public.unblock_user(p_other uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  delete from public.blocks where blocker = auth.uid() and blocked = p_other;
end $$;

-- Mes relations : amis, demandes reçues, demandes envoyées, lecteurs bloqués.
create or replace function public.my_friends()
returns table (id uuid, username text, display_name text, avatar_url text, relation text, since timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url,
    case when f.status = 'accepted' then 'ami' when f.addressee = auth.uid() then 'recue' else 'envoyee' end,
    coalesce(f.responded_at, f.created_at)
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  union all
  select p.id, p.username, p.display_name, p.avatar_url, 'bloque', k.created_at
  from public.blocks k
  join public.profiles p on p.id = k.blocked
  where k.blocker = auth.uid()
  order by 6 desc
$$;

-- Fil de mes amis, du plus récent au plus ancien ; page suivante : p_before = plus petit id reçu.
create or replace function public.friend_feed(p_before bigint default null, p_limit int default 20)
returns table (id bigint, kind text, title text, author text, cover_url text, rating numeric, created_at timestamptz,
               username text, display_name text, avatar_url text)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.kind, a.title, a.author, a.cover_url, a.rating, a.created_at, p.username, p.display_name, p.avatar_url
  from public.activity a
  join public.profiles p on p.id = a.user_id
  where private.are_friends(auth.uid(), a.user_id)
    and (p_before is null or a.id < p_before)
  order by a.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- Fonctions réservées aux lecteurs connectés, sauf invite_lookup (page d'invitation, avant inscription).
revoke all on function public.search_profiles(text)                from public, anon;
revoke all on function public.invite_lookup(text)                  from public;
revoke all on function public.username_available(text)            from public, anon;
revoke all on function public.send_friend_request(text, text)      from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.remove_friend(uuid)                  from public, anon;
revoke all on function public.block_user(text)                     from public, anon;
revoke all on function public.unblock_user(uuid)                   from public, anon;
revoke all on function public.my_friends()                         from public, anon;
revoke all on function public.friend_feed(bigint, int)             from public, anon;
grant execute on function public.search_profiles(text)                 to authenticated;
grant execute on function public.invite_lookup(text)                   to anon, authenticated;
grant execute on function public.username_available(text)             to authenticated;
grant execute on function public.send_friend_request(text, text)       to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid)                   to authenticated;
grant execute on function public.block_user(text)                      to authenticated;
grant execute on function public.unblock_user(uuid)                    to authenticated;
grant execute on function public.my_friends()                          to authenticated;
grant execute on function public.friend_feed(bigint, int)              to authenticated;

/* ───────── 7. Fil d'activité, alimenté par les livres ─────────
   - commencé : passage en « En cours » ;
   - terminé : passage en « Lu » avec une date de fin récente (2 jours), avec la note ; une note donnée ensuite la met à jour ;
   - wishlist : ajout d'un livre en wishlist.
   Un ajout en lot (import Goodreads, plus de 3 livres à la fois) ne crée rien : ce sont des lectures passées.
   Un livre « Lu » ajouté sans date récente (accueil « 3 coups de cœur ») non plus. */

create or replace function private.activity_on_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from new_books) > 3 then
    return null;
  end if;
  insert into public.activity (user_id, book_id, kind, title, author, cover_url, rating)
  select b.user_id, b.id,
    case b.status when 'wishlist' then 'wishlist' when 'en_cours' then 'commence' else 'termine' end,
    b.title, b.author, b.cover_url,
    case when b.status = 'lu' then b.rating end
  from new_books b
  where (b.status = 'wishlist' and b.created_at > now() - interval '2 days')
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
    end if;
  elsif new.rating is distinct from old.rating and new.status = 'lu' then
    update public.activity set rating = new.rating
    where book_id = new.id and kind = 'termine' and day >= current_date - 2;
  end if;
  return null;
end $$;

revoke all on function private.activity_on_insert() from public, anon, authenticated;
revoke all on function private.activity_on_update() from public, anon, authenticated;

drop trigger if exists books_activity_insert on public.books;
create trigger books_activity_insert after insert on public.books
referencing new table as new_books
for each statement execute function private.activity_on_insert();

drop trigger if exists books_activity_update on public.books;
create trigger books_activity_update after update of status, rating on public.books
for each row execute function private.activity_on_update();

/* ───────── 8. Suppression de compte : les nouvelles données aussi ───────── */

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  delete from public.notification_events where me in (user_id, actor_id);
  delete from public.activity            where user_id = me;
  delete from public.friendships         where me in (requester, addressee);
  delete from public.friend_declines     where me in (requester, addressee);
  delete from public.blocks              where me in (blocker, blocked);
  delete from public.recommendations     where user_id = me;
  delete from public.rec_dismissed       where user_id = me;
  delete from public.books               where user_id = me;
  delete from public.profiles            where id = me;
  delete from auth.users                 where id = me;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;

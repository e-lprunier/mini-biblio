-- mini-biblio — 0002 : confidentialité des profils et URL d'images
-- À exécuter une fois dans Supabase (SQL Editor → New query → coller → Run), après 0001_init.sql.
-- Ne renomme aucun pseudo existant : seuls les comptes créés après cette migration reçoivent un pseudo neutre.

begin;

/* ───────── 1. Les profils privés ne sont plus listables ─────────
   Avant : « using (true) » → n'importe qui pouvait lister tous les profils (pseudo, nom, photo) avec la clé publique.
   Après : on voit les profils publics et le sien. */

drop policy if exists "profils visibles" on public.profiles;
create policy "profils visibles" on public.profiles for select
  using (is_public or (select auth.uid()) = id);

/* Page /u/<pseudo> : on peut toujours trouver un profil privé par son pseudo exact (comme sur Instagram),
   mais il ne révèle que son pseudo et le fait d'être privé : ni nom, ni photo, ni bio, ni identifiant. */
create or replace function public.profile_lookup(p_username text)
returns table (id uuid, username text, display_name text, avatar_url text, bio text, is_public boolean)
language sql stable security definer set search_path = ''
as $$
  select
    case when p.is_public or p.id = auth.uid() then p.id end,
    p.username,
    case when p.is_public or p.id = auth.uid() then p.display_name else '' end,
    case when p.is_public or p.id = auth.uid() then p.avatar_url end,
    case when p.is_public or p.id = auth.uid() then p.bio end,
    p.is_public
  from public.profiles p
  where p.username = lower(p_username)
$$;

revoke all on function public.profile_lookup(text) from public;
grant execute on function public.profile_lookup(text) to anon, authenticated;

/* ───────── 2. Pseudo neutre à l'inscription ─────────
   Avant : pseudo tiré de l'e-mail (« jean.dupont@… » → « jean.dupont »), donc devinable et lié à l'adresse.
   Après : « lecteur_xxxxxxxx », modifiable ensuite dans la page Profil. */

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  candidate text;
  avatar text := new.raw_user_meta_data ->> 'avatar_url';
begin
  loop
    candidate := 'lecteur_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    begin
      insert into public.profiles (id, username, display_name, avatar_url)
      values (
        new.id,
        candidate,
        coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
        case when avatar ~ '^https://' then avatar end
      );
      return new;
    exception when unique_violation then
      -- Profil déjà créé : rien à faire. Sinon, collision de pseudo (très rare) : on retire un suffixe.
      if exists (select 1 from public.profiles where id = new.id) then
        return new;
      end if;
    end;
  end loop;
end $$;

/* ───────── 3. Images : https uniquement ─────────
   Les couvertures et avatars sont chargés chez les visiteurs d'un profil public.
   On refuse tout ce qui n'est pas une URL https (javascript:, data:, http:…) ;
   la liste des domaines autorisés est appliquée par le navigateur (Content-Security-Policy, next.config.ts). */

update public.books           set cover_url  = regexp_replace(cover_url,  '^http://', 'https://') where cover_url  ~ '^http://';
update public.recommendations set cover_url  = regexp_replace(cover_url,  '^http://', 'https://') where cover_url  ~ '^http://';
update public.profiles        set avatar_url = regexp_replace(avatar_url, '^http://', 'https://') where avatar_url ~ '^http://';

update public.books           set cover_url  = null where cover_url  is not null and cover_url  !~ '^https://';
update public.recommendations set cover_url  = null where cover_url  is not null and cover_url  !~ '^https://';
update public.profiles        set avatar_url = null where avatar_url is not null and avatar_url !~ '^https://';

-- « drop … if exists » d'abord : la migration peut être relancée sans erreur.
alter table public.books           drop constraint if exists books_cover_url_https;
alter table public.recommendations drop constraint if exists recommendations_cover_url_https;
alter table public.profiles        drop constraint if exists profiles_avatar_url_https;

alter table public.books           add constraint books_cover_url_https          check (cover_url  is null or cover_url  ~ '^https://[^\s"''<>]+$');
alter table public.recommendations add constraint recommendations_cover_url_https check (cover_url  is null or cover_url  ~ '^https://[^\s"''<>]+$');
alter table public.profiles        add constraint profiles_avatar_url_https       check (avatar_url is null or avatar_url ~ '^https://[^\s"''<>]+$');

/* ───────── 4. Recommandations du linter de sécurité Supabase ─────────
   - handle_new_user ne sert qu'au trigger d'inscription : elle n'a pas à être appelable via l'API (/rest/v1/rpc).
   - touch_updated_at : search_path figé (elle n'utilise que now(), du schéma système). */

revoke execute on function public.handle_new_user() from public, anon, authenticated;
alter function public.touch_updated_at() set search_path = '';

commit;

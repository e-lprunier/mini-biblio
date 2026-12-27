/* 0004 — Ouverture au public
   1. delete_my_account() : un lecteur supprime son compte et toutes ses données.
   2. Inscription : plus de copie du nom ni de la photo du compte Google (comptes existants inchangés).
   Rejouable : « create or replace », droits révoqués puis accordés à nouveau. */

begin;

/* ───────── 1. Suppression de son propre compte ─────────
   Appelée par l'utilisateur connecté (bouton « Supprimer mon compte » du Profil).
   security definer : le rôle « authenticated » n'a aucun droit sur auth.users ; la fonction, elle, ne peut supprimer
   QUE la ligne de auth.uid(), donc uniquement l'appelant.
   Les données de l'app sont aussi effacées explicitement, avant l'utilisateur : la suppression ne dépend donc pas
   seulement des ON DELETE CASCADE (présents sur profiles, books, rec_dismissed et recommendations, migration 0001). */

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'non connecté' using errcode = '42501';
  end if;
  delete from public.recommendations where user_id = me;
  delete from public.rec_dismissed   where user_id = me;
  delete from public.books           where user_id = me;
  delete from public.profiles        where id = me;
  delete from auth.users             where id = me; -- sessions, identités (Google) : ON DELETE CASCADE côté Supabase
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

/* ───────── 2. Inscription : pas de nom ni de photo recopiés ─────────
   Avant (0002) : display_name = nom complet Google, avatar_url = photo Google, visibles sur un profil public.
   Après : display_name vide, avatar_url nul ; le lecteur les renseigne lui-même s'il le souhaite.
   Le pseudo reste neutre (« lecteur_xxxxxxxx »). Les profils déjà créés ne sont pas modifiés. */

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  candidate text;
begin
  loop
    candidate := 'lecteur_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    begin
      insert into public.profiles (id, username, display_name, avatar_url)
      values (new.id, candidate, '', null);
      return new;
    exception when unique_violation then
      -- Profil déjà créé : rien à faire. Sinon, collision de pseudo (très rare) : on retire un suffixe.
      if exists (select 1 from public.profiles where id = new.id) then
        return new;
      end if;
    end;
  end loop;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

commit;

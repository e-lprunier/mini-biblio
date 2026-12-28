/* mini-biblio — 0010 : statut « Dans ma collection » et photos de profil.
   Rejouable. Aucune donnée existante n'est modifiée.
   - book_status gagne 'collection' : livre possédé, pas prévu à la lecture, pas abandonné.
     Le fil d'activité l'ignore déjà (les triggers de 0005 ne réagissent qu'à wishlist, en_cours et lu).
   - Bucket public « avatars » : lecture publique par URL ; écriture par chacun dans son seul dossier
     « <son id>/ » (RLS), 2 Mo au plus, jpeg / png / webp seulement.
   - set_my_avatar : seule façon de changer profiles.avatar_url (la colonne n'est pas modifiable directement
     depuis 0009) ; n'accepte qu'une image de son propre dossier, ou null pour revenir à l'initiale. */

-- Hors transaction : une nouvelle valeur d'enum ne peut pas servir dans la transaction qui la crée.
alter type public.book_status add value if not exists 'collection';

begin;

create or replace function public.set_my_avatar(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'connexion requise' using errcode = '42501';
  end if;
  if p_url is not null and p_url !~ (
    '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/' || me::text || '/[A-Za-z0-9_-]{1,64}\.(webp|jpg|png)$'
  ) then
    raise exception 'adresse de photo refusée' using errcode = '22023';
  end if;
  update public.profiles set avatar_url = p_url where id = me;
end $$;

revoke all on function public.set_my_avatar(text) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;

-- Stockage : seulement là où le schéma storage existe (Supabase ; la base de test en mémoire en a un bouchon).
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update
    set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  -- Un seul niveau : « <mon id>/<fichier> ».
  drop policy if exists "avatars : je lis mon dossier" on storage.objects;
  create policy "avatars : je lis mon dossier" on storage.objects for select to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

  drop policy if exists "avatars : j'ajoute dans mon dossier" on storage.objects;
  create policy "avatars : j'ajoute dans mon dossier" on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
                and array_length(storage.foldername(name), 1) = 1);

  drop policy if exists "avatars : je remplace dans mon dossier" on storage.objects;
  create policy "avatars : je remplace dans mon dossier" on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
                and array_length(storage.foldername(name), 1) = 1);

  drop policy if exists "avatars : je supprime dans mon dossier" on storage.objects;
  create policy "avatars : je supprime dans mon dossier" on storage.objects for delete to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
end $$;

commit;

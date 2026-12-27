/* 0009 : durcissement avant l'ouverture au public (audit de sécurité, lot 19).

   1. Droits par colonne : un lecteur ne peut plus réécrire ce que l'app ne lui fait jamais écrire.
      - livres : ni user_id, ni id, ni embedding / embedding_model (calculés par le moteur de recos),
        ni updated_at (trigger) ; created_at seulement à l'ajout (l'import garde la date d'origine), jamais ensuite.
      - profils : seulement pseudo, nom affiché, bio, public / privé et objectif. Le code d'invitation,
        l'avatar et la date de création ne se modifient plus depuis le navigateur.
      - recos écartées : seulement la clé (user_id vient de auth.uid()).
   2. Écritures directes interdites là où tout passe déjà par des fonctions (amis, fil, notifications, recommandations).
   3. Le visiteur non connecté (anon) n'écrit nulle part. TRUNCATE, TRIGGER et REFERENCES retirés partout
      (TRUNCATE ignore la RLS ; PostgREST ne l'expose pas, mais rien ne justifie ce droit).
   4. Bornes de longueur côté base sur les champs libres, en plus de l'interface.
      Elles ont été vérifiées contre les données en production avant d'être posées.

   Les fonctions security definer et le moteur de recos (service_role) ne sont pas concernés.
   À appliquer APRÈS le déploiement du code de ce lot : l'ancien code remettait embedding à null lui-même. */

begin;

-- 3. Visiteur non connecté : lecture seule (la RLS décide ensuite de ce qu'il voit). Droits inutiles retirés.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;

-- 2. Tables écrites uniquement par les fonctions security definer ou par le moteur de recos.
revoke insert, update, delete on public.friendships, public.friend_declines, public.blocks,
  public.activity, public.notification_events, public.recommendations from authenticated;

-- 1. Livres : colonnes que l'app écrit (voir toRow dans src/lib/repo.ts).
revoke insert, update on public.books from authenticated;
grant insert (isbn, title, author, categories, summary, cover_url, publisher, published_year, page_count, status,
              owned, rating, review, started_at, finished_at, current_page, series, series_index, created_at)
  on public.books to authenticated;
grant update (isbn, title, author, categories, summary, cover_url, publisher, published_year, page_count, status,
              owned, rating, review, started_at, finished_at, current_page, series, series_index)
  on public.books to authenticated;

-- 1. Profils : créés par le trigger d'inscription, modifiés seulement sur ces colonnes (saveProfile).
revoke insert, update on public.profiles from authenticated;
grant update (username, display_name, bio, is_public, reading_goal) on public.profiles to authenticated;

-- 1. Recos écartées : upsert de la seule clé.
revoke insert, update on public.rec_dismissed from authenticated;
grant insert (rec_key), update (rec_key) on public.rec_dismissed to authenticated;

-- 4. Bornes (larges : un titre réel fait moins de 100 caractères, un résumé moins de 4 000).
alter table public.books drop constraint if exists books_textes_ok;
alter table public.books add constraint books_textes_ok check (
  length(trim(title)) between 1 and 500
  and length(author) <= 300
  and (summary is null or length(summary) <= 20000)
  and (review is null or length(review) <= 5000)
  and (isbn is null or length(isbn) <= 20)
  and (publisher is null or length(publisher) <= 300)
  and (cover_url is null or length(cover_url) <= 2000)
  and cardinality(categories) <= 20
  and length(array_to_string(categories, '')) <= 2000
);
alter table public.books drop constraint if exists books_nombres_ok;
alter table public.books add constraint books_nombres_ok check (
  (published_year is null or published_year between -3000 and 2100)
  and (page_count is null or page_count between 0 and 100000)
);
alter table public.profiles drop constraint if exists profiles_textes_ok;
alter table public.profiles add constraint profiles_textes_ok check (
  length(display_name) <= 100
  and (bio is null or length(bio) <= 500)
  and (avatar_url is null or length(avatar_url) <= 2000)
);
alter table public.rec_dismissed drop constraint if exists rec_dismissed_cle_ok;
alter table public.rec_dismissed add constraint rec_dismissed_cle_ok check (length(rec_key) between 1 and 300);

commit;

/* mini-biblio — 0006 : progression des lectures et objectif annuel.
   Rejouable. Aucune donnée existante n'est modifiée : les deux colonnes sont facultatives.
   - books.current_page : page atteinte dans une lecture en cours (le fil d'activité ne la voit pas :
     ses triggers ne réagissent qu'au statut et à la note).
   - profiles.reading_goal : nombre de livres que le lecteur se fixe pour l'année (null = pas d'objectif). */

begin;

alter table public.books add column if not exists current_page int;
alter table public.books drop constraint if exists books_current_page_ok;
alter table public.books add constraint books_current_page_ok check (current_page is null or current_page between 0 and 100000);

alter table public.profiles add column if not exists reading_goal smallint;
alter table public.profiles drop constraint if exists profiles_reading_goal_ok;
alter table public.profiles add constraint profiles_reading_goal_ok check (reading_goal is null or reading_goal between 1 and 365);

commit;

/* mini-biblio — 0008 : sagas.
   Rejouable. Deux colonnes facultatives sur books ; aucune donnée existante n'est modifiée.
   - series : saga choisie par le lecteur. null = laisser l'app la lire dans le titre ; '' = « ce n'est pas une saga ».
   - series_index : numéro du tome (demi-tomes acceptés : 2.5). */

begin;

alter table public.books add column if not exists series text;
alter table public.books add column if not exists series_index numeric(5,1);
alter table public.books drop constraint if exists books_series_ok;
alter table public.books add constraint books_series_ok check (
  (series is null or length(series) <= 200)
  and (series_index is null or series_index between 0 and 9999)
);

commit;

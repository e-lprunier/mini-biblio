/* mini-biblio — 0014 : des recommandations de plusieurs sources.
   Rejouable. Aucune donnée existante n'est modifiée.
   - recommendations : la source de chaque livre (auteurs, thèmes, amis, nouveautés, découverte…) et son rang dans
     la liste du soir (le moteur nocturne répartit les places entre les sources selon les réactions du lecteur).
   - rec_events / rec_dismissed : les nouvelles sources sont acceptées. */

begin;

alter table public.recommendations add column if not exists source text;
alter table public.recommendations add column if not exists rank smallint;

alter table public.recommendations drop constraint if exists recommendations_source_ok;
alter table public.recommendations add constraint recommendations_source_ok check (
  (source is null or source in ('auteur', 'theme', 'similarite', 'voisins', 'amis', 'nouveaute', 'decouverte'))
  and (rank is null or rank between 0 and 1000)
);

alter table public.rec_events drop constraint if exists rec_events_ok;
alter table public.rec_events add constraint rec_events_ok check (
  length(rec_key) between 1 and 300
  and (source is null or source in ('auteur', 'theme', 'similarite', 'voisins', 'amis', 'nouveaute', 'decouverte'))
  and event in ('affichee', 'ouverte', 'wishlist', 'ecartee', 'duree')
  and (position is null or position between 0 and 1000)
  and (duration_ms is null or duration_ms between 0 and 600000)
  and (event <> 'duree' or duration_ms is not null)
);

alter table public.rec_dismissed drop constraint if exists rec_dismissed_details_ok;
alter table public.rec_dismissed add constraint rec_dismissed_details_ok check (
  (title is null or length(title) <= 500)
  and (author is null or length(author) <= 300)
  and (categories is null or (cardinality(categories) <= 20 and length(array_to_string(categories, '')) <= 2000))
  and (source is null or source in ('auteur', 'theme', 'similarite', 'voisins', 'amis', 'nouveaute', 'decouverte'))
  and (seed is null or length(seed) <= 300)
);

commit;

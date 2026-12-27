-- Activation et retour des lecteurs, par semaine d'inscription.
-- Lecture seule, à lancer dans l'éditeur SQL de Supabase (rôle postgres). Aucun suivi ajouté :
-- tout vient des dates de création des comptes et des livres.
--
--   actives_7j     : au moins 5 livres ajoutés, dont au moins 1 noté, dans les 7 jours après l'inscription.
--   revenus_4s     : au moins un livre ajouté 28 jours ou plus après l'inscription.
--
-- On ne compte un lecteur que si sa fenêtre est complète (inscrit depuis 7 ou 28 jours au moins).
-- On utilise created_at et non updated_at : le moteur de recommandations met à jour les livres chaque nuit.
-- Approximation : une note donnée plus tard sur un livre ajouté dans les 7 jours compte aussi.

with per_user as (
  select
    u.id,
    u.created_at as inscription,
    count(b.id) filter (where b.created_at < u.created_at + interval '7 days') as livres_7j,
    count(b.id) filter (where b.created_at < u.created_at + interval '7 days' and b.rating is not null) as notes_7j,
    bool_or(b.created_at >= u.created_at + interval '28 days') as revenu_4s
  from auth.users u
  left join public.books b on b.user_id = u.id
  group by u.id, u.created_at
)
select
  date_trunc('week', inscription)::date                                       as semaine,
  count(*)                                                                    as inscrits,
  count(*) filter (where inscription < now() - interval '7 days')             as fenetre_7j,
  count(*) filter (where inscription < now() - interval '7 days'
                     and livres_7j >= 5 and notes_7j >= 1)                    as actives_7j,
  count(*) filter (where inscription < now() - interval '28 days')            as fenetre_4s,
  count(*) filter (where inscription < now() - interval '28 days'
                     and coalesce(revenu_4s, false))                          as revenus_4s
from per_user
group by 1
order by 1;

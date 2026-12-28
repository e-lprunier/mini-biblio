/* mini-biblio — 0013 : les recommandations écoutent le lecteur.
   Rejouable. Aucune donnée existante n'est modifiée.
   - rec_dismissed garde ce qu'était le livre écarté (titre, auteur, thèmes, source, graine) : un « Pas pour moi »
     devient un signal négatif (moins de livres de cet auteur ou de ce thème), plus seulement un masque.
     Les anciennes lignes restent sans ces colonnes : elles continuent de masquer leur livre.
   - rec_events : le journal des réactions aux recommandations, pour mesurer (taux d'ajout, de refus, renouvellement)
     et pour ne pas montrer indéfiniment un livre qui ne fait pas réagir. Chaque lecteur ne voit et n'écrit que
     ses propres lignes ; rien ne part chez un tiers. Effacé avec le compte (clé étrangère en cascade). */

begin;

-- 1. Ce qu'était le livre écarté
alter table public.rec_dismissed add column if not exists title text;
alter table public.rec_dismissed add column if not exists author text;
alter table public.rec_dismissed add column if not exists categories text[];
alter table public.rec_dismissed add column if not exists source text;
alter table public.rec_dismissed add column if not exists seed text;

alter table public.rec_dismissed drop constraint if exists rec_dismissed_details_ok;
alter table public.rec_dismissed add constraint rec_dismissed_details_ok check (
  (title is null or length(title) <= 500)
  and (author is null or length(author) <= 300)
  and (categories is null or (cardinality(categories) <= 20 and length(array_to_string(categories, '')) <= 2000))
  and (source is null or source in ('auteur', 'theme', 'similarite'))
  and (seed is null or length(seed) <= 300)
);

-- Droits par colonne (0009) : la clé, et maintenant ces détails.
revoke insert, update on public.rec_dismissed from authenticated;
grant insert (rec_key, title, author, categories, source, seed), update (rec_key, title, author, categories, source, seed)
  on public.rec_dismissed to authenticated;

-- 2. Journal des réactions
create table if not exists public.rec_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rec_key     text not null,
  source      text,
  event       text not null,
  position    smallint,
  duration_ms integer,
  day         date not null default current_date,
  created_at  timestamptz not null default now()
);

alter table public.rec_events drop constraint if exists rec_events_ok;
alter table public.rec_events add constraint rec_events_ok check (
  length(rec_key) between 1 and 300
  and (source is null or source in ('auteur', 'theme', 'similarite'))
  and event in ('affichee', 'ouverte', 'wishlist', 'ecartee', 'duree')
  and (position is null or position between 0 and 1000)
  and (duration_ms is null or duration_ms between 0 and 600000)
  and (event <> 'duree' or duration_ms is not null)
);

create index if not exists rec_events_user_day on public.rec_events (user_id, day);

alter table public.rec_events enable row level security;
drop policy if exists "mes réactions : lecture" on public.rec_events;
create policy "mes réactions : lecture" on public.rec_events for select to authenticated using (auth.uid() = user_id);
drop policy if exists "mes réactions : ajout" on public.rec_events;
create policy "mes réactions : ajout" on public.rec_events for insert to authenticated with check (auth.uid() = user_id);

-- Journal en ajout seul : ni modification ni suppression (sauf avec le compte), rien pour les visiteurs.
revoke all on public.rec_events from public, anon, authenticated;
grant select on public.rec_events to authenticated;
grant insert (rec_key, source, event, position, duration_ms) on public.rec_events to authenticated;

commit;

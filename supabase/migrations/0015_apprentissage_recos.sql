/* mini-biblio — 0015 : ce que le moteur nocturne a montré, pour apprendre des réactions (lot R3).
   Rejouable. Aucune donnée existante n'est modifiée.
   - rec_shown : chaque nuit, pour chaque livre proposé, ses caractéristiques (proximité avec les goûts, source,
     même auteur, thèmes communs, nouveauté, rang). Les réactions du lecteur (rec_events) leur donnent une étiquette.
   - Écrite par le moteur nocturne seul (clé de service). Le lecteur peut lire ses propres lignes, rien d'autre.
   - Les lignes de plus de 180 jours sont effacées par le moteur ; elles partent avec le compte. */

begin;

create table if not exists public.rec_shown (
  user_id          uuid not null references auth.users (id) on delete cascade,
  rec_key          text not null,
  day              date not null,
  source           text,
  features         real[] not null,
  features_version text not null,
  primary key (user_id, rec_key, day)
);

alter table public.rec_shown drop constraint if exists rec_shown_ok;
alter table public.rec_shown add constraint rec_shown_ok check (
  length(rec_key) between 1 and 300
  and (source is null or source in ('auteur', 'theme', 'similarite', 'voisins', 'amis', 'nouveaute', 'decouverte'))
  and cardinality(features) between 1 and 64
  and length(features_version) between 1 and 20
);

create index if not exists rec_shown_day on public.rec_shown (day);

alter table public.rec_shown enable row level security;

drop policy if exists "mes livres montrés : lecture" on public.rec_shown;
create policy "mes livres montrés : lecture" on public.rec_shown for select using ((select auth.uid()) = user_id);

revoke all on public.rec_shown from anon, authenticated;
grant select on public.rec_shown to authenticated;

commit;

-- mini-biblio — 0003 : embeddings toujours à jour
-- À exécuter une fois dans Supabase (SQL Editor → New query → coller → Run), après 0002_confidentialite.sql.
-- Peut être relancée sans erreur.

begin;

/* ───────── 1. Version du vecteur ─────────
   Le moteur (recos/minibiblio_recos/run.py) y écrit le modèle, sa révision et le découpage du texte.
   Un vecteur d'une autre version est recalculé la nuit suivante : on ne mélange jamais deux espaces de vecteurs.
   Les vecteurs existants n'ont pas de version : ils seront tous recalculés une fois. */

alter table public.books add column if not exists embedding_model text;

/* ───────── 2. Filet de sécurité ─────────
   L'app remet déjà embedding à null quand le titre, les thèmes ou le résumé changent (src/lib/repo.ts).
   Ce trigger le garantit pour toute écriture (autre client, SQL Editor, futur code), auteur compris :
   le texte vectorisé contient « par <auteur> ». */

create or replace function public.books_embedding_obsolete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.title, new.author, new.categories, new.summary) is distinct from (old.title, old.author, old.categories, old.summary) then
    new.embedding := null;
    new.embedding_model := null;
  end if;
  return new;
end $$;

revoke execute on function public.books_embedding_obsolete() from public, anon, authenticated;

drop trigger if exists books_embedding_obsolete on public.books;
create trigger books_embedding_obsolete
before update of title, author, categories, summary on public.books
for each row execute function public.books_embedding_obsolete();

commit;

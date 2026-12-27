#!/usr/bin/env bash
# Restauration d'une sauvegarde chiffrée dans une base Supabase NEUVE (voir « Sauvegarde et restauration » du README).
#
#   RESTORE_DB_URL='postgresql://…'  scripts/restaurer.sh mini-biblio-AAAA-MM-JJ.tar.gz.gpg
#
# Il faut : la clé privée dans votre trousseau gpg, et psql. Les fichiers déchiffrés ne vivent que dans un dossier
# temporaire privé, effacé à la sortie. Par sécurité, le script refuse une base qui contient déjà les tables de l'app.
set -euo pipefail
umask 077

file="${1:?Usage : RESTORE_DB_URL=… scripts/restaurer.sh sauvegarde.tar.gz.gpg}"
: "${RESTORE_DB_URL:?RESTORE_DB_URL manquant (chaîne de connexion de la base NEUVE)}"
command -v psql >/dev/null || { echo "psql est introuvable : installez les outils en ligne de commande de PostgreSQL." >&2; exit 1; }

if [ "$(psql "$RESTORE_DB_URL" -tAc "select to_regclass('public.books') is not null")" = "t" ]; then
  echo "Cette base contient déjà public.books : restauration refusée (elle écraserait des données)." >&2
  echo "Créez un projet Supabase neuf et donnez son URL." >&2
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "Déchiffrement…"
gpg --batch --decrypt "$file" | tar -C "$work" -xzf -
echo "Sauvegarde du $(cat "$work/date.txt")"

# Une base neuve donne parfois plus de droits par défaut que l'ancienne : on les retire avant de recréer le schéma,
# qui remet exactement les droits sauvegardés (doc Supabase, « default privileges »).
cat > "$work/privileges.sql" <<'SQL'
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
SQL

echo "Restauration (une seule transaction : tout ou rien)…"
psql "$RESTORE_DB_URL" \
  --quiet \
  --single-transaction \
  --variable ON_ERROR_STOP=1 \
  --file "$work/privileges.sql" \
  --file "$work/roles.sql" \
  --file "$work/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$work/data.sql" \
  --command 'SET session_replication_role = origin' \
  --file "$work/custom.sql"

echo "Vérification :"
psql "$RESTORE_DB_URL" -tA -F ' : ' -c "
  select 'comptes', count(*) from auth.users
  union all select 'profils', count(*) from public.profiles
  union all select 'livres', count(*) from public.books
  union all select 'politiques RLS', count(*) from pg_policies where schemaname = 'public'
  union all select 'trigger d''inscription', count(*) from pg_trigger where tgname = 'on_auth_user_created'"
echo "Terminé."

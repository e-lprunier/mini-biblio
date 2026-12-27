#!/usr/bin/env bash
# Sauvegarde chiffrée de la base Supabase (lancée chaque nuit par .github/workflows/sauvegarde.yml).
#
#   SUPABASE_DB_URL=postgresql://…  BACKUP_GPG_PUBLIC_KEY="$(cat cle-publique.asc)"  scripts/sauvegarde.sh sortie.tar.gz.gpg
#
# Produit UN seul fichier, chiffré avec la clé publique : rôles, schéma, données (dont les comptes) et les triggers
# posés sur les tables d'auth (le trigger qui crée le profil à l'inscription). Les fichiers en clair ne vivent que
# dans un dossier temporaire privé, effacé à la sortie, même en cas d'erreur. Rien n'est écrit en clair sur la sortie.
set -euo pipefail
umask 077

out="${1:?Usage : scripts/sauvegarde.sh sortie.tar.gz.gpg}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL manquant}"
: "${BACKUP_GPG_PUBLIC_KEY:?BACKUP_GPG_PUBLIC_KEY manquant : sans clé publique, aucune sauvegarde (jamais en clair)}"

# Dans GitHub Actions, le mot de passe seul est aussi masqué (au cas où un outil afficherait l'URL découpée).
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  pw="$(python3 -c 'import sys, urllib.parse as u; print(u.unquote(u.urlsplit(sys.argv[1]).password or ""))' "$SUPABASE_DB_URL")"
  if [ -n "$pw" ]; then echo "::add-mask::$pw"; fi
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/dump" "$work/gnupg"
export GNUPGHOME="$work/gnupg"

# Clé publique dans un trousseau jetable : on vérifie qu'il y a une clé, et aucune clé privée.
printf '%s\n' "$BACKUP_GPG_PUBLIC_KEY" | gpg --batch --quiet --import
fpr="$(gpg --batch --with-colons --list-keys | awk -F: '$1 == "fpr" { print $10; exit }')"
if [ -z "$fpr" ]; then echo "Clé publique illisible." >&2; exit 1; fi
if [ -n "$(gpg --batch --with-colons --list-secret-keys)" ]; then
  echo "Le secret BACKUP_GPG_PUBLIC_KEY contient une clé PRIVÉE : arrêt. N'y mettez que la clé publique." >&2
  exit 1
fi
echo "Chiffrement pour la clé ${fpr: -16}"

d="$work/dump"
# Méthode officielle de Supabase (pg_dump avec les schémas internes exclus) :
# https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
supabase db dump --remote="$SUPABASE_DB_URL" -f "$d/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$d/schema.sql"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$d/data.sql" --use-copy --data-only
# Le schéma ci-dessus omet auth et storage : on garde à part les politiques et triggers qu'on y a ajoutés.
supabase db dump --remote="$SUPABASE_DB_URL" -f "$d/auth_storage.sql" --schema auth,storage
awk -v RS= '
  /^CREATE (POLICY|OR REPLACE TRIGGER|CONSTRAINT TRIGGER|TRIGGER) / &&
  !/EXECUTE FUNCTION "?(auth|storage)"?\./ { print $0 "\n" }
' "$d/auth_storage.sql" > "$d/custom.sql"
rm "$d/auth_storage.sql"

# Garde-fous : une sauvegarde sans les livres ou sans le trigger d'inscription ne doit pas passer pour bonne.
if ! grep -Eq 'COPY "?public"?\."?books"?' "$d/data.sql"; then echo "data.sql ne contient pas les livres : sauvegarde incomplète." >&2; exit 1; fi
if ! grep -q 'on_auth_user_created' "$d/custom.sql"; then echo "Trigger d'inscription absent : sauvegarde incomplète." >&2; exit 1; fi
date -u +%Y-%m-%dT%H:%M:%SZ > "$d/date.txt"

tar -C "$d" -czf - roles.sql schema.sql data.sql custom.sql date.txt \
  | gpg --batch --yes --trust-model always --recipient "$fpr" --encrypt --output "$out"

# Le fichier produit doit être chiffré pour la clé publique, jamais une archive lisible.
packets="$(gpg --batch --list-packets "$out" 2>/dev/null || true)" # échoue au déchiffrement : normal, pas de clé privée ici
if ! grep -q '^:pubkey enc packet:' <<<"$packets"; then rm -f "$out"; echo "Fichier non chiffré : supprimé." >&2; exit 1; fi
echo "Sauvegarde chiffrée : $(basename "$out") ($(wc -c < "$out") octets)"

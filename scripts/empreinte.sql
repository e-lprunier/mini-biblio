-- Empreinte d'une base mini-biblio : à comparer entre la base d'origine et la base restaurée.
-- Lecture seule ; n'affiche que des nombres et des empreintes, jamais une donnée personnelle.
select 'comptes', count(*)::text from auth.users
union all select 'identites', count(*)::text from auth.identities
union all select 'profils', count(*)::text from public.profiles
union all select 'livres', count(*)::text from public.books
union all select 'tables public', count(*)::text from pg_tables where schemaname = 'public'
union all select 'politiques RLS', count(*)::text from pg_policies where schemaname = 'public'
union all select 'tables avec RLS', count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
union all select 'fonctions', count(*)::text from pg_proc where pronamespace::regnamespace::text in ('public', 'private')
union all select 'trigger d''inscription', count(*)::text from pg_trigger where tgname = 'on_auth_user_created'
union all select 'droits sur les tables', md5(coalesce(string_agg(grantee || '.' || table_name || '.' || privilege_type, ','
  order by grantee, table_name, privilege_type), ''))
  from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated')
union all select 'droits sur les colonnes', md5(coalesce(string_agg(grantee || '.' || table_name || '.' || column_name || '.' || privilege_type, ','
  order by grantee, table_name, column_name, privilege_type), ''))
  from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'authenticated');

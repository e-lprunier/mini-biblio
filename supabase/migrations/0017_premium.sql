/* mini-biblio — 0017 : Premium (préparation). Rejouable. Aucune donnée existante n'est modifiée.

   - subscriptions : le plan de chaque lecteur (free / premium), son statut, sa date de fin et son origine
     (manual : activé à la main ; stripe : écrit par le webhook de paiement). Une ligne absente = gratuit.
     Chacun lit la sienne ; PERSONNE ne peut l'écrire depuis l'app : seul le serveur (clé service_role) écrit.
   - photo_usage : le compteur de photos de couverture, tenu en base.
       * gratuit : 3 photos offertes au total, à vie (période « gratuit ») ;
       * Premium : 100 photos par mois civil, heure de Paris (période « AAAA-MM »), remise à zéro le 1er du mois.
     photo_quota_take réserve une photo de façon atomique (une seule instruction, verrou de ligne : des appels
     parallèles ne dépassent jamais le quota) ; photo_quota_give_back la rend si la lecture a échoué.
   - premium_interest : « Me prévenir au lancement », pour mesurer la demande. Chacun ajoute ou retire la sienne.
   - private.is_premium : la seule définition de « est Premium » (utilisée par les quotas et par le serveur).
   Les fonctions qui écrivent ou décident sont réservées au serveur : leur droit d'exécution est retiré à public,
   anon et authenticated (service_role garde le sien, accordé par défaut par Supabase). */

begin;

/* ───────── Abonnements ───────── */

create table if not exists public.subscriptions (
  user_id                uuid primary key references auth.users (id) on delete cascade,
  plan                   text not null default 'free',
  status                 text not null default 'active',
  current_period_end     timestamptz,          -- null : sans date de fin (activation manuelle)
  source                 text not null default 'manual',
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  stripe_event_at        timestamptz,          -- date du dernier événement Stripe appliqué (ignore les plus anciens)
  updated_at             timestamptz not null default now()
);
alter table public.subscriptions drop constraint if exists subscriptions_ok;
alter table public.subscriptions add constraint subscriptions_ok check (
  plan in ('free', 'premium')
  and status in ('active', 'trialing', 'past_due', 'canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused')
  and source in ('manual', 'stripe')
  and (stripe_customer_id is null or length(stripe_customer_id) between 1 and 255)
  and (stripe_subscription_id is null or length(stripe_subscription_id) between 1 and 255)
);

alter table public.subscriptions enable row level security;
drop policy if exists "mon abonnement : lecture" on public.subscriptions;
create policy "mon abonnement : lecture" on public.subscriptions for select using ((select auth.uid()) = user_id);
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;

-- La seule définition de « Premium » : plan premium, abonnement actif (ou essai), date de fin non dépassée.
create or replace function private.is_premium(p_user uuid, p_at timestamptz default now()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s
     where s.user_id = p_user
       and s.plan = 'premium'
       and s.status in ('active', 'trialing')
       and (s.current_period_end is null or s.current_period_end > p_at)
  )
$$;
revoke all on function private.is_premium(uuid, timestamptz) from public, anon, authenticated;

-- Pour le serveur : l'état Premium d'un lecteur.
create or replace function public.premium_status(p_user uuid)
returns table (premium boolean, plan text, status text, current_period_end timestamptz, source text, has_stripe boolean)
language sql stable security definer set search_path = '' as $$
  select private.is_premium(p_user),
         coalesce(s.plan, 'free'), coalesce(s.status, 'active'), s.current_period_end, coalesce(s.source, 'manual'),
         s.stripe_customer_id is not null
    from (select 1) one
    left join public.subscriptions s on s.user_id = p_user
$$;
revoke all on function public.premium_status(uuid) from public, anon, authenticated;

-- Webhook Stripe (seule source de vérité des abonnements payés). Retrouve le lecteur par son id ou son client
-- Stripe ; ignore un événement plus ancien que le dernier appliqué (Stripe ne garantit pas l'ordre).
create or replace function public.apply_stripe_subscription(
  p_user uuid, p_customer text, p_subscription text, p_premium boolean, p_status text,
  p_period_end timestamptz, p_event_at timestamptz
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := p_user;
  v_rows int;
begin
  if v_user is null and p_customer is not null then
    select user_id into v_user from public.subscriptions where stripe_customer_id = p_customer;
  end if;
  if v_user is null or not exists (select 1 from auth.users where id = v_user) then
    return false;
  end if;
  insert into public.subscriptions as s
    (user_id, plan, status, current_period_end, source, stripe_customer_id, stripe_subscription_id, stripe_event_at, updated_at)
  values (v_user, case when p_premium then 'premium' else 'free' end, p_status, p_period_end, 'stripe',
          p_customer, p_subscription, p_event_at, now())
  on conflict (user_id) do update
     set plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end,
         source = 'stripe',
         stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
         stripe_subscription_id = coalesce(excluded.stripe_subscription_id, s.stripe_subscription_id),
         stripe_event_at = excluded.stripe_event_at, updated_at = now()
   where s.stripe_event_at is null or s.stripe_event_at <= excluded.stripe_event_at;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;
revoke all on function public.apply_stripe_subscription(uuid, text, text, boolean, text, timestamptz, timestamptz)
  from public, anon, authenticated;

/* ───────── Compteur de photos ───────── */

create table if not exists public.photo_usage (
  user_id    uuid not null references auth.users (id) on delete cascade,
  bucket     text not null,     -- 'gratuit' (à vie) ou 'AAAA-MM' (mois civil, heure de Paris)
  used       int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket)
);
alter table public.photo_usage drop constraint if exists photo_usage_ok;
alter table public.photo_usage add constraint photo_usage_ok check (
  used >= 0 and (bucket = 'gratuit' or bucket ~ '^[0-9]{4}-[0-9]{2}$')
);
alter table public.photo_usage enable row level security;
drop policy if exists "mes photos : lecture" on public.photo_usage;
create policy "mes photos : lecture" on public.photo_usage for select using ((select auth.uid()) = user_id);
revoke all on public.photo_usage from anon, authenticated;
grant select on public.photo_usage to authenticated;

-- Période et quota d'un lecteur à un instant donné.
create or replace function private.photo_period(p_user uuid, p_at timestamptz)
returns table (plan text, bucket text, quota int)
language sql stable security definer set search_path = '' as $$
  select case when private.is_premium(p_user, p_at) then 'premium' else 'free' end,
         case when private.is_premium(p_user, p_at) then to_char(p_at at time zone 'Europe/Paris', 'YYYY-MM') else 'gratuit' end,
         case when private.is_premium(p_user, p_at) then 100 else 3 end
$$;
revoke all on function private.photo_period(uuid, timestamptz) from public, anon, authenticated;

-- Où en est le lecteur (sans rien compter).
create or replace function public.photo_quota_status(p_user uuid, p_at timestamptz default now())
returns table (plan text, bucket text, used int, quota int)
language sql stable security definer set search_path = '' as $$
  select p.plan, p.bucket, coalesce(u.used, 0), p.quota
    from private.photo_period(p_user, p_at) p
    left join public.photo_usage u on u.user_id = p_user and u.bucket = p.bucket
$$;
revoke all on function public.photo_quota_status(uuid, timestamptz) from public, anon, authenticated;

-- Réserve une photo, atomiquement : allowed = false si le quota est atteint (rien n'est compté).
create or replace function public.photo_quota_take(p_user uuid, p_at timestamptz default now())
returns table (allowed boolean, plan text, bucket text, used int, quota int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_plan text;
  v_bucket text;
  v_quota int;
  v_used int;
begin
  select p.plan, p.bucket, p.quota into v_plan, v_bucket, v_quota from private.photo_period(p_user, p_at) p;
  insert into public.photo_usage as u (user_id, bucket, used, updated_at)
  values (p_user, v_bucket, 1, now())
  on conflict (user_id, bucket) do update set used = u.used + 1, updated_at = now()
   where u.used < v_quota
  returning u.used into v_used;
  if v_used is not null then
    return query select true, v_plan, v_bucket, v_used, v_quota;
  else
    select u.used into v_used from public.photo_usage u where u.user_id = p_user and u.bucket = v_bucket;
    return query select false, v_plan, v_bucket, coalesce(v_used, 0), v_quota;
  end if;
end $$;
revoke all on function public.photo_quota_take(uuid, timestamptz) from public, anon, authenticated;

-- Rend une photo réservée dont la lecture a échoué (jamais en dessous de zéro).
create or replace function public.photo_quota_give_back(p_user uuid, p_bucket text) returns void
language sql security definer set search_path = '' as $$
  update public.photo_usage set used = used - 1, updated_at = now()
   where user_id = p_user and bucket = p_bucket and used > 0
$$;
revoke all on function public.photo_quota_give_back(uuid, text) from public, anon, authenticated;

/* ───────── « Me prévenir au lancement » ───────── */

create table if not exists public.premium_interest (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.premium_interest enable row level security;
drop policy if exists "mon intérêt : lecture" on public.premium_interest;
create policy "mon intérêt : lecture" on public.premium_interest for select using ((select auth.uid()) = user_id);
drop policy if exists "mon intérêt : ajout" on public.premium_interest;
create policy "mon intérêt : ajout" on public.premium_interest for insert with check ((select auth.uid()) = user_id);
drop policy if exists "mon intérêt : retrait" on public.premium_interest;
create policy "mon intérêt : retrait" on public.premium_interest for delete using ((select auth.uid()) = user_id);
revoke all on public.premium_interest from anon, authenticated;
grant select, delete on public.premium_interest to authenticated;
grant insert (user_id) on public.premium_interest to authenticated;

/* ───────── Le serveur (service_role) ─────────
   Supabase lui accorde déjà ces droits par défaut ; on les écrit pour ne pas en dépendre.
   Le rôle n'existe que sur Supabase (pas dans la base de test). */
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema private to service_role;
    grant select, insert, update, delete on public.subscriptions, public.photo_usage, public.premium_interest to service_role;
    grant execute on function private.is_premium(uuid, timestamptz), private.photo_period(uuid, timestamptz),
      public.premium_status(uuid), public.apply_stripe_subscription(uuid, text, text, boolean, text, timestamptz, timestamptz),
      public.photo_quota_status(uuid, timestamptz), public.photo_quota_take(uuid, timestamptz),
      public.photo_quota_give_back(uuid, text) to service_role;
  end if;
end $$;

commit;

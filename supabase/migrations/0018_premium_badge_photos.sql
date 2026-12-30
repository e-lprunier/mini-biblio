/* mini-biblio — 0018 : photos réservées à Premium, badge Premium, « est maintenant Premium » dans le fil des amis.
   Rejouable. Aucune donnée existante n'est modifiée ; seuls des événements « premium » sont ajoutés au fil pour les lecteurs déjà Premium.

   - Ajout par photo réservé aux membres Premium : plus de photos offertes sans Premium (quota gratuit 3 → 0).
     photo_quota_take refuse d'emblée un quota nul (sans rien compter).

   - premium_badge(pseudo) : vrai si ce lecteur est Premium. Mêmes règles de visibilité que profile_lookup :
     profil public, ou c'est moi, ou un ami ; rien si l'un a bloqué l'autre. Seul ce booléen est exposé
     (ni la formule, ni la date de fin, ni l'origine du paiement).
   - Fil des amis : nouveau type d'événement « premium », sans livre (book_id devient facultatif pour ce seul type).
     Un seul par lecteur : s'il redevient Premium plus tard, l'ancien événement est remplacé par un nouveau,
     en tête du fil. Rien n'est publié quand on cesse d'être Premium.
   - Les lecteurs déjà Premium reçoivent leur événement une fois (rattrapage idempotent). */

begin;

/* ───────── Photos : réservées à Premium ───────── */

create or replace function private.photo_period(p_user uuid, p_at timestamptz)
returns table (plan text, bucket text, quota int)
language sql stable security definer set search_path = '' as $$
  select case when private.is_premium(p_user, p_at) then 'premium' else 'free' end,
         case when private.is_premium(p_user, p_at) then to_char(p_at at time zone 'Europe/Paris', 'YYYY-MM') else 'gratuit' end,
         case when private.is_premium(p_user, p_at) then 100 else 0 end
$$;
revoke all on function private.photo_period(uuid, timestamptz) from public, anon, authenticated;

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
  if v_quota > 0 then
    insert into public.photo_usage as u (user_id, bucket, used, updated_at)
    values (p_user, v_bucket, 1, now())
    on conflict (user_id, bucket) do update set used = u.used + 1, updated_at = now()
     where u.used < v_quota
    returning u.used into v_used;
  end if;
  if v_used is not null then
    return query select true, v_plan, v_bucket, v_used, v_quota;
  else
    select u.used into v_used from public.photo_usage u where u.user_id = p_user and u.bucket = v_bucket;
    return query select false, v_plan, v_bucket, coalesce(v_used, 0), v_quota;
  end if;
end $$;
revoke all on function public.photo_quota_take(uuid, timestamptz) from public, anon, authenticated;

/* ───────── Badge ───────── */

create or replace function public.premium_badge(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.is_premium(p.id)
      from public.profiles p
     where p.username = lower(p_username)
       and not private.blocked_between(auth.uid(), p.id)
       and (p.is_public or p.id = auth.uid() or private.are_friends(auth.uid(), p.id))
  ), false)
$$;
revoke all on function public.premium_badge(text) from public;
grant execute on function public.premium_badge(text) to anon, authenticated;

/* ───────── Fil des amis : « est maintenant Premium » ───────── */

alter table public.activity alter column book_id drop not null;
alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind in ('commence', 'termine', 'wishlist', 'ajoute', 'relu', 'premium'));
alter table public.activity drop constraint if exists activity_livre_ok;
alter table public.activity add constraint activity_livre_ok check ((kind = 'premium') = (book_id is null));
create unique index if not exists activity_premium_un on public.activity (user_id) where kind = 'premium';

-- Publie l'événement quand un lecteur devient Premium (activation manuelle ou webhook Stripe).
create or replace function private.premium_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  now_premium boolean := new.plan = 'premium' and new.status in ('active', 'trialing')
                         and (new.current_period_end is null or new.current_period_end > now());
  was_premium boolean := tg_op = 'UPDATE' and old.plan = 'premium' and old.status in ('active', 'trialing')
                         and (old.current_period_end is null or old.current_period_end > now());
begin
  if now_premium and not was_premium then
    delete from public.activity where user_id = new.user_id and kind = 'premium';
    insert into public.activity (user_id, book_id, kind, title) values (new.user_id, null, 'premium', '');
  end if;
  return null;
end $$;
revoke all on function private.premium_activity() from public, anon, authenticated;

drop trigger if exists subscriptions_premium_activity on public.subscriptions;
create trigger subscriptions_premium_activity after insert or update on public.subscriptions
for each row execute function private.premium_activity();

-- Rattrapage : les lecteurs déjà Premium (sans événement) en reçoivent un.
insert into public.activity (user_id, book_id, kind, title)
select s.user_id, null, 'premium', ''
  from public.subscriptions s
 where private.is_premium(s.user_id)
   and not exists (select 1 from public.activity a where a.user_id = s.user_id and a.kind = 'premium');

commit;

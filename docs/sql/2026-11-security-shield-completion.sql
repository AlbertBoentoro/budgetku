begin;
-- Only verified, enrolled users must provide AAL2. Non-enrolled users retain
-- their existing flow. This function exposes no other user's factor/session.
grant usage on schema budgetku_security to authenticated;
create or replace function budgetku_security.session_allowed()
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and
    (not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified')
     or (auth.jwt()->>'aal'='aal2' and exists(
       select 1 from auth.sessions s where s.user_id=auth.uid()
       and s.id::text=auth.jwt()->>'session_id'
       and (s.not_after is null or s.not_after > now())
     )));
$$;
revoke all on function budgetku_security.session_allowed() from public, anon, authenticated;
grant execute on function budgetku_security.session_allowed() to authenticated;
do $$
declare t text;
begin
  foreach t in array array['accounts','transactions','account_balance_adjustments','budgets','budget_items','budget_14day_rules','categories','email_connections','email_imports','financial_goals','goal_contributions','merchant_rules','recurring_transactions','transaction_change_history','user_settings','profiles','push_subscriptions','email_connection_secrets'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists security_shield_mfa on public.%I',t);
      execute format('create policy security_shield_mfa on public.%I as restrictive for all to authenticated using ((select budgetku_security.session_allowed())) with check ((select budgetku_security.session_allowed()))',t);
    end if;
  end loop;
end $$;
drop policy if exists security_shield_mfa on storage.objects;
create policy security_shield_mfa on storage.objects as restrictive for all to authenticated
using (bucket_id <> 'budgetku-backups' or (select budgetku_security.session_allowed()))
with check (bucket_id <> 'budgetku-backups' or (select budgetku_security.session_allowed()));
-- Counters are aggregated, not raw logs; no IPs, emails, tokens or transactions.
alter table budgetku_security.request_buckets add column if not exists blocked_until timestamptz;
create table if not exists budgetku_security.daily_metrics (
  day date not null, action text not null check (action in ('gmail_sync','manual_backup','restore')),
  allowed bigint not null default 0, limited bigint not null default 0, cooldown bigint not null default 0,
  primary key(day,action)
);
alter table budgetku_security.daily_metrics enable row level security;
revoke all on table budgetku_security.daily_metrics from public, anon, authenticated;
grant select,insert,update,delete on table budgetku_security.daily_metrics to service_role;
create or replace function public.security_consume_request_v1(p_user_id uuid,p_action text)
returns boolean language plpgsql security invoker set search_path=''
as $$
declare v_limit int; v_seconds int; v_now timestamptz:=clock_timestamp(); v_count int; v_block timestamptz; v_allowed boolean;
begin
  case p_action when 'gmail_sync' then v_limit:=6;v_seconds:=60;
  when 'manual_backup' then v_limit:=3;v_seconds:=300;
  when 'restore' then v_limit:=6;v_seconds:=300;
  else raise exception 'Unsupported security action'; end case;
  insert into budgetku_security.request_buckets as b(user_id,action,window_start,attempts)
  values(p_user_id,p_action,v_now,1)
  on conflict(user_id,action) do update set
    window_start=case when b.blocked_until>v_now then b.window_start when b.window_start+make_interval(secs=>v_seconds)<=v_now or b.blocked_until is not null then v_now else b.window_start end,
    attempts=case when b.blocked_until>v_now then b.attempts when b.window_start+make_interval(secs=>v_seconds)<=v_now or b.blocked_until is not null then 1 else least(b.attempts+1,v_limit+3) end,
    blocked_until=case when b.blocked_until>v_now then b.blocked_until when b.window_start+make_interval(secs=>v_seconds)<=v_now or b.blocked_until is not null then null when b.attempts+1>=v_limit+3 then v_now+interval '15 minutes' else null end
  returning attempts,blocked_until into v_count,v_block;
  v_allowed:=v_count<=v_limit and (v_block is null or v_block<=v_now);
  insert into budgetku_security.daily_metrics as m(day,action,allowed,limited,cooldown)
  values((v_now at time zone 'UTC')::date,p_action,case when v_allowed then 1 else 0 end,case when v_allowed then 0 else 1 end,case when v_block>v_now then 1 else 0 end)
  on conflict(day,action) do update set allowed=m.allowed+excluded.allowed,limited=m.limited+excluded.limited,cooldown=m.cooldown+excluded.cooldown;
  return v_allowed;
end $$;
revoke all on function public.security_consume_request_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.security_consume_request_v1(uuid,text) to service_role;
create or replace function public.security_metrics_v1()
returns jsonb language sql stable security invoker set search_path=''
as $$ select coalesce(jsonb_agg(to_jsonb(m) order by m.day desc,m.action),'[]'::jsonb) from budgetku_security.daily_metrics m where m.day >= (now() at time zone 'UTC')::date-6 $$;
revoke all on function public.security_metrics_v1() from public,anon,authenticated;
grant execute on function public.security_metrics_v1() to service_role;
create or replace function public.security_prune_metrics_v1()
returns void language sql security invoker set search_path=''
as $$ delete from budgetku_security.daily_metrics where day < (now() at time zone 'UTC')::date-30 $$;
revoke all on function public.security_prune_metrics_v1() from public,anon,authenticated;
grant execute on function public.security_prune_metrics_v1() to service_role;
commit;

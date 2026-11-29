begin;
create schema if not exists budgetku_security;
revoke all on schema budgetku_security from public, anon, authenticated;
grant usage on schema budgetku_security to service_role;
create table if not exists budgetku_security.request_buckets (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('gmail_sync','manual_backup','restore')),
  window_start timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (user_id, action)
);
alter table budgetku_security.request_buckets enable row level security;
revoke all on table budgetku_security.request_buckets from public, anon, authenticated;
grant select, insert, update on table budgetku_security.request_buckets to service_role;
create or replace function public.security_consume_request_v1(p_user_id uuid, p_action text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_limit integer;
  v_seconds integer;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_count integer;
begin
  case p_action
    when 'gmail_sync' then v_limit := 6; v_seconds := 60;
    when 'manual_backup' then v_limit := 3; v_seconds := 300;
    when 'restore' then v_limit := 6; v_seconds := 300;
    else raise exception 'Unsupported security action';
  end case;
  insert into budgetku_security.request_buckets as b (user_id, action, window_start, attempts)
  values (p_user_id, p_action, v_now, 1)
  on conflict (user_id, action) do update
    set window_start = case when b.window_start + pg_catalog.make_interval(secs => v_seconds) <= v_now then v_now else b.window_start end,
        attempts = case when b.window_start + pg_catalog.make_interval(secs => v_seconds) <= v_now then 1 else least(b.attempts + 1, v_limit + 1) end
  returning attempts into v_count;
  return v_count <= v_limit;
end;
$$;
revoke all on function public.security_consume_request_v1(uuid,text) from public, anon, authenticated;
grant execute on function public.security_consume_request_v1(uuid,text) to service_role;
commit;

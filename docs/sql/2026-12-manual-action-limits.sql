create schema budgetku_private;
revoke all on schema budgetku_private from public, anon, authenticated;
create table budgetku_private.action_limits (
  owner_id uuid not null references auth.users(id) on delete cascade,
  action_name text not null,
  resets_at timestamptz not null,
  attempts int not null,
  primary key (owner_id, action_name)
);
alter table budgetku_private.action_limits enable row level security;
revoke all on budgetku_private.action_limits from public, anon, authenticated;

-- Return seconds until retry, or zero when this request is admitted.
create function public.consume_action_limit_v1(p_action text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  quota int;
  span interval;
  deadline timestamptz;
  hits int;
  t timestamptz;
begin
  if account_id is null then raise exception 'Authentication required'; end if;
  case p_action
    when 'gmail_sync' then quota := 6; span := interval '60 seconds';
    when 'manual_backup' then quota := 3; span := interval '300 seconds';
    when 'restore' then quota := 6; span := interval '300 seconds';
    else raise exception 'Unknown action';
  end case;
  insert into budgetku_private.action_limits values (account_id, p_action, '-infinity', 0)
    on conflict do nothing;
  select resets_at, attempts into strict deadline, hits
    from budgetku_private.action_limits
    where owner_id = account_id and action_name = p_action for update;
  t := clock_timestamp();
  if deadline <= t then
    deadline := t + span;
    hits := 0;
  end if;
  -- Repeated refusals never extend the lock, even during cooldown.
  if hits < quota + 3 then
    hits := hits + 1;
    if hits = quota + 3 then deadline := t + interval '15 minutes'; end if;
    update budgetku_private.action_limits set attempts = hits, resets_at = deadline
      where owner_id = account_id and action_name = p_action;
  end if;
  if hits <= quota then return 0; end if;
  return greatest(1, ceil(extract(epoch from deadline - t))::int);
end $$;
revoke all on function public.consume_action_limit_v1(text) from public, anon;
grant execute on function public.consume_action_limit_v1(text) to authenticated;

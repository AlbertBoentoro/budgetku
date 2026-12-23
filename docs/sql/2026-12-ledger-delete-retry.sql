-- Apply in one transaction. Bound the wait for existing ledger writers.
set local lock_timeout = '3s';

-- Check at commit so a whole-user cascade can still remove related rows.
alter table public.transactions
  drop constraint transactions_user_id_account_id_fkey,
  add constraint transactions_user_id_account_id_fkey foreign key (user_id, account_id)
    references public.accounts(user_id, id) on delete no action deferrable initially deferred;
alter table public.recurring_transactions
  drop constraint recurring_transactions_user_id_account_id_fkey,
  add constraint recurring_transactions_user_id_account_id_fkey foreign key (user_id, account_id)
    references public.accounts(user_id, id) on delete no action deferrable initially deferred;

-- Keep only identifiers. A delayed retry must never resurrect a deleted entry.
create schema ledger_requests;
revoke all on schema ledger_requests from public, anon;
grant usage on schema ledger_requests to authenticated;
create table ledger_requests.manual (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  transaction_id uuid not null default gen_random_uuid(),
  primary key (user_id, request_id)
);
alter table ledger_requests.manual enable row level security;
revoke all on ledger_requests.manual from public, anon, authenticated;
grant select, insert(user_id, request_id) on ledger_requests.manual to authenticated;
create policy read_own on ledger_requests.manual for select to authenticated
  using (user_id = (select auth.uid()));
create policy insert_own on ledger_requests.manual for insert to authenticated
  with check (user_id = (select auth.uid()));

create function public.create_manual_transaction_v1(p_request uuid, p_row jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  u uuid := auth.uid();
  tid uuid;
  src uuid := (p_row->>'account_id')::uuid;
  dst uuid := (p_row->>'destination_account_id')::uuid;
  cat uuid := (p_row->>'category_id')::uuid;
  kind text := p_row->>'transaction_type';
  amt numeric := (p_row->>'amount')::numeric;
  posted timestamptz := (p_row->>'transaction_at')::date::timestamp at time zone 'UTC';
begin
  if u is null or p_request is null or src is null or not isfinite(posted) or posted is null
     or kind is null or kind not in ('income','expense','transfer')
     or amt is null or amt <= 0 or amt > 1000000000000 or amt <> round(amt,2)
     or (kind='transfer' and (cat is not null or dst is null or dst=src))
     or (kind<>'transfer' and (cat is null or dst is not null)) then
    raise exception 'Invalid manual request' using errcode='22023';
  end if;

  insert into ledger_requests.manual(user_id,request_id) values (u,p_request)
    on conflict (user_id,request_id) do nothing returning transaction_id into tid;
  if not found then
    -- A concurrent insert waits for the winner. Compare against the current
    -- ledger as well, so a retry after an edit or deletion reports a conflict.
    select t.id into tid from ledger_requests.manual r
      join public.transactions t on t.id=r.transaction_id and t.user_id=r.user_id
      where r.user_id=u and r.request_id=p_request
        and t.source='manual' and t.source_reference is null and t.currency='IDR'
        and t.transaction_type=kind and t.account_id=src and t.amount=amt
        and t.transaction_at=posted and t.destination_account_id is not distinct from dst
        and t.category_id is not distinct from cat
        and t.merchant is not distinct from (p_row->>'merchant')
        and t.description is not distinct from (p_row->>'description');
    if not found then raise exception 'Request conflict' using errcode='P0409'; end if;
    return tid;
  end if;

  if (select count(*) from public.accounts a where a.user_id=u and not a.is_archived
      and a.currency='IDR' and a.id in (src,dst)) <> (case when dst is null then 1 else 2 end)
    or (cat is not null and not exists (select 1 from public.categories c
      where c.id=cat and (c.user_id=u or (c.user_id is null and c.is_system))
        and not c.is_archived and c.category_type=kind)) then
    raise exception 'Account or category unavailable' using errcode='22023';
  end if;

  insert into public.transactions(id,user_id,account_id,destination_account_id,category_id,
      transaction_type,amount,currency,transaction_at,merchant,description,source,source_reference)
    values (tid,u,src,dst,cat,kind,amt,'IDR',posted,p_row->>'merchant',p_row->>'description','manual',null);
  return tid;
end $$;
revoke all on function public.create_manual_transaction_v1(uuid,jsonb) from public, anon;
grant execute on function public.create_manual_transaction_v1(uuid,jsonb) to authenticated;

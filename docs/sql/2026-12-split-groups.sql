-- Additive group identity. Legacy rows are deliberately left ungrouped.
set local lock_timeout = '5s';
alter table public.transactions add column split_id uuid;
create index transactions_split_idx on public.transactions(user_id,split_id) where split_id is not null;
create table public.split_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  split_id uuid not null, revision integer not null check(revision > 0),
  request_id uuid not null, kind text not null check(kind in ('create','edit','cancel','pay','reschedule')),
  payload jsonb not null, row_ids uuid[] not null, created_at timestamptz not null default now(),
  primary key(user_id,split_id,revision), unique(user_id,request_id)
);
alter table public.split_events enable row level security;
revoke all on public.split_events from public, anon, authenticated;
grant select,insert on public.split_events to authenticated;
grant select on public.split_events to service_role;
create policy split_read on public.split_events for select to authenticated using (user_id=(select auth.uid()));
create policy split_write on public.split_events for insert to authenticated with check (
 user_id=(select auth.uid()) and split_id::text=current_setting('budgetku.split_write',true)
);
create index split_retired_ids on public.split_events using gin(row_ids) where kind in ('edit','cancel');

-- Retain the original single-payment invariant and trigger for all non-group debts.
create unique index transactions_single_debt_payment on public.transactions(user_id,debt_origin_id)
 where debt_origin_id is not null and split_id is null;
drop index public.transactions_debt_one_payment_idx;
alter index public.transactions_single_debt_payment rename to transactions_debt_one_payment_idx;
create index split_payment_lookup on public.transactions(user_id,debt_origin_id) where split_id is not null;
drop trigger budgetku_guard_debt_ledger on public.transactions;
create trigger budgetku_guard_debt_ledger before insert or update on public.transactions
 for each row when (new.split_id is null) execute function public.guard_debt_ledger_v1();

create function public.guard_split_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare sid uuid;
begin
 if tg_op='DELETE' then
   if old.split_id is not null and pg_trigger_depth()=1 and
      current_setting('budgetku.split_write',true) is distinct from old.split_id::text
   then raise exception 'Use group cancellation'; end if;
   return old;
 end if;
 if tg_op='UPDATE' and (new.split_id is distinct from old.split_id or new.id is distinct from old.id)
 then raise exception 'Cannot change identity'; end if;
 if new.split_id is not null and
    current_setting('budgetku.split_write',true) is distinct from new.split_id::text
 then raise exception 'Use group action'; end if;
 if tg_op='INSERT' and new.split_id is null and auth.uid() is not null and exists(
    select 1 from public.split_events where user_id=new.user_id and kind in ('edit','cancel')
    and row_ids @> array[new.id])
 then raise exception 'Retired group transaction'; end if;
 if new.debt_origin_id is not null then
   select split_id into sid from public.transactions where id=new.debt_origin_id and user_id=new.user_id;
   if sid is distinct from new.split_id then raise exception 'Invalid group payment'; end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_split_v1() from public,anon,authenticated;
create trigger budgetku_split_guard before insert or update or delete on public.transactions
 for each row execute function public.guard_split_v1();

create function public.change_split_v1(p_group uuid,p_version integer,p_request uuid,p_kind text,p_data jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
 u uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Jakarta')::date;
 prev public.split_events%rowtype; origin public.transactions%rowtype;
 amt numeric; total numeric; paid numeric; acct uuid; cat uuid; dt date; due date;
 person jsonb; names text[]:='{}'; ids uuid[]:='{}'; note text; shop text;
begin
 if u is null or p_group is null or p_request is null or p_version is null or p_kind is null
   or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>100000
 then raise exception 'Invalid request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text||':'||p_group::text,0));
 select * into prev from public.split_events where user_id=u and request_id=p_request;
 if found then
   if prev.split_id=p_group and prev.kind=p_kind and prev.payload=p_data and prev.revision=p_version+1
     then return prev.revision; end if;
   raise exception 'Conflicting request';
 end if;
 select * into prev from public.split_events where user_id=u and split_id=p_group order by revision desc limit 1;
 if coalesce(prev.revision,0)<>p_version or prev.kind='cancel' or (p_version=0)<>(p_kind='create')
 then raise exception 'Stale split'; end if;
 perform set_config('budgetku.split_write',p_group::text,true);
 if p_kind in ('edit','cancel') then
   if exists(select 1 from public.transactions where user_id=u and split_id=p_group and debt_origin_id is not null)
   then raise exception 'Payment exists'; end if;
   select array_agg(id) into ids from public.transactions where user_id=u and split_id=p_group;
   if ids is null then raise exception 'Missing split'; end if;
   delete from public.transactions where user_id=u and split_id=p_group;
   if exists(select 1 from public.transactions where user_id=u and split_id=p_group)
   then raise exception 'Incomplete replacement'; end if;
 end if;
 if p_kind in ('create','edit') then
   acct:=(p_data->>'account')::uuid; cat:=(p_data->>'category')::uuid;
   dt:=(p_data->>'date')::date; total:=(p_data->>'total')::numeric;
   shop:=nullif(btrim(p_data->>'merchant'),''); note:=nullif(btrim(p_data->>'description'),'');
   if dt is null or not isfinite(dt) or dt>today or total is null or total<=0 or total>1e12 or total<>round(total,2)
      or length(shop)>200 or length(note)>1000 or jsonb_typeof(p_data->'people') is distinct from 'array'
      or jsonb_array_length(p_data->'people') not between 1 and 50
   then raise exception 'Invalid split'; end if;
   perform 1 from public.accounts where id=acct and user_id=u and not is_archived and currency='IDR' for share;
   if not found then raise exception 'Invalid account'; end if;
   perform 1 from public.categories where id=cat and (user_id=u or user_id is null)
     and not is_archived and category_type='expense';
   if not found then raise exception 'Invalid category'; end if;
   for person in select value from jsonb_array_elements(p_data->'people') loop
     amt:=(person->>'amount')::numeric; due:=(person->>'due')::date;
     if amt is null or amt<=0 or amt>total or amt<>round(amt,2) or due is null or not isfinite(due) or due<dt
       or length(btrim(coalesce(person->>'name',''))) not between 1 and 200
       or lower(btrim(person->>'name'))=any(names)
     then raise exception 'Invalid participant'; end if;
     names:=array_append(names,lower(btrim(person->>'name')));
     total:=total-amt;
     insert into public.transactions(user_id,split_id,account_id,transaction_type,amount,transaction_at,debt_due_date,merchant,description,currency,source)
       values(u,p_group,acct,'receivable',amt,dt::timestamp at time zone 'UTC',due,btrim(person->>'name'),
         left(concat_ws(' · ','Patungan',shop,note),1000),'IDR','manual');
   end loop;
   if total>0 then
     insert into public.transactions(user_id,split_id,account_id,transaction_type,amount,transaction_at,category_id,merchant,description,currency,source)
       values(u,p_group,acct,'expense',total,dt::timestamp at time zone 'UTC',cat,shop,note,'IDR','manual');
   end if;
 elsif p_kind in ('pay','reschedule') then
   select * into origin from public.transactions where id=(p_data->>'origin')::uuid and user_id=u
      and split_id=p_group and transaction_type='receivable' for update;
   if not found then raise exception 'Unknown participant'; end if;
   select coalesce(sum(amount),0) into paid from public.transactions
     where user_id=u and split_id=p_group and debt_origin_id=origin.id;
   dt:=(p_data->>'date')::date;
   if dt is null or not isfinite(dt) or dt<(origin.transaction_at at time zone 'UTC')::date or paid>=origin.amount
   then raise exception 'Invalid payment date or closed'; end if;
   if p_kind='reschedule' then
     if dt<=today then raise exception 'Choose a future date'; end if;
     update public.transactions set debt_due_date=dt where user_id=u and id=origin.id;
     if not found then raise exception 'Cannot reschedule'; end if;
   else
     amt:=(p_data->>'amount')::numeric; acct:=(p_data->>'account')::uuid;
     if dt>today or amt is null or amt<=0 or amt<>round(amt,2) or amt>origin.amount-paid
     then raise exception 'Invalid payment'; end if;
     perform 1 from public.accounts where user_id=u and id=acct and currency='IDR' and not is_archived for share;
     if not found then raise exception 'Invalid payment account'; end if;
     insert into public.transactions(user_id,split_id,account_id,transaction_type,amount,transaction_at,debt_origin_id,merchant,description,currency,source)
       values(u,p_group,acct,'receivable_payment',amt,dt::timestamp at time zone 'UTC',origin.id,origin.merchant,'Pengembalian patungan','IDR','manual');
   end if;
 elsif p_kind<>'cancel' then raise exception 'Invalid action';
 end if;
 insert into public.split_events(user_id,split_id,revision,request_id,kind,payload,row_ids)
 values(u,p_group,p_version+1,p_request,p_kind,p_data,ids);
 perform set_config('budgetku.split_write','',true);
 return p_version+1;
end $$;
revoke all on function public.change_split_v1(uuid,integer,uuid,text,jsonb) from public,anon;
grant execute on function public.change_split_v1(uuid,integer,uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';

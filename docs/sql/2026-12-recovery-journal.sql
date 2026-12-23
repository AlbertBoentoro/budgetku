-- Both environments already run the daily history-only 30 day purge.
set local lock_timeout='5s';
lock table public.transactions in share row exclusive mode;
alter table public.transaction_change_history
 drop constraint if exists deleted_tx_history_no_after,
 drop constraint if exists transaction_change_history_operation_check,
 drop constraint if exists transaction_history_images,
 alter column before_row drop not null,
 add constraint transaction_history_images check (
   (operation='create' and before_row is null and after_row is not null) or
   (operation='edit' and before_row is not null and after_row is not null) or
   (operation='delete' and before_row is not null and after_row is null));
do $$ begin
 if not exists (select from pg_constraint where conrelid='public.transaction_change_history'::regclass
   and conname='transaction_change_history_user_id_fkey') then
   alter table public.transaction_change_history add constraint transaction_change_history_user_id_fkey
    foreign key(user_id) references auth.users(id) on delete cascade;
 end if;
end $$;
alter table public.transaction_change_history enable row level security;
revoke all on public.transaction_change_history from public,anon,authenticated;
grant select on public.transaction_change_history to authenticated;
alter policy transaction_change_history_owner_read on public.transaction_change_history
 to authenticated using(user_id=(select auth.uid()) and changed_at>=now()-interval '30 days');
create index if not exists transaction_change_history_transaction_idx on public.transaction_change_history(user_id,transaction_id,id desc);

create or replace function public.capture_transaction_history_v1() returns trigger
 language plpgsql security definer set search_path='' set timezone='UTC' as $$
BEGIN
  IF TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME <> 'transactions' THEN
    RAISE EXCEPTION 'Unexpected transaction history trigger target';
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.transaction_change_history
      (user_id, transaction_id, operation, after_row)
    VALUES (NEW.user_id, NEW.id, 'create', to_jsonb(NEW));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW IS NOT DISTINCT FROM OLD THEN
      RETURN NEW;
    END IF;
    IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id THEN
      RAISE EXCEPTION 'Changing transaction identity is not allowed';
    END IF;
    INSERT INTO public.transaction_change_history
      (user_id, transaction_id, operation, before_row, after_row)
    VALUES (OLD.user_id, OLD.id, 'edit', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
    INSERT INTO public.transaction_change_history
      (user_id, transaction_id, operation, before_row)
    VALUES (OLD.user_id, OLD.id, 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Unrecognized transaction change operation';
END
$$;
revoke all on function public.capture_transaction_history_v1() from public,anon,authenticated;
drop trigger if exists budgetku_capture_deleted_transaction on public.transactions;
drop trigger if exists budgetku_capture_transaction_history on public.transactions;
create trigger budgetku_capture_transaction_history after insert or update or delete on public.transactions
 for each row execute function public.capture_transaction_history_v1();

-- One event handle. Never accept caller-supplied amounts, owners or row images.
create function public.recover_change_v1(p_event bigint) returns integer
 language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
 u uuid:=auth.uid(); h public.transaction_change_history; old_tx public.transactions;
 live public.transactions; last_event public.split_events; snapshot jsonb;
 n integer; total numeric; participants integer; g uuid;
begin
 select * into strict h from public.transaction_change_history
 where user_id=u and id=p_event and changed_at>=now()-interval '30 days';
 old_tx:=jsonb_populate_record(null::public.transactions,h.before_row);
 if old_tx.user_id is distinct from u or old_tx.id is distinct from h.transaction_id
    or old_tx.source is distinct from 'manual' or old_tx.source_reference is not null
    or old_tx.debt_origin_id is not null then raise exception 'Unsupported version'; end if;
 g:=old_tx.split_id;
 if g is null and h.operation='edit' and old_tx.transaction_type in ('income','expense','transfer') then
   select * into strict live from public.transactions where id=h.transaction_id and user_id=u for update;
   if to_jsonb(live) is distinct from h.after_row or live.split_id is not null or live.debt_origin_id is not null
      or live.transaction_type not in ('income','expense','transfer') or live.source is distinct from 'manual'
      or live.source_reference is not null or exists(select from public.transaction_change_history
        where transaction_id=h.transaction_id and user_id=u and id>h.id)
   then raise exception 'Stale version'; end if;
 elsif g is not null and h.operation='delete' then
   perform pg_advisory_xact_lock(hashtextextended(u::text||':'||g::text,0));
   select * into strict last_event from public.split_events where user_id=u and split_id=g order by revision desc limit 1;
   if last_event.kind<>'cancel' or last_event.created_at<now()-interval '30 days'
      or not (h.transaction_id=any(last_event.row_ids))
      or exists(select from public.transactions where user_id=u and split_id=g)
   then raise exception 'Stale group'; end if;
   select payload into strict snapshot from public.split_events where user_id=u and split_id=g
     and kind in ('create','edit') order by revision desc limit 1;
   if old_tx.account_id is distinct from (snapshot->>'account')::uuid then raise exception 'Invalid group'; end if;
   old_tx.category_id:=(snapshot->>'category')::uuid;
   old_tx.transaction_type:='expense';
 else raise exception 'Unsupported change'; end if;

 perform from public.accounts where user_id=u and id=old_tx.account_id and not is_archived and currency=old_tx.currency for share;
 if not found then raise exception 'Missing account'; end if;
 if old_tx.transaction_type='transfer' then
   perform from public.accounts where user_id=u and id=old_tx.destination_account_id and not is_archived
     and currency=old_tx.currency and id<>old_tx.account_id for share;
   if not found then raise exception 'Missing destination'; end if;
 else
   perform from public.categories where id=old_tx.category_id and (user_id=u or user_id is null)
    and not is_archived and category_type=old_tx.transaction_type for share;
   if not found then raise exception 'Missing category'; end if;
 end if;
 if g is null then
   update public.transactions set account_id=old_tx.account_id,destination_account_id=old_tx.destination_account_id,
     category_id=old_tx.category_id,transaction_type=old_tx.transaction_type,amount=old_tx.amount,
     merchant=old_tx.merchant,description=old_tx.description,transaction_at=old_tx.transaction_at
    where user_id=u and id=h.transaction_id;
   if not found then raise exception 'Edit rejected'; end if;
   return 1;
 end if;

 perform set_config('budgetku.split_write',g::text,true);
 with images as (
   select distinct on (transaction_id) transaction_id,operation,before_row
   from public.transaction_change_history where user_id=u and transaction_id=any(last_event.row_ids)
     and changed_at>=now()-interval '30 days' order by transaction_id,id desc
 ), restored as (
   insert into public.transactions
   select t.* from images i cross join lateral jsonb_populate_record(null::public.transactions,i.before_row) t
   where i.operation='delete' and t.id=i.transaction_id and t.user_id=u and t.split_id=g
     and t.account_id=old_tx.account_id and t.currency='IDR' and t.source='manual'
     and t.source_reference is null and t.debt_origin_id is null
     and (t.transaction_type='receivable' or (t.transaction_type='expense' and t.category_id=old_tx.category_id))
   returning amount,transaction_type
 ) select count(*),sum(amount),count(*) filter(where transaction_type='receivable')
   into n,total,participants from restored;
 if n<>cardinality(last_event.row_ids) or total is distinct from (snapshot->>'total')::numeric
   or participants<>jsonb_array_length(snapshot->'people') then raise exception 'Incomplete group'; end if;
 insert into public.split_events(user_id,split_id,revision,request_id,kind,payload,row_ids)
 values(u,g,last_event.revision+1,gen_random_uuid(),'edit',snapshot,'{}');
 perform set_config('budgetku.split_write','',true);
 return n;
exception when no_data_found then
   raise exception 'Version unavailable' using errcode='PT404';
end $$;
revoke all on function public.recover_change_v1(bigint) from public,anon;
grant execute on function public.recover_change_v1(bigint) to authenticated;
notify pgrst,'reload schema';

create function public.recoverable_changes_v1() returns table (
 event_id bigint,changed timestamptz,grouped boolean,previous jsonb,current_image jsonb)
 language sql stable security invoker set search_path='' as $$
 with recent as (
   select distinct on (transaction_id) * from public.transaction_change_history
   where user_id=(select auth.uid()) and changed_at>=now()-interval '30 days'
   order by transaction_id,id desc
 ), options as (
   select h.id,h.changed_at,false,h.before_row,h.after_row from recent h
   join public.transactions t on t.user_id=h.user_id and t.id=h.transaction_id
   where h.operation='edit' and t.split_id is null and t.source='manual' and t.source_reference is null
     and t.transaction_type in ('expense','income','transfer')
     and h.before_row->>'transaction_type' in ('expense','income','transfer')
     and h.before_row->>'source'='manual' and h.before_row->>'source_reference' is null
   union all
   select h.id,h.changed_at,true,s.payload,null::jsonb from public.split_events e
   join recent h on h.transaction_id=e.row_ids[1] and h.user_id=e.user_id and h.operation='delete'
   cross join lateral (select payload from public.split_events
     where user_id=e.user_id and split_id=e.split_id and kind in ('create','edit')
     order by revision desc limit 1) s
   where e.user_id=(select auth.uid()) and e.kind='cancel' and e.created_at>=now()-interval '30 days'
    and not exists(select from public.split_events x where x.user_id=e.user_id and x.split_id=e.split_id and x.revision>e.revision)
 )
 select * from options order by changed_at desc,id desc
$$;
revoke all on function public.recoverable_changes_v1() from public,anon;
grant execute on function public.recoverable_changes_v1() to authenticated;

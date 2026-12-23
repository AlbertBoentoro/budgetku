-- Staging only. Synthetic guest IDs, no object bytes, rollback all changes.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
 u uuid; v uuid; a uuid:=gen_random_uuid(); c uuid; t uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); event bigint; prior bigint; marker text; payload jsonb;
 today date:=(now() at time zone 'Asia/Jakarta')::date; removed bigint;
begin
 select x.id,y.id into strict u,c from auth.users x join public.categories y on x.id=y.user_id
 where x.raw_app_meta_data->>'budgetku_testing_guest'='true' and y.category_type='expense'
   and not y.is_archived and not exists(select from public.budget_income_rules where user_id=x.id)
   and not exists(select from budgetku_private.action_limits where owner_id=x.id) limit 1;
 select id into strict v from auth.users x where raw_app_meta_data->>'budgetku_testing_guest'='true'
   and x.id<>u and not exists(select from public.budget_income_rules where user_id=x.id)
   and not exists(select from budgetku_private.action_limits where owner_id=x.id) limit 1;
 assert not has_function_privilege('anon','public.recover_change_v1(bigint)','EXECUTE');
 assert not has_function_privilege('anon','public.consume_action_limit_v1(text)','EXECUTE');
 assert not has_function_privilege('anon','public.set_budget_income_day(integer,date)','EXECUTE');
 assert not has_table_privilege('authenticated','public.transaction_change_history','INSERT, UPDATE, DELETE, TRUNCATE');
 marker:=u::text||'/snapshots/'||gen_random_uuid()::text||'.json';
 insert into storage.objects(bucket_id,name) values('budgetku-backups',marker);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 set local role authenticated;
 assert exists(select from storage.objects where name=marker);
 perform public.set_budget_income_day(extract(day from today)::int,date_trunc('month',today)::date);
 for k in 1..6 loop assert public.consume_action_limit_v1('restore')=0; end loop;
 assert public.consume_action_limit_v1('restore')>0;
 insert into public.accounts(id,user_id,name,account_type,initial_balance,currency)
 values(a,u,'QA '||left(a::text,8),'bank',0,'IDR');
 insert into public.transactions(id,user_id,account_id,category_id,amount,transaction_type,transaction_at,source,currency)
 values(t,u,a,c,100.41,'expense',today,'manual','IDR');
 update public.transactions set amount=201 where id=t;
 select event_id into strict prior from public.recoverable_changes_v1() where previous->>'id'=t::text;
 update public.transactions set amount=301 where id=t;
 update public.transactions set amount=201 where id=t;
 begin
   perform public.recover_change_v1(prior);
   raise exception 'stale accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm='Stale version'; end;
 select event_id into strict event from public.recoverable_changes_v1() where previous->>'id'=t::text;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v,'role','authenticated')::text,true);
 assert not exists(select from public.transactions where id=t);
 assert not exists(select from public.accounts where id=a);
 assert not exists(select from public.transaction_change_history where transaction_id=t);
 assert not exists(select from public.recoverable_changes_v1() where event_id=event);
 assert not exists(select from public.budget_income_rules where user_id=u);
 assert not exists(select from storage.objects where name=marker);
 update public.transactions set amount=1 where id=t;
 assert not found;
 delete from public.transactions where id=t;
 assert not found;
 begin perform public.recover_change_v1(event); raise exception 'foreign edit'; exception when sqlstate 'PT404' then null; end;
 assert public.consume_action_limit_v1('restore')=0;
 perform public.set_budget_income_day(31,date_trunc('month',today)::date);
 assert exists(select from public.budget_income_rules where user_id=v);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 assert exists(select from public.budget_income_rules where user_id=u);
 assert public.consume_action_limit_v1('restore')>0;
 assert public.recover_change_v1(event)=1;
 assert (select amount=301 from public.transactions where id=t);
 delete from public.transactions where id=t;
 assert (select count(*)=6 from public.transaction_change_history where transaction_id=t);
 assert exists(select from public.transaction_change_history where transaction_id=t and operation='delete' and before_row->>'amount' like '301%');
 payload:=jsonb_build_object('account',a,'category',c,'date',today,'total',40000.41,
   'people',jsonb_build_array(jsonb_build_object('name','QA','amount',20000,'due',today+14)));
 assert public.change_split_v1(g,0,gen_random_uuid(),'create',payload)=1;
 assert public.change_split_v1(g,1,gen_random_uuid(),'cancel','{}')=2;
 select event_id into strict event from public.recoverable_changes_v1() where grouped and previous->>'account'=a::text;
 reset role;
 update public.transaction_change_history set changed_at=now()-interval '31 days'
 where id<>event and before_row->>'split_id'=g::text and operation='delete' returning id into strict removed;
 set local role authenticated;
 assert not exists(select from public.transaction_change_history where id=removed);
 begin
   perform public.recover_change_v1(event);
   raise exception 'partial accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm='Incomplete group'; end;
 assert not exists(select from public.transactions where split_id=g);
 reset role;
 update public.transaction_change_history set changed_at=now() where id=removed;
 set local role authenticated;
 assert public.recover_change_v1(event)=2;
 assert (select sum(amount)=40000.41 and sum(amount) filter(where transaction_type='expense')=20000.41
         from public.transactions where split_id=g);
 begin
   perform public.recover_change_v1(event);
   raise exception 'duplicate accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm='Stale group'; end;
 assert not exists(select from public.recoverable_changes_v1() where event_id=event);
 reset role;
 update public.transaction_change_history set changed_at=now()-interval '31 days' where id=prior;
 delete from public.transaction_change_history where id=prior and changed_at<now()-interval '30 days';
 assert found;
 assert (select count(*)=2 from public.transactions where split_id=g);
 assert exists(select from storage.objects where name=marker);
end $$;
select 'passed' as checks;
rollback;

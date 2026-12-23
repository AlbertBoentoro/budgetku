-- Only synthetic staging guests. Never commit the test data.
begin;
do $$
declare
  u uuid; other_user uuid; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  c uuid; req uuid:=gen_random_uuid(); t uuid; second_id uuid; j jsonb;
begin
  select x.id,y.id into u,c from auth.users x join public.categories y on x.id=y.user_id
    where x.raw_app_meta_data->>'budgetku_testing_guest'='true' and y.category_type='expense'
    and not y.is_archived limit 1;
  select id into other_user from auth.users where raw_app_meta_data->>'budgetku_testing_guest'='true' and id<>u limit 1;
  assert u is not null and other_user is not null;
  assert not has_function_privilege('anon','public.create_manual_transaction_v1(uuid,jsonb)','EXECUTE');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  set local role authenticated;
  insert into public.accounts(id,user_id,name,account_type,initial_balance,currency)
    values (a,u,'QA '||left(a::text,8),'bank',0,'IDR'),(b,u,'QA '||left(b::text,8),'cash',0,'IDR');
  j:=jsonb_build_object('account_id',a,'amount',12500.41,'transaction_at','2026-12-23',
        'transaction_type','expense','category_id',c,'merchant','QA');
  t:=public.create_manual_transaction_v1(req,j);
  assert public.create_manual_transaction_v1(req,j)=t;
  assert (select count(*)=1 and sum(amount)=12500.41 from public.transactions where account_id=a and source_reference is null);
  begin
    perform public.create_manual_transaction_v1(req,j||'{"amount":500}'::jsonb);
    raise exception 'changed payload accepted';
  exception when sqlstate 'P0409' then null; end;
  second_id:=public.create_manual_transaction_v1(gen_random_uuid(),j);
  assert second_id<>t;
  begin
    delete from public.accounts where id=a;
    set constraints all immediate;
    raise exception 'referenced account deletion passed';
  exception when foreign_key_violation then null; end;
  assert (select count(*)=2 from public.transactions where account_id=a);
  delete from public.transactions where id=t;
  begin
    perform public.create_manual_transaction_v1(req,j);
    raise exception 'retry resurrected deleted transaction';
  exception when sqlstate 'P0409' then null; end;
  req:=gen_random_uuid();
  j:=j||jsonb_build_object('transaction_type','transfer','destination_account_id',b,'category_id',null);
  t:=public.create_manual_transaction_v1(req,j);
  assert public.create_manual_transaction_v1(req,j)=t;
  assert (select count(*)=1 from public.transactions where account_id=a and destination_account_id=b);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_user,'role','authenticated')::text,true);
  assert not exists (select 1 from ledger_requests.manual where request_id=req);
  begin
    perform public.create_manual_transaction_v1(req,j);
    raise exception 'wrong owner accepted';
  exception when sqlstate '22023' then null; end;
  assert not exists(select 1 from ledger_requests.manual where request_id=req);
end $$;
select 'passed' as checks;
rollback;

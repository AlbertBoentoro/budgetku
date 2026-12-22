-- Staging only. All financial writes use synthetic demo accounts and roll back.
begin;
do $$
declare
  u uuid; other_user uuid; a uuid; c uuid; g uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
  origin uuid; d date:=(now() at time zone 'Asia/Jakarta')::date; j jsonb; pay jsonb;
begin
  select x.id,t.id,y.id into u,a,c from auth.users x join public.accounts t on x.id=t.user_id
   join public.categories y on x.id=y.user_id where x.raw_app_meta_data->>'budgetku_testing_guest'='true'
   and not t.is_archived and y.category_type='expense' and not y.is_archived limit 1;
  select id into other_user from auth.users where raw_app_meta_data->>'budgetku_testing_guest'='true' and id<>u limit 1;
  assert u is not null and other_user is not null;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  j:=jsonb_build_object('total',35677,'account',a,'category',c,'date',d,'merchant','Split QA',
   'people',jsonb_build_array(jsonb_build_object('name','A','amount',20000,'due',d+2)));
  assert public.change_split_v1(g,0,req,'create',j)=1;
  assert public.change_split_v1(g,0,req,'create',j)=1;
  assert (select count(*)=2 and sum(amount)=35677 from public.transactions where split_id=g);
  begin
    delete from public.transactions where split_id=g;
    raise exception 'single delete passed' using errcode='P9999';
  exception when sqlstate 'P0001' then null; end;
  begin
    perform public.change_split_v1(g,1,gen_random_uuid(),'edit',j||'{"total":100}'::jsonb);
    raise exception 'invalid edit passed' using errcode='P9999';
  exception when sqlstate 'P0001' then null; end;
  assert (select sum(amount)=35677 from public.transactions where split_id=g);
  assert public.change_split_v1(g,1,gen_random_uuid(),'edit',j||'{"total":20000}'::jsonb)=2;
  assert (select count(*)=1 from public.transactions where split_id=g);
  select id into origin from public.transactions where split_id=g;
  pay:=jsonb_build_object('origin',origin,'amount',8000,'account',a,'date',d);
  assert public.change_split_v1(g,2,gen_random_uuid(),'pay',pay)=3;
  begin
    perform public.change_split_v1(g,3,gen_random_uuid(),'cancel','{}');
    raise exception 'cancel paid passed' using errcode='P9999';
  exception when sqlstate 'P0001' then null; end;
  begin
    perform public.change_split_v1(g,3,gen_random_uuid(),'pay',pay||'{"amount":12001}');
    raise exception 'overpay passed' using errcode='P9999';
  exception when sqlstate 'P0001' then null; end;
  assert public.change_split_v1(g,3,gen_random_uuid(),'reschedule',pay||jsonb_build_object('date',d+4))=4;
  assert public.change_split_v1(g,4,gen_random_uuid(),'pay',pay||'{"amount":12000}')=5;
  assert (select count(*)=2 and sum(amount)=20000 from public.transactions where debt_origin_id=origin);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_user,'role','authenticated','aal','aal2')::text,true);
  assert not exists(select 1 from public.split_events where split_id=g);
  assert not exists(select 1 from public.transactions where split_id=g);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal2')::text,true);
  g:=gen_random_uuid();
  assert public.change_split_v1(g,0,gen_random_uuid(),'create',j)=1;
  assert public.change_split_v1(g,1,gen_random_uuid(),'cancel','{}')=2;
  assert not exists(select 1 from public.transactions where split_id=g);
  reset role;
end $$;
select 'passed' as checks;
rollback;

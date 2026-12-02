-- STAGING ONLY. Never apply to production. Server-only guest creation quota.
create schema if not exists budgetku_testing;
revoke all on schema budgetku_testing from public,anon,authenticated;
grant usage on schema budgetku_testing to service_role;
create table if not exists budgetku_testing.guest_slots(
  hour_start timestamptz primary key,
  issued integer not null check(issued>=0)
);
revoke all on budgetku_testing.guest_slots from public,anon,authenticated;
grant select,insert,update,delete on budgetku_testing.guest_slots to service_role;
create or replace function public.reserve_testing_guest_slot() returns boolean
language plpgsql security invoker set search_path='' as $$
declare bucket timestamptz:=date_trunc('hour',now()); n integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('budgetku-testing-guest-quota',0));
  delete from budgetku_testing.guest_slots where hour_start<bucket-interval '23 hours';
  select coalesce(sum(issued),0)::integer into n from budgetku_testing.guest_slots;
  if n>=100 or coalesce((select issued from budgetku_testing.guest_slots where hour_start=bucket),0)>=30 then return false; end if;
  insert into budgetku_testing.guest_slots(hour_start,issued) values(bucket,1)
  on conflict(hour_start) do update set issued=budgetku_testing.guest_slots.issued+1;
  return true;
end $$;
revoke execute on function public.reserve_testing_guest_slot() from public,anon,authenticated;
grant execute on function public.reserve_testing_guest_slot() to service_role;

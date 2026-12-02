-- Run after 2026-12-income-budget-preserve-closed-month.sql; no transaction or budget-row mutations.
create or replace function public.budget_income_boundary(p_user uuid,p_month date) returns date
language sql stable security invoker set search_path='' as $$
 select m+(least(coalesce(r.income_day,1),extract(day from (m+interval '1 month - 1 day'))::integer)-1)
 from (select 1) z left join lateral (
   select income_day,month_offset from public.budget_income_rules where user_id=p_user and effective_month<=p_month order by effective_month desc limit 1
 ) r on true cross join lateral (select (p_month+make_interval(months=>coalesce(r.month_offset,0)))::date as m) d;
$$;
revoke execute on function public.budget_income_boundary(uuid,date) from public,anon;
grant execute on function public.budget_income_boundary(uuid,date) to authenticated;

create or replace function public.set_budget_income_day(p_day integer,p_effective_month date) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); today date:=timezone('Asia/Jakarta',now())::date;
 m date:=date_trunc('month',today)::date; active_key date; expected date; chosen date; offset_month integer; base_month date;
begin
 if u is null then raise exception 'Sesi berakhir.'; end if;
 if p_day is null or p_day not between 1 and 31 or p_effective_month is null then raise exception 'Tanggal tidak valid.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('income-budget:'||u::text,0));
 -- Same boundary selection as the app, including legacy UTC midnight.
 active_key:=case when public.budget_income_boundary(u,(m+interval '1 month')::date)<=today then (m+interval '1 month')::date
   when public.budget_income_boundary(u,m)<today or (public.budget_income_boundary(u,m)=today and (exists(select 1 from public.budget_income_rules where user_id=u and effective_month<=m) or now()>=m::timestamp at time zone 'UTC')) then m
   else (m-interval '1 month')::date end;
 if not exists(select 1 from public.budget_income_rules where user_id=u) then
   chosen:=m+(least(p_day,extract(day from (m+interval '1 month - 1 day'))::integer)-1);
   expected:=case when chosen>today then m else (m+interval '1 month')::date end;
   offset_month:=0;
 else
   expected:=(active_key+interval '1 month')::date;
   select month_offset into offset_month from public.budget_income_rules where user_id=u and effective_month<=expected order by effective_month desc limit 1;
   offset_month:=coalesce(offset_month,0);
   base_month:=(expected+make_interval(months=>offset_month))::date;
   chosen:=base_month+(least(p_day,extract(day from (base_month+interval '1 month - 1 day'))::integer)-1);
   if chosen<=today then expected:=(expected+interval '1 month')::date; end if;
 end if;
 if p_effective_month<>expected then raise exception 'Periode sudah berubah. Muat ulang halaman.'; end if;
 delete from public.budget_income_rules where user_id=u and effective_month>expected;
 insert into public.budget_income_rules(user_id,effective_month,income_day,month_offset) values(u,expected,p_day,offset_month)
 on conflict(user_id,effective_month) do update set income_day=excluded.income_day,month_offset=excluded.month_offset;
 if exists(select 1 from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id
 join public.budget_14day_rules r on r.user_id=i.user_id and r.category_id=i.category_id
 where i.user_id=u and b.month>=(expected-interval '1 month')::date
 and public.budget_income_boundary(u,(b.month+interval '1 month')::date)>r.effective_from
 and public.budget_income_boundary(u,b.month)<least(coalesce(r.effective_until,'infinity'::date),coalesce(r.end_date+1,'infinity'::date))) then
 raise exception 'Perubahan tanggal bertumpang tindih dengan anggaran 14 hari. Sesuaikan kategori terkait terlebih dahulu.';
 end if;
end $$;
revoke execute on function public.set_budget_income_day(integer,date) from public,anon;
grant execute on function public.set_budget_income_day(integer,date) to authenticated;

-- Correct only an unstarted, single legacy rule. Keep already-started rules,
-- original transactions, budget rows and 14-day anchors untouched.
do $$
declare r record; new_month date; today date:=timezone('Asia/Jakarta',now())::date;
begin
 for r in select i.* from public.budget_income_rules i where i.month_offset=-1
   and (select count(*) from public.budget_income_rules j where j.user_id=i.user_id)=1
   and ((i.effective_month-interval '1 month')::date
     +(least(i.income_day,extract(day from i.effective_month-interval '1 day')::integer)-1))>today
 loop
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('income-budget:'||r.user_id::text,0));
   new_month:=(r.effective_month-interval '1 month')::date;
   update public.budget_income_rules set effective_month=new_month,month_offset=0
     where user_id=r.user_id and effective_month=r.effective_month and month_offset=-1;
   if exists(select 1 from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id
      join public.budget_14day_rules t on t.user_id=i.user_id and t.category_id=i.category_id
      where i.user_id=r.user_id and b.month>=(new_month-interval '1 month')::date
      and public.budget_income_boundary(r.user_id,(b.month+interval '1 month')::date)>t.effective_from
      and public.budget_income_boundary(r.user_id,b.month)<least(coalesce(t.effective_until,'infinity'::date),coalesce(t.end_date+1,'infinity'::date)))
   then raise exception 'Existing monthly/14-day budget overlap after payday correction; migration rolled back.'; end if;
 end loop;
end $$;

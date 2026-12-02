-- Apply after the previous income-budget migrations. No budget rows or transaction rows are rewritten.
create or replace function public.budget_income_boundary(p_user uuid,p_month date) returns date
language sql stable security invoker set search_path='' as $$
 select m+(least(coalesce(r.income_day,1),extract(day from (m+interval '1 month - 1 day'))::integer)-1)
 from (select 1) z left join lateral (
   select income_day,month_offset from public.budget_income_rules where user_id=p_user order by effective_month desc limit 1
 ) r on true cross join lateral (select (p_month+make_interval(months=>coalesce(r.month_offset,0)))::date as m) d;
$$;
revoke execute on function public.budget_income_boundary(uuid,date) from public,anon;
grant execute on function public.budget_income_boundary(uuid,date) to authenticated;

create or replace function public.set_budget_income_day(p_day integer,p_effective_month date) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); today date:=timezone('Asia/Jakarta',now())::date;
 m date:=date_trunc('month',today)::date; expected date; chosen date; offset_month integer;
begin
 if u is null then raise exception 'Sesi berakhir.'; end if;
 if p_day is null or p_day not between 1 and 31 or p_effective_month is null then raise exception 'Tanggal tidak valid.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('income-budget:'||u::text,0));
 select effective_month,month_offset into expected,offset_month from public.budget_income_rules where user_id=u order by effective_month desc limit 1;
 if not found then
   expected:=m;
   chosen:=m+(least(p_day,extract(day from (m+interval '1 month - 1 day'))::integer)-1);
   offset_month:=case when chosen>today then -1 else 0 end;
 end if;
 if p_effective_month<>expected then raise exception 'Periode sudah berubah. Muat ulang halaman.'; end if;
 insert into public.budget_income_rules(user_id,effective_month,income_day,month_offset) values(u,expected,p_day,offset_month)
 on conflict(user_id,effective_month) do update set income_day=excluded.income_day,month_offset=excluded.month_offset;
 if exists(select 1 from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id
 join public.budget_14day_rules r on r.user_id=i.user_id and r.category_id=i.category_id
 where i.user_id=u
 and public.budget_income_boundary(u,(b.month+interval '1 month')::date)>r.effective_from
 and public.budget_income_boundary(u,b.month)<least(coalesce(r.effective_until,'infinity'::date),coalesce(r.end_date+1,'infinity'::date))) then
 raise exception 'Perubahan tanggal bertumpang tindih dengan anggaran 14 hari. Sesuaikan kategori terkait terlebih dahulu.';
 end if;
end $$;
revoke execute on function public.set_budget_income_day(integer,date) from public,anon;
grant execute on function public.set_budget_income_day(integer,date) to authenticated;

-- Optional inclusive end date, independent of version history.
alter table public.budget_14day_rules add column end_date date;
alter table public.budget_14day_rules add constraint budget_14day_end_date_valid check (end_date is null or (end_date>=effective_from and end_date<date '2100-01-01'));
create or replace function public.guard_budget_14day_rule() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text||':'||new.category_id::text,0));
  if exists(select 1 from public.budget_14day_rules r where r.user_id=new.user_id and r.category_id=new.category_id and r.id<>new.id and (least(coalesce(r.effective_until,'infinity'::date),coalesce(r.end_date+1,'infinity'::date))>new.effective_from) and (r.effective_from<least(coalesce(new.effective_until,'infinity'::date),coalesce(new.end_date+1,'infinity'::date)))) then
    raise exception 'Kategori ini sudah memiliki periode 14 hari yang tumpang tindih.';
  end if;
  if exists(select 1 from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id where i.user_id=new.user_id and i.category_id=new.category_id and (b.month+interval '1 month')::date>new.effective_from and (b.month<least(coalesce(new.effective_until,'infinity'::date),coalesce(new.end_date+1,'infinity'::date)))) then
    raise exception 'Kategori ini masih memiliki anggaran bulanan pada periode terkait.';
  end if;
  return new;
end $$;
create or replace function public.guard_monthly_budget_cycle() returns trigger language plpgsql security invoker set search_path = '' as $$
declare m date;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text||':'||new.category_id::text,0));
  select b.month into m from public.budgets b where b.id=new.budget_id and b.user_id=new.user_id;
  if exists(select 1 from public.budget_14day_rules r where r.user_id=new.user_id and r.category_id=new.category_id and r.effective_from<(m+interval '1 month')::date and (least(coalesce(r.effective_until,'infinity'::date),coalesce(r.end_date+1,'infinity'::date))>m)) then
    raise exception 'Kategori sudah memiliki anggaran 14 hari pada bulan ini.';
  end if;
  return new;
end $$;
create function public.create_budget_14day_rule_v2(p_category_id uuid,p_anchor date,p_amount numeric,p_notes text default null,p_monthly_item_id uuid default null,p_end_date date default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare u uuid := auth.uid(); source_month date; source_category uuid; new_id uuid;
begin
  if u is null then raise exception 'Sesi berakhir.'; end if;
  if p_anchor is null or p_anchor<date '2000-01-01' or p_anchor>=date '2100-01-01' or p_amount is null or p_amount<=0 or p_amount>1000000000000 or p_amount<>round(p_amount,2) then raise exception 'Tanggal mulai atau nominal tidak valid.'; end if;
  if p_end_date is not null and (p_end_date<p_anchor or p_end_date>=date '2100-01-01') then raise exception 'Tanggal akhir tidak boleh sebelum tanggal mulai.'; end if;
  if not exists(select 1 from public.categories c where c.id=p_category_id and (c.user_id=u or c.user_id is null) and c.category_type='expense' and not c.is_archived) then raise exception 'Kategori tidak tersedia.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':'||p_category_id::text,0));
  -- Close expired rules without changing their actual end or transaction window.
  update public.budget_14day_rules r set effective_until=r.anchor_date+(((r.end_date-r.anchor_date)/14)+1)*14
   where r.user_id=u and r.category_id=p_category_id and r.effective_until is null
     and r.end_date<timezone('Asia/Jakarta',now())::date and r.end_date<p_anchor;
  if p_monthly_item_id is not null then
    select b.month,i.category_id into source_month,source_category from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id where i.id=p_monthly_item_id and i.user_id=u for update of i;
    if not found or source_category<>p_category_id then raise exception 'Gunakan kategori asal saat mengubah periode.'; end if;
    if source_month<date_trunc('month',timezone('Asia/Jakarta',now()))::date or p_anchor<source_month then raise exception 'Anggaran bulan yang sudah selesai tidak dapat dikonversi.'; end if;
    if p_anchor<(source_month+interval '1 month')::date then
      delete from public.budget_items where id=p_monthly_item_id and user_id=u;
    end if;
  end if;
  insert into public.budget_14day_rules(user_id,category_id,anchor_date,effective_from,planned_amount,notes,end_date)
    values(u,p_category_id,p_anchor,p_anchor,p_amount,nullif(btrim(p_notes),''),p_end_date) returning id into new_id;
  return new_id;
end $$;
create function public.revise_budget_14day_rule_v2(p_rule_id uuid,p_anchor date,p_amount numeric,p_notes text default null,p_stop boolean default false,p_end_date date default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare u uuid := auth.uid(); r public.budget_14day_rules%rowtype; today date := timezone('Asia/Jakarta',now())::date; boundary date; next_anchor date; next_from date;
begin
  if u is null then raise exception 'Sesi berakhir.'; end if;
  select * into r from public.budget_14day_rules where id=p_rule_id and user_id=u and effective_until is null;
  if not found then raise exception 'Aturan anggaran sudah berubah atau tidak tersedia.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':'||r.category_id::text,0));
  select * into r from public.budget_14day_rules where id=p_rule_id and user_id=u and effective_until is null for update;
  if not found then raise exception 'Aturan anggaran sudah berubah atau tidak tersedia.'; end if;
  if not p_stop and (p_anchor is null or p_anchor<date '2000-01-01' or p_anchor>=date '2100-01-01' or p_amount is null or p_amount<=0 or p_amount>1000000000000 or p_amount<>round(p_amount,2)) then raise exception 'Tanggal mulai atau nominal tidak valid.'; end if;
  if r.end_date is not null and r.end_date<today then raise exception 'Anggaran sudah berakhir.'; end if;
  if not p_stop and p_end_date is not null and (p_end_date<p_anchor or p_end_date>=date '2100-01-01') then raise exception 'Tanggal akhir tidak boleh sebelum tanggal mulai.'; end if;
  if not p_stop and p_end_date is not null and p_end_date<greatest(today,r.effective_from) then raise exception 'Tanggal akhir tidak boleh sebelum hari ini atau awal aturan.'; end if;
  if today<r.effective_from then
    if p_stop then delete from public.budget_14day_rules where id=r.id;
    else
      next_anchor := case when p_anchor=r.anchor_date then r.anchor_date else p_anchor end;
      next_from := case when p_anchor=r.anchor_date then r.effective_from else p_anchor end;
      if p_end_date is not null and p_end_date<next_from then raise exception 'Tanggal akhir tidak boleh sebelum awal aturan.'; end if;
      if next_from<today then raise exception 'Tanggal baru tidak boleh sebelum hari ini.'; end if;
      update public.budget_14day_rules set anchor_date=next_anchor,effective_from=next_from,planned_amount=p_amount,notes=nullif(btrim(p_notes),''),end_date=p_end_date where id=r.id;
    end if;
    return;
  end if;
  -- An end-date-only edit may shorten/extend the current cycle without changing the amount.
  if not p_stop and p_anchor=r.anchor_date and p_amount=r.planned_amount and nullif(btrim(p_notes),'') is not distinct from r.notes then
    update public.budget_14day_rules set end_date=p_end_date where id=r.id;
    return;
  end if;
  boundary := r.anchor_date+(((today-r.anchor_date)/14)+1)*14;
  if not p_stop and p_anchor<>r.anchor_date and p_anchor<boundary then raise exception 'Tanggal mulai baru minimal pada awal siklus berikutnya.'; end if;
  update public.budget_14day_rules set effective_until=boundary where id=r.id;
  if not p_stop then
    next_anchor := p_anchor;
    next_from := case when p_anchor=r.anchor_date then boundary else p_anchor end;
    if p_end_date is not null and p_end_date<next_from then raise exception 'Tanggal akhir harus mencapai siklus berikutnya jika nominal atau catatan berubah.'; end if;
    insert into public.budget_14day_rules(user_id,category_id,anchor_date,effective_from,planned_amount,notes,end_date)
      values(u,r.category_id,next_anchor,next_from,p_amount,nullif(btrim(p_notes),''),p_end_date);
  end if;
end $$;
revoke execute on function public.create_budget_14day_rule_v2(uuid,date,numeric,text,uuid,date) from public,anon;
revoke execute on function public.revise_budget_14day_rule_v2(uuid,date,numeric,text,boolean,date) from public,anon;
grant execute on function public.create_budget_14day_rule_v2(uuid,date,numeric,text,uuid,date) to authenticated;
grant execute on function public.revise_budget_14day_rule_v2(uuid,date,numeric,text,boolean,date) to authenticated;

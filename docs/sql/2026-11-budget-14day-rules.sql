-- 14-day rules are versioned independently of the calendar-month budget.
-- Only apply on staging until the UI, export and restore have passed acceptance.
create table public.budget_14day_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete restrict,
  anchor_date date not null,
  effective_from date not null,
  effective_until date,
  planned_amount numeric(18,2) not null check (planned_amount > 0 and planned_amount <= 1000000000000),
  notes text,
  created_at timestamptz not null default now(),
  constraint budget_14day_aligned_start check (anchor_date >= date '2000-01-01' and anchor_date < date '2100-01-01' and effective_from >= anchor_date and mod(effective_from-anchor_date,14)=0),
  constraint budget_14day_aligned_end check (effective_until is null or (effective_until > effective_from and mod(effective_until-anchor_date,14)=0)),
  unique(user_id,category_id,effective_from)
);
create unique index budget_14day_one_open on public.budget_14day_rules(user_id,category_id) where effective_until is null;
create index budget_14day_user_dates on public.budget_14day_rules(user_id,effective_from,effective_until);
alter table public.budget_14day_rules enable row level security;
revoke all on public.budget_14day_rules from anon, authenticated;
grant select,insert,update,delete on public.budget_14day_rules to authenticated, service_role;
create policy budget_14day_read on public.budget_14day_rules for select to authenticated using ((select auth.uid())=user_id);
create policy budget_14day_insert on public.budget_14day_rules for insert to authenticated with check ((select auth.uid())=user_id and exists(select 1 from public.categories c where c.id=category_id and (c.user_id is null or c.user_id=(select auth.uid())) and c.category_type='expense' and not c.is_archived));
create policy budget_14day_update on public.budget_14day_rules for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy budget_14day_delete on public.budget_14day_rules for delete to authenticated using ((select auth.uid())=user_id);

-- No concurrent overlap between versions for a user/category; the same lock is
-- also acquired by monthly budget writes, so a category cannot be double counted.
create function public.guard_budget_14day_rule() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text||':'||new.category_id::text,0));
  if exists(select 1 from public.budget_14day_rules r where r.user_id=new.user_id and r.category_id=new.category_id and r.id<>new.id and (r.effective_until is null or r.effective_until>new.effective_from) and (new.effective_until is null or r.effective_from<new.effective_until)) then
    raise exception 'Kategori ini sudah memiliki periode 14 hari yang tumpang tindih.';
  end if;
  if exists(select 1 from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id where i.user_id=new.user_id and i.category_id=new.category_id and (b.month+interval '1 month')::date>new.effective_from and (new.effective_until is null or b.month<new.effective_until)) then
    raise exception 'Kategori ini masih memiliki anggaran bulanan pada periode terkait.';
  end if;
  return new;
end $$;
create trigger guard_budget_14day_rule before insert or update on public.budget_14day_rules for each row execute function public.guard_budget_14day_rule();

create function public.guard_monthly_budget_cycle() returns trigger language plpgsql security invoker set search_path = '' as $$
declare m date;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text||':'||new.category_id::text,0));
  select b.month into m from public.budgets b where b.id=new.budget_id and b.user_id=new.user_id;
  if exists(select 1 from public.budget_14day_rules r where r.user_id=new.user_id and r.category_id=new.category_id and r.effective_from<(m+interval '1 month')::date and (r.effective_until is null or r.effective_until>m)) then
    raise exception 'Kategori sudah memiliki anggaran 14 hari pada bulan ini.';
  end if;
  return new;
end $$;
create trigger guard_monthly_budget_cycle before insert or update of category_id,budget_id,user_id on public.budget_items for each row execute function public.guard_monthly_budget_cycle();

create function public.create_budget_14day_rule(p_category_id uuid,p_anchor date,p_amount numeric,p_notes text default null,p_monthly_item_id uuid default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare u uuid := auth.uid(); source_month date; source_category uuid; new_id uuid;
begin
  if u is null then raise exception 'Sesi berakhir.'; end if;
  if p_anchor is null or p_anchor<date '2000-01-01' or p_anchor>=date '2100-01-01' or p_amount is null or p_amount<=0 or p_amount>1000000000000 or p_amount<>round(p_amount,2) then raise exception 'Tanggal mulai atau nominal tidak valid.'; end if;
  if not exists(select 1 from public.categories c where c.id=p_category_id and (c.user_id=u or c.user_id is null) and c.category_type='expense' and not c.is_archived) then raise exception 'Kategori tidak tersedia.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':'||p_category_id::text,0));
  if p_monthly_item_id is not null then
    select b.month,i.category_id into source_month,source_category from public.budget_items i join public.budgets b on b.id=i.budget_id and b.user_id=i.user_id where i.id=p_monthly_item_id and i.user_id=u for update of i;
    if not found or source_category<>p_category_id then raise exception 'Gunakan kategori asal saat mengubah periode.'; end if;
    if source_month<date_trunc('month',timezone('Asia/Jakarta',now()))::date or p_anchor<source_month then raise exception 'Anggaran bulan yang sudah selesai tidak dapat dikonversi.'; end if;
    if p_anchor<(source_month+interval '1 month')::date then
      delete from public.budget_items where id=p_monthly_item_id and user_id=u;
    end if;
  end if;
  insert into public.budget_14day_rules(user_id,category_id,anchor_date,effective_from,planned_amount,notes)
    values(u,p_category_id,p_anchor,p_anchor,p_amount,nullif(btrim(p_notes),'')) returning id into new_id;
  return new_id;
end $$;

-- Updates become effective next cycle, never retroactively alter closed cycles.
-- A future rule may be adjusted before it starts. Stopping preserves history.
create function public.revise_budget_14day_rule(p_rule_id uuid,p_anchor date,p_amount numeric,p_notes text default null,p_stop boolean default false)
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
  if today<r.effective_from then
    if p_stop then delete from public.budget_14day_rules where id=r.id;
    else
      next_anchor := case when p_anchor=r.anchor_date then r.anchor_date else p_anchor end;
      next_from := case when p_anchor=r.anchor_date then r.effective_from else p_anchor end;
      if next_from<today then raise exception 'Tanggal baru tidak boleh sebelum hari ini.'; end if;
      update public.budget_14day_rules set anchor_date=next_anchor,effective_from=next_from,planned_amount=p_amount,notes=nullif(btrim(p_notes),'') where id=r.id;
    end if;
    return;
  end if;
  boundary := r.anchor_date+(((today-r.anchor_date)/14)+1)*14;
  if not p_stop and p_anchor<>r.anchor_date and p_anchor<boundary then raise exception 'Tanggal mulai baru minimal pada awal siklus berikutnya.'; end if;
  update public.budget_14day_rules set effective_until=boundary where id=r.id;
  if not p_stop then
    next_anchor := p_anchor;
    next_from := case when p_anchor=r.anchor_date then boundary else p_anchor end;
    insert into public.budget_14day_rules(user_id,category_id,anchor_date,effective_from,planned_amount,notes)
      values(u,r.category_id,next_anchor,next_from,p_amount,nullif(btrim(p_notes),''));
  end if;
end $$;
revoke execute on function public.create_budget_14day_rule(uuid,date,numeric,text,uuid) from public,anon;
revoke execute on function public.revise_budget_14day_rule(uuid,date,numeric,text,boolean) from public,anon;
grant execute on function public.create_budget_14day_rule(uuid,date,numeric,text,uuid) to authenticated;
grant execute on function public.revise_budget_14day_rule(uuid,date,numeric,text,boolean) to authenticated;
revoke execute on function public.guard_budget_14day_rule() from public,anon;
revoke execute on function public.guard_monthly_budget_cycle() from public,anon;

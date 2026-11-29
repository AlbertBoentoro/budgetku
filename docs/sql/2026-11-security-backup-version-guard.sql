-- Preserve backup versions while allowing normal publication of latest.json.
-- Restrictive policies combine with existing ownership policies, in staging
-- and production alike; unrelated buckets are unaffected.
begin;
drop policy if exists "budgetku backup version update guard" on storage.objects;
create policy "budgetku backup version update guard"
on storage.objects as restrictive for update to authenticated, anon
using (bucket_id <> 'budgetku-backups' or name = (select auth.uid())::text || '/latest.json')
with check (bucket_id <> 'budgetku-backups' or name = (select auth.uid())::text || '/latest.json');
drop policy if exists "budgetku backup deletion guard" on storage.objects;
create policy "budgetku backup deletion guard"
on storage.objects as restrictive for delete to authenticated, anon
using (bucket_id <> 'budgetku-backups');
commit;

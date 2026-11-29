begin;
-- The application writes backup objects using its server-only credential.
-- Ordinary users retain existing owner-scoped SELECT, but cannot manufacture,
-- replace or remove backups through the Storage API.
drop policy if exists "budgetku server backup insert only" on storage.objects;
create policy "budgetku server backup insert only" on storage.objects as restrictive for insert to authenticated,anon
with check (bucket_id <> 'budgetku-backups');
drop policy if exists "budgetku server backup update only" on storage.objects;
create policy "budgetku server backup update only" on storage.objects as restrictive for update to authenticated,anon
using (bucket_id <> 'budgetku-backups') with check (bucket_id <> 'budgetku-backups');
-- The wrapper is invoker-only: the private helper checks the current subject,
-- verified factor and live session. No caller can supply another user's ID.
create or replace function public.security_session_allowed_v1()
returns boolean language sql stable security invoker set search_path=''
as $$ select budgetku_security.session_allowed() $$;
revoke all on function public.security_session_allowed_v1() from public,anon,authenticated;
grant execute on function public.security_session_allowed_v1() to authenticated;
commit;

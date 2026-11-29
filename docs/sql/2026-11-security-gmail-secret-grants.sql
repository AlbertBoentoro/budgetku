-- Apply only after the server-only Gmail path is deployed and tested.
begin;
revoke all privileges on table public.email_connection_secrets from public, anon, authenticated;
grant select, insert, update, delete on table public.email_connection_secrets to service_role;
-- Abort if inherited grants leave browser roles able to access ciphertext.
do $$
declare r text; p text;
begin
  foreach r in array array['anon','authenticated'] loop
    foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
      if has_table_privilege(r,'public.email_connection_secrets',p) then
        raise exception 'Unexpected Gmail credential grant for %', r;
      end if;
    end loop;
  end loop;
end $$;
commit;

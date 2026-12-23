#!/usr/bin/env bash
# Disposable CI only. Uses the roles created by recurring-fixture.sql.
set -euo pipefail
[[ "${PGHOST:-}" == localhost && "${PGDATABASE:-}" == postgres ]]
createdb budgetku_races
export PGDATABASE=budgetku_races
db() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
sed '/^CREATE ROLE /d' tests/sql/recurring-fixture.sql | db
db <<'SQL'
create table auth.users (id uuid primary key);
insert into auth.users select distinct user_id from accounts;
alter table accounts add unique(user_id,id);
alter table transactions drop constraint transactions_account_id_fkey,
  add foreign key(user_id,account_id) references accounts(user_id,id) on delete cascade;
alter table recurring_transactions add foreign key(user_id,account_id) references accounts(user_id,id) on delete cascade;
alter table accounts add foreign key(user_id) references auth.users(id) on delete cascade;
alter table transactions add foreign key(user_id) references auth.users(id) on delete cascade;
alter table recurring_transactions add foreign key(user_id) references auth.users(id) on delete cascade;
begin;
\i docs/sql/2026-12-ledger-delete-retry.sql
commit;
insert into accounts(id,user_id) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4','11111111-1111-4111-8111-111111111111');
SQL
owner=11111111-1111-4111-8111-111111111111
account=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4
auth="set role authenticated; set request.jwt.claim.sub='$owner';"
record="select public.create_manual_transaction_v1('d1111111-1111-4111-8111-111111111111',
 '{\"account_id\":\"$account\",\"category_id\":\"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1\",\"amount\":35677,\"transaction_type\":\"expense\",\"transaction_at\":\"2026-12-31\"}');"
# Signal only after the first transaction has acquired its FK lock.
db -c "begin; $auth $record set constraints all immediate; select pg_advisory_xact_lock(991193); select pg_sleep(2); commit;" &
first=$!
ready=f
for _ in {1..50}; do
  ready=$(db -c "select exists(select from pg_locks where locktype='advisory' and objid=991193 and granted)")
  [[ "$ready" == t ]] && break
  sleep 0.05
done
[[ "$ready" == t ]]
db -c "$auth $record" &
retry=$!
if db -c "$auth delete from accounts where id='$account'"; then
  echo 'Concurrent delete unexpectedly committed' >&2
  exit 1
fi
wait "$first"
wait "$retry"
[[ $(db -c "select count(*) from transactions where account_id='$account'") == 1 ]]
[[ $(db -c "select count(*) from ledger_requests.manual") == 1 ]]
# The seeded recurring account has no ledger rows. Its schedules alone must block deletion.
if db -c "$auth delete from accounts where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'"; then exit 1; fi
db -c "delete from auth.users where id='$owner'"
[[ $(db -c "select count(*) from ledger_requests.manual") == 0 ]]
echo 'Concurrent retry, account protection and user cleanup passed'

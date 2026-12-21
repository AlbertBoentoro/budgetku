alter table public.accounts
  add column credit_limit numeric(16,2),
  add column statement_day smallint,
  add column due_day smallint,
  drop constraint accounts_account_type_check,
  add constraint accounts_account_type_check check (account_type in ('cash','bank','ewallet','credit_card','paylater','savings','investment','other')),
  add constraint accounts_credit_settings_check check (
    (credit_limit is null and statement_day is null and due_day is null and account_type <> 'paylater')
    or (account_type in ('credit_card','paylater') and credit_limit is not null
        and credit_limit > 0 and credit_limit <= 1000000000000
        and (statement_day is null or statement_day between 1 and 31)
        and (due_day is null or due_day between 1 and 31))
  );

-- Existing cards can remain unconfigured. Do not infer a limit from historical balances.
create function public.check_new_credit_account_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.account_type in ('credit_card','paylater') and
     (new.credit_limit is null or new.initial_balance is distinct from 0) then
    raise exception 'New credit accounts require a limit and zero opening balance' using errcode='23514';
  end if;
  return new;
end $$;
create trigger check_new_credit_account_v1 before insert on public.accounts
for each row execute function public.check_new_credit_account_v1();

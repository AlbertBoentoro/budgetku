-- Apply after debt-ledger migration. Preserve existing audit trigger and access controls.
CREATE OR REPLACE FUNCTION public.capture_account_balance_adjustment_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_net numeric := 0;
BEGIN
  IF TG_OP <> 'UPDATE' OR TG_TABLE_SCHEMA <> 'public'
      OR TG_TABLE_NAME <> 'accounts'
      OR OLD.user_id IS DISTINCT FROM NEW.user_id
      OR OLD.id IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Invalid account adjustment audit invocation';
  END IF;

  IF OLD.initial_balance IS NOT DISTINCT FROM NEW.initial_balance THEN
    RETURN NEW;
  END IF;

  -- This matches computeTransactionEffects: income +, expense -,
  -- transfer from - and transfer to +. No adjustment is added to the ledger.
  SELECT COALESCE(SUM(CASE
    WHEN t.transaction_type IN ('income','debt','receivable_payment') AND t.account_id = NEW.id
      THEN t.amount
    WHEN t.transaction_type IN ('expense','receivable','debt_payment') AND t.account_id = NEW.id
      THEN -t.amount
    WHEN t.transaction_type = 'transfer' AND t.account_id = NEW.id
      THEN -t.amount
    WHEN t.transaction_type = 'transfer' AND t.destination_account_id = NEW.id
      THEN t.amount
    ELSE 0
  END), 0)
  INTO v_net
  FROM public.transactions t
  WHERE t.user_id = NEW.user_id
    AND (t.account_id = NEW.id OR t.destination_account_id = NEW.id);

  INSERT INTO public.account_balance_adjustments (
    user_id, account_id, account_name,
    opening_balance_before, opening_balance_after,
    balance_before, balance_after, delta
  ) VALUES (
    NEW.user_id, NEW.id, NEW.name,
    OLD.initial_balance, NEW.initial_balance,
    OLD.initial_balance + v_net, NEW.initial_balance + v_net,
    NEW.initial_balance - OLD.initial_balance
  );
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.capture_account_balance_adjustment_v1()
  FROM PUBLIC, anon, authenticated;

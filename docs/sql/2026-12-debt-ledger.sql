-- Debt ledger lifecycle. Review and exercise in disposable PostgreSQL/staging
-- before release. Existing income, expense and transfer rows stay unchanged.
BEGIN;
ALTER TABLE public.transactions
 ADD COLUMN IF NOT EXISTS debt_due_date date,
 ADD COLUMN IF NOT EXISTS debt_origin_id uuid;
ALTER TABLE public.transactions DROP CONSTRAINT transactions_transaction_type_check;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_transaction_type_check
 CHECK (transaction_type IN ('income','expense','transfer','debt','receivable','debt_payment','receivable_payment'));
ALTER TABLE public.transactions ADD CONSTRAINT transactions_debt_shape_check CHECK (
 (transaction_type IN ('income','expense','transfer') AND debt_due_date IS NULL AND debt_origin_id IS NULL)
 OR
 (transaction_type IN ('debt','receivable') AND debt_due_date IS NOT NULL
  AND debt_due_date >= (transaction_at AT TIME ZONE 'UTC')::date AND debt_origin_id IS NULL
  AND category_id IS NULL AND destination_account_id IS NULL AND source='manual' AND source_reference IS NULL
  AND currency='IDR' AND amount <= 1000000000000 AND amount=round(amount,2)
  AND merchant IS NOT NULL AND length(btrim(merchant)) BETWEEN 1 AND 200)
 OR
 (transaction_type IN ('debt_payment','receivable_payment') AND debt_due_date IS NULL
  AND debt_origin_id IS NOT NULL AND category_id IS NULL AND destination_account_id IS NULL
  AND source='manual' AND source_reference IS NULL AND currency='IDR'
  AND amount <= 1000000000000 AND amount=round(amount,2))
);
ALTER TABLE public.transactions ADD CONSTRAINT transactions_debt_owner_key UNIQUE(user_id,id);
ALTER TABLE public.transactions ADD CONSTRAINT transactions_debt_origin_fkey
 FOREIGN KEY(user_id,debt_origin_id) REFERENCES public.transactions(user_id,id)
 ON DELETE NO ACTION DEFERRABLE INITIALLY IMMEDIATE;
CREATE UNIQUE INDEX transactions_debt_one_payment_idx ON public.transactions(user_id,debt_origin_id)
 WHERE debt_origin_id IS NOT NULL;
CREATE INDEX transactions_debt_due_idx ON public.transactions(user_id,debt_due_date)
 WHERE transaction_type IN ('debt','receivable');

CREATE FUNCTION public.guard_debt_ledger_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE origin public.transactions%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF OLD.transaction_type IN ('debt','receivable','debt_payment','receivable_payment')
      OR NEW.transaction_type IN ('debt','receivable','debt_payment','receivable_payment') THEN
     IF OLD.transaction_type NOT IN ('debt','receivable')
        OR (to_jsonb(OLD)-'debt_due_date'-'updated_at') IS DISTINCT FROM (to_jsonb(NEW)-'debt_due_date'-'updated_at')
        OR EXISTS (SELECT 1 FROM public.transactions p WHERE p.user_id=OLD.user_id AND p.debt_origin_id=OLD.id)
     THEN RAISE EXCEPTION 'Debt ledger entries cannot be edited directly'; END IF;
   END IF;
   RETURN NEW;
 END IF;
 IF NEW.debt_origin_id IS NOT NULL THEN
   SELECT * INTO origin FROM public.transactions t
    WHERE t.user_id=NEW.user_id AND t.id=NEW.debt_origin_id FOR UPDATE;
   IF NOT FOUND OR origin.transaction_type NOT IN ('debt','receivable')
      OR NEW.transaction_type IS DISTINCT FROM origin.transaction_type||'_payment'
      OR NEW.amount IS DISTINCT FROM origin.amount
      OR NEW.transaction_at < origin.transaction_at
   THEN RAISE EXCEPTION 'Invalid linked debt settlement'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER budgetku_guard_debt_ledger BEFORE INSERT OR UPDATE ON public.transactions
 FOR EACH ROW EXECUTE FUNCTION public.guard_debt_ledger_v1();

CREATE FUNCTION public.create_debt_v1(p_id uuid,p_kind text,p_account uuid,p_amount numeric,
 p_date date,p_due date,p_counterparty text,p_description text) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE uid uuid := auth.uid(); existing public.transactions%ROWTYPE; today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
 IF uid IS NULL OR p_id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('debt','receivable')
  OR p_amount IS NULL OR p_amount<=0 OR p_amount>1000000000000 OR p_amount<>round(p_amount,2)
  OR p_date IS NULL OR p_date>today OR p_due IS NULL OR p_due<p_date
  OR p_counterparty IS NULL OR length(btrim(p_counterparty)) NOT BETWEEN 1 AND 200
  OR length(coalesce(p_description,''))>1000
 THEN RAISE EXCEPTION 'Invalid debt input' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.accounts a WHERE a.id=p_account AND a.user_id=uid AND NOT a.is_archived AND a.currency='IDR' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 INSERT INTO public.transactions(id,user_id,account_id,transaction_type,amount,transaction_at,debt_due_date,merchant,description,currency,source)
 VALUES(p_id,uid,p_account,p_kind,p_amount,p_date::timestamp AT TIME ZONE 'UTC',p_due,btrim(p_counterparty),nullif(btrim(p_description),''),'IDR','manual')
 ON CONFLICT(id) DO NOTHING;
 SELECT * INTO existing FROM public.transactions t WHERE t.user_id=uid AND t.id=p_id;
 IF NOT FOUND OR existing.transaction_type IS DISTINCT FROM p_kind
  OR existing.amount IS DISTINCT FROM p_amount OR existing.account_id IS DISTINCT FROM p_account
  OR existing.transaction_at IS DISTINCT FROM (p_date::timestamp AT TIME ZONE 'UTC')
  OR existing.debt_due_date IS DISTINCT FROM p_due
  OR existing.merchant IS DISTINCT FROM btrim(p_counterparty)
  OR existing.description IS DISTINCT FROM nullif(btrim(p_description),'')
 THEN RAISE EXCEPTION 'Conflicting debt request'; END IF;
 RETURN p_id;
END $$;

CREATE FUNCTION public.settle_debt_v1(p_origin uuid,p_account uuid,p_date date) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE uid uuid := auth.uid(); origin public.transactions%ROWTYPE; payment public.transactions%ROWTYPE; result_id uuid;
BEGIN
 IF uid IS NULL OR p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Invalid settlement date'; END IF;
 SELECT * INTO origin FROM public.transactions t WHERE t.user_id=uid AND t.id=p_origin
  AND t.transaction_type IN ('debt','receivable') FOR UPDATE;
 IF NOT FOUND OR p_date<(origin.transaction_at AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'Debt unavailable'; END IF;
 SELECT * INTO payment FROM public.transactions t WHERE t.user_id=uid AND t.debt_origin_id=p_origin;
 IF FOUND THEN
  IF payment.account_id IS DISTINCT FROM p_account OR payment.transaction_at IS DISTINCT FROM (p_date::timestamp AT TIME ZONE 'UTC')
  THEN RAISE EXCEPTION 'Debt already settled'; END IF;
  RETURN payment.id;
 END IF;
 PERFORM 1 FROM public.accounts a WHERE a.id=p_account AND a.user_id=uid AND NOT a.is_archived AND a.currency='IDR' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
 INSERT INTO public.transactions(user_id,account_id,transaction_type,amount,transaction_at,debt_origin_id,merchant,description,currency,source)
 VALUES(uid,p_account,origin.transaction_type||'_payment',origin.amount,p_date::timestamp AT TIME ZONE 'UTC',origin.id,origin.merchant,'Pelunasan','IDR','manual')
 RETURNING id INTO result_id;
 RETURN result_id;
END $$;

CREATE FUNCTION public.reschedule_debt_v1(p_origin uuid,p_due date) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE uid uuid := auth.uid(); origin public.transactions%ROWTYPE;
BEGIN
 IF uid IS NULL OR p_due IS NULL OR p_due<=(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'Choose a future due date'; END IF;
 SELECT * INTO origin FROM public.transactions t WHERE t.user_id=uid AND t.id=p_origin
  AND t.transaction_type IN ('debt','receivable') FOR UPDATE;
 IF NOT FOUND OR p_due<(origin.transaction_at AT TIME ZONE 'UTC')::date
  OR EXISTS(SELECT 1 FROM public.transactions t WHERE t.user_id=uid AND t.debt_origin_id=p_origin)
 THEN RAISE EXCEPTION 'Debt unavailable or already settled'; END IF;
 UPDATE public.transactions SET debt_due_date=p_due WHERE user_id=uid AND id=p_origin;
 RETURN p_origin;
END $$;
REVOKE ALL ON FUNCTION public.guard_debt_ledger_v1() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_debt_v1(uuid,text,uuid,numeric,date,date,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.settle_debt_v1(uuid,uuid,date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reschedule_debt_v1(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_debt_v1(uuid,text,uuid,numeric,date,date,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.settle_debt_v1(uuid,uuid,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_debt_v1(uuid,date) TO authenticated;
COMMIT;

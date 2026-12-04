-- Atomically accept a Gmail draft and link its ledger entry.
-- SECURITY INVOKER: existing RLS applies; no caller-supplied user identity.
CREATE OR REPLACE FUNCTION public.accept_gmail_import_atomic(
 p_import_id uuid, p_type text, p_amount numeric, p_account_id uuid,
 p_destination_account_id uuid, p_category_id uuid, p_date date,
 p_description text, p_merchant text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
 u uuid := auth.uid();
 draft public.email_imports%ROWTYPE;
 tx uuid;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Unauthenticated' USING ERRCODE='42501'; END IF;
 SELECT * INTO draft FROM public.email_imports
 WHERE id=p_import_id AND user_id=u FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Draft not available' USING ERRCODE='42501'; END IF;
 IF draft.status='imported' AND draft.transaction_id IS NOT NULL THEN
   SELECT id INTO tx FROM public.transactions WHERE id=draft.transaction_id AND user_id=u
     AND source='email' AND source_reference=draft.gmail_message_id;
   IF FOUND THEN RETURN tx; END IF;
 END IF;
 IF draft.status IS DISTINCT FROM 'pending' OR draft.transaction_id IS NOT NULL THEN
   RAISE EXCEPTION 'Draft already processed' USING ERRCODE='P0001';
 END IF;
 -- Recover legacy partially linked imports without recording twice.
 SELECT id INTO tx FROM public.transactions WHERE user_id=u AND source='email'
   AND source_reference=draft.gmail_message_id;
 IF tx IS NULL THEN
   IF p_type IS NULL OR p_type NOT IN ('income','expense','transfer')
      OR p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity')
      OR p_amount<=0 OR p_amount>1000000000000 OR p_amount<>round(p_amount,2)
      OR p_date IS NULL THEN RAISE EXCEPTION 'Invalid transaction' USING ERRCODE='22023'; END IF;
   PERFORM 1 FROM public.accounts WHERE id=p_account_id AND user_id=u AND NOT is_archived FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Account not available' USING ERRCODE='42501'; END IF;
   IF p_type='transfer' THEN
     IF p_destination_account_id IS NULL OR p_destination_account_id=p_account_id OR p_category_id IS NOT NULL
       THEN RAISE EXCEPTION 'Invalid transfer' USING ERRCODE='22023'; END IF;
     PERFORM 1 FROM public.accounts WHERE id=p_destination_account_id AND user_id=u AND NOT is_archived FOR SHARE;
     IF NOT FOUND THEN RAISE EXCEPTION 'Destination not available' USING ERRCODE='42501'; END IF;
   ELSE
     IF p_destination_account_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid destination' USING ERRCODE='22023'; END IF;
     PERFORM 1 FROM public.categories WHERE id=p_category_id AND (user_id=u OR user_id IS NULL)
       AND NOT is_archived AND category_type=p_type;
     IF NOT FOUND THEN RAISE EXCEPTION 'Category not available' USING ERRCODE='42501'; END IF;
   END IF;
   INSERT INTO public.transactions(user_id,account_id,destination_account_id,category_id,
     transaction_type,amount,currency,transaction_at,description,merchant,source,source_reference)
   VALUES(u,p_account_id,p_destination_account_id,p_category_id,p_type,p_amount,'IDR',
     p_date::timestamp AT TIME ZONE 'UTC',p_description,p_merchant,'email',draft.gmail_message_id)
   ON CONFLICT(user_id,source,source_reference) WHERE source_reference IS NOT NULL DO NOTHING
   RETURNING id INTO tx;
   IF tx IS NULL THEN
     SELECT id INTO tx FROM public.transactions WHERE user_id=u AND source='email'
       AND source_reference=draft.gmail_message_id;
   END IF;
 END IF;
 IF tx IS NULL THEN RAISE EXCEPTION 'Transaction not available'; END IF;
 UPDATE public.email_imports SET transaction_id=tx,status='imported',processed_at=now()
 WHERE id=p_import_id AND user_id=u AND status='pending' AND transaction_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Draft link failed'; END IF;
 RETURN tx;
END $fn$;
REVOKE ALL ON FUNCTION public.accept_gmail_import_atomic(uuid,text,numeric,uuid,uuid,uuid,date,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_gmail_import_atomic(uuid,text,numeric,uuid,uuid,uuid,date,text,text) TO authenticated;

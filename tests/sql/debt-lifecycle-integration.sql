-- Synthetic test only; run after disposable recurring fixture and debt migration.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Jakarta')::date; d uuid := 'd1111111-1111-4111-8111-111111111111'; a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'; paid uuid; again uuid;
BEGIN
 IF public.create_debt_v1(d,'debt',a,200000.41,today-3,today,'Synthetic lender',null)<>d THEN RAISE EXCEPTION 'Opening failed'; END IF;
 IF public.create_debt_v1(d,'debt',a,200000.41,today-3,today,'Synthetic lender',null)<>d THEN RAISE EXCEPTION 'Opening retry failed'; END IF;
 PERFORM public.reschedule_debt_v1(d,today+7);
 IF (SELECT debt_due_date FROM public.transactions WHERE id=d)<>today+7 THEN RAISE EXCEPTION 'Reschedule failed'; END IF;
 paid:=public.settle_debt_v1(d,a,today); again:=public.settle_debt_v1(d,a,today);
 IF paid<>again OR (SELECT count(*) FROM public.transactions WHERE debt_origin_id=d)<>1 THEN RAISE EXCEPTION 'Duplicate settlement'; END IF;
 IF (SELECT transaction_type FROM public.transactions WHERE id=paid)<>'debt_payment' THEN RAISE EXCEPTION 'Wrong type'; END IF;
 IF (SELECT amount FROM public.transactions WHERE id=paid)<>200000.41 THEN RAISE EXCEPTION 'Wrong amount'; END IF;
 BEGIN PERFORM public.reschedule_debt_v1(d,today+9); RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='UNEXPECTED_SUCCESS' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 BEGIN PERFORM public.settle_debt_v1(d,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',today); RAISE EXCEPTION 'UNEXPECTED_SUCCESS'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='UNEXPECTED_SUCCESS' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE id=d) THEN RAISE EXCEPTION 'RLS failed'; END IF;
END $$;
ROLLBACK;

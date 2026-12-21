-- Run only with the disposable fixtures in financial-integrity CI.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
INSERT INTO public.email_imports(id,user_id,gmail_message_id,status) VALUES
('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1','11111111-1111-4111-8111-111111111111','atomic-email-1','pending'),
('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2','11111111-1111-4111-8111-111111111111','atomic-email-2','pending'),
('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee3','11111111-1111-4111-8111-111111111111','atomic-email-3','pending');
DO $test$
DECLARE first_id uuid; second_id uuid;
BEGIN
 first_id:=public.accept_gmail_import_atomic('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1','expense',123.41,
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',null,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','2026-12-04',null,null);
 second_id:=public.accept_gmail_import_atomic('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1','expense',123.41,
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',null,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','2026-12-04',null,null);
 IF first_id IS NULL OR first_id IS DISTINCT FROM second_id OR
 (SELECT count(*) FROM public.transactions WHERE source_reference='atomic-email-1')<>1 OR
 NOT EXISTS(SELECT 1 FROM public.email_imports WHERE id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1' AND status='imported' AND transaction_id=first_id)
 THEN RAISE EXCEPTION 'Atomic import or retry failed'; END IF;
 BEGIN
  PERFORM public.accept_gmail_import_atomic('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2','expense',123.41,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',null,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','2026-12-04',null,'fail-test');
  RAISE EXCEPTION 'Expected synthetic failure' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE source_reference='atomic-email-2') OR
 NOT EXISTS(SELECT 1 FROM public.email_imports WHERE id='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2' AND status='pending' AND transaction_id IS NULL)
 THEN RAISE EXCEPTION 'Failure did not roll back'; END IF;
 BEGIN
  PERFORM public.accept_gmail_import_atomic('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee3','transfer',123.41,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',null,'2026-12-04',null,null);
  RAISE EXCEPTION 'Cross-user destination accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $test$
BEGIN
 BEGIN
  PERFORM public.accept_gmail_import_atomic('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee3','expense',123.41,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',null,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1','2026-12-04',null,null);
  RAISE EXCEPTION 'Cross-user draft accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
SELECT 'PASS: Gmail atomic import, retry, rollback and cross-user checks' AS result;

-- Read-only aggregate reconciliation. Never export user IDs or money amounts.
-- Run with a trusted operator, not from a browser or a public endpoint.
SELECT
  (SELECT count(*) FROM public.transactions t LEFT JOIN public.accounts a ON a.id=t.account_id AND a.user_id=t.user_id WHERE a.id IS NULL) AS invalid_source_accounts,
  (SELECT count(*) FROM public.transactions t LEFT JOIN public.accounts a ON a.id=t.destination_account_id AND a.user_id=t.user_id WHERE t.transaction_type='transfer' AND (a.id IS NULL OR t.account_id=t.destination_account_id)) AS invalid_transfer_destinations,
  (SELECT count(*) FROM public.transactions WHERE amount<=0 OR amount::text IN ('NaN','Infinity','-Infinity')) AS invalid_amounts,
  (SELECT count(*) FROM (SELECT user_id,source,source_reference FROM public.transactions WHERE source_reference IS NOT NULL GROUP BY user_id,source,source_reference HAVING count(*)>1) d) AS duplicate_references,
  (SELECT count(*) FROM public.email_imports e LEFT JOIN public.transactions t ON t.id=e.transaction_id AND t.user_id=e.user_id WHERE e.status='imported' AND (t.id IS NULL OR t.source IS DISTINCT FROM 'email' OR t.source_reference IS DISTINCT FROM e.gmail_message_id)) AS imported_without_matching_ledger;

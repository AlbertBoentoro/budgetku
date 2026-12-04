import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTransactionInsertPayload, buildTransactionUpdatePayload } from "../lib/transactions/payload.ts";
const input={transaction_type:"expense",amount:123.41,account_id:"a",category_id:"b",transaction_at:"2026-12-04"};
test("manual retries use the same reference but deliberate new entries use a new key",()=>{
 const a={...input,idempotency_key:"11111111-1111-4111-8111-111111111111"};
 const b={...input,idempotency_key:"22222222-2222-4222-8222-222222222222"};
 assert.equal(buildTransactionInsertPayload("u",a).source_reference,buildTransactionInsertPayload("u",a).source_reference);
 assert.notEqual(buildTransactionInsertPayload("u",a).source_reference,buildTransactionInsertPayload("u",b).source_reference);
 assert.equal(buildTransactionInsertPayload("u",a).source_reference,"manual-request:"+a.idempotency_key);
 assert.equal(Object.hasOwn(buildTransactionUpdatePayload(a),"source_reference"),false);
});

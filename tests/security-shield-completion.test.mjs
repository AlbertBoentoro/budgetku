import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {createR2Storage} from "../lib/settings/offsite-r2.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("MFA requires verified factor assurance at database and application boundaries",()=>{
 const s=read("docs/sql/2026-11-security-shield-completion.sql");
 assert.match(s,/auth\.mfa_factors/);assert.match(s,/auth\.sessions/);assert.match(s,/as restrictive for all to authenticated/i);assert.match(s,/set search_path = ''/);
 assert.match(read("lib/supabase/proxy.ts"),/getAuthenticatorAssuranceLevel/);
 assert.match(read("app/api/transactions/recovery/apply/route.ts"),/hasRecentRestoreAssurance/);
});
test("SOC requires configured allowlist and AAL2",()=>{
 const s=read("app/(app)/security-operations/page.tsx");assert.match(s,/SECURITY_ADMIN_USER_IDS/);assert.match(s,/aal!=="aal2"/);assert.ok(s.indexOf("notFound();")<s.indexOf('rpc("security_metrics_v1")'));
});
test("R2 adapter uses conditional signed PUT and rejects malformed object keys",async()=>{
 let call;const storage=createR2Storage({accountId:"a".repeat(32),bucket:"private-vault",accessKeyId:"synthetic",secretAccessKey:"synthetic",now:()=>new Date("2026-11-29T00:00:00Z"),fetcher:async(url,opts)=>{call={url,opts};return new Response("{}",{status:200});}});
 const key="budgetku/11111111-1111-4111-8111-111111111111/snapshots/example.json.enc";
 await storage.putImmutableObject(key,"{}");assert.equal(call.opts.headers["if-none-match"],"*");assert.match(call.opts.headers.authorization,/AWS4-HMAC-SHA256/);assert.equal(call.opts.redirect,"error");await assert.rejects(storage.putImmutableObject("../secret","{}"));
});

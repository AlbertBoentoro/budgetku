import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("backup writes are server-only and independently owner checked",()=>{
 const s=read("lib/security/backup-writer.ts");
 assert.match(s,/auth\.getUser\(\)/);assert.match(s,/user\.id!==userId/);assert.match(s,/hasRequiredAssurance/);assert.ok(s.indexOf("throw new Error")<s.indexOf("return storeVerifiedBackup(createAdminClient()"));
 for(const p of ["app/api/settings/backup/route.ts","app/api/settings/restore/smart/apply/route.ts","app/api/transactions/recovery/apply/route.ts"])assert.match(read(p),/storeVerifiedBackupForUser\(supabase,/);
 const sql=read("docs/sql/2026-11-security-server-backup-write.sql");assert.match(sql,/as restrictive for insert to authenticated,anon/i);assert.match(sql,/as restrictive for update to authenticated,anon/i);
});
test("restore freshness checks server-issued TOTP timestamps",()=>{
 const s=read("lib/security/assurance.ts");assert.match(s,/security_session_allowed_v1/);assert.match(s,/method\.method==="totp"/);assert.match(s,/now-method\.timestamp<=600/);
});

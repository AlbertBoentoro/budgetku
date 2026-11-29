import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("manual security rate limits run only after authenticated identity", () => {
  for (const [path, action] of [
    ["app/api/settings/backup/route.ts","manual_backup"],
    ["app/(app)/settings/gmail/actions.ts","gmail_sync"],
    ["app/api/settings/restore/smart/apply/route.ts","restore"],
    ["app/api/transactions/recovery/apply/route.ts","restore"],
  ]) {
    const s = read(path);
    assert.ok(s.indexOf("auth.getUser()") < s.indexOf('consumeSecurityRequest(user.id, "'+action+'")'));
    assert.match(s, /limit !== "allowed"/);
  }
});
test("rate counter remains server-only and atomic", () => {
  const s = read("docs/sql/2026-11-security-request-limits.sql");
  assert.match(s, /on conflict \(user_id, action\) do update/i);
  assert.match(s, /security invoker/i);
  assert.match(s, /revoke all on function .* from public, anon, authenticated/i);
  assert.match(s, /grant execute on function .* to service_role/i);
});
test("cron jobs do not consume browser rate limits", () => {
  for (const path of ["app/api/cron/backup/route.ts","app/api/cron/settings/route.ts"]) assert.doesNotMatch(read(path), /consumeSecurityRequest/);
});

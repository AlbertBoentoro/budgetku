import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("Gmail credential elevation verifies identity and RLS connection ownership first", () => {
  const s = source("lib/gmail/secret-client.ts");
  assert.match(s, /auth\.getUser\(\)/);
  assert.match(s, /user\.id !== userId/);
  assert.match(s, /\.eq\("id", connectionId\)/);
  assert.match(s, /\.eq\("user_id", user\.id\)/);
  assert.ok(s.indexOf("if (connectionError || !connection)") < s.indexOf("return createAdminClient()"));
});
test("Gmail credential paths use dedicated server client, not the session client", () => {
  for (const path of ["lib/gmail/client.ts", "app/(app)/settings/gmail/actions.ts", "app/api/gmail/callback/route.ts"]) {
    const s = source(path);
    assert.match(s, /getGmailSecretClient\(supabase,/);
    assert.doesNotMatch(s, /await supabase\s*\.from\("email_connection_secrets"\)/);
    assert.match(s, /await secretClient\s*\.from\("email_connection_secrets"\)/);
  }
});
test("credential grant migration denies browser roles and retains server access", () => {
  const s = source("docs/sql/2026-11-security-gmail-secret-grants.sql");
  assert.match(s, /revoke all privileges on table public.email_connection_secrets from public, anon, authenticated/i);
  assert.match(s, /grant select, insert, update, delete on table public.email_connection_secrets to service_role/i);
  assert.match(s, /has_table_privilege/);
});

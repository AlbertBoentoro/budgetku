import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { isStagingEmailLoginAllowed, isStagingAutoLoginAllowed, isPreviewMisconfigured } from "../lib/auth/staging-email-login.ts";

const stage = "https://omnzuolrlwczvnxrvenw.supabase.co";
const prod = "https://zvmqrrttdrqkyrdzyxlf.supabase.co";
const keys = ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
function withEnv(env, callback) {
  const old = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    callback();
  } finally {
    for (const key of keys) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
}
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("staging and local dev with exact staging URL expose the old email/password flow", () => {
  for (const environment of ["preview", "development", undefined]) {
    withEnv({ VERCEL_ENV: environment, NEXT_PUBLIC_SUPABASE_URL: stage }, () => {
      assert.equal(isStagingEmailLoginAllowed(), true);
    });
  }
});

test("production, near-match URL and production URL never expose testing password login", () => {
  for (const environment of ["production", "preview", "development", undefined]) {
    withEnv({ VERCEL_ENV: environment, NEXT_PUBLIC_SUPABASE_URL: prod }, () => {
      assert.equal(isStagingEmailLoginAllowed(), false);
    });
  }
  withEnv({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: stage }, () => {
    assert.equal(isStagingEmailLoginAllowed(), false);
  });
  withEnv({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: stage + "/" }, () => {
    assert.equal(isStagingEmailLoginAllowed(), false);
  });
});

test("login page no longer uses Smart Restore to decide whether email/password is available", () => {
  const page = source("app/auth/login/page.tsx");
  assert.match(page, /isStagingEmailLoginAllowed\(\)/);
  assert.doesNotMatch(page, /isStagingSmartRestoreAllowed/);
  const login = source("components/login-form.tsx");
  assert.match(login, /!testingEnabled \? \(/);
  assert.match(login, /testingEnabled \? \(/);
  assert.match(login, /signInWithPassword/);
  assert.match(login, /signUp/);
  assert.match(login, /Masuk ke Testing/);
  assert.match(login, /Daftar Akun Testing/);
  assert.match(login, /Lanjutkan dengan Google/);
  assert.match(login, /testingEnabled\s*\? "Masuk dengan email dan password akun testing\."/);
});

test("durable policy is recorded for subsequent agents and release checks", () => {
  const doc = source("docs/testing-login-contract.md");
  const agents = source("AGENTS.md");
  assert.match(doc, /email \+ password/);
  assert.match(doc, /Google OAuth/);
  assert.match(doc, /omnzuolrlwczvnxrvenw/);
  assert.match(doc, /Smart Restore/);
  assert.match(agents, /docs\/testing-login-contract\.md/);
});

test("automatic guest entry is preview only with the exact staging URL and configured key",()=>{
 for(const environment of ["preview","production","development",undefined]){
  for(const url of [stage,prod,undefined,stage+"/"]){
   withEnv({VERCEL_ENV:environment,NEXT_PUBLIC_SUPABASE_URL:url,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"dummy-test-key"},()=>{
    assert.equal(isStagingAutoLoginAllowed(),environment==="preview"&&url===stage);
    assert.equal(isPreviewMisconfigured(),environment==="preview"&&url!==stage);
   });
  }
 }
 withEnv({VERCEL_ENV:"preview",NEXT_PUBLIC_SUPABASE_URL:stage},()=>assert.equal(isPreviewMisconfigured(),true));
});
test("preview guest entry is automatic and does not authorize a shared user or production",()=>{
 const page=source("app/auth/login/page.tsx");
 const entry=source("components/auth/testing-guest-entry.tsx");
 const route=source("app/auth/testing/session/route.ts");
 const seed=source("lib/testing/seed-testing-guest.ts");
 const quota=source("docs/sql/staging-only-guest-quota.sql");
 assert.match(page,/isStagingAutoLoginAllowed\(\) \? <TestingGuestEntry/);
 assert.match(entry,/useEffect/);
 assert.match(entry,/window\.location\.replace\("\/dashboard"\)/);
 assert.doesNotMatch(entry,/type="(?:email|password)"/);
 assert.match(route,/if\(!isStagingAutoLoginAllowed\(\)\)/);
 assert.match(route,/reserve_testing_guest_slot/);
 assert.match(route,/randomUUID\(\)/);
 assert.match(route,/randomBytes\(32\)/);
 assert.match(route,/admin\.auth\.admin\.createUser/);
 assert.match(route,/supabase\.auth\.signInWithPassword/);
 assert.match(seed,/user_id:userId/);
 assert.match(quota,/revoke execute on function public\.reserve_testing_guest_slot\(\) from public,anon,authenticated/);
 assert.match(source("proxy.ts"),/if\(isPreviewMisconfigured\(\)\)/);
});

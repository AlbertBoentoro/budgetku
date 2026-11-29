import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isSameOriginWrite, safeNotificationUrl } from "../lib/security/request-guard.ts";

const origin = "https://budgetku.example";
const req = (headers) => new Request(origin + "/api/settings/backup", { method: "POST", headers });
test("backup writes accept same-origin browser requests only", () => {
  assert.equal(isSameOriginWrite(req({ origin, "sec-fetch-site": "same-origin" })), true);
  assert.equal(isSameOriginWrite(req({ origin: "https://other.example", "sec-fetch-site": "cross-site" })), false);
  assert.equal(isSameOriginWrite(req({ origin, "sec-fetch-site": "same-site" })), false);
  assert.equal(isSameOriginWrite(req({})), false);
  assert.equal(isSameOriginWrite(req({ origin: "null" })), false);
});
test("notification destinations remain on app origin", () => {
  assert.equal(safeNotificationUrl("/transactions/new", origin), origin + "/transactions/new");
  for (const path of ["//other.example", "/\\other.example", "https://other.example", null]) {
    assert.equal(safeNotificationUrl(path, origin), origin + "/transactions");
  }
});
test("service worker verifies resolved navigation origin", () => {
  const src = readFileSync(new URL("../public/service-worker.js", import.meta.url), "utf8");
  assert.match(src, /candidate\.origin === self\.location\.origin/);
});

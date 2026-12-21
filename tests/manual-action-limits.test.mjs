import { test } from "node:test";
import assert from "node:assert/strict";
import { retryLabel } from "../lib/retry-clock.ts";
import { checkLimit, limitResponse } from "../lib/action-limit.ts";

const client = (data, error = null) => ({
  rpc: async (fn, args) => {
    assert.equal(fn, "consume_action_limit_v1");
    assert.deepEqual(args, { p_action: "restore" });
    return { data, error };
  },
});

test("admit only explicit zero and return server retry time", async () => {
  assert.equal(await checkLimit(client(0), "restore"), null);
  const response = await limitResponse(client(42), "restore");
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "42");
  assert.match((await response.json()).error, /42 detik/);
});

test("fail closed if quota service fails", async () => {
  for (const db of [client(null), client(-1), client(901), client(0, {}), client("0"),
    { rpc: async () => { throw new Error("offline"); } }]) {
    const response = await limitResponse(db, "restore");
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), null);
  }
});

test("clock rolls over, counts down and clears", () => {
  for (const [seconds, expected] of [[900,"15:00"],[300,"05:00"],[60,"01:00"],[59,"00:59"],[1,"00:01"]]) {
    assert.equal(retryLabel(seconds), "Coba lagi dalam " + expected);
  }
  for (const invalid of [0,-1,NaN,901]) assert.equal(retryLabel(invalid), "");
});

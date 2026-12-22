import test from "node:test";
import assert from "node:assert/strict";
import { splitAmounts, splitRows } from "../lib/transactions/split-bill.ts";
import { computeTransactionEffects } from "../lib/account-balance-math.ts";

const expense = { account_id: "PayLater", transaction_type: "expense", amount: 40000,
  transaction_at: "2026-12-22", category_id: "Transport", merchant: "GoCar" };
const equal = { mode: "equal", people: [{ name: "Budi" }] };
const rowsFor = bill => splitRows("guest", expense, bill, "2026-12-23", "request");

test("GoCar charges full limit and only personal expense hits budget", () => {
  const rows = rowsFor(equal);
  assert.deepEqual(rows.map(r => [r.transaction_type, r.amount, r.category_id, r.merchant]),
    [["expense", 20000, "Transport", "GoCar"], ["receivable", 20000, null, "Budi"]]);
  assert.equal(rows[0].id, rowsFor(equal)[0].id);
  assert.equal(rows[1].debt_due_date, "2026-12-23");
  assert.equal(computeTransactionEffects(rows).get("PayLater"), -40000);
  rows.push({ transaction_type: "receivable_payment", account_id: "BCA", amount: 20000 });
  assert.deepEqual([...computeTransactionEffects(rows)], [["PayLater", -40000], ["BCA", 20000]]);
  assert.equal(rows.filter(r => ["income", "expense"].includes(r.transaction_type)).length, 1);
});

test("manual leaves exact personal remainder, one receivable per participant", () => {
  const rows = rowsFor({ mode: "manual", people: [{name:"A",amount:5000.41},{name:"B",amount:15000}] });
  assert.deepEqual(rows.map(r => r.amount), [19999.59,5000.41,15000]);
  assert.equal(new Set(rows.map(r => r.id)).size, 3);
});

test("equal conserves whole rupiah and sen", () => {
  const bill = { mode:"equal", people:[{name:"A"},{name:"B"}] };
  assert.deepEqual(splitAmounts(40000,bill), [13334,13333,13333]);
  assert.deepEqual(splitAmounts(100.01,bill), [33.34,33.34,33.33]);
  assert.equal(splitAmounts(0.02,bill), null);
});

test("reject invalid splits", () => {
  for (const amount of [0,-1,NaN,1.001,40000,50000]) {
    assert.equal(rowsFor({mode:"manual",people:[{name:"A",amount}]}), null);
  }
  for (const people of [[], [null], [{name:" "}], [{name:"A"},{name:" a "}]]) {
    assert.equal(rowsFor({ mode:"equal",people }), null);
  }
  assert.equal(rowsFor({ ...equal, mode:"unknown" }), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { manualBalance, splitAmounts, splitRows } from "../lib/transactions/split-bill.ts";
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
  for (const amount of [0,-1,NaN,1.001,40000.01,50000]) {
    assert.equal(rowsFor({mode:"manual",people:[{name:"A",amount}]}), null);
  }
  for (const people of [[], [null], [{name:" "}], [{name:"A"},{name:" a "}]]) {
    assert.equal(rowsFor({ mode:"equal",people }), null);
  }
  assert.equal(rowsFor({ ...equal, mode:"unknown" }), null);
});

const manual = (...amounts) => ({
  mode: "manual",
  people: amounts.map((amount, index) => ({ name: "Teman " + (index + 2), amount })),
});

test("payer is participant 1 and only the remainder is budgeted", () => {
  const rows = splitRows("guest", {...expense, amount:35677}, manual(20000), "2026-12-24", "id");
  assert.deepEqual(rows.map(r => [r.transaction_type,r.amount]), [["expense",15677],["receivable",20000]]);
  assert.deepEqual(manualBalance(35677,manual(20000,0)), {personal:15677,limits:[35677,15677]});
});

test("manual limits account for all other participants, cents and a lower total", () => {
  assert.deepEqual(manualBalance(35677.41,manual(20000,5000.21,0)),
    {personal:10677.20,limits:[30677.20,15677.41,10677.20]});
  assert.deepEqual(manualBalance(10000,manual(20000,5000)), {personal:-15000,limits:[5000,0]});
  assert.equal(splitAmounts(35677, manual(20000,15677.01)), null);
  assert.equal(splitAmounts(35677, manual(20000,15677,0.01)), null);
  assert.equal(splitAmounts(35677, manual(20000,0)), null);
});

test("full advance creates only receivables with a stable first ID", () => {
  for (const bill of [manual(35677), manual(20000,15677), manual(20000.41,15676.59)]) {
    const rows = splitRows("guest", {...expense, amount:35677}, bill, "2026-12-24", "request");
    assert.equal(rows.length, bill.people.length);
    assert.equal(rows[0].id, "request");
    assert.equal(new Set(rows.map(r=>r.id)).size, rows.length);
    assert(rows.every(r => r.transaction_type === "receivable" && r.category_id === null && r.amount > 0));
    assert.equal(computeTransactionEffects(rows).get("PayLater"), -35677);
  }
});

import { paymentProgress } from "../lib/transactions/split-payments.ts";

test("partial payments conserve cents and stop at the original share",()=>{
  const first={amount:8000.41,transaction_at:"2026-12-22"};
  const second={amount:11999.59,transaction_at:"2026-12-23"};
  assert.deepEqual(paymentProgress(20000,[first]),{remaining:11999.59,paid:8000.41,settled:false,paymentDate:"2026-12-22"});
  assert.deepEqual(paymentProgress(20000,[second,first]),{remaining:0,paid:20000,settled:true,paymentDate:"2026-12-23"});
  assert.throws(()=>paymentProgress(20000,[first,second,first]));
});

test("individual dates override the common estimate only on that participant",()=>{
  const bill=manual(15000,10000);
  bill.people[1].due="2027-01-02";
  assert.deepEqual(rowsFor(bill).map(row=>row.debt_due_date),[null,"2026-12-23","2027-01-02"]);
});

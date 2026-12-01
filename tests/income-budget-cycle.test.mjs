import test from "node:test";
import assert from "node:assert/strict";
import { incomeBudgetWindow, incomeBudgetMonthAt, incomeDateInMonth, incomeBudgetRemainingDays, isIncomeDay } from "../lib/budget-cycle.ts";

test("income day 6 crosses month and year, end exclusive at midnight WIB", () => {
  const nov = incomeBudgetWindow("2026-11", 6);
  const dec = incomeBudgetWindow("2026-12", 6);
  assert.deepEqual([nov.start, nov.end], ["2026-11-06", "2026-12-06"]);
  assert.deepEqual([dec.start, dec.end], ["2026-12-06", "2027-01-06"]);
  assert.equal(nov.endISO, dec.startISO);
  assert.equal(dec.startISO, "2026-12-05T17:00:00.000Z");
  assert.equal(incomeBudgetMonthAt(new Date("2026-12-05T16:59:59.999Z"), 6), "2026-11");
  assert.equal(incomeBudgetMonthAt(new Date("2026-12-05T17:00:00.000Z"), 6), "2026-12");
});

test("short months clamp without changing the configured payday", () => {
  assert.equal(incomeDateInMonth("2026-02", 31), "2026-02-28");
  assert.equal(incomeDateInMonth("2028-02", 31), "2028-02-29");
  assert.equal(incomeDateInMonth("2026-03", 31), "2026-03-31");
  assert.equal(incomeBudgetWindow("2026-01", 31).end, incomeBudgetWindow("2026-02", 31).start);
  assert.equal(incomeBudgetMonthAt(new Date("2026-02-27T17:00:00Z"), 31), "2026-02");
});

test("day 1 is a regular local calendar month", () => {
  const w = incomeBudgetWindow("2026-12", 1);
  assert.deepEqual([w.start,w.end], ["2026-12-01", "2027-01-01"]);
  assert.equal(incomeBudgetMonthAt(new Date("2026-11-30T17:00:00Z"), 1), "2026-12");
});

test("countdown uses local dates and stops exactly at the next payday", () => {
  const w = incomeBudgetWindow("2026-11", 6);
  assert.equal(incomeBudgetRemainingDays(w,new Date("2026-12-01T05:00:00Z")),5);
  assert.equal(incomeBudgetRemainingDays(w,new Date("2026-12-05T16:59:59.999Z")),1);
  assert.equal(incomeBudgetRemainingDays(w,new Date("2026-12-05T17:00:00Z")),0);
  assert.equal(incomeBudgetRemainingDays(w,new Date("2026-10-01T00:00:00Z")),30);
});

test("reject invalid month and payday values", () => {
  for (const v of [0,32,1.5,NaN,"6",null]) assert.equal(isIncomeDay(v),false);
  assert.throws(() => incomeBudgetWindow("2026-13",6));
  assert.throws(() => incomeBudgetWindow("2026-12",0));
});

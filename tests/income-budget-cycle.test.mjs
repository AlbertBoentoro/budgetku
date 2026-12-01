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

import { budgetPeriodForMonth, activeBudgetPeriodMonth, nextIncomeRule, withIncomeRule } from "../lib/budget-cycle.ts";
test("first setup extends previous period without changing older history",()=>{
 const now=new Date("2026-12-01T12:00:00Z"), rule=nextIncomeRule(6,now,[]);
 assert.deepEqual(rule,{effective_month:"2026-12-01",income_day:6});
 const rules=[rule];
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-11");
 assert.equal(budgetPeriodForMonth("2026-11",rules).start,"2026-11-01");
 assert.equal(budgetPeriodForMonth("2026-11",rules).end,"2026-12-06");
 assert.equal(budgetPeriodForMonth("2026-10",rules).endISO,budgetPeriodForMonth("2026-11",rules).startISO);
 assert.equal(budgetPeriodForMonth("2026-11",rules).endISO,budgetPeriodForMonth("2026-12",rules).startISO);
});
test("later changes preserve already-started boundary and contiguous periods",()=>{
 const rules=[{effective_month:"2026-12-01",income_day:6}];
 const next=nextIncomeRule(20,new Date("2026-12-10T00:00:00Z"),rules);
 assert.equal(next.effective_month,"2027-01-01");
 const changed=withIncomeRule(rules,next);
 assert.equal(budgetPeriodForMonth("2026-12",changed).start,"2026-12-06");
 assert.equal(budgetPeriodForMonth("2026-12",changed).endISO,budgetPeriodForMonth("2027-01",changed).startISO);
});

import { budgetCyclesInMonth, cycleOverlappingDays } from "../lib/budget-cycle.ts";
test("payday never resets or truncates any 14-day cycle",()=>{
 const window=incomeBudgetWindow("2026-12",6);
 const cycles=budgetCyclesInMonth("2026-12-01","2026-12-01",null,"2026-12",null,window);
 assert.deepEqual(cycles.map(c=>[c.start,c.end]),[["2026-12-01","2026-12-15"],["2026-12-15","2026-12-29"],["2026-12-29","2027-01-12"]]);
 assert.equal(cycles.reduce((sum,c)=>sum+cycleOverlappingDays(c,"2026-12",window),0),31);
});
test("a legacy account uses identical calendar UTC boundaries",()=>{
 const w=budgetPeriodForMonth("2026-12",[]);
 assert.equal(w.startISO,"2026-12-01T00:00:00.000Z");
 assert.equal(w.endISO,"2027-01-01T00:00:00.000Z");
});

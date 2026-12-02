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
test("December 2 payday 8 immediately uses November 8 through December 7",()=>{
 const now=new Date("2026-12-02T05:00:00Z"),rule=nextIncomeRule(8,now,[]);
 assert.deepEqual(rule,{effective_month:"2026-12-01",income_day:8,month_offset:-1});
 const rules=[rule];
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-12");
 const current=budgetPeriodForMonth("2026-12",rules);
 assert.deepEqual([current.start,current.end],["2026-11-08","2026-12-08"]);
 assert.equal(current.startISO,"2026-11-07T17:00:00.000Z");
 assert.equal(current.endISO,"2026-12-07T17:00:00.000Z");
 assert.equal(budgetPeriodForMonth("2026-11",rules).endISO,current.startISO);
 assert.equal(budgetPeriodForMonth("2027-01",rules).startISO,current.endISO);
 assert.equal(activeBudgetPeriodMonth(new Date("2026-12-07T17:00:00Z"),rules),"2027-01");
});
test("already saved old future rule takes effect without resaving or moving budget keys",()=>{
 const rules=[{effective_month:"2027-01-01",income_day:8,month_offset:-1}];
 const now=new Date("2026-12-02T05:00:00Z");
 const w=budgetPeriodForMonth(activeBudgetPeriodMonth(now,rules),rules);
 assert.deepEqual([w.start,w.end],["2026-11-08","2026-12-08"]);
 const next=nextIncomeRule(24,now,rules);
 assert.equal(next.effective_month,"2027-01-01");
 const revised=withIncomeRule(rules,next);
 assert.deepEqual([budgetPeriodForMonth("2026-12",revised).start,budgetPeriodForMonth("2026-12",revised).end],["2026-11-24","2026-12-24"]);
});
test("payday already passed starts current month immediately",()=>{
 const now=new Date("2026-12-10T00:00:00Z"),rules=[nextIncomeRule(6,now,[])];
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-12");
 assert.deepEqual([budgetPeriodForMonth("2026-12",rules).start,budgetPeriodForMonth("2026-12",rules).end],["2026-12-06","2027-01-06"]);
});
test("every payday and both existing key offsets yield one contiguous active window",()=>{
 for(const offset of [-1,0])for(let day=1;day<=31;day++)for(const iso of ["2026-02-01T00:00:00Z","2026-02-28T17:00:00Z","2026-12-02T05:00:00Z","2026-12-31T17:00:00Z"]){
  const now=new Date(iso),rules=[{effective_month:"2027-01-01",income_day:day,month_offset:offset}];
  const key=activeBudgetPeriodMonth(now,rules),w=budgetPeriodForMonth(key,rules);
  assert.ok(now.getTime()>=Date.parse(w.startISO)&&now.getTime()<Date.parse(w.endISO));
 }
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

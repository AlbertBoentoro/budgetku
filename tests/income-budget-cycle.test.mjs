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
test("first setup on Dec 2, payday 8: November 1 to December 7",()=>{
 const now=new Date("2026-12-02T05:00:00Z"),rule=nextIncomeRule(8,now,[]);
 assert.deepEqual(rule,{effective_month:"2026-12-01",income_day:8,month_offset:0});
 const rules=[rule];
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-11");
 const w=budgetPeriodForMonth("2026-11",rules);
 assert.deepEqual([w.start,w.end],["2026-11-01","2026-12-08"]);
 assert.deepEqual([budgetPeriodForMonth("2026-12",rules).start,budgetPeriodForMonth("2026-12",rules).end],["2026-12-08","2027-01-08"]);
 assert.deepEqual(budgetPeriodForMonth("2026-10",rules),budgetPeriodForMonth("2026-10",[]));
 assert.equal(budgetPeriodForMonth("2026-10",rules).endISO,w.startISO);
 assert.equal(w.endISO,budgetPeriodForMonth("2026-12",rules).startISO);
 assert.equal(activeBudgetPeriodMonth(new Date("2026-12-07T17:00:00Z"),rules),"2026-12");
});
test("first setup after payday preserves current calendar start",()=>{
 const now=new Date("2026-12-10T00:00:00Z"),rules=[nextIncomeRule(6,now,[])];
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-12");
 assert.deepEqual([budgetPeriodForMonth("2026-12",rules).start,budgetPeriodForMonth("2026-12",rules).end],["2026-12-01","2027-01-06"]);
});
test("pending change replaces only future boundary and preserves completed history",()=>{
 const now=new Date("2026-12-02T05:00:00Z"),rules=[nextIncomeRule(8,now,[])];
 const revised=withIncomeRule(rules,nextIncomeRule(24,now,rules));
 assert.equal(revised.length,1);
 assert.deepEqual([budgetPeriodForMonth("2026-11",revised).start,budgetPeriodForMonth("2026-11",revised).end],["2026-11-01","2026-12-24"]);
 assert.deepEqual(budgetPeriodForMonth("2026-10",revised),budgetPeriodForMonth("2026-10",rules));
});
test("later changes never move a started boundary",()=>{
 const now=new Date("2026-12-10T00:00:00Z"),rules=[{effective_month:"2026-12-01",income_day:8,month_offset:0}];
 const next=nextIncomeRule(24,now,rules),revised=withIncomeRule(rules,next);
 assert.deepEqual(next,{effective_month:"2027-01-01",income_day:24,month_offset:0});
 assert.equal(budgetPeriodForMonth("2026-12",revised).start,"2026-12-08");
 assert.equal(budgetPeriodForMonth("2026-12",revised).end,"2027-01-24");
 assert.equal(budgetPeriodForMonth("2026-11",revised).endISO,budgetPeriodForMonth("2026-12",revised).startISO);
});
test("a revised future rule supersedes later scheduled choices",()=>{
 const now=new Date("2026-12-02T05:00:00Z"),rules=[{effective_month:"2026-12-01",income_day:8,month_offset:0},{effective_month:"2027-01-01",income_day:1,month_offset:0}];
 const revised=withIncomeRule(rules,nextIncomeRule(24,now,rules));
 assert.deepEqual(revised,[{effective_month:"2026-12-01",income_day:24,month_offset:0}]);
});
test("short month and year rollover stay contiguous",()=>{
 for(let day=1;day<=31;day++)for(const iso of ["2026-02-01T00:00:00Z","2026-02-28T17:00:00Z","2026-12-02T05:00:00Z","2026-12-31T17:00:00Z"]){
  const now=new Date(iso),rules=[nextIncomeRule(day,now,[])];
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

test("same-day first setup starts new period on Dec 7 WIB",()=>{
 const now=new Date("2026-12-07T09:47:00Z"),rules=[nextIncomeRule(7,now,[])];
 assert.deepEqual(rules,[{effective_month:"2026-12-01",income_day:7,month_offset:0}]);
 const previous=budgetPeriodForMonth("2026-11",rules),current=budgetPeriodForMonth("2026-12",rules);
 assert.deepEqual([previous.start,previous.end,current.start,current.end],["2026-11-01","2026-12-07","2026-12-07","2027-01-07"]);
 assert.equal(previous.endISO,current.startISO);
 assert.equal(activeBudgetPeriodMonth(now,rules),"2026-12");
});
test("same-day correction replaces pending Dec 8 and Jan 7 rules",()=>{
 const now=new Date("2026-12-07T09:47:00Z");
 const saved=[{effective_month:"2026-12-01",income_day:8,month_offset:0},{effective_month:"2027-01-01",income_day:7,month_offset:0}];
 const revised=withIncomeRule(saved,nextIncomeRule(7,now,saved));
 assert.deepEqual(revised,[{effective_month:"2026-12-01",income_day:7,month_offset:0}]);
 assert.equal(budgetPeriodForMonth("2026-11",revised).end,"2026-12-07");
 assert.equal(budgetPeriodForMonth("2026-12",revised).start,"2026-12-07");
 assert.deepEqual(budgetPeriodForMonth("2026-10",revised),budgetPeriodForMonth("2026-10",saved));
});
test("same-day correction also works if only January rule was saved",()=>{
 const now=new Date("2026-12-07T09:47:00Z"),saved=[{effective_month:"2027-01-01",income_day:7,month_offset:0}];
 const revised=withIncomeRule(saved,nextIncomeRule(7,now,saved));
 assert.equal(budgetPeriodForMonth("2026-12",revised).start,"2026-12-07");
 assert.notEqual(budgetPeriodForMonth(activeBudgetPeriodMonth(now,saved),saved).start,budgetPeriodForMonth(activeBudgetPeriodMonth(now,revised),revised).start);
});
test("past dates and already-started income boundaries remain protected",()=>{
 const now=new Date("2026-12-07T09:47:00Z"),saved=[{effective_month:"2026-12-01",income_day:8,month_offset:0}];
 assert.equal(nextIncomeRule(5,now,saved).effective_month,"2027-01-01");
 const started=[{effective_month:"2026-12-01",income_day:6,month_offset:0}];
 const revised=withIncomeRule(started,nextIncomeRule(7,now,started));
 assert.equal(budgetPeriodForMonth("2026-12",revised).start,"2026-12-06");
 assert.equal(budgetPeriodForMonth("2026-12",revised).end,"2027-01-07");
});

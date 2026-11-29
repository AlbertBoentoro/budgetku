import test from "node:test";
import assert from "node:assert/strict";
import {isBudgetDate, jakartaBudgetDate, jakartaMidnightISO, budgetCycleAt, budgetCyclesInMonth, cycleOverlappingDays} from "../lib/budget-cycle.ts";

test("fourteen-day cycle is anchored, crosses month and year",()=>{
  assert.equal(budgetCycleAt("2026-12-05","2026-12-04"),null);
  const first=budgetCycleAt("2026-12-05","2026-12-18");
  assert.equal(first.start,"2026-12-05"); assert.equal(first.end,"2026-12-19");
  const second=budgetCycleAt("2026-12-05","2027-01-01");
  assert.equal(second.start,"2026-12-19"); assert.equal(second.end,"2027-01-02");
  assert.equal(budgetCycleAt("2026-12-05","2027-01-02").start,"2027-01-02");
});
test("rollover occurs at midnight WIB, including UTC day boundary",()=>{
  assert.equal(jakartaBudgetDate(new Date("2026-12-18T16:59:59.999Z")),"2026-12-18");
  assert.equal(jakartaBudgetDate(new Date("2026-12-18T17:00:00Z")),"2026-12-19");
  assert.equal(jakartaMidnightISO("2026-12-19"),"2026-12-18T17:00:00.000Z");
});
test("three cycle starts, carry-in, and overlap days are not a two-times assumption",()=>{
  const cycles=budgetCyclesInMonth("2026-12-05","2026-12-05",null,"2027-01");
  assert.deepEqual(cycles.map(x=>x.start),["2026-12-19","2027-01-02","2027-01-16","2027-01-30"]);
  assert.equal(cycles.reduce((sum,c)=>sum+cycleOverlappingDays(c,"2027-01"),0),31);
});
test("versioned rule stops exactly at a cycle boundary",()=>{
  assert.deepEqual(budgetCyclesInMonth("2026-12-05","2026-12-05","2027-01-02","2027-01").map(x=>x.start),["2026-12-19"]);
  assert.deepEqual(budgetCyclesInMonth("2026-12-05","2027-01-02",null,"2027-01").map(x=>x.start),["2027-01-02","2027-01-16","2027-01-30"]);
});
test("invalid dates and leap day",()=>{
  assert.equal(isBudgetDate("2026-02-29"),false);
  assert.equal(isBudgetDate("2028-02-29"),true);
  assert.equal(budgetCycleAt("2028-02-23","2028-03-01").end,"2028-03-08");
});

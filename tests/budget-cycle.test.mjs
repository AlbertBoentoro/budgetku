import test from "node:test";
import assert from "node:assert/strict";
import {cycleDateRange,isBudgetDate, jakartaBudgetDate, jakartaMidnightISO, budgetCycleAt, budgetCyclesInMonth, cycleOverlappingDays} from "../lib/budget-cycle.ts";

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

 test("inclusive end date clips final cycle and prevents subsequent cycles",()=>{
  const cycles=budgetCyclesInMonth("2026-12-05","2026-12-05",null,"2026-12","2026-12-22");
  assert.deepEqual(cycles.map(c=>[c.start,c.end]),[["2026-12-05","2026-12-19"],["2026-12-19","2026-12-23"]]);
  assert.equal(cycles[1].endISO,"2026-12-22T17:00:00.000Z");
  assert.equal(cycleOverlappingDays(cycles[1],"2026-12"),4);
  assert.deepEqual(budgetCyclesInMonth("2026-12-05","2026-12-05",null,"2027-01","2026-12-22"),[]);
});
 test("end date respects earlier version boundary and a one-day period",()=>{
  const cycles=budgetCyclesInMonth("2026-12-05","2026-12-05","2026-12-19","2026-12","2026-12-22");
  assert.equal(cycles.length,1);assert.equal(cycles[0].end,"2026-12-19");
  const single=budgetCyclesInMonth("2026-12-05","2026-12-05",null,"2026-12","2026-12-05");
  assert.equal(single[0].end,"2026-12-06");
});

 test("editable start and end dates stay exactly fourteen inclusive days apart",()=>{
  assert.deepEqual(cycleDateRange("2026-12-01","start"),{start:"2026-12-01",end:"2026-12-14"});
  assert.deepEqual(cycleDateRange("2026-12-28","end"),{start:"2026-12-15",end:"2026-12-28"});
  assert.deepEqual(cycleDateRange("2026-12-25","start"),{start:"2026-12-25",end:"2027-01-07"});
  assert.deepEqual(cycleDateRange("2028-03-01","end"),{start:"2028-02-17",end:"2028-03-01"});
  assert.equal(cycleDateRange("","start"),null);
  assert.equal(cycleDateRange("2000-01-01","end"),null);
  assert.equal(cycleDateRange("2099-12-31","start"),null);
});

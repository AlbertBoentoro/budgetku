import assert from "node:assert/strict";
import test from "node:test";
import {debtCashEffect, jakartaDate, debtIsDue} from "../lib/transactions/debt-lifecycle.ts";
for (const kind of ["debt","receivable"]) test(kind+" cash directions",()=>{
 const opening=debtCashEffect(kind,200000.41,"open");
 const settlement=debtCashEffect(kind,200000.41,"settle");
 assert.equal(opening,kind==="debt"?200000.41:-200000.41);
 assert.equal(opening+settlement,0);
});
test("invalid amounts",()=>{for(const value of [0,-1,NaN,Infinity,10.001,1e12+1])assert.throws(()=>debtCashEffect("debt",value,"open"));});
test("due or overdue only when unpaid",()=>{
 assert.equal(debtIsDue("2026-12-14","2026-12-13",false),false);
 assert.equal(debtIsDue("2026-12-14","2026-12-14",false),true);
 assert.equal(debtIsDue("2026-12-14","2026-12-15",false),true);
 assert.equal(debtIsDue("2026-12-14","2026-12-15",true),false);
});
test("WIB midnight",()=>{assert.equal(jakartaDate(new Date("2026-12-13T16:59:59Z")),"2026-12-13");assert.equal(jakartaDate(new Date("2026-12-13T17:00:00Z")),"2026-12-14");});

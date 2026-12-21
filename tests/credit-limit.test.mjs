import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAccountInput, creditSummary, creditFields } from "../lib/account-types.ts";
import { computeTransactionEffects, sumRunningAccountBalances } from "../lib/account-balance-math.ts";

for (const account_type of ["credit_card", "paylater"]) {
  const input = { account_type, initial_balance: 0, credit_limit: 5000000, name: "Demo" };
  test(account_type + " requires a separate limit, zero opening, valid optional days", () => {
    const errors = (overrides) => validateAccountInput({ ...input, ...overrides }).fieldErrors;
    assert.deepEqual(errors({statement_day:31,due_day:1}), {});
    for (const credit_limit of [null,undefined,0,-1,NaN,1000000000001,1.234]) {
      assert.ok(errors({credit_limit}).credit_limit);
    }
    assert.ok(errors({initial_balance:5000000}).initial_balance);
    assert.equal(Boolean(errors({statement_day:0}).statement_day), account_type === "credit_card");
    const settings = creditFields({...input, statement_day:12, due_day:27});
    assert.equal(settings.statement_day, account_type === "credit_card" ? 12 : null);
    assert.equal(settings.due_day, 27);
    assert.ok(errors({due_day:32}).due_day);
    assert.equal(creditFields(input).credit_limit, 5000000);
    assert.equal(creditFields({...input, account_type:"bank"}).credit_limit, null);
  });

  test(account_type + " prior expenses and partial or full repayment keep net worth accurate", () => {
    const rows = [150000,250000,100000,300000].map(amount => ({
      transaction_type:"expense", account_id:"card", amount, destination_account_id:null,
    }));
    const accounts = [{id:"bank", initial_balance:3400000, include_in_total:true},
      {...input, id:"card", include_in_total:true}];
    assert.equal(sumRunningAccountBalances(accounts, new Map()), 3400000);
    for (const paid of [0,500000,800000]) {
      const balances = computeTransactionEffects([...rows, {transaction_type:"transfer",
        account_id:"bank", destination_account_id:"card", amount:paid}]);
      balances.set("bank", 3400000 + (balances.get("bank") ?? 0));
      assert.equal(sumRunningAccountBalances(accounts,balances), 2600000);
      assert.equal(creditSummary(input.credit_limit,balances.get("card")).remaining,4200000+paid);
    }
  });
}
test("fractional and over-limit balances remain visible", () => {
  assert.deepEqual(creditSummary(100,-120.41),{used:120.41,remaining:0,excess:20.41});
  assert.deepEqual(creditSummary(100,20),{used:0,remaining:100,excess:0});
});

import { readFileSync } from "node:fs";
test("successful creation clears all account and credit fields", () => {
  const source = readFileSync(new URL("../components/finance/account-form.tsx", import.meta.url), "utf8");
  const reset = source.split('if (result.ok) {')[1].split('router.push')[0];
  for (const value of ['setName("")', 'setAccountType(ACCOUNT_TYPES[0].value)', 'setBalanceInput("")', 'setStatementDay("")', 'setDueDay("")']) assert.ok(reset.includes(value), value);
});

test("credit schedules use independent optional calendars and PayLater only shows due day", () => {
  const source = readFileSync(new URL("../components/finance/account-form.tsx", import.meta.url), "utf8");
  const schedule = source.split("Jadwal bulanan (opsional)")[1].split("</fieldset>")[0];
  assert.doesNotMatch(schedule, /<select/);
  assert.match(schedule, /accountType === "credit_card" && \(\s*<MonthlyDayPicker\s+title="Tanggal tagihan terbit"\s+value=\{statementDay\}\s+onChange=\{setStatementDay\}/);
  assert.match(schedule, /\)\}\s*<MonthlyDayPicker\s+title="Tanggal jatuh tempo"\s+value=\{dueDay\}\s+onChange=\{setDueDay\}/);
  const picker = source.split("function MonthlyDayPicker")[1];
  assert.match(picker, /grid-cols-7/);
  assert.match(picker, /length: 31/);
  assert.match(picker, /aria-pressed=\{selected\}/);
  assert.ok(picker.includes("onChange(day)"));
  assert.ok(picker.includes('onChange("")'));
});

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { budgetPeriodForMonth, activeBudgetPeriodMonth } from "../lib/budget-cycle.ts";

// Node's test runner does not load Next's path alias resolver. Resolve only
// repository-local aliases while importing the real query helpers.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/lib/")) {
      return nextResolve(new URL("../" + specifier.slice(2) + ".ts", import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { computeMonthIncomeExpense } = await import("../lib/transactions.ts");
const { computeExpenseByCategory, computeMonthlyTrend } = await import("../lib/reports.ts");
hook.deregister();

const rules = [{ effective_month: "2026-12-01", income_day: 7, month_offset: 0 }];
const makeRow = (transaction_at, transaction_type, amount, category_id = "food", user_id = "owner") =>
  ({ transaction_at, transaction_type, amount, category_id, user_id });
const rows = [
  makeRow("2026-12-06T16:59:59.999Z", "expense", 200),
  makeRow("2026-12-06T17:00:00Z", "income", 3400000),
  makeRow("2026-12-07T04:00:00Z", "expense", 100),
  makeRow("2026-12-08T04:00:00Z", "transfer", 900),
  makeRow("2027-01-06T16:59:59.999Z", "expense", 50, null),
  makeRow("2027-01-06T17:00:00Z", "income", 500),
  makeRow("2026-12-07T04:00:00Z", "income", 9999, "food", "other"),
];

// Supabase-shaped fake: enforce the actual helper's user, type and timestamp
// predicates against synthetic data. No live database or credentials.
function fakeClient(input) {
  return {
    from(table) {
      assert.equal(table, "transactions");
      let result = [...input];
      const query = {
        select() { return query; },
        eq(key, value) { result = result.filter(row => row[key] === value); return query; },
        gte(key, value) { result = result.filter(row => Date.parse(row[key]) >= Date.parse(value)); return query; },
        lt(key, value) { result = result.filter(row => Date.parse(row[key]) < Date.parse(value)); return query; },
        order() { return query; },
        async range(from, to) { return { data: result.slice(from, to + 1), error: null }; },
      };
      return query;
    },
  };
}

test("income and expense use the same payday boundaries as budget, excluding transfers and other users", async () => {
  const now = new Date("2026-12-07T13:14:00Z");
  const month = activeBudgetPeriodMonth(now, rules);
  assert.equal(month, "2026-12");
  const current = budgetPeriodForMonth(month, rules);
  assert.deepEqual([current.start, current.end], ["2026-12-07", "2027-01-07"]);
  const client = fakeClient(rows);
  assert.deepEqual(await computeMonthIncomeExpense(client, "owner", month, current), { income: 3400000, expense: 150 });
  assert.deepEqual(await computeMonthIncomeExpense(client, "owner", "2026-11", budgetPeriodForMonth("2026-11", rules)), { income: 0, expense: 200 });
});

test("report category breakdown and trend agree with payday summary across month and year boundaries", async () => {
  const client = fakeClient(rows);
  const current = budgetPeriodForMonth("2026-12", rules);
  const categories = await computeExpenseByCategory(client, "owner", "2026-12", current);
  assert.deepEqual([...categories.entries()], [["food", 100], ["__uncategorized__", 50]]);
  const trend = await computeMonthlyTrend(client, "owner", "2027-01", 3, rules);
  assert.deepEqual(trend.map(({ month, income, expense }) => ({ month, income, expense })), [
    { month: "2026-11", income: 0, expense: 200 },
    { month: "2026-12", income: 3400000, expense: 150 },
    { month: "2027-01", income: 500, expense: 0 },
  ]);
});

test("legacy account without payday settings retains UTC calendar-month summaries", async () => {
  const client = fakeClient(rows);
  const current = budgetPeriodForMonth("2026-12", []);
  const summary = await computeMonthIncomeExpense(client, "owner", "2026-12", current);
  assert.deepEqual(summary, { income: 3400000, expense: 300 });
  const trend = await computeMonthlyTrend(client, "owner", "2026-12", 1, []);
  assert.deepEqual({ income: trend[0].income, expense: trend[0].expense }, summary);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { activeBudgetPeriodMonth, budgetPeriodForMonth, nextIncomeRule } from "../lib/budget-cycle.ts";
import { parseIndonesianDate, receivedAtToIsoDate } from "../lib/gmail/parsers/money.ts";

test("default period switches at WIB midnight without shifting stored calendar keys", () => {
  for (const [instant, expected] of [
    ["2026-12-31T16:59:59.999Z", "2026-12"],
    ["2026-12-31T17:00:00Z", "2027-01"],
    ["2026-12-31T23:59:59.999Z", "2027-01"],
    ["2027-01-01T00:00:00Z", "2027-01"],
    ["2027-01-31T17:00:00Z", "2027-02"],
  ]) {
    assert.equal(activeBudgetPeriodMonth(new Date(instant), []), expected);
  }
  assert.equal(budgetPeriodForMonth("2026-12", []).endISO, "2027-01-01T00:00:00.000Z");
});

test("a future payday keeps the current calendar month active until the first payday", () => {
  const rules = [{ effective_month: "2027-02-01", income_day: 6, month_offset: 0 }];
  const now = new Date("2027-01-01T00:05:00+07:00");
  assert.equal(activeBudgetPeriodMonth(now, rules), "2027-01");
  assert.equal(nextIncomeRule(8, now, rules).effective_month, "2027-02-01");
  assert.equal(activeBudgetPeriodMonth(new Date("2027-02-05T16:59:59Z"), rules), "2027-01");
  assert.equal(activeBudgetPeriodMonth(new Date("2027-02-05T17:00:00Z"), rules), "2027-02");
});

test("Gmail fallback uses the received instant in Jakarta, preserving explicit dates", () => {
  const received = "2026-12-31T17:15:00Z";
  assert.equal(parseIndonesianDate("31/12/2026", received), "2026-12-31");
  assert.equal(receivedAtToIsoDate("2026-12-31T16:59:59.999Z"), "2026-12-31");
  assert.equal(parseIndonesianDate("Bukti tanpa tanggal", received), "2027-01-01");
  assert.equal(receivedAtToIsoDate("2026-12-31T12:00:00-05:00"), "2027-01-01");
  assert.equal(receivedAtToIsoDate("invalid"), null);
});

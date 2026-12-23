import {test} from "node:test";
import assert from "node:assert/strict";
import {ledgerToday, ledgerDayLabel, untilWibMidnight} from "../lib/transactions/ledger-date.ts";

test("ledger flips at midnight in Jakarta, including a tab open since yesterday", () => {
  const before = new Date("2026-12-22T16:59:59.999Z");
  assert.equal(untilWibMidnight(before), 1);
  assert.equal(ledgerToday(before), "2026-12-22");
  for (const hour of ["17", "20", "23"]) {
    const today = ledgerToday(new Date("2026-12-22T"+hour+":00:00Z"));
    assert.equal(ledgerDayLabel("2026-12-23", today), "Hari Ini · 23 Desember 2026");
    assert.equal(ledgerDayLabel("2026-12-22", today), "Kemarin · 22 Desember 2026");
    assert.equal(ledgerDayLabel("2026-12-21", today), "21 Desember 2026");
  }
});
test("yesterday crosses years and leap days without shifting ledger dates", () => {
  assert.equal(ledgerDayLabel("2026-12-31","2027-01-01"), "Kemarin · 31 Desember 2026");
  assert.equal(ledgerDayLabel("2024-02-29","2024-03-01"), "Kemarin · 29 Februari 2024");
});

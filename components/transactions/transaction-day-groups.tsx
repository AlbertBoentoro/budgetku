"use client";

import { ledgerDayLabel, ledgerToday, untilWibMidnight } from "@/lib/transactions/ledger-date";
import { useState, useSyncExternalStore } from "react";

import type { TransactionDayGroup } from "@/lib/transactions";
import type { BalanceAdjustmentRowView } from "@/lib/account-balance-adjustments";
import { BalanceAdjustmentLedgerRow } from "@/components/transactions/balance-adjustment-ledger-row";
import { AmountText } from "@/components/finance/amount-text";
import {
  TransactionLedgerRow,
  type TransactionRowView,
} from "@/components/transactions/transaction-ledger-row";

function isBalanceAdjustment(
  entry: TransactionRowView | BalanceAdjustmentRowView,
): entry is BalanceAdjustmentRowView {
  return "kind" in entry && entry.kind === "balance_adjustment";
}

interface TransactionDayGroupsProps {
  groups: TransactionDayGroup<TransactionRowView | BalanceAdjustmentRowView>[];
}

function watchDay(onChange: () => void) {
  let timer: number;
  function update() {
    window.clearTimeout(timer);
    timer = window.setTimeout(update, untilWibMidnight(new Date()));
    onChange();
  }
  update();
  document.addEventListener("visibilitychange", update);
  window.addEventListener("pageshow", update);
  window.addEventListener("focus", update);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("pageshow", update);
    window.removeEventListener("focus", update);
  };
}

// Renders the date-grouped ledger: each day is a header (date label + per-day
// net) above a card of Stitch rows with dividers. Owns the single shared live
// region for a failed delete, mirroring the old TransactionList. Grouping and
// per-day nets are computed on the server (groupTransactionsByDay); this
// component only presents them.
export function TransactionDayGroups({ groups }: TransactionDayGroupsProps) {
  const today = useSyncExternalStore(watchDay, ledgerToday, () => null);
  const [actionError, setActionError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      {actionError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-body-sm text-expense"
        >
          {actionError}
        </p>
      ) : null}

      {groups.map((group) => {
        const netTone =
          group.netTotal > 0
            ? "income"
            : group.netTotal < 0
              ? "expense"
              : "default";
        return (
          <section key={group.key} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2 px-xs">
              <h2 className="text-label-md font-medium text-on-surface-variant">
                {today ? ledgerDayLabel(group.key, today) : group.label}
              </h2>
              <AmountText
                value={group.netTotal}
                tone={netTone}
                size="none"
                signed
                className="text-label-md font-semibold tabular-nums"
              />
            </div>
            <ul className="flex flex-col divide-y divide-outline-variant rounded-xl border border-outline-variant bg-surface-container-lowest">
              {group.rows.map((entry) => (
                isBalanceAdjustment(entry) ? (
                  <BalanceAdjustmentLedgerRow
                    key={entry.id}
                    adjustment={entry}
                  />
                ) : (
                  <TransactionLedgerRow
                    key={entry.id}
                    transaction={entry}
                    onError={setActionError}
                  />
                )
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

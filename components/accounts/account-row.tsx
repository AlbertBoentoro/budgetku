"use client";

import { useToast } from "@/components/shared/toast-provider";

import { useTransition } from "react";
import Link from "next/link";

import { LimitUsageBar } from "@/components/finance/limit-usage-bar";
import { getBudgetLimitStatus } from "@/lib/budget-limit-status";
import { creditSummary } from "@/lib/account-types";
import { cn } from "@/lib/utils";
import type { AccountAccent } from "@/lib/accounts";
import {
  deleteAccount,
  setAccountArchived,
  type ActionResult,
} from "@/app/(app)/accounts/actions";
import { AmountText } from "@/components/finance/amount-text";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Serializable per-row view model built on the server. Keeping it a plain
// object (no Map, no lucide component) lets the page pass it straight into this
// client component.
export interface AccountRowView {
  id: string;
  name: string;
  typeLabel: string;
  glyph: string;
  accent: AccountAccent;
  balance: number;
  archived: boolean;
  credit?: { limit: number; statement: number | null; due: number | null };
}

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

function CreditDetail({ credit, balance }: { credit: NonNullable<AccountRowView["credit"]>; balance: number }) {
  const { used, remaining, excess } = creditSummary(credit.limit, balance);
  return (
    <div className="min-w-0 basis-full space-y-2 text-sm text-on-surface-variant">
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 tabular-nums">
        <span>Terpakai {rupiah.format(used)}</span>
        <span>Limit {rupiah.format(credit.limit)}</span>
      </div>
      <LimitUsageBar
        label="Pemakaian limit"
        percent={credit.limit > 0 ? (used / credit.limit) * 100 : 0}
        status={getBudgetLimitStatus(credit.limit, used)}
      />
      <p className={cn("font-medium tabular-nums", excess ? "text-expense" : "text-on-surface")}>
        {excess ? "Melebihi limit " + rupiah.format(excess) : "Sisa limit " + rupiah.format(remaining)}
      </p>
      {(credit.statement || credit.due) && <p className="text-label-xs">
        {[credit.statement && "Tagihan terbit tanggal " + credit.statement, credit.due && "Jatuh tempo tanggal " + credit.due].filter(Boolean).join(" · ")}
      </p>}
    </div>
  );
}

// Icon-only accent, matching the dashboard/account treatment. The colorful
// account tokens appear only on this glyph, never as a full-color row.
const accentIconClasses: Record<AccountAccent, string> = {
  blue: "text-account-blue",
  violet: "text-account-violet",
  emerald: "text-account-emerald",
  amber: "text-account-amber",
  rose: "text-account-rose",
  slate: "text-account-slate",
};

interface AccountRowProps {
  account: AccountRowView;
  // Shared live region on the manager surfaces a failed delete/archive.
  onError: (message: string) => void;
}

// Account rows behave like budget category rows: tapping the account opens
// its existing filtered transaction ledger. Editing remains available through
// the isolated actions menu, so opening history never changes account details.
export function AccountRow({ account, onError }: AccountRowProps) {
  const [isPending, startTransition] = useTransition();
  const toast = useToast();
  const isNegative = account.balance < 0;

  function run(fn: () => Promise<ActionResult>, success: string) {
    startTransition(async () => {
      onError("");
      const result = await fn().catch(() => ({ ok: false as const, message: "Hasil tindakan belum dapat dipastikan. Muat ulang sebelum mencoba lagi." }));
      if (!result.ok) { onError(result.message); toast({ tone: "error", message: result.message }); }
      else toast({ tone: "success", message: success });
    });
  }

  function handleDelete() {
    // Lightweight confirmation without pulling in a Dialog dependency. The
    // server re-checks references and refuses (suggesting archive) if the
    // account is still used.
    const confirmed = window.confirm(
      `Hapus rekening "${account.name}"? Tindakan ini tidak bisa dibatalkan.`,
    );
    if (!confirmed) return;
    run(() => deleteAccount(account.id), "Rekening berhasil dihapus.");
  }

  return (
    <li className={cn("flex items-center gap-3 px-4 py-3", account.credit && "flex-wrap", account.archived && "opacity-70")}>
      <Link
        href={`/transactions?account=${encodeURIComponent(account.id)}`}
        aria-label={`Lihat riwayat transaksi ${account.name}`}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container">
          <Icon
            name={account.glyph}
            size={20}
            className={accentIconClasses[account.accent]}
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body-md text-on-surface">
            {account.name}
          </span>
          <span className="truncate text-body-sm text-on-surface-variant">
            {account.typeLabel}
          </span>
          <span className="text-label-xs text-on-surface-variant">
            Lihat riwayat transaksi
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          {/* Size on the wrapper: tailwind-merge reads text-currency-body as a
              color, so passing it with a tone class dropped one of them. */}
          <span className="text-currency-body">
            <AmountText
              value={account.balance}
              size="none"
              tone={isNegative ? "expense" : "default"}
              className={cn(!isNegative && "text-on-surface")}
            />
          </span>
          <span className="text-label-xs text-on-surface-variant">
            {account.archived ? "Diarsipkan" : "Aktif"}
          </span>
        </span>
      </Link>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 text-on-surface-variant"
            aria-label={`Aksi untuk ${account.name}`}
            disabled={isPending}
          >
            <Icon name="more_vert" size={20} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild className="min-h-11">
            <Link href={`/accounts/${account.id}/edit`}>
              <Icon name="edit" size={18} />
              Edit
            </Link>
          </DropdownMenuItem>
          {account.archived ? (
            <DropdownMenuItem
              onSelect={() => run(() => setAccountArchived(account.id, false), "Rekening berhasil diaktifkan kembali.")}
              className="min-h-11"
            >
              <Icon name="unarchive" size={18} />
              Pulihkan
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() => run(() => setAccountArchived(account.id, true), "Rekening berhasil diarsipkan.")}
              className="min-h-11"
            >
              <Icon name="archive" size={18} />
              Arsipkan
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={handleDelete}
            className="min-h-11 text-expense focus:text-expense"
          >
            <Icon name="delete" size={18} />
            Hapus
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {account.credit && <CreditDetail credit={account.credit} balance={account.balance} />}
    </li>
  );
}

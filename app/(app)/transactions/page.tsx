import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import { loadIncomeBudgetPeriod } from "@/lib/income-budget";
import { budgetPeriodLabel } from "@/lib/budget-cycle";
import { readGmailPreview } from "@/lib/gmail/preview";
import {
  GmailPendingQueue,
  type PendingGmailTransaction,
} from "@/components/transactions/gmail-pending-queue";
import { isStagingAutoLoginAllowed } from "@/lib/auth/staging-email-login";
import { GmailSyncBar } from "@/components/transactions/gmail-sync-bar";
import {
  ALL_MONTHS_PARAM,
  buildTransactionListQuery,
  computeMonthIncomeExpense,
  fetchActiveAccounts,
  fetchUsableCategories,
  groupTransactionsByDay,
  hasAnyTransaction,
  parseTransactionFilters,
  resolveListMonth,
  type CategoryRow,
  type TransactionFilters as TransactionFilterValues,
  type TransactionRow,
} from "@/lib/transactions";
import { accountTypeGlyph } from "@/components/dashboard/dashboard-account-card";
import { currentMonthParam, formatMonthLabel } from "@/lib/budgets";
import { AppHeader } from "@/components/layout/app-header";
import { PageContainer } from "@/components/layout/page-container";
import { TransactionFilters } from "@/components/finance/transaction-filters";
import { TransactionSearch } from "@/components/transactions/transaction-search";
import { ToastArrival } from "@/components/shared/toast-provider";
import { TransactionDayGroups } from "@/components/transactions/transaction-day-groups";
import { LedgerSummaryPill } from "@/components/transactions/ledger-summary-pill";
import type { TransactionRowView } from "@/components/transactions/transaction-ledger-row";
import {
  fetchBalanceAdjustments,
  type BalanceAdjustmentRowView,
} from "@/lib/account-balance-adjustments";
import { compareLedgerRows } from "@/lib/transactions/ledger-order";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { TransactionsLoading } from "@/app/(app)/transactions/loading";

type SearchParams = Record<string, string | string[] | undefined>;

export default function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <>
      <AppHeader
        title="Transaksi"
        className="mb-3 flex-col items-stretch gap-3 sm:mb-4 sm:flex-row sm:items-center"
        action={
          <Button asChild variant="outline" className="min-h-11 w-full sm:mt-3 sm:w-auto">
            <Link href="/transactions/recover">Pulihkan transaksi terhapus</Link>
          </Button>
        }
      />
      <PageContainer>
        <Suspense fallback={<TransactionsLoading />}>
          <TransactionsContent searchParams={searchParams} />
        </Suspense>
      </PageContainer>
    </>
  );
}

async function TransactionsContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // Reading the clock (token expiry check) before this point is flagged by
  // cacheComponents; connection() marks the rest as request-time work.
  await connection();

  const resolvedSearchParams = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The (app) layout already redirects unauthenticated users; this guard keeps
  // the query strictly scoped and avoids a crash if the session just expired.
  if (!user) {
    return (
      <TransactionsError message="Sesi berakhir. Silakan masuk kembali untuk melihat transaksi." />
    );
  }

  const parsedFilters = parseTransactionFilters(resolvedSearchParams);
  const rawAccount = resolvedSearchParams.account;
  const accountRequested = Boolean(
    (Array.isArray(rawAccount) ? rawAccount[0] : rawAccount)?.trim(),
  );

  // Accounts and categories populate the filter selects and resolve the id to
  // display name mappings below. The account filter (already UUID-validated)
  // is looked up by id + user_id, archived included, so only the user's own
  // account can ever narrow the list.
  const [accounts, incomeCategories, expenseCategories, accountLookup, gmailConnectionLookup] =
    await Promise.all([
      fetchActiveAccounts(supabase, user.id),
      fetchUsableCategories(supabase, user.id, "income"),
      fetchUsableCategories(supabase, user.id, "expense"),
      parsedFilters.account
        ? supabase
            .from("accounts")
            .select("id, name, account_type, is_archived")
            .eq("id", parsedFilters.account)
            .eq("user_id", user.id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from("email_connections")
        .select("email_address, status, last_synced_at")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  // A failed lookup must not present an unfiltered list as this account's
  // history, so it uses the same error state as the list query.
  if (accountLookup.error) {
    return (
      <TransactionsError message="Transaksi gagal dimuat. Periksa koneksi lalu coba lagi." />
    );
  }

  const filterAccount: FilterAccount | null = accountLookup.data ?? null;
  const filters = filterAccount ? parsedFilters : withoutAccount(parsedFilters);
  const accountNotFound = accountRequested && !filterAccount;

  // All months by default; explicit month filters still narrow the ledger.
  const currentMonth = currentMonthParam();
  const listMonth = resolveListMonth(filters);
  const budgetMode=resolvedSearchParams.budgetPeriod==="1"&&Boolean(listMonth)&&filters.type==="expense"&&Boolean(filters.category);
  const budgetPeriod=budgetMode?await loadIncomeBudgetPeriod(supabase,user.id,{month:listMonth!}).catch(()=>null):null;
  if(budgetMode&&!budgetPeriod)return <TransactionsError message="Periode anggaran gagal dimuat."/>;
  const monthLabel = budgetPeriod?budgetPeriodLabel(budgetPeriod.window):listMonth ? formatMonthLabel(listMonth) : null;
  // Preserve the selected month when navigating.
  const monthParam = listMonth ? filters.month : ALL_MONTHS_PARAM;
  // Search, type, account, and category: the filters besides the month.
  const otherFilters = withoutMonth(filters);
  const hasOtherFilter = Object.keys(otherFilters).length > 0;

  let transactions: TransactionRow[];
  try {
    transactions = await fetchAllPages((from, to) => buildTransactionListQuery(
      supabase, user.id,
      listMonth ? { ...otherFilters, month: listMonth } : otherFilters,
      budgetPeriod?.window,
    ).range(from, to));
  } catch {
    return <TransactionsError message="Transaksi gagal dimuat. Periksa koneksi lalu coba lagi." />;
  }

  // Audit entries are read separately from transactions: never mix their
  // amounts into the budget, income/expense summary or account balance math.
  let adjustments: BalanceAdjustmentRowView[];
  try {
    adjustments = await fetchBalanceAdjustments(
      supabase,
      user.id,
      listMonth ? { ...otherFilters, month: listMonth } : otherFilters,
    );
  } catch {
    // An unavailable audit ledger must not silently look like no adjustments.
    return <TransactionsError message="Riwayat penyesuaian saldo gagal dimuat. Coba lagi." />;
  }

  // Surface only unapproved Gmail drafts above the current unfiltered ledger.
  // The preview is read-only: pending email MUST NOT affect account totals or
  // month summary until the existing importDraft action records it.
  const showGmailQueue =
    !hasOtherFilter &&
    !accountRequested &&
    (listMonth === null || listMonth === currentMonth);

  const gmailPending = showGmailQueue
    ? await supabase
        .from("email_imports")
        .select("id, subject, received_at, parsed_preview", { count: "exact" })
        .eq("user_id", user.id)
        .eq("status", "pending")
        .order("received_at", { ascending: false, nullsFirst: false })
        // Render a three-row scroll window with up to 100 pending drafts available.
        .limit(100)
    : null;

  const pendingGmailRows: PendingGmailTransaction[] = (
    gmailPending?.data ?? []
  ).map((draft) => ({
    id: draft.id,
    subject: draft.subject,
    receivedAt: draft.received_at,
    preview: readGmailPreview(draft.parsed_preview),
  }));

  // Accessible even when there are no drafts or a ledger filter hides the queue.
  const gmailConnection = gmailConnectionLookup.data;
  const gmailSyncBar = gmailConnectionLookup.error ? (
    <p role="alert" className="text-body-sm text-on-surface-variant">
      Status koneksi Gmail gagal dimuat.{" "}
      <Link href="/settings/gmail" className="underline">Periksa pengaturan Gmail</Link>
    </p>
  ) : (
    <GmailSyncBar
      demo={isStagingAutoLoginAllowed() && !gmailConnection}
      connected={gmailConnection?.status === "active"}
      emailAddress={gmailConnection?.email_address ?? null}
      lastSyncedAt={gmailConnection?.last_synced_at ?? null}
    />
  );

  const gmailQueue = gmailPending?.error ? (
    <p role="alert" className="text-body-sm text-on-surface-variant">
      Draft Gmail belum bisa dimuat.{" "}
      <Link href="/settings/gmail" className="underline">
        Buka impor Gmail
      </Link>
    </p>
  ) : gmailPending?.count ? (
    <GmailPendingQueue drafts={pendingGmailRows} total={gmailPending.count} />
  ) : null;

  // Nothing listed and no filter besides the month. A user without any
  // transaction gets the first-run state; a user with transactions in other
  // months gets the empty-month state below, next to the month picker.
  const isFirstRun =
    transactions.length === 0 &&
    adjustments.length === 0 &&
    !hasOtherFilter &&
    (listMonth === null ||
      (await hasAnyTransaction(supabase, user.id)) === false);

  if (isFirstRun) {
    return (
      <div className="flex flex-col gap-6">
        <ToastArrival route="/transactions" />
        {accountNotFound ? <AccountNotFoundNotice /> : null}
        {gmailSyncBar}
        {gmailQueue}
        <LedgerEmptyState
          glyph="receipt_long"
          title="Belum ada transaksi"
          description="Catat pemasukan atau pengeluaran pertamamu untuk mulai melihat riwayat di sini."
          action={
            <Button asChild className="h-11">
              <Link href="/transactions/new">
                <Icon name="add" size={18} />
                Tambah transaksi
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  // Build id to name maps. Account names come from the active-accounts fetch
  // (plus the filtered account when it is archived); other archived accounts a
  // transaction may still reference are resolved by a small follow-up lookup
  // so the row never shows a blank account.
  const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));
  if (filterAccount && !accountNameById.has(filterAccount.id)) {
    accountNameById.set(filterAccount.id, filterAccount.name);
  }
  const missingAccountIds = new Set<string>();
  for (const t of transactions) {
    if (t.account_id && !accountNameById.has(t.account_id)) {
      missingAccountIds.add(t.account_id);
    }
    if (
      t.destination_account_id &&
      !accountNameById.has(t.destination_account_id)
    ) {
      missingAccountIds.add(t.destination_account_id);
    }
  }
  if (missingAccountIds.size > 0) {
    const { data: extraAccounts } = await supabase
      .from("accounts")
      .select("id, name")
      .eq("user_id", user.id)
      .in("id", Array.from(missingAccountIds));
    for (const a of extraAccounts ?? []) {
      accountNameById.set(a.id, a.name);
    }
  }

  // Category names: start from the usable income/expense lists, then fill any
  // referenced category not already present (e.g. an archived category).
  const categoryNameById = new Map<string, string>();
  for (const c of [...incomeCategories, ...expenseCategories]) {
    categoryNameById.set(c.id, c.name);
  }
  const missingCategoryIds = new Set<string>();
  for (const t of transactions) {
    if (t.category_id && !categoryNameById.has(t.category_id)) {
      missingCategoryIds.add(t.category_id);
    }
  }
  if (missingCategoryIds.size > 0) {
    const { data: extraCategories } = await supabase
      .from("categories")
      .select("id, name")
      .in("id", Array.from(missingCategoryIds));
    for (const c of (extraCategories ?? []) as Pick<
      CategoryRow,
      "id" | "name"
    >[]) {
      categoryNameById.set(c.id, c.name);
    }
  }

  const transactionRows: TransactionRowView[] = transactions.map((t) => ({
    ...t,
    accountName: t.account_id ? accountNameById.get(t.account_id) ?? null : null,
    destinationAccountName: t.destination_account_id
      ? accountNameById.get(t.destination_account_id) ?? null
      : null,
    categoryName: t.category_id
      ? categoryNameById.get(t.category_id) ?? null
      : null,
  }));

  // Merge only for presentation. Audit rows have their own immutable type and
  // cannot be opened through normal transaction edit/delete routes.
  const rows: Array<TransactionRowView | BalanceAdjustmentRowView> =
    [...transactionRows, ...adjustments].sort(compareLedgerRows);

  // Categories offered in the filter are the union of usable income + expense,
  // deduplicated, so the select lists each category once.
  const filterCategories = Array.from(
    new Map(
      [...incomeCategories, ...expenseCategories].map((c) => [c.id, c]),
    ).values(),
  );

  // Month summary pill: the month the list shows, or the current month while
  // every month is listed. It reuses the same income/expense math as the
  // dashboard and budget, so the totals line up (transfers excluded). A failed
  // compute degrades to a quiet notice instead of crashing the page.
  const summaryPeriod = budgetPeriod ?? await loadIncomeBudgetPeriod(supabase, user.id, filters.month && filters.month !== ALL_MONTHS_PARAM ? { month: filters.month } : {}).catch(() => null);
  let monthIncome = 0;
  let monthExpense = 0;
  let monthIncomplete = false;
  try {
    if (!summaryPeriod) throw new Error("Income period unavailable");
    const summary = await computeMonthIncomeExpense(
      supabase,
      user.id,
      summaryPeriod.month,
      summaryPeriod.window,
    );
    monthIncome = summary.income;
    monthExpense = summary.expense;
  } catch {
    monthIncomplete = true;
  }

  // Group the already-ordered rows into per-day sections (newest day first),
  // with real per-day net totals computed server-side from the same rows.
  const groups = groupTransactionsByDay(rows);

  // Account-only filter: the empty state names the account history instead of
  // a generic "no match".
  const accountOnlyFilter =
    filterAccount !== null &&
    Object.keys(otherFilters).length === 1 &&
    Boolean(otherFilters.account);
  const allMonthsHref = ledgerHref(otherFilters, ALL_MONTHS_PARAM);

  return (
    <div className="flex flex-col gap-6">
      <ToastArrival route="/transactions" />
      {accountNotFound ? <AccountNotFoundNotice /> : null}

      {filterAccount ? (
        <AccountFilterBanner
          account={filterAccount}
          clearHref={ledgerHref(withoutAccount(otherFilters), monthParam)}
        />
      ) : null}

      {budgetPeriod&&<div className="flex items-center justify-between gap-2 rounded-xl border border-outline-variant p-3 text-body-sm"><span>Periode anggaran: {budgetPeriodLabel(budgetPeriod.window)}</span><Link href={`/budget?month=${budgetPeriod.month}`} className="text-primary underline">Kembali ke Anggaran</Link></div>}
      <Button asChild variant="outline" className="h-11"><Link href="/transactions/debts">Utang &amp; piutang</Link></Button>
      <TransactionFilters
        accounts={accounts}
        categories={filterCategories}
        currentMonth={currentMonth}
        extraAccount={
          filterAccount?.is_archived
            ? { id: filterAccount.id, name: filterAccount.name }
            : null
        }
      />

      <LedgerSummaryPill
        income={monthIncome}
        expense={monthExpense}
        monthLabel={summaryPeriod ? budgetPeriodLabel(summaryPeriod.window) : "periode ini"}
        incomplete={monthIncomplete}
      />

      {gmailSyncBar}
      {gmailQueue}

      {/* Keep the highlighted search immediately above the dated transaction ledger. */}
      <TransactionSearch />

      {rows.length === 0 && !hasOtherFilter && monthLabel ? (
        // Empty month: the user has transactions, just not in this month.
        <LedgerEmptyState
          glyph="calendar_month"
          title={`Belum ada transaksi di ${monthLabel}`}
          description="Pilih bulan lain di atas atau tampilkan semua bulan."
          action={
            <Button asChild variant="outline" className="h-11">
              <Link href={allMonthsHref}>Tampilkan semua bulan</Link>
            </Button>
          }
        />
      ) : rows.length === 0 && accountOnlyFilter ? (
        <LedgerEmptyState
          glyph="receipt_long"
          title={
            monthLabel
              ? `Belum ada transaksi rekening ini di ${monthLabel}`
              : "Belum ada transaksi di rekening ini"
          }
          description={
            monthLabel
              ? "Pilih bulan lain di atas atau tampilkan semua bulan."
              : "Transaksi dari dan ke rekening ini akan muncul di sini."
          }
          action={
            <Button asChild variant="outline" className="h-11">
              {monthLabel ? (
                <Link href={allMonthsHref}>Tampilkan semua bulan</Link>
              ) : (
                <Link href={`/transactions?month=${ALL_MONTHS_PARAM}`}>
                  Lihat semua transaksi
                </Link>
              )}
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        // Filtered-empty: distinct from the first-run empty state. Names the
        // cause, offers the same search across every month, and a reset back
        // to the default view.
        <LedgerEmptyState
          glyph="search_off"
          title="Tidak ada transaksi ditemukan"
          description={
            monthLabel
              ? `Tidak ada transaksi yang cocok dengan filter atau pencarian di ${monthLabel}.`
              : "Tidak ada transaksi yang cocok dengan filter atau pencarian saat ini."
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {monthLabel ? (
                <Button asChild variant="outline" className="h-11">
                  <Link href={allMonthsHref}>Cari di semua bulan</Link>
                </Button>
              ) : null}
              <Button asChild variant="outline" className="h-11">
                <Link href="/transactions">Atur ulang filter</Link>
              </Button>
            </div>
          }
        />
      ) : (
        <TransactionDayGroups groups={groups} />
      )}
    </div>
  );
}

type FilterAccount = {
  id: string;
  name: string;
  account_type: string;
  is_archived: boolean;
};

// Copy of the filters without `account` (used when the requested account is
// invalid, unknown, or not the user's).
function withoutAccount(
  filters: TransactionFilterValues,
): TransactionFilterValues {
  const rest = { ...filters };
  delete rest.account;
  return rest;
}

// Copy of the filters without `month`, so the month scope is handled apart from
// search, type, account, and category.
function withoutMonth(
  filters: TransactionFilterValues,
): TransactionFilterValues {
  const rest = { ...filters };
  delete rest.month;
  return rest;
}

// /transactions URL for the given filters. `month` is the month param to set:
// a "YYYY-MM", "all", or undefined for the default all-month view.
function ledgerHref(filters: TransactionFilterValues, month?: string): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.type) params.set("type", filters.type);
  if (filters.account) params.set("account", filters.account);
  if (filters.category) params.set("category", filters.category);
  if (month) params.set("month", month);
  const query = params.toString();
  return query ? `/transactions?${query}` : "/transactions";
}

// Names the account the ledger is narrowed to and offers a real link out of
// that view. Server-rendered from the validated filter.
function AccountFilterBanner({
  account,
  clearHref,
}: {
  account: FilterAccount;
  clearHref: string;
}) {
  return (
    <section
      aria-labelledby="account-filter-heading"
      className="flex flex-col gap-2 rounded-xl bg-surface-container-lowest px-4 py-3 shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
          <Icon name={accountTypeGlyph(account.account_type)} size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2
            id="account-filter-heading"
            className="text-label-md text-on-surface-variant"
          >
            Riwayat transaksi
          </h2>
          <p
            className="truncate text-body-md font-medium text-on-surface"
            title={account.name}
          >
            {account.name}
            {account.is_archived ? " \u00b7 Diarsipkan" : ""}
          </p>
        </div>
        <Button asChild variant="outline" className="h-11 shrink-0">
          <Link
            href={clearHref}
            aria-label={`Hapus filter rekening ${account.name}`}
          >
            <Icon name="close" size={18} />
            Hapus filter
          </Link>
        </Button>
      </div>
      {/* Full-width caption so it never squeezes into the narrow name column
          at 320px. */}
      <p className="text-label-xs text-on-surface-variant">
        Ringkasan bulan tetap menghitung semua rekening.
      </p>
    </section>
  );
}

function AccountNotFoundNotice() {
  return (
    <p
      role="status"
      className="rounded-lg bg-surface-container-low px-3 py-2 text-body-sm text-on-surface-variant"
    >
      Rekening pada tautan ini tidak ditemukan. Menampilkan transaksi semua
      rekening.
    </p>
  );
}

// Stitch empty state (Material Symbols, Calm Ledger tokens). Kept local to this
// screen so the shared lucide-based EmptyState API stays untouched for other
// callers.
function LedgerEmptyState({
  glyph,
  title,
  description,
  action,
}: {
  glyph: string;
  title: string;
  description: string;
  action: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
        <Icon name={glyph} size={24} />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-title-md font-medium text-on-surface">{title}</p>
        <p className="max-w-xs text-body-sm text-on-surface-variant">
          {description}
        </p>
      </div>
      {action}
    </div>
  );
}

function TransactionsError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-4 py-10 text-center"
    >
      <p className="max-w-xs text-body-sm text-on-surface-variant">{message}</p>
      <Button asChild variant="outline" className="h-11">
        <Link href="/transactions">Muat ulang</Link>
      </Button>
    </div>
  );
}

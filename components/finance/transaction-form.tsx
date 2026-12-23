"use client";

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { AccountForm } from "@/components/finance/account-form";
import { createAccount } from "@/app/(app)/accounts/actions";
import { useToast } from "@/components/shared/toast-provider";
import { isDebtOpeningType, jakartaDate } from "@/lib/transactions/debt-lifecycle";

import {
  isTransactionType,
  type AccountRow,
  type CategoryRow,
} from "@/lib/transactions";
import type {
  TransactionFormInput,
  ActionResult,
} from "@/app/(app)/transactions/actions";
import { FREQUENCIES } from "@/lib/recurring";
import { createUserCategory } from "@/app/(app)/transactions/category-actions";
import {
  formatTransactionAmountInput,
  parseTransactionAmountInput,
  transactionAmountInputFromValue,
} from "@/lib/transaction-amount-input";
import { addIdrAmounts, isValidTransactionIdrAmount, normalizeIdrDecimalKey } from "@/lib/idr-money";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { TransactionDateField } from "@/components/transactions/transaction-date-field";
import { Label } from "@/components/ui/label";
import { TransactionTypeSwitcher } from "@/components/transactions/transaction-type-switcher";
import { TransactionFieldRow } from "@/components/transactions/transaction-field-row";
import { TransactionSelect } from "@/components/transactions/transaction-select";
import { SplitFields, newParticipant, toBill, type SplitDraft } from "@/components/transactions/split-fields";
import { splitAmounts, validNames } from "@/lib/transactions/split-bill";
import { ToggleSwitch } from "@/components/transactions/toggle-switch";
import {
  SelectionScreen,
  TransactionCategoryScreen,
  TransactionDuplicateScreen,
  type DuplicateTransaction,
} from "@/components/transactions/transaction-selection-screens";
import { isValidTransactionDate, shiftTransactionDate } from "@/lib/transaction-date-navigation";

export interface TransactionFormInitialValues {
  transaction_type: string;
  amount: number;
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  transaction_at: string;
  description: string | null;
  merchant: string | null;
}

interface TransactionFormProps {
  mode: "create" | "edit";
  action: (input: TransactionFormInput) => Promise<ActionResult>;
  accounts: AccountRow[];
  incomeCategories: CategoryRow[];
  expenseCategories: CategoryRow[];
  initialValues?: TransactionFormInitialValues;
  groupEdit?: {id:string; revision:number; due:string; draft:SplitDraft};
  defaultTransactionDate?: string;
  // Retained for compatibility with existing callers; the ledger now defaults to all months.
  currentMonth: string;
  // Gmail approval reuses this exact responsive form instead of a separate
  // limited form; only the server action differs. Gmail has no recurring API.
  allowRecurring?: boolean;
  allowDebt?: boolean;
  allowAccountCreation?: boolean;
  submitText?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
  recentTransactions?: DuplicateTransaction[];
}

type FieldErrors = Partial<
  Record<
    | "amount"
    | "account_id"
    | "category_id"
    | "destination_account_id"
    | "transaction_type"
    | "transaction_at"
    | "frequency"
    | "end_date"
    | "debt_due_date"
    | "split"
    | "merchant",
    string
  >
>;

// Existing transactions and Gmail drafts retain their supplied date;
// invalid dates must still be selected explicitly.
function toDateInputValue(value: string | undefined): string {
  if (!value) return "";
  if (isValidTransactionDate(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return jakartaDate(date);
}

const addAccountButtonClass =
  "flex min-h-12 shrink-0 items-center gap-2 rounded-full border px-4 text-body-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring self-start border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container disabled:pointer-events-none disabled:opacity-50";

export function TransactionForm({
  mode,
  action,
  accounts: initialAccounts,
  incomeCategories,
  expenseCategories,
  initialValues,
  groupEdit,
  defaultTransactionDate,
  allowRecurring = true,
  allowDebt = false,
  allowAccountCreation = false,
  submitText,
  onSuccess,
  onCancel,
  recentTransactions = [],
}: TransactionFormProps) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const savedForExit = useRef(false);
  const busy = isPending || leaving;
  // Reuse across retries. A failed network response cannot cause a second
  // recurring charge if the first request actually committed on the server.
  const manualRequestId = useRef<string | null>(null);
  const recurringRequestId = useRef<string | null>(null);

  const [createdAccounts, setCreatedAccounts] = useState<AccountRow[]>([]);
  const accounts = useMemo(() => [
    ...initialAccounts,
    ...createdAccounts.filter(account => !initialAccounts.some(existing => existing.id === account.id)),
  ], [initialAccounts, createdAccounts]);

  const initialType: string =
    initialValues && isTransactionType(initialValues.transaction_type)
      ? initialValues.transaction_type
      : "expense";

  const [transactionType, setTransactionType] = useState<string>(initialType);
  // Round-trip sen from an existing transaction (e.g. 0.41 -> "0,41").
  const [amountInput, setAmountInput] = useState(
    initialValues
      ? transactionAmountInputFromValue(initialValues.amount)
      : mode === "create"
        ? "0"
        : "",
  );
  const [accountId, setAccountId] = useState(
    initialValues?.account_id ?? accounts[0]?.id ?? "",
  );
  const [categoryId, setCategoryId] = useState(
    initialValues?.category_id ?? "",
  );
  const [createdCategories, setCreatedCategories] = useState<
    Array<Pick<CategoryRow, "id" | "name" | "category_type">>
  >([]);
  const [, setShowCategoryCreator] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryCreateError, setCategoryCreateError] = useState<string | null>(null);
  const [categoryCreating, setCategoryCreating] = useState(false);
  const [destinationAccountId, setDestinationAccountId] = useState(
    initialValues?.destination_account_id ?? "",
  );
  const [transactionAt, setTransactionAt] = useState(
    mode === "create" && !initialValues
      ? toDateInputValue(defaultTransactionDate)
      : toDateInputValue(initialValues?.transaction_at),
  );
  const [description, setDescription] = useState(
    initialValues?.description ?? "",
  );
  const [merchant, setMerchant] = useState(initialValues?.merchant ?? "");
  const [debtDueDate,setDebtDueDate] = useState(groupEdit?.due ?? "");
  const debtDueId = useId();
  const debtRequestId = useRef<string|null>(null);
  const isDebt = allowDebt && mode==="create" && isDebtOpeningType(transactionType);

  // Recurrence is create-only. Monthly is the common default for gajian/tagihan.
  // By default the schedule has no end date (see `indefinite` below); the user
  // can instead pick a Berakhir date. interval_count is fixed at 1 (no interval
  // field).
  const isCreate = mode === "create";
  const [split, setSplit] = useState<SplitDraft | null>(groupEdit?.draft ?? null);
  const splitId = useId();
  const splitKey = useRef<string | null>(null);
  const canCreateRecurring = isCreate && allowRecurring && !isDebt && !split;
  const [recurring, setRecurring] = useState(false);
  const [frequency, setFrequency] = useState<string>("monthly");
  // Indefinite defaults to checked: it preserves today's behaviour (the create
  // flow stored end_date = null) and matches the common "berulang sampai waktu
  // yang tidak ditentukan" case. The Berakhir field only appears, and is only
  // required, when the user opts into a bounded schedule.
  const [indefinite, setIndefinite] = useState(true);
  const [endDate, setEndDate] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  type Screen = "category" | "duplicate" | "account-source" | "account-destination";
  const [activeScreen, setActiveScreen] = useState<Screen | null>(null);
  const activeScreenRef = useRef<Screen | null>(null);
  const accountCreateAttempt = useRef(0);
  const [accountAttempt, setAccountAttempt] = useState(0);
  const [duplicateSource, setDuplicateSource] = useState<string | null>(null);

  // A picker behaves as a separate full-screen page without unmounting the form
  // or losing the amount, account, merchant and recurrence inputs. Browser Back
  // closes it as well as the visible back button.
  useEffect(() => {
    const onPopState = () => { activeScreenRef.current = null; setActiveScreen(null); };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!activeScreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSelectionScreen();
    };
    window.addEventListener("keydown", onEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onEscape);
    };
  }, [activeScreen]);

  function openSelectionScreen(screen: Screen) {
    activeScreenRef.current = screen;
    if (screen === "account-source" || screen === "account-destination") {
      accountCreateAttempt.current += 1;
      setAccountAttempt(accountCreateAttempt.current);
    }
    setActiveScreen(screen);
    window.history.pushState({ budgetkuPicker: screen }, "",
      screen === "category" ? "#pilih-kategori" : screen === "duplicate" ? "#duplikat-transaksi" : "#tambah-rekening");
  }

  function closeSelectionScreen() {
    if (!activeScreen) return;
    activeScreenRef.current = null;
    setActiveScreen(null);
    if (window.history.state?.budgetkuPicker) {
      window.history.back();
    }
  }

  const amountId = useId();
  const typeLabelId = useId();
  const accountFieldId = useId();
  const categoryFieldId = useId();
  const destinationFieldId = useId();
  const dateId = useId();
  const dateErrId = useId();
  const descriptionId = useId();
  const merchantId = useId();
  const amountErrId = useId();
  const accountErrId = useId();
  const categoryErrId = useId();
  const destinationErrId = useId();
  const recurringId = useId();
  const recurringHelpId = useId();
  const frequencyId = useId();
  const frequencyErrId = useId();
  const indefiniteId = useId();
  const indefiniteHelpId = useId();
  const endDateId = useId();
  const endDateErrId = useId();

  const isTransfer = transactionType === "transfer";
  const isIncome = transactionType === "income";

  // Category options follow the selected direction. Transfers have no category.
  const baseCategoryOptions = isIncome ? incomeCategories : expenseCategories;
  const categoryOptions = [
    ...baseCategoryOptions,
    ...createdCategories.filter((category) =>
      category.category_type === (isIncome ? "income" : "expense") &&
      !baseCategoryOptions.some((existing) => existing.id === category.id),
    ),
  ];

  // Transfer pickers exclude each other's selected account. Other transaction types show all source accounts.
  const accountNames = useMemo(
    () => Object.fromEntries(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );
  const categoryNames = useMemo(
    () => Object.fromEntries(
      [...incomeCategories, ...expenseCategories, ...createdCategories]
        .map((category) => [category.id, category.name]),
    ),
    [incomeCategories, expenseCategories, createdCategories],
  );

  // Put accounts created in this draft first so the selected chip is visible,
  // without changing the default account used by the transaction reset.
  const pickerAccounts = useMemo(() => {
    const newestIds = [...createdAccounts].reverse().map(account => account.id);
    const latest = newestIds.flatMap(id => accounts.filter(account => account.id === id));
    return [...latest, ...accounts.filter(account => !newestIds.includes(account.id))];
  }, [accounts, createdAccounts]);
  const sourceOptions = useMemo(
    () => isTransfer ? pickerAccounts.filter((a) => a.id !== destinationAccountId) : pickerAccounts,
    [pickerAccounts, isTransfer, destinationAccountId],
  );
  const destinationOptions = useMemo(
    () => pickerAccounts.filter((a) => a.id !== accountId),
    [pickerAccounts, accountId],
  );
  const sourcePickerRef = useRef<HTMLDivElement>(null);
  const destinationPickerRef = useRef<HTMLDivElement>(null);

  // Type-dependent hero label. Transfer has no income/expense direction.
  const amountLabel = split ? "Total patungan" : isDebt
    ? transactionType === "debt" ? "Nominal Utang" : "Nominal Piutang"
    : isIncome
    ? "Nominal Pemasukan"
    : isTransfer
      ? "Nominal Transfer"
      : "Nominal Pengeluaran";

  // Presets change only the displayed value, never the unit or scale.
  function addPreset(delta: number) {
    const current = parseTransactionAmountInput(amountInput) ?? 0;
    const next = addIdrAmounts(current, delta);
    if (!isValidTransactionIdrAmount(next)) {
      setFieldErrors((prev) => ({ ...prev, amount: "Nominal terlalu besar." }));
      return;
    }
    setAmountInput(transactionAmountInputFromValue(next));
    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
  }

  function handleAmountChange(raw: string) {
    // Indonesian separators: dot for thousands, comma for at most two sen.
    raw = normalizeIdrDecimalKey(raw, amountInput);
    if (!/^[0-9.,]*$/.test(raw) ||
        (raw.match(/,/g) ?? []).length > 1 ||
        (raw.includes(",") && raw.split(",")[1].replace(/\D/g, "").length > 2)) return;
    setAmountInput(formatTransactionAmountInput(raw, amountInput));
    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
  }

  function resetAmount() {
    setAmountInput("");
  }

  function handleDuplicatePick(original: DuplicateTransaction) {
    if (!isTransactionType(original.transaction_type)) return;
    setTransactionType(original.transaction_type);
    setSplit(null);
    setDebtDueDate("");
    setAmountInput(transactionAmountInputFromValue(original.amount));

    // Archived/deleted accounts cannot be silently reused.
    const sourceExists = accounts.some((account) => account.id === original.account_id);
    setAccountId(sourceExists ? original.account_id : "");
    const destExists = accounts.some(
      (account) => account.id === original.destination_account_id,
    );
    setDestinationAccountId(
      original.transaction_type === "transfer" && sourceExists && destExists &&
        original.destination_account_id !== original.account_id
        ? original.destination_account_id ?? "" : "",
    );

    const eligibleCategories =
      original.transaction_type === "income" ? incomeCategories : expenseCategories;
    const categoryExists = eligibleCategories.some(
      (category) => category.id === original.category_id,
    ) || createdCategories.some(
      (category) => category.id === original.category_id &&
        category.category_type === original.transaction_type,
    );
    setCategoryId(original.transaction_type !== "transfer" && categoryExists
      ? original.category_id ?? "" : "");
    setMerchant(original.merchant ?? "");
    setDescription(original.description ?? "");

    // A duplicate is a new entry, not a copy of the original date.
    setTransactionAt(jakartaDate(new Date()));
    setRecurring(false);
    setFrequency("monthly");
    setIndefinite(true);
    setEndDate("");
    recurringRequestId.current = null;
    setFieldErrors({});
    setFormError(null);
    setDuplicateSource(original.merchant?.trim() || "Transaksi sebelumnya");
    closeSelectionScreen();
  }

  const PRESETS = [
    { label: "+20rb", delta: 20000 },
    { label: "+50rb", delta: 50000 },
    { label: "+100rb", delta: 100000 },
  ] as const;

  // Switching type clears the fields that no longer apply so a hidden value is
  // never submitted (mirrors the server, which nulls them anyway).
  function handleTypeChange(nextType: string) {
    if (categoryCreating) return;
    if (nextType !== "expense" && split) {
      setSplit(null);
      setDebtDueDate("");
    }
    setTransactionType(nextType);
    if (isDebtOpeningType(nextType) || isDebt) { setRecurring(false); setDebtDueDate(""); setCategoryId(""); setDestinationAccountId(""); }
    setShowCategoryCreator(false);
    setNewCategoryName("");
    setCategoryCreateError(null);
    setFieldErrors((prev) => ({
      ...prev,
      category_id: undefined,
      destination_account_id: undefined,
      transaction_type: undefined,
    }));
    if (nextType === "transfer") {
      setCategoryId("");
    } else {
      setDestinationAccountId("");
      if (nextType !== transactionType) setCategoryId("");
    }
  }

  async function handleCreateCategory() {
    const name = newCategoryName.trim();
    if (!name) {
      setCategoryCreateError("Nama kategori wajib diisi.");
      return;
    }
    if (categoryCreating || isTransfer) return;
    const direction = isIncome ? "income" : "expense";
    setCategoryCreateError(null);
    setCategoryCreating(true);
    try {
      const result = await createUserCategory({ name, category_type: direction });
      if (!result.ok) {
        setCategoryCreateError(result.message);
        toast({ tone: "error", message: result.message });
        return;
      }
      setCreatedCategories((current) =>
        current.some((category) => category.id === result.category.id)
          ? current
          : [...current, result.category],
      );
      setCategoryId(result.category.id);
      setFieldErrors((current) => ({ ...current, category_id: undefined }));
      setShowCategoryCreator(false);
      setNewCategoryName("");
      closeSelectionScreen();
      toast({ tone: "success", message: "Kategori berhasil ditambahkan." });
    } catch {
      setCategoryCreateError("Kategori belum tersimpan. Coba lagi.");
      toast({ tone: "error", message: "Kategori belum tersimpan. Coba lagi." });
    } finally {
      setCategoryCreating(false);
    }
  }

  function handleAccountChange(nextAccountId: string) {
    setAccountId(nextAccountId);
    setFieldErrors(prev => ({ ...prev, account_id: undefined, destination_account_id: undefined }));
    // If the source now equals the destination, clear the destination so the
    // user re-picks a valid target.
    if (nextAccountId === destinationAccountId) {
      setDestinationAccountId("");
    }
  }

  function handleCreatedAccount(account: AccountRow, screen: Screen, attempt: number) {
    setCreatedAccounts(previous => previous.some(existing => existing.id === account.id) ? previous : [...previous, account]);
    if (activeScreenRef.current !== screen || accountCreateAttempt.current !== attempt) return;
    if (screen === "account-destination") {
      setDestinationAccountId(account.id);
      setFieldErrors(prev => ({ ...prev, destination_account_id: undefined }));
      destinationPickerRef.current?.scrollTo({ left: 0 });
    } else {
      handleAccountChange(account.id);
      sourcePickerRef.current?.scrollTo({ left: 0 });
    }
    closeSelectionScreen();
  }

  // Client-side validation mirroring validate() in actions.ts so errors show
  // inline before the request; the server still re-checks everything.
  function validateClient(transactionAt: string, debtDueDate: string): {
    errors: FieldErrors;
    input: TransactionFormInput | null;
  } {
    const errors: FieldErrors = {};

    const amount = parseTransactionAmountInput(amountInput);
    if (!isValidTransactionIdrAmount(amount)) {
      errors.amount = "Nominal harus positif, maksimal Rp1 triliun dan 2 angka desimal.";
    }

    if (!isValidTransactionDate(transactionAt)) {
      errors.transaction_at = "Pilih tanggal transaksi terlebih dahulu."
    }

    if (!accountId) {
      errors.account_id = "Pilih rekening sumber.";
    }

    if (!isTransactionType(transactionType) && !isDebt) {
      errors.transaction_type = "Pilih jenis transaksi yang tersedia.";
    }

    if (transactionType === "income" || transactionType === "expense") {
      if (!categoryId) {
        errors.category_id = "Pilih kategori transaksi.";
      }
    }

    if (transactionType === "transfer") {
      if (!destinationAccountId) {
        errors.destination_account_id = "Pilih rekening tujuan.";
      } else if (destinationAccountId === accountId) {
        errors.destination_account_id =
          "Rekening tujuan harus berbeda dari rekening sumber.";
      }
    }

    if (split) {
      const bill = toBill(split);
      if (bill.people.some(p => p.due && (!isValidTransactionDate(p.due) || p.due < transactionAt))) {
        errors.split = "Tanggal peserta tidak boleh sebelum transaksi.";
      } else if (!validNames(bill)) errors.split = "Isi nama yang berbeda untuk setiap peserta.";
      else if (split.mode === "manual" && split.people.some(p => p.rejected)) {
        errors.split = "Periksa lagi nominal yang melewati batas.";
      } else if (!splitAmounts(amount ?? 0, bill)) {
        errors.split = split.mode === "manual"
          ? "Isi porsi tiap teman lebih dari nol tanpa melebihi total patungan."
          : "Total patungan terlalu kecil untuk dibagi rata.";
      }
    }
    if (isDebt || split) {
      if (isDebt && (!merchant.trim() || merchant.trim().length>200)) errors.merchant = "Isi nama pihak yang terkait.";
      if (!isValidTransactionDate(debtDueDate) || (isValidTransactionDate(transactionAt) && debtDueDate < transactionAt)) errors.debt_due_date = "Pilih tanggal estimasi yang tidak mendahului tanggal transaksi.";
      if (transactionAt > jakartaDate(new Date())) errors.transaction_at = "Tanggal transaksi tidak boleh setelah hari ini.";
    }
    if (canCreateRecurring && recurring) {
      if (!frequency) {
        errors.frequency = "Pilih frekuensi yang tersedia.";
      }
      // Mirrors the server: only a bounded schedule needs an end date, and it
      // cannot fall before the transaction date (the recurrence start).
      if (!indefinite) {
        if (!endDate) {
          errors.end_date = "Tanggal berakhir wajib diisi.";
        } else if (endDate < transactionAt) {
          errors.end_date =
            "Tanggal berakhir tidak boleh sebelum tanggal transaksi.";
        }
      }
    }

    if (Object.keys(errors).length > 0 || amount === null) {
      return { errors, input: null };
    }

    const trimmedDescription = description.trim();
    const trimmedMerchant = merchant.trim();
    const useRecurring = canCreateRecurring && recurring;

    return {
      errors,
      input: {
        transaction_type: transactionType,
        amount,
        account_id: accountId,
        category_id: isTransfer || isDebt ? null : categoryId,
        destination_account_id: isTransfer ? destinationAccountId : null,
        transaction_at: transactionAt,
        description: trimmedDescription.length > 0 ? trimmedDescription : null,
        merchant: trimmedMerchant.length > 0 ? trimmedMerchant : null,
        recurring: useRecurring,
        groupId: groupEdit?.id,
        revision: groupEdit?.revision,
        split: split ? toBill(split) : undefined,
        debt_due_date: isDebt || split ? debtDueDate : undefined,
        idempotency_key: split ? (splitKey.current ??= crypto.randomUUID()) : isDebt ? (debtRequestId.current ??= crypto.randomUUID())
          : useRecurring ? (recurringRequestId.current ??= crypto.randomUUID())
          : mode === "create" ? (manualRequestId.current ??= crypto.randomUUID()) : undefined,
        frequency: useRecurring ? frequency : null,
        interval_count: useRecurring ? 1 : null,
        recurring_indefinite: useRecurring ? indefinite : undefined,
        end_date: useRecurring && !indefinite ? endDate : null,
      },
    };
  }

  // Only reset a confirmed create when staying to record another transaction,
  // or when a successfully exited form is shown again by the route cache.
  function resetAfterSuccessfulCreate() {
    setTransactionType("expense");
    setAmountInput("0");
    setAccountId(accounts[0]?.id ?? "");
    setCategoryId("");
    setDestinationAccountId("");
    setTransactionAt(jakartaDate(new Date()));
    setDescription("");
    setMerchant("");
    setDebtDueDate("");
    manualRequestId.current = null;
    debtRequestId.current = null;
    setSplit(null);
    splitKey.current = null;
    setRecurring(false);
    setFrequency("monthly");
    setIndefinite(true);
    setEndDate("");
    recurringRequestId.current = null;
    setShowCategoryCreator(false);
    setNewCategoryName("");
    setCategoryCreateError(null);
    setFieldErrors({});
    setFormError(null);
    setDuplicateSource(null);
  }

  const resetOnReopen = useEffectEvent(() => {
    if (!savedForExit.current) {
      // Static/testing callers may omit a server-provided date. Initialize
      // only fresh manual forms, never change an edit or Gmail draft date.
      if (mode === "create" && !initialValues && !transactionAt) {
        setTransactionAt(jakartaDate(new Date()));
      }
      return;
    }
    savedForExit.current = false;
    if (mode === "create" && !initialValues) resetAfterSuccessfulCreate();
    setLeaving(false);
  });
  useLayoutEffect(() => { resetOnReopen(); }, []);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || savedForExit.current) return;
    const addAnother = mode === "create" && allowRecurring &&
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("data-add-another") === "true";
    setFormError(null);

    // Read the real native date controls at submit time, including a value
    // just committed by the iOS date picker before React has rerendered.
    const data = new FormData(e.currentTarget);
    const actualDate = String(data.get("transaction_at") ?? "");
    const actualDueDate = String(data.get("debt_due_date") ?? "") ||
      (split?.people.every(p=>p.due) ? split.people[0]?.due ?? "" : "");
    setTransactionAt(actualDate);
    if (isDebt || split) setDebtDueDate(actualDueDate);
    const { errors, input } = validateClient(actualDate, actualDueDate);
    setFieldErrors(errors);
    if (!input) {
      toast({ tone: "error", message: "Periksa kembali isian transaksi." });
      return;
    }

    startTransition(async () => {
      let result: ActionResult;
      try { result = await action(input); } catch {
        const message = "Hasil penyimpanan belum dapat dipastikan. Periksa riwayat transaksi sebelum mencoba lagi.";
        setFormError(message);
        toast({ tone: "error", message });
        return;
      }
      if (result.ok) {
        const message = mode === "create" ? "Transaksi berhasil dicatat." : "Perubahan transaksi berhasil disimpan.";
        if (addAnother && !onSuccess) {
          resetAfterSuccessfulCreate();
          toast({ tone: "success", message });
          router.refresh();
          return;
        }
        // Keep the filled form intact while the ledger loads, and prevent a
        // second submit during exit. The ledger releases the queued toast.
        savedForExit.current = true;
        setLeaving(true);
        toast({ tone: "success", message, afterRoute: "/transactions" });
        if (onSuccess) onSuccess();
        else router.replace("/transactions");
        return;
      }
      if (result.fieldErrors) {
        setFieldErrors(result.fieldErrors as FieldErrors);
      }
      setFormError(result.message);
      toast({ tone: "error", message: result.message });
    });
  }

  const merchantField = (
    <TransactionFieldRow icon="store" htmlFor={merchantId} label={isDebt ? (transactionType==="debt"?"Pinjam dari":"Dipinjamkan kepada") : "Toko"} error={fieldErrors.merchant ? <p role="alert" className="text-body-sm text-expense">{fieldErrors.merchant}</p> : null}>
      <Input
        id={merchantId}
        value={merchant}
        onChange={(e) => setMerchant(e.target.value)}
        className="h-11"
        placeholder={isDebt ? "Nama orang atau pihak" : "Opsional, misal: Kopi Kenangan"}
        autoComplete="off"
      />
    </TransactionFieldRow>
  );

  const submitLabel = submitText ?? (mode === "create" ? "Simpan & selesai" : "Simpan perubahan");

  return (
    <>
      <form
        onSubmit={handleSubmit}
        className="flex w-full min-w-0 max-w-full flex-col gap-4"
        noValidate
        inert={activeScreen !== null}
        aria-hidden={activeScreen !== null}
      >
        <div className="flex flex-col gap-2">
          <span id={typeLabelId} className="sr-only">Jenis transaksi</span>
          {!groupEdit && <TransactionTypeSwitcher
            value={transactionType}
            onChange={handleTypeChange}
            labelId={typeLabelId}
            allowDebt={allowDebt && isCreate}
          />}
          {fieldErrors.transaction_type ? (
            <p role="alert" className="text-body-sm text-expense">
              {fieldErrors.transaction_type}
            </p>
          ) : null}
        </div>

        {/* The amount and date navigator share the prominent primary surface. */}
        <section className="min-w-0 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
          <div className="flex min-h-16 items-center justify-between gap-1 border-b border-outline-variant px-2 py-2">
            <button
              type="button"
              onClick={() => setTransactionAt((date) => shiftTransactionDate(date, -1))}
              disabled={!transactionAt || busy}
              aria-label="Tanggal sebelumnya"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="chevron_left" size={24} />
            </button>
            <div className="flex min-w-0 flex-1 flex-col items-center gap-0.5">
              <Label htmlFor={dateId} className="text-label-xs text-on-surface-variant">
                Tanggal transaksi
              </Label>
              <TransactionDateField
                id={dateId}
                name="transaction_at"
                variant="navigator"
                value={transactionAt}
                required
                disabled={busy}
                max={isDebt || split ? jakartaDate(new Date()) : undefined}
                aria-invalid={Boolean(fieldErrors.transaction_at)}
                aria-describedby={fieldErrors.transaction_at ? dateErrId : undefined}
                placeholder="Pilih tanggal"
                onDateChange={(value) => { setTransactionAt(value); setFieldErrors(prev => ({ ...prev, transaction_at: undefined })); }}
                className="max-w-[13rem]"
              />
            </div>
            <button
              type="button"
              onClick={() => setTransactionAt((date) => shiftTransactionDate(date, 1))}
              disabled={!transactionAt || busy}
              aria-label="Tanggal berikutnya"
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="chevron_right" size={24} />
            </button>
          </div>

          {fieldErrors.transaction_at && <p id={dateErrId} role="alert" className="px-3 pt-2 text-center text-body-sm text-expense">{fieldErrors.transaction_at}</p>}
          <div className="flex min-w-0 flex-col gap-4 px-4 py-7">
            <Label htmlFor={amountId} className="text-center text-label-md text-on-surface-variant">
              {amountLabel}
            </Label>
            <div className="flex w-full min-w-0 items-baseline justify-center gap-2">
              <span aria-hidden className="shrink-0 text-title-lg md:text-2xl lg:text-3xl font-semibold text-on-surface-variant">
                Rp
              </span>
              <Input
                id={amountId}
                type="text"
                value={amountInput}
                onChange={(event) => handleAmountChange(event.target.value)}
                onFocus={(event) => {
                  if (amountInput === "0") event.currentTarget.select();
                }}
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                pattern="[0-9.,]*"
                style={{ width: `${Math.max(1, amountInput.length) + 0.5}ch` }}
                className="h-auto min-w-[1.5ch] max-w-[calc(100%-3.5rem)] flex-none border-0 bg-transparent p-0 text-left text-[clamp(2.5rem,13vw,4.25rem)] md:text-5xl lg:text-6xl font-bold leading-[1.05] tracking-tight tabular-nums shadow-none focus-visible:ring-0"
                placeholder="0"
                aria-invalid={fieldErrors.amount ? true : undefined}
                aria-describedby={fieldErrors.amount ? amountErrId : undefined}
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => addPreset(preset.delta)}
                  className="flex min-h-11 items-center rounded-full bg-surface-container-low px-3 text-body-sm font-medium text-on-surface transition-colors hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={resetAmount}
                className="flex min-h-11 items-center rounded-full px-3 text-body-sm font-medium text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Reset
              </button>
            </div>
            {fieldErrors.amount ? (
              <p id={amountErrId} role="alert" className="text-center text-body-sm text-expense">
                {fieldErrors.amount}
              </p>
            ) : null}
          </div>
        </section>

        {isCreate && allowRecurring && !isDebt ? (
          <button
            type="button"
            onClick={() => openSelectionScreen("duplicate")}
            className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/10 px-4 text-left text-body-md font-medium text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon name="content_copy" size={20} className="shrink-0 text-primary" />
              <span>{duplicateSource ? `Disalin dari ${duplicateSource}` : "Duplikat transaksi sebelumnya"}</span>
            </span>
            <Icon name="chevron_right" size={22} className="shrink-0 text-on-surface-variant" />
          </button>
        ) : null}

      {/* Field rows grouped in one card with dividers. Every control keeps its
          existing value/onChange/id/aria wiring and show-hide conditionals. */}
      <div className="flex min-w-0 max-w-full flex-col divide-y divide-border rounded-xl bg-surface-container-lowest shadow-sm">
        <TransactionFieldRow
          icon="account_balance_wallet"
          labelId={accountFieldId}
          label={isTransfer ? "Dari rekening" : "Rekening"}
          error={fieldErrors.account_id ? (
            <p id={accountErrId} role="alert" className="text-body-sm text-expense">
              {fieldErrors.account_id}
            </p>
          ) : null}
        >
          <div
            ref={sourcePickerRef}
            role="group"
            aria-labelledby={accountFieldId}
            aria-describedby={fieldErrors.account_id ? accountErrId : undefined}
            className="-mx-1 flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain px-1 pb-2 [scrollbar-width:thin]"
          >
            {sourceOptions.map((account) => {
              const selected = accountId === account.id;
              return (
                <button
                  key={account.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleAccountChange(account.id)}
                  className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border px-4 text-body-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container"
                  }`}
                >
                  <Icon name="account_balance_wallet" size={20} />
                  {account.name}
                </button>
              );
            })}
          </div>
          {allowAccountCreation && (
            <button type="button" className={addAccountButtonClass} disabled={busy}
              onClick={() => openSelectionScreen("account-source")}>
              <Icon name="add" size={20} />
              Tambah rekening
            </button>
          )}
        </TransactionFieldRow>

        {isTransfer ? (
          <TransactionFieldRow
            icon="sync_alt"
            labelId={destinationFieldId}
            label="Rekening tujuan"
            error={
              fieldErrors.destination_account_id ? (
                <p
                  id={destinationErrId}
                  role="alert"
                  className="text-body-sm text-expense"
                >
                  {fieldErrors.destination_account_id}
                </p>
              ) : null
            }
          >
          <div
            ref={destinationPickerRef}
            role="group"
            aria-labelledby={destinationFieldId}
            aria-describedby={fieldErrors.destination_account_id ? destinationErrId : undefined}
            className="-mx-1 flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain px-1 pb-2 [scrollbar-width:thin]"
          >
            {destinationOptions.map((account) => {
              const selected = destinationAccountId === account.id;
              return (
                <button
                  key={account.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={busy}
                  onClick={() => { setDestinationAccountId(account.id); setFieldErrors(prev => ({ ...prev, destination_account_id: undefined })); }}
                  className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full border px-4 text-body-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container"
                  }`}
                >
                  <Icon name="account_balance_wallet" size={20} />
                  {account.name}
                </button>
              );
            })}
          </div>
            {allowAccountCreation && (
              <button type="button" className={addAccountButtonClass} disabled={busy}
                aria-label="Tambah rekening tujuan" onClick={() => openSelectionScreen("account-destination")}>
                <Icon name="add" size={20} />
                Tambah rekening
              </button>
            )}
            {destinationOptions.length === 0 && <p className="text-body-sm text-on-surface-variant">Tambahkan rekening lain untuk melakukan transfer.</p>}
          </TransactionFieldRow>
        ) : !isDebt ? (
          <TransactionFieldRow
            icon="category"
            labelId={categoryFieldId}
            label="Kategori"
            error={fieldErrors.category_id ? (
              <p id={categoryErrId} role="alert" className="text-body-sm text-expense">
                {fieldErrors.category_id}
              </p>
            ) : null}
          >
            <button
              type="button"
              onClick={() => openSelectionScreen("category")}
              aria-labelledby={categoryFieldId}
              aria-invalid={fieldErrors.category_id ? true : undefined}
              aria-describedby={fieldErrors.category_id ? categoryErrId : undefined}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-input bg-background px-4 text-left text-body-md text-on-surface hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={categoryId ? "font-medium" : "text-on-surface-variant"}>
                {categoryOptions.find((item) => item.id === categoryId)?.name || "Pilih kategori"}
              </span>
              <Icon name="chevron_right" size={22} className="shrink-0 text-on-surface-variant" />
            </button>
          </TransactionFieldRow>
        ) : null}

        {isDebt && merchantField}
        {(isCreate || groupEdit) && allowDebt && transactionType === "expense" && !recurring && (
          <>
            <div className="px-4 py-3">
              <div className="relative flex items-center gap-3 rounded-xl border border-secondary/50 bg-secondary-container/50 p-3 hover:bg-secondary-container focus-within:ring-2 focus-within:ring-ring">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-on-secondary-container text-secondary-container">
                  <UsersRound size={22} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <label htmlFor={splitId}
                    className="cursor-pointer text-base font-semibold text-on-secondary-container after:absolute after:inset-0 after:rounded-xl">
                    Patungan
                  </label>
                  <p id={`${splitId}-hint`} className="mt-1 text-body-sm text-on-surface">
                    {split ? "Hanya porsi kamu yang mengurangi anggaran." : "Bagi tagihan dengan teman dan catat piutangnya otomatis."}
                  </p>
                </div>
                <ToggleSwitch id={splitId} checked={Boolean(split)} disabled={busy || !!groupEdit}
                  aria-describedby={`${splitId}-hint`}
                  className="z-10 [&>span]:border-input"
                  onCheckedChange={checked => {
                    setSplit(checked === true ? { mode: "equal", people: [newParticipant()] } : null);
                    setDebtDueDate("");
                    setFieldErrors(prev => ({ ...prev, split: undefined, debt_due_date: undefined }));
                  }} />
              </div>
            </div>
            {split && <SplitFields minimum={transactionAt} commonDue={debtDueDate} draft={split} total={parseTransactionAmountInput(amountInput) ?? 0}
              busy={busy} error={fieldErrors.split} change={draft => {
                setSplit(draft);
                setFieldErrors(prev => ({ ...prev, split: undefined }));
              }} />}
          </>
        )}
        {(isDebt || split) && <TransactionFieldRow icon="calendar_month" htmlFor={debtDueId} label={transactionType==="debt"?"Estimasi pembayaran":"Estimasi pengembalian"} error={fieldErrors.debt_due_date ? <p role="alert" className="text-body-sm text-expense">{fieldErrors.debt_due_date}</p> : null}>
          <TransactionDateField
            id={debtDueId}
            inlineCalendar={Boolean(split)}
            name="debt_due_date"
            required
            value={debtDueDate}
            min={transactionAt || undefined}
            disabled={busy}
            placeholder="Pilih tanggal estimasi"
            onDateChange={value => { setDebtDueDate(value); setFieldErrors(prev => ({ ...prev, debt_due_date: undefined })); }}
            aria-invalid={Boolean(fieldErrors.debt_due_date)}
          />
          <p className="text-body-sm text-on-surface-variant">{split ? "Tanggal bersama berlaku untuk teman yang tidak memilih tanggal sendiri." : transactionType==="debt"?"Saldo bertambah saat dicatat, berkurang saat dilunasi.":"Saldo berkurang saat dicatat, bertambah saat dikembalikan."}</p>
        </TransactionFieldRow>}
        {!isDebt && merchantField}
        <TransactionFieldRow
          icon="notes"
          htmlFor={descriptionId}
          label="Catatan"
        >
          <Input
            id={descriptionId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="h-11"
            placeholder="Opsional"
            autoComplete="off"
          />
        </TransactionFieldRow>
      </div>

      {canCreateRecurring ? (
        <div className="flex flex-col divide-y divide-border rounded-xl bg-surface-container-lowest shadow-sm">
          <div className="flex items-center gap-3 p-lg">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
              <Icon name="repeat" size={20} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Label htmlFor={recurringId} className="text-body-md text-on-surface">
                Jadikan transaksi berulang
              </Label>
              <p
                id={recurringHelpId}
                className="text-body-sm text-on-surface-variant"
              >
                Simpan jadwalnya, lalu catat setiap kejadian berikutnya dari
                halaman Transaksi berulang.
              </p>
            </div>
            <ToggleSwitch
              id={recurringId}
              checked={recurring}
              onCheckedChange={(checked) => {
                const next = checked === true;
                setRecurring(next);
                if (!next) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    frequency: undefined,
                    end_date: undefined,
                  }));
                }
              }}
              aria-describedby={recurringHelpId}
            />
          </div>

          {recurring ? (
            <div className="flex flex-col gap-4 p-lg">
              <div className="flex flex-col gap-2">
                <Label htmlFor={frequencyId}>Frekuensi</Label>
                <TransactionSelect
                  id={frequencyId}
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                  aria-invalid={fieldErrors.frequency ? true : undefined}
                  aria-describedby={
                    fieldErrors.frequency ? frequencyErrId : undefined
                  }
                                  >
                  {FREQUENCIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </TransactionSelect>
                {fieldErrors.frequency ? (
                  <p
                    id={frequencyErrId}
                    role="alert"
                    className="text-body-sm text-expense"
                  >
                    {fieldErrors.frequency}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label
                    htmlFor={indefiniteId}
                    className="text-body-md text-on-surface"
                  >
                    Sampai waktu yang tidak ditentukan
                  </Label>
                  <p
                    id={indefiniteHelpId}
                    className="text-body-sm text-on-surface-variant"
                  >
                    Aktif secara bawaan. Matikan untuk memilih tanggal
                    berakhir.
                  </p>
                </div>
                <ToggleSwitch
                  id={indefiniteId}
                  checked={indefinite}
                  onCheckedChange={(checked) => {
                    const next = checked === true;
                    setIndefinite(next);
                    if (next) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        end_date: undefined,
                      }));
                    }
                  }}
                  aria-describedby={indefiniteHelpId}
                />
              </div>

              {!indefinite ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={endDateId}>Berakhir</Label>
                  <Input
                    id={endDateId}
                    type="date"
                    value={endDate}
                    min={transactionAt}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setFieldErrors((prev) => ({
                        ...prev,
                        end_date: undefined,
                      }));
                    }}
                    className="h-11 w-full min-w-0 max-w-full"
                    aria-invalid={fieldErrors.end_date ? true : undefined}
                    aria-describedby={
                      fieldErrors.end_date ? endDateErrId : undefined
                    }
                  />
                  {fieldErrors.end_date ? (
                    <p
                      id={endDateErrId}
                      role="alert"
                      className="text-body-sm text-expense"
                    >
                      {fieldErrors.end_date}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-body-sm text-expense"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {isCreate && allowRecurring ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="submit"
              data-add-another="true"
              variant="outline"
              className="min-h-12 whitespace-normal px-2 text-center"
              disabled={busy}
            >
              {busy ? "Menyimpan..." : "Simpan & catat lagi"}
            </Button>
            <Button
              type="submit"
              className="min-h-12 whitespace-normal px-2 text-center"
              disabled={busy}
            >
              {busy ? "Menyimpan..." : submitLabel}
            </Button>
          </div>
        ) : (
          <Button type="submit" className="h-12 w-full" disabled={busy}>
            {busy ? "Menyimpan..." : submitLabel}
          </Button>
        )}
        {onCancel ? (
          <Button type="button" variant="outline" className="h-11 w-full" onClick={onCancel} disabled={busy}>
            Batal
          </Button>
        ) : null}
      </div>
      </form>

      {allowAccountCreation && (activeScreen === "account-source" || activeScreen === "account-destination") ? (
        <SelectionScreen title="Tambah rekening" onBack={closeSelectionScreen}>
          <AccountForm mode="create" action={createAccount}
            onCancel={closeSelectionScreen}
            onCreated={account => handleCreatedAccount(account, activeScreen, accountAttempt)}
          />
        </SelectionScreen>
      ) : null}

      {activeScreen === "category" ? (
        <TransactionCategoryScreen
          categories={categoryOptions}
          selectedId={categoryId}
          direction={isIncome ? "income" : "expense"}
          onPick={(id) => {
            setCategoryId(id);
            setFieldErrors((errors) => ({ ...errors, category_id: undefined }));
            closeSelectionScreen();
          }}
          onBack={closeSelectionScreen}
          createName={newCategoryName}
          onCreateNameChange={(name) => {
            setNewCategoryName(name);
            setCategoryCreateError(null);
          }}
          onCreate={handleCreateCategory}
          creating={categoryCreating}
          createError={categoryCreateError}
        />
      ) : null}

      {activeScreen === "duplicate" ? (
        <TransactionDuplicateScreen
          transactions={recentTransactions}
          accountNames={accountNames}
          categoryNames={categoryNames}
          onPick={handleDuplicatePick}
          onBack={closeSelectionScreen}
        />
      ) : null}
    </>
  );
}

"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { cn } from "@/lib/utils";
import type { CategoryRow } from "@/lib/budgets";
import { cycleDateRange, formatBudgetDate } from "@/lib/budget-cycle";
import {
  applyOpeningBalanceEdit,
  openingBalanceInputFromValue,
  parseOpeningBalanceInput,
} from "@/lib/opening-balance-input";
import type {
  BudgetItemFormInput,
  ActionResult,
} from "@/app/(app)/budget/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface BudgetItemFormInitialValues {
  category_id: string;
  planned_amount: number;
  is_fixed: boolean;
  period?: "monthly" | "biweekly";
  start_date?: string;
  legacy_end_date?: string | null;
  notes: string | null;
}

interface BudgetItemFormProps {
  mode: "create" | "edit";
  action: (input: BudgetItemFormInput) => Promise<ActionResult>;
  categories: CategoryRow[];
  monthParam: string;
  // Categories already budgeted this month: hidden on create to prevent a
  // duplicate; the item's own category stays available on edit.
  usedCategoryIds?: string[];
  initialValues?: BudgetItemFormInitialValues;
  cancelHref?: string;
  lockedPeriod?: "biweekly";
  stopAction?: () => Promise<ActionResult>;
  effectiveFrom?: string;
}

type FieldErrors = Partial<
  Record<"category_id" | "planned_amount" | "start_date" | "end_date" | "period", string>
>;

// Same native-select styling used across the app (account/transaction forms).
const selectClassName =
  "flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

export function BudgetItemForm({
  mode,
  action,
  categories,
  monthParam,
  usedCategoryIds = [],
  initialValues,
  cancelHref,
  lockedPeriod,
  stopAction,
  effectiveFrom,
}: BudgetItemFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // On create, hide already-budgeted categories so a duplicate cannot be
  // chosen. On edit, keep the item's current category selectable.
  const usedSet = useMemo(
    () => new Set(usedCategoryIds),
    [usedCategoryIds],
  );
  const categoryOptions = useMemo(
    () =>
      categories.filter(
        (c) =>
          !usedSet.has(c.id) || c.id === initialValues?.category_id,
      ),
    [categories, usedSet, initialValues?.category_id],
  );

  const [categoryId, setCategoryId] = useState(
    initialValues?.category_id ?? "",
  );
  const [period, setPeriod] = useState<"monthly" | "biweekly">(lockedPeriod ?? initialValues?.period ?? "monthly");
  const [startDate, setStartDate] = useState(initialValues?.start_date ?? monthParam + "-01");
  const range = cycleDateRange(startDate,"start");
  const endDate = range?.end ?? "";
  const endDateId = useId();
  const endDateErrorId = useId();
  const periodId = useId();
  const startDateId = useId();
  const startDateErrorId = useId();
  const [amountInput, setAmountInput] = useState(
    initialValues ? openingBalanceInputFromValue(initialValues.planned_amount) : "",
  );
  const amountRef = useRef<HTMLInputElement>(null);
  const [amountCaret, setAmountCaret] = useState<{ position: number } | null>(null);

  useLayoutEffect(() => {
    const field = amountRef.current;
    if (!field || !amountCaret || document.activeElement !== field) return;
    field.setSelectionRange(amountCaret.position, amountCaret.position);
  }, [amountCaret]);

  function handleAmountChange(e: React.ChangeEvent<HTMLInputElement>) {
    const field = e.currentTarget;
    // Never silently truncate more than two sen digits.
    if ((field.value.match(/,/g) ?? []).length > 1 ||
        (field.value.includes(",") &&
          field.value.split(",").slice(1).join("").replace(/\D/g, "").length > 2)) return;
    const edit = applyOpeningBalanceEdit(
      amountInput,
      field.value,
      field.selectionEnd ?? field.value.length,
      (e.nativeEvent as InputEvent).inputType,
    );
    setAmountInput(edit.value);
    setAmountCaret({ position: edit.caret });
  }
  const [notes, setNotes] = useState(initialValues?.notes ?? "");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const categoryFieldId = useId();
  const amountFieldId = useId();
  const notesFieldId = useId();
  const categoryErrId = useId();
  const amountErrId = useId();

  function validateClient(): {
    errors: FieldErrors;
    input: BudgetItemFormInput | null;
  } {
    const errors: FieldErrors = {};

    if (!categoryId) {
      errors.category_id = "Pilih kategori pengeluaran.";
    } else if (
      usedSet.has(categoryId) &&
      categoryId !== initialValues?.category_id
    ) {
      errors.category_id = "Kategori ini sudah dianggarkan.";
    }

    const amount = parseOpeningBalanceInput(amountInput);
    if (amount === null || amount <= 0) {
      errors.planned_amount = "Batas harus berupa angka lebih dari nol.";
    }

    if (period === "biweekly" && !range) {
      errors.start_date = "Pilih periode 14 hari yang valid.";
      errors.end_date = "Tanggal akhir wajib membentuk periode 14 hari.";
    }
    if (Object.keys(errors).length > 0 || amount === null) {
      return { errors, input: null };
    }

    const trimmedNotes = notes.trim();
    return {
      errors,
      input: {
        category_id: categoryId,
        planned_amount: amount,
        period,
        start_date: period === "biweekly" ? startDate : undefined,
        cycle_end_date: period === "biweekly" ? endDate : undefined,
        // Preserve historical flags on edit without exposing a dead UI control.
        // New budget items are always non-fixed. No existing records are reset.
        is_fixed: mode === "edit" ? initialValues?.is_fixed ?? false : false,
        notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      },
    };
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const { errors, input } = validateClient();
    setFieldErrors(errors);
    if (!input) return;

    startTransition(async () => {
      const result = await action(input);
      if (result.ok) {
        router.push(`/budget?month=${monthParam}`);
        router.refresh();
        return;
      }
      if (result.fieldErrors) {
        setFieldErrors(result.fieldErrors as FieldErrors);
      }
      setFormError(result.message);
    });
  }

  function handleStop() {
    if (!stopAction || !window.confirm("Hentikan anggaran 14 hari? Siklus yang sudah berjalan dan riwayatnya tetap disimpan.")) return;
    startTransition(async () => {
      const result = await stopAction();
      if (result.ok) { router.push(`/budget?month=${monthParam}`); router.refresh(); }
      else setFormError(result.message);
    });
  }

  const submitLabel = mode === "create" ? "Tambah anggaran" : "Simpan perubahan";

  // No selectable categories left to budget (create flow): guide the user back
  // rather than render an empty select.
  if (mode === "create" && categoryOptions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-10 text-center">
        <p className="max-w-xs text-sm text-muted-foreground">
          Semua kategori pengeluaran sudah dianggarkan untuk bulan ini.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href={cancelHref ?? `/budget?month=${monthParam}`}>Kembali ke anggaran</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full min-w-0 max-w-full flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor={categoryFieldId}>Kategori pengeluaran</Label>
        <select
          id={categoryFieldId}
          value={categoryId}
          disabled={Boolean(lockedPeriod && mode === "edit")}
          onChange={(e) => setCategoryId(e.target.value)}
          aria-invalid={fieldErrors.category_id ? true : undefined}
          aria-describedby={fieldErrors.category_id ? categoryErrId : undefined}
          className={cn(selectClassName)}
        >
          <option value="">Pilih kategori</option>
          {categoryOptions.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        {fieldErrors.category_id ? (
          <p
            id={categoryErrId}
            role="alert"
            className="text-sm text-expense"
          >
            {fieldErrors.category_id}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={periodId}>Periode anggaran</Label>
        <select id={periodId} value={period} disabled={Boolean(lockedPeriod)} onChange={(e)=>setPeriod(e.target.value as "monthly" | "biweekly")} className={selectClassName}>
          {!lockedPeriod && <option value="monthly">Bulanan</option>}
          <option value="biweekly">Setiap 14 hari</option>
        </select>
      </div>
      {period === "biweekly" && <div className="flex w-full min-w-0 max-w-full flex-col gap-2">
        <Label htmlFor={startDateId}>Tanggal mulai</Label>
        <Input id={startDateId} type="date" value={startDate} onChange={(e)=>setStartDate(e.target.value)} min="2000-01-01" max="2099-12-18" required className="flex h-11 min-h-0 max-h-11 w-full min-w-0 max-w-full box-border appearance-none items-center py-0 text-left leading-[calc(2.75rem_-_2px)] [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:min-h-0 [&::-webkit-date-and-time-value]:p-0 [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:leading-[calc(2.75rem_-_2px)]" aria-invalid={!!fieldErrors.start_date} aria-describedby={fieldErrors.start_date?startDateErrorId:undefined}/>
        {fieldErrors.start_date && <p id={startDateErrorId} role="alert" className="text-sm text-expense">{fieldErrors.start_date}</p>}
        <div className="flex w-full min-w-0 max-w-full flex-col gap-2 pt-2">
          <Label htmlFor={endDateId}>Tanggal akhir</Label>
          <Input id={endDateId} type="date" value={endDate} onChange={(e)=>setStartDate(cycleDateRange(e.target.value,"end")?.start??"")} min="2000-01-14" max="2099-12-31" required className="flex h-11 min-h-0 max-h-11 w-full min-w-0 max-w-full box-border appearance-none items-center py-0 text-left leading-[calc(2.75rem_-_2px)] [&::-webkit-date-and-time-value]:m-0 [&::-webkit-date-and-time-value]:min-h-0 [&::-webkit-date-and-time-value]:p-0 [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:leading-[calc(2.75rem_-_2px)]" aria-invalid={!!fieldErrors.end_date} aria-describedby={fieldErrors.end_date?endDateErrorId:undefined}/>
          {fieldErrors.end_date && <p id={endDateErrorId} role="alert" className="text-sm text-expense">{fieldErrors.end_date}</p>}
          <p className="text-xs text-muted-foreground">Tanggal mulai dan akhir menyesuaikan otomatis agar durasi selalu 14 hari.</p>
        </div>
        {effectiveFrom && range && effectiveFrom!==range.start && startDate===initialValues?.start_date && <p className="text-xs text-muted-foreground">Aturan ini berlaku mulai {formatBudgetDate(effectiveFrom)}.</p>}
        {mode === "edit" && <p className="text-xs text-muted-foreground">Perubahan nominal atau tanggal mulai untuk anggaran aktif berlaku pada siklus berikutnya. Riwayat tetap tersimpan.</p>}
        {initialValues?.legacy_end_date && <p className="text-xs text-muted-foreground">Jadwal penghentian yang sebelumnya disimpan tetap berlaku: {formatBudgetDate(initialValues.legacy_end_date)}.</p>}
      </div>}
      <div className="flex flex-col gap-2">
        <Label htmlFor={amountFieldId}>{period === "biweekly" ? "Batas per 14 hari" : "Batas per bulan"}</Label>
        <Input
          id={amountFieldId}
          ref={amountRef}
          value={amountInput}
          onChange={handleAmountChange}
          inputMode="decimal"
          className="h-11 tabular-nums"
          placeholder="Masukkan nominal anggaran"
          aria-invalid={fieldErrors.planned_amount ? true : undefined}
          aria-describedby={
            fieldErrors.planned_amount ? amountErrId : undefined
          }
        />
        {fieldErrors.planned_amount ? (
          <p id={amountErrId} role="alert" className="text-sm text-expense">
            {fieldErrors.planned_amount}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={notesFieldId}>Catatan</Label>
        <Input
          id={notesFieldId}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="h-11"
          placeholder="Opsional"
          autoComplete="off"
        />
      </div>

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-expense"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" className="h-11 flex-1" disabled={isPending}>
          {isPending ? "Menyimpan..." : submitLabel}
        </Button>
        <Button asChild type="button" variant="outline" className="h-11">
          <Link href={cancelHref ?? `/budget?month=${monthParam}`}>Batal</Link>
        </Button>
      </div>
      {stopAction && <Button type="button" variant="outline" className="h-11 text-expense" disabled={isPending} onClick={handleStop}>Hentikan anggaran 14 hari</Button>}
    </form>
  );
}

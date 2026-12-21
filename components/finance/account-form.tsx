"use client";
import { useToast } from "@/components/shared/toast-provider";


import { useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { isCreditAccount, type CreditSettings } from "@/lib/account-types";
import { ACCOUNT_TYPES, isAccountType, type AccountRow } from "@/lib/accounts";
import {
  applyOpeningBalanceEdit,
  openingBalanceInputFromValue,
  parseOpeningBalanceInput,
} from "@/lib/opening-balance-input";
import type { AccountFormInput, ActionResult } from "@/app/(app)/accounts/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface AccountFormInitialValues extends CreditSettings {
  name: string;
  account_type: string;
  initial_balance: number;
  current_balance?: number;
}

interface AccountFormProps {
  mode: "create" | "edit";
  action: (input: AccountFormInput) => Promise<ActionResult>;
  initialValues?: AccountFormInitialValues;
  cancelHref?: string;
  onCreated?: (account: AccountRow) => void;
  onCancel?: () => void;
}

type FieldErrors = Partial<
  Record<"name" | "account_type" | "initial_balance" | keyof CreditSettings, string>
>;

export function AccountForm({ mode, action, initialValues, cancelHref = "/accounts", onCreated, onCancel }: AccountFormProps) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState(initialValues?.name ?? "");
  const [accountType, setAccountType] = useState(
    initialValues?.account_type ?? ACCOUNT_TYPES[0].value,
  );
  const credit = isCreditAccount(accountType);
  const [statementDay, setStatementDay] = useState(String(initialValues?.statement_day ?? ""));
  const [dueDay, setDueDay] = useState(String(initialValues?.due_day ?? ""));
  // In edit mode display the running balance, not the stored opening anchor.
  // It is still formatted and parsed by the same IDR input helpers.
  const [balanceInput, setBalanceInput] = useState(
    credit ? (initialValues?.credit_limit ? openingBalanceInputFromValue(initialValues.credit_limit) : "") :
    initialValues
      ? openingBalanceInputFromValue(
          mode === "edit" ? initialValues.current_balance ?? initialValues.initial_balance
            : initialValues.initial_balance,
        )
      : "",
  );
  const balanceRef = useRef<HTMLInputElement>(null);
  // Where the caret goes after the next render. A new object per edit, so the
  // effect also runs when formatting leaves the value unchanged (for example a
  // typed letter), in which case React restores the old value and the browser
  // would otherwise put the caret at the end.
  const [balanceCaret, setBalanceCaret] = useState<{ position: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const input = balanceRef.current;
    if (!input || !balanceCaret) return;
    // Only move the caret of the field the user is typing in; never focus it.
    if (document.activeElement !== input) return;
    input.setSelectionRange(balanceCaret.position, balanceCaret.position);
  }, [balanceCaret]);

  function handleBalanceChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    // Do not silently cut extra sen digits from a paste or mobile edit.
    if ((input.value.match(/,/g) ?? []).length > 1 ||
        (input.value.includes(",") &&
          input.value.split(",").slice(1).join("").replace(/\D/g, "").length > 2)) return;
    const edit = applyOpeningBalanceEdit(
      balanceInput,
      input.value,
      input.selectionEnd ?? input.value.length,
      (e.nativeEvent as InputEvent).inputType,
    );
    setBalanceInput(edit.value);
    setBalanceCaret({ position: edit.caret });
  }

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const nameId = useId();
  const typeId = useId();
  const balanceId = useId();
  const dueTitleId = useId();
  const nameErrId = useId();
  const typeErrId = useId();
  const balanceErrId = useId();

  function validateClient(): {
    errors: FieldErrors;
    input: AccountFormInput | null;
  } {
    const errors: FieldErrors = {};

    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      errors.name = "Nama rekening wajib diisi.";
    }
    if (!isAccountType(accountType)) {
      errors.account_type = "Pilih jenis rekening yang tersedia.";
    }
    const balance = parseOpeningBalanceInput(balanceInput);
    if (credit && (!balance || balance > 1_000_000_000_000)) {
      errors.credit_limit = "Masukkan limit di atas Rp0 hingga Rp1 triliun.";
    } else if (balance === null) {
      errors.initial_balance = mode === "edit"
        ? "Saldo saat ini harus berupa angka yang valid."
        : "Saldo awal harus berupa angka yang valid.";
    }

    if (Object.keys(errors).length > 0 || balance === null) {
      return { errors, input: null };
    }

    return {
      errors,
      input: {
        name: trimmedName,
        account_type: accountType,
        initial_balance: credit ? 0 : balance,
        ...(credit ? {
          credit_limit: balance,
          statement_day: accountType === "credit_card" && statementDay ? Number(statementDay) : null,
          due_day: dueDay ? Number(dueDay) : null,
        } : {}),
        ...(mode === "edit" ? { expected_current_balance: initialValues?.current_balance } : {}),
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
      const result = await action(input).catch(() => ({ ok: false as const, message: "Hasil penyimpanan belum dapat dipastikan. Muat ulang sebelum mencoba lagi.", fieldErrors: undefined }));
      if (result.ok) {
        if (onCreated && !result.account) {
          setFormError("Rekening belum dapat dimuat. Coba lagi.");
          return;
        }
        if (mode === "create") {
          setName("");
          setAccountType(ACCOUNT_TYPES[0].value);
          setBalanceInput("");
          setBalanceCaret(null);
          setStatementDay("");
          setDueDay("");
          setFieldErrors({});
        }
        toast({ tone: "success", message: "Rekening berhasil disimpan." });
        if (onCreated && result.account) {
          onCreated(result.account);
          return;
        }
        router.push("/accounts");
        router.refresh();
        return;
      }
      if (result.fieldErrors) {
        setFieldErrors(result.fieldErrors as FieldErrors);
      }
      setFormError(result.message);
      toast({ tone: "error", message: result.message });
    });
  }

  const submitLabel = mode === "create" ? "Tambah rekening" : "Simpan perubahan";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor={nameId}>Nama rekening</Label>
        <Input
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-11"
          placeholder="Misal: BCA"
          aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={fieldErrors.name ? nameErrId : undefined}
          autoComplete="off"
        />
        {fieldErrors.name ? (
          <p id={nameErrId} role="alert" className="text-sm text-expense">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={typeId}>Jenis rekening</Label>
        <select
          id={typeId}
          value={accountType}
          onChange={(e) => {
            if (credit !== isCreditAccount(e.target.value)) setBalanceInput("");
            setAccountType(e.target.value);
            setFieldErrors({});
          }}
          aria-invalid={fieldErrors.account_type ? true : undefined}
          aria-describedby={fieldErrors.account_type ? typeErrId : undefined}
          className={cn(
            "flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          )}
        >
          {ACCOUNT_TYPES.filter(t => mode === "create" || isCreditAccount(t.value) === credit).map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        {fieldErrors.account_type ? (
          <p id={typeErrId} role="alert" className="text-sm text-expense">
            {fieldErrors.account_type}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={balanceId}>
          {credit ? "Total limit" : mode === "edit" ? "Saldo saat ini" : "Saldo awal"}
        </Label>
        <Input
          id={balanceId}
          ref={balanceRef}
          value={balanceInput}
          onChange={handleBalanceChange}
          inputMode="decimal"
          autoComplete="off"
          className="h-11 tabular-nums"
          placeholder="Rp 0 atau Rp 0,41"
          aria-invalid={fieldErrors.credit_limit || fieldErrors.initial_balance ? true : undefined}
          aria-describedby={
            fieldErrors.credit_limit || fieldErrors.initial_balance ? balanceErrId : undefined
          }
        />
        {credit ? (
          <p className="text-sm text-muted-foreground">
            Limit tidak menambah saldo bersih. Catat belanja sesuai tanggal pembelian dan bayar melalui Transfer ke rekening ini.
          </p>
        ) : mode === "edit" ? (
          <p className="text-sm text-muted-foreground">
            Saldo sudah termasuk seluruh transaksi. Perubahan saldo akan tercatat sebagai Penyesuaian Saldo di riwayat Transaksi tanpa menghapus transaksi lama.
          </p>
        ) : null}
        {fieldErrors.credit_limit || fieldErrors.initial_balance ? (
          <p id={balanceErrId} role="alert" className="text-sm text-expense">
            {fieldErrors.credit_limit || fieldErrors.initial_balance}
          </p>
        ) : null}
      </div>

      {credit && (
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-medium">Jadwal bulanan (opsional)</legend>
          {accountType === "credit_card" && (
            <label className="mb-4 flex min-w-0 flex-col gap-2 text-sm">
              Tanggal tagihan terbit
              <select value={statementDay} onChange={event => setStatementDay(event.target.value)}
                className="h-11 w-full rounded-md border border-input bg-transparent px-3 text-base focus-visible:ring-2 focus-visible:ring-ring">
                <option value="">Tidak diatur</option>
                {Array.from({length: 31}, (_, i) => <option key={i} value={i+1}>{i+1}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
            <h2 id={dueTitleId} className="border-b border-outline-variant pb-3 text-center text-title-lg font-semibold">
              Tanggal jatuh tempo
            </h2>
            <div className="grid grid-cols-7 gap-y-2" role="group" aria-labelledby={dueTitleId}>
              {Array.from({ length: 31 }, (_, i) => {
                const day = String(i + 1);
                const selected = day === dueDay;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={isPending}
                    aria-label={`Tanggal ${day}`}
                    aria-pressed={selected}
                    onClick={() => setDueDay(day)}
                    className={cn(
                      "mx-auto flex aspect-square w-full max-w-12 items-center justify-center rounded-full text-body-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50",
                      selected ? "bg-primary text-primary-foreground" : "text-on-surface hover:bg-surface-container",
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-3 text-body-sm text-on-surface-variant">
              <span aria-live="polite">{dueDay ? `Setiap tanggal ${dueDay}` : "Tidak diatur"}</span>
              {dueDay && (
                <button type="button" disabled={isPending} onClick={() => setDueDay("")}
                  className="min-h-11 font-medium text-primary underline underline-offset-4">
                  Hapus tanggal
                </button>
              )}
            </div>
          </div>
        </fieldset>
      )}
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
        {onCancel ? (
          <Button type="button" variant="outline" className="h-11" onClick={onCancel} disabled={isPending}>Batal</Button>
        ) : (
          <Button asChild type="button" variant="outline" className="h-11">
            <Link href={cancelHref}>Batal</Link>
          </Button>
        )}
      </div>
    </form>
  );
}

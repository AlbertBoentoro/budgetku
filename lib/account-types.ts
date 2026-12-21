// Account type values shared by the app and the database (audit F-02).
//
// Canonical values the app offers and writes:
//   cash | bank | ewallet | credit_card | paylater | savings | investment
// The database CHECK (docs/sql/2026-11-account-types-align.sql) accepts these
// plus the legacy "other", which the app still reads but does not offer.
//
// "ewallet" is the spelling the live database already used. The app used to
// send "e_wallet" (rejected by the database), so that spelling is accepted as
// an alias on input and stored as "ewallet".
//
import { isValidIdrAmount } from "./idr-money.ts";

export const ACCOUNT_TYPE_VALUES = [
  "cash",
  "bank",
  "ewallet",
  "credit_card",
  "paylater",
  "savings",
  "investment",
] as const;

export type AccountTypeValue = (typeof ACCOUNT_TYPE_VALUES)[number];

// Values the database may hold that the app does not offer.
export const LEGACY_ACCOUNT_TYPE_VALUES = ["other"] as const;

// Old spellings mapped to their canonical value.
const ACCOUNT_TYPE_ALIASES: Record<string, AccountTypeValue> = {
  e_wallet: "ewallet",
};

// The canonical spelling of a stored or submitted value; unknown values are
// returned unchanged so they can still be displayed.
export function canonicalAccountType(value: string): string {
  return ACCOUNT_TYPE_ALIASES[value] ?? value;
}

export function isAccountTypeValue(value: string): value is AccountTypeValue {
  return (ACCOUNT_TYPE_VALUES as readonly string[]).includes(value);
}

export function isCreditAccount(type: string) {
  return type === "credit_card" || type === "paylater";
}

export type CreditSettings = {
  credit_limit?: number | null;
  statement_day?: number | null;
  due_day?: number | null;
};

export function creditFields(input: CreditSettings & { account_type: string }) {
  const credit = isCreditAccount(input.account_type);
  return {
    credit_limit: credit ? input.credit_limit ?? null : null,
    statement_day: input.account_type === "credit_card" ? input.statement_day ?? null : null,
    due_day: credit ? input.due_day ?? null : null,
  };
}

export function creditSummary(limit: number, balance: number) {
  const used = Math.max(0, -Math.round(balance * 100));
  const available = Math.round(limit * 100) - used;
  return { used: used / 100, remaining: Math.max(0, available) / 100, excess: Math.max(0, -available) / 100 };
}

export interface AccountInputFields extends CreditSettings {
  name: string;
  account_type: string;
  initial_balance: number;
}

// Server-side validation shared by create and edit. Returns the field errors
// and the canonical account type to write.
export function validateAccountInput(input: AccountInputFields): {
  fieldErrors: Record<string, string>;
  accountType: string;
} {
  const fieldErrors: Record<string, string> = {};
  const accountType =
    typeof input.account_type === "string"
      ? canonicalAccountType(input.account_type)
      : "";

  if (!input.name || input.name.trim().length === 0) {
    fieldErrors.name = "Nama rekening wajib diisi.";
  }

  if (!accountType || !isAccountTypeValue(accountType)) {
    fieldErrors.account_type = "Pilih jenis rekening yang tersedia.";
  }

  if (!isValidIdrAmount(input.initial_balance, true)) {
    fieldErrors.initial_balance = "Saldo awal harus berupa angka yang valid.";
  }

  if (isCreditAccount(accountType)) {
    if (!isValidIdrAmount(input.credit_limit) || input.credit_limit > 1_000_000_000_000) {
      fieldErrors.credit_limit = "Masukkan limit di atas Rp0 hingga Rp1 triliun.";
    }
    if (input.initial_balance !== 0) fieldErrors.initial_balance = "Saldo awal kredit harus nol.";
    for (const key of ["statement_day", "due_day"] as const) {
      if (key === "statement_day" && accountType !== "credit_card") continue;
      const day = input[key];
      if (day != null && (!Number.isInteger(day) || day < 1 || day > 31)) {
        fieldErrors[key] = "Pilih tanggal 1 sampai 31.";
      }
    }
  }
  return { fieldErrors, accountType };
}

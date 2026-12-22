import { isValidTransactionIdrAmount } from "../idr-money.ts";
import { buildTransactionInsertPayload, type TransactionPayloadInput } from "./payload.ts";

export type SplitBill = {
  mode: "equal" | "manual";
  people: { name: string; amount: number; due?: string }[];
};

export const maxParticipants = 50;

// In-progress manual shares use zero for empty fields. Exclude the field
// being edited from its own limit, even when changing an earlier participant.
export function manualBalance(total: number, bill: SplitBill) {
  const cents = bill.people.map(p => Math.round(p.amount * 100));
  const left = cents.reduce((remaining, amount) => remaining - amount, Math.round(total * 100));
  return {
    personal: left / 100,
    limits: cents.map(amount => Math.max(0, left + amount) / 100),
  };
}

export function splitAmounts(total: number, bill: SplitBill) {
  if (!isValidTransactionIdrAmount(total) || !Array.isArray(bill?.people) ||
      !bill.people.length || bill.people.length > maxParticipants) return null;

  const count = bill.people.length + 1;
  const cents = Math.round(total * 100);
  if (bill.mode === "equal") {
    // Keep whole rupiah where possible. Distribute the remainder payer first.
    const unit = Number.isInteger(total) && total >= count ? 100 : 1;
    const units = cents / unit;
    if (units < count) return null;
    return Array.from({ length: count }, (_, i) =>
      (Math.floor(units / count) + Number(i < units % count)) * unit / 100);
  }
  if (bill.mode !== "manual") return null;
  if (bill.people.some(person => !isValidTransactionIdrAmount(person?.amount))) return null;
  const { personal } = manualBalance(total, bill);
  if (personal < 0) return null;
  return [personal, ...bill.people.map(person => person.amount)];
}

export function validNames(bill: SplitBill) {
  const names = new Set<string>();
  for (const person of bill.people) {
    if (typeof person?.name !== "string") return false;
    const name = person.name.trim().toLowerCase();
    if (!name || name.length > 200 || names.has(name)) return false;
    names.add(name);
  }
  return true;
}

export function splitRows(userId: string, input: TransactionPayloadInput, bill: SplitBill,
  due: string, requestId: string) {
  const amounts = splitAmounts(input.amount, bill);
  if (!amounts || !validNames(bill) || input.transaction_type !== "expense") return null;
  const base = buildTransactionInsertPayload(userId, input);
  const note = ["Patungan", base.merchant, base.description].filter(Boolean).join(" · ");
  // Keep a stable primary key on the first inserted row, including bills
  // where the payer fronts the full amount and no expense exists.
  const receivables = bill.people.map((person, index) => ({
    ...base, amount: amounts[index + 1],
    id: amounts[0] === 0 && index === 0 ? requestId : crypto.randomUUID(),
    transaction_type: "receivable", category_id: null, debt_due_date: person.due || due,
    merchant: person.name.trim(), description: note.slice(0, 1000),
  }));
  if (amounts[0] === 0) return receivables;
  return [{ ...base, amount: amounts[0], id: requestId, debt_due_date: null }, ...receivables];
}

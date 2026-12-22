import { isValidTransactionIdrAmount } from "../idr-money.ts";
import { buildTransactionInsertPayload, type TransactionPayloadInput } from "./payload.ts";

export type SplitBill = {
  mode: "equal" | "manual";
  people: { name: string; amount: number }[];
};

export const maxParticipants = 50;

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
  let remaining = cents;
  for (const person of bill.people) {
    if (!isValidTransactionIdrAmount(person?.amount)) return null;
    remaining -= Math.round(person.amount * 100);
    if (remaining <= 0) return null;
  }
  return [remaining / 100, ...bill.people.map(person => person.amount)];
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
  return amounts.map((amount, i) => i === 0
    ? { ...base, amount, id: requestId, debt_due_date: null }
    : {
        ...base, amount, id: crypto.randomUUID(), transaction_type: "receivable",
        category_id: null, debt_due_date: due, merchant: bill.people[i - 1].name.trim(),
        description: note.slice(0, 1000),
      });
}

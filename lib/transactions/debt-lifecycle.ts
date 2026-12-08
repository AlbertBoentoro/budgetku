export type DebtKind = "debt" | "receivable";
export type DebtEvent = "open" | "settle";
export function debtCashEffect(kind: DebtKind, amount: number, event: DebtEvent): number {
 if (!["debt","receivable"].includes(kind) || !["open","settle"].includes(event)) throw new Error("Jenis tidak valid.");
 if (!Number.isFinite(amount) || amount<=0 || amount>1e12 || Math.round(amount*100)/100!==amount) throw new Error("Nominal tidak valid.");
 return amount*(kind==="debt"?1:-1)*(event==="open"?1:-1);
}
export function jakartaDate(now: Date): string {
 const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const part=(name:string)=>parts.find(p=>p.type===name)?.value;
 return `${part("year")}-${part("month")}-${part("day")}`;
}
export function isDebtOpeningType(type: string): type is DebtKind {
 return type==="debt" || type==="receivable";
}
export function isDebtLedgerType(type: string): boolean {
 return isDebtOpeningType(type)||type==="debt_payment"||type==="receivable_payment";
}
export function debtIsDue(due: string, today: string, settled: boolean): boolean {
 return !settled && due<=today;
}

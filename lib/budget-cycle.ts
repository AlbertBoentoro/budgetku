/** Calendar-day budget cycles. Date arithmetic is UTC on date-only strings;
 * transaction windows are midnight WIB, not UTC. End dates are exclusive. */
const DAY_MS = 86400000;
const WIB_MS = 7 * 60 * 60 * 1000;
export const CYCLE_DAYS = 14;

export function isBudgetDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function jakartaBudgetDate(now = new Date()): string {
  return new Date(now.getTime() + WIB_MS).toISOString().slice(0, 10);
}
function dayNumber(date: string): number {
  if (!isBudgetDate(date)) throw new Error("Invalid budget date");
  return Date.parse(date + "T00:00:00Z") / DAY_MS;
}
export function addBudgetDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}
export function budgetDaysBetween(start: string, end: string): number {
  return dayNumber(end) - dayNumber(start);
}
/** Two editable, inclusive dates for one complete 14-calendar-day cycle. */
export function cycleDateRange(date: unknown, edited: "start" | "end"): {start:string;end:string} | null {
  if (!isBudgetDate(date) || date < "2000-01-01" || date > "2099-12-31") return null;
  const start = edited === "start" ? date : addBudgetDays(date, -(CYCLE_DAYS - 1));
  const end = edited === "end" ? date : addBudgetDays(date, CYCLE_DAYS - 1);
  if (start < "2000-01-01" || end > "2099-12-31") return null;
  return {start,end};
}
export function jakartaMidnightISO(date: string): string {
  return new Date(dayNumber(date) * DAY_MS - WIB_MS).toISOString();
}
export interface BudgetCycleWindow {
  start: string;
  end: string;
  startISO: string;
  endISO: string;
}
export function budgetCycleAt(anchor: string, reference: string): BudgetCycleWindow | null {
  const elapsed = budgetDaysBetween(anchor, reference);
  if (elapsed < 0) return null;
  const start = addBudgetDays(anchor, Math.floor(elapsed / CYCLE_DAYS) * CYCLE_DAYS);
  const end = addBudgetDays(start, CYCLE_DAYS);
  return { start, end, startISO: jakartaMidnightISO(start), endISO: jakartaMidnightISO(end) };
}
export function cycleMonthBounds(month: string): { start: string; end: string } {
  const start = month + "-01";
  if (!isBudgetDate(start)) throw new Error("Invalid budget month");
  const endDate = new Date(start + "T00:00:00Z");
  endDate.setUTCMonth(endDate.getUTCMonth() + 1);
  return { start, end: endDate.toISOString().slice(0, 10) };
}
export function budgetCyclesInMonth(
  anchor: string, effectiveFrom: string, effectiveUntil: string | null, month: string, endDate?: string | null,
): BudgetCycleWindow[] {
  const { start, end } = cycleMonthBounds(month);
  const dateLimit = endDate ? addBudgetDays(endDate, 1) : null;
  const limit = effectiveUntil && dateLimit ? (effectiveUntil < dateLimit ? effectiveUntil : dateLimit) : effectiveUntil ?? dateLimit;
  if (effectiveFrom >= end || (limit && limit <= start)) return [];
  const reference = start > effectiveFrom ? start : effectiveFrom;
  let cycle = budgetCycleAt(anchor, reference);
  const cycles: BudgetCycleWindow[] = [];
  while (cycle && cycle.start < end && (!limit || cycle.start < limit)) {
    const cappedEnd = limit && limit < cycle.end ? limit : cycle.end;
    if (cycle.start >= effectiveFrom && cappedEnd > start) cycles.push({...cycle,end:cappedEnd,endISO:jakartaMidnightISO(cappedEnd)});
    cycle = budgetCycleAt(anchor, cycle.end);
  }
  return cycles;
}
export function cycleOverlappingDays(cycle: BudgetCycleWindow, month: string): number {
  const { start, end } = cycleMonthBounds(month);
  return Math.max(0, budgetDaysBetween(cycle.start > start ? cycle.start : start, cycle.end < end ? cycle.end : end));
}
export function formatBudgetDate(date: string): string {
  return new Intl.DateTimeFormat("id-ID", {day:"numeric", month:"short", year:"numeric", timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}

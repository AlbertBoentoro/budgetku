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
  anchor: string, effectiveFrom: string, effectiveUntil: string | null, month: string, endDate?: string | null, bounds=cycleMonthBounds(month),
): BudgetCycleWindow[] {
  const { start, end } = bounds;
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
export function cycleOverlappingDays(cycle: BudgetCycleWindow, month: string, bounds=cycleMonthBounds(month)): number {
  const { start, end } = bounds;
  return Math.max(0, budgetDaysBetween(cycle.start > start ? cycle.start : start, cycle.end < end ? cycle.end : end));
}
export function formatBudgetDate(date: string): string {
  return new Intl.DateTimeFormat("id-ID", {day:"numeric", month:"short", year:"numeric", timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}

/** A monthly income date is a calendar day, not a fixed 30-day interval. */
export function isIncomeDay(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 31;
}

/** Clamp independently in each month (e.g. Jan 31 -> Feb 28 -> Mar 31). */
export function incomeDateInMonth(month: string, incomeDay: number): string {
  if (!isIncomeDay(incomeDay)) throw new RangeError("Invalid income day");
  const bounds = cycleMonthBounds(month);
  const last = Number(addBudgetDays(bounds.end, -1).slice(8, 10));
  return month + "-" + String(Math.min(incomeDay, last)).padStart(2, "0");
}

/** Month key denotes the month in which a period begins; end is exclusive. */
export function incomeBudgetWindow(month: string, incomeDay: number): BudgetCycleWindow {
  const start = incomeDateInMonth(month, incomeDay);
  const nextMonth = cycleMonthBounds(month).end.slice(0, 7);
  const end = incomeDateInMonth(nextMonth, incomeDay);
  return { start, end, startISO: jakartaMidnightISO(start), endISO: jakartaMidnightISO(end) };
}

/** Find the active period by WIB date, not by server-local calendar month. */
export function incomeBudgetMonthAt(now: Date, incomeDay: number): string {
  const today = jakartaBudgetDate(now);
  const month = today.slice(0, 7);
  return today >= incomeDateInMonth(month, incomeDay)
    ? month
    : addBudgetDays(month + "-01", -1).slice(0, 7);
}

/** Count local calendar days through the last inclusive date; zero after end. */
export function incomeBudgetRemainingDays(window: BudgetCycleWindow, now: Date = new Date()): number {
  const today = jakartaBudgetDate(now);
  const start = today > window.start ? today : window.start;
  return Math.max(0, budgetDaysBetween(start, window.end));
}

// Effective month marks the first boundary that uses the new payday.
export interface IncomeRule { effective_month: string; income_day: number; month_offset?: number }
function incomeRuleForMonth(month:string,rules:readonly IncomeRule[]):IncomeRule|undefined {
  return rules.filter(r=>r.effective_month<=month+"-01").sort((a,b)=>b.effective_month.localeCompare(a.effective_month))[0];
}
export function incomeDayForMonth(month:string,rules:readonly IncomeRule[]):number|null {
  return incomeRuleForMonth(month,rules)?.income_day??null;
}
function shiftIncomeMonth(month:string,offset:number):string {
  return offset===-1?addBudgetDays(month+"-01",-1).slice(0,7):offset===1?cycleMonthBounds(month).end.slice(0,7):month;
}
export function budgetPeriodForMonth(month:string,rules:readonly IncomeRule[]):BudgetCycleWindow {
  const next=shiftIncomeMonth(month,1);
  const boundary=(m:string)=>{
    const rule=incomeRuleForMonth(m,rules);
    const date=incomeDateInMonth(shiftIncomeMonth(m,rule?.month_offset??0),rule?.income_day??1);
    return {date,iso:rule?jakartaMidnightISO(date):date+"T00:00:00.000Z"};
  };
  const start=boundary(month),end=boundary(next);
  return {start:start.date,end:end.date,startISO:start.iso,endISO:end.iso};
}
export function activeBudgetPeriodMonth(now:Date,rules:readonly IncomeRule[]):string {
  // The clock follows WIB. Legacy ISO bounds encode ledger date keys only.
  const today = jakartaBudgetDate(now);
  const month = today.slice(0, 7);
  const next = shiftIncomeMonth(month, 1);
  if (today >= budgetPeriodForMonth(next, rules).start) return next;
  return today >= budgetPeriodForMonth(month, rules).start
    ? month
    : shiftIncomeMonth(month, -1);
}
export function nextIncomeRule(day:number,now:Date,rules:readonly IncomeRule[]):IncomeRule {
  if(!isIncomeDay(day)) throw new RangeError("Invalid income day");
  const today=jakartaBudgetDate(now),month=today.slice(0,7);
  // First setup keeps the previous calendar start; e.g. Dec 2, payday 8:
  // Nov 1–Dec 7, then Dec 8–Jan 7. Never reopen October.
  if(!rules.length)return {effective_month:(incomeDateInMonth(month,day)>=today?month:shiftIncomeMonth(month,1))+"-01",income_day:day,month_offset:0};
  const active=activeBudgetPeriodMonth(now,rules);
  // Repair a first payday mistakenly scheduled for next month when it is today.
  // No income-based boundary has started; keep earlier calendar boundaries.
  if(incomeDateInMonth(month,day)===today && !incomeRuleForMonth(active,rules))
    return {effective_month:month+"-01",income_day:day,month_offset:0};
  let next=shiftIncomeMonth(active,1);
  const offset=incomeRuleForMonth(next,rules)?.month_offset??0;
  // Today is a valid boundary; never move an already-started boundary into the past.
  if(incomeDateInMonth(shiftIncomeMonth(next,offset),day)<today)next=shiftIncomeMonth(next,1);
  return {effective_month:next+"-01",income_day:day,month_offset:offset};
}
export function withIncomeRule(rules:readonly IncomeRule[],rule:IncomeRule):IncomeRule[] {
  // A new choice supersedes only not-yet-started rules.
  return [...rules.filter(r=>r.effective_month<rule.effective_month),rule].sort((a,b)=>a.effective_month.localeCompare(b.effective_month));
}
export function budgetPeriodLabel(window:BudgetCycleWindow):string {
  return formatBudgetDate(window.start)+" – "+formatBudgetDate(addBudgetDays(window.end,-1));
}

import { jakartaDate } from "./debt-lifecycle.ts";

const dayLabel = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const dayMs = 86_400_000;

// Ledger keys encode the selected calendar day. Only the reference clock is WIB.
export function ledgerToday(now = new Date()) {
  return jakartaDate(now);
}

export function untilWibMidnight(now: Date) {
  return Date.parse(ledgerToday(now) + "T00:00:00+07:00") + dayMs - now.getTime();
}

export function ledgerDayLabel(key: string, today: string) {
  const date = Date.parse(key + "T00:00:00Z");
  if (!Number.isFinite(date)) return key;
  const label = dayLabel.format(date);
  if (key === today) return "Hari Ini · " + label;
  if (Date.parse(today + "T00:00:00Z") - date === dayMs) return "Kemarin · " + label;
  return label;
}

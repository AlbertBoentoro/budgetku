import { useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { isValidTransactionDate } from "@/lib/transaction-date-navigation";
import { jakartaDate } from "@/lib/transactions/debt-lifecycle";

const monthLabel = new Intl.DateTimeFormat("id-ID", {
  month: "long", year: "numeric", timeZone: "UTC",
});
const dayLabel = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const focus = "rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

type Props = {
  id?: string;
  name?: string;
  value: string;
  min?: string;
  disabled?: boolean;
  invalid?: boolean;
  placeholder: string;
  onDateChange: (value: string) => void;
};

export function SplitDatePicker({ id, name, value, min, disabled, invalid, placeholder, onDateChange }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [month, setMonth] = useState<Date | null>(null);
  const earliest = min && isValidTransactionDate(min) ? min : "";
  const selected = isValidTransactionDate(value) ? value : "";

  function toggle() {
    if (month) return setMonth(null);
    const start = selected >= earliest && selected ? selected : earliest || jakartaDate(new Date());
    setMonth(new Date(start.slice(0, 7) + "-01T00:00:00Z"));
  }

  function close() {
    setMonth(null);
    trigger.current?.focus({ preventScroll: true });
  }

  const year = month?.getUTCFullYear() ?? 0;
  const index = month?.getUTCMonth() ?? 0;
  const date = (offset: number, day = 1) => new Date(Date.UTC(year, index + offset, day));

  return (
    <div className="min-w-0" onKeyDown={event => {
      if (month && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }}>
      <input type="hidden" name={name} value={selected} disabled={disabled} />
      <button ref={trigger} type="button" id={id} disabled={disabled} onClick={toggle}
        aria-expanded={!!month} aria-controls={month ? panelId : undefined} aria-label={`Estimasi pengembalian, ${selected ? dayLabel.format(new Date(selected)) : placeholder}${invalid ? ", tanggal tidak valid" : ""}`}
        className={cn(focus, "flex h-11 w-full items-center justify-between gap-2 border border-input px-3 text-left shadow-sm disabled:opacity-50",
          invalid && "border-expense", !selected && "text-muted-foreground")}>
        <span>{selected ? dayLabel.format(new Date(selected)) : placeholder}</span>
        <Icon name="calendar_month" size={20} />
      </button>
      {month && <fieldset disabled={disabled} id={panelId} className="mt-2 min-w-0 rounded-xl border border-border bg-card p-1">
        <legend className="sr-only">Kalender estimasi pengembalian</legend>
        <div className="flex items-center justify-between">
          <button type="button" aria-label="Bulan sebelumnya" className={cn(focus, "grid size-11 place-items-center disabled:opacity-30")}
            disabled={date(0, 0).toISOString().slice(0, 10) < earliest}
            onClick={() => setMonth(date(-1))}><Icon name="chevron_left" /></button>
          <span aria-live="polite" className="text-sm font-semibold">{monthLabel.format(month)}</span>
          <button type="button" aria-label="Bulan berikutnya" className={cn(focus, "grid size-11 place-items-center")}
            onClick={() => setMonth(date(1))}><Icon name="chevron_right" /></button>
        </div>
        <div className="grid grid-cols-7 text-center text-sm tabular-nums">
          {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map(label =>
            <span key={label} className="py-2 text-xs text-muted-foreground">{label}</span>)}
          {Array.from({ length: date(1, 0).getUTCDate() }, (_, i) => {
            const day = date(0, i + 1);
            const iso = day.toISOString().slice(0, 10);
            return <button type="button" key={iso} disabled={iso < earliest}
              style={i === 0 ? { gridColumnStart: (day.getUTCDay() + 6) % 7 + 1 } : undefined}
              aria-label={dayLabel.format(day)} aria-pressed={selected === iso}
              className={cn(focus, "h-11 disabled:opacity-30 enabled:hover:bg-muted",
                selected === iso && "bg-primary text-primary-foreground enabled:hover:bg-primary")}
              onClick={() => { onDateChange(iso); close(); }}>{i + 1}</button>;
          })}
        </div>
      </fieldset>}
    </div>
  );
}

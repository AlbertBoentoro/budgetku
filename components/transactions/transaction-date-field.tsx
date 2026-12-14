"use client";

import type { ComponentProps, FormEvent } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { isValidTransactionDate } from "@/lib/transaction-date-navigation";

type TransactionDateFieldProps = Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "onInput" | "className" | "placeholder"> & {
  value: string;
  placeholder: string;
  onDateChange: (value: string) => void;
  className?: string;
};
const formatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

/** The native date control remains the real focusable, tappable form field.
 * Its visual layer avoids iOS's blank empty date UI and intrinsic date width.
 */
export function TransactionDateField({ value, placeholder, onDateChange, className, disabled, ...props }: TransactionDateFieldProps) {
  const valid = isValidTransactionDate(value);
  function sync(event: FormEvent<HTMLInputElement>) {
    onDateChange(event.currentTarget.value);
  }
  return (
    <div className={cn(
      "relative box-border flex h-11 w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-md border border-input bg-transparent px-3 text-base shadow-sm focus-within:ring-1 focus-within:ring-ring md:text-sm",
      disabled && "opacity-50",
      props["aria-invalid"] && "border-expense",
      className,
    )}>
      <span aria-hidden="true" className={cn("min-w-0 flex-1 truncate", !valid && "text-muted-foreground")}>
        {valid ? formatter.format(new Date(value + "T00:00:00Z")) : placeholder}
      </span>
      <Icon name="calendar_month" size={20} className="shrink-0 text-on-surface-variant" />
      <input
        {...props}
        type="date"
        value={value}
        disabled={disabled}
        onInput={sync}
        onChange={sync}
        className="absolute inset-0 z-10 block h-full w-full min-w-0 max-w-full cursor-pointer appearance-none opacity-0"
        style={{ WebkitAppearance: "none", boxSizing: "border-box" }}
      />
    </div>
  );
}

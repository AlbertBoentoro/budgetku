import type { BudgetLimitStatus } from "@/lib/budget-limit-status";

type LimitUsageBarProps = {
  label: string;
  percent: number;
  status: BudgetLimitStatus;
};

export function LimitUsageBar({ label, percent, status }: LimitUsageBarProps) {
  const width = Math.min(100, Math.max(0, percent));
  const barColor =
    status === "over"
      ? "bg-expense"
      : status === "at_limit"
        ? "bg-orange-500"
        : status === "near"
          ? "bg-amber-500"
          : "bg-income";

  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low"
      role="progressbar"
      aria-valuenow={Math.round(width)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div
        className={`h-full rounded-full ${barColor}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

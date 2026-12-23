import type { BudgetLimitStatus } from "@/lib/budget-limit-status";

const colors: Record<BudgetLimitStatus, string> = {
  normal: "bg-income",
  near: "bg-amber-500",
  at_limit: "bg-orange-500",
  over: "bg-expense",
};

export function UsageBar({ label, percent, status }: {
  label: string;
  percent: number;
  status: BudgetLimitStatus;
}) {
  const width = Math.min(100, Math.max(0, percent));
  const barColor = colors[status];
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${width}%` }} />
    </div>
  );
}

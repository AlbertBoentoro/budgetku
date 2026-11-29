import Link from "next/link";
import { AmountText } from "@/components/finance/amount-text";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { addBudgetDays, formatBudgetDate, jakartaBudgetDate } from "@/lib/budget-cycle";
import type { CycleMonthData } from "@/lib/budget-cycle-data";
import { getBudgetLimitStatus } from "@/lib/budget-limit-status";

export function BudgetCycleSection({data,monthParam,incomplete=false}:{data:CycleMonthData;monthParam:string;incomplete?:boolean}) {
  const today=jakartaBudgetDate();
  return <section className="flex flex-col gap-3" aria-label="Anggaran 14 hari">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-title-md text-on-surface">Anggaran 14 hari</h2>
      <Button asChild variant="outline" size="sm"><Link href={`/budget/cycles/new?month=${monthParam}`}><Icon name="add" size={18}/> Tambah</Link></Button>
    </div>
    {incomplete&&<p role="alert" className="text-sm text-expense">Anggaran 14 hari belum dapat dimuat sepenuhnya. Muat ulang.</p>}
    {!incomplete&&!data.groups.length&&!data.upcoming.length&&<p className="text-body-sm text-on-surface-variant">Belum ada anggaran 14 hari. Pilih tanggal mulai sendiri dan batas akan direset tiap 14 hari.</p>}
    {data.groups.map(({rule,categoryName,cycles})=><article key={rule.id} className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-body-md text-on-surface">{categoryName}</p><p className="text-label-xs text-on-surface-variant">Setiap 14 hari · Mulai {formatBudgetDate(rule.effective_from)}</p></div>
        {!rule.effective_until&&<Button asChild variant="ghost" size="sm"><Link href={`/budget/cycles/${rule.id}/edit?month=${monthParam}`}><Icon name="edit" size={18}/> Edit</Link></Button>}
      </div>
      {cycles.map(({window,usage,transactions})=>{
        const active=window.start<=today&&today<window.end;
        const status=getBudgetLimitStatus(usage.planned,usage.spent);
        const color=status==="over"?"bg-expense":status==="at_limit"?"bg-orange-500":status==="near"?"bg-amber-500":"bg-income";
        const statusLabel=status==="over"?"Melebihi batas":status==="at_limit"?"Di batas":status==="near"?"Mendekati batas":"Normal";
        return <details key={window.start} open={active?true:undefined} className="rounded-lg border border-outline-variant p-3">
          <summary className="cursor-pointer text-body-sm">
            <span className="font-medium">{formatBudgetDate(window.start)} – {formatBudgetDate(addBudgetDays(window.end,-1))}</span>
            <span className="ml-2 text-label-xs text-on-surface-variant">{active?"Aktif":window.start>today?"Mendatang":"Selesai"}</span>
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <div className="flex justify-between gap-2"><span className="text-label-md text-on-surface-variant">Terpakai</span><AmountText value={usage.spent}/></div>
            <div className="flex flex-wrap justify-between gap-2 text-label-md text-on-surface-variant"><span>Batas <AmountText value={usage.planned} size="none"/></span><span>Sisa <AmountText value={usage.remaining} size="none" tone={usage.isOverBudget?"expense":"default"}/></span></div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low" role="progressbar" aria-valuenow={Math.round(usage.barPercent)} aria-valuemin={0} aria-valuemax={100} aria-label="Pemakaian siklus"><div className={`h-full rounded-full ${color}`} style={{width:`${usage.barPercent}%`}}/></div>
            <div className="flex justify-between gap-2 text-label-xs text-on-surface-variant"><span>{Math.round(usage.barPercent)}% · {statusLabel}</span><span>Reset {formatBudgetDate(window.end)}</span></div>
            <h3 className="mt-2 text-label-md font-medium">Riwayat transaksi siklus</h3>
            {transactions.length===0?<p className="text-sm text-on-surface-variant">Belum ada pengeluaran pada periode ini.</p>:<ul className="divide-y divide-outline-variant">
              {transactions.map(t=><li key={t.id} className="flex justify-between gap-2 py-2"><div className="min-w-0"><p className="break-words text-body-sm">{t.merchant||t.description||categoryName}</p><p className="text-label-xs text-on-surface-variant">{formatBudgetDate(jakartaBudgetDate(new Date(t.transaction_at)))}</p></div><AmountText value={Number(t.amount)} size="sm" tone="expense"/></li>)}
            </ul>}
          </div>
        </details>;
      })}
    </article>)}
    {data.upcoming.map(({rule,categoryName})=><article key={rule.id} className="flex justify-between gap-3 rounded-xl border border-outline-variant p-3.5"><div><p className="text-body-md">{categoryName}</p><p className="text-label-xs text-on-surface-variant">Dijadwalkan mulai {formatBudgetDate(rule.effective_from)}</p><AmountText value={rule.planned_amount} size="sm"/></div><Button asChild variant="ghost" size="sm"><Link href={`/budget/cycles/${rule.id}/edit?month=${monthParam}`}>Edit</Link></Button></article>)}
  </section>;
}

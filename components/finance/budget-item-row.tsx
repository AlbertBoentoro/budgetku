"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import { computeItemUsage, type BudgetItemView } from "@/lib/budgets";
import type { CycleRuleView } from "@/lib/budget-cycle-data";
import { addBudgetDays, formatBudgetDate, jakartaBudgetDate } from "@/lib/budget-cycle";
import { getBudgetLimitStatus } from "@/lib/budget-limit-status";
import { budgetCategoryHistoryHref } from "@/lib/budget-history-link";
import {
  deleteBudgetItem,
  stopBudgetCycle,
  deleteBudgetCyclesForCategory,
  type ActionResult,
} from "@/app/(app)/budget/actions";
import { AmountText } from "@/components/finance/amount-text";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface BudgetItemRowProps {
  item: BudgetItemView;
  monthParam: string;
  onError: (message: string) => void;
}

export function BudgetItemRow({ item, monthParam, onError }: BudgetItemRowProps) {
  const [isPending, startTransition] = useTransition();
  const { usage } = item;
  const label = item.categoryName ?? "Kategori";
  const historyHref = budgetCategoryHistoryHref(item.category_id, monthParam);
  const pct = Math.round(usage.barPercent);
  const budgetStatus = getBudgetLimitStatus(usage.planned, usage.spent);
  // Four distinct, static Tailwind colors. Keep classes in this component so
  // Tailwind's component scan generates them for both light and dark mode.
  const barColor =
    budgetStatus === "over"
      ? "bg-expense"
      : budgetStatus === "at_limit"
        ? "bg-orange-500"
        : budgetStatus === "near"
          ? "bg-amber-500"
          : "bg-income";

  function handleDelete() {
    const confirmed = window.confirm(
      `Hapus batas untuk "${label}"? Tindakan ini tidak bisa dibatalkan.`,
    );
    if (!confirmed) return;
    startTransition(async () => {
      const result: ActionResult = await deleteBudgetItem(item.id);
      if (!result.ok) {
        onError(result.message);
      }
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3.5">
      <div className="flex items-start gap-3">
        <Link
          href={historyHref}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* One neutral glyph for every category: the stored category icon is
              unvalidated and no name->glyph map exists, so a per-category icon
              would be fabricated. */}
          <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container">
            <Icon name="category" size={20} className="text-on-surface-variant" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="break-words text-body-md text-on-surface">{label}</span>
            <span className="text-label-xs text-on-surface-variant">
              Bulanan · Lihat riwayat transaksi
            </span>
          </span>
        </Link>

        <span className="flex shrink-0 flex-col items-end">
          <AmountText
            value={usage.spent}
            size="none"
            className="text-currency-body text-on-surface"
          />
          <span className="text-label-xs text-on-surface-variant">
            Terpakai
          </span>
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 shrink-0 text-on-surface-variant"
              aria-label={`Aksi untuk ${label}`}
              disabled={isPending}
            >
              <Icon name="more_vert" size={20} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/budget/items/${item.id}/edit?month=${monthParam}`}>
                <Icon name="edit" size={18} />
                Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={handleDelete}
              className="text-expense focus:text-expense"
            >
              <Icon name="delete" size={18} />
              Hapus
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center justify-between gap-3 text-label-md text-on-surface-variant">
        <span className="min-w-0">
          Batas{" "}
          <AmountText
            value={usage.planned}
            size="none"
            className="text-label-md"
          />
        </span>
        <span className="shrink-0">
          Sisa{" "}
          <AmountText
            value={usage.remaining}
            size="none"
            tone={usage.isOverBudget ? "expense" : "default"}
            className="text-label-md"
          />
        </span>
      </div>

      {/* Usage bar width reflects the real ratio; status is also named in text
          + icon below so meaning is never carried by the bar color alone. */}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} ${pct} persen terpakai`}
      >
        <div
          className={`h-full rounded-full ${barColor}`}
          style={{ width: `${usage.barPercent}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-body-sm">
        <span className="text-on-surface-variant">{pct}% terpakai</span>
        {budgetStatus === "over" ? (
          <span className="flex items-center gap-1 text-expense">
            <Icon name="error" size={16} />
            Melebihi batas
          </span>
        ) : budgetStatus === "at_limit" ? (
          <span className="flex items-center gap-1 font-semibold text-orange-700 dark:text-orange-400">
            <Icon name="warning" size={16} />
            Di batas
          </span>
        ) : budgetStatus === "near" ? (
          <span className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
            <Icon name="warning" size={16} />
            Mendekati batas
          </span>
        ) : (
          <span className="flex items-center gap-1 font-semibold text-income">
            <Icon name="check_circle" size={16} />
            Normal
          </span>
        )}
      </div>
    </li>
  );
}

/** One card per category, matching the existing monthly card layout. */
export function CycleBudgetItemRow({groups,monthParam,today,onError}:{groups:CycleRuleView[];monthParam:string;today:string;onError:(message:string)=>void}) {
  const cycles=groups.flatMap(g=>g.cycles.map(c=>({...c,rule:g.rule}))).sort((a,b)=>a.window.start.localeCompare(b.window.start));
  const editable=groups.find(g=>!g.rule.effective_until&&(!g.rule.end_date||g.rule.end_date>=today))?.rule;
  const defaultCycle=cycles.find(c=>c.window.start<=today&&today<c.window.end)??(cycles.find(c=>c.window.start>today)??cycles[cycles.length-1]);
  const [selected,setSelected]=useState(defaultCycle?.window.start??"");
  const [showHistory,setShowHistory]=useState(false);
  const [pending,startTransition]=useTransition();
  const cycle=cycles.find(c=>c.window.start===selected)??defaultCycle;
  const rule=cycle?.rule??editable??groups[0].rule;
  const usage=cycle?.usage??computeItemUsage(Number(rule.planned_amount),0);
  const label=groups[0].categoryName;
  const status=getBudgetLimitStatus(usage.planned,usage.spent);
  const color=status==="over"?"bg-expense":status==="at_limit"?"bg-orange-500":status==="near"?"bg-amber-500":"bg-income";
  const statusLabel=status==="over"?"Melebihi batas":status==="at_limit"?"Di batas":status==="near"?"Mendekati batas":"Normal";
  const statusColor=status==="over"?"text-expense":status==="at_limit"?"text-orange-700 dark:text-orange-400":status==="near"?"text-amber-700 dark:text-amber-500":"text-income";
  function handleCycleDelete(){
    if(!window.confirm(`Hapus seluruh anggaran 14 hari untuk "${label}", termasuk siklus sebelumnya? Transaksi dan kategori tidak ikut dihapus. Tindakan ini tidak dapat dibatalkan.`))return;
    startTransition(async()=>{const result=await deleteBudgetCyclesForCategory(rule.category_id);if(!result.ok)onError(result.message);});
  }
  function handleStop(){
    if(!editable||!window.confirm("Hentikan anggaran ini? Riwayat tetap tersimpan."))return;
    startTransition(async()=>{const result=await stopBudgetCycle(editable.id);if(!result.ok)onError(result.message);});
  }
  return <li className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3.5">
    <div className="flex items-start gap-3">
      <button type="button" onClick={()=>setShowHistory(v=>!v)} aria-expanded={showHistory} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container"><Icon name="category" size={20} className="text-on-surface-variant"/></span>
        <span className="flex min-w-0 flex-1 flex-col"><span className="break-words text-body-md text-on-surface">{label}</span><span className="text-label-xs text-on-surface-variant">Setiap 14 hari · Lihat riwayat transaksi</span></span>
      </button>
      <span className="flex shrink-0 flex-col items-end"><AmountText value={usage.spent} size="none" className="text-currency-body text-on-surface"/><span className="text-label-xs text-on-surface-variant">Terpakai</span></span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 text-on-surface-variant" aria-label={`Aksi untuk ${label}`} disabled={pending}><Icon name="more_vert" size={20}/></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {editable&&<><DropdownMenuItem asChild><Link href={`/budget/cycles/${editable.id}/edit?month=${monthParam}`}><Icon name="edit" size={18}/> Edit</Link></DropdownMenuItem>
          <DropdownMenuItem onSelect={handleStop}>Hentikan</DropdownMenuItem><DropdownMenuSeparator/></>}
          <DropdownMenuItem onSelect={handleCycleDelete} className="text-expense focus:text-expense"><Icon name="delete" size={18}/> Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {cycles.length>0?<select aria-label={`Siklus ${label}`} value={cycle?.window.start??""} onChange={e=>setSelected(e.target.value)} className="h-10 w-full rounded-md border border-input bg-transparent px-2 text-sm text-foreground">
      {cycles.map(c=><option key={c.window.start} value={c.window.start}>{formatBudgetDate(c.window.start)} – {formatBudgetDate(addBudgetDays(c.window.end,-1))}{c.window.start<=today&&today<c.window.end?" · Aktif":""}</option>)}
    </select>:<p className="text-label-md text-on-surface-variant">Mulai {formatBudgetDate(rule.effective_from)}</p>}
    {rule.end_date&&<p className="text-label-xs text-on-surface-variant">{rule.end_date<today?"Berakhir":"Tanggal akhir"}: {formatBudgetDate(rule.end_date)}</p>}
    <div className="flex items-center justify-between gap-3 text-label-md text-on-surface-variant"><span>Batas <AmountText value={usage.planned} size="none" className="text-label-md"/></span><span>Sisa <AmountText value={usage.remaining} size="none" tone={usage.isOverBudget?"expense":"default"} className="text-label-md"/></span></div>
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low" role="progressbar" aria-valuenow={Math.round(usage.barPercent)} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} pemakaian`}><div className={`h-full rounded-full ${color}`} style={{width:`${usage.barPercent}%`}}/></div>
    <div className="flex items-center justify-between gap-2 text-body-sm"><span className="text-on-surface-variant">{Math.round(usage.ratio*100)}% terpakai</span><span className={`flex items-center gap-1 font-semibold ${statusColor}`}><Icon name={status==="over"?"error":status==="normal"?"check_circle":"warning"} size={16}/>{statusLabel}</span></div>
    {showHistory&&<div className="border-t border-outline-variant pt-2"><h3 className="text-label-md font-medium">Riwayat transaksi</h3>{!cycle?.transactions.length?<p className="py-2 text-body-sm text-on-surface-variant">Belum ada pengeluaran pada periode ini.</p>:<ul className="divide-y divide-outline-variant">{cycle.transactions.map(t=><li key={t.id} className="flex justify-between gap-2 py-2"><div className="min-w-0"><p className="break-words text-body-sm">{t.merchant||t.description||label}</p><p className="text-label-xs text-on-surface-variant">{formatBudgetDate(jakartaBudgetDate(new Date(t.transaction_at)))}</p></div><AmountText value={Number(t.amount)} size="sm" tone="expense"/></li>)}</ul>}</div>}
  </li>;
}

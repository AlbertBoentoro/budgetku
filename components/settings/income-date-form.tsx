"use client";
import {useState,useTransition} from "react";
import {Button} from "@/components/ui/button";
import {saveIncomeDay} from "@/app/(app)/settings/income-date/actions";
import {activeBudgetPeriodMonth,budgetPeriodForMonth,budgetPeriodLabel,formatBudgetDate,nextIncomeRule,withIncomeRule,addBudgetDays,type IncomeRule} from "@/lib/budget-cycle";

export function IncomeDateForm({rules,nowISO}:{rules:IncomeRule[];nowISO:string}){
 const now=new Date(nowISO);
 const [saved,setSaved]=useState(rules);
 const [day,setDay]=useState(rules.at(-1)?.income_day??1);
 const [pending,startTransition]=useTransition();
 const [message,setMessage]=useState<{ok:boolean;message:string}|null>(null);
 const active=activeBudgetPeriodMonth(now,saved);
 const current=budgetPeriodForMonth(active,saved);
 const next=nextIncomeRule(day,now,saved);
 const proposed=withIncomeRule(saved,next);
 const firstMonth=next.effective_month.slice(0,7);
 const precedingMonth=addBudgetDays(next.effective_month,-1).slice(0,7);
 const changed=day!==(saved.at(-1)?.income_day??1);
 const first=budgetPeriodForMonth(firstMonth,proposed);
 const preceding=budgetPeriodForMonth(precedingMonth,proposed);
 const pendingRule=saved.find(r=>budgetPeriodForMonth(r.effective_month.slice(0,7),saved).startISO>nowISO);
 function save(){
  if(!changed||pending)return;
  if(!window.confirm("Simpan tanggal gajian? Periode transisi: "+budgetPeriodLabel(preceding)+". Periode berikutnya: "+budgetPeriodLabel(first)+". Transaksi dan saldo tidak berubah."))return;
  startTransition(async()=>{
   const result=await saveIncomeDay(day,next.effective_month);
   setMessage(result);
   if(result.ok)setSaved(proposed);
  });
 }
 return <div className="flex flex-col gap-4">
  <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-2">
   <p className="text-body-sm text-on-surface-variant">Periode anggaran berjalan</p>
   <p className="text-title-md font-semibold">{budgetPeriodLabel(current)}</p>
   {pendingRule&&<p className="text-body-sm text-on-surface-variant">Tanggal gajian baru mulai {formatBudgetDate(budgetPeriodForMonth(pendingRule.effective_month.slice(0,7),saved).start)}.</p>}
  </div>
  <form onSubmit={e=>{e.preventDefault();save();}} className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-4">
   <label htmlFor="income-day" className="text-body-md font-medium">Tanggal gajian setiap bulan</label>
   <select id="income-day" value={day} disabled={pending} onChange={e=>{setDay(Number(e.target.value));setMessage(null);}} className="h-11 w-full rounded-md border border-outline-variant bg-surface px-3 text-body-md">
    {Array.from({length:31},(_,i)=><option key={i+1} value={i+1}>Setiap tanggal {i+1}</option>)}
   </select>
   <p className="text-body-sm text-on-surface-variant">Hanya anggaran bulanan yang mengikuti tanggal gajian. Anggaran 14 hari tetap mengikuti siklusnya sendiri. Jika tanggal tidak tersedia, gunakan tanggal terakhir bulan tersebut.</p>
   {changed&&<div className="rounded-lg bg-surface-container p-3 flex flex-col gap-2 text-body-sm">
    <p>Periode transisi: <strong>{budgetPeriodLabel(preceding)}</strong></p>
    <p>Periode baru: <strong>{budgetPeriodLabel(first)}</strong></p>
    <p>Riwayat sebelum periode transisi tidak berubah.</p>
   </div>}
   {message&&<p role={message.ok?"status":"alert"} className={message.ok?"text-primary text-body-sm":"text-expense text-body-sm"}>{message.message}</p>}
   <Button type="submit" disabled={!changed||pending} className="h-11 w-full disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:opacity-100">{pending?"Menyimpan...":"Simpan pengaturan"}</Button>
  </form>
 </div>;
}

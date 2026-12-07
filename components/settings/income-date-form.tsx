"use client";
import { useToast } from "@/components/shared/toast-provider";

import {useState,useTransition} from "react";
import {Button} from "@/components/ui/button";
import {saveIncomeDay} from "@/app/(app)/settings/income-date/actions";
import {activeBudgetPeriodMonth,budgetPeriodForMonth,budgetPeriodLabel,nextIncomeRule,withIncomeRule,type IncomeRule} from "@/lib/budget-cycle";

export function IncomeDateForm({rules,nowISO}:{rules:IncomeRule[];nowISO:string}){
 const toast=useToast();
 const now=new Date(nowISO);
 const [saved,setSaved]=useState(rules);
 const [day,setDay]=useState(rules.at(-1)?.income_day??1);
 const [pending,startTransition]=useTransition();
 const [message,setMessage]=useState<{ok:boolean;message:string}|null>(null);
 function chooseDay(value:number){setDay(value);setMessage(null);}
 const active=activeBudgetPeriodMonth(now,saved);
 const current=budgetPeriodForMonth(active,saved);
 const next=nextIncomeRule(day,now,saved);
 const proposed=withIncomeRule(saved,next);
 const changed=day!==(saved.at(-1)?.income_day??1);
 const first=budgetPeriodForMonth(activeBudgetPeriodMonth(now,proposed),proposed);
 const upcoming=budgetPeriodForMonth(next.effective_month.slice(0,7),proposed);
 function save(){
  if(!changed||pending)return;
  startTransition(async()=>{
   const result=await saveIncomeDay(day,next.effective_month).catch(()=>({ok:false,message:"Hasil penyimpanan belum dapat dipastikan. Muat ulang pengaturan."}));
   setMessage(result);
   toast({tone:result.ok?"success":"error",message:result.message});
   if(result.ok)setSaved(proposed);
  });
 }
 return <div className="flex flex-col gap-4">
  <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-2">
   <p className="text-body-sm text-on-surface-variant">Periode anggaran berjalan</p>
   <p className="text-title-md font-semibold">{budgetPeriodLabel(current)}</p>
  </div>
  <form onSubmit={e=>{e.preventDefault();save();}} className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 flex flex-col gap-4">
   <h2 id="income-picker-title" className="border-b border-outline-variant pb-3 text-center text-title-lg font-semibold">Pilih Tanggal</h2>
   <div id="income-day" className="grid grid-cols-7 gap-y-2" role="group" aria-labelledby="income-picker-title">
    {Array.from({length:31},(_,i)=>i+1).map(value=><button key={value} data-day={value} type="button" disabled={pending} aria-label={"Tanggal "+value} aria-pressed={value===day} onClick={()=>chooseDay(value)} className={"mx-auto flex aspect-square w-full max-w-12 items-center justify-center rounded-full text-body-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 "+(value===day?"bg-primary text-primary-foreground":"text-on-surface hover:bg-surface-container")}>{value}</button>)}
   </div>
   <p className="text-center text-body-sm text-on-surface-variant">Setiap tanggal {day}</p>
   <p className="text-body-sm text-on-surface-variant">Periode pertama tetap dimulai pada tanggal 1. Periode berikutnya mengikuti tanggal gajian. Riwayat yang telah selesai sebelumnya tetap utuh. Anggaran 14 hari tetap mengikuti siklusnya sendiri. Tanggal 29–31 menyesuaikan hari terakhir bulan.</p>
   {changed&&<div className="flex flex-col gap-1 text-body-sm text-on-surface-variant"><p>Periode setelah disimpan: <strong>{budgetPeriodLabel(first)}</strong></p><p>Mulai tanggal gajian baru: <strong>{budgetPeriodLabel(upcoming)}</strong></p></div>}
   {message&&<p role={message.ok?"status":"alert"} className={message.ok?"text-primary text-body-sm":"text-expense text-body-sm"}>{message.message}</p>}
   <Button type="submit" disabled={!changed||pending} className="h-11 w-full disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:opacity-100">{pending?"Menyimpan...":"Simpan pengaturan"}</Button>
  </form>
 </div>;
}

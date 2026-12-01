"use client";
import {useRef,useState,useTransition} from "react";
import {Icon} from "@/components/ui/icon";
import {Button} from "@/components/ui/button";
import {saveIncomeDay} from "@/app/(app)/settings/income-date/actions";
import {activeBudgetPeriodMonth,budgetPeriodForMonth,budgetPeriodLabel,formatBudgetDate,nextIncomeRule,withIncomeRule,addBudgetDays,type IncomeRule} from "@/lib/budget-cycle";

export function IncomeDateForm({rules,nowISO}:{rules:IncomeRule[];nowISO:string}){
 const now=new Date(nowISO);
 const [saved,setSaved]=useState(rules);
 const [day,setDay]=useState(rules.at(-1)?.income_day??1);
 const [pending,startTransition]=useTransition();
 const [message,setMessage]=useState<{ok:boolean;message:string}|null>(null);
 const dialogRef=useRef<HTMLDialogElement>(null);
 const pickerRef=useRef<HTMLButtonElement>(null);
 function openPicker(){
  const dialog=dialogRef.current;
  if(!dialog||dialog.open)return;
  dialog.showModal();
  dialog.querySelector<HTMLButtonElement>('button[data-day="'+day+'"]')?.focus();
 }
 function closePicker(){dialogRef.current?.close();}
 function chooseDay(value:number){setDay(value);setMessage(null);closePicker();}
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
   <button ref={pickerRef} id="income-day" type="button" aria-haspopup="dialog" disabled={pending} onClick={openPicker} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border border-outline bg-surface px-4 text-left text-body-md font-medium text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
    <span>Setiap tanggal {day}</span>
    <Icon name="expand_more" size={22} className="shrink-0 text-on-surface-variant"/>
   </button>
   <p className="text-body-sm text-on-surface-variant">Hanya anggaran bulanan yang mengikuti tanggal gajian. Anggaran 14 hari tetap mengikuti siklusnya sendiri. Jika tanggal tidak tersedia, gunakan tanggal terakhir bulan tersebut.</p>
   {changed&&<div className="rounded-lg bg-surface-container p-3 flex flex-col gap-2 text-body-sm">
    <p>Periode transisi: <strong>{budgetPeriodLabel(preceding)}</strong></p>
    <p>Periode baru: <strong>{budgetPeriodLabel(first)}</strong></p>
    <p>Riwayat sebelum periode transisi tidak berubah.</p>
   </div>}
   {message&&<p role={message.ok?"status":"alert"} className={message.ok?"text-primary text-body-sm":"text-expense text-body-sm"}>{message.message}</p>}
   <Button type="submit" disabled={!changed||pending} className="h-11 w-full disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:opacity-100">{pending?"Menyimpan...":"Simpan pengaturan"}</Button>
  </form>
  <dialog ref={dialogRef} aria-labelledby="income-picker-title" onClose={()=>pickerRef.current?.focus()} onClick={event=>{if(event.target===event.currentTarget)closePicker();}} className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border-0 bg-surface-container-lowest p-0 text-on-surface shadow-xl backdrop:bg-black/40">
   <div className="flex flex-col gap-4 px-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
    <div aria-hidden="true" className="mx-auto h-1 w-16 rounded-full bg-outline-variant"/>
    <h2 id="income-picker-title" className="border-b border-outline-variant px-3 pb-4 text-center text-title-lg font-semibold">Pilih Tanggal</h2>
    <div className="grid grid-cols-7 gap-y-2" role="group" aria-label="Tanggal gajian setiap bulan">
     {Array.from({length:31},(_,i)=>i+1).map(value=><button key={value} data-day={value} type="button" aria-label={"Tanggal "+value} aria-pressed={value===day} onClick={()=>chooseDay(value)} className={"mx-auto flex aspect-square w-full max-w-12 items-center justify-center rounded-full text-body-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 "+(value===day?"bg-primary text-primary-foreground":"text-on-surface hover:bg-surface-container")}>{value}</button>)}
    </div>
    <p className="px-3 text-center text-body-sm text-on-surface-variant">Tanggal 29–31 mengikuti hari terakhir pada bulan yang lebih pendek.</p>
    <Button type="button" variant="secondary" onClick={closePicker} className="mx-2 h-12 bg-surface-container text-on-surface hover:bg-surface-container-high">Kembali</Button>
   </div>
  </dialog>
 </div>;
}

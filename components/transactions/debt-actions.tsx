"use client";
import {useEffect,useId,useRef,useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {useToast} from "@/components/shared/toast-provider";
import Link from "next/link";
import {formatTransactionAmountInput,parseTransactionAmountInput,transactionAmountInputFromValue} from "@/lib/transaction-amount-input";
import {changeGroup,resolveDebt} from "@/app/(app)/transactions/debts/actions";
import type {DebtItem,DebtOverview} from "@/lib/transactions/debt-data";
import {jakartaDate} from "@/lib/transactions/debt-lifecycle";
const money=(amount:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(amount);
const dateLabel=(date:string)=>new Intl.DateTimeFormat("id-ID",{dateStyle:"long",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
function DebtDecision({item,accounts,today,onDone}:{item:DebtItem;accounts:DebtOverview["accounts"];today:string;onDone:()=>void}){
 const router=useRouter(),toast=useToast(),dateId=useId(),accountField=useId();
 const [decision,setDecision]=useState<"settle"|"reschedule"|null>(null);
 const [date,setDate]=useState("");
 const [accountId,setAccountId]=useState(accounts.some(a=>a.id===item.accountId)?item.accountId:accounts[0]?.id??"");
 const [raw,setRaw]=useState(transactionAmountInputFromValue(item.remaining));
 const request=useRef<string|null>(null);
 const amount=parseTransactionAmountInput(raw);
 const [error,setError]=useState("");
 const [pending,start]=useTransition();
 const tomorrow=new Date(today+"T00:00:00Z");tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 const nextDate=tomorrow.toISOString().slice(0,10);
 function choose(next:"settle"|"reschedule"){setDecision(next);setDate("");setError("");}
 function save(){
  if(!decision||pending)return;
  const valid=decision==="settle"?date>=item.date&&date<=today&&Boolean(accountId):date>today&&date>=item.date;
  if(!date||!valid){setError("Periksa tanggal dan rekening.");return;}
  if(item.groupId&&decision==="settle"&&(!amount||amount>item.remaining)){
    setError("Masukkan nominal lebih dari nol hingga "+money(item.remaining)+".");return;
  }
  start(async()=>{
   const result=await (item.groupId ? changeGroup({
     groupId:item.groupId,revision:item.revision,requestId:request.current??=crypto.randomUUID(),
     kind:decision==="settle"?"pay":"reschedule",amount:amount??undefined,origin:item.id,account:accountId,date,
   }) : resolveDebt({id:item.id,decision,date,accountId})).catch(()=>({ok:false as const,message:"Hasil belum dapat dipastikan. Muat ulang sebelum mencoba lagi."}));
   if(!result.ok){setError(result.message);toast({tone:"error",message:result.message});return;}
   toast({tone:"success",message:decision==="settle"?(item.kind==="debt"?"Utang berhasil dilunasi.":amount && amount<item.remaining?"Pembayaran sebagian tercatat.":"Piutang berhasil dikembalikan."):"Jatuh tempo berhasil diperbarui."});
   onDone();router.refresh();
  });
 }
 return <div className="flex min-w-0 flex-col gap-3">
  <p className="text-body-sm text-on-surface-variant">{item.kind==="debt"?"Apakah utang ini sudah dibayar?":"Apakah uang yang dipinjamkan sudah dikembalikan?"}</p>
  <div className="grid grid-cols-2 gap-2">
   <Button type="button" variant={decision==="reschedule"?"default":"outline"} aria-pressed={decision==="reschedule"} disabled={pending} onClick={()=>choose("reschedule")}>Belum</Button>
   <Button type="button" variant={decision==="settle"?"default":"outline"} aria-pressed={decision==="settle"} disabled={pending} onClick={()=>choose("settle")}>Sudah</Button>
  </div>
  {decision&&<div className="flex flex-col gap-2">
   <Label htmlFor={dateId}>{decision==="settle"?item.groupId?"Tanggal pengembalian":"Tanggal pelunasan aktual":"Jatuh tempo berikutnya"}</Label>
   <Input id={dateId} type="date" required min={decision==="settle"?item.date:nextDate} max={decision==="settle"?today:undefined} value={date} onChange={e=>setDate(e.target.value)} disabled={pending} className="h-11 min-w-0"/>
   {decision==="settle"&&item.groupId&&<label className="grid gap-1 text-sm">
     Nominal pengembalian (Rp)
     <Input className="h-11" inputMode="decimal" value={raw} disabled={pending}
       onChange={e=>{setRaw(formatTransactionAmountInput(e.target.value,raw));setError("");}} />
     <span>Maksimal {money(item.remaining)}</span>
   </label>}
   {decision==="settle"&&<><Label htmlFor={accountField}>Rekening aktual</Label><select id={accountField} value={accountId} onChange={e=>setAccountId(e.target.value)} disabled={pending} className="h-11 min-w-0 rounded-md border border-input bg-background px-3">{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select><p className="text-body-sm text-on-surface-variant">Saldo akan {item.kind==="debt"?"berkurang":"bertambah"} {money(item.groupId ? amount??0 : item.amount)}.</p></>}
   {decision==="reschedule"&&<p className="text-body-sm text-on-surface-variant">Saldo tidak berubah.</p>}
   <Button type="button" disabled={pending||!date||(decision==="settle"&&!accountId)} onClick={save}>{pending?"Menyimpan...":decision==="settle"?item.groupId?"Catat pengembalian":"Konfirmasi pelunasan":"Simpan tanggal"}</Button>
  </div>}
  {error&&<p role="alert" className="text-body-sm text-expense">{error}</p>}
 </div>;
}
export function DebtList({overview,group=false}:{overview:DebtOverview;group?:boolean}){
 const [hidden,setHidden]=useState<string[]>([]);
 const outstanding=overview.items.filter(x=>!x.settled);
 const sum=(kind:DebtItem["kind"])=>outstanding.filter(x=>x.kind===kind).reduce((total,x)=>total+x.remaining,0);
 return <section className="flex flex-col gap-4">
  <div className="grid grid-cols-2 gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
   <div className="min-w-0"><p className="text-body-sm text-on-surface-variant">{group?"Sudah kembali":"Total utang"}</p><strong className={group?"break-words":"break-words text-expense"}>{money(group?overview.items.reduce((n,x)=>n+x.paid,0):sum("debt"))}</strong></div>
   <div className="min-w-0"><p className="text-body-sm text-on-surface-variant">{group?"Sisa piutang":"Total piutang"}</p><strong className="break-words text-income">{money(sum("receivable"))}</strong></div>
  </div>
  {overview.items.length===0&&<p className="text-body-sm text-on-surface-variant">Belum ada utang atau piutang yang dicatat.</p>}
  {overview.items.map(item=><article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
   <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold">{item.counterparty}</p><p className="text-body-sm text-on-surface-variant">{item.kind==="debt"?"Utang":"Piutang"} · {item.settled?"Lunas":item.paid>0?"Sebagian":item.dueDate<=overview.today?"Jatuh tempo":"Belum lunas"}</p></div><strong className="break-words">{money(item.amount)}</strong></div>
   {item.groupId && !group && <Link className="py-2 font-semibold underline" href={`/transactions/split/${item.groupId}`}>Detail patungan</Link>}
   {item.groupId && <p className="text-sm">Dikembalikan {money(item.paid)} · Sisa {money(item.remaining)}</p>}
   <p className="text-body-sm text-on-surface-variant">{item.settled&&item.paymentDate?"Lunas "+dateLabel(item.paymentDate):"Jatuh tempo "+dateLabel(item.dueDate)}</p>
   {!item.settled&&!hidden.includes(item.id+":"+item.dueDate+":"+item.revision)&&<DebtDecision key={item.id+item.dueDate+item.revision} item={item} accounts={overview.accounts} today={overview.today} onDone={()=>setHidden(previous=>[...previous,item.id+":"+item.dueDate+":"+item.revision])}/>}
  </article>)}
 </section>;
}
export function DebtDueReminder({overview}:{overview:DebtOverview}){
 const dialog=useRef<HTMLDialogElement>(null),router=useRouter();
 const [dismissed,setDismissed]=useState<string[]>([]);
 const item=overview.items.find(x=>!x.settled&&x.dueDate<=overview.today&&!dismissed.includes(x.id));
 const id=item?.id;
 useEffect(()=>{const d=dialog.current;if(id&&d&&!d.open)d.showModal();if(!id&&d?.open)d.close();},[id]);
 useEffect(()=>{
  function refresh(){if(document.visibilityState==="visible"&&jakartaDate(new Date())!==overview.today)router.refresh();}
  document.addEventListener("visibilitychange",refresh);const timer=window.setInterval(refresh,60000);
  return()=>{document.removeEventListener("visibilitychange",refresh);window.clearInterval(timer);};
 },[router,overview.today]);
 if(!item)return null;
 function close(){setDismissed(previous=>[...previous,item!.id]);}
 return <dialog ref={dialog} aria-labelledby="debt-reminder-title" onCancel={e=>{e.preventDefault();close();}} className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-on-surface backdrop:bg-black/50">
  <div className="flex flex-col gap-3">
   <h2 id="debt-reminder-title" className="text-title-lg font-semibold">{item.kind==="debt"?"Utang jatuh tempo":"Piutang jatuh tempo"}</h2>
   <p className="break-words">{item.counterparty} · {money(item.remaining)}</p>
   <p className="text-body-sm text-on-surface-variant">{dateLabel(item.dueDate)}</p>
   <DebtDecision key={item.id+item.revision} item={item} accounts={overview.accounts} today={overview.today} onDone={close}/>
   <Button variant="ghost" type="button" onClick={close}>Tutup sementara</Button>
  </div>
 </dialog>;
}

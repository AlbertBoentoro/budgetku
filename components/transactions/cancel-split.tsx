"use client";
import {useRef,useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import {Button} from "@/components/ui/button";
import {useToast} from "@/components/shared/toast-provider";
import {changeGroup} from "@/app/(app)/transactions/debts/actions";

export function CancelSplit({id,revision}:{id:string;revision:number}){
  const [confirm,setConfirm]=useState(false);
  const [pending,start]=useTransition();
  const request=useRef<string|null>(null);
  const router=useRouter(), toast=useToast();
  if(!confirm)return <Button variant="outline" className="h-11 text-expense" onClick={()=>setConfirm(true)}>Batalkan patungan</Button>;
  return <div className="grid gap-3 rounded-xl border border-expense p-4">
    <p>Batalkan seluruh patungan? Semua piutang dan pengeluaran grup ini akan dihapus. Saldo atau limit dan anggaran akan dihitung ulang.</p>
    <Button variant="destructive" disabled={pending} className="h-11" onClick={()=>start(async()=>{
      const result=await changeGroup({kind:"cancel",groupId:id,revision,requestId:request.current??=crypto.randomUUID()})
        .catch(()=>({ok:false as const,message:"Muat ulang untuk memastikan status patungan."}));
      if(!result.ok){toast({tone:"error",message:result.message});return;}
      toast({tone:"success",message:"Patungan dibatalkan.",afterRoute:"/transactions"});
      router.replace("/transactions");
    })}>{pending?"Membatalkan...":"Ya, batalkan patungan"}</Button>
    <Button variant="outline" onClick={()=>setConfirm(false)} disabled={pending}>Kembali</Button>
  </div>;
}

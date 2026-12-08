import {Suspense} from "react";
import Link from "next/link";
import {connection} from "next/server";
import {createClient} from "@/lib/supabase/server";
import {loadDebtOverview} from "@/lib/transactions/debt-data";
import {DebtList} from "@/components/transactions/debt-actions";
import {AppHeader} from "@/components/layout/app-header";
import {AppBackLink} from "@/components/layout/app-back-link";
import {PageContainer} from "@/components/layout/page-container";
import {Button} from "@/components/ui/button";
async function DebtContent(){
 await connection();
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return <p role="alert">Sesi berakhir.</p>;
 try{
  const overview=await loadDebtOverview(supabase,user.id);
  return <div className="flex flex-col gap-4"><Button asChild><Link href="/transactions/new">Catat transaksi</Link></Button><DebtList overview={overview}/></div>;
 }catch{return <p role="alert">Utang dan piutang belum dapat dimuat. Coba lagi.</p>;}
}
export default function DebtsPage(){
 return <><AppHeader title="Utang & piutang" titleAction={<AppBackLink href="/transactions" label="Kembali ke Transaksi"/>}/><PageContainer><Suspense fallback={<p>Memuat...</p>}><DebtContent/></Suspense></PageContainer></>;
}

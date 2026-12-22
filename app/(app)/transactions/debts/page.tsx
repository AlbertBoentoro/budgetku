import {fetchAllPages} from "@/lib/supabase/fetch-all-pages";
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
  const [overview,cancelled]=await Promise.all([
    loadDebtOverview(supabase,user.id),
    fetchAllPages((from,to)=>supabase.from("split_events").select("split_id,created_at")
      .eq("user_id",user.id).eq("kind","cancel").order("created_at",{ascending:false}).order("split_id").range(from,to)),
  ]);
  return <div className="flex flex-col gap-4"><Button asChild><Link href="/transactions/new">Catat transaksi</Link></Button>{cancelled.length>0&&<details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-semibold">Patungan dibatalkan ({cancelled.length})</summary>
    {cancelled.map(event=><Link className="block py-3 underline" key={event.split_id}
      href={`/transactions/split/${event.split_id}`}>Dibatalkan {new Date(event.created_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})} WIB</Link>)}
  </details>}
  <DebtList overview={overview}/></div>;
 }catch{return <p role="alert">Utang dan piutang belum dapat dimuat. Coba lagi.</p>;}
}
export default function DebtsPage(){
 return <><AppHeader title="Utang & piutang" titleAction={<AppBackLink href="/transactions" label="Kembali ke Transaksi"/>}/><PageContainer><Suspense fallback={<p>Memuat...</p>}><DebtContent/></Suspense></PageContainer></>;
}

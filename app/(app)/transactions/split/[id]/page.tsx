import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import { fetchActiveAccounts,fetchUsableCategories } from "@/lib/transactions";
import { loadDebtOverview } from "@/lib/transactions/debt-data";
import { formatIdrCurrency as money } from "@/lib/idr-money";
import { transactionAmountInputFromValue } from "@/lib/transaction-amount-input";
import { TransactionForm } from "@/components/finance/transaction-form";
import { AppHeader } from "@/components/layout/app-header";
import { AppBackLink } from "@/components/layout/app-back-link";
import { PageContainer } from "@/components/layout/page-container";
import { DebtList } from "@/components/transactions/debt-actions";
import { CancelSplit } from "@/components/transactions/cancel-split";
import { Button } from "@/components/ui/button";
import { createTransaction } from "../../actions";

type Props={params:Promise<{id:string}>;searchParams:Promise<{edit?:string}>};
type Snapshot={total:number;account:string;category:string;date:string;merchant:string|null;description:string|null;
  mode:"equal"|"manual";due:string;people:{name:string;amount:number;due:string}[]};
const labels:Record<string,string>={create:"Patungan dibuat",edit:"Pembagian diubah",pay:"Pengembalian",reschedule:"Jatuh tempo diubah",cancel:"Patungan dibatalkan"};

async function Content({params,searchParams}:Props){
  await connection();
  const {id}=await params;
  if(!/^[0-9a-f-]{36}$/i.test(id))notFound();
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)notFound();
  const events=await fetchAllPages((from,to)=>db.from("split_events").select("kind,payload,revision,created_at")
    .eq("user_id",user.id).eq("split_id",id).order("revision",{ascending:false}).range(from,to));
  const latest=events[0];
  const record=events.find(e=>e.kind==="create"||e.kind==="edit");
  if(!record)notFound();
  const data=record.payload as unknown as Snapshot;
  const cancelled=latest.kind==="cancel";
  const locked=events.some(e=>e.kind==="pay");
  const [overview,accounts,categories]=await Promise.all([
    loadDebtOverview(db,user.id,id),fetchActiveAccounts(db,user.id),fetchUsableCategories(db,user.id,"expense"),
  ]);
  const accountName=(key:string)=>accounts.find(a=>a.id===key)?.name??"Rekening diarsipkan";
  const who=(origin?:string)=>overview.items.find(i=>i.id===origin)?.counterparty??"Peserta";
  if(!cancelled&&!locked&&(await searchParams).edit==="1"){
    const draft={mode:data.mode,people:data.people.map((p,i)=>{
      const due=overview.items.find(item=>item.counterparty===p.name)?.dueDate??p.due;
      return {id:"friend-"+i,name:p.name,raw:transactionAmountInputFromValue(p.amount),due:due===data.due?"":due};
    })};
    return <TransactionForm mode="edit" action={createTransaction} accounts={accounts} incomeCategories={[]}
      expenseCategories={categories} allowDebt allowRecurring={false} currentMonth={data.date.slice(0,7)}
      initialValues={{transaction_type:"expense",amount:data.total,account_id:data.account,category_id:data.category,
        transaction_at:data.date,merchant:data.merchant,description:data.description,destination_account_id:null}}
      groupEdit={{id,revision:latest.revision,due:data.due,draft}} submitText="Simpan patungan" />;
  }
  const mine=data.people.reduce((rest,p)=>rest-Math.round(p.amount*100),Math.round(data.total*100))/100;
  return <div className="grid gap-4 [overflow-wrap:anywhere]">
    <section className="grid min-w-0 gap-2 rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold">{data.merchant||"Patungan"}{cancelled?" · Dibatalkan":""}</h2>
      <strong className="text-2xl tabular-nums">{money(data.total)}</strong>
      <p>{data.date} · {accountName(data.account)} · {categories.find(c=>c.id===data.category)?.name??"Kategori diarsipkan"}</p>
      {data.description&&<p>{data.description}</p>}
      <p>Porsi kamu {money(mine)}</p>
      {!cancelled && (locked ? <p className="text-sm">Sudah ada pengembalian. Edit dan pembatalan terkunci agar riwayat pembayaran tetap utuh.</p> :
        <><Button asChild className="h-11"><Link href={`/transactions/split/${id}?edit=1`}>Edit patungan</Link></Button>
        <CancelSplit id={id} revision={latest.revision}/></>)}
    </section>
    {!cancelled&&<DebtList overview={overview} group/>}
    <section className="grid min-w-0 gap-3 rounded-xl border border-border p-4">
      <h2 className="font-semibold">Riwayat patungan</h2>
      {events.map(e=>{
        const details=e.payload as unknown as Snapshot & {amount?:number;origin?:string};
        return <div key={e.revision} className="text-sm">
          <strong>{labels[e.kind]}</strong> · {new Date(e.created_at).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})} WIB
          {(e.kind==="create"||e.kind==="edit") && <p>{money(details.total)} · {details.people.map(p=>p.name+" "+money(p.amount)+" ("+p.due+")").join(" · ")}</p>}
          {(e.kind==="pay"||e.kind==="reschedule") && <p>{who(details.origin)} · {details.date}{e.kind==="pay"&&details.amount ? " · "+money(details.amount)+" · "+accountName(details.account):""}</p>}
        </div>;
      })}
    </section>
  </div>;
}

export default function SplitPage(props:Props){
  return <><AppHeader title="Detail patungan" titleAction={<AppBackLink href="/transactions" label="Kembali ke transaksi"/>}/>
    <PageContainer><Suspense fallback={<p>Memuat patungan...</p>}><Content {...props}/></Suspense></PageContainer></>;
}

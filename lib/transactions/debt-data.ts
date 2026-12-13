import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { createClient } from "@/lib/supabase/server";
import { jakartaDate } from "./debt-lifecycle";
type Client = Awaited<ReturnType<typeof createClient>>;
export type DebtItem = { id:string; kind:"debt"|"receivable"; amount:number; accountId:string; counterparty:string; date:string; dueDate:string; settled:boolean; paymentDate:string|null };
export type DebtOverview={items:DebtItem[];accounts:{id:string;name:string}[];today:string};
export async function loadDebtOverview(supabase:Client,userId:string):Promise<DebtOverview>{
 const today=jakartaDate(new Date());
 const rows=await fetchAllPages((from,to)=>supabase.from("transactions").select("id,transaction_type,amount,account_id,merchant,transaction_at,debt_due_date,debt_origin_id").eq("user_id",userId).in("transaction_type",["debt","receivable","debt_payment","receivable_payment"]).order("id").range(from,to));
 const payments=new Map(rows.filter(r=>r.debt_origin_id).map(r=>[r.debt_origin_id,r]));
 const items:DebtItem[]=rows.flatMap<DebtItem>(r=>{
  if((r.transaction_type!=="debt"&&r.transaction_type!=="receivable")||!r.debt_due_date)return [];
  const payment=payments.get(r.id);
  return [{id:r.id,kind:r.transaction_type,amount:Number(r.amount),accountId:r.account_id,counterparty:r.merchant??"Pihak terkait",date:r.transaction_at.slice(0,10),dueDate:r.debt_due_date,settled:Boolean(payment),paymentDate:payment?.transaction_at.slice(0,10)??null}];
 }).sort((a,b)=>Number(a.settled)-Number(b.settled)||a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
 const {data,error}=await supabase.from("accounts").select("id,name").eq("user_id",userId).eq("is_archived",false).eq("currency","IDR").order("name");
 if(error)throw Error("Rekening gagal dimuat");
 return {items,accounts:data??[],today};
}

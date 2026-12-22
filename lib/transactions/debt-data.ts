import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import type { createClient } from "@/lib/supabase/server";
import { jakartaDate } from "./debt-lifecycle";
import { paymentProgress } from "./split-payments";

type Client = Awaited<ReturnType<typeof createClient>>;
export type DebtItem = {
  id:string; kind:"debt"|"receivable"; amount:number; accountId:string; counterparty:string;
  date:string; dueDate:string; settled:boolean; paymentDate:string|null; paid:number;
  remaining:number; groupId:string|null; revision:number;
};
export type DebtOverview={items:DebtItem[];accounts:{id:string;name:string}[];today:string};

export async function loadDebtOverview(supabase:Client,userId:string,groupId?:string):Promise<DebtOverview>{
  const today=jakartaDate(new Date());
  const rows=await fetchAllPages((from,to)=>{
    const query=supabase.from("transactions")
      .select("id,transaction_type,amount,account_id,merchant,transaction_at,debt_due_date,debt_origin_id,split_id")
      .eq("user_id",userId).in("transaction_type",["debt","receivable","debt_payment","receivable_payment"])
      .order("id").range(from,to);
    return groupId ? query.eq("split_id",groupId) : query;
  });
  const revisions=new Map<string,number>();
  if(rows.some(r=>r.split_id)){
    const events=await fetchAllPages((from,to)=>{
      const query=supabase.from("split_events").select("split_id,revision").eq("user_id",userId)
        .order("split_id").order("revision").range(from,to);
      return groupId ? query.eq("split_id",groupId) : query;
    });
    for(const event of events) revisions.set(event.split_id,event.revision);
  }
  const payments=new Map<string,typeof rows>();
  for(const row of rows){
    if(!row.debt_origin_id)continue;
    const list=payments.get(row.debt_origin_id)??[];
    list.push(row);
    payments.set(row.debt_origin_id,list);
  }
  const items=rows.flatMap<DebtItem>(r=>{
    if((r.transaction_type!=="debt"&&r.transaction_type!=="receivable")||!r.debt_due_date)return [];
    return [{id:r.id,kind:r.transaction_type,amount:Number(r.amount),accountId:r.account_id,
      counterparty:r.merchant??"Pihak terkait",date:r.transaction_at.slice(0,10),dueDate:r.debt_due_date,
      groupId:r.split_id??null,revision:revisions.get(r.split_id??"")??0,
      ...paymentProgress(Number(r.amount),payments.get(r.id)??[])}];
  }).sort((a,b)=>Number(a.settled)-Number(b.settled)||a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id));
  const {data,error}=await supabase.from("accounts").select("id,name").eq("user_id",userId)
    .eq("is_archived",false).eq("currency","IDR").order("name");
  if(error)throw Error("Rekening gagal dimuat");
  return {items,accounts:data??[],today};
}

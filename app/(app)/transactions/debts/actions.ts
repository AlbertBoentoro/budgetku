"use server";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
export type DebtActionResult={ok:true}|{ok:false;message:string};
export async function resolveDebt(input:{id:string;decision:"settle"|"reschedule";date:string;accountId?:string}):Promise<DebtActionResult>{
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {ok:false,message:"Sesi berakhir. Masuk kembali."};
 const validId=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
 if(!validId(input.id)||!/^\d{4}-\d{2}-\d{2}$/.test(input.date))return {ok:false,message:"Periksa kembali tanggal dan transaksi."};
 if(input.decision!=="settle"&&input.decision!=="reschedule")return {ok:false,message:"Pilihan tidak valid."};
 if(input.decision==="settle"&&(!input.accountId||!validId(input.accountId)))return {ok:false,message:"Pilih rekening aktual."};
 const result=input.decision==="settle"
  ?await supabase.rpc("settle_debt_v1",{p_origin:input.id,p_account:input.accountId!,p_date:input.date})
  :await supabase.rpc("reschedule_debt_v1",{p_origin:input.id,p_due:input.date});
 if(result.error||!result.data)return {ok:false,message:"Perubahan belum tersimpan. Periksa status dan tanggal, lalu coba lagi."};
 for(const p of ["/transactions","/transactions/debts","/dashboard","/accounts"])revalidatePath(p);
 revalidatePath("/","layout");
 return {ok:true};
}

export async function changeGroup(input:{
  groupId:string; revision:number; requestId:string; kind:"pay"|"reschedule"|"cancel";
  origin?:string; amount?:number; account?:string; date?:string;
}):Promise<DebtActionResult>{
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return {ok:false,message:"Sesi berakhir. Masuk kembali."};
  if(!["pay","reschedule","cancel"].includes(input.kind) || !Number.isInteger(input.revision) || input.revision<1)
    return {ok:false,message:"Permintaan tidak valid."};
  const {error}=await supabase.rpc("change_split_v1",{
    p_group:input.groupId,p_version:input.revision,p_request:input.requestId,p_kind:input.kind,
    p_data:{origin:input.origin,amount:input.amount,account:input.account,date:input.date},
  });
  if(error)return {ok:false,message:"Periksa sisa piutang dan tanggal. Muat ulang jika patungan telah berubah."};
  revalidatePath("/","layout");
  return {ok:true};
}

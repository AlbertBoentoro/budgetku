"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fetchIncomeRules } from "@/lib/income-budget";
import { isIncomeDay,nextIncomeRule } from "@/lib/budget-cycle";

export async function saveIncomeDay(day:number,effectiveMonth:string):Promise<{ok:boolean;message:string}>{
 if(!isIncomeDay(day))return {ok:false,message:"Pilih tanggal 1–31."};
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {ok:false,message:"Sesi berakhir. Silakan masuk kembali."};
 const rules=await fetchIncomeRules(supabase,user.id).catch(()=>null);
 if(!rules)return {ok:false,message:"Pengaturan tidak dapat dimuat."};
 const next=nextIncomeRule(day,new Date(),rules);
 if(next.effective_month!==effectiveMonth)return {ok:false,message:"Periode sudah berubah. Muat ulang halaman dan periksa tanggalnya."};
 const {error}=await supabase.rpc("set_budget_income_day",{p_day:day,p_effective_month:effectiveMonth});
 if(error){
  const allowed=["Periode sudah berubah. Muat ulang halaman.","Perubahan tanggal bertumpang tindih dengan anggaran 14 hari. Sesuaikan kategori terkait terlebih dahulu."];
  return {ok:false,message:allowed.includes(error.message)?error.message:"Tanggal gajian gagal disimpan. Coba lagi."};
 }
 for(const path of ["/settings","/settings/income-date","/budget","/dashboard","/reports","/transactions"])revalidatePath(path);
 return {ok:true,message:"Tanggal gajian tersimpan."};
}

import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchExpenseCategories, resolveMonthParam } from "@/lib/budgets";
import { reviseBudgetCycle, stopBudgetCycle, type BudgetItemFormInput } from "@/app/(app)/budget/actions";
import { AppHeader } from "@/components/layout/app-header";
import { AppBackLink } from "@/components/layout/app-back-link";
import { PageContainer } from "@/components/layout/page-container";
import { BudgetItemForm } from "@/components/finance/budget-item-form";

type Props={params:Promise<{id:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>};
export default function EditCyclePage(props:Props) {
  return <><AppHeader title="Ubah batas kategori" titleAction={<AppBackLink href="/budget" label="Kembali ke Anggaran"/>}/><PageContainer><Suspense fallback={<p>Memuat…</p>}><Content {...props}/></Suspense></PageContainer></>;
}
async function Content({params,searchParams}:Props) {
  await connection();
  const {id}=await params;
  const monthParam=resolveMonthParam(await searchParams);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return <p>Sesi berakhir.</p>;
  const {data:rule,error}=await supabase.from("budget_14day_rules").select("*").eq("id",id).eq("user_id",user.id).is("effective_until",null).maybeSingle();
  if(error||!rule) return <p>Aturan anggaran tidak tersedia.</p>;
  const categories=await fetchExpenseCategories(supabase,user.id);
  if(!categories.some(c=>c.id===rule.category_id)) {
    const {data:category}=await supabase.from("categories").select("*").eq("id",rule.category_id).maybeSingle();
    if(category) categories.push(category);
  }
  async function action(input:BudgetItemFormInput) {"use server";return reviseBudgetCycle(id,input)}
  async function stop() {"use server";return stopBudgetCycle(id)}
  return <BudgetItemForm mode="edit" action={action} stopAction={stop} categories={categories} monthParam={monthParam} lockedPeriod="biweekly" effectiveFrom={rule.effective_from} initialValues={{category_id:rule.category_id,planned_amount:Number(rule.planned_amount),is_fixed:false,notes:rule.notes,period:"biweekly",start_date:rule.anchor_date,legacy_end_date:rule.end_date}}/>;
}

import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchExpenseCategories, resolveMonthParam } from "@/lib/budgets";
import { createBudgetCycle } from "@/app/(app)/budget/actions";
import { AppHeader } from "@/components/layout/app-header";
import { AppBackLink } from "@/components/layout/app-back-link";
import { PageContainer } from "@/components/layout/page-container";
import { BudgetItemForm } from "@/components/finance/budget-item-form";
import { Button } from "@/components/ui/button";

type SearchParams=Record<string,string|string[]|undefined>;
export default function NewCyclePage({searchParams}:{searchParams:Promise<SearchParams>}) {
  return <><AppHeader title="Tambah anggaran 14 hari" titleAction={<AppBackLink href="/budget" label="Kembali ke Anggaran"/>}/><PageContainer><Suspense fallback={<p>Memuat…</p>}><Content searchParams={searchParams}/></Suspense></PageContainer></>;
}
async function Content({searchParams}:{searchParams:Promise<SearchParams>}) {
  await connection();
  const monthParam=resolveMonthParam(await searchParams);
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return <p>Sesi berakhir. Silakan masuk kembali.</p>;
  const categories=await fetchExpenseCategories(supabase,user.id);
  const {data:rules,error}=await supabase.from("budget_14day_rules").select("category_id").eq("user_id",user.id).is("effective_until",null);
  if(error) return <div><p>Aturan anggaran belum dapat dimuat.</p><Button asChild variant="outline"><Link href="/budget">Kembali</Link></Button></div>;
  return <BudgetItemForm mode="create" action={createBudgetCycle} categories={categories} monthParam={monthParam} usedCategoryIds={(rules??[]).map(r=>r.category_id)} lockedPeriod="biweekly"/>;
}

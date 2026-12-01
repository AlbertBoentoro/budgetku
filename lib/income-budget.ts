import type { createClient } from "@/lib/supabase/server";
import { activeBudgetPeriodMonth, budgetPeriodForMonth, type IncomeRule } from "@/lib/budget-cycle";
import { isMonthParam } from "@/lib/budgets";
type Client=Awaited<ReturnType<typeof createClient>>;
export async function fetchIncomeRules(supabase:Client,userId:string):Promise<IncomeRule[]> {
  const {data,error}=await supabase.from("budget_income_rules").select("effective_month,income_day,month_offset").eq("user_id",userId).order("effective_month");
  if(error) throw new Error("Income period settings unavailable");
  return data??[];
}
export function resolveIncomeBudgetMonth(params:Record<string,string|string[]|undefined>,rules:IncomeRule[],now=new Date()):string {
  const raw=Array.isArray(params.month)?params.month[0]:params.month;
  return raw&&isMonthParam(raw)&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(raw)?raw:activeBudgetPeriodMonth(now,rules);
}
export async function loadIncomeBudgetPeriod(supabase:Client,userId:string,params:Record<string,string|string[]|undefined>={}){
 const rules=await fetchIncomeRules(supabase,userId);
 const month=resolveIncomeBudgetMonth(params,rules);
 return {rules,month,window:budgetPeriodForMonth(month,rules)};
}

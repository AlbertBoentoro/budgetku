import type { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/fetch-all-pages";
import { addIdrAmounts } from "@/lib/idr-money";
import { computeItemUsage, type BudgetTotals } from "@/lib/budgets";
import { budgetCyclesInMonth, cycleMonthBounds, cycleOverlappingDays, budgetDaysBetween, jakartaMidnightISO, type BudgetCycleWindow } from "@/lib/budget-cycle";

type Client = Awaited<ReturnType<typeof createClient>>;
export type BudgetCycleRule = Database["public"]["Tables"]["budget_14day_rules"]["Row"];
type CycleTransaction = Pick<Database["public"]["Tables"]["transactions"]["Row"], "id"|"category_id"|"amount"|"transaction_at"|"merchant"|"description">;
export interface CycleView {
  window: BudgetCycleWindow;
  usage: ReturnType<typeof computeItemUsage>;
  transactions: CycleTransaction[];
}
export interface CycleRuleView {
  rule: BudgetCycleRule;
  categoryName: string;
  cycles: CycleView[];
}
export interface CycleMonthlyRow { categoryId:string; categoryName:string; planned:number; spent:number }
export interface CycleMonthData { groups:CycleRuleView[]; upcoming:CycleRuleView[]; monthlyRows:CycleMonthlyRow[] }

export async function fetchCycleRules(supabase:Client,userId:string):Promise<BudgetCycleRule[]> {
  return fetchAllPages((from,to)=>supabase.from("budget_14day_rules").select("*").eq("user_id",userId).order("id").range(from,to));
}

export async function loadCycleMonth(supabase:Client,userId:string,month:string,period?:BudgetCycleWindow):Promise<CycleMonthData> {
  const calendar=cycleMonthBounds(month);
  // Users without an income-date override retain the original 14-day calendar
  // view and WIB aggregation. A custom period only changes summary selection;
  // never the individual cycle anchor, duration, amount or transaction range.
  const custom=period&&(period.start!==calendar.start||period.end!==calendar.end||period.startISO!==calendar.start+"T00:00:00.000Z"||period.endISO!==calendar.end+"T00:00:00.000Z")?period:undefined;
  const bounds=custom??calendar;
  const rules=await fetchCycleRules(supabase,userId);
  const selected=rules.map(rule=>({rule,windows:budgetCyclesInMonth(rule.anchor_date,rule.effective_from,rule.effective_until,month,rule.end_date,bounds)}));
  const relevant=selected.filter(x=>x.windows.length>0);
  const upcoming=selected.filter(x=>x.windows.length===0 && !x.rule.effective_until && x.rule.effective_from>=bounds.end);
  const ids=[...new Set([...relevant,...upcoming].map(x=>x.rule.category_id))];
  const names=new Map<string,string>();
  if(ids.length) {
    const {data,error}=await supabase.from("categories").select("id,name").in("id",ids);
    if(error) throw new Error("Category lookup failed");
    for(const c of data??[]) names.set(c.id,c.name);
  }
  const windows=relevant.flatMap(x=>x.windows);
  let tx:CycleTransaction[]=[];
  if(windows.length) {
    const min=windows.reduce((v,w)=>w.startISO<v?w.startISO:v,windows[0].startISO);
    const max=windows.reduce((v,w)=>w.endISO>v?w.endISO:v,windows[0].endISO);
    const cats=[...new Set(relevant.map(x=>x.rule.category_id))];
    tx=await fetchAllPages((from,to)=>supabase.from("transactions").select("id,category_id,amount,transaction_at,merchant,description").eq("user_id",userId).eq("transaction_type","expense").in("category_id",cats).gte("transaction_at",min).lt("transaction_at",max).order("id").range(from,to));
  }
  const byCategory=new Map<string,CycleTransaction[]>();
  for(const t of tx) {
    if(!t.category_id) continue;
    const rows=byCategory.get(t.category_id)??[];
    rows.push(t); byCategory.set(t.category_id,rows);
  }
  const monthStart=Date.parse(custom?.startISO??jakartaMidnightISO(bounds.start));
  const monthEnd=Date.parse(custom?.endISO??jakartaMidnightISO(bounds.end));
  const monthly=new Map<string,{categoryId:string;categoryName:string;allocated:number;spent:number}>();
  const groups:CycleRuleView[]=relevant.map(({rule,windows})=>{
    const categoryName=names.get(rule.category_id)??"Kategori";
    const summary=monthly.get(rule.category_id)??{categoryId:rule.category_id,categoryName,allocated:0,spent:0};
    const cycles=windows.map(window=>{
      const start=Date.parse(window.startISO),end=Date.parse(window.endISO);
      const transactions=(byCategory.get(rule.category_id)??[]).filter(t=>{
        const time=Date.parse(t.transaction_at);return time>=start&&time<end;
      }).sort((a,b)=>Date.parse(b.transaction_at)-Date.parse(a.transaction_at));
      let spent=0;
      for(const t of transactions) {
        spent=addIdrAmounts(spent,Number(t.amount));
        const time=Date.parse(t.transaction_at);
        if(time>=monthStart&&time<monthEnd) summary.spent=addIdrAmounts(summary.spent,Number(t.amount));
      }
      summary.allocated+=Number(rule.planned_amount)*cycleOverlappingDays(window,month,bounds)/14;
      const limit=Math.round(Number(rule.planned_amount)*budgetDaysBetween(window.start,window.end)/14*100)/100;
      return {window,usage:computeItemUsage(limit,spent),transactions};
    });
    monthly.set(rule.category_id,summary);
    return {rule,categoryName,cycles};
  });
  return {groups:groups.sort((a,b)=>a.categoryName.localeCompare(b.categoryName)||a.rule.effective_from.localeCompare(b.rule.effective_from)),
    upcoming:upcoming.map(({rule})=>({rule,categoryName:names.get(rule.category_id)??"Kategori",cycles:[]})),
    monthlyRows:[...monthly.values()].map(({allocated,...row})=>({...row,planned:Math.round(allocated*100)/100}))};
}

export function combineCycleMonthlyTotals(base:BudgetTotals,rows:CycleMonthlyRow[]):BudgetTotals {
  let planned=base.planned,spent=base.spent;
  for(const row of rows){planned=addIdrAmounts(planned,row.planned);spent=addIdrAmounts(spent,row.spent)}
  return {planned,spent,remaining:addIdrAmounts(planned,-spent),isOverBudget:spent>planned};
}

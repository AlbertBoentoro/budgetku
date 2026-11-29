"use client";
import { useState } from "react";
import type { BudgetItemView } from "@/lib/budgets";
import type { CycleRuleView } from "@/lib/budget-cycle-data";
import { BudgetItemRow, CycleBudgetItemRow } from "@/components/finance/budget-item-row";
interface BudgetItemListProps {
  items: BudgetItemView[];
  cycleGroups?: CycleRuleView[];
  monthParam: string;
  today?: string;
}
export function BudgetItemList({items,cycleGroups=[],monthParam,today=monthParam+"-01"}:BudgetItemListProps) {
  const [actionError,setActionError]=useState<string|null>(null);
  const grouped=new Map<string,CycleRuleView[]>();
  for(const group of cycleGroups){
    const list=grouped.get(group.rule.category_id)??[];
    list.push(group);grouped.set(group.rule.category_id,list);
  }
  const rows=[
    ...items.map(item=>({name:item.categoryName??"Kategori",node:<BudgetItemRow key={item.id} item={item} monthParam={monthParam} onError={setActionError}/> })),
    ...Array.from(grouped.entries()).map(([categoryId,groups])=>({name:groups[0].categoryName,node:<CycleBudgetItemRow key={"cycle-"+categoryId+"-"+monthParam} groups={groups} monthParam={monthParam} today={today} onError={setActionError}/>}))
  ].sort((a,b)=>a.name.localeCompare(b.name));
  return <div className="flex flex-col gap-3">
    {actionError && <p role="alert" className="rounded-lg border border-error/40 bg-error-container px-3 py-2 text-body-sm text-on-error-container">{actionError}</p>}
    <ul className="flex flex-col gap-3">{rows.map(row=>row.node)}</ul>
  </div>;
}

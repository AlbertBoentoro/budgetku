import "server-only";
import {randomUUID} from "node:crypto";
import type {createAdminClient} from "@/lib/supabase/admin";
import {isStagingAutoLoginAllowed} from "@/lib/auth/staging-email-login";
import {jakartaBudgetDate,addBudgetDays} from "@/lib/budget-cycle";

function ensure(result:{error:unknown}){
 if(result.error)throw new Error("guest_fixture");
}
export async function seedTestingGuest(admin:ReturnType<typeof createAdminClient>,userId:string){
 if(!isStagingAutoLoginAllowed())throw new Error("Not staging");
 const today=jakartaBudgetDate(),month=today.slice(0,7)+"-01";
 const previous=addBudgetDays(month,-1).slice(0,7)+"-01";
 const cash=randomUUID(),bank=randomUUID(),food=randomUUID(),travel=randomUUID(),salary=randomUUID();
 const oldBudget=randomUUID(),newBudget=randomUUID();
 ensure(await admin.from("accounts").insert([
   {id:bank,user_id:userId,name:"Bank Demo",account_type:"bank",initial_balance:1200000,currency:"IDR"},
   {id:cash,user_id:userId,name:"Tunai Demo",account_type:"cash",initial_balance:250000,currency:"IDR"},
 ]));
 ensure(await admin.from("categories").insert([
   {id:food,user_id:userId,name:"Makanan (Demo)",category_type:"expense"},
   {id:travel,user_id:userId,name:"Transportasi (Demo)",category_type:"expense"},
   {id:salary,user_id:userId,name:"Gaji (Demo)",category_type:"income"},
 ]));
 ensure(await admin.from("budgets").insert([
   {id:oldBudget,user_id:userId,month:previous},{id:newBudget,user_id:userId,month},
 ]));
 ensure(await admin.from("budget_items").insert([
   {user_id:userId,budget_id:oldBudget,category_id:food,planned_amount:550000},
   {user_id:userId,budget_id:newBudget,category_id:food,planned_amount:550000},
 ]));
 ensure(await admin.from("budget_14day_rules").insert({
   user_id:userId,category_id:travel,anchor_date:previous,effective_from:previous,planned_amount:200000,
 }));
 const expenses=[
   {date:previous,amount:85000,category_id:food,merchant:"Warung Demo"},
   {date:addBudgetDays(month,-1),amount:45000,category_id:food,merchant:"Kopi Demo"},
   {date:today,amount:25000,category_id:food,merchant:"Makan Demo"},
   {date:today,amount:15000,category_id:travel,merchant:"Transport Demo"},
 ];
 ensure(await admin.from("transactions").insert([
   ...expenses.map(x=>({user_id:userId,account_id:bank,category_id:x.category_id,transaction_type:"expense",amount:x.amount,merchant:x.merchant,transaction_at:x.date+"T05:00:00.000Z",source:"manual"})),
   {user_id:userId,account_id:bank,category_id:salary,transaction_type:"income",amount:3400000,description:"Gaji contoh",transaction_at:previous+"T05:00:00.000Z",source:"manual"},
 ]));
}

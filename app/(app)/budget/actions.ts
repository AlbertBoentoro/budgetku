"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { isMonthParam, toMonthStorage } from "@/lib/budgets";
import { isValidIdrAmount } from "@/lib/idr-money";
import { cycleDateRange, isBudgetDate } from "@/lib/budget-cycle";

export type ActionResult =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export interface BudgetItemFormInput {
  category_id: string;
  planned_amount: number;
  is_fixed?: boolean;
  period?: "monthly" | "biweekly";
  start_date?: string;
  cycle_end_date?: string;
  notes?: string | null;
}

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Confirms the category is usable for an expense budget: the user's own or a
// shared system category, non-archived, category_type='expense'. Returns false
// on any lookup failure so we fail closed rather than trusting RLS alone.
async function canUseExpenseCategory(
  supabase: ServerSupabaseClient,
  userId: string,
  categoryId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("categories")
    .select("id")
    .eq("id", categoryId)
    .or(`user_id.eq.${userId},user_id.is.null`)
    .eq("is_archived", false)
    .eq("category_type", "expense")
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

// Confirms the budget belongs to the user. Returns false on any failure.
async function ownsBudget(
  supabase: ServerSupabaseClient,
  userId: string,
  budgetId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("budgets")
    .select("id")
    .eq("id", budgetId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

// True when the budget already has an item for this category (optionally
// excluding one item id, used on edit so re-saving the same row is allowed).
async function hasCategoryItem(
  supabase: ServerSupabaseClient,
  userId: string,
  budgetId: string,
  categoryId: string,
  excludeItemId?: string,
): Promise<boolean> {
  let query = supabase
    .from("budget_items")
    .select("id")
    .eq("user_id", userId)
    .eq("budget_id", budgetId)
    .eq("category_id", categoryId);

  if (excludeItemId) {
    query = query.neq("id", excludeItemId);
  }

  const { data, error } = await query.maybeSingle();
  // On lookup error, report a duplicate so we fail closed (no silent dup write).
  if (error) return true;
  return Boolean(data);
}

function validateItem(
  input: BudgetItemFormInput,
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};

  if (!input.category_id || input.category_id.trim().length === 0) {
    fieldErrors.category_id = "Pilih kategori pengeluaran.";
  }

  if (
    !isValidIdrAmount(input.planned_amount)
  ) {
    fieldErrors.planned_amount = "Batas harus berupa angka lebih dari nol.";
  }

  if (input.period !== undefined && input.period !== "monthly" && input.period !== "biweekly") {
    fieldErrors.period = "Periode tidak valid.";
  }
  if (input.period === "biweekly") {
    if (!isBudgetDate(input.start_date) || input.start_date < "2000-01-01" || input.start_date >= "2100-01-01") {
      fieldErrors.start_date = "Pilih tanggal mulai yang valid (2000–2099).";
    }
    const range = cycleDateRange(input.start_date,"start");
    if (!range || input.cycle_end_date !== range.end) {
      fieldErrors.end_date = "Tanggal akhir wajib membentuk periode tepat 14 hari.";
    }
    if (input.planned_amount > 1000000000000) fieldErrors.planned_amount = "Batas maksimal Rp1 triliun.";
  }
  return fieldErrors;
}

function revalidateBudgetViews() {
  revalidatePath("/budget");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
}

function cycleError(message: string): ActionResult {
  // Only messages intentionally raised by our migration are shown. Do not
  // expose database internals or raw constraint errors in the UI.
  const messages = [
    "Kategori ini sudah memiliki periode 14 hari yang tumpang tindih.",
    "Kategori ini masih memiliki anggaran bulanan pada periode terkait.",
    "Kategori sudah memiliki anggaran 14 hari pada bulan ini.",
    "Anggaran bulan yang sudah selesai tidak dapat dikonversi.",
    "Gunakan kategori asal saat mengubah periode.",
    "Tanggal mulai atau nominal tidak valid.",
    "Tanggal akhir tidak boleh sebelum tanggal mulai.",
    "Tanggal akhir tidak boleh sebelum hari ini atau awal aturan.",
    "Tanggal akhir tidak boleh sebelum awal aturan.",
    "Tanggal akhir harus mencapai siklus berikutnya jika nominal atau catatan berubah.",
    "Anggaran sudah berakhir.",
    "Tanggal mulai baru minimal pada awal siklus berikutnya.",
    "Tanggal baru tidak boleh sebelum hari ini.",
    "Aturan anggaran sudah berubah atau tidak tersedia.",
    "Kategori tidak tersedia.",
  ];
  return { ok:false, message: messages.includes(message) ? message : "Anggaran gagal disimpan. Periksa apakah kategori sudah dianggarkan." };
}
async function insertCycle(supabase: ServerSupabaseClient, input: BudgetItemFormInput, sourceId?: string): Promise<ActionResult> {
  const {error} = await supabase.rpc("create_budget_14day_rule_v2", {
    p_category_id: input.category_id, p_anchor: input.start_date!,
    p_amount: input.planned_amount, p_notes: input.notes?.trim() || undefined,
    p_monthly_item_id: sourceId,
  });
  if (error) return cycleError(error.message);
  revalidateBudgetViews();
  return {ok:true};
}
export async function createBudgetCycle(input: BudgetItemFormInput): Promise<ActionResult> {
  const supabase = await createClient();
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) return {ok:false,message:"Sesi berakhir."};
  const fixed = {...input, period:"biweekly" as const};
  const fieldErrors = validateItem(fixed);
  if (Object.keys(fieldErrors).length) return {ok:false,message:"Periksa kembali isian formulir.",fieldErrors};
  if (!(await canUseExpenseCategory(supabase,user.id,input.category_id))) return {ok:false,message:"Kategori tidak tersedia."};
  return insertCycle(supabase,fixed);
}
export async function reviseBudgetCycle(id:string,input:BudgetItemFormInput): Promise<ActionResult> {
  const supabase = await createClient();
  const {data:{user}} = await supabase.auth.getUser();
  if (!user) return {ok:false,message:"Sesi berakhir."};
  const fixed = {...input,period:"biweekly" as const};
  const fieldErrors=validateItem(fixed);
  if(Object.keys(fieldErrors).length) return {ok:false,message:"Periksa kembali isian formulir.",fieldErrors};
  const {data:rule,error:lookupError}=await supabase.from("budget_14day_rules").select("category_id,end_date").eq("id",id).eq("user_id",user.id).is("effective_until",null).maybeSingle();
  if(lookupError||!rule||rule.category_id!==input.category_id) return {ok:false,message:"Aturan anggaran tidak tersedia."};
  const {error}=await supabase.rpc("revise_budget_14day_rule_v2",{p_rule_id:id,p_anchor:fixed.start_date!,p_amount:fixed.planned_amount,p_notes:fixed.notes?.trim()||undefined,p_end_date:rule.end_date||undefined});
  if(error) return cycleError(error.message);
  revalidateBudgetViews();
  return {ok:true};
}
export async function stopBudgetCycle(id:string): Promise<ActionResult> {
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return {ok:false,message:"Sesi berakhir."};
  const {error}=await supabase.rpc("revise_budget_14day_rule_v2",{p_rule_id:id,p_anchor:"2000-01-01",p_amount:1,p_stop:true});
  if(error) return cycleError(error.message);
  revalidateBudgetViews();
  return {ok:true};
}

// Creates the single budget for a (user, month). Refuses a second budget for
// the same month (app-logic guard; no DB unique constraint assumed). month is
// the UI "YYYY-MM" value, stored canonically as "YYYY-MM-01".
export async function createBudget(
  monthParam: string,
  name?: string,
  notes?: string,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  if (!isMonthParam(monthParam)) {
    return { ok: false, message: "Bulan tidak valid." };
  }

  const monthStorage = toMonthStorage(monthParam);

  // Guard: at most one budget per month.
  const { data: existing, error: existingError } = await supabase
    .from("budgets")
    .select("id")
    .eq("user_id", user.id)
    .eq("month", monthStorage)
    .maybeSingle();

  if (existingError) {
    return { ok: false, message: "Anggaran gagal dibuat. Silakan coba lagi." };
  }
  if (existing) {
    return { ok: false, message: "Anggaran untuk bulan ini sudah ada." };
  }

  const trimmedName = name?.trim();
  const trimmedNotes = notes?.trim();

  const { error } = await supabase.from("budgets").insert({
    user_id: user.id,
    month: monthStorage,
    // Leave name to the DB default unless the user provided one.
    ...(trimmedName ? { name: trimmedName } : {}),
    notes: trimmedNotes ? trimmedNotes : null,
  });

  if (error) {
    // Surface a DB CHECK/constraint rejection gracefully; the DB is not altered.
    return { ok: false, message: "Anggaran gagal dibuat. Silakan coba lagi." };
  }

  revalidatePath("/budget");
  return { ok: true };
}

// Single creation entrypoint, also works in a month without a monthly budget.
export async function addBudgetForPeriod(monthParam: string, input: BudgetItemFormInput): Promise<ActionResult> {
  if (input.period === "biweekly") return createBudgetCycle(input);
  const fieldErrors=validateItem(input);
  if(Object.keys(fieldErrors).length) return {ok:false,message:"Periksa kembali isian formulir.",fieldErrors};
  if(!isMonthParam(monthParam)||!isBudgetDate(toMonthStorage(monthParam))) return {ok:false,message:"Bulan tidak valid."};
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) return {ok:false,message:"Sesi berakhir."};
  if(!(await canUseExpenseCategory(supabase,user.id,input.category_id))) return {ok:false,message:"Kategori tidak tersedia."};
  const find=()=>supabase.from("budgets").select("id").eq("user_id",user.id).eq("month",toMonthStorage(monthParam)).maybeSingle();
  let {data:budget,error}=await find();
  if(error) return {ok:false,message:"Anggaran belum dapat dimuat."};
  if(!budget){await createBudget(monthParam);({data:budget,error}=await find());if(error||!budget)return {ok:false,message:"Anggaran gagal dibuat."};}
  return addBudgetItem(budget.id,input);
}

// Optional: edit a budget's name/notes. Scoped by id AND user_id.
export async function updateBudget(
  id: string,
  input: { name?: string | null; notes?: string | null },
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const name = input.name?.trim();
  const notes = input.notes?.trim();

  const { error } = await supabase
    .from("budgets")
    .update({
      ...(name !== undefined ? { name: name ? name : "" } : {}),
      notes: notes ? notes : null,
    })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return cycleError(error.message);
  }

  revalidatePath("/budget");
  return { ok: true };
}

// Adds a category limit to a budget. Validates ownership, category usability,
// and refuses a duplicate category in the same budget (app-logic guard).
export async function addBudgetItem(
  budgetId: string,
  input: BudgetItemFormInput,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const fieldErrors = validateItem(input);
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Periksa kembali isian formulir.", fieldErrors };
  }

  if (!(await ownsBudget(supabase, user.id, budgetId))) {
    return { ok: false, message: "Anggaran tidak ditemukan." };
  }

  if (!(await canUseExpenseCategory(supabase, user.id, input.category_id))) {
    return {
      ok: false,
      message: "Kategori tidak tersedia.",
      fieldErrors: { category_id: "Kategori pengeluaran tidak tersedia." },
    };
  }

  if (input.period === "biweekly") return insertCycle(supabase,input);

  if (await hasCategoryItem(supabase, user.id, budgetId, input.category_id)) {
    return {
      ok: false,
      message: "Kategori ini sudah ada di anggaran bulan ini.",
      fieldErrors: { category_id: "Kategori ini sudah dianggarkan." },
    };
  }

  const { error } = await supabase.from("budget_items").insert({
    user_id: user.id,
    budget_id: budgetId,
    category_id: input.category_id,
    planned_amount: input.planned_amount,
    is_fixed: input.is_fixed ?? false,
    notes: input.notes?.trim() ? input.notes.trim() : null,
  });

  if (error) {
    return cycleError(error.message);
  }

  revalidatePath("/budget");
  return { ok: true };
}

// Edits an existing category limit. Scoped by id AND user_id; re-checks
// category usability and the duplicate guard (excluding this item).
export async function updateBudgetItem(
  id: string,
  input: BudgetItemFormInput,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const fieldErrors = validateItem(input);
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Periksa kembali isian formulir.", fieldErrors };
  }

  // Load the item scoped by id AND user_id to confirm ownership and get its
  // budget_id (another user's id returns no row — no leak, no crash).
  const { data: item, error: itemError } = await supabase
    .from("budget_items")
    .select("id, budget_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (itemError || !item) {
    return { ok: false, message: "Batas kategori tidak ditemukan." };
  }

  if (!(await canUseExpenseCategory(supabase, user.id, input.category_id))) {
    return {
      ok: false,
      message: "Kategori tidak tersedia.",
      fieldErrors: { category_id: "Kategori pengeluaran tidak tersedia." },
    };
  }

  if (input.period === "biweekly") return insertCycle(supabase,input,id);

  if (
    await hasCategoryItem(
      supabase,
      user.id,
      item.budget_id,
      input.category_id,
      id,
    )
  ) {
    return {
      ok: false,
      message: "Kategori ini sudah ada di anggaran bulan ini.",
      fieldErrors: { category_id: "Kategori ini sudah dianggarkan." },
    };
  }

  const { error } = await supabase
    .from("budget_items")
    .update({
      category_id: input.category_id,
      planned_amount: input.planned_amount,
      is_fixed: input.is_fixed ?? false,
      notes: input.notes?.trim() ? input.notes.trim() : null,
    })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return cycleError(error.message);
  }

  revalidatePath("/budget");
  return { ok: true };
}

// Deletes a category limit. Scoped by id AND user_id.
export async function deleteBudgetItem(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const { error } = await supabase
    .from("budget_items")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, message: "Batas kategori gagal dihapus. Silakan coba lagi." };
  }

  revalidatePath("/budget");
  return { ok: true };
}

/** Delete the selected user's 14-day budget rules for this category only. */
export async function deleteBudgetCyclesForCategory(categoryId:string):Promise<ActionResult> {
  if(typeof categoryId!=="string"||!categoryId.trim())return {ok:false,message:"Kategori tidak valid."};
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return {ok:false,message:"Sesi berakhir. Silakan masuk kembali."};
  const {data,error}=await supabase.from("budget_14day_rules").delete().eq("user_id",user.id).eq("category_id",categoryId).select("id");
  if(error||!data?.length)return {ok:false,message:"Anggaran 14 hari tidak ditemukan atau gagal dihapus."};
  revalidateBudgetViews();
  return {ok:true};
}

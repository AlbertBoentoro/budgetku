"use server";

import { revalidatePath } from "next/cache";

import { createOAuthClient } from "@/lib/gmail/oauth";
import { getGmailSecretClient } from "@/lib/gmail/secret-client";
import { decryptSecret } from "@/lib/crypto";
import { syncGmail as runSync } from "@/lib/gmail/sync";
import { createClient } from "@/lib/supabase/server";
import { consumeSecurityRequest } from "@/lib/security/rate-limit";
import { isTransactionType } from "@/lib/transactions";
import { isValidTransactionIdrAmount } from "@/lib/idr-money";

/**
 * Server actions for Gmail import (design §4.3–§4.6). All getUser()-gated and
 * `.eq("user_id", user.id)`-scoped (fail-closed; RLS is only the backstop).
 * importDraft derives source/source_reference/currency/user_id server-side and
 * runs the SAME validate() rules + exact copy as transactions/actions.ts.
 * No secret value is ever returned to the client or logged.
 */

export type ActionResult =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

// Client cannot choose user_id, source_reference, source or transaction_id.
// User may override email's detected income/expense to a verified transfer.
export interface ImportDraftInput {
  importId: string;
  transaction_type: "income" | "expense" | "transfer";
  amount: number;
  account_id: string;
  category_id: string | null;
  destination_account_id?: string | null;
  transaction_at: string;
  description?: string | null;
  merchant?: string | null;
}

// Matches a canonical "YYYY-MM-DD" and confirms it is a real calendar date.
// Mirrors isValidDateString in transactions/actions.ts (not exported there).
function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  return date.toISOString().slice(0, 10) === value;
}

// Server-side validation mirrors manual transaction rules. Gmail parsing does
// not infer transfers: the user must explicitly select one and pick two accounts.
function validateDraft(input: ImportDraftInput): Record<string, string> {
  const fieldErrors: Record<string, string> = {};

  if (!isValidTransactionIdrAmount(input.amount)) {
    fieldErrors.amount = "Nominal harus positif, maksimal Rp1 triliun dan 2 angka desimal.";
  }

  if (!input.account_id || input.account_id.trim().length === 0) {
    fieldErrors.account_id = "Pilih rekening sumber.";
  }

  const rawType: string = input.transaction_type;
  if (!rawType || !isTransactionType(rawType)) {
    fieldErrors.transaction_type = "Pilih jenis transaksi yang tersedia.";
  }

  if (rawType === "income" || rawType === "expense") {
    if (!input.category_id?.trim()) {
      fieldErrors.category_id = "Pilih kategori transaksi.";
    }
  }

  if (rawType === "transfer") {
    if (!input.destination_account_id?.trim()) {
      fieldErrors.destination_account_id = "Pilih rekening tujuan.";
    } else if (input.destination_account_id === input.account_id) {
      fieldErrors.destination_account_id =
        "Rekening tujuan harus berbeda dari rekening sumber.";
    }
  }

  if (!input.transaction_at || !isValidDateString(input.transaction_at)) {
    fieldErrors.transaction_at = "Pilih tanggal transaksi yang valid.";
  }

  return fieldErrors;
}

// Confirms the account belongs to the user and is not archived. Fail-closed:
// any lookup failure returns false. Mirrors ownsActiveAccount in
// transactions/actions.ts.
async function ownsActiveAccount(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  accountId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("id", accountId)
    .eq("is_archived", false)
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

// Confirms the category is usable: the user's own or a shared system category,
// non-archived, matching the direction. Mirrors canUseCategory in
// transactions/actions.ts.
async function canUseCategory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  categoryId: string,
  type: "income" | "expense",
): Promise<boolean> {
  const { data, error } = await supabase
    .from("categories")
    .select("id")
    .eq("id", categoryId)
    .or(`user_id.eq.${userId},user_id.is.null`)
    .eq("is_archived", false)
    .eq("category_type", type)
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

/**
 * Recover a failed second step of Gmail import without inserting again.
 * The unique ledger reference is the authoritative idempotency key.
 * All reads and updates are scoped to the authenticated user.
 */
async function reconcileExistingEmailTransaction(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  importId: string,
  gmailMessageId: string,
): Promise<"recovered" | "missing" | "failed"> {
  const { data: transaction, error: lookupError } = await supabase
    .from("transactions")
    .select("id")
    .eq("user_id", userId)
    .eq("source", "email")
    .eq("source_reference", gmailMessageId)
    .maybeSingle();

  if (lookupError) return "failed";
  if (!transaction) return "missing";

  const { data: linked, error: linkError } = await supabase
    .from("email_imports")
    .update({
      transaction_id: transaction.id,
      status: "imported",
      processed_at: new Date().toISOString(),
    })
    .eq("id", importId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();

  if (linkError || !linked) return "failed";
  return "recovered";
}

/**
 * syncGmail — manual "Sync sekarang" trigger (§4.3). Loads the connected
 * connection, runs the sync engine, and returns an honest ActionResult with NO
 * fabricated counts in copy.
 */
export async function syncGmail(): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const { data: connection, error: connError } = await supabase
    .from("email_connections")
    .select("id, status, sync_cursor")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (connError) {
    return { ok: false, message: "Gagal memuat koneksi Gmail. Coba lagi." };
  }
  if (!connection) {
    return { ok: false, message: "Belum ada koneksi Gmail. Hubungkan dulu." };
  }
  if (connection.status !== "active") {
    return {
      ok: false,
      message: "Koneksi Gmail tidak aktif. Hubungkan ulang untuk melanjutkan.",
    };
  }

  const limit = await consumeSecurityRequest(user.id, "gmail_sync");
  if (limit !== "allowed") return { ok: false, message: limit === "limited"
    ? "Terlalu banyak permintaan sinkronisasi. Coba lagi nanti."
    : "Sinkronisasi sementara tidak tersedia. Coba lagi." };
  try {
    await runSync(supabase, user.id, {
      id: connection.id,
      sync_cursor: connection.sync_cursor,
    });
  } catch {
    return {
      ok: false,
      message: "Sinkronisasi Gmail gagal. Coba lagi sebentar lagi.",
    };
  }

  revalidatePath("/settings/gmail");
  revalidatePath("/transactions");
  revalidatePath("/transactions/gmail");
  return { ok: true };
}

/**
 * importDraft — confirm a reviewed draft into a real transactions row (§4.4).
 * Derives source/source_reference/currency/user_id server-side; runs the shared
 * validate() rules + ownership checks; the idempotency guard rejects an
 * already-imported row (backstop against double transactions until BLOCKER-3).
 */
export async function importDraft(
  input: ImportDraftInput,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const fieldErrors = validateDraft(input);
  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      message: "Periksa kembali isian formulir.",
      fieldErrors,
    };
  }

  // Load the import row scoped to the user. Idempotency guard: a missing row,
  // an already-imported status, or an already-set transaction_id blocks a
  // second insert.
  const { data: importRow, error: importError } = await supabase
    .from("email_imports")
    .select("id, gmail_message_id, status, transaction_id")
    .eq("id", input.importId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (importError) {
    return { ok: false, message: "Gagal memuat email impor. Coba lagi." };
  }
  if (
    !importRow ||
    importRow.status !== "pending" ||
    importRow.transaction_id !== null
  ) {
    return {
      ok: false,
      message: "Draft Gmail sudah diproses atau tidak dapat diterima.",
    };
  }

  // If a previous attempt created the ledger row but failed to mark the
  // email imported, repair the pointer instead of trying a second insert.
  const preexisting = await reconcileExistingEmailTransaction(
    supabase, user.id, importRow.id, importRow.gmail_message_id,
  );
  if (preexisting === "recovered") {
    revalidatePath("/settings/gmail");
    revalidatePath("/transactions");
    return { ok: true };
  }
  if (preexisting === "failed") {
    return { ok: false, message: "Status transaksi email belum bisa diverifikasi. Coba lagi." };
  }

  // Ownership checks exactly as guardTransaction, fail-closed.
  if (!(await ownsActiveAccount(supabase, user.id, input.account_id))) {
    return {
      ok: false,
      message: "Rekening sumber tidak ditemukan.",
      fieldErrors: { account_id: "Rekening sumber tidak tersedia." },
    };
  }

  const isTransfer = input.transaction_type === "transfer";
  if (isTransfer) {
    if (!(await ownsActiveAccount(
      supabase, user.id, input.destination_account_id ?? "",
    ))) {
      return {
        ok: false,
        message: "Rekening tujuan tidak tersedia.",
        fieldErrors: { destination_account_id: "Rekening tujuan tidak tersedia." },
      };
    }
  } else if (
    !(await canUseCategory(
      supabase, user.id, input.category_id ?? "",
      input.transaction_type === "income" ? "income" : "expense",
    ))
  ) {
    return {
      ok: false,
      message: "Kategori tidak tersedia.",
      fieldErrors: { category_id: "Kategori tidak tersedia." },
    };
  }

  // Insert the transaction. source/source_reference/currency/user_id are all
  // derived server-side; source_reference comes from the LOADED row, never input.
  const { data: created, error: txError } = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      account_id: input.account_id,
      destination_account_id: isTransfer ? input.destination_account_id : null,
      category_id: isTransfer ? null : input.category_id,
      transaction_type: input.transaction_type,
      amount: input.amount,
      currency: "IDR",
      transaction_at: input.transaction_at,
      description: input.description ?? null,
      merchant: input.merchant ?? null,
      source: "email",
      source_reference: importRow.gmail_message_id,
    })
    .select("id")
    .single();

  // 23505 = unique violation on transactions(user_id, source, source_reference)
  // where source = 'email' (docs/sql/2026-10-add-gmail-unique-indexes.sql): a
  // concurrent import already created this email's transaction. Nothing was
  // inserted; reuse the idempotency guard's copy above.
  if (txError?.code === "23505") {
    // Another request may have inserted the same message while we were
    // processing; repair the import pointer and report an idempotent success.
    const recovered = await reconcileExistingEmailTransaction(
      supabase, user.id, importRow.id, importRow.gmail_message_id,
    );
    if (recovered === "recovered") {
      revalidatePath("/settings/gmail");
      revalidatePath("/transactions");
      return { ok: true };
    }
    return { ok: false, message: "Transaksi email sudah ada, tetapi statusnya belum tersinkron. Coba lagi." };
  }

  if (txError || !created) {
    return {
      ok: false,
      message: "Transaksi gagal disimpan. Silakan coba lagi.",
    };
  }

  // Link the import row to the new transaction.
  const { error: linkError } = await supabase
    .from("email_imports")
    .update({
      transaction_id: created.id,
      status: "imported",
      processed_at: new Date().toISOString(),
    })
    .eq("id", importRow.id)
    .eq("user_id", user.id);

  if (linkError) {
    // A transient link failure can be repaired without duplicating money.
    const recovered = await reconcileExistingEmailTransaction(
      supabase, user.id, importRow.id, importRow.gmail_message_id,
    );
    revalidatePath("/settings/gmail");
    revalidatePath("/transactions");
    if (recovered === "recovered") return { ok: true };
    return {
      ok: false,
      message: "Transaksi sudah tersimpan, tetapi status email belum berhasil diperbarui. Coba impor ulang untuk memperbaiki status tanpa mencatat uang dua kali.",
    };
  }

  revalidatePath("/settings/gmail");
  revalidatePath("/transactions");
  return { ok: true };
}

/**
 * ignoreImport — dismiss a draft (§4.5). Idempotent, user-scoped: set status
 * 'ignored' + processed_at. An already-imported row is left untouched.
 */
export async function ignoreImport(importId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const { data: importRow, error: importError } = await supabase
    .from("email_imports")
    .select("id, status")
    .eq("id", importId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (importError) {
    return { ok: false, message: "Gagal memuat email impor. Coba lagi." };
  }
  if (!importRow) {
    return { ok: false, message: "Email impor tidak ditemukan." };
  }
  // Idempotent: an imported row is never flipped to ignored.
  if (importRow.status === "imported") {
    return {
      ok: false,
      message: "Email ini sudah diimpor dan tidak bisa diabaikan.",
    };
  }
  if (importRow.status === "skipped") {
    revalidatePath("/settings/gmail");
    revalidatePath("/transactions");
    return { ok: true };
  }

  const { error: updateError } = await supabase
    .from("email_imports")
    .update({ status: "skipped", processed_at: new Date().toISOString() })
    .eq("id", importRow.id)
    .eq("user_id", user.id);

  if (updateError) {
    return { ok: false, message: "Gagal mengabaikan email. Coba lagi." };
  }

  revalidatePath("/settings/gmail");
  revalidatePath("/transactions");
  return { ok: true };
}

/**
 * disconnectGmail — revoke + strip tokens, KEEP the connection row (§4.6, the
 * disconnect-keeps-the-row decision). Best-effort revoke at Google; delete the
 * secret; set the connection to 'disconnected' so the email_imports FK stays
 * valid and import history is preserved.
 */
export async function disconnectGmail(): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  }

  const { data: connection, error: connError } = await supabase
    .from("email_connections")
    .select("id")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (connError) {
    return { ok: false, message: "Gagal memuat koneksi Gmail. Coba lagi." };
  }
  if (!connection) {
    revalidatePath("/settings/gmail");
    return { ok: true };
  }

  // Best-effort revoke at Google using the decrypted refresh token; ignore any
  // failure (the token may already be revoked/expired). The decrypted token
  // exists only in server memory here and is never logged or returned.
  let secretClient: Awaited<ReturnType<typeof getGmailSecretClient>>;
  try {
    secretClient = await getGmailSecretClient(supabase, user.id, connection.id);
  } catch {
    return { ok: false, message: "Akses kredensial Gmail tidak tersedia." };
  }
  const { data: secret, error: secretError } = await secretClient
    .from("email_connection_secrets")
    .select("refresh_token")
    .eq("user_id", user.id)
    .eq("connection_id", connection.id)
    .maybeSingle();

  if (secretError) return { ok: false, message: "Gagal memuat kredensial Gmail." };
  if (secret?.refresh_token) {
    try {
      const refreshToken = decryptSecret(secret.refresh_token);
      const oauthClient = createOAuthClient();
      await oauthClient.revokeToken(refreshToken);
    } catch {
      // Ignore: revoke is best-effort and must not block disconnect.
    }
  }

  // Delete the only copy of the encrypted tokens.
  const { error: deleteError } = await secretClient
    .from("email_connection_secrets")
    .delete()
    .eq("user_id", user.id)
    .eq("connection_id", connection.id);

  if (deleteError) {
    return { ok: false, message: "Gagal memutus koneksi Gmail. Coba lagi." };
  }

  // Keep the connection row (disconnect-keeps-the-row): clear its cursor/error
  // and mark it disconnected so the email_imports FK stays valid and history is
  // preserved for a later reconnect.
  const { error: updateError } = await supabase
    .from("email_connections")
    .update({
      status: "disconnected",
      last_error: null,
      sync_cursor: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", connection.id)
    .eq("user_id", user.id);

  if (updateError) {
    return { ok: false, message: "Gagal memutus koneksi Gmail. Coba lagi." };
  }

  revalidatePath("/settings/gmail");
  return { ok: true };
}

import { connection } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSmartRestoreAllowed } from "@/lib/settings/smart-restore-guard";
import { isStagingAutoLoginAllowed } from "@/lib/auth/staging-email-login";
import { checkLimit } from "@/lib/action-limit";
import { RecoverChange } from "@/components/transactions/recover-change";
import type { Json } from "@/lib/supabase/database.types";

const allowed = () => isSmartRestoreAllowed() || isStagingAutoLoginAllowed();

async function recover(event: number) {
  "use server";
  if (!allowed() || !Number.isSafeInteger(event) || event < 1) return "Pemulihan tidak tersedia.";
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return "Silakan masuk kembali.";
  const limit = await checkLimit(db, "restore");
  if (limit) return limit.message;
  // The transaction trigger journals the displaced version in the same commit.
  const { error, data } = await db.rpc("recover_change_v1", { p_event: event });
  if (error || !data) return "Gagal memulihkan. Periksa versi terakhir, rekening, dan kategori.";
  revalidatePath("/", "layout");
  return null;
}

const date = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short",
});
function details(image: Json, names: Map<string,string>) {
  if (!image || typeof image !== "object" || Array.isArray(image)) return "";
  const account = names.get(String(image.account_id ?? image.account));
  const destination = names.get(String(image.destination_account_id));
  const kind = ({ expense: "Pengeluaran", income: "Pemasukan", transfer: "Transfer" } as Record<string,string>)[String(image.transaction_type)];
  return [kind, image.merchant, image.description, account, destination && "ke " + destination,
    String(image.date ?? image.transaction_at).slice(0,10),
    "Rp" + Number(image.total ?? image.amount).toLocaleString("id-ID")].filter(Boolean).join(" · ");
}

export async function Changes() {
  await connection();
  if (!allowed()) return null;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const [changes, accounts] = await Promise.all([
    db.rpc("recoverable_changes_v1").order("event_id", { ascending: false }).limit(100),
    db.from("accounts").select("id,name").eq("user_id", user.id),
  ]);
  if (changes.error || accounts.error) return <p role="alert">Riwayat perubahan gagal dimuat.</p>;
  if (!changes.data.length) return null;
  const names = new Map(accounts.data.map(a => [a.id, a.name]));
  return <details className="mb-5 rounded-2xl border p-4 text-body-sm">
    <summary className="cursor-pointer font-semibold">Edit dan pembatalan patungan · 30 hari terakhir</summary>
    {changes.data.length === 100 && <p>Menampilkan 100 perubahan terbaru.</p>}
    {changes.data.map(row => <article key={row.event_id} className="mt-3 space-y-2 border-t pt-3 break-words">
      <p className="font-semibold">{row.grouped ? "Patungan dibatalkan" : "Transaksi diedit"} · {date.format(new Date(row.changed))} WIB</p>
      {!row.grouped && <p>Sekarang — {details(row.current_image, names)}</p>}
      <p>Sebelumnya — {details(row.previous, names)}</p>
      <RecoverChange grouped={row.grouped} recover={recover.bind(null, row.event_id)} />
    </article>)}
  </details>;
}

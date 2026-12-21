import type { createClient } from "@/lib/supabase/server";

type Action = "gmail_sync" | "manual_backup" | "restore";
type Client = Awaited<ReturnType<typeof createClient>>;

export async function checkLimit(client: Client, action: Action) {
  try {
    const { data, error } = await client.rpc("consume_action_limit_v1", { p_action: action });
    if (!error && typeof data === "number" && Number.isInteger(data) && data >= 0 && data <= 900) {
      if (!data) return null;
      return { retryAfter: data, message: "Batas tercapai. Coba lagi dalam " + data + " detik." };
    }
  } catch {
    // Keep sensitive operations closed if the quota service is unavailable.
  }
  return { retryAfter: 0, message: "Batas permintaan belum bisa diperiksa. Coba lagi nanti." };
}

export async function limitResponse(client: Client, action: Action) {
  const limit = await checkLimit(client, action);
  if (!limit) return null;
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (limit.retryAfter) headers.set("Retry-After", String(limit.retryAfter));
  return Response.json({ error: limit.message }, { status: limit.retryAfter ? 429 : 503, headers });
}

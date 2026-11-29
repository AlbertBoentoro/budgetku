import { createAdminClient } from "@/lib/supabase/admin";
import { hasRequiredAssurance } from "@/lib/security/assurance";
import type { createClient } from "@/lib/supabase/server";

type UserClient = Awaited<ReturnType<typeof createClient>>;

/** Server-only: only elevate after independently verifying the signed-in
 * identity AND the connection ownership through the ordinary RLS client.
 * Never expose this client to a server-action return value or browser.
 */
export async function getGmailSecretClient(
  supabase: UserClient,
  userId: string,
  connectionId: string,
) {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user || user.id !== userId) {
    throw new Error("Gmail secret access denied.");
  }
  const { data: connection, error: connectionError } = await supabase
    .from("email_connections")
    .select("id")
    .eq("id", connectionId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (connectionError || !connection) {
    throw new Error("Gmail connection access denied.");
  }
  if (!(await hasRequiredAssurance(supabase,user.id))) throw new Error("Gmail assurance required.");
  return createAdminClient();
}

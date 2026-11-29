import { createAdminClient } from "@/lib/supabase/admin";
type Action = "gmail_sync" | "manual_backup" | "restore";
type Result = "allowed" | "limited" | "unavailable";

/** Only call after getUser(); never accept userId/action from browser input.
 * A shared database counter works across instances and regions.
 * Fail closed on expensive manual operations if the limiter is unavailable.
 */
export async function consumeSecurityRequest(userId: string, action: Action): Promise<Result> {
  try {
    const { data, error } = await createAdminClient().rpc("security_consume_request_v1", {
      p_user_id: userId,
      p_action: action,
    });
    if (error || typeof data !== "boolean") return "unavailable";
    return data ? "allowed" : "limited";
  } catch {
    return "unavailable";
  }
}

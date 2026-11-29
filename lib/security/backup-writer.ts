import type { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRequiredAssurance } from "@/lib/security/assurance";
import { storeVerifiedBackup } from "@/lib/settings/backup-storage";

/** Keep privileged storage writes behind authenticated identity and assurance.
 * The payload must be built from server-side owner-scoped queries, not request JSON.
 */
export async function storeVerifiedBackupForUser(client:Awaited<ReturnType<typeof createClient>>,userId:string,backup:unknown){
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user||user.id!==userId||!(await hasRequiredAssurance(client,userId)))throw new Error("Backup access denied.");
  return storeVerifiedBackup(createAdminClient(),user.id,backup);
}

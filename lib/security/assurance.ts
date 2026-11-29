import type { createClient } from "@/lib/supabase/server";
type Client=Awaited<ReturnType<typeof createClient>>;

/** Validate server-issued identity and live database authorization. */
export async function hasRequiredAssurance(client:Client,userId:string){
  const {data,error}=await client.auth.getClaims();
  if(error||data?.claims?.sub!==userId)return false;
  const {data:allowed,error:dbError}=await client.rpc("security_session_allowed_v1");
  return !dbError&&allowed===true;
}
/** For enrolled users, restore requires a recent TOTP verification rather than
 * an old MFA session. Non-enrolled users retain the existing flow. */
export async function hasRecentRestoreAssurance(client:Client,userId:string){
  if(!(await hasRequiredAssurance(client,userId)))return false;
  const {data:aal,error}=await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if(error||!aal)return false;
  if(aal.nextLevel!=="aal2")return true;
  const {data}=await client.auth.getClaims();
  if(data?.claims?.aal!=="aal2")return false;
  const now=Math.floor(Date.now()/1000);
  return Array.isArray(data.claims.amr)&&data.claims.amr.some(method=>
    typeof method==="object"&&method!==null&&"method" in method&&"timestamp" in method&&
    method.method==="totp"&&typeof method.timestamp==="number"&&method.timestamp<=now&&now-method.timestamp<=600);
}

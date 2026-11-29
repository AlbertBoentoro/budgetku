import type { createClient } from "@/lib/supabase/server";
export async function hasRequiredAssurance(client:Awaited<ReturnType<typeof createClient>>,userId:string){
  const {data,error}=await client.auth.getClaims();
  if(error||data?.claims?.sub!==userId)return false;
  const {data:aal,error:aalError}=await client.auth.mfa.getAuthenticatorAssuranceLevel();
  return !aalError&&Boolean(aal)&&(aal!.nextLevel!=="aal2"||aal!.currentLevel==="aal2");
}

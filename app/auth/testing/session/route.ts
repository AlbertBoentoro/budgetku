import { randomBytes,randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isStagingAutoLoginAllowed } from "@/lib/auth/staging-email-login";
import { seedTestingGuest } from "@/lib/testing/seed-testing-guest";

function reply(status:number,message:string){
 return Response.json({message},{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(request:Request){
 // Never issue a demo session in production or with a production project URL.
 if(!isStagingAutoLoginAllowed())return reply(404,"Tidak tersedia.");
 if(request.headers.get("origin")!==new URL(request.url).origin)return reply(403,"Permintaan testing tidak valid.");
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(user)return reply(200,"Sesi testing aktif.");
 let admin:ReturnType<typeof createAdminClient>;
 try{admin=createAdminClient();}catch{return reply(503,"Konfigurasi akun demo belum tersedia.");}
 const quota=await admin.rpc("reserve_testing_guest_slot");
 if(quota.error){console.error("Testing guest quota unavailable",quota.error.code);return reply(503,"Layanan akun demo belum tersedia.");}
 if(!quota.data)return reply(429,"Batas pembuatan akun demo tercapai. Coba lagi nanti.");
 const email="budgetku-demo-"+randomUUID()+"@example.test";
 const password=randomBytes(32).toString("base64url");
 let userId:string|undefined;
 try{
   const created=await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{budgetku_testing_guest:true},user_metadata:{full_name:"Akun Demo Budgetku"}});
   if(created.error||!created.data.user)throw new Error("create_guest");
   userId=created.data.user.id;
   await seedTestingGuest(admin,userId);
   const loggedIn=await supabase.auth.signInWithPassword({email,password});
   if(loggedIn.error||!loggedIn.data.session)throw new Error("guest_session");
   return reply(200,"Sesi testing aktif.");
 }catch{
   if(userId){const cleanup=await admin.auth.admin.deleteUser(userId);if(cleanup.error)console.error("Testing guest cleanup failed");}
   console.error("Testing guest bootstrap failed");
   return reply(503,"Akun demo belum berhasil disiapkan. Coba lagi.");
 }
}

import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SecurityPanel } from "@/components/settings/security-panel";

async function SecurityContent() {
  await connection();
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/auth/login");
  return <SecurityPanel/>;
}
export default function SecurityPage(){
  return <main className="mx-auto max-w-lg p-5"><h1 className="mb-4 text-2xl font-semibold">Keamanan akun</h1><Suspense fallback={<p>Memuat keamanan...</p>}><SecurityContent/></Suspense></main>;
}

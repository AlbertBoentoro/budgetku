import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function Metrics(){
  await connection();
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  const {data:claims}=await supabase.auth.getClaims();
  const allowed=(process.env.SECURITY_ADMIN_USER_IDS??"").split(",").map(x=>x.trim()).filter(Boolean);
  if(!user||!allowed.includes(user.id)||claims?.claims?.sub!==user.id||claims.claims.aal!=="aal2") notFound();
  const {data,error}=await createAdminClient().rpc("security_metrics_v1");
  if(error||!Array.isArray(data))return <p>Data keamanan tidak tersedia.</p>;
  const rows=data.flatMap(x=>x&&typeof x==="object"&&!Array.isArray(x)?[x]:[]);
  const sum=(key:string)=>rows.reduce((n,row)=>n+(typeof row[key]==="number"?row[key]:0),0);
  return <div className="flex flex-col gap-4"><p>Aktivitas 7 hari (UTC). Hanya data agregat dari operasi yang dilindungi.</p>
    <div className="grid grid-cols-3 gap-2">{[["Diizinkan",sum("allowed")],["Dibatasi",sum("limited")],["Cooldown",sum("cooldown")]].map(([label,count])=><div key={label} className="rounded-xl border p-3"><p>{label}</p><p className="text-2xl font-bold">{count}</p></div>)}</div>
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Tanggal</th><th>Aktivitas</th><th>Diizinkan</th><th>Dibatasi</th><th>Cooldown</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td>{String(r.day)}</td><td>{String(r.action)}</td><td>{String(r.allowed)}</td><td>{String(r.limited)}</td><td>{String(r.cooldown)}</td></tr>)}</tbody></table></div></div>;
}
export default function SecurityOperationsPage(){return <main className="mx-auto max-w-3xl p-5"><h1 className="text-2xl font-semibold mb-4">Security Operations</h1><Suspense fallback={<p>Memuat...</p>}><Metrics/></Suspense></main>;}

import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchIncomeRules } from "@/lib/income-budget";
import { AppHeader } from "@/components/layout/app-header";
import { AppBackLink } from "@/components/layout/app-back-link";
import { PageContainer } from "@/components/layout/page-container";
import { IncomeDateForm } from "@/components/settings/income-date-form";

export default function IncomeDatePage(){
 return <><AppHeader title="Tanggal Gajian" titleAction={<AppBackLink href="/settings" label="Kembali ke Pengaturan"/>}/><PageContainer><Suspense fallback={<p className="text-body-sm text-on-surface-variant">Memuat pengaturan...</p>}><Content/></Suspense></PageContainer></>;
}
async function Content(){
 await connection();
 const supabase=await createClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return <p role="alert">Sesi berakhir. Silakan masuk kembali.</p>;
 const rules=await fetchIncomeRules(supabase,user.id).catch(()=>null);
 if(!rules)return <p role="alert">Pengaturan tanggal gajian gagal dimuat. Muat ulang halaman.</p>;
 return <IncomeDateForm key={JSON.stringify(rules)} rules={rules} nowISO={new Date().toISOString()}/>;
}

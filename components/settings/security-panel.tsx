"use client";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";

export function SecurityPanel(){
  const [client]=useState(()=>createClient());
  const [factor,setFactor]=useState("");
  const [verified,setVerified]=useState(false);
  const [secret,setSecret]=useState("");
  const [code,setCode]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let active=true;
    void client.auth.mfa.listFactors().then(({data,error})=>{
      if(!active)return;
      if(error){setMessage("Status keamanan gagal dimuat. Muat ulang.");return;}
      const f=data.totp.find(x=>x.status==="verified");
      setFactor(f?.id??"");setVerified(Boolean(f));setReady(true);
    }).catch(()=>{if(active)setMessage("Status keamanan gagal dimuat.");});
    return ()=>{active=false;};
  },[client]);
  async function run(task:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await task();}catch{setMessage("Permintaan gagal. Coba lagi.");}finally{setBusy(false);}
  }
  const enroll=()=>run(async()=>{
    const {data,error}=await client.auth.mfa.enroll({factorType:"totp"});
    if(error||!data){setMessage("Authenticator gagal dibuat.");return;}
    setFactor(data.id);setSecret(data.totp.secret);setMessage("Masukkan kunci ini ke aplikasi authenticator. Jangan bagikan.");
  });
  const verify=()=>run(async()=>{
    const {error}=await client.auth.mfa.challengeAndVerify({factorId:factor,code});
    if(error){setMessage("Kode salah atau kedaluwarsa.");return;}
    setSecret("");setCode("");setVerified(true);
    window.location.assign("/dashboard");
  });
  const revokeOthers=()=>run(async()=>{
    if(!window.confirm("Keluar dari semua perangkat lain?"))return;
    const {error}=await client.auth.signOut({scope:"others"});
    setMessage(error?"Sesi lain gagal dicabut.":"Sesi perangkat lain telah dicabut. Token lama dapat berlaku sampai kedaluwarsa.");
  });
  const logout=()=>run(async()=>{
    const {error}=await client.auth.signOut({scope:"local"});
    if(error){setMessage("Gagal keluar.");return;}
    window.location.assign("/auth/login");
  });
  return <div className="flex flex-col gap-4">
    <section className="rounded-xl border border-outline-variant p-4 flex flex-col gap-3">
      <h2 className="font-semibold">Autentikasi dua faktor</h2>
      <p>Gunakan kode enam digit dari aplikasi authenticator. Simpan akses pemulihan authenticator sebelum mengaktifkan.</p>
      {ready&&!factor&&<button type="button" disabled={busy} className="rounded-lg bg-primary p-3 text-on-primary" onClick={enroll}>Aktifkan authenticator</button>}
      {secret&&<div><p className="text-sm">Kunci setup (masukkan manual, berbasis waktu):</p><code className="break-all select-all">{secret}</code></div>}
      {factor&&<><p>{verified?"Authenticator terdaftar. Verifikasi sesi untuk melanjutkan.":"Masukkan kode untuk menyelesaikan setup."}</p>
      <input aria-label="Kode authenticator" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))} className="rounded-lg border p-3 bg-transparent" />
      <button type="button" disabled={busy||code.length!==6} className="rounded-lg bg-primary p-3 text-on-primary" onClick={verify}>Verifikasi kode</button></>}
    </section>
    <section className="rounded-xl border border-outline-variant p-4 flex flex-col gap-3">
      <h2 className="font-semibold">Sesi perangkat</h2>
      <button disabled={busy||!ready} type="button" onClick={revokeOthers} className="rounded-lg border p-3">Keluar dari perangkat lain</button>
      <button disabled={busy} type="button" onClick={logout} className="rounded-lg border p-3">Keluar dari perangkat ini</button>
    </section>
    {message&&<p role="status" className="break-words">{message}</p>}
    <Link href="/settings">Kembali ke pengaturan</Link>
  </div>;
}

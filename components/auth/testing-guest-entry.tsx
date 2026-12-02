"use client";

import { useCallback,useEffect,useRef,useState } from "react";
import { Button } from "@/components/ui/button";
import { AuthCard } from "@/components/auth/auth-page";

export function TestingGuestEntry(){
 const started=useRef(false);
 const [pending,setPending]=useState(true);
 const [message,setMessage]=useState("");
 const enter=useCallback(async()=>{
   setPending(true);setMessage("");
   try{
     const res=await fetch("/auth/testing/session",{method:"POST",cache:"no-store",credentials:"same-origin"});
     if(!res.ok){
       const result=await res.json().catch(()=>null);
       throw new Error(result?.message??"Sesi testing tidak bisa disiapkan.");
     }
     window.location.replace("/dashboard");
   }catch(error){
     setMessage(error instanceof Error?error.message:"Sesi testing tidak bisa disiapkan.");
     setPending(false);
   }
 },[]);
 useEffect(()=>{if(started.current)return;started.current=true;void enter();},[enter]);
 return <AuthCard><div className="flex flex-col gap-4 p-6">
   <h1 className="text-xl font-semibold text-slate-900">Budgetku Testing</h1>
   <p role="status" className="text-sm text-slate-600">{pending?"Menyiapkan akun demo dan masuk otomatis...":"Tidak perlu akun atau password."}</p>
   <p className="text-sm text-slate-600">Data dummy terpisah dari production dan dari pengunjung lain.</p>
   {message&&<p role="alert" className="text-sm text-red-700">{message}</p>}
   {!pending&&<><Button onClick={()=>void enter()}>Coba lagi</Button><a href="/testing" className="text-center text-sm underline text-slate-900">Buka galeri demo (tanpa penyimpanan database)</a></>}
 </div></AuthCard>;
}

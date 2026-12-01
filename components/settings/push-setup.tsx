"use client";

function decodeBase64Url(value: string): ArrayBuffer {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}


export function supportsDevicePush():boolean {
  return "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
}

export async function readDeviceReminder():Promise<boolean> {
  if(!supportsDevicePush()||Notification.permission!=="granted")return false;
  const registration=await navigator.serviceWorker.getRegistration("/service-worker.js");
  const subscription=await registration?.pushManager.getSubscription();
  if(!subscription)return false;
  const response=await fetch("/api/settings/push?endpoint="+encodeURIComponent(subscription.endpoint),{cache:"no-store"});
  if(!response.ok)throw new Error("Status notifikasi gagal diperiksa.");
  const result:{enabled:boolean}=await response.json();
  return result.enabled===true;
}

export async function requestDeviceReminder(configured:boolean):Promise<{enabled:boolean;permissionGranted?:boolean;message:string}> {
  if(!supportsDevicePush()){
    return {enabled:false,message:"Perangkat belum mendukung Web Push. Di iPhone/iPad, tambahkan Budgetku ke Layar Utama lalu buka aplikasinya."};
  }
  try {
    // Must be invoked directly from a checkbox gesture, never on load.
    const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
    if(permission!=="granted")return {enabled:false,message:permission==="denied"?"Izin notifikasi ditolak. Izinkan melalui pengaturan perangkat/browser.":"Izin notifikasi belum diberikan."};
    if(!configured)return {enabled:false,permissionGranted:true,message:"Izin diberikan. Pengiriman notifikasi belum dikonfigurasi di server."};
    const keyResponse=await fetch("/api/settings/push",{cache:"no-store"});
    if(!keyResponse.ok)return {enabled:false,message:await keyResponse.text()};
    const {publicKey}:{publicKey:string}=await keyResponse.json();
    const registration=await navigator.serviceWorker.register("/service-worker.js");
    const subscription=(await registration.pushManager.getSubscription())??(await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeBase64Url(publicKey)}));
    const response=await fetch("/api/settings/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(subscription.toJSON())});
    if(!response.ok)return {enabled:false,message:await response.text()};
    return {enabled:true,message:"Notifikasi aktif di perangkat ini."};
  }catch{
    return {enabled:false,message:"Notifikasi gagal diaktifkan. Coba lagi."};
  }
}

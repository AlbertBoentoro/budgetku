import { createHash, createHmac } from "node:crypto";
const hash=(value)=>createHash("sha256").update(value).digest("hex");
const hmac=(key,value)=>createHmac("sha256",key).update(value).digest();
export function createR2Storage({accountId,bucket,accessKeyId,secretAccessKey,fetcher=fetch,now=()=>new Date()}){
  if(!/^[a-f0-9]{32}$/i.test(accountId)||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||!accessKeyId||!secretAccessKey) throw new Error("Invalid independent vault configuration.");
  const host=accountId+".r2.cloudflarestorage.com";
  async function request(method,key,body=""){
    if(!/^budgetku\/[a-f0-9-]{36}\/snapshots\/[A-Za-z0-9.-]+\.json\.enc$/.test(key))throw new Error("Invalid vault object key.");
    const path="/"+bucket+"/"+key.split("/").map(encodeURIComponent).join("/");
    const date=now().toISOString().replace(/[:-]|\.\d{3}/g,"");
    const day=date.slice(0,8), scope=day+"/auto/s3/aws4_request";
    const headers={host,"x-amz-content-sha256":hash(body),"x-amz-date":date};
    if(method==="PUT")headers["if-none-match"]="*";
    const names=Object.keys(headers).sort(),signed=names.join(";");
    const canonical=method+"\n"+path+"\n\n"+names.map(k=>k+":"+headers[k]+"\n").join("")+"\n"+signed+"\n"+hash(body);
    const keyDate=hmac("AWS4"+secretAccessKey,day),keyRegion=hmac(keyDate,"auto"),keyService=hmac(keyRegion,"s3"),keySigning=hmac(keyService,"aws4_request");
    const signature=hmac(keySigning,"AWS4-HMAC-SHA256\n"+date+"\n"+scope+"\n"+hash(canonical)).toString("hex");
    return fetcher("https://"+host+path,{method,headers:{...headers,authorization:"AWS4-HMAC-SHA256 Credential="+accessKeyId+"/"+scope+", SignedHeaders="+signed+", Signature="+signature},...(method==="PUT"?{body}:{}),redirect:"error",signal:AbortSignal.timeout(20000),cache:"no-store"});
  }
  return {
    async putImmutableObject(key,text){const res=await request("PUT",key,text);if(!res.ok&&res.status!==412)throw new Error("Vault upload failed.");},
    async getObject(key){const res=await request("GET",key);if(!res.ok)throw new Error("Vault readback failed.");const reader=res.body?.getReader();if(!reader)throw new Error("Vault empty response.");let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>15*1024*1024)throw new Error("Vault response too large.");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}return Buffer.concat(chunks).toString("utf8");}
  };
}

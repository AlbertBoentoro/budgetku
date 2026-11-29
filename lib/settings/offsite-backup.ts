import { createR2Storage } from "./offsite-r2.mjs";
import { replicateAndVerifyOffsiteSnapshot } from "./offsite-backup-core.mjs";
import { inspectBackupJson } from "./backup-safety";
export async function replicateConfiguredBackup(text:string,userId:string,snapshot:string){
  if(process.env.OFFSITE_BACKUP_ENABLED!=="true")return false;
  const key=Buffer.from(process.env.OFFSITE_BACKUP_ENCRYPTION_KEY??"","base64");
  const storage=createR2Storage({accountId:process.env.OFFSITE_R2_ACCOUNT_ID??"",bucket:process.env.OFFSITE_R2_BUCKET??"",accessKeyId:process.env.OFFSITE_R2_ACCESS_KEY_ID??"",secretAccessKey:process.env.OFFSITE_R2_SECRET_ACCESS_KEY??""});
  inspectBackupJson(text,userId);
  await replicateAndVerifyOffsiteSnapshot({text,userId,snapshot,key,storage});
  return true;
}

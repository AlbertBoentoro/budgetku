import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("save & finish queues feedback until the resolved ledger renders",()=>{
 const provider=read("components/shared/toast-provider.tsx");
 const page=read("app/(app)/transactions/page.tsx");
 const form=read("components/finance/transaction-form.tsx");
 assert.match(form,/afterRoute: "\/transactions"/);
 assert.match(provider,/if \(input\.afterRoute\)/);
 assert.match(provider,/entry\.route === route/);
 assert.match(page,/<ToastArrival route="\/transactions" \/>/);
 assert.doesNotMatch(read("app/(app)/transactions/loading.tsx"),/ToastArrival/);
 assert.doesNotMatch(form,/successMessage|setSuccessMessage/);
});

test("action success is reported once by the global toaster, not a sticky message",()=>{
 const preferences=read("components/settings/preferences-form.tsx");
 const incomeDate=read("components/settings/income-date-form.tsx");
 const sync=read("components/transactions/gmail-sync-bar.tsx");
 const backup=read("components/settings/backup-controls.tsx");
 const restore=read("components/settings/smart-restore-selector.tsx");
 for(const source of [preferences,incomeDate,sync,backup,restore]) assert.match(source,/toast\(/);
 assert.doesNotMatch(preferences,/\{state\.message &&|\{state\.message\}/);
 assert.doesNotMatch(incomeDate,/\{message&&|setMessage\(/);
 assert.doesNotMatch(sync,/setNotice|\{notice/);
 assert.doesNotMatch(backup,/setMessage|\{message \?/);
 assert.doesNotMatch(restore,/setMessage|\{message \?/);
});

test("destructive actions and recurring generation report their outcome",()=>{
 for(const path of ["components/accounts/account-row.tsx","components/finance/budget-item-row.tsx","components/finance/recurring-list-row.tsx","components/finance/goal-detail-actions.tsx","components/finance/contribution-row.tsx","components/finance/gmail-connection-panel.tsx","components/finance/gmail-draft-row.tsx","components/transactions/missing-transactions-recovery.tsx"]){
  const source=read(path);
  assert.match(source,/toast\(\{\s*tone:\s*"success"/,path);
  assert.match(source,/toast\(\{\s*tone:\s*"error"/,path);
 }
});


test("success and error toasts both expire without touch hover or focus traps",()=>{
 const source=read("components/shared/toast-provider.tsx");
 const row=source.slice(source.indexOf("function ToastRow("),source.indexOf("export function useToast"));
 assert.match(source,/const TOAST_DURATION_MS = 5500;/);
 assert.match(row,/window\.setTimeout\(\(\) => dismiss\(item\.id\), TOAST_DURATION_MS\)/);
 assert.match(row,/window\.clearTimeout\(timer\)/);
 assert.doesNotMatch(row,/if\s*\(item\.tone|setPaused|onMouseEnter|onFocusCapture/);
 assert.match(row,/aria-label="Tutup notifikasi"/);
 assert.match(read("components/finance/transaction-form.tsx"),/setFieldErrors\(errors\)/);
});

test("toast outcomes use solid backgrounds and high-contrast white feedback",()=>{
 const source=read("components/shared/toast-provider.tsx");
 const row=source.slice(source.indexOf("function ToastRow("),source.indexOf("export function useToast"));
 assert.match(row,/text-white[^"]*shadow-sm/);
 assert.match(row,/isSuccess \? "bg-green-800" : "bg-red-700"/);
 assert.match(row,/isSuccess \? Check : X/);
 assert.match(row,/rounded-full bg-white/);
 assert.match(row,/role=\{isSuccess \? "status" : "alert"\}/);
 assert.match(row,/focus-visible:ring-white/);
});
